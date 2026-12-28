import React, { createContext, useCallback, useContext, useState } from 'react';
import type { PortalType, PublicUser } from '../../shared/types.ts';

interface AuthState {
  token: string | null;
  user: PublicUser | null;
  expiresAt: string | null;
}

interface AuthContextValue extends AuthState {
  setSession: (token: string, user: PublicUser, expiresAt: string) => void;
  clearSession: () => Promise<void>;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  hasPortal: (portal: PortalType) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * AuthContext keeps the server-issued Bearer session token strictly in React memory
 * (never in localStorage or sessionStorage) to follow strict session security practices.
 */
export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<AuthState>({
    token: null,
    user: null,
    expiresAt: null,
  });

  const setSession = useCallback((token: string, user: PublicUser, expiresAt: string) => {
    setState({ token, user, expiresAt });
  }, []);

  const clearSession = useCallback(async () => {
    const currentToken = state.token;
    setState({ token: null, user: null, expiresAt: null });
    if (currentToken) {
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${currentToken}` },
        });
      } catch {
        // Ignore network errors on client logout cleanup
      }
    }
  }, [state.token]);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      if (!headers.has('Content-Type') && init.body) {
        headers.set('Content-Type', 'application/json');
      }
      if (state.token) {
        headers.set('Authorization', `Bearer ${state.token}`);
      }
      const res = await fetch(url, { ...init, headers });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        let message = `Request failed (${res.status})`;
        if (contentType.includes('application/json')) {
          const data = (await res.json()) as { error?: string };
          if (data?.error) message = data.error;
        }
        const err = new Error(message) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      if (contentType.includes('application/json')) {
        return (await res.json()) as T;
      }
      return (await res.text()) as unknown as T;
    },
    [state.token]
  );

  const hasPortal = useCallback(
    (portal: PortalType) => Boolean(state.user && state.user.portal === portal && state.user.status === 'active'),
    [state.user]
  );

  return (
    <AuthContext.Provider value={{ ...state, setSession, clearSession, apiFetch, hasPortal }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
