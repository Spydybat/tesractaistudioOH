import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  notifications,
  platformSettings,
  walletTransactions,
  withdrawalRequests,
} from '../db/schema.ts';
import type { AppUser } from '../middleware/auth.ts';

export async function getPlatformSettings() {
  const rows = await db
    .select()
    .from(platformSettings)
    .where(eq(platformSettings.key, 'default'))
    .limit(1);
  if (rows.length > 0) return rows[0];
  const [inserted] = await db
    .insert(platformSettings)
    .values({ key: 'default' })
    .onConflictDoNothing()
    .returning();
  if (inserted) return inserted;
  const fallback = await db.select().from(platformSettings).limit(1);
  return fallback[0];
}

export async function getWalletSummary(userId: number, currency: 'INR' | 'USD') {
  const txRows = await db
    .select({
      amount: walletTransactions.amount,
      txType: walletTransactions.txType,
    })
    .from(walletTransactions)
    .where(and(eq(walletTransactions.userId, userId), eq(walletTransactions.currency, currency)));

  let available = 0;
  let totalEarned = 0;
  for (const row of txRows) {
    const amt = Number(row.amount);
    available += amt;
    if (row.txType === 'earning_credit' || (row.txType === 'admin_adjustment' && amt > 0)) {
      totalEarned += amt;
    }
  }

  const pendingWithdrawals = await db
    .select({
      total: sql<string>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
    })
    .from(withdrawalRequests)
    .where(
      and(
        eq(withdrawalRequests.userId, userId),
        eq(withdrawalRequests.currency, currency),
        sql`${withdrawalRequests.status} IN ('pending', 'approved', 'processing')`,
      ),
    );

  const paidWithdrawals = await db
    .select({
      total: sql<string>`COALESCE(SUM(${withdrawalRequests.amount}), 0)`,
    })
    .from(withdrawalRequests)
    .where(
      and(
        eq(withdrawalRequests.userId, userId),
        eq(withdrawalRequests.currency, currency),
        eq(withdrawalRequests.status, 'paid'),
      ),
    );

  return {
    currency,
    availableBalance: Math.round(available * 100) / 100,
    totalEarned: Math.round(totalEarned * 100) / 100,
    heldInWithdrawals: Math.round(Number(pendingWithdrawals[0]?.total ?? 0) * 100) / 100,
    totalWithdrawn: Math.round(Number(paidWithdrawals[0]?.total ?? 0) * 100) / 100,
  };
}

export async function getUserLedgerBalance(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0] | typeof db,
  userId: number,
  currency: string,
): Promise<number> {
  const result = await tx
    .select({
      total: sql<string>`COALESCE(SUM(${walletTransactions.amount}), 0)`,
    })
    .from(walletTransactions)
    .where(and(eq(walletTransactions.userId, userId), eq(walletTransactions.currency, currency)));
  return Math.round(Number(result[0]?.total ?? 0) * 100) / 100;
}

export async function writeAuditLog(params: {
  actor?: AppUser | null;
  action: string;
  entityType: string;
  entityId?: string | number;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(auditLogs).values({
      actorId: params.actor?.id ?? null,
      actorEmail: params.actor?.email ?? 'system',
      actorRole: params.actor?.role ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId !== undefined ? String(params.entityId) : '',
      metadata: params.metadata ?? {},
    });
  } catch (err) {
    console.error('Audit log insert error:', err);
  }
}

export async function notifyUser(params: {
  userId: number;
  title: string;
  body: string;
  category?: 'campaign' | 'submission' | 'wallet' | 'support' | 'system';
  linkRoute?: string;
}) {
  try {
    await db.insert(notifications).values({
      userId: params.userId,
      title: params.title,
      body: params.body,
      category: params.category ?? 'system',
      linkRoute: params.linkRoute ?? '',
    });
  } catch (err) {
    console.error('Notification insert error:', err);
  }
}

export async function getLatestTransactions(userId: number, limit = 50) {
  return db
    .select()
    .from(walletTransactions)
    .where(eq(walletTransactions.userId, userId))
    .orderBy(desc(walletTransactions.createdAt))
    .limit(limit);
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 64);
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base || 'campaign'}-${suffix}`;
}
