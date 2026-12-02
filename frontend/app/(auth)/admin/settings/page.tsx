"use client";

import { canOpenAdminPage } from "@/lib/navigation";
import { useAuth } from "@/hooks/useAuth";
import { PageHeader } from "@/components/shared/PageHeader";
import Link from "next/link";

const settingsCards = [
  {
    href: "/admin/settings/categories",
    icon: (
      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" />
      </svg>
    ),
    title: "Categorias",
    description: "Gerencie as categorias de itens do estoque",
  },
  {
    href: "/admin/settings/tags",
    icon: (
      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.568 3H5.25A2.25 2.25 0 003 5.25v4.318c0 .597.237 1.17.659 1.591l9.581 9.581c.699.699 1.78.872 2.607.33a18.095 18.095 0 005.223-5.223c.542-.827.369-1.908-.33-2.607L11.16 3.66A2.25 2.25 0 009.568 3z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 6h.008v.008H6V6z" />
      </svg>
    ),
    title: "Tags (Perfis de Acesso)",
    description: "Configure níveis de permissão padronizados",
  },
  {
    href: "/admin/settings/permissions",
    icon: (
      <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
      </svg>
    ),
    title: "Permissões Individuais",
    description: "Sobrescreva as permissões da tag para usuários específicos",
  },
];

export default function AdminSystemSettingsPage() {
  const { user } = useAuth();
  return (
    <div>
      <PageHeader
        title="Configurações do sistema"
        description="Gerencie tags, categorias e permissões individuais do LabControl."
      />
      <div className="max-w-3xl divide-y divide-[var(--color-border)] border-y border-[var(--color-border)]">
        {settingsCards.filter(card => user && canOpenAdminPage(card.href, user)).map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="group flex items-center gap-4 px-2 py-4 hover:bg-[var(--color-bg-subtle)]"
          >
            {/* Icon */}
            <div
              className="flex size-10 shrink-0 items-center justify-center text-[var(--color-text-subtle)]"
              aria-hidden="true"
            >
              {card.icon}
            </div>

            {/* Content */}
            <div>
              <h2 className="text-base font-semibold text-[var(--color-text)] group-hover:text-[var(--color-primary)]">
                {card.title}
              </h2>
              <p className="mt-1 text-sm text-[var(--color-text-subtle)]">{card.description}</p>
            </div>

            <span aria-hidden="true" className="ml-auto text-[var(--color-text-subtle)]">→</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
