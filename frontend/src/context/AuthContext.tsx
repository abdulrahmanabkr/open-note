import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, tokenStore } from '../api/client';
import type { User } from '../api/types';
import type { FormGuardPayload } from '../lib/form-guard';

export interface RegisterInput {
  fullName: string;
  email: string;
  password: string;
  schoolId?: number | null;
  departmentId?: number | null;
  level?: string | null;
  matricNo?: string | null;
}

export interface RegisterResult {
  user: User;
  verificationSent: boolean;
  /** Only returned outside production builds of the API. */
  devVerifyUrl?: string;
}

export interface ResendResult {
  sent: boolean;
  devVerifyUrl?: string;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  isAdmin: boolean;
  login: (email: string, password: string, guard?: FormGuardPayload) => Promise<User>;
  register: (input: RegisterInput, guard?: FormGuardPayload) => Promise<RegisterResult>;
  verifyEmail: (token: string) => Promise<User>;
  resendVerification: (email: string) => Promise<ResendResult>;
  logout: () => void;
  refresh: () => Promise<void>;
  setUser: (user: User | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function guardFields(guard?: FormGuardPayload) {
  return {
    ...(guard?.turnstileToken ? { turnstileToken: guard.turnstileToken } : {}),
    ...(guard?.formToken ? { formToken: guard.formToken } : {}),
    websiteUrl: guard?.websiteUrl ?? '',
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      if (!tokenStore.get()) {
        setLoading(false);
        return;
      }
      try {
        const data = await api.get<{ user: User }>('/auth/me');
        if (active) setUser(data.user);
      } catch {
        tokenStore.clear();
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => setUser(null);
    window.addEventListener('opennote:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('opennote:unauthorized', handleUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string, guard?: FormGuardPayload) => {
    const data = await api.post<{ token: string; user: User }>('/auth/login', {
      email,
      password,
      ...guardFields(guard),
    });
    tokenStore.set(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const register = useCallback(async (input: RegisterInput, guard?: FormGuardPayload) => {
    // Registration no longer signs the user in: they must confirm their email
    // address first, so no token is returned or stored here.
    return api.post<RegisterResult>('/auth/register', {
      ...input,
      ...guardFields(guard),
    });
  }, []);

  const verifyEmail = useCallback(async (token: string) => {
    const data = await api.post<{ token: string; user: User }>('/auth/verify-email', { token });
    tokenStore.set(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const resendVerification = useCallback(async (email: string) => {
    return api.post<ResendResult>('/auth/resend-verification', { email });
  }, []);

  const logout = useCallback(() => {
    tokenStore.clear();
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    if (!tokenStore.get()) return;
    const data = await api.get<{ user: User }>('/auth/me');
    setUser(data.user);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      isAdmin: user?.role === 'admin' || user?.role === 'superadmin',
      login,
      register,
      verifyEmail,
      resendVerification,
      logout,
      refresh,
      setUser,
    }),
    [user, loading, login, register, verifyEmail, resendVerification, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
