"use client";

import { useEffect, useState, use } from "react";
import Image from "next/image";
import Link from "next/link";
import { useCatalogCategories } from "@/components/inventory/CategoryList";
import { Button } from "@/components/Button/Button";
import { api, ApiRequestError } from "@/lib/api/client";
import { useAuth } from "@/hooks/useAuth";
import { getStaticUrl } from "@/lib/static-url";
import { useCart } from "@/contexts/CartContext";
import { useToast } from "@/components/shared/Toast";
import { cn } from "@/lib/utils";
import type { ApiResponse } from "@/types/api";
import type { LabInventoryListItem } from "@/types/lab-inventory";

interface InventoryDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ catalogo?: string | string[] }>;
}

export default function InventoryDetailPage({ params, searchParams }: InventoryDetailPageProps) {
  const { id } = use(params);
  const { catalogo } = use(searchParams);
  return <InventoryItemDetail key={id} id={id} catalogo={catalogo} />;
}

function InventoryItemDetail({ id, catalogo }: { id: string; catalogo?: string | string[] }) {
  const { user } = useAuth();
  const fromCatalog = typeof catalogo === "string";
  const catalogQuery = fromCatalog ? new URLSearchParams(catalogo).toString() : "";
  const backToStock = !fromCatalog && user?.userPermissions.manipular_estoque === true;
  const backHref = backToStock ? "/inventory" : catalogQuery ? `/items?${catalogQuery}` : "/items";
  const backLabel = backToStock ? "Voltar ao estoque" : "Voltar ao catálogo";
  const [item, setItem] = useState<LabInventoryListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"missing" | "unavailable" | null>(null);
  const [revision, setRevision] = useState(0);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [selectedQty, setSelectedQty] = useState(1);

  const { addItem, totalCount } = useCart();
  const { addToast } = useToast();

  useEffect(() => {
    let current = true;
    api.get<ApiResponse<LabInventoryListItem>>(`/inventory/${encodeURIComponent(id)}`, { cache: "no-store" })
      .then(response => {
        if (current) {
          setItem(response.data);
          setError(null);
        }
      })
      .catch(failure => {
        if (current) setError(failure instanceof ApiRequestError && failure.statusCode === 404 ? "missing" : "unavailable");
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [id, revision]);

  if (loading) {
    return <div role="status" className="p-8 text-center text-[var(--color-text-subtle)]">Carregando item...</div>;
  }

  if (error || !item) {
    return (
      <div className="space-y-3 p-8 text-center">
        <h2 className="text-lg font-semibold text-[var(--color-text)]">
          {error === "unavailable" ? "Não foi possível carregar o item" : "Item não encontrado"}
        </h2>
        <div className="flex flex-wrap items-center justify-center gap-3">
          {error === "unavailable" && <Button variant="secondary" onClick={() => {
            setLoading(true);
            setRevision(value => value + 1);
          }}>Tentar novamente</Button>}
          <Link href={backHref}
            className="text-[var(--color-primary)] underline-offset-4 hover:underline">
            {backLabel}
          </Link>
        </div>
      </div>
    );
  }

  const canBorrow = user?.userPermissions.pedir_emprestimos === true;
  const canRequest = canBorrow && item.isActive && item.availableQuantity > 0;
  const rawSrc = getStaticUrl(item.image);
  const src = !rawSrc || rawSrc === failedSrc ? "/buttonIcons/box.svg" : rawSrc;

  return (
    <div className="@container mx-auto max-w-6xl">
      <Link href={backHref}
        className="mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm font-medium text-[var(--color-text)] underline-offset-4 hover:underline">
        <span aria-hidden="true">←</span> {backLabel}
      </Link>
      <div className="grid min-w-0 items-start gap-4 @min-[36rem]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] @min-[36rem]:gap-6 @min-[56rem]:gap-8">
        <div className={cn(
          "relative w-full overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] @min-[36rem]:aspect-square",
          src === "/buttonIcons/box.svg" ? "h-36 @min-[36rem]:h-auto" : "aspect-[4/3]",
        )}>
          <Image
            src={src}
            alt={item.name}
            fill
            className={cn(
              src === "/buttonIcons/box.svg" ? "object-contain p-7 opacity-70 sm:p-14" : "object-contain p-3 sm:p-5",
              src === "/buttonIcons/box.svg" && "theme-icon",
            )}
            sizes="(min-width: 640px) 45vw, 100vw"
            unoptimized
            onError={() => setFailedSrc(src)}
          />
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-4 sm:p-5 xl:p-6">
          {item.category && <p className="wrap-anywhere text-sm font-medium text-[var(--color-text-subtle)]">{item.categories?.map(category => category.name).join(" · ") || item.category}</p>}
          <h1 className="mt-1 wrap-anywhere text-2xl font-semibold tracking-tight sm:text-3xl">{item.name}</h1>
          <dl className="mt-4 grid grid-cols-3 gap-2 rounded-lg bg-[var(--color-bg-subtle)] p-3 sm:gap-4">
            <div>
              <dt className="text-xs font-semibold text-[var(--color-text-subtle)]">Disponível</dt>
              <dd className="mt-1 text-xl font-bold tabular-nums text-[var(--color-text)]">{item.availableQuantity}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold text-[var(--color-text-subtle)]">Total</dt>
              <dd className="mt-1 text-lg font-bold text-[var(--color-text)]">{item.quantity}</dd>
            </div>
            <div>
              <dt className="break-words text-xs font-semibold text-[var(--color-text-subtle)]">
                Emprestados
              </dt>
              <dd className="mt-1 text-lg font-bold text-[var(--color-text)]">{item.loanedQuantity}</dd>
            </div>
          </dl>

          {!item.isActive ? (
            <p role="status" className="mt-6 border-t border-[var(--color-border)] pt-4 text-sm">Item inativo.</p>
          ) : item.availableQuantity <= 0 ? (
            <p role="status" className="mt-6 border-t border-[var(--color-border)] pt-4 text-sm">Indisponível para empréstimo no momento.</p>
          ) : canRequest && (
            <div className="mt-5 space-y-3 border-t border-[var(--color-border)] pt-4">
              <p id="requested-quantity" className="text-sm font-medium text-[var(--color-text)]">Quantidade para o carrinho</p>
              <div role="group" aria-labelledby="requested-quantity" className="inline-flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-1">
                <button
                  type="button"
                  onClick={() => setSelectedQty((q) => Math.max(1, q - 1))}
                  disabled={selectedQty <= 1}
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--color-bg)] text-base font-bold text-[var(--color-text)] shadow-xs transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-40"
                  aria-label="Diminuir quantidade"
                >
                  −
                </button>
                <span aria-live="polite" className="w-10 text-center text-sm font-bold text-[var(--color-text)]">
                  {selectedQty}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedQty((q) => Math.min(item.availableQuantity, q + 1))}
                  disabled={selectedQty >= item.availableQuantity}
                  className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--color-bg)] text-base font-bold text-[var(--color-text)] shadow-xs transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-40"
                  aria-label="Aumentar quantidade"
                >
                  +
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="min-h-11 w-auto py-2 text-sm sm:min-w-0"
                  onClick={() => {
                    addItem(
                      {
                        id: item.id,
                        name: item.name,
                        category: item.category,
                        availableQuantity: item.availableQuantity,
                        image: item.image,
                      },
                      selectedQty
                    );
                    addToast({
                      title: "Adicionado ao carrinho",
                      message: `${selectedQty}x ${item.name} foi adicionado ao seu carrinho.`,
                      variant: "success",
                    });
                  }}
                >
                  Adicionar ao carrinho
                </Button>

                <Link
                  href={`/loans/new?item=${encodeURIComponent(item.id)}`}
                  className="inline-flex min-h-11 items-center rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] [.dark_&]:text-slate-950"
                >
                  Solicitar agora
                </Link>
              </div>
            </div>
          )}
          {canBorrow && totalCount > 0 && (
            <Link href="/cart" className="mt-3 inline-flex min-h-10 items-center rounded-sm text-sm font-medium text-[var(--color-text)] underline underline-offset-4">
              Ver carrinho ({totalCount})
            </Link>
          )}
        </div>
        {item.description && (
          <section aria-labelledby="item-description" className="min-w-0 rounded-xl border border-[var(--color-border)] p-4 @min-[36rem]:col-span-2 sm:p-5">
            <h2 id="item-description" className="text-base font-semibold">Descrição do equipamento</h2>
            <p className="mt-2 max-w-[72ch] whitespace-pre-line wrap-anywhere text-sm leading-relaxed text-[var(--color-text-subtle)]">{item.description}</p>
          </section>
        )}
        {!backToStock && item.category && <MoreFromCategory category={item.category} />}
      </div>
    </div>
  );
}

function MoreFromCategory({ category }: { category: string }) {
  const categories = useCatalogCategories();
  const selected = Array.isArray(categories) ? categories.find(option => option.name === category) : undefined;
  if (!selected) return null;

  return (
    <Link href={`/items?${new URLSearchParams({ categoria: selected.id })}`}
      className="inline-flex min-h-11 w-fit items-center rounded-lg border border-[var(--color-border)] px-3 text-sm font-medium text-[var(--color-primary)] underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--color-primary)] @min-[36rem]:col-span-2">
      Ver mais desta categoria
    </Link>
  );
}
