"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/Button/Button";
import { CatalogSearchBar } from "@/components/inventory/CatalogSearchBar";
import { InventoryCatalogGrid } from "@/components/inventory/InventoryCatalogGrid";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { api } from "@/lib/api/client";
import type { PaginatedResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";

const emptyFilters = { search: "", category: "", availableOnly: false };

function catalogQuery(filters: typeof emptyFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.search) params.set("q", filters.search);
  if (filters.category) params.set("categoria", filters.category);
  if (filters.availableOnly) params.set("disponiveis", "1");
  if (page > 1) params.set("pagina", String(page));
  return params.toString();
}

function CatalogLoading() {
  return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando equipamentos…</p>;
}

export default function CatalogPage() {
  return (
    <div className="space-y-5">
      <PageHeader title="Buscar itens" />
      <Suspense fallback={<CatalogLoading />}>
        <CatalogResults />
      </Suspense>
    </div>
  );
}

function CatalogResults() {
  const params = useSearchParams();
  const filters = {
    search: (params.get("q") ?? "").trim().slice(0, 200),
    category: (params.get("categoria") ?? "").slice(0, 128),
    availableOnly: params.get("disponiveis") === "1",
  };
  const requestedPage = Number(params.get("pagina") ?? "1");
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100_000 ? requestedPage : 1;
  const query = catalogQuery(filters, page);
  const requestParams = new URLSearchParams({ page: String(page), limit: "12" });
  if (filters.search) {
    requestParams.set("search", filters.search);
    requestParams.set("searchDescription", "true");
  }
  if (filters.category) requestParams.set("categoryId", filters.category);
  if (filters.availableOnly) requestParams.set("availableOnly", "true");
  const endpoint = `/inventory?${requestParams}`;

  const [revision, setRevision] = useState(0);
  const [showImages, setShowImages] = useState(true);
  const searchInput = useRef<HTMLInputElement>(null);
  const resultsRegion = useRef<HTMLElement>(null);
  const [snapshot, setSnapshot] = useState<{
    key: string;
    response: PaginatedResponse<LabInventoryListItem> | "error";
  } | null>(null);
  const key = `${endpoint}#${revision}`;
  const result = snapshot?.key === key ? snapshot.response : null;

  useEffect(() => {
    if (searchInput.current) searchInput.current.value = filters.search;
  }, [filters.search]);

  useEffect(() => {
    let current = true;
    api.get<PaginatedResponse<LabInventoryListItem>>(endpoint, { cache: "no-store" })
      .then(response => { if (current) setSnapshot({ key, response }); })
      .catch(() => { if (current) setSnapshot({ key, response: "error" }); });
    return () => { current = false; };
  }, [endpoint, key]);

  function navigate(nextFilters: typeof filters, nextPage: number) {
    const nextQuery = catalogQuery(nextFilters, nextPage);
    if (params.toString() === nextQuery) return;
    window.history.pushState(null, "", nextQuery ? `/items?${nextQuery}` : "/items");
  }

  function clearFilters() {
    if (searchInput.current) {
      searchInput.current.value = "";
      searchInput.current.focus();
    }
    navigate(emptyFilters, 1);
  }
  const hasFilters = Boolean(filters.search || filters.category || filters.availableOnly);

  function goToPage(nextPage: number) {
    navigate(filters, nextPage);
    resultsRegion.current?.focus();
  }

  return (
    <>
      <CatalogSearchBar filters={filters} input={searchInput} onSearch={next => navigate(next, 1)} onClear={clearFilters} />
      <section ref={resultsRegion} tabIndex={-1} aria-label="Resultados da busca" className="rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-primary)]">
        {result === null ? <CatalogLoading /> : result === "error" ? (
          <div role="alert">
            <EmptyState
              title="Não foi possível carregar os equipamentos"
              action={<Button variant="secondary" onClick={() => setRevision(value => value + 1)}>Tentar novamente</Button>}
            />
          </div>
        ) : result.data.length === 0 ? (
          <EmptyState
            title={page > 1 ? "Esta página está vazia" : "Nenhum equipamento encontrado"}
            description={hasFilters ? "Revise a busca ou os filtros aplicados." : undefined}
            action={page > 1 ? (
              <Button variant="secondary" onClick={() => goToPage(1)}>Voltar à primeira página</Button>
            ) : hasFilters ? (
              <Button variant="secondary" onClick={clearFilters}>Limpar filtros</Button>
            ) : undefined}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-[var(--color-text-subtle)]" role="status">
                {result.total} {result.total === 1 ? "equipamento encontrado" : "equipamentos encontrados"}
              </p>
              <Button variant="secondary" onClick={() => setShowImages(value => !value)} className="min-h-11 w-auto py-2 text-sm sm:min-w-0">
                {showImages ? "Ocultar fotos" : "Mostrar fotos"}
              </Button>
            </div>
            <InventoryCatalogGrid
              key={String(showImages)}
              items={result.data}
              showImages={showImages}
              catalogQuery={query}
            />
            {result.totalPages > 1 && (
              <nav aria-label="Páginas do catálogo" className="flex flex-wrap items-center justify-center gap-3">
                <Button variant="secondary" disabled={page <= 1} onClick={() => goToPage(page - 1)} className="min-h-11 w-auto py-2 text-sm sm:min-w-0">
                  Anterior
                </Button>
                <span className="text-sm tabular-nums">Página {page} de {result.totalPages}</span>
                <Button variant="secondary" disabled={page >= result.totalPages} onClick={() => goToPage(page + 1)} className="min-h-11 w-auto py-2 text-sm sm:min-w-0">
                  Próxima
                </Button>
              </nav>
            )}
          </div>
        )}
      </section>
    </>
  );
}
