"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { EditPendingLoan } from "@/components/loans/EditPendingLoan";
import { LoanReturnDetails } from "@/components/loans/LoanReturnDetails";
import { LoanStatusBadge } from "@/components/loans/LoanStatusBadge";
import { PageHeader } from "@/components/shared/PageHeader";
import { useToast } from "@/components/shared/Toast";
import { useLoanUpdate } from "@/contexts/LiveUpdatesContext";
import { useAuth } from "@/hooks/useAuth";
import { api, ApiRequestError } from "@/lib/api/client";
import { loanPopupsEnabled } from "@/lib/loan-popups";
import { formatDate } from "@/lib/utils";
import { formatAppointment } from "@/lib/loan-appointment";
import { displayReturnDay, requestedReturnDay } from "@/lib/validations/loan";
import { personalLoansHref, personalLoansPage } from "@/lib/personal-loans";
import type { ApiResponse } from "@/types/api";
import type { Loan, LoanStatus } from "@/types/loan";

interface LoanDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ aba?: string; acao?: string; pagina?: string }>;
}

type LoanAction = "editar" | "cancelar";

function canCancel(status: LoanStatus) {
  return status === "pending" || status === "in_review";
}

export default function LoanDetailPage({ params, searchParams }: LoanDetailPageProps) {
  const { id } = use(params);
  const { aba, acao, pagina } = use(searchParams);
  const requestedAction = acao === "editar" || acao === "cancelar" ? acao : null;
  return <LoanDetail key={id} id={id} backHref={personalLoansHref(aba === "historico", personalLoansPage(pagina))} requestedAction={requestedAction} />;
}

function LoanDetail({ id, backHref, requestedAction }: { id: string; backHref: string; requestedAction: LoanAction | null }) {
  const [loan, setLoan] = useState<Loan | null>(null);
  const [loadError, setLoadError] = useState<"unavailable" | "missing" | null>(null);
  const [action, setAction] = useState<LoanAction | null>(null);
  const [cancelError, setCancelError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const cancelInFlight = useRef(false);
  const requestVersion = useRef(0);
  const firstAction = useRef(requestedAction);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const backLink = useRef<HTMLAnchorElement>(null);
  const loanUpdate = useLoanUpdate("loans");
  const { user } = useAuth();
  const userId = user?.id;
  const { addToast } = useToast();
  const endpoint = `/loans/${encodeURIComponent(id)}`;

  const refreshLoan = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const { data } = await api.get<ApiResponse<Loan>>(endpoint, { cache: "no-store" });
      if (requestVersion.current !== version) return;
      setLoan(data);
      setLoadError(null);

      const initial = firstAction.current;
      firstAction.current = null;
      if (String(data.borrowerId) === String(userId) &&
        (initial === "editar" && data.status === "pending" || initial === "cancelar" && canCancel(data.status))) {
        setAction(initial);
      }
    } catch (error) {
      if (requestVersion.current !== version) return;
      if (error instanceof ApiRequestError && [401, 403, 404].includes(error.statusCode)) {
        setLoadError("missing");
        setLoan(null);
        setAction(null);
      } else {
        setLoadError("unavailable");
      }
    }
  }, [endpoint, userId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshLoan(); }, 0);
    return () => {
      window.clearTimeout(timer);
      requestVersion.current += 1;
    };
  }, [loanUpdate, refreshLoan]);

  useEffect(() => {
    const element = cancelDialog.current;
    if (!element || action !== "cancelar") return;
    element.showModal();
    return () => { element.close(); };
  }, [action]);

  function closeAction() {
    setAction(null);
    setCancelError("");
    const url = new URL(window.location.href);
    if (url.searchParams.has("acao")) {
      url.searchParams.delete("acao");
      window.history.replaceState(null, "", url.pathname + url.search);
    }
    window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) backLink.current?.focus();
    });
  }

  const ownsLoan = loan && String(loan.borrowerId) === String(userId);
  const editAllowed = ownsLoan && loan.status === "pending";
  const cancelAllowed = ownsLoan && canCancel(loan.status);

  async function cancelLoan() {
    if (!cancelAllowed || cancelInFlight.current) return;
    cancelInFlight.current = true;
    setCancelling(true);
    setCancelError("");
    try {
      await api.post(`${endpoint}/cancel`);
      await refreshLoan();
      closeAction();
      if (loanPopupsEnabled(user?.id)) addToast({ title: "Pedido cancelado", variant: "info" });
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : "Falha ao cancelar o pedido.");
      await refreshLoan();
    } finally {
      cancelInFlight.current = false;
      setCancelling(false);
    }
  }

  const back = (
    <Link ref={backLink} href={backHref}
      className="mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm font-medium underline-offset-4 hover:underline">
      <span aria-hidden="true">←</span> Voltar para Meus Empréstimos
    </Link>
  );

  if (!loan && !loadError) return <p role="status">Carregando empréstimo…</p>;
  if (!loan) {
    return (
      <div>
        {back}
        <PageHeader title={loadError === "missing" ? "Empréstimo indisponível" : "Falha ao carregar o empréstimo"} />
        {loadError === "unavailable" && <Button variant="secondary" onClick={() => void refreshLoan()}>Tentar novamente</Button>}
      </div>
    );
  }

  const status = loan.pastDue ? "overdue" : loan.status;
  const pickup = loan.confirmedPickupAt ?? loan.proposedPickupAt;
  const returnAt = loan.confirmedReturnAt ?? loan.proposedReturnAt;

  return (
    <div className="max-w-4xl">
      {back}
      <PageHeader title="Detalhes do empréstimo" description={loan.borrowerName} />

      {loadError && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível atualizar a situação do pedido.</p>
          <Button variant="secondary" className="w-auto py-2 text-sm sm:min-w-0" onClick={() => void refreshLoan()}>Tentar novamente</Button>
        </div>
      )}

      <section aria-label="Situação e prazos" className="space-y-3 border-b border-[var(--color-border)] pb-4">
        <div className="flex flex-wrap items-center gap-2" role="status">
          <LoanStatusBadge status={status} />
          {loan.status === "pending" && <span className="text-sm">Aguardando análise do laboratório.</span>}
          {loan.status === "in_review" && <span className="text-sm">O laboratório iniciou a análise. A edição está bloqueada.</span>}
          {status === "overdue" && <span className="text-sm">O prazo de devolução passou.</span>}
        </div>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm tabular-nums">
          <div><dt className="text-[var(--color-text-subtle)]">Solicitado em</dt><dd>{formatDate(loan.loanDate)}</dd></div>
          <div>
            <dt className="text-[var(--color-text-subtle)]">
              {loan.confirmedReturnAt ? "Devolução agendada" : loan.proposedReturnAt ? "Devolução sugerida" : "Devolução prevista"}
            </dt>
            <dd>{returnAt ? formatAppointment(returnAt) : displayReturnDay(requestedReturnDay(loan.dueDate))}</dd>
          </div>
          <div>
            <dt className="text-[var(--color-text-subtle)]">
              {loan.confirmedPickupAt ? "Retirada confirmada" : loan.proposedPickupAt ? "Retirada sugerida" : "Retirada"}
            </dt>
            <dd>{pickup ? formatAppointment(pickup) : "Sem horário registrado"}</dd>
          </div>
          {loan.returnedDate && <div><dt className="text-[var(--color-text-subtle)]">Devolução registrada</dt><dd>{formatAppointment(loan.returnedDate)}</dd></div>}
        </dl>
      </section>

      <section aria-labelledby="loan-items" className="mt-4 space-y-3">
        <h2 id="loan-items" className="font-semibold">Itens do pedido</h2>
        <ul className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {loan.items.map(item => (
            <li key={item.id ?? item.inventoryItemId ?? item.inventoryItemName} className="flex justify-between gap-4 px-3 py-2.5 text-sm">
              <span className="min-w-0 break-words">{item.inventoryItemName}</span>
              <span className="shrink-0 tabular-nums text-[var(--color-text-subtle)]">× {item.quantity}</span>
            </li>
          ))}
        </ul>
      </section>

      {loan.notes && (
        <section className="mt-4 space-y-1 text-sm">
          <h2 className="font-semibold">Mensagem para o laboratorista</h2>
          <p className="whitespace-pre-wrap break-words text-[var(--color-text-subtle)]">{loan.notes}</p>
        </section>
      )}
      {loan.labObservation && (
        <section className="mt-4 space-y-1 text-sm">
          <h2 className="font-semibold">Observação do laboratorista</h2>
          <p className="whitespace-pre-wrap break-words text-[var(--color-text-subtle)]">{loan.labObservation}</p>
        </section>
      )}
      <LoanReturnDetails loan={loan} />

      <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 break-all text-xs text-[var(--color-text-subtle)]">
        <div><dt>E-mail do solicitante</dt><dd>{loan.borrowerEmail}</dd></div>
        <div><dt>Referência</dt><dd>{loan.id}</dd></div>
      </dl>

      {(editAllowed || cancelAllowed) && (
        <div className="mt-5 flex flex-wrap gap-2">
          {editAllowed && (
            <Button variant="secondary" className="w-auto sm:min-w-0" aria-haspopup="dialog" onClick={() => setAction("editar")}>Editar pedido</Button>
          )}
          {cancelAllowed && (
            <Button variant="ghost" className="w-auto sm:min-w-0" aria-haspopup="dialog" onClick={() => setAction("cancelar")}>Cancelar pedido</Button>
          )}
        </div>
      )}

      {action === "editar" && (
        <EditPendingLoan loan={loan} locked={!editAllowed} onClose={closeAction}
          onRefresh={refreshLoan}
          onSaved={() => {
            closeAction();
            if (loanPopupsEnabled(user?.id)) addToast({ title: "Pedido atualizado", variant: "success" });
            void refreshLoan();
          }} />
      )}

      {action === "cancelar" && (
        <dialog ref={cancelDialog} aria-labelledby="cancel-loan-title"
          onCancel={event => { event.preventDefault(); if (!cancelling) closeAction(); }}
          className="fixed inset-0 m-auto max-h-[90dvh] w-[min(30rem,94vw)] overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-5 text-[var(--color-text)] shadow-xl backdrop:bg-black/50">
          <h2 id="cancel-loan-title" className="text-lg font-semibold">Cancelar empréstimo</h2>
          <p role={cancelAllowed ? undefined : "status"} className="mt-2 text-sm text-[var(--color-text-subtle)]">
            {cancelAllowed ? "Ao cancelar, os itens reservados voltam ao estoque." : "O pedido mudou de situação e já não pode ser cancelado."}
          </p>
          {cancelError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{cancelError}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={cancelling} onClick={closeAction}>Voltar</Button>
            <Button variant="ghost" disabled={cancelling || !cancelAllowed}
              className="text-[var(--color-danger)]" onClick={() => void cancelLoan()}>
              {cancelling ? "Cancelando…" : "Confirmar cancelamento"}
            </Button>
          </div>
        </dialog>
      )}
    </div>
  );
}
