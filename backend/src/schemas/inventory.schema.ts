import { z } from 'zod';

const categoryId = z.string().trim().min(1).max(128);
const categoryAssignments = {
  categoryId: categoryId.optional().nullable(),
  categoryIds: z.array(categoryId).min(1, 'Selecione pelo menos uma categoria.')
    .max(4, 'Selecione até quatro categorias.')
    .refine(ids => new Set(ids).size === ids.length, 'As categorias não podem se repetir.').optional(),
};
const oneAssignmentFormat = (data: { categoryId?: string | null; categoryIds?: string[] }) =>
  data.categoryId == null || data.categoryIds === undefined;
const categoryAssignmentError = { path: ['categoryIds'], message: 'Informe apenas categoryId ou categoryIds.' };

export const createInventorySchema = z.object({
  name: z.string().trim().min(2, 'Nome deve ter no mínimo 2 caracteres'),
  description: z.string().optional().default(''),
  isActive: z.boolean().optional().default(true),
  quantity: z.number().int().min(0, 'A quantidade não pode ser negativa'),
  availableQuantity: z.number().int().min(0).optional(),
  ...categoryAssignments,
  image: z.string().optional().nullable(),
}).refine((data) => (data.availableQuantity ?? data.quantity) <= data.quantity, {
  path: ["availableQuantity"],
  message: "A quantidade disponível não pode ser maior que a quantidade total.",
}).refine(oneAssignmentFormat, categoryAssignmentError);

export const updateInventorySchema = z.object({
  name: z.string().trim().min(2).optional(),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
  quantity: z.number().int().min(0).max(2_147_483_647).optional(),
  availableQuantity: z.number().int().min(0).max(2_147_483_647).optional(),
  loanedQuantity: z.number().int().min(0).max(2_147_483_647).optional(),
  expectedUpdatedAt: z.iso.datetime().optional(),
  ...categoryAssignments,
  image: z.string().optional().nullable(),
}).refine(oneAssignmentFormat, categoryAssignmentError);


export const inventoryQuerySchema = z.object({
  search: z.string().max(200).optional(),
  searchDescription: z.enum(['true', 'false']).optional(),
  category: z.string().optional(),
  categoryId: categoryId.optional(),
  categoryIds: z.union([categoryId, z.array(categoryId).min(1)])
    .transform(ids => [...new Set(Array.isArray(ids) ? ids : [ids])]).optional(),
  availableOnly: z.enum(['true', 'false']).optional(),
  sort: z.enum(['name-asc', 'name-desc']).optional(),
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  includeInactive: z.string().optional(),
}).refine(({ categoryId, categoryIds }) => categoryId === undefined || categoryIds === undefined, {
  path: ['categoryIds'],
  message: 'Informe categoria única ou várias categorias.',
});

export const quarantineReleaseSchema = z.object({
  requestId: z.uuid(),
  quantity: z.number().int().min(1).max(2_147_483_647),
  reason: z.string().trim().min(1).max(500),
});

export type CreateInventoryInput = z.infer<typeof createInventorySchema>;
export type UpdateInventoryInput = z.infer<typeof updateInventorySchema>;
export type InventoryQueryInput = z.infer<typeof inventoryQuerySchema>;
