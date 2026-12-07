import { LoanStatus } from '../generated/prisma/enums';

export const awaitingDecision: LoanStatus[] = [LoanStatus.pending, LoanStatus.in_review];
