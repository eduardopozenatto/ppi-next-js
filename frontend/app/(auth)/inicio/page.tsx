"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";

export default function SessionStartPage() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!user || user.mustChangePassword || user.mustCompleteProfile) return;
    router.replace(user.userPermissions.consultar_dashboard_operacional === true
      ? "/admin/dashboard"
      : "/dashboard");
  }, [router, user]);

  if (user?.mustCompleteProfile) return null;

  return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Abrindo seu painel…</p>;
}
