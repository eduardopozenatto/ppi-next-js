"use client";

import { Input } from "@/components/Input/Input";
import Image from "next/image";
import { useRef, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { AdminGate } from "@/components/layout/AdminGate";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { InstitutionalLinkDialog } from "@/components/admin/settings/InstitutionalLinkDialog";
import { useAuth } from "@/hooks/useAuth";
import { UserAccessDialog } from "@/components/admin/settings/UserAccessDialog";
import { formatDate } from "@/lib/utils";
import { api, ApiRequestError } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse } from "@/types/api";
import type { User, UserAccessType } from "@/types/user";
import { useUserDirectory } from "@/hooks/useUserDirectory";
import { UserDirectoryTagFilter } from "@/components/admin/settings/UserDirectoryTagFilter";
import { UserDirectorySortSelect } from "@/components/admin/settings/UserDirectorySortSelect";
import { Pagination } from "@/components/shared/Pagination";
import { validCpf } from "@/lib/validations/cpf";
import { getStaticUrl } from "@/lib/static-url";

const EMPTY_USER: Omit<User, "id" | "createdAt"> = {
  name: "", email: "", role: "user", matricula: "", tagId: "", isActive: true,
};

const ACCESS_LABELS: Record<UserAccessType, string> = { local: "Conta local", sigaa: "SIGAA", ldap: "LDAP" };

function UserAvatarCell({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = getStaticUrl(avatarUrl);

  if (!src || src === failedSrc) {
    return (
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-xs font-bold text-white shadow-xs">
        {name?.charAt(0).toUpperCase() || "U"}
      </div>
    );
  }

  return (
    <Image
      src={src}
      width={36}
      height={36}
      alt={name}
      onError={() => setFailedSrc(src)}
      className="h-9 w-9 shrink-0 rounded-full object-cover border border-[var(--color-border)]"
    />
  );
}

function AdminUsersContent() {
  const { user: operator } = useAuth();
  const searchParams = useSearchParams();
  const filterTags = searchParams.getAll("tag").filter(tag => tag && tag !== "all");
  const [search, setSearch] = useState("");
  const { users, tags, page, total, totalPages, loading, loadError, tagError, tagsReady, retryTags, sort, setSort, setPage, refresh, retry } =
    useUserDirectory<User>(search, filterTags);
  const results = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const writing = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const [formModal, setFormModal] = useState<{ mode: "create" | "edit"; initialTagId?: string; user: Omit<User, "id" | "createdAt"> & { id?: string } } | null>(null);
  const [confirmingLink, setConfirmingLink] = useState(false);
  const [deleteModal, setDeleteModal] = useState<User | null>(null);
  const [createdTempPasswordModal, setCreatedTempPasswordModal] = useState<{ name: string; email: string; tempPassword: string } | null>(null);
  const [accessType, setAccessType] = useState<UserAccessType>("local");
  const [cpf, setCpf] = useState("");
  const institutional = formModal?.mode === "create" && accessType !== "local";
  const account = formModal?.mode === "edit" ? formModal.user : undefined;
  const canConfirmLink = account?.id && account.id !== String(operator?.id) && account.isActive &&
    !account.sigaaIdentity?.provider && operator?.userPermissions.gerenciar_usuarios === true &&
    operator.userPermissions.gerenciar_acessos === true && (account.role !== "admin" || operator.role === "admin");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { addToast } = useToast();

  function changeTagFilter(selection: string[]) {
    const url = new URL(window.location.href);
    url.searchParams.delete("tag");
    for (const tag of [...selection].sort()) url.searchParams.append("tag", tag);
    window.history.replaceState(null, "", url);
  }

  function restoreListFocus() {
    window.requestAnimationFrame(() => {
      if (editorTrigger.current?.isConnected) editorTrigger.current.focus();
      else searchInput.current?.focus();
    });
  }

  function closeForm() {
    setFormModal(null);
    setConfirmingLink(false);
    setErrors({});
    setDialogError("");
    restoreListFocus();
  }

  function closeDelete() {
    setDeleteModal(null);
    setDialogError("");
    restoreListFocus();
  }

  function closeTemporaryPassword() {
    setCreatedTempPasswordModal(null);
    restoreListFocus();
  }

  function tagName(user: Pick<User, "tagId" | "tag">) {
    if (!user.tagId) return "Sem tag";
    return user.tag?.name ?? tags.find(tag => tag.id === user.tagId)?.name ?? "Tag indisponível";
  }

  async function toggleStatus(user: User) {
    try {
      await api.put(`/users/${user.id}`, { isActive: !user.isActive });
      refresh();
      addToast({ title: "Status alterado", message: `Usuário ${!user.isActive ? "ativado" : "desativado"} com sucesso.`, variant: "success" });
    } catch (error) {
      addToast({ title: "Erro", message: error instanceof Error ? error.message : "Não foi possível alterar o status.", variant: "error" });
    }
  }

  function validateForm() {
    const newErrors: Record<string, string> = {};
    if (!formModal) return false;
    if (formModal.user.name.trim().length < 2) newErrors.name = "Informe um nome com pelo menos 2 caracteres.";
    if (institutional && !validCpf(cpf)) newErrors.cpf = "Informe um CPF válido.";
    const email = formModal.user.email.trim();
    if (!institutional && !email) newErrors.email = "E-mail é obrigatório.";
    else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) newErrors.email = "E-mail inválido.";
    if (formModal.mode === "create" && !formModal.user.tagId) newErrors.tagId = "Selecione uma tag.";
    showFieldErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  function showFieldErrors(fields: Record<string, string>) {
    setErrors(fields);
    const firstInvalid = Object.keys(fields)[0];
    if (firstInvalid) requestAnimationFrame(() => {
      document.getElementById(firstInvalid === "tagId" ? "user-tag" : `user-${firstInvalid}`)?.focus();
    });
  }

  async function handleSave() {
    if (writing.current || !formModal || !validateForm()) return;
    writing.current = true;
    setSaving(true);
    setDialogError("");
    try {
      if (formModal.mode === "create") {
        const res = await api.post<ApiResponse<User & { tempPassword?: string }>>("/users", {
          accessType,
          name: formModal.user.name.trim(),
          email: formModal.user.email.trim() || undefined,
          ...(institutional && { cpf }),
          tagId: formModal.user.tagId,
          role: formModal.user.role,
          isActive: formModal.user.isActive,
        });

        if (res.data?.tempPassword) {
          setCreatedTempPasswordModal({
            name: res.data.name,
            email: res.data.email,
            tempPassword: res.data.tempPassword,
          });
        } else {
          addToast({ title: "Usuário cadastrado", message: `O primeiro acesso será pelo ${ACCESS_LABELS[accessType]}.`, variant: "success" });
        }
      } else if (formModal.user.id) {
        await api.put(`/users/${formModal.user.id}`, {
          name: formModal.user.name.trim(),
          email: formModal.user.email.trim().toLowerCase(),
          ...(!formModal.user.legacyCpfMatricula || formModal.user.matricula?.trim()
            ? { matricula: formModal.user.matricula?.trim() || null } : {}),
          ...(formModal.user.tagId !== formModal.initialTagId && { tagId: formModal.user.tagId || null }),
          isActive: formModal.user.isActive,
        });
        addToast({ title: "Atualizado", message: "Usuário salvo com sucesso", variant: "success" });
      }
      refresh();
      closeForm();
    } catch (error) {
      if (error instanceof ApiRequestError && error.errors && Object.keys(error.errors).length) {
        showFieldErrors(Object.fromEntries(Object.entries(error.errors).map(([field, messages]) => [field, messages[0]])));
      } else {
        setDialogError(error instanceof Error ? error.message : "Falha ao salvar usuário.");
      }
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (writing.current || !deleteModal) return;
    writing.current = true;
    setSaving(true);
    setDialogError("");
    try {
      const response = await api.del<ApiResponse<null>>(`/users/${deleteModal.id}`);
      addToast({ title: "Excluído", message: response.message, variant: "success" });
      refresh();
      closeDelete();
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Falha ao excluir usuário.");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  const inputClass = (field: string) =>
    `w-full rounded-lg border bg-[var(--color-bg)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:outline-none focus:ring-1 ${
      errors[field] ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"
    }`;

  return (
    <div>
      <PageHeader title="Usuários" />

      <div role="search" aria-label="Busca de usuários" className="mb-4 flex flex-wrap items-start gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <Input ref={searchInput} label="Buscar por nome, e-mail ou matrícula" type="search" maxLength={254} value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <UserDirectoryTagFilter tags={tags} selected={filterTags} ready={tagsReady} onChange={changeTagFilter} />
        <UserDirectorySortSelect value={sort} onChange={setSort} />
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">
          {!loading && !loadError && `${total} ${total === 1 ? "usuário encontrado" : "usuários encontrados"}`}
        </p>
        <Button className="w-auto py-2.5 text-sm sm:min-w-0 [.dark_&]:text-slate-950"
          aria-haspopup="dialog" disabled={!tagsReady || !tags.some(tag => tag.assignable)} onClick={event => {
            editorTrigger.current = event.currentTarget;
            setAccessType("local");
            setCpf("");
            setFormModal({ mode: "create", user: { ...EMPTY_USER } });
          }}>Novo usuário</Button>
      </div>
      {loadError && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar os usuários.</p>
          <Button variant="secondary" onClick={retry}>Tentar novamente</Button>
        </div>
      )}
      {tagError && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar as opções de tag.</p>
          <Button variant="secondary" onClick={retryTags}>Recarregar tags</Button>
        </div>
      )}
      <div ref={results} role="region" aria-label="Resultados da busca de usuários" tabIndex={0}
        className="lab-scroll-x rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <table role="table" aria-label="Usuários cadastrados" className="block w-full text-left text-sm xl:table">
          <thead role="rowgroup" className="sr-only xl:not-sr-only xl:table-header-group border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
            <tr>
              <th className="px-4 py-3">Usuário</th>
              <th className="px-4 py-3">Matrícula</th>
              <th className="px-4 py-3">Tag</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Desde</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block xl:table-row-group divide-y divide-[var(--color-border)]">
            {loading ? (
               <tr className="block xl:table-row"><td colSpan={6} className="block p-4 text-center xl:table-cell"><span role="status">Carregando…</span></td></tr>
            ) : users.length === 0 && !loadError ? (
               <tr className="block xl:table-row"><td colSpan={6} className="block p-4 text-center xl:table-cell">Nenhum usuário encontrado.</td></tr>
            ) : users.map((u) => (
              <tr key={u.id} role="row" className="grid grid-cols-2 items-center gap-2 p-3 hover:bg-[var(--color-bg-subtle)]/50 xl:table-row">
                <td role="cell" className="col-span-2 min-w-0 wrap-anywhere xl:px-3 xl:py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatarCell name={u.name} avatarUrl={u.avatarUrl} />
                    <div className="min-w-0 wrap-anywhere">
                      <p className="font-medium text-[var(--color-text)]">{u.name}</p>
                      <p className="text-xs text-[var(--color-text-subtle)]">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td role="cell" className="min-w-0 wrap-anywhere text-xs tabular-nums text-[var(--color-text-subtle)] xl:px-3 xl:py-2.5"><span aria-hidden="true" className="mr-1 xl:hidden">Matrícula</span>{u.legacyCpfMatricula ? "CPF protegido" : u.matricula ?? "—"}</td>
                <td role="cell" className="min-w-0 break-words xl:px-3 xl:py-2.5">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-semibold">
                    {u.tagId && <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: u.tag?.color ?? tags.find(tag => tag.id === u.tagId)?.color }} />}
                    <span className="min-w-0 wrap-anywhere">{tagName(u)}</span>
                  </span>
                </td>
                <td role="cell" className="min-w-0 xl:px-3 xl:py-2.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <button type="button" onClick={() => toggleStatus(u)} aria-label={`${u.isActive ? "Desativar" : "Ativar"} ${u.name} (${u.email})`}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${u.isActive ? "bg-[var(--color-primary)]" : "bg-[var(--color-border-strong)]"}`}
                    >
                      <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${u.isActive ? "translate-x-5" : "translate-x-0"}`} />
                    </button>
                    <span className="text-xs text-[var(--color-text-subtle)]">{u.isActive ? "Ativo" : "Inativo"}</span>
                  </div>
                </td>
                <td role="cell" className="text-xs tabular-nums text-[var(--color-text-subtle)] xl:px-3 xl:py-2.5"><span aria-hidden="true" className="mr-1 xl:hidden">Desde</span>{formatDate(u.createdAt)}</td>
                <td role="cell" className="col-span-2 xl:px-3 xl:py-2.5">
                  <div className="flex flex-wrap justify-end gap-1">
                    <button type="button" aria-haspopup="dialog" aria-label={`Editar ${u.name} (${u.email})`}
                      onClick={event => {
                        editorTrigger.current = event.currentTarget;
                        setFormModal({ mode: "edit", initialTagId: u.tagId ?? "", user: { ...u, tagId: u.tagId ?? "" } });
                      }}
                      className="min-h-10 rounded px-2 py-1 text-sm font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)]">Editar</button>
                    <button type="button" aria-haspopup="dialog" aria-label={`Excluir ${u.name} (${u.email})`}
                      onClick={event => {
                        editorTrigger.current = event.currentTarget;
                        setDeleteModal(u);
                      }}
                      className="min-h-10 rounded px-2 py-1 text-sm font-medium text-[var(--color-danger)] hover:bg-red-50 dark:hover:bg-red-950/30">Excluir</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination label="Páginas de usuários" page={page} totalPages={totalPages}
        onPageChange={next => { results.current?.focus(); setPage(next); }} />

      {formModal && !confirmingLink && (
        <UserAccessDialog title={formModal.mode === "create" ? "Novo usuário" : "Editar usuário"} busy={saving} onClose={closeForm}>
          {formModal.mode === "edit" && (
            <div className="mt-2 break-words border-b border-[var(--color-border)] pb-3 text-sm text-[var(--color-text-subtle)]">
              {formModal.user.sigaaIdentity
                ? (formModal.user.sigaaIdentity.provider ? ACCESS_LABELS[formModal.user.sigaaIdentity.provider] : "Provedor institucional a confirmar")
                : "Sem vínculo institucional registrado"}
              {canConfirmLink && (
                <div className="mt-2">
                  <Button type="button" variant="secondary" disabled={saving} onClick={() => setConfirmingLink(true)}>
                    Confirmar vínculo institucional
                  </Button>
                </div>
              )}
            </div>
          )}
          <form noValidate onSubmit={event => { event.preventDefault(); void handleSave(); }}>
            <fieldset disabled={saving} className="mt-4 min-w-0 space-y-4">
              {formModal.mode === "create" && (
                <fieldset>
                  <legend className="mb-2 text-sm font-medium">Tipo de acesso</legend>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(Object.keys(ACCESS_LABELS) as UserAccessType[]).map(type => (
                      <label key={type} className="flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--color-border)] px-1 text-center text-xs font-medium has-checked:border-[var(--color-primary)] has-checked:bg-[var(--color-bg-subtle)] sm:text-sm">
                        <input type="radio" name="user-access-type" value={type} checked={accessType === type}
                          aria-describedby="user-access-help" onChange={() => {
                            setAccessType(type);
                            setErrors({});
                            setDialogError("");
                          }} />
                        {ACCESS_LABELS[type]}
                      </label>
                    ))}
                  </div>
                  <p id="user-access-help" className="mt-2 text-xs text-[var(--color-text-subtle)]">
                    {institutional ? "O usuário entra com CPF e senha institucional e confirma o e-mail no primeiro acesso."
                      : "O usuário entra com o e-mail e troca a senha provisória no primeiro acesso."}
                  </p>
                </fieldset>
              )}
              <div>
                <label htmlFor="user-name" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Nome Completo *</label>
                <input id="user-name" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "user-name-error" : undefined} type="text" value={formModal.user.name} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, name: e.target.value } })} className={inputClass("name")} />
                {errors.name && <p id="user-name-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.name}</p>}
              </div>
              <div>
                <label htmlFor="user-email" className="mb-1 block text-sm font-medium text-[var(--color-text)]">{institutional ? "E-mail de contato (opcional)" : "E-mail *"}</label>
                <input id="user-email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "user-email-error" : undefined} type="email" value={formModal.user.email} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, email: e.target.value } })} className={inputClass("email")} />
                {errors.email && <p id="user-email-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.email}</p>}
              </div>
              {institutional && (
                <div>
                  <label htmlFor="user-cpf" className="mb-1 block text-sm font-medium">CPF *</label>
                  <input id="user-cpf" type="text" inputMode="numeric" maxLength={14} value={cpf}
                    aria-invalid={Boolean(errors.cpf)} aria-describedby={errors.cpf ? "user-cpf-error" : undefined}
                    onChange={event => setCpf(event.target.value)} className={inputClass("cpf")} />
                  {errors.cpf && <p id="user-cpf-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.cpf}</p>}
                </div>
              )}
              {formModal.mode === "edit" && (
                <div>
                  <label htmlFor="user-matricula" className="mb-1 block text-sm font-medium">Matrícula (opcional)</label>
                  {formModal.user.legacyCpfMatricula && (
                    <p className="mb-1 text-xs text-[var(--color-text-subtle)]">O cadastro antigo contém um CPF neste campo. Informe uma matrícula institucional apenas se precisar atualizá-la.</p>
                  )}
                  <input id="user-matricula" type="text" value={formModal.user.matricula ?? ""} onChange={event => setFormModal({ ...formModal, user: { ...formModal.user, matricula: event.target.value } })} className={inputClass("matricula")} />
                </div>
              )}
              <div>
                <label htmlFor="user-tag" className="mb-1 block text-sm font-medium text-[var(--color-text)]">{formModal.mode === "create" ? "Tag *" : "Tag"}</label>
                <select id="user-tag" disabled={!tagsReady} aria-invalid={Boolean(errors.tagId)} aria-describedby={errors.tagId ? "user-tag-error" : undefined} value={formModal.user.tagId ?? ""} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, tagId: e.target.value } })}
                  className={inputClass("tagId")}
                >
                  <option value="" disabled={formModal.mode === "create"}>{formModal.mode === "create" ? "Selecione uma tag" : "Sem tag"}</option>
                  {formModal.initialTagId && !tags.some(tag => tag.id === formModal.initialTagId) && (
                    <option value={formModal.initialTagId}>{tagName(formModal.user)}</option>
                  )}
                  {tags.map(tag => <option key={tag.id} value={tag.id} disabled={!tag.assignable && tag.id !== formModal.initialTagId}>
                    {tag.name}{!tag.assignable && tag.id !== formModal.initialTagId ? " (fora do seu acesso)" : ""}
                  </option>)}
                </select>
                {errors.tagId && <p id="user-tag-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.tagId}</p>}
              </div>
            </fieldset>
            {dialogError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{dialogError}</p>}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={closeForm}>Cancelar</Button>
              <Button type="submit" disabled={saving} className="[.dark_&]:text-slate-950">
                {saving ? "Salvando…" : formModal.mode === "create" ? "Cadastrar" : "Salvar"}
              </Button>
            </div>
          </form>
        </UserAccessDialog>
      )}

      {confirmingLink && account?.id && (
        <InstitutionalLinkDialog
          account={{ id: account.id, name: account.name, email: account.email }}
          onClose={() => setConfirmingLink(false)}
          onConfirmed={provider => {
            setFormModal(current => current ? { ...current, user: { ...current.user, sigaaIdentity: { provider } } } : null);
            setConfirmingLink(false);
            refresh();
            addToast({ title: "Vínculo confirmado", message: `A conta pode entrar com ${ACCESS_LABELS[provider]}.`, variant: "success" });
          }}
        />
      )}

      {createdTempPasswordModal && !formModal && (
        <UserAccessDialog title="Usuário cadastrado" onClose={closeTemporaryPassword}>
          <p className="my-3 break-words text-sm text-[var(--color-text-subtle)]">{createdTempPasswordModal.name} ({createdTempPasswordModal.email})</p>

          <div className="rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-bg-subtle)] p-4 text-center">
            <p className="text-xs font-semibold text-[var(--color-text-subtle)]">Senha Provisória Gerada (6 dígitos):</p>
            <div className="mt-2 flex items-center justify-center gap-3">
              <span className="font-mono text-2xl font-extrabold tracking-widest text-[var(--color-primary)]">
                {createdTempPasswordModal.tempPassword}
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(createdTempPasswordModal.tempPassword);
                  addToast({ title: "Copiado!", message: "Senha copiada para a área de transferência", variant: "success" });
                }}
                className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-xs font-semibold text-[var(--color-text)] transition-all hover:bg-[var(--color-bg-subtle)] active:scale-95"
              >
                Copiar
              </button>
            </div>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-[var(--color-text)] font-medium bg-amber-500/10 p-3 rounded-xl border border-amber-500/20">
            Aviso: Esta senha de 6 dígitos só é exibida <strong>uma única vez nesta tela</strong>. Forneça-a ao usuário para que ele possa realizar a troca obrigatória no primeiro acesso.
          </p>

          <div className="flex justify-end pt-2">
            <Button type="button" onClick={closeTemporaryPassword}>
              Entendido
            </Button>
          </div>
        </UserAccessDialog>
      )}

      {deleteModal && (
        <UserAccessDialog title="Excluir usuário" busy={saving} onClose={closeDelete}>
          <div className="my-3 break-words text-sm">
            <p className="font-semibold">{deleteModal.name}</p>
            <p className="text-[var(--color-text-subtle)]">{deleteModal.email}</p>
          </div>
          <p className="text-sm text-[var(--color-text-subtle)]">Para excluir uma conta com histórico, desative-a e finalize todos os empréstimos em aberto. O sistema remove os dados da conta e preserva os empréstimos encerrados.</p>
          <p className="mt-2 text-sm font-semibold text-[var(--color-danger)]">
            A exclusão é permanente.
          </p>
          {dialogError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{dialogError}</p>}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={saving} onClick={closeDelete}>Cancelar</Button>
            <Button variant="ghost" disabled={saving} onClick={() => void handleDelete()} className="text-[var(--color-danger)]">
              {saving ? "Excluindo…" : "Excluir permanentemente"}
            </Button>
          </div>
        </UserAccessDialog>
      )}
    </div>
  );
}

export default function AdminUsersPage() {
  return (
    <AdminGate>
      <Suspense fallback={<div className="p-6 text-sm text-[var(--color-text-subtle)]">Carregando usuários...</div>}>
        <AdminUsersContent />
      </Suspense>
    </AdminGate>
  );
}
