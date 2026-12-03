"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { cn } from "@/lib/utils";
import { Button } from "@/components/Button/Button";
import { inventoryReturnPath } from "@/lib/inventory-links";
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
  const denied = status === "authenticated" && inventoryManagement &&
    user?.userPermissions.manipular_estoque !== true;

  useEffect(() => {
    if (status === "guest") {
      const returnTo = inventoryReturnPath(path);
      router.replace(returnTo ? `/login?${new URLSearchParams({ retorno: returnTo })}` : "/login");
    } else if (denied) {
      router.replace("/dashboard");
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
