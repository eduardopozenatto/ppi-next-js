"use client";

import { Input } from "@/components/Input/Input";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api/client";
import { Tag, TagPermissions } from "@/types/settings";
import { Button } from "@/components/Button/Button";
import { UserAccessDialog } from "./UserAccessDialog";
import { canOpenAdminPage } from "@/lib/navigation";
import { useAuth } from "@/hooks/useAuth";
import { PERMISSION_LABELS } from "./CategoriesList";
import type { ApiResponse } from "@/types/api";

const DEFAULT_PERMISSIONS: TagPermissions = {
  ver_itens: false, pedir_emprestimos: false, ver_notificacoes: false,
  consultar_atrasos: false, consultar_dashboard_operacional: false,
  manipular_estoque: false, gerar_relatorios: false, aprovar_emprestimos: false,
  gerenciar_itens: false, gerenciar_usuarios: false,
  gerenciar_roles: false, gerenciar_categorias: false, gerenciar_permissoes: false,
};

const PRESET_COLORS = [
  "#0f62fe", "#24a148", "#f1c21b", "#da1e28", "#8a3ffc",
  "#ff832b", "#007d79", "#a56eff", "#005d5d", "#e62573",
];

type FormTag = { id?: string; name: string; color: string; description: string; permissions: TagPermissions };

export function TagsList() {
  const { user, refreshUser } = useAuth();
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [formModal, setFormModal] = useState<{ mode: "create" | "edit"; tag: FormTag } | null>(null);
  const [deleteModal, setDeleteModal] = useState<Tag | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [hexInput, setHexInput] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const fetchTags = useCallback(() => (
    api.get<ApiResponse<Tag[]>>("/tags", { cache: "no-store" })
      .then((res) => {
        setTags(res.data ?? []);
        setLoadError(false);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  ), []);

  useEffect(() => {
    void fetchTags();
  }, [fetchTags]);

  const filtered = tags.filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()));

  /** Nome da tag do usuário logado */
  const currentUserTagName = user?.tag?.name?.toLowerCase() ?? "";

  function isDuplicateName(name: string, excludeId?: string): boolean {
    return tags.some(
      (t) => t.name.toLowerCase() === name.trim().toLowerCase() && t.id !== excludeId
    );
  }

  function resetFeedback(button: HTMLButtonElement) {
    trigger.current = button;
    setActionError("");
    setStatus("");
  }

  function close() {
    setFormModal(null);
    setDeleteModal(null);
    setActionError("");
    window.requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else searchInput.current?.focus();
    });
  }

  function openCreate(button: HTMLButtonElement) {
    resetFeedback(button);
    const initialColor = PRESET_COLORS[0];
    setFormModal({ mode: "create", tag: { name: "", color: initialColor, description: "", permissions: { ...DEFAULT_PERMISSIONS } } });
    setHexInput(initialColor);
    setErrors({});
  }

  function openEdit(tag: Tag, button: HTMLButtonElement) {
    resetFeedback(button);
    setFormModal({ mode: "edit", tag: { id: tag.id, name: tag.name, color: tag.color, description: tag.description ?? "", permissions: { ...tag.permissions } } });
    setHexInput(tag.color);
    setErrors({});
  }

  function handleColorChange(color: string) {
    if (!formModal) return;
    setFormModal({ ...formModal, tag: { ...formModal.tag, color } });
    setHexInput(color);
  }

  function handleHexInputChange(value: string) {
    setHexInput(value);
    // Auto-apply when valid hex
    if (/^#[0-9a-fA-F]{6}$/.test(value) && formModal) {
      setFormModal({ ...formModal, tag: { ...formModal.tag, color: value } });
    }
  }

  async function submit() {
    if (writing.current || (!formModal && !deleteModal)) return;
    if (deleteModal && (deleteModal.name.toLowerCase() === currentUserTagName || (deleteModal.userCount ?? 0) > 0)) return;
    if (formModal) {
      const errs: Record<string, string> = {};
      if (!formModal.tag.name.trim()) errs.name = "Nome é obrigatório";
      else if (isDuplicateName(formModal.tag.name, formModal.tag.id)) errs.name = "Já existe uma tag com este nome.";
      if (!formModal.tag.description.trim()) errs.description = "Descrição é obrigatória";
      setErrors(errs);
      if (errs.name || errs.description) {
        document.getElementById(errs.name ? "tag-name" : "tag-desc")?.focus();
        return;
      }

      const original = tags.find(tag => tag.id === formModal.tag.id);
      if (original?.name.toLowerCase() === currentUserTagName &&
        !window.confirm("Você está editando sua própria tag de acesso. As alterações serão aplicadas imediatamente. Deseja continuar?")) return;
    }

    writing.current = true;
    setSaving(true);
    setActionError("");
    try {
      if (formModal) {
        if (formModal.mode === "create") await api.post("/tags", formModal.tag);
        else {
          await api.put(`/tags/${formModal.tag.id}`, formModal.tag);
          void refreshUser();
        }
        setStatus(`Tag “${formModal.tag.name}” ${formModal.mode === "create" ? "criada" : "atualizada"}.`);
      } else if (deleteModal) {
        await api.del(`/tags/${deleteModal.id}`);
        setStatus(`Tag “${deleteModal.name}” excluída.`);
      }
      await fetchTags();
      close();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Não foi possível salvar a alteração.");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  function togglePermission(key: keyof TagPermissions) {
    if (!formModal) return;
    setFormModal({
      ...formModal,
      tag: { ...formModal.tag, permissions: { ...formModal.tag.permissions, [key]: !formModal.tag.permissions[key] } },
    });
  }

  const inputClass = (field: string) =>
    `w-full rounded-lg border px-4 py-2.5 text-sm text-[var(--color-text)] focus:outline-none focus:ring-1 ${
      errors[field] ? "border-[var(--color-danger)] focus:ring-[var(--color-danger)]" : "border-[var(--color-border)] focus:border-[var(--color-primary)] focus:ring-[var(--color-primary)]"
    }`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <Input ref={searchInput} label="Buscar tag" type="search" value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <Button aria-haspopup="dialog" className="min-h-11 w-auto py-2 text-sm sm:min-w-0 [.dark_&]:text-slate-950"
          onClick={event => openCreate(event.currentTarget)}>Nova tag</Button>
      </div>
      {status && <p role="status" className="text-sm text-[var(--color-text-subtle)]">{status}</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar as tags.</p>
          <Button variant="secondary" onClick={() => void fetchTags()}>Tentar novamente</Button>
        </div>
      )}
      {loading && <p role="status">Carregando tags…</p>}
      {!loading && !loadError && filtered.length === 0 && <p className="p-3 text-sm text-[var(--color-text-subtle)]">Nenhuma tag encontrada.</p>}
      {filtered.length > 0 && (
        <ul aria-label="Tags cadastradas" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {filtered.map(tag => {
            const activePermissions = Object.entries(tag.permissions)
              .filter(([, enabled]) => enabled)
              .map(([key]) => PERMISSION_LABELS[key] || key);
            const count = tag.userCount ?? 0;
            const members = `${count} ${count === 1 ? "usuário" : "usuários"}`;
            return (
              <li key={tag.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
                <div className="min-w-0 flex-[1_1_18rem] space-y-1 break-words">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                      <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} aria-hidden="true" />
                      <span className="min-w-0 break-words">{tag.name}</span>
                    </span>
                    {user && canOpenAdminPage("/admin/users", user) ? (
                      <Link href={`/admin/users?tag=${encodeURIComponent(tag.id)}`}
                        className="rounded-sm text-xs text-[var(--color-text-subtle)] underline underline-offset-2"
                        aria-label={`Ver ${members} da tag ${tag.name}`}>{members}</Link>
                    ) : <span className="text-xs text-[var(--color-text-subtle)]">{members}</span>}
                  </div>
                  {tag.description && <p className="text-sm text-[var(--color-text-subtle)]">{tag.description}</p>}
                  <p className="text-xs text-[var(--color-text-subtle)]">
                    {activePermissions.length > 0 ? activePermissions.join(" · ") : "Nenhuma permissão ativa"}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" aria-haspopup="dialog" aria-label={`Editar tag ${tag.name}`} className="min-h-10 w-auto px-2 py-1 text-sm sm:min-w-0"
                    onClick={event => openEdit(tag, event.currentTarget)}>Editar</Button>
                  <Button variant="ghost" aria-haspopup="dialog" aria-label={`Excluir tag ${tag.name}`} className="min-h-10 w-auto px-2 py-1 text-sm text-[var(--color-danger)] sm:min-w-0"
                    onClick={event => { resetFeedback(event.currentTarget); setDeleteModal(tag); }}>Excluir</Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {formModal && (
        <UserAccessDialog title={formModal.mode === "create" ? "Nova tag" : "Editar tag"} busy={saving} onClose={close}>
          <form noValidate onSubmit={event => { event.preventDefault(); void submit(); }}>
            <fieldset disabled={saving} className="mt-4 min-w-0 space-y-4">
              {/* Name */}
              <div>
                <label htmlFor="tag-name" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Nome *</label>
                <input id="tag-name" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "tag-name-error" : undefined} type="text" value={formModal.tag.name}
                  onChange={(e) => setFormModal({ ...formModal, tag: { ...formModal.tag, name: e.target.value } })}
                  className={inputClass("name")} />
                {errors.name && <p id="tag-name-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.name}</p>}
              </div>

              {/* Description */}
              <div>
                <label htmlFor="tag-desc" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Descrição *</label>
                <input id="tag-desc" aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? "tag-description-error" : undefined} type="text" value={formModal.tag.description}
                  onChange={(e) => setFormModal({ ...formModal, tag: { ...formModal.tag, description: e.target.value } })}
                  className={inputClass("description")} />
                {errors.description && <p id="tag-description-error" className="mt-1 text-xs text-[var(--color-danger)]">{errors.description}</p>}
              </div>

              {/* Color */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--color-text)]">Cor</label>
                <div className="flex flex-wrap items-center gap-2">
                  {PRESET_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => handleColorChange(c)}
                      className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 ${
                        formModal.tag.color === c ? "border-[var(--color-text)] scale-110 ring-2 ring-[var(--color-primary)] ring-offset-2" : "border-transparent"
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={`Selecionar cor ${c}`} aria-pressed={formModal.tag.color === c}
                    />
                  ))}
                </div>
                {/* Hex input */}
                <div className="mt-3 flex items-center gap-3">
                  <div
                    className="h-8 w-8 shrink-0 rounded-full border border-[var(--color-border)]"
                    style={{ backgroundColor: formModal.tag.color }}
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    value={hexInput}
                    onChange={(e) => handleHexInputChange(e.target.value)}
                    placeholder="#000000"
                    maxLength={7}
                    className="w-28 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-1.5 text-sm font-mono text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)]"
                    aria-label="Código hexadecimal da cor"
                  />
                </div>
              </div>

              {/* Permissions */}
              <div>
                <label className="mb-2 block text-sm font-medium text-[var(--color-text)]">Permissões</label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {Object.entries(PERMISSION_LABELS).map(([key, label]) => (
                    <label key={key} className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--color-border)] px-3 py-2 transition-colors hover:bg-[var(--color-bg-subtle)]">
                      <input
                        type="checkbox"
                        checked={Boolean(formModal.tag.permissions[key as keyof TagPermissions])}
                        onChange={() => togglePermission(key as keyof TagPermissions)}
                        className="h-4 w-4 rounded border-[var(--color-border)] text-[var(--color-primary)] focus:ring-[var(--color-primary)]"
                      />
                      <span className="text-sm text-[var(--color-text)]">{label}</span>
                    </label>
                  ))}
                </div>
                <p className="mt-2 text-xs text-[var(--color-text-subtle)]">
                  É permitido salvar uma tag sem permissões ativas (ex.: tag de acesso bloqueado temporário).
                </p>
              </div>
            </fieldset>
            {actionError && <p role="alert" className="mt-3 text-sm text-[var(--color-danger)]">{actionError}</p>}
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={close}>Cancelar</Button>
              <Button type="submit" disabled={saving} className="[.dark_&]:text-slate-950">
                {saving ? "Salvando…" : formModal.mode === "create" ? "Criar" : "Salvar"}
              </Button>
            </div>
          </form>
        </UserAccessDialog>
      )}

      {deleteModal && (() => {
        const ownTag = deleteModal.name.toLowerCase() === currentUserTagName;
        const linkedUsers = deleteModal.userCount ?? 0;
        const blocked = ownTag || linkedUsers > 0;
        return (
          <UserAccessDialog title="Excluir tag" busy={saving} onClose={close}>
            <div className="mt-3 space-y-3 text-sm">
              <p className="break-words font-semibold">{deleteModal.name}</p>
              <p>{ownTag ? "A exclusão da sua própria tag de acesso está bloqueada."
                : linkedUsers === 1 ? "Há 1 usuário vinculado a esta tag. Reatribua a tag do usuário antes de excluí-la."
                : linkedUsers > 1 ? `Há ${linkedUsers} usuários vinculados a esta tag. Reatribua suas tags antes de excluí-la.`
                : "A tag será excluída permanentemente."}</p>
              {!ownTag && linkedUsers > 0 && user && canOpenAdminPage("/admin/users", user) && (
                <Link href={`/admin/users?tag=${encodeURIComponent(deleteModal.id)}`} onClick={close}
                  className="inline-block rounded-sm font-medium underline underline-offset-2">Ver usuários desta tag</Link>
              )}
              {actionError && <p role="alert" className="text-[var(--color-danger)]">{actionError}</p>}
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={close}>{blocked ? "Fechar" : "Cancelar"}</Button>
              {!blocked && <Button variant="ghost" disabled={saving} onClick={() => void submit()}
                className="text-[var(--color-danger)]">{saving ? "Excluindo…" : "Excluir"}</Button>}
            </div>
          </UserAccessDialog>
        );
      })()}
    </div>
  );
}
