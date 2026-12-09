"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { setLoanPopups, useLoanPopups } from "@/lib/loan-popups";
import { canOpenAdminPage } from "@/lib/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { useAuth } from "@/hooks/useAuth";
import { ProfileSummary } from "./profile/ProfileSummary";
import { CategoriesList } from "@/components/admin/settings/CategoriesList";
import { TagsList } from "@/components/admin/settings/TagsList";
import { PermissionsList } from "@/components/admin/settings/PermissionsList";

const sections = [
  { id: "perfil", label: "Perfil" },
  { id: "notificacoes", label: "Notificações" },
  { id: "tags", label: "Tags", path: "/admin/settings/tags" },
  { id: "categorias", label: "Categorias", path: "/admin/settings/categories" },
  { id: "permissoes", label: "Permissões", path: "/admin/settings/permissions" },
];

export default function SettingsPage() {
  return (
    <div>
      <PageHeader title="Configurações" />
      <Suspense fallback={<p role="status">Carregando configurações…</p>}><SettingsContent /></Suspense>
    </div>
  );
}

function SettingsContent() {
  const { user } = useAuth();
  const params = useSearchParams();
  const visibleSections = sections.filter(section => !section.path || (user && canOpenAdminPage(section.path, user)));
  const active = visibleSections.find(section => section.id === params.get("aba"))?.id ?? "perfil";

  function selectSection(id: string) {
    const next = new URLSearchParams(window.location.search);
    if (id === "perfil") next.delete("aba");
    else next.set("aba", id);
    const query = next.toString();
    window.history.pushState(null, "", query ? `/settings?${query}` : "/settings");
  }

  return (
    <>
      <nav className="mb-5 flex flex-wrap gap-x-1 border-b border-[var(--color-border)]" aria-label="Seções de configurações">
        {visibleSections.map(section => (
          <button key={section.id} type="button" aria-pressed={active === section.id}
            onClick={() => { if (active !== section.id) selectSection(section.id); }}
            className={`min-h-11 border-b-2 px-3 py-2 text-sm font-semibold ${active === section.id
              ? "border-[var(--color-primary)] text-[var(--color-text)]"
              : "border-transparent text-[var(--color-text-subtle)] hover:text-[var(--color-text)]"}`}>
            {section.label}
          </button>
        ))}
      </nav>

      {active === "perfil" && <ProfileSummary />}
      {active === "notificacoes" && <NotificationPreferences />}
      {active === "tags" && <TagsList />}
      {active === "categorias" && <CategoriesList />}
      {active === "permissoes" && <PermissionsList />}
    </>
  );
}

function NotificationPreferences() {
  const { user } = useAuth();
  const popupsEnabled = useLoanPopups(user?.id);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);

  function changePopups(enabled: boolean) {
    if (!user) return;
    try {
      setLoanPopups(user.id, enabled);
      setFeedback({ text: enabled ? "Pop-ups ativados neste navegador." : "Pop-ups desativados neste navegador." });
    } catch {
      setFeedback({ text: "Não foi possível salvar a preferência neste navegador.", error: true });
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-2">
      <section aria-labelledby="popup-preferences" className="space-y-3 rounded-lg border border-[var(--color-border)] p-4 sm:p-5">
        <h2 id="popup-preferences" className="font-semibold">Avisos de empréstimos</h2>
        <label className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Exibir pop-ups neste navegador</span>
            <span className="mt-1 block text-sm text-[var(--color-text-subtle)]">As decisões ficam disponíveis em Notificações.</span>
          </span>
          <input type="checkbox" role="switch" checked={popupsEnabled} aria-label="Exibir pop-ups de empréstimos"
            className="mt-0.5 size-5 shrink-0 accent-[var(--color-primary)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
            onChange={event => changePopups(event.target.checked)} />
        </label>
        {feedback && (
          <p role={feedback.error ? "alert" : "status"} className={`text-sm ${feedback.error ? "text-[var(--color-danger)]" : "text-[var(--color-text-subtle)]"}`}>
            {feedback.text}
          </p>
        )}
      </section>
      {user?.userPermissions.ver_notificacoes && (
        <section aria-labelledby="catalog-preferences" className="space-y-2 rounded-lg border border-[var(--color-border)] p-4 sm:p-5">
          <h2 id="catalog-preferences" className="font-semibold">Avisos de novos itens</h2>
          <Link href="/notifications#avisos-de-novos-itens" className="text-sm font-medium text-[var(--color-primary)] underline">
            Escolher canais de aviso em Notificações
          </Link>
        </section>
      )}
    </div>
  );
}
