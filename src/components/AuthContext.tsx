import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase.ts';
import type { UserProfile } from '../lib/domain.ts';

interface PlatformRuntimeSettings {
  usdToInrRate: number;
  verificationWindowDays: number;
  minWithdrawalInr: string;
  minWithdrawalUsd: string;
  platformAnnouncement: string;
  supportEmail: string;
}

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  profile: UserProfile | null;
  unreadNotifications: number;
  settings: PlatformRuntimeSettings | null;
  loading: boolean;
  signingIn: boolean;
  selectingRole: boolean;
  authError: string;
  pendingRoleIntent: 'brand' | 'clipper' | null;
  setPendingRoleIntent: (role: 'brand' | 'clipper' | null) => void;
  loginWithGoogle: (roleIntent?: 'brand' | 'clipper') => Promise<UserProfile | null>;
  selectRole: (role: 'brand' | 'clipper') => Promise<UserProfile | null>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  showToast: (type: 'success' | 'error', message: string) => void;
  toast: { type: 'success' | 'error'; message: string } | null;
  clearToast: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
  const raw = err instanceof Error ? err.message : '';
  if (code === 'auth/popup-closed-by-user' || raw.includes('popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completing.';
  }
  if (code === 'auth/cancelled-popup-request' || raw.includes('cancelled-popup-request')) {
    return 'A previous Google sign-in window was cancelled. Please click Continue with Google once and finish in the popup.';
  }
  if (code === 'auth/popup-blocked' || raw.includes('popup-blocked')) {
    return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
  }
  if (code === 'auth/network-request-failed' || raw.includes('network-request-failed')) {
    return 'Network error during Google sign-in. Please check your connection and try again.';
  }
  return 'Google sign-in failed. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [settings, setSettings] = useState<PlatformRuntimeSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [selectingRole, setSelectingRole] = useState(false);
  const [authError, setAuthError] = useState('');
  const [pendingRoleIntent, setPendingRoleIntentState] = useState<'brand' | 'clipper' | null>(null);
  const pendingRoleIntentRef = useRef<'brand' | 'clipper' | null>(null);
  const selectRolePromiseRef = useRef<Promise<UserProfile | null> | null>(null);
  const signInPromiseRef = useRef<Promise<UserProfile | null> | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const setPendingRoleIntent = useCallback((role: 'brand' | 'clipper' | null) => {
    pendingRoleIntentRef.current = role;
    setPendingRoleIntentState(role);
  }, []);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  const clearToast = useCallback(() => setToast(null), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  const selectRole = useCallback(
    async (role: 'brand' | 'clipper'): Promise<UserProfile | null> => {
      if (selectRolePromiseRef.current) {
        return selectRolePromiseRef.current;
      }
      setSelectingRole(true);
      setAuthError('');
      const promise = (async () => {
        try {
          const res = await authFetch('/api/auth/select-role', {
            method: 'POST',
            body: JSON.stringify({ role }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const msg = data.error || 'Could not save your selected role.';
            setAuthError(msg);
            showToast('error', msg);
            return null;
          }
          const savedUser = data.user as UserProfile;
          setProfile(savedUser);
          setPendingRoleIntent(null);
          setAuthError('');
          return savedUser;
        } catch (err) {
          console.error('Role selection error:', err);
          const msg = 'Unable to save your role. Please try again.';
          setAuthError(msg);
          showToast('error', msg);
          return null;
        } finally {
          selectRolePromiseRef.current = null;
          setSelectingRole(false);
        }
      })();
      selectRolePromiseRef.current = promise;
      return promise;
    },
    [setPendingRoleIntent, showToast],
  );

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    await auth.authStateReady();
    if (selectRolePromiseRef.current) {
      const saved = await selectRolePromiseRef.current;
      if (saved) return saved;
    }
    if (!auth.currentUser) {
      setProfile(null);
      setUnreadNotifications(0);
      return null;
    }
    try {
      const res = await authFetch('/api/auth/me');
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setAuthError(body.error || 'Could not load your account.');
        return null;
      }
      const data = await res.json();
      let loadedUser = data.user as UserProfile;

      if (selectRolePromiseRef.current) {
        const saved = await selectRolePromiseRef.current;
        if (saved) loadedUser = saved;
      }

      // Returning users always use their saved database role; never override it.
      if (loadedUser.onboardingComplete || loadedUser.role === 'admin') {
        setPendingRoleIntent(null);
      } else if (pendingRoleIntentRef.current) {
        // First-time user who already selected Brand or Clipper before Google Sign-In:
        // persist their chosen role immediately in PostgreSQL so they are never asked again.
        const chosenRole = pendingRoleIntentRef.current;
        pendingRoleIntentRef.current = null;
        setPendingRoleIntentState(null);
        const saved = await selectRole(chosenRole);
        if (saved) {
          loadedUser = saved;
        }
      }

      setProfile(loadedUser);
      setUnreadNotifications(Number(data.unreadNotifications ?? 0));
      setSettings(data.settings ?? null);
      setAuthError('');
      return loadedUser;
    } catch (err) {
      console.error('Profile sync error:', err);
      setAuthError('Unable to reach the server. Please try again.');
      return null;
    }
  }, [selectRole, setPendingRoleIntent]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (fbUser) {
        await refreshProfile();
      } else {
        setProfile(null);
        setUnreadNotifications(0);
      }
      setLoading(false);
    });
    return () => unsub();
  }, [refreshProfile]);

  const loginWithGoogle = useCallback(
    async (roleIntent?: 'brand' | 'clipper'): Promise<UserProfile | null> => {
      // Prevent concurrent popup requests that trigger Firebase auth/cancelled-popup-request
      if (signInPromiseRef.current) {
        return signInPromiseRef.current;
      }
      setAuthError('');
      setSigningIn(true);
      // Set ref synchronously BEFORE signInWithGoogle so onAuthStateChanged sees the intent immediately
      if (roleIntent) {
        setPendingRoleIntent(roleIntent);
      } else {
        setPendingRoleIntent(null);
      }
      const promise = (async () => {
        try {
          await signInWithGoogle();
          const user = await refreshProfile();
          return user;
        } catch (err: unknown) {
          setPendingRoleIntent(null);
          const msg = formatFirebaseAuthError(err);
          setAuthError(msg);
          showToast('error', msg);
          return null;
        } finally {
          signInPromiseRef.current = null;
          setSigningIn(false);
        }
      })();
      signInPromiseRef.current = promise;
      return promise;
    },
    [refreshProfile, setPendingRoleIntent, showToast],
  );

  const logout = useCallback(async () => {
    await logOut();
    setProfile(null);
    setUnreadNotifications(0);
    setPendingRoleIntent(null);
  }, [setPendingRoleIntent]);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        unreadNotifications,
        settings,
        loading,
        signingIn,
        selectingRole,
        authError,
        pendingRoleIntent,
        setPendingRoleIntent,
        loginWithGoogle,
        selectRole,
        logout,
        refreshProfile,
        showToast,
        toast,
        clearToast,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
