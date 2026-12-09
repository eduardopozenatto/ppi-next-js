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
  const [imageErrors, setImageErrors] = useState<Record<string, string>>({});

  return (
    <section aria-label="Equipamentos encontrados" className="grid min-w-0 grid-cols-1 gap-2.5 @min-[20rem]:grid-cols-2 @min-[38rem]:grid-cols-3 @min-[38rem]:gap-3 @min-[60rem]:grid-cols-4">
      {items.map(item => {
        const src = getStaticUrl(item.image);
        const photo = src === imageErrors[item.id] ? null : src;
        const available = item.availableQuantity > 0;
        const cartItem = cartItems.find(line => line.id === item.id);
        const canAdd = available && (!cartItem ||
          cartItem.quantity < Math.min(cartItem.availableQuantity, item.availableQuantity));
        const isImageVisible = expandedImages[item.id] ?? showImages;
        const detailPath = `/inventory/${encodeURIComponent(item.id)}`;
        const detailHref = `${detailPath}?${new URLSearchParams({ catalogo: catalogQuery })}`;

        return (
          <article key={item.id} className="relative flex min-w-0 flex-col rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] transition-colors hover:border-[var(--color-border-strong)]">
            <Link href={detailHref} aria-labelledby={`catalog-item-${item.id}`}
              className="group grid flex-1 grid-cols-[auto_minmax(0,1fr)] items-start rounded-t-xl focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--color-primary)] @min-[20rem]:flex @min-[20rem]:flex-col">
              {isImageVisible && (
                <div className="relative m-2 grid size-18 place-items-center overflow-hidden rounded-lg bg-[var(--color-bg-subtle)] @min-[20rem]:m-0 @min-[20rem]:aspect-[8/5] @min-[20rem]:size-auto @min-[20rem]:w-full @min-[20rem]:rounded-b-none @min-[20rem]:rounded-t-xl">
                  {photo ? (
                    <Image src={photo} alt="" fill
                      sizes="(min-width: 1536px) 260px, (min-width: 768px) 230px, (min-width: 360px) 50vw, 72px"
                      className="object-contain p-2" unoptimized loading="lazy"
                      onError={() => setImageErrors(previous => ({ ...previous, [item.id]: photo }))} />
                  ) : (
                    <Image src="/buttonIcons/box.svg" alt="" width={40} height={40}
                      className="theme-icon opacity-60" />
                  )}
                </div>
              )}
              <div className={cn("min-w-0 space-y-0.5 p-2 sm:p-3", !isImageVisible && "col-span-2")}>
                <p className="line-clamp-1 wrap-anywhere text-xs text-[var(--color-text-subtle)]">{item.categories?.map(category => category.name).join(" · ") || item.category}</p>
                <h2 id={`catalog-item-${item.id}`} className="line-clamp-2 wrap-anywhere text-sm leading-tight font-semibold underline-offset-4 group-hover:underline sm:text-base">
                  {item.name}
                </h2>
                <p className={cn("pt-0.5 text-xs font-semibold tabular-nums sm:text-sm", available ? "text-[var(--color-text)]" : "text-[var(--color-text-subtle)]")}>
                  {available ? `${item.availableQuantity} ${item.availableQuantity === 1 ? "disponível" : "disponíveis"}` : "Indisponível"}
                </p>
              </div>
            </Link>
            {(canBorrow || photo) && (
              <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1.5 sm:px-2 sm:pb-2">
                {canBorrow && (
                  <>
                    {available ? (
                      <Link href={`/loans/new?item=${encodeURIComponent(item.id)}`}
                        aria-label={`Solicitar ${item.name}`}
                        className="inline-flex min-h-11 flex-1 items-center justify-center rounded-lg bg-[var(--color-primary)] px-2 text-sm font-semibold text-white hover:bg-[var(--color-primary-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)] [.dark_&]:text-slate-950">
                        Solicitar
                      </Link>
                    ) : (
                      <Button variant="secondary" className="min-h-11 min-w-0 flex-1 px-2 py-1 text-sm" disabled>Solicitar</Button>
                    )}
                    <Button variant="secondary"
                      className="min-h-11 w-11 shrink-0 px-0 py-0 sm:w-11 sm:min-w-0"
                      aria-label={`Adicionar ${item.name} ao carrinho`}
                      title="Adicionar ao carrinho"
                      disabled={!canAdd}
                      onClick={() => {
                        addItem(item, 1);
                        addToast({
                          title: "Adicionado ao carrinho",
                          message: `1x ${item.name} foi adicionado ao seu carrinho.`,
                          variant: "success",
                        });
                      }}>
                      <Image alt="" src="/buttonIcons/carshop.svg" width={18} height={18} className="theme-icon" />
                    </Button>
                  </>
                )}
                {photo && (
                  <Button
                    variant={isImageVisible ? "secondary" : "ghost"}
                    className={cn("min-h-11 w-auto px-2 py-1 text-xs sm:min-w-0",
                      isImageVisible && "@min-[20rem]:absolute @min-[20rem]:right-1 @min-[20rem]:top-1")}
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
