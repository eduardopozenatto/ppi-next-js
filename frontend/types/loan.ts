export type LoanStatus = "pending" | "in_review" | "active" | "overdue" | "returned" | "cancelled";

export type LoanReturnCondition = "normal" | "damaged";

export interface LoanItem {
  inventoryItemId: string;
  inventoryItemName: string;
  quantity: number;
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
