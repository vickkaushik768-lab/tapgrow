import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from './api';
import { clearSessionToken, readSessionToken, writeSessionToken } from './session';

export interface User {
  id: string;
  email: string;
  fullName: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  createdAt?: string;
}

interface AuthState {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: { email: string; password: string; fullName: string }) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthCtx = createContext<AuthState>(null as unknown as AuthState);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    // A free host answers 502 for up to a minute while a sleeping instance boots. That is not
    // "signed out". Only a 401 (or a 200 with no user) means the session is gone; anything else
    // is the server not being ready yet, so wait through the boot window rather than dropping
    // the user on the sign-in screen and making them sign in again for nothing.
    // A token kept from an earlier run means this is a cold start in the Android shell: put the
    // cookie back before asking who we are, so downloads and PDFs keep working too.
    if (readSessionToken()) {
      try {
        await api.post('/api/auth/session');
      } catch {
        /* an expired or revoked token simply fails here, and the check below decides */
      }
    }
    const waits = [1500, 3000, 5000, 8000, 12000, 15000];
    for (let attempt = 0; ; attempt += 1) {
      try {
        const res = await api.get<{ user: User | null }>('/api/auth/me');
        setUser(res.user);
        break;
      } catch (err) {
        const status = err instanceof ApiError ? err.status : 0;
        if (status === 401 || status === 403) {
          // A token the server no longer accepts must not be kept and retried forever.
          clearSessionToken();
          setUser(null);
          break;
        }
        if (attempt >= waits.length) {
          setUser(null);
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, waits[attempt]));
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ user: User; token?: string }>('/api/auth/login', { email, password });
    writeSessionToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (input: { email: string; password: string; fullName: string }) => {
    const res = await api.post<{ user: User; token?: string }>('/api/auth/register', input);
    writeSessionToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/auth/logout');
    } finally {
      // Both credentials go, whatever the server said: a failed logout that leaves the token
      // behind would sign the same person back in on the next cold start.
      clearSessionToken();
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({ user, loading, login, register, logout, refresh }), [user, loading, login, register, logout, refresh]);
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useApiData<T>(path: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  useEffect(() => {
    if (!path) {
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api
      .get<T>(path)
      .then((res) => alive && setData(res))
      .catch((err) => alive && setError(err as Error))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, nonce, ...deps]);
  return { data, error, loading, reload, setData };
}
