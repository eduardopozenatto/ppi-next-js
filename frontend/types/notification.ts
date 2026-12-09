/** Tipos de notificação suportados pelo sistema. */
export type NotificationType = "loan_request" | "approval" | "reminder" | "rejection" | "new_item" | "announcement" | "overdue";

/** Notificação do laboratório retornada pela API. */
export interface LabNotification {
  id: string;
  title: string;
  body: string;
  read: boolean;
  type: NotificationType;
  createdAt: string;
  itemId?: string | null;
  senderName?: string | null;
  loan?: {
    id: string;
    requesterName: string;
    items: { inventoryItemName: string; quantity: number }[];
    additionalItemCount: number;
  } | null;
}
