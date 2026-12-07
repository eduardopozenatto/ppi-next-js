"use client";

import { Input } from "@/components/Input/Input";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import { Category } from "@/types/settings";
import { Button } from "@/components/Button/Button";
import { UserAccessDialog } from "./UserAccessDialog";
import type { ApiResponse } from "@/types/api";

export const PERMISSION_LABELS: Record<string, string> = {
  ver_itens: "Visualizar itens",
  pedir_emprestimos: "Solicitar empréstimos",
  ver_notificacoes: "Ver notificações",
  manipular_estoque: "Manipular estoque",
  gerar_relatorios: "Gerar relatórios",
  consultar_dashboard_operacional: "Consultar painel operacional",
  consultar_atrasos: "Consultar valores estimados por atraso",
  aprovar_emprestimos: "Aprovar empréstimos",
  gerenciar_itens: "Gerenciar itens",
  gerenciar_usuarios: "Gerenciar usuários",
  gerenciar_roles: "Gerenciar tags",
  gerenciar_categorias: "Gerenciar categorias",
  gerenciar_permissoes: "Gerenciar permissões",
};

export { PERMISSION_LABELS as PERMISSION_LABELS_MAP };

type Editor =
  | { kind: "save"; name: string; id?: string }
  | { kind: "delete"; category: Category };

export function CategoriesList() {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);

  const fetchCategories = useCallback(async () => {
    try {
      const res = await api.get<ApiResponse<Category[]>>("/categories", { cache: "no-store" });
      setCategories(res.data ?? []);
      setLoadError(false);
    } catch {
      setLoadError(true);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void fetchCategories(); }, 0);
    return () => window.clearTimeout(timer);
  }, [fetchCategories]);

  const term = search.trim().toLowerCase();
  const filtered = categories?.filter(category => category.name.toLowerCase().includes(term)) ?? [];
  const linkedCount = editor?.kind === "delete" ? editor.category.linkedItemsCount ?? 0 : 0;

  function open(next: Editor, button: HTMLButtonElement) {
    trigger.current = button;
    setEditor(next);
    setError("");
    setStatus("");
  }

  function close() {
    setEditor(null);
    setError("");
    window.requestAnimationFrame(() => {
      if (trigger.current?.isConnected) trigger.current.focus();
      else searchInput.current?.focus();
    });
  }

  async function submit() {
    if (!editor || writing.current || linkedCount > 0) return;
    if (editor.kind === "save") {
      const name = editor.name.trim();
      if (!name || categories?.some(category => category.id !== editor.id && category.name.toLowerCase() === name.toLowerCase())) {
        setError(name ? "Já existe uma categoria com este nome." : "Informe o nome da categoria.");
        document.getElementById("cat-name")?.focus();
        return;
      }
    }

    writing.current = true;
    setSaving(true);
    setError("");
    try {
      if (editor.kind === "delete") {
        await api.del(`/categories/${editor.category.id}`);
        setStatus(`Categoria “${editor.category.name}” excluída.`);
      } else {
        const name = editor.name.trim();
        if (editor.id) await api.put(`/categories/${editor.id}`, { name });
        else await api.post("/categories", { name });
        setStatus(`Categoria “${name}” ${editor.id ? "atualizada" : "criada"}.`);
      }
      await fetchCategories();
      close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Não foi possível salvar a alteração.");
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 border-b border-[var(--color-border)] pb-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <Input ref={searchInput} label="Buscar categoria" type="search" value={search}
            onChange={event => setSearch(event.target.value)} />
        </div>
        <Button aria-haspopup="dialog" className="min-h-11 w-auto py-2 text-sm sm:min-w-0 [.dark_&]:text-slate-950"
          onClick={event => open({ kind: "save", name: "" }, event.currentTarget)}>Nova categoria</Button>
      </div>
      {status && <p role="status" className="text-sm text-[var(--color-text-subtle)]">{status}</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-sm text-[var(--color-danger)]">Não foi possível carregar as categorias.</p>
          <Button variant="secondary" onClick={() => void fetchCategories()}>Tentar novamente</Button>
        </div>
      )}
      {!categories && !loadError && <p role="status">Carregando categorias…</p>}
      {categories && filtered.length === 0 && <p className="p-3 text-sm text-[var(--color-text-subtle)]">Nenhuma categoria encontrada.</p>}
      {filtered.length > 0 && (
        <ul aria-label="Categorias cadastradas" className="divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
          {filtered.map(category => (
            <li key={category.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
              <div className="min-w-0 flex-[1_1_12rem] break-words">
                <p className="text-sm font-semibold">{category.name}</p>
                <p className="text-xs text-[var(--color-text-subtle)]">
                  {category.createdAt && <>Criada em {new Date(category.createdAt).toLocaleDateString("pt-BR")}</>}
                  {category.linkedItemsCount !== undefined && (
                    <>{category.createdAt && " · "}{category.linkedItemsCount} {category.linkedItemsCount === 1 ? "item" : "itens"}</>
                  )}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" aria-haspopup="dialog" aria-label={`Editar categoria ${category.name}`} className="min-h-10 w-auto px-2 py-1 text-sm sm:min-w-0"
                  onClick={event => open({ kind: "save", id: category.id, name: category.name }, event.currentTarget)}>Editar</Button>
                <Button variant="ghost" aria-haspopup="dialog" aria-label={`Excluir categoria ${category.name}`} className="min-h-10 w-auto px-2 py-1 text-sm text-[var(--color-danger)] sm:min-w-0"
                  onClick={event => open({ kind: "delete", category }, event.currentTarget)}>Excluir</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editor && (
        <UserAccessDialog title={editor.kind === "delete" ? "Excluir categoria" : editor.id ? "Editar categoria" : "Nova categoria"} busy={saving} onClose={close}>
          <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
            {editor.kind === "save" ? (
              <Input id="cat-name" label="Nome da categoria" value={editor.name} disabled={saving}
                aria-invalid={Boolean(error)} aria-describedby={error ? "category-error" : undefined}
                onChange={event => { setEditor({ ...editor, name: event.target.value }); setError(""); }} />
            ) : (
              <p className="break-words text-sm">
                <strong>{editor.category.name}</strong>
                {linkedCount === 1 ? " tem 1 item vinculado. A exclusão está bloqueada."
                  : linkedCount > 1 ? ` tem ${linkedCount} itens vinculados. A exclusão está bloqueada.`
                  : " será excluída permanentemente."}
              </p>
            )}
            {error && <p id="category-error" role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" disabled={saving} onClick={close}>{linkedCount > 0 ? "Fechar" : "Cancelar"}</Button>
              {linkedCount === 0 && (
                <Button type="submit" variant={editor.kind === "delete" ? "ghost" : "primary"} disabled={saving}
                  className={editor.kind === "delete" ? "text-[var(--color-danger)]" : "[.dark_&]:text-slate-950"}>
                  {saving ? "Salvando…" : editor.kind === "delete" ? "Excluir" : "Salvar"}
                </Button>
              )}
            </div>
          </form>
        </UserAccessDialog>
      )}
    </div>
  );
}
