"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { canOpenAdminPage } from "@/lib/navigation";
import { cn } from "@/lib/utils";

export interface AdminGateProps {
  children: ReactNode;
  accessPath?: string;
}

export function AdminGate({ children, accessPath }: AdminGateProps) {
  const { user, status } = useAuth();
  const router = useRouter();

  const path = usePathname();
  const allowed = !!user && canOpenAdminPage(accessPath ?? path, user);

  useEffect(() => {
    if (status !== "authenticated" || !user) return;
    if (!allowed) {
      router.replace("/dashboard");
    }
  }, [status, user, router, allowed]);

  if (status !== "authenticated" || !user || !allowed) {
    return (
      <div
        className={cn(
          "flex min-h-dvh items-center justify-center bg-[var(--color-bg-subtle)]",
          "text-sm text-[var(--color-text-subtle)]"
        )}
        role="status"
      >
        A verificar permissões…
      </div>
    );
  }

  return <>{children}</>;
}
