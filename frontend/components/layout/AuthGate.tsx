"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/Button/Button";
import { authenticatedReturnPath, inventoryReturnPath } from "@/lib/inventory-links";
import { PasswordResetForce } from "../auth/PasswordResetForce";
import { FirstLoginWelcomeModal } from "../auth/FirstLoginWelcomeModal";

export interface AuthGateProps {
  children: ReactNode;
}

export function AuthGate({ children }: AuthGateProps) {
  const { status, user, refreshUser } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const inventoryManagement = path === "/inventory" || path === "/inventory/new";
  const permissions = user?.userPermissions;
  const denied = status === "authenticated" && (
    (inventoryManagement && !permissions?.manipular_estoque) ||
    (inventoryReturnPath(path) && !permissions?.ver_itens && !permissions?.manipular_estoque) ||
    (path === "/notifications" && !permissions?.ver_notificacoes)
  );

  useEffect(() => {
    if (status === "guest") {
      const target = path + window.location.search + window.location.hash;
      const returnTo = authenticatedReturnPath(target) ?? authenticatedReturnPath(path);
      router.replace(returnTo ? `/login?${new URLSearchParams({ retorno: returnTo })}` : "/login");
    } else if (denied) {
      router.replace("/dashboard");
    } else if (status === "authenticated" && path === "/notifications") {
      function redirectLegacyPreferences() {
        const returnTo = authenticatedReturnPath(path + window.location.hash);
        if (returnTo && returnTo !== path) router.replace(returnTo);
      }
      redirectLegacyPreferences();
      window.addEventListener("hashchange", redirectLegacyPreferences);
      return () => window.removeEventListener("hashchange", redirectLegacyPreferences);
    }
  }, [denied, path, status, router]);

  useEffect(() => {
    if (status !== "unavailable") return;
    window.addEventListener("online", refreshUser);
    return () => window.removeEventListener("online", refreshUser);
  }, [refreshUser, status]);

  if (status === "unavailable") {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3">
        <p role="status">Não foi possível verificar sua sessão.</p>
        <Button onClick={() => { void refreshUser(); }}>Tentar novamente</Button>
      </div>
    );
  }

  if (status === "loading" || status === "guest" || denied) {
    return (
      <div
        className={cn(
          "flex min-h-dvh items-center justify-center bg-[var(--color-bg-subtle)]",
          "text-sm text-[var(--color-text-subtle)]"
        )}
        role="status"
        aria-live="polite"
      >
        A carregar…
      </div>
    );
  }

  if (user?.mustChangePassword) {
    return <PasswordResetForce />;
  }

  return (
    <>
      {children}
      {user?.mustCompleteProfile && <FirstLoginWelcomeModal />}
    </>
  );
}
