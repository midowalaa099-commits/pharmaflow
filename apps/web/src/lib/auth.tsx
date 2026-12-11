'use client';
import type { Permission } from '@pharmaflow/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, refreshSession, setAccessToken, setOnAuthLost } from './api';
import type { Me } from './types';

interface Auth {
  user: Me | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (...p: Permission[]) => boolean;
  reload: () => Promise<void>;
}
const Ctx = createContext<Auth | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const qc = useQueryClient();

  const reload = useCallback(async () => { setUser(await api<Me>('/auth/me')); }, []);

  useEffect(() => {
    setOnAuthLost(() => { setAccessToken(null); setUser(null); qc.clear(); router.replace('/login'); });
    // Restore the session from the httpOnly refresh cookie on page load.
    refreshSession().then(async (ok) => { if (ok) await reload().catch(() => setUser(null)); }).finally(() => setLoading(false));
  }, [qc, reload, router]);

  const login = useCallback(async (email: string, password: string) => {
    const r = await api<{ accessToken: string; user: Me }>('/auth/login', { body: { email, password } });
    setAccessToken(r.accessToken);
    setUser(r.user);
  }, []);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAccessToken(null);
    setUser(null);
    qc.clear();
    router.replace('/login');
  }, [qc, router]);

  const can = useCallback((...p: Permission[]) => !!user && p.every((x) => user.permissions.includes(x)), [user]);

  return <Ctx.Provider value={{ user, loading, login, logout, can, reload }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
