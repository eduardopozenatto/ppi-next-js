import { api } from "@/lib/api/client";
import type { PaginatedResponse } from "@/types/api";
import type { Category } from "@/types/settings";

export const maxItemCategories = 4;

export async function loadInventoryCategories() {
  const categories: Category[] = [];
  for (let page = 1; ; page++) {
    const result = await api.get<PaginatedResponse<Category>>(`/categories?page=${page}&limit=100`);
    categories.push(...result.data);
    if (!(page < result.totalPages)) break;
  }
  return categories.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
