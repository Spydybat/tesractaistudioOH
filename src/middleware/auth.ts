import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';

export type AppUser = typeof users.$inferSelect;
export type UserRole = 'admin' | 'brand' | 'clipper';

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
}

const DEFAULT_ADMIN_EMAILS = ['spydybat@gmail.com'];

function isAdminEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const extra = (process.env['ADMIN_EMAILS'] ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return DEFAULT_ADMIN_EMAILS.includes(normalized) || extra.includes(normalized);
}

export async function upsertUserFromToken(decoded: DecodedIdToken): Promise<AppUser> {
  const uid = decoded.uid;
  const email = (decoded.email ?? '').trim().toLowerCase();
  const emailVerified = decoded.email_verified === true;
  const name = (decoded.name ?? '').trim();
  const picture = (decoded.picture ?? '').trim();
  const autoAdmin = Boolean(email && emailVerified && isAdminEmail(email));

  try {
    // 1. Primary lookup by Firebase Google UID
    const existingByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existingByUid.length > 0) {
      const current = existingByUid[0];
      const nextRole = autoAdmin ? 'admin' : current.role;
      const nextOnboarding = autoAdmin ? true : current.onboardingComplete;
      const nextDisplayName = current.displayName || name || email.split('@')[0] || 'User';
      const nextAvatar = current.avatarUrl || picture;

      if (
        nextRole !== current.role ||
        nextOnboarding !== current.onboardingComplete ||
        nextDisplayName !== current.displayName ||
        nextAvatar !== current.avatarUrl ||
        (email && email !== current.email)
      ) {
        const updated = await db
          .update(users)
          .set({
            email: email || current.email,
            role: nextRole,
            onboardingComplete: nextOnboarding,
            displayName: nextDisplayName,
            avatarUrl: nextAvatar,
            updatedAt: new Date(),
          })
          .where(eq(users.id, current.id))
          .returning();
        return updated[0];
      }
      return current;
    }

    // 2. Prevent duplicate accounts for the same verified Google email identity
    if (email && emailVerified) {
      const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (existingByEmail.length > 0) {
        const current = existingByEmail[0];
        const nextRole = autoAdmin ? 'admin' : current.role;
        const nextOnboarding = autoAdmin ? true : current.onboardingComplete;
        const updated = await db
          .update(users)
          .set({
            uid,
            role: nextRole,
            onboardingComplete: nextOnboarding,
            displayName: current.displayName || name || email.split('@')[0] || 'User',
            avatarUrl: current.avatarUrl || picture,
            updatedAt: new Date(),
          })
          .where(eq(users.id, current.id))
          .returning();
        return updated[0];
      }
    }

    // 3. First-time user: create pending record without inferring a business role from email/name.
    //    Only the explicit verified authorized admin email receives automatic admin access.
    const safeEmail = email || `${uid}@tesract.local`;
    await db
      .insert(users)
      .values({
        uid,
        email: safeEmail,
        displayName: name || email.split('@')[0] || 'TESRACT User',
        avatarUrl: picture,
        role: autoAdmin ? 'admin' : 'clipper',
        onboardingComplete: autoAdmin ? true : false,
        preferredCurrency: 'INR',
      })
      .onConflictDoNothing();

    // Always re-read authoritative row (handles concurrent sign-in requests safely)
    const afterByUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (afterByUid.length > 0) return afterByUid[0];

    if (email && emailVerified) {
      const afterByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
      if (afterByEmail.length > 0) return afterByEmail[0];
    }

    throw new Error('Could not resolve user record after sign-in.');
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Unable to load user account. Please try again.', { cause: error });
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty authentication token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const appUser = await upsertUserFromToken(decoded);
    if (appUser.status === 'suspended') {
      res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
      return;
    }
    req.appUser = appUser;
    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    next();
    return;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.appUser = await upsertUserFromToken(decoded);
  } catch {
    // Public routes continue without user context on invalid optional token
  }
  next();
};

export const requireRole = (...roles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.appUser) {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    if (req.appUser.role !== 'admin' && !req.appUser.onboardingComplete) {
      res.status(403).json({ error: 'Please finish selecting your account role before accessing workspace features.' });
      return;
    }
    if (!roles.includes(req.appUser.role as UserRole)) {
      res.status(403).json({ error: 'Forbidden: Insufficient role permissions' });
      return;
    }
    next();
  };
};
