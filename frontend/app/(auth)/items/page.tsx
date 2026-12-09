"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/Button/Button";
import { CatalogCategories, useCatalogCategories } from "@/components/inventory/CategoryList";
import { CatalogSearchBar, type CatalogFilters } from "@/components/inventory/CatalogSearchBar";
import { InventoryCatalogGrid } from "@/components/inventory/InventoryCatalogGrid";
import { EmptyState } from "@/components/shared/EmptyState";
import { PageHeader } from "@/components/shared/PageHeader";
import { api } from "@/lib/api/client";
import type { PaginatedResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";

const emptyFilters: CatalogFilters = { search: "", categories: [], availableOnly: false, sort: "name-asc" };

function catalogQuery(filters: typeof emptyFilters, page: number) {
  const params = new URLSearchParams();
  if (filters.search) params.set("q", filters.search);
  for (const id of filters.categories) params.append("categoria", id);
  if (filters.availableOnly) params.set("disponiveis", "1");
  if (filters.sort === "name-desc") params.set("ordem", filters.sort);
  if (page > 1) params.set("pagina", String(page));
  return params.toString();
}

function CatalogLoading() {
  return <p role="status" className="text-sm text-[var(--color-text-subtle)]">Carregando equipamentos…</p>;
}

export default function CatalogPage() {
  return (
    <div className="@container/catalog mx-auto max-w-[88rem]">
      <PageHeader title="Buscar itens" className="mb-2 border-0 pb-0 sm:mb-3" />
      <Suspense fallback={<CatalogLoading />}>
        <CatalogResults />
      </Suspense>
    </div>
  );
}

function CatalogResults() {
  const params = useSearchParams();
  const filters: CatalogFilters = {
    search: (params.get("q") ?? "").trim().slice(0, 200),
    categories: [...new Set(params.getAll("categoria").filter(id => id && id.length <= 128))].sort(),
    availableOnly: params.get("disponiveis") === "1",
    sort: params.get("ordem") === "name-desc" ? "name-desc" : "name-asc",
  };
  const requestedPage = Number(params.get("pagina") ?? "1");
  const page = Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= 100_000 ? requestedPage : 1;
  const query = catalogQuery(filters, page);
  const requestParams = new URLSearchParams({ page: String(page), limit: "12", sort: filters.sort });
  if (filters.search) {
    requestParams.set("search", filters.search);
    requestParams.set("searchDescription", "true");
  }
  for (const id of filters.categories) requestParams.append("categoryIds", id);
  if (filters.availableOnly) requestParams.set("availableOnly", "true");
  const endpoint = `/inventory?${requestParams}`;

  const categories = useCatalogCategories();
  const options = Array.isArray(categories) ? categories : [];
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
    const nextQuery = catalogQuery({ ...nextFilters, categories: [...new Set(nextFilters.categories)].sort() }, nextPage);
    if (params.toString() === nextQuery) return;
    window.history.pushState(null, "", nextQuery ? `/items?${nextQuery}` : "/items");
  }

  function clearFilters() {
    if (searchInput.current) {
      searchInput.current.value = "";
      searchInput.current.focus();
    }
    navigate({ ...emptyFilters, sort: filters.sort }, 1);
  }
  const activeFilters = [
    filters.search ? { key: "search", label: filters.search, clear: { ...filters, search: "" } } : null,
    ...filters.categories.map(id => ({
      key: `category-${id}`, label: options.find(category => category.id === id)?.name ?? "Categoria indisponível",
      clear: { ...filters, categories: filters.categories.filter(categoryId => categoryId !== id) },
    })),
    filters.availableOnly ? { key: "availability", label: "Só disponíveis", clear: { ...filters, availableOnly: false } } : null,
  ].filter(entry => entry !== null);
  const hasFilters = activeFilters.length > 0;

  function goToPage(nextPage: number) {
    navigate(filters, nextPage);
    resultsRegion.current?.focus();
  }

  return (
    <>
      <CatalogSearchBar filters={filters} input={searchInput} onSearch={next => navigate(next, 1)}
        showImages={showImages} onToggleImages={() => setShowImages(value => !value)} categories={categories} />
      <div className="mt-1.5 grid min-w-0 gap-2 @min-[58rem]/catalog:mt-4 @min-[58rem]/catalog:grid-cols-[10.5rem_minmax(0,1fr)] @min-[58rem]/catalog:gap-4 @min-[76rem]/catalog:grid-cols-[12rem_minmax(0,1fr)]">
        <CatalogCategories categories={categories} selected={filters.categories}
          onChange={selection => navigate({ ...filters, categories: selection, search: searchInput.current?.value.trim() ?? filters.search }, 1)} />
        <section ref={resultsRegion} tabIndex={-1} aria-label="Resultados da busca" className="@container min-w-0 scroll-mt-20 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--color-primary)]">
          {hasFilters && (
            <div aria-label="Filtros aplicados" className="mb-2 flex min-w-0 flex-wrap items-center gap-1.5">
              {activeFilters.map(entry => (
                <button key={entry.key} type="button" aria-label={`Remover filtro ${entry.label}`}
                  onClick={() => { navigate(entry.clear, 1); searchInput.current?.focus(); }}
                  className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-2.5 text-sm focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]">
                  <span className="min-w-0 truncate">{entry.label}</span><span aria-hidden="true">×</span>
                </button>
              ))}
              <button type="button" onClick={clearFilters} className="min-h-11 px-2 text-sm font-medium text-[var(--color-primary)] underline-offset-4 hover:underline">
                Limpar filtros
              </button>
            </div>
          )}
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
            <div className="space-y-2.5 sm:space-y-3">
              <p className="text-sm font-medium text-[var(--color-text-subtle)]" role="status">
                {result.total} {result.total === 1 ? "equipamento encontrado" : "equipamentos encontrados"}
              </p>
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
      </div>
    </>
  );
}
