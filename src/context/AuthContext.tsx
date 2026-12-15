"use client";

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { usePathname } from 'next/navigation';
import { AsyncStorage, setCloudOnlyStorage } from '@/utils/storage';
import { syncManager, isApplyingCloudState } from '@/utils/syncManager';

const AUTH_API_BASE = 'https://watcher-api-rho.vercel.app';
const APP_VERSION = '3.0.51';

if (typeof window !== 'undefined') {
  const isTauri = '__TAURI__' in window || '__TAURI_INTERNALS__' in window;
  const platformLabel = navigator.platform || 'Desktop';
  axios.defaults.headers.common['x-client-platform'] = isTauri ? 'tauri' : 'web';
  axios.defaults.headers.common['x-device-name'] = isTauri
    ? `Watcher Desktop (${platformLabel})`
    : `Watcher Web (${platformLabel})`;
  axios.defaults.headers.common['x-device-os'] = platformLabel;
  axios.defaults.headers.common['x-app-version'] = APP_VERSION;

  axios.interceptors.request.use((reqConfig) => {
    try {
      if (typeof reqConfig.url === 'string' && reqConfig.url.startsWith(AUTH_API_BASE)) {
        const saved = window.localStorage.getItem('watcher_auth_token');
        if (saved && !reqConfig.headers?.Authorization && !reqConfig.headers?.authorization) {
          reqConfig.headers = reqConfig.headers || {};
          reqConfig.headers.Authorization = `Bearer ${saved.trim()}`;
        }
      }
    } catch {}
    return reqConfig;
  });
}
const DEFAULT_CLIENT_ID = 
  process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || 
  '36298979840-vdgsir6fd1kkaj28m24r6mmdq7p1fdg7.apps.googleusercontent.com';

export interface UserProfile {
  userId: string;
  email: string;
  name: string;
  picture: string;
}

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isLoading: boolean;
  isSyncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  syncWarning: string | null;
  googleClientId: string;
  setGoogleClientId: (id: string) => void;
  loginWithGoogle: (idToken?: string, accessToken?: string) => Promise<boolean>;
  loginWithDemo: () => Promise<boolean>;
  loginWithToken: (token: string) => Promise<boolean>;
  logout: () => Promise<void>;
  syncNow: () => Promise<boolean>;
  clearCloudData: () => Promise<boolean>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [googleClientId, setGoogleClientIdState] = useState<string>(DEFAULT_CLIENT_ID);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAuthExpired = () => {
      setCloudOnlyStorage(false);
      setUser(null);
      setToken(null);
      setSyncError('Session expired. Please sign in again.');
    };
    window.addEventListener('watcher_auth_expired', onAuthExpired);
    return () => window.removeEventListener('watcher_auth_expired', onAuthExpired);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.userId) {
      setSyncWarning(null);
      return;
    }

    let active = true;
    const warningKey = `watcher_sync_outbox_warning_v1:${user.userId}`;
    AsyncStorage.getItem(warningKey)
      .then((warning) => {
        if (active) setSyncWarning(warning);
      })
      .catch((error) => console.warn('Could not load cloud sync warning:', error));
    const onSyncWarning = (event: Event) => {
      setSyncWarning((event as CustomEvent<string | null>).detail || null);
    };
    window.addEventListener('watcher_cloud_sync_warning', onSyncWarning);
    return () => {
      active = false;
      window.removeEventListener('watcher_cloud_sync_warning', onSyncWarning);
    };
  }, [user?.userId]);

  useEffect(() => {
    syncManager.setCloudSyncAutoFlushPaused(pathname === '/player');
    if (!token || typeof window === 'undefined') return;
    const activeUserId = user?.userId || 'default';
    const onLocalLibraryChange = (event: Event) => {
      if (!isApplyingCloudState()) syncManager.queueLocalChange(token, (event as CustomEvent).detail || {}, activeUserId);
    };
    const pollCloud = async (options?: { force?: boolean; ignoreBackoff?: boolean }) => {
      if (document.visibilityState !== 'visible' && !options?.force) return;
      if (navigator.onLine === false) return;
      await syncManager.pullIfChanged(token, activeUserId, options);
    };
    void pollCloud();
    window.addEventListener('watcher_local_library_changed', onLocalLibraryChange);
    const interval = window.setInterval(() => void pollCloud(), 15 * 1000);
    const onFocus = () => {
      void pollCloud();
    };
    const onOnline = () => {
      void pollCloud();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') void pollCloud();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('watcher_local_library_changed', onLocalLibraryChange);
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [pathname, token, user?.userId]);

  // Load custom client id if stored
  const setGoogleClientId = useCallback((id: string) => {
    setGoogleClientIdState(id);
    AsyncStorage.setItem('custom_google_client_id', id);
  }, []);

  // Initialize from storage on startup
  useEffect(() => {
    async function initAuth() {
      try {
        const [savedToken, savedUser, savedSyncTime, customId] = await Promise.all([
          AsyncStorage.getItem('watcher_auth_token'),
          AsyncStorage.getItem('watcher_auth_user'),
          AsyncStorage.getItem('last_cloud_sync'),
          AsyncStorage.getItem('custom_google_client_id'),
        ]);

        if (customId) {
          setGoogleClientIdState(customId);
        }

        // Check for Google OAuth redirect hash fragment (#access_token=...)
        if (typeof window !== 'undefined' && window.location.hash.includes('access_token=')) {
          const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
          const returnedAccessToken = hashParams.get('access_token');
          if (returnedAccessToken) {
            window.history.replaceState(null, '', window.location.pathname + window.location.search);
            await loginWithGoogle(undefined, returnedAccessToken);
            return;
          }
        }

        if (savedSyncTime) {
          setLastSyncedAt(savedSyncTime);
        }

        if (savedToken && savedUser) {
          setCloudOnlyStorage(true);
          const parsedUser = JSON.parse(savedUser);
          const [existingWatchlist, existingHistory, hasPending] = await Promise.all([
            AsyncStorage.getItem('watchlist'),
            AsyncStorage.getItem('history'),
            syncManager.hasPendingOutbox(parsedUser.userId),
          ]);
          const hasLiveLibrary = existingWatchlist !== null || existingHistory !== null;
          if (!hasLiveLibrary && !hasPending) {
            const hasCachedLibrary = await syncManager.primeCachedLibrary(parsedUser.userId);
            if (!hasCachedLibrary) await AsyncStorage.removeItem('watcher_cloud_revision');
          }
          setUser(parsedUser);
          setToken(savedToken);

          // Verify session in background
          axios.get(`${AUTH_API_BASE}/api/auth`, {
            headers: { Authorization: `Bearer ${savedToken}` },
            timeout: 8000,
          }).then(async (res) => {
            if (res.data?.user) {
              setUser(res.data.user);
              await AsyncStorage.setItem('watcher_auth_user', JSON.stringify(res.data.user));
              // Trigger silent initial cloud sync on launch (flushes outbox first)
              syncManager.syncOnStartup(savedToken, res.data.user.userId).then((success) => {
                if (success) {
                  setLastSyncedAt(new Date().toISOString());
                }
              });
            }
          }).catch(async (err) => {
            console.warn('Session verification failed or expired:', err?.response?.status);
            if (err?.response?.status === 401) {
              await AsyncStorage.setItem('watcher_local_library_owner', parsedUser.userId);
              setCloudOnlyStorage(false);
              setUser(null);
              setToken(null);
              setSyncError('Session expired. Please sign in again.');
              await Promise.all([
                AsyncStorage.removeItem('watcher_auth_token'),
                AsyncStorage.removeItem('watcher_auth_user'),
              ]);
            }
          });
        }
      } catch (e) {
        console.error('Error initializing auth:', e);
      } finally {
        setIsLoading(false);
      }
    }

    initAuth();
  }, []);

  // Google Login handler
  const loginWithGoogle = async (idToken?: string, accessToken?: string): Promise<boolean> => {
    if (!idToken && !accessToken) {
      setSyncError('Missing Google credentials');
      return false;
    }

    setIsLoading(true);
    setSyncError(null);

    try {
      const response = await axios.post(`${AUTH_API_BASE}/api/auth`, {
        idToken,
        accessToken,
      }, { timeout: 12000 });

      const { user: profile, token: newToken } = response.data;
      if (!profile || !newToken) {
        throw new Error('Invalid authentication response from server');
      }
      await syncManager.prepareLocalLibraryForAccount(profile.userId);

      setUser(profile);
      setToken(newToken);

      await Promise.all([
        AsyncStorage.setItem('watcher_auth_token', newToken),
        AsyncStorage.setItem('watcher_auth_user', JSON.stringify(profile)),
      ]);

      // Immediate first-time merge sync upon logging in
      setIsSyncing(true);
      const syncRes = await syncManager.performSync(newToken, 'merge');
      setIsSyncing(false);

      if (syncRes.success) {
        setLastSyncedAt(new Date().toISOString());
      }

      return true;
    } catch (err: any) {
      console.error('Google login failed:', err?.response?.data || err.message);
      setSyncError(err?.response?.data?.error || 'Failed to authenticate with Google');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  // Instant Demo Account Sign-In for zero-friction testing
  const loginWithDemo = async (): Promise<boolean> => {
    setIsLoading(true);
    setSyncError(null);

    try {
      const response = await axios.post(`${AUTH_API_BASE}/api/auth`, {
        action: 'demo',
      }, { timeout: 12000 });

      const { user: profile, token: newToken } = response.data;
      if (!profile || !newToken) throw new Error('Invalid demo response');
      await syncManager.prepareLocalLibraryForAccount(profile.userId);

      setUser(profile);
      setToken(newToken);

      await Promise.all([
        AsyncStorage.setItem('watcher_auth_token', newToken),
        AsyncStorage.setItem('watcher_auth_user', JSON.stringify(profile)),
      ]);

      setIsSyncing(true);
      const syncRes = await syncManager.performSync(newToken, 'merge');
      setIsSyncing(false);

      if (syncRes.success) {
        setLastSyncedAt(new Date().toISOString());
      }

      return true;
    } catch (err: any) {
      console.error('Demo login failed:', err?.response?.data || err.message);
      setSyncError('Failed to sign in with demo account');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  // Token-based Sign-In (For Desktop App sync token handoff from Web)
  const loginWithToken = async (existingToken: string): Promise<boolean> => {
    if (!existingToken || !existingToken.trim()) {
      setSyncError('Please enter a valid sync token');
      return false;
    }

    setIsLoading(true);
    setSyncError(null);

    try {
      const cleanToken = existingToken.trim();
      const response = await axios.get(`${AUTH_API_BASE}/api/auth`, {
        headers: { Authorization: `Bearer ${cleanToken}` },
        timeout: 12000,
      });

      const profile = response.data?.user;
      if (!profile) {
        throw new Error('Invalid authentication response from server');
      }
      await syncManager.prepareLocalLibraryForAccount(profile.userId);

      setUser(profile);
      setToken(cleanToken);

      await Promise.all([
        AsyncStorage.setItem('watcher_auth_token', cleanToken),
        AsyncStorage.setItem('watcher_auth_user', JSON.stringify(profile)),
      ]);

      setIsSyncing(true);
      const syncRes = await syncManager.performSync(cleanToken, 'merge');
      setIsSyncing(false);

      if (syncRes.success) {
        setLastSyncedAt(new Date().toISOString());
      }

      return true;
    } catch (err: any) {
      console.error('Token login failed:', err?.response?.data || err.message);
      setSyncError(err?.response?.data?.error || 'Invalid or expired sync token. Please log in on the Web app to get a fresh code.');
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  // Logout handler
  const logout = async (): Promise<void> => {
    if (token && user?.userId) {
      try {
        await syncManager.flushOutbox(token, user.userId, { ignoreBackoff: true });
        await syncManager.pullFromCloud(token, user.userId, { ignoreBackoff: true });
      } catch {
        // Allow signing out cleanly even if offline.
      }
      await AsyncStorage.setItem('watcher_local_library_owner', user.userId);
    }
    setCloudOnlyStorage(false);
    setUser(null);
    setToken(null);
    setSyncError(null);
    await Promise.all([
      AsyncStorage.removeItem('watcher_auth_token'),
      AsyncStorage.removeItem('watcher_auth_user'),
    ]);
  };

  // Manual Trigger Sync
  const syncNow = async (): Promise<boolean> => {
    if (!token) {
      setSyncError('Please sign in to sync with the cloud');
      return false;
    }

    setIsSyncing(true);
    setSyncError(null);

    let success = false;
    let caughtError: string | null = null;
    try {
      success = await syncManager.pullFromCloud(token, user?.userId, { ignoreBackoff: true });
    } catch (error: any) {
      caughtError = error?.message || 'Cloud sync failed.';
    } finally {
      setIsSyncing(false);
    }

    if (success) {
      const now = new Date().toISOString();
      setLastSyncedAt(now);
      return true;
    } else {
      setSyncError(syncManager.getLastSyncError() || caughtError || 'Sync failed. Check your connection and try again.');
      return false;
    }
  };

  // Clear cloud library
  const clearCloudData = async (): Promise<boolean> => {
    if (!token) return false;
    setIsSyncing(true);
    const success = await syncManager.clearCloudLibrary(token);
    setIsSyncing(false);
    if (success) {
      setLastSyncedAt(null);
    }
    return success;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isSyncing,
        lastSyncedAt,
        syncError,
        syncWarning,
        googleClientId,
        setGoogleClientId,
        loginWithGoogle,
        loginWithDemo,
        loginWithToken,
        logout,
        syncNow,
        clearCloudData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
