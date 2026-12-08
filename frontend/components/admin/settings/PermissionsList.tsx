"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { useToast } from "@/components/shared/Toast";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api/client";
import { useUserDirectory } from "@/hooks/useUserDirectory";
import { UserDirectorySortSelect } from "@/components/admin/settings/UserDirectorySortSelect";
import { Pagination } from "@/components/shared/Pagination";
import type { Tag, TagPermissions, UserPermissionOverride } from "@/types/settings";
import { PERMISSION_GROUPS } from "@/lib/permission-groups";
import { UserAccessDialog } from "./UserAccessDialog";

type UserWithOverrides = {
  id: string;
  name: string;
  email: string;
  tagId: string | null;
  tag?: Tag | null;
  permissionOverrides?: UserPermissionOverride[];
};

type Editor =
  | { kind: "permissions"; user: UserWithOverrides; tag: Tag; overrides: Partial<TagPermissions> }
  | { kind: "tag"; user: UserWithOverrides; tagId: string | null };

function currentOverrides(user: UserWithOverrides): Partial<TagPermissions> {
  return user.permissionOverrides?.find(item => item.tagId === user.tagId)?.customOverrides ?? {};
}

const filterClass = "min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]";
const rowButton = "min-h-10 w-auto px-3 py-2 text-sm sm:min-w-0";

export function PermissionsList() {
  const { addToast } = useToast();
  const { user: sessionUser, refreshUser } = useAuth();
  const [search, setSearch] = useState("");
  const [filterTag, setFilterTag] = useState("all");
  const [filterCustom, setFilterCustom] = useState<"all" | "custom" | "default">("all");
  const { users, tags, page, total, totalPages, loading, loadError, tagError, tagsReady, retryTags, sort, setSort, setPage, refresh, retry } =
    useUserDirectory<UserWithOverrides>(search, filterTag, filterCustom);
  const results = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const writing = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);

  function isCurrentUser(user: UserWithOverrides) {
    return String(sessionUser?.id) === String(user.id);
  }

  function closeEditor() {
    setEditor(null);
    setSaveError("");
    window.requestAnimationFrame(() => {
      if (editorTrigger.current?.isConnected) editorTrigger.current.focus();
      else searchInput.current?.focus();
    });
  }

  function toggleOverride(key: keyof TagPermissions) {
    if (editor?.kind !== "permissions" || writing.current) return;
    if (isProtectedPermission(key, editor.user)) return;
    const overrides = { ...editor.overrides };
    if (key in overrides) delete overrides[key];
    else overrides[key] = !editor.tag.permissions[key];
    setEditor({ ...editor, overrides });
  }

  function isProtectedPermission(key: keyof TagPermissions, user: UserWithOverrides) {
    return isCurrentUser(user) && key === "gerenciar_acessos"
      && sessionUser?.userPermissions[key] === true;
  }

  function restoreTagDefaults() {
    if (editor?.kind !== "permissions" || writing.current) return;
    const overrides: Partial<TagPermissions> = {};
    if (isProtectedPermission("gerenciar_acessos", editor.user) && !editor.tag.permissions.gerenciar_acessos) {
      overrides.gerenciar_acessos = true;
    }
    setEditor({ ...editor, overrides });
  }

  async function save() {
    if (!editor || writing.current) return;
    if (editor.kind === "tag" && editor.tagId === editor.user.tagId) return;
    if (editor.kind === "permissions") {
      const original = currentOverrides(editor.user);
      const entries = Object.entries(editor.overrides) as [keyof TagPermissions, boolean][];
      if (entries.length === Object.keys(original).length && entries.every(([key, value]) => original[key] === value)) {
        closeEditor();
        return;
      }
    }

    writing.current = true;
    setSaving(true);
    setSaveError("");
    try {
      const userPath = `/users/${encodeURIComponent(editor.user.id)}`;
      if (editor.kind === "tag") {
        await api.put(`${userPath}/tag`, { tagId: editor.tagId });
      } else {
        await api.put(`${userPath}/permissions/${encodeURIComponent(editor.tag.id)}`, { customOverrides: editor.overrides });
      }
      if (isCurrentUser(editor.user)) void refreshUser();
      refresh();
      addToast({ variant: "success", title: editor.kind === "tag" ? "Tag alterada" : "Permissões atualizadas" });
      closeEditor();
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Não foi possível salvar a alteração.");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div role="search" aria-label="Filtrar permissões individuais" className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <Input ref={searchInput} label="Buscar por nome ou e-mail" type="search" maxLength={254} value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <label className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1.5 text-sm font-medium xl:flex-[0_1_12rem]">
          Tag
          <select value={filterTag} disabled={!tagsReady} onChange={event => setFilterTag(event.target.value)} className={filterClass}>
            <option value="all">Todas as tags</option>
            {tags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1.5 text-sm font-medium xl:flex-[0_1_13rem]">
          Origem das permissões
          <select value={filterCustom} onChange={event => setFilterCustom(event.target.value as typeof filterCustom)} className={filterClass}>
            <option value="all">Todas as origens</option>
            <option value="custom">Com ajustes individuais</option>
            <option value="default">Sem ajustes individuais</option>
          </select>
        </label>
        <UserDirectorySortSelect value={sort} onChange={setSort} />
      </div>

      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar os usuários.</p>
          <Button variant="secondary" className={rowButton} onClick={retry}>Tentar novamente</Button>
        </div>
      )}

      {tagError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar as opções de tag.</p>
          <Button variant="secondary" className={rowButton} onClick={retryTags}>Recarregar tags</Button>
        </div>
      )}

      {!loading && !loadError && <p role="status" className="text-sm text-[var(--color-text-subtle)]">
        {total} {total === 1 ? "usuário encontrado" : "usuários encontrados"}
      </p>}
      <div ref={results} role="region" aria-label="Resultados da busca de permissões" tabIndex={-1}
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <table role="table" aria-label="Permissões por usuário" className="block w-full text-left text-sm md:table">
          <thead role="rowgroup" className="sr-only border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)] md:not-sr-only md:table-header-group">
            <tr><th className="px-3 py-2.5">Usuário</th><th className="px-3 py-2.5">Tag</th><th className="px-3 py-2.5">Origem</th><th className="px-3 py-2.5 text-right">Ações</th></tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-[var(--color-border)] md:table-row-group">
            {loading ? (
              <tr className="block md:table-row"><td colSpan={4} className="block p-4 text-center md:table-cell"><span role="status">Carregando…</span></td></tr>
            ) : users.length === 0 && !loadError ? (
              <tr className="block md:table-row"><td colSpan={4} className="block p-4 text-center md:table-cell">Nenhum usuário encontrado.</td></tr>
            ) : users.map(user => {
              const tag = user.tag;
              const count = Object.keys(currentOverrides(user)).length;
              return (
                <tr role="row" key={user.id} className="grid grid-cols-2 items-center gap-2 p-3 hover:bg-[var(--color-bg-subtle)]/50 md:table-row">
                  <td role="cell" className="col-span-2 min-w-0 break-words md:px-3 md:py-2.5">
                    <p className="font-semibold">{user.name}</p>
                    <p className="text-xs text-[var(--color-text-subtle)]">{user.email}</p>
                  </td>
                  <td role="cell" className="min-w-0 break-words md:px-3 md:py-2.5">
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-semibold">
                      {tag && <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />}
                      {tag?.name ?? (user.tagId ? "Tag indisponível" : "Sem tag")}
                    </span>
                  </td>
                  <td role="cell" className="text-xs text-[var(--color-text-subtle)] md:px-3 md:py-2.5">
                    {count > 0 ? `Ajustes individuais: ${count}` : user.tagId ? "Herdadas da tag" : "Sem tag atribuída"}
                  </td>
                  <td role="cell" className="col-span-2 md:px-3 md:py-2.5">
                    <div className="flex flex-wrap gap-1 md:justify-end">
                      <Button variant="ghost" className={rowButton} aria-haspopup="dialog" disabled={!tagsReady}
                        aria-label={`Alterar tag de ${user.name} (${user.email})`}
                        onClick={event => {
                          editorTrigger.current = event.currentTarget;
                          setEditor({ kind: "tag", user, tagId: user.tagId });
                        }}>Alterar tag</Button>
                      {tag && (
                        <Button variant="secondary" className={rowButton} aria-haspopup="dialog"
                          aria-label={`Permissões de ${user.name} (${user.email})`}
                          onClick={event => {
                            editorTrigger.current = event.currentTarget;
                            setEditor({ kind: "permissions", user, tag, overrides: { ...currentOverrides(user) } });
                          }}>Permissões</Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pagination label="Páginas de permissões individuais" page={page} totalPages={totalPages}
        onPageChange={next => { results.current?.focus(); setPage(next); }} />

      {editor && (
        <UserAccessDialog title={editor.kind === "tag" ? "Alterar tag" : "Permissões individuais"} busy={saving} onClose={closeEditor}>
          <div className="mb-4 mt-2 break-words border-b border-[var(--color-border)] pb-3 text-sm">
            <p className="font-semibold">{editor.user.name}</p>
            <p className="text-[var(--color-text-subtle)]">{editor.user.email}</p>
          </div>

          {editor.kind === "tag" ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              Nova tag
              <select className={filterClass} value={editor.tagId ?? ""} disabled={saving}
                onChange={event => setEditor({ ...editor, tagId: event.target.value || null })}>
                <option value="">Sem tag</option>
                {tags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
              </select>
            </label>
          ) : (
            <>
              <p className="mb-2 text-sm">Tag atual <strong className="break-words">{editor.tag.name}</strong></p>
              {PERMISSION_GROUPS.map(({ title, permissions }) => (
                <fieldset key={title} className="mt-4">
                  <legend className="border-b border-[var(--color-border)] pb-1 text-sm font-semibold">{title}</legend>
                  <ul className="divide-y divide-[var(--color-border)]">
                    {permissions.map(([permission, label, description]) => {
                      const custom = editor.overrides[permission];
                      const enabled = custom ?? Boolean(editor.tag.permissions[permission]);
                      const selfProtected = isProtectedPermission(permission, editor.user);
                      const includesCatalog = permission === "ver_itens" && !enabled &&
                        (editor.overrides.pedir_emprestimos ?? editor.tag.permissions.pedir_emprestimos);
                      return (
                        <li key={permission} className="flex items-center justify-between gap-3 py-2.5">
                          <div className="min-w-0 break-words">
                            <p className="text-sm font-medium">{label}</p>
                            <div className="text-xs text-[var(--color-text-subtle)]" id={`permission-source-${permission}`}>
                              <p>{description}</p>
                              <p>{custom === undefined ? "Herdada da tag" : "Ajuste individual"} · {enabled ? "Permitida" : includesCatalog ? "Permitida pela solicitação de empréstimos" : "Bloqueada"}
                                {selfProtected && " · Protegida nesta conta"}</p>
                            </div>
                          </div>
                          <button type="button" role="switch" aria-checked={enabled} aria-label={label}
                            aria-describedby={`permission-source-${permission}`} disabled={saving || selfProtected}
                            onClick={() => toggleOverride(permission)}
                            className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent disabled:opacity-50 ${enabled ? "bg-[var(--color-primary)]" : "bg-[var(--color-border-strong)]"}`}>
                            <span className={`size-5 rounded-full bg-white ${enabled ? "translate-x-5" : "translate-x-0"}`} />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              ))}
            </>
          )}

          {saveError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{saveError}</p>}
          <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-[var(--color-border)] pt-3">
            {editor.kind === "permissions" && (
              <Button variant="ghost" className={rowButton} disabled={saving || Object.keys(editor.overrides).length === 0}
                onClick={restoreTagDefaults}>Restaurar permissões da tag</Button>
            )}
            <Button variant="secondary" className={rowButton} disabled={saving} onClick={closeEditor}>Cancelar</Button>
            <Button className={`${rowButton} [.dark_&]:text-slate-950`}
              disabled={saving || (editor.kind === "tag" && editor.tagId === editor.user.tagId)}
              onClick={() => void save()}>
              {saving ? "Salvando…" : editor.kind === "tag" ? "Confirmar alteração" : "Salvar permissões"}
            </Button>
          </div>
        </UserAccessDialog>
      )}
    </div>
  );
}
