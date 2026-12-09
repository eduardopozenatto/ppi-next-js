import { z } from "zod";
import { maxItemCategories } from "@/lib/inventory-categories";

export const newInventoryItemSchema = z.object({
  name: z.string().min(2, "Nome obrigatório"),
  categoryIds: z.array(z.string().min(1)).min(1, "Selecione pelo menos uma categoria.").max(maxItemCategories, "Selecione até quatro categorias."),
  description: z.string().optional(),
  totalQuantity: z.number().int().min(0),
  availableQuantity: z.number().int().min(0),
  image: z.string().optional(),
}).refine((data) => data.availableQuantity <= data.totalQuantity, {
  path: ["availableQuantity"],
  message: "A quantidade disponível não pode ser maior que a quantidade total.",
});

export type NewInventoryItemFormValues = z.infer<typeof newInventoryItemSchema>;
