export type LoanStatus = "pending" | "in_review" | "active" | "overdue" | "returned" | "cancelled";

export type LoanReturnCondition = "normal" | "damaged";

export interface LoanItem {
  id?: string;
  inventoryItemId: string | null;
  inventoryItemName: string;
  quantity: number;
  damagedQuantity?: number | null;
}

export interface Loan {
  id: string;
  borrowerName: string;
  borrowerEmail: string;
  borrowerId: string;
  items: LoanItem[];
  status: LoanStatus;
  loanDate: string;
  dueDate: string;
  proposedPickupAt?: string;
  confirmedPickupAt?: string;
  proposedReturnAt?: string;
  confirmedReturnAt?: string;
  confirmedReturnConflict?: boolean;
  returnedDate?: string;
  notes?: string;
  labObservation?: string;
  pastDue?: boolean;
  returnedLate?: boolean;
  returnCondition?: LoanReturnCondition | null;
  returnObservation?: string | null;
  createdAt: string;
  updatedAt: string;
}
