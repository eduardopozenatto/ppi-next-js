"use client";

import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { Input } from "@/components/Input/Input";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { AdminGate } from "@/components/layout/AdminGate";
import { useCallback, useEffect, useRef, useState } from "react";
import { ReturnDateInput } from "@/components/loans/ReturnDateInput";
import { LoanReturnDetails } from "@/components/loans/LoanReturnDetails";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { approvalDateError, displayReturnDay, parseReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import { formatDate } from "@/lib/utils";
import { api, ApiRequestError } from "@/lib/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/shared/Toast";
import { BorrowerLoanHistory } from "./BorrowerLoanHistory";
import { ApprovalsActions } from "./ApprovalsActions";
import { ReturnSchedule, type ReturnSchedulePosition } from "./ReturnSchedule";
import type { ApiResponse, PaginatedResponse } from "@/types/api";
import type { Loan, LoanReturnCondition } from "@/types/loan";

export default function ApprovalsPage() {
  return <AdminGate><ApprovalsQueue /></AdminGate>;
}

function ApprovalsQueue() {
  const { user: currentUser, refreshUser } = useAuth();
  const [view, setView] = useState<"queue" | "returns">("queue");
  const [schedule, setSchedule] = useState<ReturnSchedulePosition>({ group: "today", page: 1 });
  const returnsView = useRef<HTMLButtonElement>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [loading, setLoading] = useState(true);
  const { addToast } = useToast();
  const queueUpdate = useLoanUpdate("queue");
  const [latest, setLatest] = useState<Loan | null>(null);
  const [selected, setSelected] = useState<Loan | null>(null);
  const selectedId = selected?.id;
  const changedLoan = latest?.id === selectedId && latest?.updatedAt !== selected?.updatedAt ? latest : null;
  const [action, setAction] = useState<"review" | "approve" | "reject" | "return" | "history">("review");
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const returningFromHistory = useRef(false);
  const searchField = useRef<HTMLInputElement>(null);
  const [actionError, setActionError] = useState("");
  const [saving, setSaving] = useState(false);
  const approveModal = action === "approve" ? selected : null;
  const rejectModal = action === "reject" ? selected : null;
  const returnModal = action === "return" ? selected : null;
  const historyLoan = action === "history" ? selected : null;
  const detailModal = action === "review" ? selected : null;

  useEffect(() => {
    const element = dialog.current;
    const fallback = view === "queue" ? searchField.current : returnsView.current;
    if (!selected || !element) return;
    element.showModal();
    return () => {
      element.close();
      if (trigger.current?.isConnected) trigger.current.focus();
      else fallback?.focus();
    };
  }, [selected, view]);

  useEffect(() => {
    if (action === "review" && returningFromHistory.current) {
      returningFromHistory.current = false;
      document.getElementById("open-borrower-history")?.focus();
    }
    if (action === "approve") document.getElementById("approve-date")?.focus();
    if (action === "return") document.getElementById("return-condition")?.focus();
    if (action === "reject") document.getElementById("reject-reason")?.focus();
  }, [action]);

  const [dueDate, setDueDate] = useState("");
  const [returnCondition, setReturnCondition] = useState<LoanReturnCondition>("normal");
  const [damagedQuantities, setDamagedQuantities] = useState<Record<string, string>>({});
  const [returnObservation, setReturnObservation] = useState("");
  const [observation, setObservation] = useState("");
  const [rejectReason, setRejectReason] = useState("");
  const [dueDateError, setDueDateError] = useState("");
  const [reasonError, setReasonError] = useState(false);

  const [page, setPage] = useState(1);
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [borrower, setBorrower] = useState<Pick<Loan, "borrowerId" | "borrowerName" | "borrowerEmail"> | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [total, setTotal] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const hasFilters = Boolean(search || borrower || statusFilter);
  const [revision, setRevision] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const handleAccessDenied = useCallback(() => {
    setSelected(null);
    setLatest(null);
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (!selectedId) return;
    let current = true;
    api.get<ApiResponse<Loan>>(`/loans/queue/${selectedId}`)
      .then(response => { if (current) setLatest(response.data); })
      .catch(error => {
        if (current && error instanceof ApiRequestError && (error.statusCode === 401 || error.statusCode === 403)) {
          handleAccessDenied();
        }
      });
    return () => { current = false; };
  }, [selectedId, queueUpdate, revision, handleAccessDenied]);


  const pending = loans.filter(l => l.status === "pending" || l.status === "in_review");
  const approved = loans.filter((l) => l.status === "active" || l.status === "overdue");
  const rejected = loans.filter((l) => l.status === "cancelled");

  useEffect(() => {
    if (view !== "queue") return;
    let current = true;
    const request = hasFilters
      ? api.post<PaginatedResponse<Loan>>("/loans/search", {
          search: search || undefined,
          borrowerId: borrower?.borrowerId,
          status: statusFilter || undefined,
          page,
        })
      : api.get<PaginatedResponse<Loan>>(`/loans/queue?page=${page}`);
    let needsAnotherPage = false;
    request.then(res => {
      if (!current) return;
      const lastPage = Math.max(1, res.totalPages);
      if (page > lastPage) {
        needsAnotherPage = true;
        setPage(lastPage);
        return;
      }
      setLoans(res.data);
      setTotal(res.total);
      setLoadError(false);
      setTotalPages(res.totalPages);
    }).catch(error => {
      if (!current) return;
      if (error instanceof ApiRequestError && (error.statusCode === 401 || error.statusCode === 403)) {
        setLoans([]);
        handleAccessDenied();
        setTotal(0);
        setTotalPages(0);
      }
      setLoadError(true);
    }).finally(() => { if (current && !needsAnotherPage) setLoading(false); });
    return () => { current = false; };
  }, [borrower, hasFilters, page, search, statusFilter, revision, queueUpdate, view, handleAccessDenied]);

  function refreshQueue() {
    setLoading(true);
    setRevision(n => n + 1);
  }

  function applySearch(value: string) {
    setTerm(value);
    setSearch(value.trim());
    setBorrower(null);
    setPage(1);
    refreshQueue();
  }

  function closeHistory() {
    returningFromHistory.current = true;
    setAction("review");
  }

  function filterByBorrower(loan: Loan) {
    setView("queue");
    applySearch("");
    setBorrower({ borrowerId: loan.borrowerId, borrowerName: loan.borrowerName, borrowerEmail: loan.borrowerEmail });
    setSelected(null);
  }

  function openLoan(loan: Loan, button: HTMLButtonElement) {
    trigger.current = button;
    setLatest(null);
    setActionError("");
    setAction("review");
    setDueDate("");
    setDueDateError("");
    setReturnCondition("normal");
    setDamagedQuantities({});
    setReturnObservation("");
    setObservation("");
    setRejectReason("");
    setReasonError(false);
    setSelected(loan);
  }

  async function updateReviewOrReturn(loan: Loan, status: "in_review" | "returned") {
    if (saving || changedLoan) return;
    const withDamage = status === "returned" && returnCondition === "damaged";
    const damagedItems = withDamage ? loan.items.flatMap(item => {
      if (!item.id) return [];
      const quantity = Number(damagedQuantities[item.id] ?? 0);
      return quantity === 0 ? [] : [{ loanItemId: item.id, quantity, borrowed: item.quantity }];
    }) : [];
    if (withDamage && (!damagedItems.length || damagedItems.some(item =>
      !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > item.borrowed))) {
      setActionError("Informe quantas unidades foram danificadas, respeitando a quantidade de cada material.");
      return;
    }
    setActionError("");
    setSaving(true);
    try {
      await api.put(`/loans/${loan.id}/status`, {
        status,
        expectedUpdatedAt: loan.updatedAt,
        ...(status === "returned" && { returnCondition, returnObservation }),
        ...(withDamage && { damagedItems: damagedItems.map(({ loanItemId, quantity }) => ({ loanItemId, quantity })) }),
      });
      if (status === "returned" && view === "returns") trigger.current = null;
      setSelected(null);
      if (loanPopupsEnabled(currentUser?.id)) {
        addToast({
          title: status === "returned" ? "Devolução registrada" : "Análise iniciada",
          variant: "success",
        });
      }
      refreshQueue();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao atualizar o empréstimo");
      setRevision(n => n + 1);
    } finally {
      setSaving(false);
    }
  }

  const requestedDay = approveModal ? requestedReturnDay(approveModal.dueDate) : "";
  const requestedError = approveModal ? approvalDateError(requestedDay, approveModal.loanDate) : "";

  async function handleApprove() {
    if (!approveModal || saving || changedLoan) return;
    const day = parseReturnDay(dueDate);
    const error = dueDate && !day ? "Informe uma data válida no formato DD/MM/AAAA." : approvalDateError(day, approveModal.loanDate);
    if (error) { setDueDateError(error); return; }
    setActionError("");
    setSaving(true);
    try {
      await api.put(`/loans/${approveModal.id}/status`, {
        status: "active",
        expectedUpdatedAt: approveModal.updatedAt,
        dueDate: day === requestedDay ? undefined : new Date(day + "T12:00:00Z").toISOString(),
        labObservation: observation || undefined,
      });
      if (loanPopupsEnabled(currentUser?.id)) addToast({ title: "Aprovado", message: "Empréstimo aprovado com sucesso", variant: "success" });
      setSelected(null);
      setDueDate("");
      setObservation("");
      refreshQueue();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao aprovar");
      setRevision(n => n + 1);
    } finally {
      setSaving(false);
    }
  }

  async function handleReject() {
    if (!rejectReason.trim()) { setReasonError(true); return; }
    if (!rejectModal || saving || changedLoan) return;
    setActionError("");
    setSaving(true);
    try {
      await api.put(`/loans/${rejectModal.id}/status`, {
        status: "cancelled",
        expectedUpdatedAt: rejectModal.updatedAt,
        labObservation: rejectReason,
      });
      if (loanPopupsEnabled(currentUser?.id)) addToast({ title: "Rejeitado", message: "Empréstimo rejeitado", variant: "info" });
      setSelected(null);
      setRejectReason("");
      refreshQueue();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Falha ao rejeitar");
      setRevision(n => n + 1);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Aprovações"
        className="mb-3 pb-2 sm:mb-3"
      />

      <div role="group" aria-label="Visualização dos empréstimos" className="mb-4 flex flex-wrap border-b border-[var(--color-border)]">
        <button type="button" aria-pressed={view === "queue"}
          onClick={() => setView("queue")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] ${view === "queue" ? "border-[var(--color-primary)]" : "border-transparent text-[var(--color-text-subtle)]"}`}>
          Fila de empréstimos
        </button>
        <button type="button" ref={returnsView} aria-pressed={view === "returns"}
          onClick={() => setView("returns")}
          className={`min-h-11 border-b-2 px-4 py-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] ${view === "returns" ? "border-[var(--color-primary)]" : "border-transparent text-[var(--color-text-subtle)]"}`}>
          Devoluções
        </button>
      </div>

      {view === "returns" ? (
        <ReturnSchedule position={schedule} onNavigate={setSchedule} queueUpdate={queueUpdate}
          revision={revision} onOpen={openLoan} onAccessDenied={handleAccessDenied} />
      ) : (
        <div>
          <form role="search" aria-label="Buscar empréstimos por solicitante" className="mb-3 flex flex-wrap items-end gap-2"
            onSubmit={event => { event.preventDefault(); applySearch(term); }}>
            <div className="w-full">
              <Input ref={searchField} label="Solicitante" type="search" placeholder="Nome, e-mail ou CPF" value={term} maxLength={254} onChange={event => setTerm(event.target.value)} />
            </div>
            <label className="flex w-full flex-col gap-1.5 text-sm font-medium sm:w-auto">
              Situação
              <select value={statusFilter} onChange={event => {
                setStatusFilter(event.target.value);
                setPage(1);
                refreshQueue();
              }} className="min-h-11 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                <option value="">Todas</option>
                <option value="pending">Pendente</option>
                <option value="in_review">Em análise</option>
                <option value="in_progress">Em empréstimo (inclui atrasados)</option>
                <option value="returned">Devolvido</option>
                <option value="cancelled">Cancelado</option>
              </select>
            </label>
            <Button type="submit">Buscar</Button>
            {hasFilters && <Button variant="secondary" onClick={() => { setStatusFilter(""); applySearch(""); }}>Limpar filtros</Button>}
          </form>

          {borrower && (
            <p className="mb-2 break-words text-sm">
              Solicitante selecionado: <strong>{borrower.borrowerName}</strong> ({borrower.borrowerEmail})
              <Button variant="ghost" onClick={() => applySearch("")}>Remover solicitante</Button>
            </p>
          )}
          <p aria-live="polite" className="mb-2 text-sm text-[var(--color-text-subtle)]">
            {!loading && !loadError && `${total} resultados. `}Nesta página: {pending.length} aguardando decisão · {approved.length} em empréstimo · {rejected.length} rejeitados
          </p>
          {loadError && (
            <div className="mb-3 space-y-2">
              <p role="alert">Falha ao atualizar empréstimos.</p>
              <Button variant="secondary" onClick={refreshQueue}>Tentar novamente</Button>
            </div>
          )}
          {loading ? (
            <p role="status">Carregando solicitações...</p>
          ) : loadError && loans.length === 0 ? null : loans.length === 0 ? (
            <EmptyState title="Nenhum empréstimo encontrado" description={hasFilters ? "Revise ou limpe os filtros para ampliar a busca." : "Os pedidos aparecerão aqui."} />
          ) : (
            <ul aria-label="Fila de empréstimos" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
              {loans.map(loan => (
                <li key={loan.id}>
                  <button type="button" aria-haspopup="dialog"
                    onClick={event => openLoan(loan, event.currentTarget)}
                    className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 py-3 text-left text-sm hover:bg-[var(--color-bg-subtle)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] md:py-1.5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_9rem_7rem]">
                    <strong className="break-words font-semibold">{loan.borrowerName}</strong>
                    <span className="row-start-2 truncate text-[var(--color-text-subtle)] md:row-start-auto">
                      {loan.items[0]?.quantity} × {loan.items[0]?.inventoryItemName}
                      {loan.items.length > 1 && ` · +${loan.items.length - 1}`}
                    </span>
                    <span className="col-start-2 row-start-2 whitespace-nowrap text-xs tabular-nums text-[var(--color-text-subtle)] md:col-auto md:row-auto">
                      Até {requestedReturnDay(loan.dueDate).split("-").reverse().join("/")}
                    </span>
                    <span className="col-start-2 row-start-1 justify-self-end md:col-auto md:row-auto">
                      <LoanStatusBadge status={loan.pastDue ? "overdue" : loan.status} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {totalPages > 1 && (
            <nav aria-label="Páginas de empréstimos" className="mt-4 flex items-center gap-3">
              <Button variant="secondary" disabled={page <= 1 || loading} onClick={() => { setLoading(true); setPage(page - 1); }}>Anterior</Button>
              {page} / {totalPages}
              <Button variant="secondary" disabled={page >= totalPages || loading} onClick={() => { setLoading(true); setPage(page + 1); }}>Próxima</Button>
            </nav>
          )}
        </div>
      )}

      {selected && (
        <dialog ref={dialog} aria-labelledby="review-title"
          onCancel={event => {
            event.preventDefault();
            if (historyLoan) { closeHistory(); return; }
            if (!saving) setSelected(null);
          }}
          className="fixed inset-0 m-auto max-h-[90dvh] w-[min(32rem,94vw)] overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-5 text-[var(--color-text)] shadow-xl backdrop:bg-black/50">
          {changedLoan && (
            <div className="mb-4 rounded-lg border border-[var(--color-border)] p-3">
              <p role="status" className="mb-2 text-sm">O pedido foi atualizado. Situação atual: <LoanStatusBadge status={changedLoan.status} /></p>
              <Button variant="secondary" disabled={saving} onClick={() => {
                setSelected(changedLoan);
                setAction("review");
                setActionError("");
              }}>Conferir pedido atualizado</Button>
            </div>
          )}
          {detailModal && (
            <div>
              <h2 id="review-title" className="text-lg font-semibold text-[var(--color-text)]">Detalhes do empréstimo</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <div><dt className="text-[var(--color-text-subtle)]">Item</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.items.map((i) => `${i.quantity} × ${i.inventoryItemName}`).join(", ")}</dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Solicitante</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.borrowerName}
                  <span className="block break-all font-normal">{detailModal.borrowerEmail}</span>
                </dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Quantidade</dt> <dd className="font-medium text-[var(--color-text)]">{detailModal.items.reduce((a, i) => a + i.quantity, 0)}</dd></div>
                <div><dt className="text-[var(--color-text-subtle)]">Data da solicitação</dt> <dd className="font-medium text-[var(--color-text)]">{formatDate(detailModal.createdAt)}</dd></div>
                {(detailModal.status === "active" || detailModal.status === "overdue") && (
                  <div><dt className="text-[var(--color-text-subtle)]">Devolução prevista</dt><dd className="font-medium">{displayReturnDay(requestedReturnDay(detailModal.dueDate))}</dd></div>
                )}
                {detailModal.notes && <div><dt className="text-[var(--color-text-subtle)]">Mensagem do aluno</dt><dd className="mt-1 rounded-lg border-l-4 border-l-[var(--color-primary)] bg-[var(--color-bg-subtle)] p-3 text-[var(--color-text)]">{detailModal.notes}</dd></div>}
              </dl>
              <LoanReturnDetails loan={detailModal} />
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                {borrower?.borrowerId !== detailModal.borrowerId && (
                  <Button variant="secondary" disabled={saving} onClick={() => filterByBorrower(detailModal)}>Ver empréstimos deste aluno</Button>
                )}
                <Button id="open-borrower-history" variant="secondary" disabled={saving} onClick={() => { setActionError(""); setAction("history"); }}>Histórico do solicitante</Button>
                <Button variant="secondary" disabled={saving} onClick={() => setSelected(null)}>Fechar</Button>
                {detailModal.status === "pending" && (
                  <Button variant="secondary" disabled={saving || Boolean(changedLoan)} onClick={() => updateReviewOrReturn(detailModal, "in_review")}>Iniciar análise</Button>
                )}
                {(detailModal.status === "pending" || detailModal.status === "in_review") && (
                  <ApprovalsActions isOwn={String(currentUser?.id) === String(detailModal.borrowerId)}
                    disabled={saving || Boolean(changedLoan)}
                    onApprove={() => setAction("approve")} onReject={() => setAction("reject")} />
                )}
                {(detailModal.status === "active" || detailModal.status === "overdue") && (
                  <Button disabled={saving || Boolean(changedLoan)} onClick={() => setAction("return")}>Registrar devolução</Button>
                )}
              </div>
            </div>
          )}

          {historyLoan && (
            <BorrowerLoanHistory loan={historyLoan} onBack={closeHistory} />
          )}

          {approveModal && (
            <div>
              <h2 id="review-title" className="text-lg font-semibold text-[var(--color-text)]">Aprovar empréstimo</h2>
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
                  <p className="mb-1 text-sm">Data solicitada: {displayReturnDay(requestedDay)}</p>
                  <button type="button" disabled={Boolean(requestedError)} className="mb-2 text-sm text-[var(--color-primary)] underline disabled:opacity-50"
                    onClick={() => { setDueDate(displayReturnDay(requestedDay)); setDueDateError(""); }}>
                    Usar data solicitada
                  </button>
                  {requestedError && <p className="mb-2 text-sm text-[var(--color-text-subtle)]">{requestedError}</p>}
                  <ReturnDateInput id="approve-date" label="Data de devolução *" value={dueDate} error={dueDateError}
                    onChange={value => { setDueDate(value); setDueDateError(""); }} />
                </div>
                <div>
                  <label htmlFor="approve-obs" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Observação (opcional)</label>
                  <textarea id="approve-obs" rows={2} value={observation} onChange={(e) => setObservation(e.target.value)} placeholder="Mensagem para o aluno..."
                    className="w-full rounded-lg border border-[var(--color-border)] px-4 py-2.5 text-sm focus:border-[var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
                  />
                </div>
              </div>
              <div className="mt-6 flex justify-end gap-3">
                <Button type="button" variant="secondary" disabled={saving} onClick={() => setSelected(null)}>Cancelar</Button>
                <Button type="button" disabled={saving || Boolean(changedLoan)} onClick={handleApprove}>Aprovar</Button>
              </div>
            </div>
          )}

          {rejectModal && (
            <div>
              <h2 id="review-title" className="text-lg font-semibold text-[var(--color-text)]">Rejeitar empréstimo</h2>
              <p className="mt-2">{rejectModal.borrowerName} · {rejectModal.items.map(i => i.inventoryItemName).join(", ")}</p>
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
                <Button type="button" variant="secondary" disabled={saving} onClick={() => setSelected(null)}>Cancelar</Button>
                <button type="button" disabled={saving || Boolean(changedLoan)} onClick={handleReject} className="rounded-xl bg-[var(--color-danger)] px-4 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-red-700 active:scale-[0.98]">
                  Rejeitar
                </button>
              </div>
            </div>
          )}
          {returnModal && (
            <form onSubmit={event => { event.preventDefault(); void updateReviewOrReturn(returnModal, "returned"); }}>
              <h2 id="review-title" className="text-lg font-semibold">Registrar devolução</h2>
              <p className="mt-2 text-sm">Confirme o retorno de todos os itens de {returnModal.borrowerName}.</p>
              <ul className="mt-2 list-inside list-disc break-words text-sm">
                {returnModal.items.map(item => (
                  <li key={item.id ?? item.inventoryItemId}>{item.quantity} × {item.inventoryItemName}</li>
                ))}
              </ul>
              <label className="mt-4 flex flex-col gap-1 text-sm font-medium">
                Condição dos materiais
                <select id="return-condition" value={returnCondition} disabled={saving}
                  onChange={event => {
                    setReturnCondition(event.target.value as LoanReturnCondition);
                    setActionError("");
                  }}
                  className="min-h-11 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3">
                  <option value="normal">Sem danos</option>
                  <option value="damaged">Com dano</option>
                </select>
              </label>
              {returnCondition === "damaged" && (
                <fieldset className="mt-4 grid gap-3 sm:grid-cols-2">
                  <legend className="mb-2 text-sm font-medium">Unidades danificadas</legend>
                  <p className="text-sm text-[var(--color-text-subtle)] sm:col-span-2">As unidades informadas vão para quarentena.</p>
                  {returnModal.items.map(item => item.id && (
                    <Input key={item.id}
                      label={`${item.inventoryItemName} (até ${item.quantity})`}
                      type="number" min={0} max={item.quantity} step={1} disabled={saving}
                      value={damagedQuantities[item.id] ?? "0"}
                      onChange={event => {
                        const id = item.id;
                        const value = event.target.value;
                        if (id) setDamagedQuantities(previous => ({ ...previous, [id]: value }));
                        setActionError("");
                      }} />
                  ))}
                </fieldset>
              )}
              <label className="mt-4 flex flex-col gap-1 text-sm font-medium">
                Observação de devolução (opcional)
                <textarea value={returnObservation} maxLength={500} rows={3} disabled={saving}
                  onChange={event => setReturnObservation(event.target.value)}
                  className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2" />
              </label>
              <div className="mt-6 flex flex-wrap justify-end gap-2">
                <Button variant="secondary" disabled={saving} onClick={() => { setActionError(""); setAction("review"); }}>Voltar</Button>
                <Button type="submit" disabled={saving || Boolean(changedLoan)}>Confirmar devolução</Button>
              </div>
            </form>
          )}
          {actionError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{actionError}</p>}
        </dialog>
      )}
    </div>
  );
}
