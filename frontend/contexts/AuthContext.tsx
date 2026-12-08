"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, ApiRequestError } from "@/lib/api/client";
import type { LabSessionUser } from "@/types/lab-session";
import type { ApiResponse } from "@/types/api";

type AuthStatus = "loading" | "unavailable" | "guest" | "authenticated";

interface AuthContextValue {
  status: AuthStatus;
  user: LabSessionUser | null;
  login: (user: string, password: string, tipo?: "L" | "S" | "local") => Promise<string | null>;
  register: (
    name: string,
    email: string,
    matricula: string,
    password: string,
  ) => Promise<string | null>;
  logout: () => Promise<void>;
  /** Re-fetcha o perfil do backend para atualizar dados em memória */
  refreshUser: () => Promise<LabSessionUser | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [currentUser, setCurrentUser] = useState<LabSessionUser | null>(null);
  const requestVersion = useRef(0);
  const changingSession = useRef(false);
  const canRefreshSession = useRef(true);

  const refreshUser = useCallback(async () => {
    if (changingSession.current || !canRefreshSession.current) return null;
    const version = ++requestVersion.current;
    try {
      const { data } = await api.get<ApiResponse<LabSessionUser>>("/auth/me", { cache: "no-store" });
      if (version === requestVersion.current) {
        setCurrentUser(previous => JSON.stringify(previous) === JSON.stringify(data) ? previous : data);
        setStatus("authenticated");
        return data;
      }
    } catch (error) {
      if (version === requestVersion.current) {
        if (error instanceof ApiRequestError && error.statusCode === 401) {
          canRefreshSession.current = false;
          setCurrentUser(null);
          setStatus("guest");
        } else {
          setStatus(previous => previous === "loading" ? "unavailable" : previous);
        }
      }
    }
    return null;
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshUser(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [refreshUser]);

  /* ─── Login ─────────────────────────────────────── */
  const login = useCallback(
    async (userIdentifier: string, password: string, tipo: "L" | "S" | "local" = "S"): Promise<string | null> => {
      if (changingSession.current) return "Aguarde a operação de sessão em andamento.";
      changingSession.current = true;
      requestVersion.current += 1;
      try {
        await api.post<ApiResponse<{ id: number }>>("/auth/login", {
          user: userIdentifier,
          pass: password,
          tipo,
          email: userIdentifier,
          password: password,
        });
        // Fetch full profile after successful login
        const profile =
          await api.get<ApiResponse<LabSessionUser>>("/auth/me", { cache: "no-store" });
        canRefreshSession.current = true;
        setCurrentUser(profile.data);
        setStatus("authenticated");
        return null; // success
      } catch (err) {
        return err instanceof Error
          ? err.message
          : "Erro ao fazer login. Tente novamente.";
      } finally {
        changingSession.current = false;
      }
    },
    [],
  );

  /* ─── Register ──────────────────────────────────── */
  const register = useCallback(
    async (
      name: string,
      email: string,
      matricula: string,
      password: string,
    ): Promise<string | null> => {
      try {
        await api.post<ApiResponse<{ id: number }>>("/auth/register", {
          name,
          email,
          matricula,
          password,
        });
        return null; // success — frontend expects null on success
      } catch (err) {
        return err instanceof Error
          ? err.message
          : "Erro ao registrar. Tente novamente.";
      }
    },
    [],
  );

  /* ─── Logout ────────────────────────────────────── */
  const logout = useCallback(async () => {
    if (changingSession.current) return;
    changingSession.current = true;
    canRefreshSession.current = false;
    requestVersion.current += 1;
    try {
      await api.post("/auth/logout");
    } catch {
      // Best-effort — clear local state regardless
    } finally {
      setStatus("guest");
      setCurrentUser(null);
      changingSession.current = false;
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user: status === "authenticated" ? currentUser : null,
      login,
      register,
      logout,
      refreshUser,
    }),
    [
      status,
      currentUser,
      login,
      register,
      logout,
      refreshUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuthContext(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuthContext must be used within AuthProvider");
  }
  return ctx;
}
