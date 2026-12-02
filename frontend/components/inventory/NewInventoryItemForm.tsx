"use client";

import { useState, useRef, useEffect } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import Image from "next/image";
import { Button } from "@/components/Button/Button";
import { Input } from "@/components/Input/Input";
import { api, BASE_URL } from "@/lib/api/client";
import { useToast } from "@/components/shared/Toast";
import type { ApiResponse } from "@/types/api";
import type { Category } from "@/types/settings";
import {
  newInventoryItemSchema,
  type NewInventoryItemFormValues,
} from "@/lib/validations/inventory";

export function NewInventoryItemForm() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { addToast } = useToast();

  useEffect(() => {
    async function loadCats() {
      try {
        const res = await api.get<ApiResponse<Category[]>>("/categories");
        setCategories(res.data ?? []);
      } catch {
        addToast({ title: "Erro", message: "Falha ao carregar categorias", variant: "error" });
      }
    }
    loadCats();
  }, [addToast]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<NewInventoryItemFormValues>({
    resolver: zodResolver(newInventoryItemSchema),
    defaultValues: {
      name: "",
      category: "",
      description: "",
      totalQuantity: 0,
      availableQuantity: 0,
      image: "",
    },
  });

  function handleImageChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) return;
    if (file.size > 5 * 1024 * 1024) return;

    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  }

  function removeImage() {
    setImagePreview(null);
    setImageFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  async function onSubmit(data: NewInventoryItemFormValues) {
    setIsSubmitting(true);
    try {
      const cat = categories.find((c) => c.name === data.category);
      if (!cat) throw new Error("Categoria não encontrada.");

      // 1. Create the item
      const result = await api.post<ApiResponse<{ id: string }>>("/inventory", {
        name: data.name,
        description: data.description || "",
        categoryId: cat.id,
        quantity: data.totalQuantity,
        availableQuantity: data.availableQuantity,
        isActive: true,
      });

      const itemId = result.data?.id;

      // 2. Upload image if one was selected
      if (imageFile && itemId) {
        const formData = new FormData();
        formData.append("image", imageFile);
        try {
          const response = await fetch(`${BASE_URL}/inventory/${itemId}/image`, {
            method: "POST",
            credentials: "include",
            body: formData,
          });
          if (!response.ok) {
            const error = await response.json().catch(() => null);
            throw new Error(error?.message || "Falha ao enviar a foto.");
          }
        } catch (err) {
          addToast({
            title: "Item salvo sem foto",
            message: `${err instanceof Error ? err.message : "Falha ao enviar a foto."} Envie a foto novamente na edição do item.`,
            variant: "error",
          });
          router.push("/inventory");
          return;
        }
      }

      addToast({ title: "Criado", message: "Item salvo no estoque.", variant: "success" });
      router.push("/inventory");
    } catch (err) {
      addToast({ title: "Erro", message: err instanceof Error ? err.message : "Falha ao salvar item", variant: "error" });
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="flex w-full max-w-2xl flex-col gap-6"
    >
      <fieldset className="min-w-0">
        <legend className="mb-3 text-base font-semibold">Identificação</legend>
        <div className="grid gap-4">
          <Input label="Nome do item" aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "inventory-name-error" : undefined} {...register("name")} />
          {errors.name ? <p id="inventory-name-error" className="-mt-3 text-sm text-[var(--color-danger)]">{errors.name.message}</p> : null}

          <div>
            <label htmlFor="category" className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
              Categoria
            </label>
            <select
              id="category" aria-invalid={Boolean(errors.category)} aria-describedby={errors.category ? "inventory-category-error" : undefined}
              {...register("category")}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-base text-[var(--color-text)] shadow-sm focus-visible:border-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/25"
            >
              <option value="">Selecione uma categoria</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.name}>
                  {cat.name}
                </option>
              ))}
            </select>
          </div>
          {errors.category ? (
            <p id="inventory-category-error" className="-mt-3 text-sm text-[var(--color-danger)]">{errors.category.message}</p>
          ) : null}

          <div>
            <label htmlFor="description" className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
              Descrição (opcional)
            </label>
            <textarea
              id="description"
              rows={3}
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-elevated)] px-3.5 py-2.5 text-base text-[var(--color-text)] shadow-sm focus-visible:border-[var(--color-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)]/25"
              {...register("description")}
            />
          </div>
        </div>
      </fieldset>

      <fieldset className="min-w-0">
        <legend className="mb-3 text-base font-semibold">Quantidades</legend>
        <p id="quantity-help" className="mb-3 text-sm text-[var(--color-text-subtle)]">Inclua no total todas as unidades do item. Em disponíveis, informe quantas podem ser emprestadas agora.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Input
              label="Quantidade total" aria-invalid={Boolean(errors.totalQuantity)} aria-describedby={errors.totalQuantity ? "inventory-totalQuantity-error" : "quantity-help"}
              type="number"
              min={0}
              {...register("totalQuantity", { valueAsNumber: true })}
            />
            {errors.totalQuantity ? (
              <p id="inventory-totalQuantity-error" className="text-sm text-[var(--color-danger)]">{errors.totalQuantity.message}</p>
            ) : null}
          </div>
          <div className="space-y-1">
            <Input
              label="Unidades disponíveis" aria-invalid={Boolean(errors.availableQuantity)} aria-describedby={errors.availableQuantity ? "inventory-availableQuantity-error" : "quantity-help"}
              type="number"
              min={0}
              {...register("availableQuantity", { valueAsNumber: true })}
            />
            {errors.availableQuantity ? (
              <p id="inventory-availableQuantity-error" className="text-sm text-[var(--color-danger)]">{errors.availableQuantity.message}</p>
            ) : null}
          </div>
        </div>
      </fieldset>

      <fieldset className="min-w-0">
        <legend className="mb-3 text-base font-semibold">Foto (opcional)</legend>
        <div className="flex flex-col gap-3">
          {imagePreview ? (
            <div className="relative flex items-center gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-subtle)] p-3">
              <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-lg bg-white">
                <Image
                  src={imagePreview}
                  alt="Prévia da foto selecionada"
                  fill
                  className="object-contain p-1"
                  sizes="96px"
                />
              </div>
              <div className="flex flex-1 flex-col gap-2">
                <p className="text-sm text-[var(--color-text-subtle)]">Imagem selecionada</p>
                <button
                  type="button"
                  onClick={removeImage}
                  className="self-start rounded-lg border border-[var(--color-danger)] px-3 py-1.5 text-xs font-semibold text-[var(--color-danger)] transition-colors hover:bg-red-50"
                >
                  Remover imagem
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-[var(--color-border)] bg-[var(--color-bg-subtle)] px-4 py-6 text-sm text-[var(--color-text-subtle)] transition-colors hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] font-medium"
            >
              <span>Selecionar foto</span>
              <span className="text-xs">PNG, JPG ou WEBP — máx. 5 MB</span>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageChange}
            className="hidden"
            aria-label="Selecionar imagem do item"
          />
        </div>
      </fieldset>

      <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={() => router.back()}>
          Cancelar
        </Button>
        <Button type="submit" variant="primary" disabled={isSubmitting}>
          {isSubmitting ? "Salvando..." : "Cadastrar item"}
        </Button>
      </div>
    </form>
  );
}
