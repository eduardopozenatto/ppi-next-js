import { Prisma } from '../generated/prisma/client';

const categoryIdentity = { id: true, name: true } as const;
export const itemCategoryRelations = {
  category: true,
  additionalCategories: { orderBy: { position: 'asc' }, select: { category: { select: categoryIdentity } } },
} satisfies Prisma.InventoryItemInclude;

type ItemCategories = Prisma.InventoryItemGetPayload<{ include: typeof itemCategoryRelations }>;

export function itemCategories(item: Pick<ItemCategories, 'category' | 'additionalCategories'>) {
  return [{ id: item.category.id, name: item.category.name }, ...item.additionalCategories.map(entry => entry.category)];
}

export function itemCategoryWhere(categoryId?: string): Prisma.InventoryItemWhereInput {
  if (!categoryId) return {};
  return { OR: [{ categoryId }, { additionalCategories: { some: { categoryId } } }] };
}

// Raw inventory queries use i as the inventory item alias.
export function itemCategoryIdsCondition(ids: string[]) {
  return Prisma.sql`(i."categoryId" = ANY(${ids}::text[]) OR EXISTS (
    SELECT 1 FROM "inventory_item_categories" ic
    WHERE ic."itemId" = i.id AND ic."categoryId" = ANY(${ids}::text[])
  ))`;
}
