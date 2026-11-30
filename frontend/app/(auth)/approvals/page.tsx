"use client";

import { loanPopupsEnabled } from "@/lib/loan-popups";
import { AdminGate } from "@/components/layout/AdminGate";
import { useEffect, useState } from "react";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { approvalDateError, requestedReturnDay } from "@/lib/validations/loan";
import { formatDate } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/shared/Toast";
import { cn } from "@/lib/utils";
import type { PaginatedResponse } from "@/types/api";
import type { Loan } from "@/types/loan";

export default function ApprovalsPage() {
  return <AdminGate><ApprovalsQueue /></AdminGate>;
}

function ApprovalsQueue() {
  const { user: currentUser } = useAuth();
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const { addToast } = useToast();
  const [approveModal, setApproveModal] = useState<Loan | null>(null);
  const [rejectModal, setRejectModal] = useState<Loan | null>(null);
  const [detailModal, setDetailModal] = useState<Loan | null>(null);
  const [dueDate, setDueDate] = useState("");
  const [observation, setObservation] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [dueDateError, setDueDateError] = useState("");
  const [reasonError, setReasonError] = useState(false);

  const [page, setPage] = useState(1);
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [revision, setRevision] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [returning, setReturning] = useState<string | null>(null);

  const pending = loans.filter((l) => l.status === "pending");
  const approved = loans.filter((l) => l.status === "active" || l.status === "overdue");
  const rejected = loans.filter((l) => l.status === "cancelled");

  useEffect(() => {
    let current = true;
    const request = search
      ? api.post<PaginatedResponse<Loan>>("/loans/search", { search, page })
      : api.get<PaginatedResponse<Loan>>(`/loans?page=${page}`);
    request.then(res => {
      if (!current) return;
      setLoans(res.data);
      setTotalPages(res.totalPages);
    }).catch(() => {
      if (!current) return;
      setLoans([]);
      setTotalPages(0);
      addToast({ title: "Erro", message: "Falha ao carregar empréstimos", variant: "error" });
    }).finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [addToast, page, search, revision]);

  function applySearch(value: string) {
    setTerm(value);
    setSearch(value.trim());
    setPage(1);
    setLoading(true);
    setRevision(n => n + 1);
  }

  async function registerReturn(loan: Loan) {
    if (returning || !window.confirm(`Confirmar a devolução de todos os itens de ${loan.borrowerName}?`)) return;
    setReturning(loan.id);
    try {
      await api.put(`/loans/${loan.id}/status`, { status: "returned" });
      addToast({ title: "Devolução registrada", message: "Os itens voltaram ao estoque.", variant: "success" });
      setRevision(n => n + 1);
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao registrar devolução", variant: "error" });
    } finally {
      setReturning(null);
    }
  }

  const requestedDay = approveModal ? requestedReturnDay(approveModal.dueDate) : "";
  const requestedError = approveModal ? approvalDateError(requestedDay, approveModal.loanDate) : "";

  async function handleApprove() {
    if (!approveModal) return;
    const error = approvalDateError(dueDate, approveModal.loanDate);
    if (error) { setDueDateError(error); return; }
    try {
      await api.put(`/loans/${approveModal.id}/status`, {
        status: "active",
        dueDate: dueDate === requestedDay ? undefined : new Date(dueDate + "T12:00:00Z").toISOString(),
        labObservation: observation || undefined,
      });
      if (loanPopupsEnabled(currentUser?.id)) addToast({ title: "Aprovado", message: "Empréstimo aprovado com sucesso", variant: "success" });
      setApproveModal(null);
      setDueDate("");
      setObservation("");
      setRevision(n => n + 1);
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao aprovar", variant: "error" });
    }
  }

  async function handleReject() {
    if (!rejectReason.trim()) { setReasonError(true); return; }
    if (!rejectModal) return;
    try {
      await api.put(`/loans/${rejectModal.id}/status`, {
        status: "cancelled",
        labObservation: rejectReason,
      });
      if (loanPopupsEnabled(currentUser?.id)) addToast({ title: "Rejeitado", message: "Empréstimo rejeitado", variant: "info" });
      setRejectModal(null);
      setRejectReason("");
      setRevision(n => n + 1);
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao rejeitar", variant: "error" });
    }
  }

  return (
    <div>
      <PageHeader
        title="Aprovações"
        description="Pedidos de empréstimo aguardando decisão do laboratório."
      />

      <form role="search" className="mb-5 flex flex-wrap items-end gap-2"
        onSubmit={event => { event.preventDefault(); applySearch(term); }}>
        <label className="flex flex-1 flex-col gap-1 text-sm">
          Nome, e-mail ou CPF do solicitante
          <input type="search" value={term} maxLength={254} onChange={event => setTerm(event.target.value)}
            className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2" />
        </label>
        <Button type="submit">Buscar</Button>
        {search && <Button variant="secondary" onClick={() => applySearch("")}>Limpar busca</Button>}
      </form>

      {/* Counter Cards */}
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-[var(--color-border-strong)]">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Pendentes</p>
          <p className="mt-1.5 text-3xl font-bold text-[var(--color-warning)]">{pending.length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-[var(--color-border-strong)]">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Aprovados</p>
          <p className="mt-1.5 text-3xl font-bold text-[var(--color-success)]">{approved.length}</p>
        </div>
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md hover:border-[var(--color-border-strong)]">
          <p className="text-sm font-medium text-[var(--color-text-subtle)]">Rejeitados</p>
          <p className="mt-1.5 text-3xl font-bold text-[var(--color-danger)]">{rejected.length}</p>
        </div>
      </div>

      {/* Pending List */}
      {loading ? (
        <div className="p-8 text-center text-sm text-[var(--color-text-subtle)]">Carregando solicitações...</div>
      ) : pending.length === 0 ? (
        <EmptyState
          title={search && !loans.length ? "Nenhum empréstimo encontrado" : "Nenhum pedido pendente"}
          description={search && !loans.length ? "Confira o nome, o e-mail ou o CPF informado." : "Não há pedidos pendentes nesta página."}
        />
      ) : (
        <ul className="space-y-4">
          {pending.map((loan) => {
            const isSelf = String(currentUser?.id) === String(loan.borrowerId);
            return (
              <li key={loan.id} className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 shadow-sm">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold text-[var(--color-text)]">
                        {loan.items.map((i) => i.inventoryItemName).join(", ")}
                      </h2>
                      <LoanStatusBadge status={loan.status} />
                      <span className="rounded-full bg-[var(--color-bg-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--color-text-subtle)]">
                        Qtd: {loan.items.reduce((a, i) => a + i.quantity, 0)}
                      </span>
                      {isSelf && (
                        <span className="rounded-full border border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] px-2.5 py-0.5 text-xs font-semibold text-[var(--color-warning)]">
                          Seu pedido (Auto-aprovação bloqueada)
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-[var(--color-text-subtle)]">
                      {loan.borrowerName} · Data: {formatDate(loan.loanDate)}
                    </p>

                    {/* Student message */}
                    {loan.notes && (
                      <div className="mt-3 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
                        {loan.notes}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
                    <button type="button" onClick={() => setDetailModal(loan)} className="rounded-lg px-3 py-1.5 text-sm font-medium text-[var(--color-primary)] transition-colors hover:bg-[var(--color-bg-subtle)]">
                      Detalhes
                    </button>
                    <button type="button" onClick={() => setRejectModal(loan)} className="rounded-lg px-3 py-1.5 text-sm font-medium text-[var(--color-danger)] transition-colors hover:bg-red-50">
                      Rejeitar
                    </button>
                    <button
                      type="button"
                      disabled={isSelf}
                      onClick={() => {
                        if (isSelf) return;
                        setDueDate("");
                        setObservation("");
                        setApproveModal(loan);
                        setDueDateError("");
                      }}
                      className={cn(
                        "rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors",
                        isSelf
                          ? "cursor-not-allowed bg-neutral-200 text-neutral-400 dark:bg-neutral-800 dark:text-neutral-600"
                          : "bg-[var(--color-primary)] text-white hover:bg-[var(--color-primary-hover)]"
                      )}
                      title={isSelf ? "Não é possível auto-aprovar seu próprio empréstimo" : "Aprovar"}
                    >
                      Aprovar
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {!loading && approved.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 font-semibold">Aguardando devolução</h2>
          <ul className="space-y-2">
            {approved.map(loan => (
              <li key={loan.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--color-border)] p-3">
                <div>
                  <strong>{loan.borrowerName}</strong>
                  <p>{loan.items.map(item => `${item.quantity} × ${item.inventoryItemName}`).join(", ")}</p>
                  <LoanStatusBadge status={loan.pastDue ? "overdue" : loan.status} />
                </div>
                <Button variant="secondary" disabled={returning !== null} onClick={() => registerReturn(loan)}>Registrar devolução</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!loading && search && loans.some(loan => loan.status === "returned" || loan.status === "cancelled") && (
        <section className="mt-6">
          <h2 className="mb-3 font-semibold">Empréstimos encerrados</h2>
          <ul className="space-y-2">
            {loans.filter(loan => loan.status === "returned" || loan.status === "cancelled").map(loan => (
              <li key={loan.id} className="flex flex-wrap items-center gap-3">
                <span>{loan.borrowerName} · {formatDate(loan.loanDate)}</span>
                <LoanStatusBadge status={loan.status} />
                <Button variant="secondary" onClick={() => setDetailModal(loan)}>Detalhes</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {totalPages > 1 && (
        <nav aria-label="Páginas de empréstimos" className="mt-4 flex items-center gap-3">
          <Button variant="secondary" disabled={page <= 1 || returning !== null} onClick={() => setPage(page - 1)}>Anterior</Button>
          {page} / {totalPages}
          <Button variant="secondary" disabled={page >= totalPages || returning !== null} onClick={() => setPage(page + 1)}>Próxima</Button>
        </nav>
      )}

      {/* Detail Modal */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in" onClick={() => setDetailModal(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl animate-slide-up" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Detalhes do empréstimo</h2>
            <dl className="mt-4 space-y-3 text-sm">
              <div><dt className="text-[var(--color-text-subtle)]">Item</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.items.map((i) => i.inventoryItemName).join(", ")}</dd></div>
              <div><dt className="text-[var(--color-text-subtle)]">Solicitante</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.borrowerName}</dd></div>
              <div><dt className="text-[var(--color-text-subtle)]">Quantidade</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.items.reduce((a, i) => a + i.quantity, 0)}</dd></div>
              <div><dt className="text-[var(--color-text-subtle)]">Data da solicitação</dt> <dd className="font-medium text-[var(--color-text)]">{formatDate(detailModal.createdAt)}</dd></div>
              {detailModal.notes && <div><dt className="text-[var(--color-text-subtle)]">Mensagem do aluno</dt><dd className="mt-1 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-[var(--color-text)]">{detailModal.notes}</dd></div>}
            </dl>
            <div className="mt-6 flex justify-end">
              <Button type="button" variant="secondary" onClick={() => setDetailModal(null)}>Fechar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Approve Modal */}
      {approveModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in" onClick={() => setApproveModal(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl animate-slide-up" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Aprovar empréstimo</h2>
            <div className="mt-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
              <strong>{approveModal.items.map((i) => `${i.inventoryItemName} × ${i.quantity}`).join(", ")}</strong>
              <span className="text-[var(--color-text-subtle)]"> — {approveModal.borrowerName}</span>
            </div>
            {approveModal.notes && (
              <div className="mt-3 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
                {approveModal.notes}
              </div>
            )}
            <div className="mt-4 space-y-4">
              <div>
                <p className="mb-1 text-sm">Data solicitada: {requestedDay.split("-").reverse().join("/")}</p>
                <button type="button" disabled={Boolean(requestedError)} className="mb-2 text-sm text-[var(--color-primary)] underline disabled:opacity-50"
                  onClick={() => { setDueDate(requestedDay); setDueDateError(""); }}>
                  Usar data solicitada
                </button>
                {requestedError && <p className="mb-2 text-sm text-[var(--color-text-subtle)]">{requestedError}</p>}
                <label htmlFor="approve-date" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Data de devolução *</label>
                <input id="approve-date" type="date" value={dueDate} onChange={(e) => { setDueDate(e.target.value); setDueDateError(""); }}
                  className={`w-full rounded-lg border px-4 py-2.5 text-sm focus:outline-none focus:ring-1 ${dueDateError ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"}`}
                />
                {dueDateError && <p className="mt-1 text-xs text-[var(--color-danger)]">{dueDateError}</p>}
              </div>
              <div>
                <label htmlFor="approve-obs" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Observação (opcional)</label>
                <textarea id="approve-obs" rows={2} value={observation} onChange={(e) => setObservation(e.target.value)} placeholder="Mensagem para o aluno..."
                  className="w-full rounded-lg border border-[var(--color-border)] px-4 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
                />
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setApproveModal(null)}>Cancelar</Button>
              <Button type="button" onClick={handleApprove}>Aprovar</Button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in" onClick={() => setRejectModal(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl animate-slide-up" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Rejeitar empréstimo</h2>
            {rejectModal.notes && (
              <div className="mt-3 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-sm text-[var(--color-text)]">
                <p className="text-xs font-semibold text-[var(--color-text-subtle)]">Mensagem do aluno:</p>
                {rejectModal.notes}
              </div>
            )}
            <div className="mt-4">
              <label htmlFor="reject-reason" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Motivo da rejeição *</label>
              <textarea id="reject-reason" rows={3} value={rejectReason} onChange={(e) => { setRejectReason(e.target.value); setReasonError(false); }}
                placeholder="Ex: Período muito longo, item em manutenção..."
                className={`w-full rounded-lg border px-4 py-2.5 text-sm focus:outline-none focus:ring-1 ${reasonError ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"}`}
              />
              {reasonError && <p className="mt-1 text-xs text-[var(--color-danger)]">Informe o motivo da rejeição</p>}
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setRejectModal(null)}>Cancelar</Button>
              <button type="button" onClick={handleReject} className="rounded-xl bg-[var(--color-danger)] px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-700 active:scale-[0.98]">
                Rejeitar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
