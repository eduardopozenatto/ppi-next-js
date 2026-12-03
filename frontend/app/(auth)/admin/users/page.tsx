"use client";

import { Input } from "@/components/Input/Input";
import Image from "next/image";
import { useCallback, useEffect, useRef, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
import { UserAccessDialog } from "@/components/admin/settings/UserAccessDialog";
import { formatDate } from "@/lib/utils";
import { api } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse } from "@/types/api";
import type { User } from "@/types/user";
import type { Tag } from "@/types/settings";
import { getStaticUrl } from "@/lib/static-url";

const EMPTY_USER: Omit<User, "id" | "createdAt"> = {
  name: "", email: "", role: "user", matricula: "", tagId: "", isActive: true,
};

function UserAvatarCell({ name, avatarUrl }: { name: string; avatarUrl?: string | null }) {
  const [imgError, setImgError] = useState(false);
  const src = getStaticUrl(avatarUrl);

  if (!src || imgError) {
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
      onError={() => setImgError(true)}
      className="h-9 w-9 shrink-0 rounded-full object-cover border border-[var(--color-border)]"
    />
  );
}

function AdminUsersContent() {
  const searchParams = useSearchParams();
  const filterTag = searchParams.get("tag") || "all";
  const [users, setUsers] = useState<User[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const writing = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const editorTrigger = useRef<HTMLButtonElement>(null);
  const [formModal, setFormModal] = useState<{ mode: "create" | "edit"; user: Omit<User, "id" | "createdAt"> & { id?: string } } | null>(null);
  const [deleteModal, setDeleteModal] = useState<User | null>(null);
  const [createdTempPasswordModal, setCreatedTempPasswordModal] = useState<{ name: string; email: string; tempPassword: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { addToast } = useToast();

  function changeTagFilter(tag: string) {
    const url = new URL(window.location.href);
    if (tag === "all") url.searchParams.delete("tag");
    else url.searchParams.set("tag", tag);
    window.history.replaceState(null, "", url.pathname + url.search);
  }

  function restoreListFocus() {
    window.requestAnimationFrame(() => {
      if (editorTrigger.current?.isConnected) editorTrigger.current.focus();
      else searchInput.current?.focus();
    });
  }

  function closeForm() {
    setFormModal(null);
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

  const fetchUsersAndTags = useCallback(() => (
    Promise.all([
      api.get<ApiResponse<User[]>>("/users", { cache: "no-store" }),
      api.get<ApiResponse<Tag[]>>("/tags"),
    ])
      .then(([usersRes, tagsRes]) => {
        setUsers(usersRes.data ?? []);
        setTags(tagsRes.data ?? []);
        setLoadError(false);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  ), []);

  useEffect(() => {
    void fetchUsersAndTags();
  }, [fetchUsersAndTags]);

  const term = search.trim().toLowerCase();
  const filtered = users.filter((u) => {
    const matchSearch = u.name.toLowerCase().includes(term) || u.email.toLowerCase().includes(term) || (u.matricula ?? "").toLowerCase().includes(term);
    const matchTag = filterTag === "all" ? true : filterTag === "none" ? !u.tagId : u.tagId === filterTag;
    return matchSearch && matchTag;
  });

  function getTagName(tagId?: string) {
    return tags.find((t) => t.id === tagId)?.name ?? "Sem tag";
  }
  function getTagColor(tagId?: string) {
    return tags.find((t) => t.id === tagId)?.color ?? "#888";
  }

  async function toggleStatus(user: User) {
    try {
      await api.put(`/users/${user.id}`, { isActive: !user.isActive });
      setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, isActive: !user.isActive } : u)));
      addToast({ title: "Status alterado", message: `Usuário ${!user.isActive ? "ativado" : "desativado"} com sucesso.`, variant: "success" });
    } catch {
      addToast({ title: "Erro", message: "Não foi possível alterar o status", variant: "error" });
    }
  }

  function validateForm() {
    const newErrors: Record<string, string> = {};
    if (!formModal?.user.name.trim()) newErrors.name = "Nome é obrigatório";
    if (!formModal?.user.email.trim()) newErrors.email = "E-mail é obrigatório";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formModal.user.email)) newErrors.email = "E-mail inválido";
    if (!formModal?.user.tagId) newErrors.tagId = "Selecione uma tag."
    setErrors(newErrors);
    if (newErrors.name) document.getElementById("user-name")?.focus();
    else if (newErrors.email) document.getElementById("user-email")?.focus();
    else if (newErrors.tagId) document.getElementById("user-tag")?.focus();
    return Object.keys(newErrors).length === 0;
  }

  async function handleSave() {
    if (writing.current || !formModal || !validateForm()) return;
    writing.current = true;
    setSaving(true);
    setDialogError("");
    try {
      if (formModal.mode === "create") {
        const res = await api.post<ApiResponse<User & { tempPassword?: string }>>("/users", {
          name: formModal.user.name,
          email: formModal.user.email,
          matricula: formModal.user.matricula,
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
          addToast({ title: "Criado", message: "Usuário cadastrado com sucesso", variant: "success" });
        }
      } else if (formModal.user.id) {
        await api.put(`/users/${formModal.user.id}`, {
          name: formModal.user.name.trim(),
          email: formModal.user.email.trim().toLowerCase(),
          matricula: formModal.user.matricula?.trim() || null,
          tagId: formModal.user.tagId || null,
          isActive: formModal.user.isActive,
        });
        addToast({ title: "Atualizado", message: "Usuário salvo com sucesso", variant: "success" });
      }
      await fetchUsersAndTags();
      closeForm();
    } catch (error) {
      setDialogError(error instanceof Error ? error.message : "Falha ao salvar usuário.");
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
      await api.del(`/users/${deleteModal.id}`);
      addToast({ title: "Excluído", message: "Usuário excluído permanentemente", variant: "success" });
      await fetchUsersAndTags();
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

      <div role="search" aria-label="Busca de usuários" className="mb-4 flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <Input ref={searchInput} label="Buscar por nome, e-mail ou matrícula" type="search" value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <label className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1.5 text-sm font-medium xl:flex-[0_1_13rem]">
          Tag
          <select value={filterTag} onChange={event => changeTagFilter(event.target.value)}
            className="min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            <option value="all">Todas as tags</option>
            <option value="none">Sem tag</option>
            {tags.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
          </select>
        </label>
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">
          {!loading && !loadError && `${filtered.length} ${filtered.length === 1 ? "usuário encontrado" : "usuários encontrados"}`}
        </p>
        <Button className="w-auto py-2.5 text-sm sm:min-w-0 [.dark_&]:text-slate-950"
          aria-haspopup="dialog" onClick={event => {
            editorTrigger.current = event.currentTarget;
            setFormModal({ mode: "create", user: { ...EMPTY_USER } });
          }}>Novo usuário</Button>
      </div>
      {loadError && (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar usuários e tags.</p>
          <Button variant="secondary" onClick={() => void fetchUsersAndTags()}>Tentar novamente</Button>
        </div>
      )}
      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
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
            ) : filtered.length === 0 && !loadError ? (
               <tr className="block xl:table-row"><td colSpan={6} className="block p-4 text-center xl:table-cell">Nenhum usuário encontrado.</td></tr>
            ) : filtered.map((u) => (
              <tr key={u.id} role="row" className="grid grid-cols-2 items-center gap-2 p-3 hover:bg-[var(--color-bg-subtle)]/50 xl:table-row">
                <td role="cell" className="col-span-2 min-w-0 break-words xl:px-3 xl:py-2.5">
                  <div className="flex items-center gap-3">
                    <UserAvatarCell name={u.name} avatarUrl={u.avatarUrl} />
                    <div>
                      <p className="font-medium text-[var(--color-text)]">{u.name}</p>
                      <p className="text-xs text-[var(--color-text-subtle)]">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td role="cell" className="min-w-0 break-words text-xs tabular-nums text-[var(--color-text-subtle)] xl:px-3 xl:py-2.5"><span aria-hidden="true" className="mr-1 xl:hidden">Matrícula</span>{u.matricula ?? "—"}</td>
                <td role="cell" className="min-w-0 break-words xl:px-3 xl:py-2.5">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 py-1 text-xs font-semibold">
                    {u.tagId && <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: getTagColor(u.tagId) }} />}
                    {getTagName(u.tagId)}
                  </span>
                </td>
                <td role="cell" className="whitespace-nowrap xl:px-3 xl:py-2.5">
                  <button type="button" onClick={() => toggleStatus(u)} aria-label={`${u.isActive ? "Desativar" : "Ativar"} ${u.name} (${u.email})`}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${u.isActive ? "bg-[var(--color-primary)]" : "bg-[var(--color-border-strong)]"}`}
                  >
                    <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${u.isActive ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                  <span className="ml-2 text-xs text-[var(--color-text-subtle)]">{u.isActive ? "Ativo" : "Inativo"}</span>
                </td>
                <td role="cell" className="text-xs tabular-nums text-[var(--color-text-subtle)] xl:px-3 xl:py-2.5"><span aria-hidden="true" className="mr-1 xl:hidden">Desde</span>{formatDate(u.createdAt)}</td>
                <td role="cell" className="col-span-2 xl:px-3 xl:py-2.5">
                  <div className="flex justify-end gap-1">
                    <button type="button" aria-haspopup="dialog" aria-label={`Editar ${u.name} (${u.email})`}
                      onClick={event => {
                        editorTrigger.current = event.currentTarget;
                        setFormModal({ mode: "edit", user: { ...u } });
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

      {formModal && (
        <UserAccessDialog title={formModal.mode === "create" ? "Novo usuário" : "Editar usuário"} busy={saving} onClose={closeForm}>
          {formModal.mode === "edit" && (
            <div className="mt-2 break-words border-b border-[var(--color-border)] pb-3 text-sm text-[var(--color-text-subtle)]">
              Conta {users.find(user => user.id === formModal.user.id)?.email}
            </div>
          )}
          <form noValidate onSubmit={event => { event.preventDefault(); void handleSave(); }}>
            <fieldset disabled={saving} className="mt-4 min-w-0 space-y-4">
              <div>
                <label htmlFor="user-name" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Nome Completo *</label>
                <input id="user-name" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "user-name-error" : undefined} type="text" value={formModal.user.name} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, name: e.target.value } })} className={inputClass("name")} />
                {errors.name && <p id="user-name-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.name}</p>}
              </div>
              <div>
                <label htmlFor="user-email" className="mb-1 block text-sm font-medium text-[var(--color-text)]">E-mail *</label>
                <input id="user-email" aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? "user-email-error" : undefined} type="email" value={formModal.user.email} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, email: e.target.value } })} className={inputClass("email")} />
                {errors.email && <p id="user-email-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.email}</p>}
              </div>
              <div>
                <label htmlFor="user-matricula" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Matrícula *</label>
                <input id="user-matricula" type="text" value={formModal.user.matricula ?? ""} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, matricula: e.target.value } })} className={inputClass("matricula")} />
                {errors.matricula && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.matricula}</p>}
              </div>
              <div>
                <label htmlFor="user-tag" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Tag *</label>
                <select id="user-tag" aria-invalid={Boolean(errors.tagId)} aria-describedby={errors.tagId ? "user-tag-error" : undefined} value={formModal.user.tagId ?? ""} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, tagId: e.target.value } })}
                  className={inputClass("tagId")}
                >
                  <option value="" disabled>Selecione uma tag</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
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
          <p className="text-sm text-[var(--color-text-subtle)]">Os dados associados, incluindo notificações e permissões, serão removidos.</p>
          <p className="mt-2 text-sm font-semibold text-[var(--color-danger)]">
            Esta ação NÃO pode ser desfeita.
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
    <Suspense fallback={<div className="p-6 text-sm text-[var(--color-text-subtle)]">Carregando usuários...</div>}>
      <AdminUsersContent />
    </Suspense>
  );
}
