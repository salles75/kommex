import {
  authResponseSchema,
  loginRequestSchema,
  type AuthResponse,
  type LoginRequest,
} from "@kommex/contracts";
import * as SecureStore from "expo-secure-store";
import {
  createContext,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  ApiError,
  apiRequest,
  setApiAccessToken,
  setUnauthorizedHandler,
} from "@/api/client";

const SESSION_KEY = "kommex.auth.session.v1";

type StoredSession = AuthResponse & { expiresAt: string };
type AuthContextValue = {
  status: "restoring" | "authenticated" | "unauthenticated";
  session: StoredSession | null;
  login: (credentials: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function isValidStoredSession(value: unknown): value is StoredSession {
  if (!value || typeof value !== "object" || !("expiresAt" in value)) {
    return false;
  }
  const parsed = authResponseSchema.safeParse(value);
  const expiresAt = (value as { expiresAt?: unknown }).expiresAt;
  return (
    parsed.success &&
    typeof expiresAt === "string" &&
    Number.isFinite(Date.parse(expiresAt)) &&
    Date.parse(expiresAt) > Date.now()
  );
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<AuthContextValue["status"]>("restoring");
  const [session, setSession] = useState<StoredSession | null>(null);

  const logout = useCallback(async () => {
    setApiAccessToken(null);
    setSession(null);
    setStatus("unauthenticated");
    await SecureStore.deleteItemAsync(SESSION_KEY);
  }, []);

  const login = useCallback(async (credentials: LoginRequest) => {
    const validated = loginRequestSchema.parse(credentials);
    const payload = await apiRequest<unknown>("/auth/login", {
      method: "POST",
      body: validated,
      authenticated: false,
    });
    const parsed = authResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new ApiError("A resposta de autenticação é inválida.", {
        code: "invalid_response",
      });
    }
    const restored: StoredSession = {
      ...parsed.data,
      expiresAt: new Date(
        Date.now() + parsed.data.expiresInSeconds * 1000,
      ).toISOString(),
    };
    await SecureStore.setItemAsync(SESSION_KEY, JSON.stringify(restored));
    setApiAccessToken(restored.accessToken);
    setSession(restored);
    setStatus("authenticated");
  }, []);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const serialized = await SecureStore.getItemAsync(SESSION_KEY);
        const parsed: unknown = serialized ? JSON.parse(serialized) : null;
        if (active && isValidStoredSession(parsed)) {
          setApiAccessToken(parsed.accessToken);
          setSession(parsed);
          setStatus("authenticated");
          return;
        }
        await SecureStore.deleteItemAsync(SESSION_KEY);
      } catch {
        await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
      }
      if (active) {
        setApiAccessToken(null);
        setStatus("unauthenticated");
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void logout();
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const value = useMemo<AuthContextValue>(
    () => ({ status, session, login, logout }),
    [login, logout, session, status],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth deve ser usado dentro de AuthProvider");
  }
  return context;
}
