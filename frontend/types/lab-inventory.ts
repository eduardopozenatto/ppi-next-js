/** Item exibido no catálogo e no estoque (mock até GET /api/inventory). */
export interface LabInventoryListItem {
  id: string;
  name: string;
  isActive: boolean;
  quantity: number;
  availableQuantity: number;
  loanedQuantity: number;
  quarantinedQuantity?: number;
  reservedQuantity?: number;
  updatedAt?: string;
  image: string;
  category: string;
  categories?: { id: string; name: string }[];
  description: string;
}

export type LabInventoryList = Record<string, LabInventoryListItem>;
