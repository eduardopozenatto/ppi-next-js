"use client";

import Image from "next/image";
import { useCallback, useEffect, useState, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/Button/Button";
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
  const tagParam = searchParams.get("tag");
  const [users, setUsers] = useState<User[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [previousTagParam, setPreviousTagParam] = useState(tagParam);
  const [filterTag, setFilterTag] = useState(tagParam || "all");
  const [formModal, setFormModal] = useState<{ mode: "create" | "edit"; user: Omit<User, "id" | "createdAt"> & { id?: string } } | null>(null);
  const [deleteModal, setDeleteModal] = useState<User | null>(null);
  const [createdTempPasswordModal, setCreatedTempPasswordModal] = useState<{ name: string; email: string; tempPassword: string } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const { addToast } = useToast();

  if (tagParam !== previousTagParam) {
    setPreviousTagParam(tagParam);
    if (tagParam) setFilterTag(tagParam);
  }

  const fetchUsersAndTags = useCallback(() => (
    Promise.all([
      api.get<ApiResponse<User[]>>("/users"),
      api.get<ApiResponse<Tag[]>>("/tags"),
    ])
      .then(([usersRes, tagsRes]) => {
        setUsers(usersRes.data ?? []);
        setTags(tagsRes.data ?? []);
      })
      .catch(() => {
        addToast({ title: "Erro", message: "Falha ao carregar usuários e perfis", variant: "error" });
      })
      .finally(() => setLoading(false))
  ), [addToast]);

  useEffect(() => {
    void fetchUsersAndTags();
  }, [fetchUsersAndTags]);

  const filtered = users.filter((u) => {
    const matchSearch = u.name.toLowerCase().includes(search.toLowerCase()) || u.email.toLowerCase().includes(search.toLowerCase()) || (u.matricula ?? "").includes(search);
    const matchTag = filterTag === "all" ? true : filterTag === "none" ? !u.tagId : u.tagId === filterTag;
    return matchSearch && matchTag;
  });

  function getTagName(tagId?: string) {
    return tags.find((t) => t.id === tagId)?.name ?? "—";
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
    if (!formModal?.user.tagId) newErrors.tagId = "Perfil é obrigatório";
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }

  async function handleSave() {
    if (!validateForm() || !formModal) return;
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
      setFormModal(null);
      setErrors({});
      await fetchUsersAndTags();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao salvar usuário", variant: "error" });
    }
  }

  async function handleDelete() {
    if (!deleteModal) return;
    try {
      await api.del(`/users/${deleteModal.id}`);
      addToast({ title: "Excluído", message: "Usuário excluído permanentemente", variant: "success" });
      setDeleteModal(null);
      await fetchUsersAndTags();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao excluir", variant: "error" });
    }
  }

  const inputClass = (field: string) =>
    `w-full rounded-lg border bg-[var(--color-bg)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:outline-none focus:ring-1 ${
      errors[field] ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"
    }`;

  return (
    <div>
      <PageHeader
        title="Usuários"
        description="Gerencie as contas com acesso ao LabControl."
        actions={<Button type="button" onClick={() => setFormModal({ mode: "create", user: { ...EMPTY_USER } })}>Novo usuário</Button>}
      />

      {/* Search & Filter */}
      <div role="search" aria-label="Busca de usuários" className="mb-5 grid gap-3 border-b border-[var(--color-border)] pb-4 sm:grid-cols-[minmax(0,1fr)_minmax(11rem,16rem)]">
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Usuário
          <input type="search" placeholder="Nome, e-mail ou matrícula" value={search} onChange={(e) => setSearch(e.target.value)}
            className="min-h-11 w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm font-normal text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]" />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          Perfil
          <select value={filterTag} onChange={(e) => setFilterTag(e.target.value)} className="min-h-11 w-full rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-3 py-2 text-sm font-normal text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
            <option value="all">Todos os perfis</option>
            <option value="none">Sem perfil / Sem tag</option>
            {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      </div>

      {/* Table */}
      <div className="overflow-x-auto rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)]">
        <table className="w-full min-w-[40rem] lg:min-w-[48rem] text-left text-sm">
          <thead className="border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold text-[var(--color-text-subtle)]">
            <tr>
              <th className="px-4 py-3">Usuário</th>
              <th className="px-4 py-3">Matrícula</th>
              <th className="px-4 py-3">Perfil</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 hidden md:table-cell">Desde</th>
              <th className="px-4 py-3 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--color-border)]">
            {loading ? (
               <tr><td colSpan={6} className="px-4 py-4 text-center text-[var(--color-text-subtle)]">Carregando...</td></tr>
            ) : filtered.length === 0 ? (
               <tr><td colSpan={6} className="px-4 py-4 text-center text-[var(--color-text-subtle)]">Nenhum usuário encontrado.</td></tr>
            ) : filtered.map((u) => (
              <tr key={u.id} className="hover:bg-[var(--color-bg-subtle)]/50">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    <UserAvatarCell name={u.name} avatarUrl={u.avatarUrl} />
                    <div>
                      <p className="font-medium text-[var(--color-text)]">{u.name}</p>
                      <p className="text-xs text-[var(--color-text-subtle)]">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3 font-mono text-xs text-[var(--color-text-subtle)]">{u.matricula ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold" style={{ backgroundColor: getTagColor(u.tagId) + "20", color: getTagColor(u.tagId) }}>
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: getTagColor(u.tagId) }} />
                    {getTagName(u.tagId)}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <button type="button" onClick={() => toggleStatus(u)} aria-label={u.isActive ? "Desativar" : "Ativar"}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${u.isActive ? "bg-[var(--color-primary)]" : "bg-[var(--color-border-strong)]"}`}
                  >
                    <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${u.isActive ? "translate-x-5" : "translate-x-0"}`} />
                  </button>
                  <span className="ml-2 text-xs text-[var(--color-text-subtle)]">{u.isActive ? "Ativo" : "Inativo"}</span>
                </td>
                <td className="hidden px-4 py-3 text-[var(--color-text-subtle)] md:table-cell">{formatDate(u.createdAt)}</td>
                <td className="px-4 py-3 text-right">
                  <div className="flex justify-end gap-1">
                    <button type="button" onClick={() => setFormModal({ mode: "edit", user: { ...u } })} className="rounded px-2 py-1 text-xs font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)]">Editar</button>
                    <button type="button" onClick={() => setDeleteModal(u)} className="rounded px-2 py-1 text-xs font-medium text-[var(--color-danger)] hover:bg-red-50 dark:hover:bg-red-950/30">Excluir</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Create/Edit Modal */}
      {formModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setFormModal(null)}>
          <div className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-lg bg-[var(--color-bg)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()} aria-labelledby="user-edit-title" role="dialog" aria-modal="true">
            <h2 id="user-edit-title" className="text-lg font-semibold text-[var(--color-text)]">{formModal.mode === "create" ? "Novo Usuário" : "Editar Usuário"}</h2>
            <div className="mt-4 space-y-4">
              <div>
                <label htmlFor="user-name" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Nome Completo *</label>
                <input id="user-name" type="text" value={formModal.user.name} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, name: e.target.value } })} className={inputClass("name")} />
                {errors.name && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.name}</p>}
              </div>
              <div>
                <label htmlFor="user-email" className="mb-1 block text-sm font-medium text-[var(--color-text)]">E-mail *</label>
                <input id="user-email" type="email" value={formModal.user.email} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, email: e.target.value } })} className={inputClass("email")} />
                {errors.email && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.email}</p>}
              </div>
              <div>
                <label htmlFor="user-matricula" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Matrícula *</label>
                <input id="user-matricula" type="text" value={formModal.user.matricula ?? ""} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, matricula: e.target.value } })} className={inputClass("matricula")} />
                {errors.matricula && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.matricula}</p>}
              </div>
              <div>
                <label htmlFor="user-tag" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Perfil *</label>
                <select id="user-tag" value={formModal.user.tagId ?? ""} onChange={(e) => setFormModal({ ...formModal, user: { ...formModal.user, tagId: e.target.value } })}
                  className={inputClass("tagId")}
                >
                  <option value="" disabled>Selecione um perfil...</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
                {errors.tagId && <p className="mt-1 text-xs text-[var(--color-danger)]">{errors.tagId}</p>}
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => { setFormModal(null); setErrors({}); }}>Cancelar</Button>
              <Button type="button" onClick={handleSave}>{formModal.mode === "create" ? "Cadastrar" : "Salvar"}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Senha Provisória Gerada */}
      {createdTempPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-fade-in" onClick={() => setCreatedTempPasswordModal(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl space-y-4 animate-slide-up" onClick={(e) => e.stopPropagation()} aria-labelledby="user-created-title" role="dialog" aria-modal="true">
            <div>
              <h2 id="user-created-title" className="text-lg font-bold text-[var(--color-text)]">Usuário Cadastrado com Sucesso!</h2>
              <p className="mt-1 text-xs text-[var(--color-text-subtle)]">{createdTempPasswordModal.name} ({createdTempPasswordModal.email})</p>
            </div>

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

            <p className="text-xs leading-relaxed text-[var(--color-warning)] font-medium bg-amber-500/10 p-3 rounded-xl border border-amber-500/20">
              Aviso: Esta senha de 6 dígitos só é exibida <strong>uma única vez nesta tela</strong>. Forneça-a ao usuário para que ele possa realizar a troca obrigatória no primeiro acesso.
            </p>

            <div className="flex justify-end pt-2">
              <Button type="button" onClick={() => setCreatedTempPasswordModal(null)}>
                Entendido
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setDeleteModal(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()} aria-labelledby="user-delete-title" role="dialog" aria-modal="true">
            <h2 id="user-delete-title" className="text-lg font-semibold text-[var(--color-text)]">
              Confirmar Exclusão Permanente
            </h2>
            <p className="mt-2 text-sm text-[var(--color-text-subtle)]">
              Tem certeza que deseja excluir permanentemente o usuário &quot;{deleteModal.name}&quot;?
              Todos os dados associados (notificações, permissões) serão removidos.
            </p>
            <p className="mt-2 text-sm font-semibold text-[var(--color-danger)]">
              Esta ação NÃO pode ser desfeita.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setDeleteModal(null)}>Cancelar</Button>
              <button type="button" onClick={handleDelete} className="rounded-xl bg-[var(--color-danger)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700">Excluir Permanentemente</button>
            </div>
          </div>
        </div>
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
