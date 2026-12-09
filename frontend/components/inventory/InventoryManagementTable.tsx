"use client";

import Image from "next/image";
import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { api } from "@/lib/api/client";
import { inventoryImageError, inventoryImageTypes, uploadInventoryImage } from "@/lib/inventory-image";
import { getStaticUrl } from "@/lib/static-url";
import { useToast } from "@/components/shared/Toast";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { InventoryLabelDialog } from "@/components/inventory/InventoryLabelDialog";
import { QuarantineReleaseDialog } from "@/components/inventory/QuarantineReleaseDialog";
import { inventoryLabelUrl } from "@/lib/inventory-links";
import { useAuth } from "@/hooks/useAuth";
import type { PaginatedResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";
import { ItemCategoryPicker } from "./ItemCategoryPicker";
import { loadInventoryCategories } from "@/lib/inventory-categories";
import type { Category } from "@/types/settings";

type EditableItem = {
  id: string;
  name: string;
  description: string;
  quantity: number;
  availableQuantity: number;
  originalQuantity: number;
  originalAvailableQuantity: number;
  protectedQuantity: number;
  updatedAt?: string;
  categoryIds: string[];
  knownCategories: NonNullable<LabInventoryListItem["categories"]>;
  image: string;
  isActive: boolean;
};

function ItemThumbnail({ name, image }: { name: string; image?: string | null }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const src = getStaticUrl(image);

  if (!src || src === failedSrc) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--color-bg-subtle)] text-[10px] font-bold text-[var(--color-text-subtle)] border border-[var(--color-border)]">
        <svg className="h-4 w-4 text-[var(--color-text-subtle)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
        </svg>
      </div>
    );
  }

  return (
    <Image
      src={src}
      width={32}
      height={32}
      alt={name}
      onError={() => setFailedSrc(src)}
      className="h-8 w-8 shrink-0 rounded-lg object-cover border border-[var(--color-border)]"
    />
  );
}

export function InventoryManagementTable() {
  const { user } = useAuth();
  const canManageStock = user?.userPermissions.manipular_estoque === true;
  const [term, setTerm] = useState("");
  const [search, setSearch] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [availableOnly, setAvailableOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [snapshot, setSnapshot] = useState<{
    endpoint: string;
    result: PaginatedResponse<LabInventoryListItem> | "error";
  } | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [editModal, setEditModal] = useState<EditableItem | null>(null);
  const [deleteModal, setDeleteModal] = useState<LabInventoryListItem | null>(null);
  const [label, setLabel] = useState<{ id: string; name: string; url: string } | null>(null);
  const [release, setRelease] = useState<{ id: string; name: string; quarantinedQuantity: number } | null>(null);
  const labelTrigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultsRegion = useRef<HTMLDivElement>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRequest = useRef(false);
  const [photoOnly, setPhotoOnly] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { addToast } = useToast();

  const params = new URLSearchParams({ limit: "20", page: String(page), includeInactive: "true" });
  if (search) {
    params.set("search", search);
    params.set("searchDescription", "true");
  }
  if (categoryId) params.set("categoryId", categoryId);
  if (availableOnly) params.set("availableOnly", "true");
  const endpoint = `/inventory/management?${params}`;
  const result = snapshot?.endpoint === endpoint ? snapshot.result : null;
  const hasFilters = Boolean(search || categoryId || availableOnly);

  useEffect(() => {
    let current = true;
    loadInventoryCategories()
      .then(categories => { if (current) setCategories(categories); })
      .catch(() => {
        if (current) addToast({ title: "Erro", message: "Falha ao carregar categorias", variant: "error" });
      });
    return () => { current = false; };
  }, [addToast]);

  useEffect(() => {
    let current = true;
    api.get<PaginatedResponse<LabInventoryListItem>>(endpoint, { cache: "no-store" })
      .then(data => {
        if (!current) return;
        const lastPage = Math.max(1, data.totalPages);
        if (page > lastPage) setPage(lastPage);
        else setSnapshot({ endpoint, result: data });
      })
      .catch(() => { if (current) setSnapshot({ endpoint, result: "error" }); });
    return () => { current = false; };
  }, [endpoint, page, revision]);

  useEffect(() => () => {
    if (imagePreview?.startsWith("blob:")) URL.revokeObjectURL(imagePreview);
  }, [imagePreview]);

  function refreshItems() {
    setRevision(value => value + 1);
  }

  function changePage(nextPage: number) {
    resultsRegion.current?.focus();
    setPage(nextPage);
  }

  function openLabel(item: LabInventoryListItem, trigger: HTMLButtonElement) {
    const url = inventoryLabelUrl(item.id, process.env.NEXT_PUBLIC_APP_URL || window.location.origin);
    if (!url) {
      addToast({ title: "Etiqueta indisponível", message: "Confira a URL pública do LabControl e a referência do item.", variant: "error" });
      return;
    }
    labelTrigger.current = trigger;
    setLabel({ id: item.id, name: item.name, url });
  }

  function openEditModal(item: LabInventoryListItem) {
    setPhotoOnly(false);
    setPhotoError("");
    const knownCategories = item.categories ?? categories.filter(category => category.name === item.category);
    setEditModal({
      id: item.id,
      name: item.name,
      description: item.description || "",
      quantity: item.quantity,
      availableQuantity: item.availableQuantity,
      originalQuantity: item.quantity,
      originalAvailableQuantity: item.availableQuantity,
      protectedQuantity: (item.reservedQuantity ?? 0) + item.loanedQuantity + (item.quarantinedQuantity ?? 0),
      updatedAt: item.updatedAt,
      categoryIds: knownCategories.map(category => category.id),
      knownCategories,
      image: item.image,
      isActive: item.isActive,
    });
    setImageFile(null);
    setImagePreview(getStaticUrl(item.image));
  }

  function handleImageSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const error = inventoryImageError(file);
    setPhotoError(error ?? "");
    if (error) return;
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  const changesStock = editModal && (editModal.quantity !== editModal.originalQuantity ||
    editModal.availableQuantity !== editModal.originalAvailableQuantity);
  const changesCategories = editModal && (editModal.categoryIds.length !== editModal.knownCategories.length ||
    editModal.categoryIds.some((id, index) => id !== editModal.knownCategories[index]?.id));
  const invalidBalance = Boolean(editModal && changesStock && (
    !Number.isInteger(editModal.quantity) || !Number.isInteger(editModal.availableQuantity) ||
    editModal.quantity > 2_147_483_647 ||
    editModal.availableQuantity < 0 ||
    editModal.quantity < editModal.availableQuantity + editModal.protectedQuantity
  ));

  function closeEdit() {
    setEditModal(null);
    setImageFile(null);
    setImagePreview(null);
    setPhotoError("");
    setPhotoOnly(false);
  }

  async function handleSaveEdit() {
    if (!editModal || savingRequest.current || (!photoOnly && (invalidBalance || !editModal.categoryIds.length))) return;
    savingRequest.current = true;
    setSaving(true);
    setPhotoError("");
    try {
      if (!photoOnly) {
        await api.put(`/inventory/${editModal.id}`, {
          name: editModal.name,
          description: editModal.description,
          ...(changesStock && {
            quantity: editModal.quantity,
            availableQuantity: editModal.availableQuantity,
          }),
          ...((changesCategories || changesStock) && { expectedUpdatedAt: editModal.updatedAt }),
          ...(changesCategories && { categoryIds: editModal.categoryIds }),
          isActive: editModal.isActive,
        });
      }
      if (imageFile) {
        try {
          await uploadInventoryImage(editModal.id, imageFile);
        } catch (error) {
          setPhotoOnly(true);
          setPhotoError(error instanceof Error ? error.message : "Não foi possível enviar a foto.");
          return;
        }
      }
      addToast({ title: "Atualizado", message: "Item atualizado com sucesso", variant: "success" });
      closeEdit();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao atualizar", variant: "error" });
    } finally {
      refreshItems();
      savingRequest.current = false;
      setSaving(false);
    }
  }

  async function toggleItemStatus(item: LabInventoryListItem) {
    try {
      await api.put(`/inventory/${item.id}`, { isActive: !item.isActive });
      addToast({ title: "Atualizado", message: "Status do item alterado", variant: "success" });
      refreshItems();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao alterar status", variant: "error" });
    }
  }

  async function handleDelete() {
    if (!deleteModal) return;
    try {
      await api.del(`/inventory/${deleteModal.id}`);
      addToast({ title: "Excluído", message: "Item excluído com sucesso", variant: "success" });
      setDeleteModal(null);
      refreshItems();
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao excluir", variant: "error" });
    }
  }

  const inputClass = "w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none focus:ring-1 focus:ring-[var(--color-primary)]";

  return (
    <>
      <form role="search" aria-label="Filtrar estoque" className="mb-3 flex flex-wrap items-end gap-3"
        onSubmit={event => { event.preventDefault(); setSearch(term.trim()); setPage(1); }}>
        <div className="min-w-0 flex-[1_1_16rem]">
          <Input ref={searchInput} label="Buscar por nome ou descrição" type="search" value={term} maxLength={200}
            onChange={event => setTerm(event.target.value)} />
        </div>
        <label className="flex min-w-0 flex-[1_1_12rem] flex-col gap-1.5 text-sm font-medium xl:flex-[0_1_13rem]">
          Categoria
          <select className="min-h-11 w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3"
            value={categoryId} onChange={event => { setCategoryId(event.target.value); setPage(1); }}>
            <option value="">Todas as categorias</option>
            {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
          </select>
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={availableOnly} className="size-4 accent-[var(--color-primary)]"
            onChange={event => { setAvailableOnly(event.target.checked); setPage(1); }} />
          Com saldo
        </label>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary" className="min-h-11 w-auto py-2 text-sm sm:min-w-0">Buscar</Button>
          {hasFilters && (
            <Button variant="ghost" className="min-h-11 w-auto py-2 text-sm sm:min-w-0" onClick={() => {
              setTerm(""); setSearch(""); setCategoryId(""); setAvailableOnly(false); setPage(1);
              searchInput.current?.focus();
            }}>Limpar filtros</Button>
          )}
        </div>
      </form>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] pt-3">
        <p role="status" className="text-sm text-[var(--color-text-subtle)]">
          {result && result !== "error" && `${result.total} ${result.total === 1 ? "item encontrado" : "itens encontrados"}`}
        </p>
        <Link href="/inventory/new"
          className="inline-flex min-h-11 items-center rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] [.dark_&]:text-slate-950">
          Adicionar item
        </Link>
      </div>

      <div ref={resultsRegion} tabIndex={-1} aria-label="Resultados do estoque"
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
        <table role="table" aria-label="Itens do estoque" className="block w-full text-left text-sm xl:table">
          <thead role="rowgroup" className="sr-only xl:not-sr-only xl:table-header-group border-b border-[var(--color-border)] bg-[var(--color-bg-subtle)] text-xs font-semibold uppercase tracking-wide text-[var(--color-text-subtle)]">
            <tr>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Categorias</th>
              <th className="text-right tabular-nums px-4 py-3">Total</th>
              <th className="text-right tabular-nums px-4 py-3">Disponível</th>
              <th className="text-right tabular-nums px-4 py-3">Emprestados</th>
              <th className="text-right tabular-nums px-4 py-3">Quarentena</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-end">Ações</th>
            </tr>
          </thead>
          <tbody role="rowgroup" className="block divide-y divide-[var(--color-border)] xl:table-row-group">
            {result === null ? (
              <tr className="block xl:table-row"><td colSpan={8} className="block p-4 text-center text-[var(--color-text-subtle)] xl:table-cell" role="cell"><span role="status">Carregando…</span></td></tr>
            ) : result === "error" ? (
              <tr className="block xl:table-row"><td colSpan={8} className="block space-y-2 p-4 text-center xl:table-cell" role="cell">
                <p role="alert" className="text-sm text-[var(--color-danger)]">Falha ao carregar estoque.</p>
                <Button variant="secondary" onClick={refreshItems}>Tentar novamente</Button>
              </td></tr>
            ) : result.data.length === 0 ? (
              <tr className="block xl:table-row"><td colSpan={8} className="block p-4 text-center text-[var(--color-text-subtle)] xl:table-cell" role="cell">Nenhum item encontrado.</td></tr>
            ) : result.data.map(item => (
              <tr role="row" key={item.id} className="grid grid-cols-4 items-center gap-x-2 gap-y-1 p-3 hover:bg-[var(--color-bg-subtle)]/60 xl:table-row xl:p-0">
                <td role="cell" className="col-span-4 min-w-0 xl:px-3 xl:py-2.5">
                  <div className="flex items-center gap-3">
                    <ItemThumbnail name={item.name} image={item.image} />
                    <span className="min-w-0 break-words font-medium text-[var(--color-text)]">{item.name}</span>
                  </div>
                </td>
                <td role="cell" className="col-span-4 min-w-0 break-words text-[var(--color-text-subtle)] xl:px-3 xl:py-2.5">{item.categories?.map(category => category.name).join(" · ") || item.category}</td>
                <td role="cell" className="min-w-0 py-1 tabular-nums xl:px-3 xl:py-2.5 xl:text-right">
                  <span aria-hidden="true" className="block break-words text-xs text-[var(--color-text-subtle)] xl:hidden">Total</span>{item.quantity}
                </td>
                <td role="cell" className="min-w-0 py-1 tabular-nums xl:px-3 xl:py-2.5 xl:text-right">
                  <span aria-hidden="true" className="block break-words text-xs text-[var(--color-text-subtle)] xl:hidden">Disponível</span>{item.availableQuantity}
                </td>
                <td role="cell" className="min-w-0 py-1 tabular-nums xl:px-3 xl:py-2.5 xl:text-right">
                  <span aria-hidden="true" className="block break-words text-xs text-[var(--color-text-subtle)] xl:hidden">Em uso</span>{item.loanedQuantity}
                </td>
                <td role="cell" className="min-w-0 py-1 tabular-nums xl:px-3 xl:py-2.5 xl:text-right">
                  <span aria-hidden="true" className="block break-words text-xs text-[var(--color-text-subtle)] xl:hidden">Quarentena</span>{item.quarantinedQuantity ?? 0}
                </td>
                <td role="cell" className="col-span-4 whitespace-nowrap xl:px-3 xl:py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleItemStatus(item)}
                    aria-label={`${item.isActive ? "Desativar" : "Ativar"} ${item.name}`}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      item.isActive ? "bg-[var(--color-primary)]" : "bg-gray-300"
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${
                        item.isActive ? "translate-x-5" : "translate-x-0"
                      }`}
                    />
                  </button>
                  <span className="ml-2 text-xs text-[var(--color-text-subtle)]">
                    {item.isActive ? "Ativo" : "Inativo"}
                  </span>
                </td>
                <td role="cell" className="col-span-4 xl:px-3 xl:py-2.5">
                  <div className="flex flex-wrap items-center gap-1 xl:justify-end">
                    <Link
                      href={`/inventory/${item.id}`}
                      className="inline-flex min-h-8 items-center rounded px-2 py-1 text-xs font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)]"
                    >Ver</Link>
                    <button
                      type="button"
                      onClick={() => openEditModal(item)}
                      className="inline-flex min-h-8 items-center rounded px-2 py-1 text-xs font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)]"
                    >Editar</button>
                    {canManageStock && item.isActive && (
                      <button type="button" aria-haspopup="dialog"
                        aria-label={`Imprimir etiqueta de ${item.name}`}
                        onClick={event => openLabel(item, event.currentTarget)}
                        className="inline-flex min-h-8 items-center rounded px-2 py-1 text-xs font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)] focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
                      >Imprimir etiqueta</button>
                    )}
                    {canManageStock && (item.quarantinedQuantity ?? 0) > 0 && (
                      <button type="button" aria-haspopup="dialog" aria-label={`Liberar unidades de ${item.name}`}
                        onClick={() => setRelease({ id: item.id, name: item.name, quarantinedQuantity: item.quarantinedQuantity ?? 0 })}
                        className="inline-flex min-h-8 items-center rounded px-2 py-1 text-xs font-medium text-[var(--color-text-subtle)] hover:bg-[var(--color-bg-subtle)] hover:text-[var(--color-text)]">
                        Liberar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDeleteModal(item)}
                      className="inline-flex min-h-8 items-center rounded px-2 py-1 text-xs font-medium text-[var(--color-danger)] hover:bg-red-50 dark:hover:bg-red-950/30"
                    >Excluir</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {result && result !== "error" && result.totalPages > 1 && (
        <nav aria-label="Páginas do estoque" className="mt-4 flex flex-wrap items-center gap-3">
          <Button variant="secondary" disabled={page <= 1} className="w-auto py-2 text-sm sm:min-w-0"
            onClick={() => changePage(page - 1)}>Anterior</Button>
          <span className="text-sm tabular-nums">Página {page} de {result.totalPages}</span>
          <Button variant="secondary" disabled={page >= result.totalPages} className="w-auto py-2 text-sm sm:min-w-0"
            onClick={() => changePage(page + 1)}>Próxima</Button>
        </nav>
      )}

      {canManageStock && label && (
        <InventoryLabelDialog {...label} onClose={() => {
          setLabel(null);
          window.requestAnimationFrame(() => labelTrigger.current?.focus());
        }} />
      )}

      {canManageStock && release && (
        <QuarantineReleaseDialog item={release} onClose={() => {
          setRelease(null);
        }} onReleased={() => {
          setRelease(null);
          refreshItems();
          addToast({ title: "Liberação registrada", variant: "success" });
        }} />
      )}

      {/* Edit Modal */}
      {editModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => { if (!savingRequest.current) closeEdit(); }}>
          <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Editar Item</h2>
            <fieldset disabled={saving} className="mt-4 min-w-0 space-y-4">
              {photoOnly ? <p role="status" className="text-sm">As alterações do item foram salvas. Tente enviar apenas a foto novamente.</p> : (<>
                <div>
                  <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Nome *</label>
                  <input type="text" value={editModal.name} onChange={(e) => setEditModal({ ...editModal, name: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Descrição</label>
                  <textarea rows={3} value={editModal.description} onChange={(e) => setEditModal({ ...editModal, description: e.target.value })} className={inputClass} />
                </div>
                <ItemCategoryPicker
                  options={[...categories, ...editModal.knownCategories.filter(known => !categories.some(category => category.id === known.id))]}
                  selected={editModal.categoryIds}
                  onChange={categoryIds => setEditModal({ ...editModal, categoryIds })}
                  error={!editModal.categoryIds.length ? "Selecione pelo menos uma categoria." : undefined}
                  disabled={saving}
                />
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="edit-stock-total" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Quantidade total</label>
                    <input id="edit-stock-total" type="number" min={editModal.protectedQuantity} aria-describedby="edit-stock-limit" aria-invalid={invalidBalance} value={editModal.quantity} onChange={(e) => setEditModal({ ...editModal, quantity: Number(e.target.value) })} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="edit-stock-available" className="mb-1 block text-sm font-medium text-[var(--color-text)]">Disponível</label>
                    <input id="edit-stock-available" type="number" min={0} max={Math.max(0, editModal.quantity - editModal.protectedQuantity)} aria-describedby="edit-stock-limit" aria-invalid={invalidBalance} value={editModal.availableQuantity} onChange={(e) => setEditModal({ ...editModal, availableQuantity: Number(e.target.value) })} className={inputClass} />
                  </div>
                </div>

                <p id="edit-stock-limit" className={invalidBalance ? "text-sm text-[var(--color-danger)]" : "text-sm text-[var(--color-text-subtle)]"}>
                  {invalidBalance
                    ? "Informe quantidades inteiras e não negativas. O total deve comportar o disponível e as unidades já comprometidas."
                    : `${editModal.protectedQuantity} unidade(s) entre reserva, empréstimo e quarentena.`}
                </p>

              </>)}

              {/* Image upload */}
              <div>
                <label className="mb-1 block text-sm font-medium text-[var(--color-text)]">Imagem</label>
                {imagePreview ? (
                  <div className="flex items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
                    <Image
                      src={imagePreview}
                      width={80}
                      height={80}
                      alt="Preview"
                      onError={() => setImagePreview(null)}
                      className="h-20 w-20 shrink-0 rounded-lg object-cover border border-[var(--color-border)]"
                    />
                    <div className="flex flex-col gap-2">
                      <button type="button" onClick={() => fileInputRef.current?.click()} className="self-start text-sm font-semibold text-[var(--color-primary)] hover:underline">
                        Trocar imagem
                      </button>
                      {imageFile && (
                        <button type="button" onClick={() => { setImagePreview(getStaticUrl(editModal.image)); setImageFile(null); setPhotoError(""); }} className="self-start text-sm font-semibold text-[var(--color-danger)] hover:underline">
                          Descartar nova foto
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="flex w-full flex-col items-center gap-2 rounded-xl border-2 border-dashed border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-6 text-sm text-[var(--color-text-subtle)] transition-colors hover:border-[var(--color-primary)]"
                  >
                    <svg className="h-7 w-7 text-[var(--color-text-subtle)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" />
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
                    </svg>
                    <span>Clique para selecionar</span>
                  </button>
                )}
                <input ref={fileInputRef} type="file" accept={inventoryImageTypes} aria-label="Selecionar imagem do item" className="hidden" onChange={handleImageSelect} />
                {photoError && <p role="alert" className="mt-2 text-sm text-[var(--color-danger)]">{photoError}</p>}
              </div>

              {!photoOnly && <div className="flex items-center gap-3">
                <label className="text-sm font-medium text-[var(--color-text)]">Ativo</label>
                <button
                  type="button"
                  onClick={() => setEditModal({ ...editModal, isActive: !editModal.isActive })}
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${editModal.isActive ? "bg-[var(--color-primary)]" : "bg-gray-300"}`}
                >
                  <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow-lg transition ${editModal.isActive ? "translate-x-5" : "translate-x-0"}`} />
                </button>
              </div>}
            </fieldset>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={closeEdit} disabled={saving}>{photoOnly ? "Fechar" : "Cancelar"}</Button>
              <Button type="button" onClick={handleSaveEdit} disabled={saving || (photoOnly ? !imageFile : invalidBalance || !editModal.categoryIds.length)}>{saving ? "Salvando…" : photoOnly ? "Tentar enviar foto" : "Salvar"}</Button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setDeleteModal(null)}>
          <div className="w-full max-w-md rounded-2xl bg-[var(--color-bg)] p-6 shadow-xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2 className="text-lg font-semibold text-[var(--color-text)]">Excluir Item</h2>
            <p className="mt-2 text-sm text-[var(--color-text-subtle)]">
              Excluir &quot;{deleteModal.name}&quot; do estoque? O nome e as quantidades permanecem nos empréstimos encerrados. Empréstimos em aberto e unidades em quarentena precisam ser resolvidos antes da exclusão.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <Button type="button" variant="secondary" onClick={() => setDeleteModal(null)}>Cancelar</Button>
              <button type="button" onClick={handleDelete} className="rounded-xl bg-[var(--color-danger)] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-700">
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
