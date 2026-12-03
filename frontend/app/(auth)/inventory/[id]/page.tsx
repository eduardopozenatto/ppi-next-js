"use client";

import { useEffect, useState, use } from "react";
import Image from "next/image";
import Link from "next/link";
import { PageHeader } from "@/components/shared/PageHeader";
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
  const [imgError, setImgError] = useState(false);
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
  const src = imgError || !rawSrc ? "/buttonIcons/box.svg" : rawSrc;

  return (
    <div>
      <Link href={backHref}
        className="mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-sm text-sm font-medium text-[var(--color-text)] underline-offset-4 hover:underline">
        <span aria-hidden="true">←</span> {backLabel}
      </Link>
      <PageHeader title={item.name} description={item.category} />

      <div className="grid items-start gap-5 sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div className={cn(
          "relative w-full max-w-md justify-self-center overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-subtle)] sm:aspect-square",
          src === "/buttonIcons/box.svg" ? "h-28 sm:h-auto" : "aspect-[4/3]",
        )}>
          <Image
            src={src}
            alt={item.name}
            fill
            className={cn(
              src === "/buttonIcons/box.svg" ? "object-contain p-7 opacity-70 sm:p-14" : "object-cover",
              src === "/buttonIcons/box.svg" && "theme-icon",
            )}
            sizes="(max-width: 1024px) 100vw, 400px"
            unoptimized
            onError={() => setImgError(true)}
          />
        </div>
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 sm:p-6">
          <dl className="grid grid-cols-3 gap-2 sm:gap-4">
            <div>
              <dt className="text-xs font-semibold text-[var(--color-text-subtle)]">Disponível</dt>
              <dd className="mt-1 text-lg font-bold tabular-nums text-[var(--color-text)]">{item.availableQuantity}</dd>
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
          {item.description && (
            <div className="mt-4 space-y-1">
              <h2 className="text-sm font-semibold text-[var(--color-text)]">Descrição</h2>
              <p className="break-words text-sm leading-relaxed text-[var(--color-text-subtle)]">{item.description}</p>
            </div>
          )}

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
      </div>
    </div>
  );
}
