"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/Button/Button";
import { api } from "@/lib/api/client";
import type { ApiResponse } from "@/types/api";

type Tag = { id: string; name: string };
const fieldClass = "w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm";

export function AnnouncementComposer({ onSent }: { onSent: (delivered: number) => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"all" | "tags">("all");
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [tags, setTags] = useState<Tag[]>();
  const [tagError, setTagError] = useState(false);
  const [tagRevision, setTagRevision] = useState(0);
  const [count, setCount] = useState<number>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef<string | undefined>(undefined);
  const busy = useRef(false);

  useEffect(() => {
    if (audience !== "tags") return;
    let current = true;
    api.get<ApiResponse<Tag[]>>("/notifications/announcements/tags").then(({ data }) => {
      if (current) setTags(data);
    }).catch(() => { if (current) setTagError(true); });
    return () => { current = false; };
  }, [audience, tagRevision]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || !title.trim() || !body.trim() || (audience === "tags" && !tagIds.length)) return;
    busy.current = true;
    setWorking(true);
    setError("");
    const selection = { audience, tagIds: audience === "tags" ? tagIds : [] };
    try {
      if (count === undefined) {
        const { data } = await api.post<ApiResponse<{ count: number }>>("/notifications/announcements/preview", selection);
        setCount(data.count);
      } else if (count > 0) {
        requestId.current ??= crypto.randomUUID();
        const { data } = await api.post<ApiResponse<{ delivered: number }>>("/notifications/announcements", {
          ...selection, title, body, requestId: requestId.current,
        });
        onSent(data.delivered);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível publicar o comunicado.");
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }

  return (
    <form onSubmit={submit} onChange={() => setCount(undefined)} aria-label="Novo comunicado"
      className="mb-4 rounded-lg border border-[var(--color-border)] p-4">
      <fieldset disabled={working} className="grid gap-3">
        <label className="grid gap-1 text-sm font-medium">
          Título
          <input required maxLength={120} value={title} className={fieldClass} onChange={event => setTitle(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Mensagem
          <textarea required rows={4} maxLength={2000} value={body} className={fieldClass} onChange={event => setBody(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium sm:max-w-xs">
          Público
          <select value={audience} className={fieldClass} onChange={event => {
            setTagError(false);
            setAudience(event.target.value === "tags" ? "tags" : "all");
          }}>
            <option value="all">Todos os usuários ativos com acesso</option>
            <option value="tags">Usuários das tags selecionadas</option>
          </select>
        </label>
        {audience === "tags" && (
          <fieldset className="flex max-h-44 flex-wrap gap-x-4 overflow-y-auto rounded-md border border-[var(--color-border)] px-3 py-1">
            <legend className="px-1 text-sm">Tags</legend>
            {tagError && <Button type="button" variant="ghost" onClick={() => { setTagError(false); setTagRevision(value => value + 1); }}>Tentar carregar tags</Button>}
            {!tags && !tagError && <p role="status" className="text-sm">Carregando tags…</p>}
            {tags?.length === 0 && <p className="text-sm">Nenhuma tag cadastrada.</p>}
            {tags?.map(tag => (
              <label key={tag.id} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[var(--color-primary)]" checked={tagIds.includes(tag.id)}
                  onChange={event => setTagIds(event.target.checked ? [...tagIds, tag.id] : tagIds.filter(id => id !== tag.id))} />
                {tag.name}
              </label>
            ))}
          </fieldset>
        )}
        {count !== undefined && (
          <p role="status" className="text-sm">
            {count === 0 ? "Nenhum destinatário tem acesso às notificações neste público."
              : `O comunicado será enviado a ${count} ${count === 1 ? "destinatário" : "destinatários"}.`}
          </p>
        )}
        {error && <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>}
        <Button type="submit" className="w-auto justify-self-start px-4 text-sm"
          disabled={working || count === 0 || (audience === "tags" && !tagIds.length)}>
          {working ? "Aguarde…" : count === undefined ? "Conferir destinatários" : "Confirmar envio"}
        </Button>
      </fieldset>
    </form>
  );
}
