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
  const catalogQuery = typeof catalogo === "string" ? new URLSearchParams(catalogo).toString() : "";
  const catalogHref = catalogQuery ? `/items?${catalogQuery}` : "/items";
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
    const canManageStock = user?.userPermissions.manipular_estoque === true;
    const backToStock = !catalogQuery && canManageStock;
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
          <Link href={backToStock ? "/inventory" : catalogHref}
            className="text-[var(--color-primary)] underline-offset-4 hover:underline">
            {backToStock ? "Voltar para o estoque" : "Voltar ao catálogo"}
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
      <PageHeader
        title={item.name}
        description={item.category}
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={catalogHref}
              className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] px-3.5 py-2 text-sm font-semibold text-[var(--color-text)] transition-all hover:bg-[var(--color-bg-subtle)]"
            >
              ← Voltar ao Catálogo
            </Link>
            {canBorrow && <Link
              href="/cart"
              className="rounded-xl bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-[var(--color-primary-hover)] flex items-center gap-2"
            >
              <span>Ir para o carrinho</span>
              {totalCount > 0 && (
                <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold text-white">
                  {totalCount}
                </span>
              )}
            </Link>}
          </div>
        }
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,25rem)_1fr] lg:items-start">
        <div className="relative flex items-center justify-center aspect-square w-full max-w-md justify-self-center overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-subtle)] lg:max-w-none">
          <Image
            src={src}
            alt={item.name}
            fill
            className={cn(
              src.endsWith(".svg") ? "object-contain p-16 opacity-70" : "object-cover",
              src === "/buttonIcons/box.svg" && "theme-icon",
            )}
            sizes="(max-width: 1024px) 100vw, 400px"
            unoptimized
            onError={() => setImgError(true)}
          />
        </div>
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg)] p-4 sm:p-6">
          <h2 className="text-sm font-semibold text-[var(--color-text)]">Descrição</h2>
          <p className="mt-2 text-sm leading-relaxed text-[var(--color-text-subtle)]">
            {item.description}
          </p>
          <dl className="mt-8 grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-xs font-semibold uppercase text-[var(--color-text-subtle)]">Total</dt>
              <dd className="mt-1 text-lg font-bold text-[var(--color-text)]">{item.quantity}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[var(--color-text-subtle)]">
                Disponível
              </dt>
              <dd className="mt-1 text-lg font-bold text-[var(--color-text)]">{item.availableQuantity}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase text-[var(--color-text-subtle)]">
                Emprestados
              </dt>
              <dd className="mt-1 text-lg font-bold text-[var(--color-text)]">{item.loanedQuantity}</dd>
            </div>
          </dl>

          {!item.isActive ? (
            <p role="status" className="mt-6 border-t border-[var(--color-border)] pt-4 text-sm">Item inativo.</p>
          ) : canBorrow && !canRequest ? (
            <p role="status" className="mt-6 border-t border-[var(--color-border)] pt-4 text-sm">Indisponível para empréstimo no momento.</p>
          ) : canRequest && (
            <div className="mt-8 border-t border-[var(--color-border)] pt-6">
              <label className="block text-sm font-medium text-[var(--color-text)] mb-2">
                Quantidade desejada:
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 rounded-xl border border-[var(--color-border)] p-1 bg-[var(--color-bg-subtle)]">
                  <button
                    type="button"
                    onClick={() => setSelectedQty((q) => Math.max(1, q - 1))}
                    disabled={selectedQty <= 1}
                    className="flex h-11 w-11 items-center justify-center rounded-lg bg-[var(--color-bg)] text-base font-bold text-[var(--color-text)] shadow-xs transition-colors hover:bg-[var(--color-bg-subtle)] disabled:opacity-40"
                    aria-label="Diminuir quantidade"
                  >
                    −
                  </button>
                  <span className="w-10 text-center text-sm font-bold text-[var(--color-text)]">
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

                <Button
                  type="button"
                  variant="secondary"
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
                  + Adicionar ao Carrinho
                </Button>

                <Link
                  href={`/loans/new?item=${encodeURIComponent(item.id)}`}
                  className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white transition-all hover:bg-[var(--color-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                >
                  Solicitar agora
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
