"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { PageHeader } from "@/components/shared/PageHeader";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { useAuth } from "@/hooks/useAuth";
import { api, ApiRequestError } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

type Summary = { awaitingDecisionCount: number };

export default function OperationalDashboardPage() {
  const { user, refreshUser } = useAuth();
  const [summary, setSummary] = useState<Summary>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const loanUpdate = useLoanUpdate("queue");
  const ready = !!user && !user.mustChangePassword && !user.mustCompleteProfile;

  useEffect(() => {
    if (!ready) return;
    let current = true;

    api.get<ApiResponse<Summary>>("/dashboard/summary", { cache: "no-store" })
      .then(({ data }) => {
        if (!current) return;
        setSummary(data);
        setError(false);
      })
      .catch((requestError: unknown) => {
        if (!current) return;
        setSummary(undefined);
        setError(true);
        if (requestError instanceof ApiRequestError &&
            (requestError.statusCode === 401 || requestError.statusCode === 403)) {
          void refreshUser();
        }
      });

    return () => { current = false; };
  }, [ready, user?.id, loanUpdate, attempt, refreshUser]);

  if (!ready) return null;

  return (
    <div>
      <PageHeader title="Painel operacional" />
      <section aria-labelledby="awaiting-decision" className="max-w-sm rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4">
        <h2 id="awaiting-decision" className="text-sm font-semibold">Pedidos aguardando decisão</h2>
        {error ? (
          <div className="mt-2 space-y-2">
            <p role="status" className="text-sm">Não foi possível consultar os pedidos.</p>
            <Button variant="secondary" className="w-auto sm:min-w-0" onClick={() => {
              setError(false);
              setAttempt(value => value + 1);
            }}>Tentar novamente</Button>
          </div>
        ) : summary ? (
          <p className="mt-1 text-3xl font-semibold tabular-nums">{summary.awaitingDecisionCount}</p>
        ) : (
          <p role="status" className="mt-2 text-sm text-[var(--color-text-subtle)]">Carregando pedidos…</p>
        )}
        {user.userPermissions.aprovar_emprestimos === true && (
          <Link href="/approvals" className="mt-3 inline-block text-sm font-semibold text-[var(--color-primary)] hover:underline">
            Abrir aprovações
          </Link>
        )}
      </section>
    </div>
  );
}
