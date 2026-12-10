"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
import { EmptyState } from "@/components/shared/EmptyState";
import { Button } from "@/components/Button/Button";
import { formatDate } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/components/shared/Toast";
import { useNotificationList, useUnreadNotifications } from "@/contexts/NotificationsContext";
import type { ApiResponse } from "@/types/api";
import type { LabNotification, NotificationType } from "@/types/notification";
import { AnnouncementComposer } from "./AnnouncementComposer";

type FilterTab = "all" | "unread" | "loans" | "system" | "catalog";

function ApprovalIcon() {
  return (
    <svg className="h-5 w-5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function RejectionIcon() {
  return (
    <svg className="h-5 w-5 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function ReminderIcon() {
  return (
    <svg className="h-5 w-5 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  );
}

function OverdueIcon() {
  return (
    <svg className="h-5 w-5 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
    </svg>
  );
}

function SystemIcon() {
  return (
    <svg className="h-5 w-5 text-[var(--color-primary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
    </svg>
  );
}

const TYPE_CONFIG = {
  loan_request: { Icon: ReminderIcon, label: "Novo pedido" },
  approval: { Icon: ApprovalIcon, label: "Aprovação" },
  rejection: { Icon: RejectionIcon, label: "Rejeição" },
  reminder: { Icon: ReminderIcon, label: "Lembrete" },
  overdue: { Icon: OverdueIcon, label: "Atraso" },
  new_item: { Icon: SystemIcon, label: "Novo item" },
  announcement: { Icon: SystemIcon, label: "Comunicado" },
} satisfies Record<NotificationType, { Icon: typeof SystemIcon; label: string }>;

const FILTERS: { id: FilterTab; label: string; empty: string }[] = [
  { id: "all", label: "Todas", empty: "Sem notificações" },
  { id: "unread", label: "Não lidas", empty: "Nenhuma notificação não lida" },
  { id: "loans", label: "Empréstimos e prazos", empty: "Nenhum aviso de empréstimo" },
  { id: "system", label: "Comunicados", empty: "Nenhum comunicado do sistema" },
  { id: "catalog", label: "Novos itens", empty: "Nenhum aviso de novo item" },
];

const rowButtonStyle = "w-auto px-2 py-1.5 text-sm sm:min-w-0";
const announcementDate = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });
type NotificationAction = { kind: "read" | "delete"; id: string } | { kind: "readAll" } | { kind: "deleteAll" };

export default function NotificationsPage() {
  const { user } = useAuth();
  const permissions = user?.userPermissions;
  const { data, error, retry, notifyChange } = useNotificationList();
  const unread = useUnreadNotifications();
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [action, setAction] = useState<NotificationAction>();
  const [composing, setComposing] = useState(false);
  const composeAction = useRef<HTMLDivElement>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const [deleteError, setDeleteError] = useState("");
  const listRef = useRef<HTMLUListElement>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const { addToast } = useToast();
  const unreadCount = unread.data ?? 0;

  const filteredNotifications = (data ?? []).filter(notification => {
    switch (activeTab) {
      case "unread": return !notification.read;
      case "loans": return notification.type !== "new_item" && notification.type !== "announcement";
      case "system": return notification.type === "announcement";
      case "catalog": return notification.type === "new_item";
      default: return true;
    }
  });

  function notificationLink({ type, loan, itemId }: LabNotification) {
    if (type === "loan_request") {
      if (!permissions?.aprovar_emprestimos) return null;
      return loan ? { href: `/approvals?pedido=${encodeURIComponent(loan.id)}`, label: "Ver pedido" }
        : { href: "/approvals", label: "Ver pedidos" };
    }
    if (type === "new_item") {
      if (!permissions?.ver_itens) return null;
      return itemId
        ? { href: `/inventory/${encodeURIComponent(itemId)}?catalogo=`, label: "Ver item" }
        : { href: "/items", label: "Ver catálogo" };
    }
    if (type === "announcement") return null;
    if (loan) return { href: `/loans/${encodeURIComponent(loan.id)}`, label: "Ver pedido" };
    return permissions?.pedir_emprestimos ? { href: "/loans", label: "Ver Meus Empréstimos" } : null;
  }

  async function runAction(next: NotificationAction, source: HTMLButtonElement) {
    if (action || (next.kind === "readAll" && !unreadCount)) return;
    setAction(next);
    try {
      if (next.kind === "deleteAll") {
        setDeleteError("");
        await api.del("/notifications");
        deleteDialog.current?.close();
        filtersRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        notifyChange();
        addToast({ title: "Notificações excluídas", variant: "success" });
      } else if (next.kind === "readAll") {
        await api.put("/notifications/read-all", {});
        notifyChange();
        addToast({ title: "Notificações marcadas como lidas", variant: "success" });
      } else {
        const path = `/notifications/${encodeURIComponent(next.id)}`;
        let update: (list: LabNotification[]) => LabNotification[];
        if (next.kind === "read") {
          const { data: updated } = await api.put<ApiResponse<LabNotification>>(`${path}/read`, { read: true });
          update = list => list.map(n => n.id === next.id ? { ...n, read: updated.read } : n);
        } else {
          await api.del(path);
          update = list => list.filter(n => n.id !== next.id);
          addToast({ title: "Notificação excluída", variant: "info" });
        }

        const row = source.closest("li");
        const rows = Array.from(listRef.current?.children ?? []);
        const index = row ? rows.indexOf(row) : -1;
        const restoreFocus = document.activeElement === source;
        notifyChange(update);
        if (restoreFocus) {
          requestAnimationFrame(() => {
            if (source.isConnected || document.activeElement !== document.body) return;
            const remaining = listRef.current?.children;
            const target = remaining?.[index] ?? remaining?.[index - 1];
            const control = row?.isConnected ? row : target;
            (control?.querySelector<HTMLElement>("a, button")
              ?? filtersRef.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]'))?.focus();
          });
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Falha ao atualizar notificações";
      if (next.kind === "deleteAll") setDeleteError(message);
      else addToast({ title: "Erro", message, variant: "error" });
    } finally {
      setAction(undefined);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-x-4">
        <PageHeader title="Notificações" />
        {permissions?.ver_notificacoes && permissions.enviar_comunicados && (
          <div ref={composeAction}>
            <Button type="button" variant="secondary" className="mb-3 w-auto px-4 text-sm"
              aria-expanded={composing} onClick={() => setComposing(value => !value)}>
              {composing ? "Fechar formulário" : "Novo comunicado"}
            </Button>
          </div>
        )}
      </div>
      {composing && permissions?.ver_notificacoes && permissions.enviar_comunicados && (
        <AnnouncementComposer onSent={delivered => {
          setComposing(false);
          setActiveTab("system");
          notifyChange();
          addToast({ title: "Comunicado publicado", message: `Entregue a ${delivered} ${delivered === 1 ? "destinatário" : "destinatários"}.`, variant: "success" });
          composeAction.current?.querySelector("button")?.focus();
        }} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--color-border)]">
        <div ref={filtersRef} role="group" aria-label="Filtrar notificações" className="flex flex-wrap items-center gap-x-3">
          {FILTERS.map(filter => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={activeTab === filter.id}
              onClick={() => setActiveTab(filter.id)}
              className="flex min-h-10 items-center gap-1.5 border-b-2 border-transparent px-1 text-sm text-[var(--color-text-subtle)] hover:text-[var(--color-text)] aria-pressed:border-[var(--color-primary)] aria-pressed:font-semibold aria-pressed:text-[var(--color-text)]"
            >
              {filter.label}
              {filter.id === "unread" && unreadCount > 0 && <span className="tabular-nums">({unreadCount})</span>}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-x-1">
          <Button
            variant="ghost"
            className={`mb-1 ${rowButtonStyle} aria-disabled:opacity-50`}
            disabled={!unreadCount && !data?.length}
            aria-disabled={!!action || !unreadCount}
            onClick={event => void runAction({ kind: "readAll" }, event.currentTarget)}
          >
            {action?.kind === "readAll" ? "Atualizando…" : "Marcar todas como lidas"}
          </Button>
          <Button variant="ghost" className={`mb-1 ${rowButtonStyle} text-[var(--color-danger)]`}
            disabled={!data?.length || !!action} onClick={() => {
              setDeleteError("");
              deleteDialog.current?.showModal();
            }}>
            Excluir todas
          </Button>
        </div>
      </div>
      <dialog ref={deleteDialog} aria-labelledby="delete-notifications-title" aria-describedby="delete-notifications-description"
        onCancel={event => { if (action?.kind === "deleteAll") event.preventDefault(); }}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-5 text-[var(--color-text)] backdrop:bg-black/50">
        <h2 id="delete-notifications-title" className="text-base font-semibold">Excluir todas as notificações?</h2>
        <p id="delete-notifications-description" className="mt-2 text-sm text-[var(--color-text-subtle)]">
          Isso apaga todos os avisos da sua conta, mesmo os que ficaram fora do filtro atual. A exclusão é definitiva.
        </p>
        {deleteError && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{deleteError}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button autoFocus variant="secondary" disabled={action?.kind === "deleteAll"}
            onClick={() => deleteDialog.current?.close()}>Cancelar</Button>
          <Button variant="ghost" className="text-[var(--color-danger)]" disabled={!!action}
            onClick={event => void runAction({ kind: "deleteAll" }, event.currentTarget)}>
            {action?.kind === "deleteAll" ? "Excluindo…" : "Excluir todas"}
          </Button>
        </div>
      </dialog>

      {(error || unread.error) && (
        <div className="flex flex-wrap items-center gap-2 py-3 text-sm">
          <p role="status">Falha ao atualizar as notificações.</p>
          <Button variant="secondary" className={rowButtonStyle} onClick={() => { retry(); unread.retry(); }}>
            Tentar novamente
          </Button>
        </div>
      )}
      {data === undefined && !error && <p role="status" className="py-4 text-sm">Carregando notificações…</p>}
      {data && (filteredNotifications.length === 0 ? (
        <EmptyState title={FILTERS.find(filter => filter.id === activeTab)?.empty ?? "Sem notificações"} />
      ) : (
        <ul ref={listRef} className="divide-y divide-[var(--color-border)]">
          {filteredNotifications.map(n => {
            const { Icon, label } = TYPE_CONFIG[n.type] ?? TYPE_CONFIG.new_item;
            const link = notificationLink(n);
            const loan = link ? n.loan : null;

            return (
              <li key={n.id} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <span aria-hidden="true" className="mt-0.5"><Icon /></span>
                <div className="min-w-0 break-words">
                  <p className="text-xs text-[var(--color-text-subtle)]">
                    {label}{!n.read && <strong className="ml-2 font-semibold text-[var(--color-primary)]">Não lida</strong>}
                  </p>
                  <h2 className="mt-0.5 text-sm font-semibold">{n.title}</h2>
                  {loan && (
                    <div className="mt-1 wrap-anywhere text-sm">
                      <p className="font-medium">Pedido de {loan.requesterName || "usuário sem nome"}</p>
                      {loan.items.length > 0 && (
                        <p className="text-[var(--color-text-subtle)]">
                          {loan.items.map(item => `${item.quantity} × ${item.inventoryItemName}`).join(" · ")}
                          {loan.additionalItemCount > 0 && ` · +${loan.additionalItemCount} ${loan.additionalItemCount === 1 ? "item" : "itens"}`}
                        </p>
                      )}
                    </div>
                  )}
                  <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--color-text-subtle)]">{n.type === "loan_request" ? n.body.replace(/ na aba Aprovações\.$/, " em Pedidos.") : n.body}</p>
                  {n.senderName && <p className="mt-1 text-xs text-[var(--color-text-subtle)]">Enviado por {n.senderName}</p>}
                </div>
                <time dateTime={n.createdAt} className="col-start-2 text-xs tabular-nums text-[var(--color-text-subtle)] sm:col-start-3 sm:text-right">
                  {n.type === "announcement" ? announcementDate.format(new Date(n.createdAt)) : formatDate(n.createdAt)}
                </time>
                <div className="col-start-2 flex flex-wrap items-center gap-x-1 sm:col-span-2">
                  {!n.read && (
                    <Button
                      variant="ghost"
                      className={`${rowButtonStyle} aria-disabled:opacity-50`}
                      aria-label={`Marcar como lida: ${n.title}`}
                      aria-disabled={!!action}
                      onClick={event => void runAction({ kind: "read", id: n.id }, event.currentTarget)}
                    >
                      Marcar como lida
                    </Button>
                  )}
                  {link && <Link href={link.href} className="px-2 py-1.5 text-sm font-semibold text-[var(--color-primary)] hover:underline">{link.label}</Link>}
                  <Button
                    variant="ghost"
                    className={`${rowButtonStyle} text-[var(--color-danger)] aria-disabled:opacity-50`}
                    aria-label={`Excluir notificação: ${n.title}`}
                    aria-disabled={!!action}
                    onClick={event => void runAction({ kind: "delete", id: n.id }, event.currentTarget)}
                  >
                    Excluir
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      ))}
    </div>
  );
}
