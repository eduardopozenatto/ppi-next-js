"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { EditPendingLoan } from "@/components/loans/EditPendingLoan";
import { LoanReturnDetails } from "@/components/loans/LoanReturnDetails";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { formatDate } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import { useAuth } from "@/hooks/useAuth";
import type { ApiResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

type Tab = "active" | "history";

const ACTIVE_STATUSES = ["active", "pending", "in_review", "overdue"];
const HISTORY_STATUSES = ["returned", "cancelled"];

export default function LoansListPage() {
  const [tab, setTab] = useState<Tab>("active");
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const { addToast } = useToast();
  const { user } = useAuth();
  const [editModal, setEditModal] = useState<Loan | null>(null);
  const [cancelModal, setCancelModal] = useState<Loan | null>(null);

  const loanUpdate = useLoanUpdate("loans");
  const fetchVersion = useRef(0);
  const initialLoad = useRef(true);
  const fetchLoans = useCallback(async (showError = true) => {
    const version = ++fetchVersion.current;
    try {
      const response = await api.get<ApiResponse<Loan[]>>("/loans");
      if (version === fetchVersion.current) setLoans(response.data ?? []);
    } catch {
      if (showError && version === fetchVersion.current) {
        addToast({ title: "Erro", message: "Falha ao carregar empréstimos", variant: "error" });
      }
    } finally {
      if (version === fetchVersion.current) {
        initialLoad.current = false;
        setLoading(false);
      }
    }
  }, [addToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchLoans(initialLoad.current); }, 0);
    return () => {
      window.clearTimeout(timer);
      fetchVersion.current += 1;
    };
  }, [fetchLoans, loanUpdate]);

  const activeLoans = loans.filter((l) => ACTIVE_STATUSES.includes(l.status));
  const historyLoans = loans.filter((l) => HISTORY_STATUSES.includes(l.status));
  const currentLoans = tab === "active" ? activeLoans : historyLoans;

  async function handleCancel() {
    if (!cancelModal) return;
    try {
      await api.post(`/loans/${cancelModal.id}/cancel`);
      addToast({ title: "Cancelado", message: "Empréstimo cancelado", variant: "info" });
      setCancelModal(null);
      await fetchLoans();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao cancelar", variant: "error" });
    }
  }

  return (
    <div>
      <PageHeader
        title="Meus Empréstimos"
      />

      {/* Tabs */}
      <div className="mb-5 flex flex-wrap border-b border-[var(--color-border)]">
        <button
          type="button"
          aria-pressed={tab === "active"}
          onClick={() => setTab("active")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
            tab === "active"
              ? "border-[var(--color-primary)] text-[var(--color-text)]"
              : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"
          }`}
        >
          Ativos ({activeLoans.length})
        </button>
        <button
          type="button"
          aria-pressed={tab === "history"}
          onClick={() => setTab("history")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold transition-colors ${
            tab === "history"
              ? "border-[var(--color-primary)] text-[var(--color-text)]"
              : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"
          }`}
        >
          Histórico ({historyLoans.length})
        </button>
      </div>

      {/* Loan List */}
      {loading ? (
        <div className="p-8 text-center text-sm text-[var(--color-text-subtle)]">Carregando empréstimos...</div>
      ) : currentLoans.length === 0 ? (
        <EmptyState
          title="Nenhum empréstimo encontrado"
          description={tab === "active" ? "Você não possui empréstimos ativos." : "Nenhum empréstimo no histórico."}
        />
      ) : (
        <div className="space-y-4">
          {currentLoans.map((loan) => (
            <article
              key={loan.id}
              className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4"
            >
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-[var(--color-text)]">
                  {loan.items.map((i) => `${i.inventoryItemName} × ${i.quantity}`).join(", ")}
                </h2>
                <LoanStatusBadge status={loan.status} />
                {loan.returnedLate && loan.status === "returned" && (
                  <span className="rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-warning)]">
                    Com atraso
                  </span>
                )}
              </div>

              <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
                {loan.loanDate && (
                  <p className="text-[var(--color-text-subtle)]">
                    <span className="font-medium text-[var(--color-text)]">Empréstimo:</span> {formatDate(loan.loanDate)}
                  </p>
                )}
                {loan.dueDate && (
                  <p className="text-[var(--color-text-subtle)]">
                    <span className="font-medium text-[var(--color-text)]">Devolução prevista:</span> {formatDate(loan.dueDate)}
                  </p>
                )}
                {loan.returnedDate && (
                  <p className={loan.returnedLate ? "text-[var(--color-warning)]" : "text-[var(--color-success)]"}>
                    <span className="font-medium">Devolvido em:</span> {formatDate(loan.returnedDate)}
                  </p>
                )}
              </div>

              {/* Student message */}
              {loan.notes && (
                <div className="mt-3 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
                  <p className="text-xs font-semibold text-[var(--color-text-subtle)]">Mensagem do aluno:</p>
                  {loan.notes}
                </div>
              )}

              {/* Lab observation */}
              {loan.labObservation && (
                <div className="mt-2 rounded-lg border-l-4 border-l-[var(--color-success)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
                  <p className="text-xs font-semibold text-[var(--color-text-subtle)]">Observação do laboratorista:</p>
                  {loan.labObservation}
                </div>
              )}

              <LoanReturnDetails loan={loan} />

              {/* Overdue alert */}
              {loan.status === "overdue" && (
                <div className="mt-2 rounded-lg border-l-4 border-l-[var(--color-danger)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-danger)]">
                  ⚠️ Este item está com a devolução atrasada. Regularize a situação o mais rápido possível.
                </div>
              )}

              {/* Actions for Pending status */}
              {(loan.status === "pending" || loan.status === "in_review") && user && String(loan.borrowerId) === String(user.id) && (
                <div className="mt-4 flex gap-2">
                  {loan.status === "pending" && (
                    <Button type="button" variant="secondary" onClick={() => setEditModal(loan)}>
                      ✎ Editar
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setCancelModal(loan)}
                    className="rounded-xl border border-[var(--color-danger)] px-4 py-2 text-sm font-semibold text-[var(--color-danger)] transition-colors hover:bg-red-50"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}

      {editModal && (
        <EditPendingLoan key={editModal.id} loan={editModal}
          locked={loans.some(loan => loan.id === editModal.id && loan.status !== "pending")}
          onClose={() => setEditModal(null)}
          onSaved={() => {
            setEditModal(null);
            addToast({ title: "Salvo", message: "Empréstimo atualizado", variant: "success" });
            void fetchLoans();
          }}
          onLocked={() => {
            setEditModal(null);
            addToast({ title: "Pedido atualizado", message: "Somente pedidos pendentes podem ser editados.", variant: "info" });
            void fetchLoans();
          }} />
      )}

      {/* Cancel Modal */}
      {cancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setCancelModal(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Cancelar empréstimo</h2>
            <p className="mt-2 text-sm text-[var(--color-text-subtle)]">Deseja cancelar o empréstimo? Você poderá criar outro depois.</p>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setCancelModal(null)}>Cancelar</Button>
              <button type="button" onClick={handleCancel}
                className="rounded-xl bg-[var(--color-danger)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700">
                Cancelar empréstimo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
