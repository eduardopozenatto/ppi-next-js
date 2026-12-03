"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { useToast } from "@/components/shared/Toast";
import { useCart } from "@/contexts/CartContext";
import { useAuth } from "@/hooks/useAuth";
import { getStaticUrl } from "@/lib/static-url";
import { cn } from "@/lib/utils";
import type { LabInventoryListItem } from "@/types/lab-inventory";

interface InventoryCatalogGridProps {
  items: LabInventoryListItem[];
  showImages: boolean;
  catalogQuery: string;
}

export function InventoryCatalogGrid({ items, showImages, catalogQuery }: InventoryCatalogGridProps) {
  const { addItem, items: cartItems } = useCart();
  const { user } = useAuth();
  const canBorrow = user?.userPermissions.pedir_emprestimos === true;
  const { addToast } = useToast();
  const [expandedImages, setExpandedImages] = useState<Record<string, boolean>>({});
  const [imageErrors, setImageErrors] = useState<Record<string, boolean>>({});

  return (
    <section aria-label="Equipamentos encontrados" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {items.map(item => {
        const photo = imageErrors[item.id] ? "" : getStaticUrl(item.image);
        const available = item.availableQuantity > 0;
        const cartItem = cartItems.find(line => line.id === item.id);
        const canAdd = available && (!cartItem ||
          cartItem.quantity < Math.min(cartItem.availableQuantity, item.availableQuantity));
        const isImageVisible = expandedImages[item.id] ?? showImages;
        const detailPath = `/inventory/${encodeURIComponent(item.id)}`;
        const detailHref = `${detailPath}?${new URLSearchParams({ catalogo: catalogQuery })}`;

        return (
          <article key={item.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3 sm:p-4">
            <Link href={detailHref} aria-labelledby={`catalog-item-${item.id}`}
              className="group flex flex-1 items-start gap-3 rounded-sm">
              {isImageVisible && (
                <div className="relative size-18 shrink-0 overflow-hidden rounded-lg bg-[var(--color-bg-subtle)] sm:size-20">
                  <Image
                    src={photo || "/buttonIcons/box.svg"}
                    alt=""
                    fill
                    sizes="(min-width: 640px) 80px, 72px"
                    className={photo ? "object-cover" : "theme-icon object-contain p-5"}
                    unoptimized
                    onError={() => { if (photo) setImageErrors(previous => ({ ...previous, [item.id]: true })); }}
                  />
                </div>
              )}
              <div className="min-w-0 space-y-1">
                <h2 id={`catalog-item-${item.id}`} className="break-words text-base font-semibold underline-offset-4 group-hover:underline">
                  {item.name}
                </h2>
                <p className="break-words text-sm text-[var(--color-text-subtle)]">{item.category}</p>
                <p className={cn("text-sm font-medium", available ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]")}>
                  {available ? `${item.availableQuantity} ${item.availableQuantity === 1 ? "unidade disponível" : "unidades disponíveis"}` : "Indisponível"}
                </p>
                {item.description && <p className="line-clamp-1 break-words text-sm text-[var(--color-text-subtle)]">{item.description}</p>}
              </div>
            </Link>
            {(canBorrow || photo) && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[var(--color-border)] pt-2">
                {canBorrow && (
                  <>
                    <Button
                      variant="ghost"
                      className="min-h-11 w-auto px-3 py-2 text-sm sm:min-w-0"
                      aria-label={`Adicionar ${item.name} ao carrinho`}
                      disabled={!canAdd}
                      onClick={() => {
                        addItem(item, 1);
                        addToast({
                          title: "Adicionado ao carrinho",
                          message: `1x ${item.name} foi adicionado ao seu carrinho.`,
                          variant: "success",
                        });
                      }}
                    >
                      Carrinho
                    </Button>

                    {available ? (
                      <Link
                        href={`/loans/new?item=${encodeURIComponent(item.id)}`}
                        aria-label={`Solicitar ${item.name}`}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--color-border-strong)] px-3 py-2 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-bg-subtle)]"
                      >
                        Solicitar
                      </Link>
                    ) : (
                      <Button variant="secondary" className="min-h-11 w-auto px-3 py-2 text-sm sm:min-w-0" disabled>Solicitar</Button>
                    )}
                  </>
                )}
                {photo && (
                  <Button
                    variant="ghost"
                    className="min-h-11 w-auto px-2 py-2 text-sm sm:min-w-0"
                    aria-label={`${isImageVisible ? "Ocultar foto" : "Ver foto"} de ${item.name}`}
                    onClick={() => setExpandedImages(previous => ({ ...previous, [item.id]: !isImageVisible }))}
                  >
                    {isImageVisible ? "Ocultar foto" : "Ver foto"}
                  </Button>
                )}
              </div>
            )}
          </article>
        );
      })}
    </section>
  );
}
