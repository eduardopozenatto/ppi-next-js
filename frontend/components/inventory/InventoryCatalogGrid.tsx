"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Button } from "@/components/Button/Button";
import { useToast } from "@/components/shared/Toast";
import { useCart } from "@/contexts/CartContext";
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
        const detailHref = catalogQuery ? `${detailPath}?catalogo=${encodeURIComponent(catalogQuery)}` : detailPath;

        return (
          <article key={item.id} className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)]">
            <Link href={detailHref} className="group block focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)]">
              {isImageVisible && (
                <div className="relative aspect-[16/9] overflow-hidden bg-[var(--color-bg-subtle)]">
                  <Image
                    src={photo || "/buttonIcons/box.svg"}
                    alt=""
                    fill
                    sizes="(min-width: 1280px) 30vw, (min-width: 640px) 50vw, 100vw"
                    className={photo ? "object-cover" : "theme-icon object-contain p-10"}
                    unoptimized
                    onError={() => { if (photo) setImageErrors(previous => ({ ...previous, [item.id]: true })); }}
                  />
                </div>
              )}
              <h2 className="break-words px-4 pt-4 text-base font-semibold group-hover:underline">{item.name}</h2>
            </Link>
            <div className="flex flex-1 flex-col gap-3 px-4 pb-4 pt-2">
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                <span className="text-[var(--color-text-subtle)]">{item.category}</span>
                <span className={cn("font-medium", available ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]")}>
                  {available ? `Disponível · ${item.availableQuantity} ${item.availableQuantity === 1 ? "unidade" : "unidades"}` : "Indisponível"}
                </span>
              </div>
              {item.description && <p className="line-clamp-2 break-words text-sm text-[var(--color-text-subtle)]">{item.description}</p>}

              <div className="mt-auto flex flex-wrap gap-x-2 gap-y-2 border-t border-[var(--color-border)] pt-3">
                <Button
                  variant="secondary"
                  className="min-h-11 w-auto flex-1 px-3 py-2 text-sm sm:min-w-0"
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
                    className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-[var(--color-primary)] px-3 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                  >
                    Solicitar
                  </Link>
                ) : (
                  <Button className="min-h-11 w-auto flex-1 px-3 py-2 text-sm sm:min-w-0" disabled>Solicitar</Button>
                )}
              </div>
              <button
                type="button"
                className="min-h-8 self-start text-sm text-[var(--color-text-subtle)] underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--color-primary)]"
                aria-label={`${isImageVisible ? "Ocultar foto" : "Ver foto"} de ${item.name}`}
                onClick={() => setExpandedImages(previous => ({ ...previous, [item.id]: !isImageVisible }))}
              >
                {isImageVisible ? "Ocultar foto" : "Ver foto"}
              </button>
            </div>
          </article>
        );
      })}
    </section>
  );
}
