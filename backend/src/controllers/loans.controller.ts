import type { Request, Response, NextFunction } from 'express';
import { effectivePermissions } from '../utils/permissions';
import { notifyLoanDecision, notifyLoansChanged, notifyNotificationsChanged } from '../services/loan-notifications';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { sendPaginated, sendSuccess, sendCreated } from '../utils/response';
import {
  createLoanSchema,
  isWeekdayDueDate,
  loanCalendarDay,
  scheduledLoanDueDate,
  LOAN_CAMPUS_TIME_ZONE,
  updateLoanStatusSchema,
  updateOwnLoanSchema,
  loanQuerySchema,
  ownLoanQuerySchema,
  loanSearchSchema,
} from '../schemas/loan.schema';
import { Prisma } from '../generated/prisma/client';
import { z } from 'zod';
import { LoanStatus } from '../generated/prisma/enums';
import { returnScheduleWindow } from '../utils/loan-calendar-sql';
import { awaitingDecision } from '../utils/loan-status';
import { businessDaysBetween } from '../utils/business-days';
import { ensureLoanRequestsOpen, ensureLoanAppointmentsAvailable, hasReturnScheduleConflict } from '../services/loan-request-calendar';
import { isQuarantineBalanceConflict, restoreReturnedStock } from '../services/inventory-quarantine';

const campusDay = new Intl.DateTimeFormat('en-CA', { timeZone: LOAN_CAMPUS_TIME_ZONE });

function appointmentDueDate(appointment: Date, dueDate?: Date) {
  const day = campusDay.format(appointment);
  if (dueDate && day !== loanCalendarDay(dueDate)) {
    throw new AppError('A data de devolução deve corresponder ao horário informado.', 400);
  }
  return new Date(day + 'T12:00:00Z');
}

function pastDue(dueDate: Date, now: Date): boolean {
  return businessDaysBetween(loanCalendarDay(dueDate), campusDay.format(now)) > 0;
}

/**
 * Helper to safely extract a single string param from Express 5 params.
 */
function getParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0];
  return value ?? '';
}

export const loanDetails = {
  borrower: { select: { name: true, email: true } },
  items: true,
} satisfies Prisma.LoanInclude;

export function formatLoan(l: Prisma.LoanGetPayload<{ include: typeof loanDetails }>) {
  return {
    id: l.id,
    borrowerId: l.borrowerId,
    borrowerName: l.borrower.name,
    borrowerEmail: l.borrower.email,
    items: l.items.map((i) => ({
      id: i.id,
      inventoryItemId: i.inventoryItemId,
      inventoryItemName: i.inventoryItemName,
      quantity: i.quantity,
      damagedQuantity: i.damagedQuantity,
    })),
    status: l.status,
    loanDate: l.loanDate.toISOString(),
    dueDate: l.dueDate.toISOString(),
    proposedPickupAt: l.proposedPickupAt?.toISOString(),
    confirmedPickupAt: l.confirmedPickupAt?.toISOString(),
    proposedReturnAt: l.proposedReturnAt?.toISOString(),
    confirmedReturnAt: l.confirmedReturnAt?.toISOString(),
    returnedDate: l.returnedDate?.toISOString(),
    notes: l.notes,
    labObservation: l.labObservation,
    returnedLate: l.returnedDate ? pastDue(l.dueDate, l.returnedDate) : l.returnedLate,
    returnCondition: l.returnCondition,
    returnObservation: l.returnObservation,
    pastDue: l.status === LoanStatus.active && pastDue(l.dueDate, new Date()),
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

export function getOwnLoan(req: Request, res: Response, next: NextFunction) {
  return getLoan(req, res, next, true);
}

export function getQueueLoan(req: Request, res: Response, next: NextFunction) {
  return getLoan(req, res, next, false);
}

async function getLoan(req: Request, res: Response, next: NextFunction, own: boolean) {
  try {
    if (!req.user) throw new AppError('Usuário não autenticado', 401);
    const loan = await prisma.loan.findFirst({
      where: { id: getParam(req.params.id), ...(own && { borrowerId: req.user.id }) },
      include: loanDetails,
    });
    if (!loan) throw new AppError('Empréstimo não encontrado', 404);
    const confirmedReturnConflict = !own && loan.confirmedReturnAt &&
      (loan.status === LoanStatus.active || loan.status === LoanStatus.overdue)
      ? await hasReturnScheduleConflict(prisma, loan.confirmedReturnAt)
      : undefined;
    sendSuccess(res, { ...formatLoan(loan), confirmedReturnConflict });
  } catch (err) {
    next(err);
  }
}

export function listOwnLoans(req: Request, res: Response, next: NextFunction) {
  return listLoans(req, res, next, 'own');
}

export function listAdministrativeLoans(req: Request, res: Response, next: NextFunction) {
  return listLoans(req, res, next, 'administrative');
}

const returnScheduleQuery = z.object({
  group: z.enum(['overdue', 'today', 'upcoming']).default('today'),
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
});
const schedulePageSize = 10;

export async function listReturnSchedule(req: Request, res: Response, next: NextFunction) {
  try {
    const parsed = returnScheduleQuery.safeParse(req.query);
    if (!parsed.success) throw new AppError('Grupo ou página inválidos.', 400);
    const { group, page } = parsed.data;
    const { openLoans, conditions } = returnScheduleWindow(campusDay.format(new Date()));

    const { loans, total } = await prisma.$transaction(async tx => {
      const [selection] = await tx.$queryRaw<{ ids: string[]; total: number }[]>(Prisma.sql`
        WITH open_loans AS (${openLoans}),
        matching AS (
          SELECT id, due_day
          FROM open_loans
          WHERE ${conditions[group]}
        )
        SELECT count(*)::int AS total,
          ARRAY(SELECT id FROM matching ORDER BY due_day, id
                LIMIT ${schedulePageSize} OFFSET ${(page - 1) * schedulePageSize}) AS ids
        FROM matching
      `);
      const rows = selection.ids.length ? await tx.loan.findMany({
        where: { id: { in: selection.ids } },
        include: loanDetails,
      }) : [];
      const byId = new Map(rows.map(row => [row.id, row]));
      const loans = selection.ids.flatMap(id => {
        const row = byId.get(id);
        return row ? [formatLoan(row)] : [];
      });
      return { loans, total: selection.total };
    }, { isolationLevel: 'RepeatableRead' });

    sendPaginated(res, loans, total, page, schedulePageSize);
  } catch (error) {
    next(error);
  }
}

async function listLoans(
  req: Request,
  res: Response,
  next: NextFunction,
  scope: 'own' | 'administrative'
): Promise<void> {
  try {
    if (!req.user) throw new AppError('Usuário não autenticado', 401);
    const searchInput = scope === 'administrative' && req.method === 'POST' ? loanSearchSchema.parse(req.body) : undefined;
    const query = searchInput
      ? { ...searchInput, limit: 10 }
      : (scope === 'own' ? ownLoanQuerySchema : loanQuerySchema).parse(req.query);
    const { status, page, limit } = query;
    const whereClause: Prisma.LoanWhereInput = {};
    const term = searchInput?.search;
    if (term) {
      if (/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(term)) {
        whereClause.borrower = { sigaaIdentity: { cpf: term.replace(/[.-]/g, '') } };
      } else {
        const literal = term.replace(/[\\%_]/g, '\\$&');
        whereClause.borrower = { OR: [
          { name: { contains: literal, mode: 'insensitive' } },
          { email: { contains: literal, mode: 'insensitive' } },
        ] };
      }
    }

    if (scope === 'own') whereClause.borrowerId = req.user.id;
    else if (searchInput?.borrowerId) {
      whereClause.borrowerId = searchInput.borrowerId;
      if (searchInput.excludeLoanId) whereClause.id = { not: searchInput.excludeLoanId };
    }

    if (status) {
      if (status === 'in_progress') whereClause.status = { in: [LoanStatus.active, LoanStatus.overdue] };
      else if (status === 'awaiting_decision') whereClause.status = { in: awaitingDecision };
      else if (status === 'open') whereClause.status = { in: ['pending', 'in_review', 'active', 'overdue'] };
      else if (status === 'history') whereClause.status = { in: ['returned', 'cancelled'] };
      else whereClause.status = status;
    }

    const total = await prisma.loan.count({ where: whereClause });
    const loans = await prisma.loan.findMany({
      where: whereClause,
      include: loanDetails,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ loanDate: 'desc' }, { id: 'desc' }],
    });

    sendPaginated(res, loans.map(formatLoan), total, page, limit);
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Parâmetros inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

async function reserveStock(tx: Prisma.TransactionClient, itemId: string, quantity: number) {
  const { count } = await tx.inventoryItem.updateMany({
    where: { id: itemId, isActive: true, availableQuantity: { gte: quantity } },
    data: { availableQuantity: { decrement: quantity } },
  });
  if (count !== 1) throw new AppError('A disponibilidade de um item mudou. Confira o estoque e tente novamente.', 409);
}

export async function createLoan(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = createLoanSchema.parse(req.body);

    if (!req.user?.id) {
      throw new AppError('Usuário não autenticado', 401);
    }

    let borrowerId = req.user.id;

    if (data.borrowerEmail) {
      const hasAdminRights = req.user.userPermissions.aprovar_emprestimos === true;
      if (!hasAdminRights) {
        throw new AppError(
          'Você não tem permissão para registrar empréstimos para outros usuários',
          403
        );
      }

      const targetUser = await prisma.user.findUnique({
        where: { email: data.borrowerEmail },
      });

      if (!targetUser) {
        throw new AppError(
          'Usuário solicitante não encontrado com o e-mail informado',
          400
        );
      }

      borrowerId = targetUser.id;
    }

    const requestedDueDate = scheduledLoanDueDate(data.dueDate);
    const proposedReturnAt = data.proposedReturnAt ? new Date(data.proposedReturnAt) : undefined;
    const dueDate = proposedReturnAt ? appointmentDueDate(proposedReturnAt, requestedDueDate) : requestedDueDate;
    const proposedPickupAt = data.proposedPickupAt ? new Date(data.proposedPickupAt) : undefined;

    // Cria a transação pois os dados devem ser decrementados da availableQuantity de cada Item
    const result = await prisma.$transaction(async (tx) => {
      await ensureLoanRequestsOpen(tx);
      if (proposedPickupAt || proposedReturnAt) {
        await ensureLoanAppointmentsAvailable(tx, proposedPickupAt, dueDate, proposedReturnAt);
      }
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${borrowerId} FOR KEY SHARE`;
      const borrower = await tx.user.findUnique({ where: { id: borrowerId, deletedAt: null }, select: { id: true } });
      if (!borrower) throw new AppError('A conta do solicitante foi excluída.', 409);

      // Confirma e captura todos os items solicitados
      const itensComDetalhes = [];

      for (const loanReq of [...data.items].sort((a, b) => a.inventoryItemId.localeCompare(b.inventoryItemId))) {
        const itemDb = await tx.inventoryItem.findUnique({
          where: { id: loanReq.inventoryItemId },
        });

        if (!itemDb || !itemDb.isActive) {
          throw new AppError(
            `Item ${loanReq.inventoryItemId} não encontrado ou está desativado`,
            400
          );
        }

        if (loanReq.quantity <= 0) {
          throw new AppError(
            `A quantidade solicitada para o item '${itemDb.name}' deve ser maior que zero`,
            400
          );
        }

        if (itemDb.availableQuantity <= 0) {
          throw new AppError(
            `O item '${itemDb.name}' está com estoque zerado e não pode ser solicitado`,
            400
          );
        }

        if (itemDb.availableQuantity < loanReq.quantity) {
          throw new AppError(
            `Quantidade solicitada (${loanReq.quantity}) do item '${itemDb.name}' é maior que a disponível (${itemDb.availableQuantity})`,
            400
          );
        }

        itensComDetalhes.push({
          id: itemDb.id,
          name: itemDb.name,
          requestedQty: loanReq.quantity,
        });

        await reserveStock(tx, itemDb.id, loanReq.quantity);
      }

      // Se tudo ocorreu bem, cria e atrela
      const newLoan = await tx.loan.create({
        data: {
          borrowerId: borrowerId,
          status: LoanStatus.pending,
          loanDate: new Date(),
          dueDate,
          proposedPickupAt,
          proposedReturnAt,
          notes: data.notes,
          items: {
            create: itensComDetalhes.map((i) => ({
              inventoryItemId: i.id,
              inventoryItemName: i.name,
              quantity: i.requestedQty,
            })),
          },
        },
      });

      const approvalGrant = { path: ['aprovar_emprestimos'], equals: true };
      const candidates = await tx.user.findMany({
        where: {
          isActive: true,
          id: { not: borrowerId },
          OR: [
            { tag: { permissions: approvalGrant } },
            { permissionOverrides: { some: { customOverrides: approvalGrant } } },
          ],
        },
        select: {
          id: true, tagId: true, tag: { select: { permissions: true } },
          permissionOverrides: { select: { tagId: true, customOverrides: true } },
        },
      });
      const approvers = candidates.filter(user => effectivePermissions(user).aprovar_emprestimos === true);
      if (approvers.length) {
        await tx.notification.createMany({
          data: approvers.map(user => ({
            userId: user.id,
            type: 'loan_request',
            title: 'Novo pedido de empréstimo',
            body: `O pedido ${newLoan.id.slice(0, 8)} aguarda análise em Pedidos.`,
          })),
        });
      }
      return { loan: newLoan, notified: approvers.map(user => user.id) };
    });

    for (const id of result.notified) notifyNotificationsChanged(id);
    notifyLoansChanged(borrowerId);
    sendCreated(res, result.loan, 'Pedido de empréstimo realizado');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados de entrada inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

function requireLinkedItems<T extends { inventoryItemId: string | null }>(
  items: T[],
): asserts items is (T & { inventoryItemId: string })[] {
  if (items.some(item => item.inventoryItemId === null)) {
    throw new AppError('Um item deste empréstimo não está mais vinculado ao estoque.', 409);
  }
}

async function releaseReservation(
  tx: Prisma.TransactionClient,
  items: { inventoryItemId: string; quantity: number }[],
): Promise<void> {
  for (const item of items) {
    await tx.inventoryItem.update({
      where: { id: item.inventoryItemId },
      data: { availableQuantity: { increment: item.quantity } },
    });
  }
}

async function replaceReservedItems(
  tx: Prisma.TransactionClient,
  loanId: string,
  requested: { inventoryItemId: string; quantity: number }[],
) {
  const previous = await tx.loanItem.findMany({ where: { loanId } });
  requireLinkedItems(previous);
  const previousQuantities = new Map<string, number>();
  const previousNames = new Map<string, string>();
  for (const item of previous) {
    previousQuantities.set(item.inventoryItemId, (previousQuantities.get(item.inventoryItemId) ?? 0) + item.quantity);
    previousNames.set(item.inventoryItemId, item.inventoryItemName);
  }
  const requestedQuantities = new Map(requested.map(item => [item.inventoryItemId, item.quantity]));
  const itemIds = [...new Set([...previousQuantities.keys(), ...requestedQuantities.keys()])]
    .sort((a, b) => a.localeCompare(b));
  for (const itemId of itemIds) {
    const difference = (requestedQuantities.get(itemId) ?? 0) - (previousQuantities.get(itemId) ?? 0);
    if (difference > 0) await reserveStock(tx, itemId, difference);
    if (difference < 0) await releaseReservation(tx, [{ inventoryItemId: itemId, quantity: -difference }]);
  }

  const added = requested.filter(item => !previousNames.has(item.inventoryItemId));
  const addedNames = await tx.inventoryItem.findMany({
    where: { id: { in: added.map(item => item.inventoryItemId) } },
    select: { id: true, name: true },
  });
  for (const item of addedNames) previousNames.set(item.id, item.name);

  await tx.loanItem.deleteMany({ where: { loanId } });
  await tx.loanItem.createMany({
    data: requested.map(item => ({
      ...item, loanId, inventoryItemName: previousNames.get(item.inventoryItemId)!,
    })),
  });
}

async function changeOwnPendingLoan(
  req: Request,
  data: Prisma.LoanUpdateManyMutationInput,
  items?: { inventoryItemId: string; quantity: number }[],
) {
  const borrowerId = req.user?.id;
  if (!borrowerId) throw new AppError('Usuário não autenticado', 401);

  const where = { id: getParam(req.params.id), borrowerId };
  await prisma.$transaction(async (tx) => {
    const cancelling = data.status === LoanStatus.cancelled;
    const { count } = await tx.loan.updateMany({
      where: { ...where, status: { in: cancelling ? awaitingDecision : [LoanStatus.pending] } },
      data: { ...data, updatedAt: new Date() },
    });

    if (!count) {
      const ownLoan = await tx.loan.findFirst({ where, select: { id: true } });
      if (!ownLoan) throw new AppError('Empréstimo não encontrado', 404);
      throw new AppError(cancelling
        ? 'Este empréstimo já recebeu uma decisão'
        : 'Somente pedidos pendentes podem ser editados.', 409);
    }

    if (items) await replaceReservedItems(tx, where.id, items);

    if (cancelling) {
      const items = await tx.loanItem.findMany({
        where: { loanId: where.id },
        select: { inventoryItemId: true, quantity: true },
        orderBy: { inventoryItemId: 'asc' },
      });
      requireLinkedItems(items);
      await releaseReservation(tx, items);
    }
  });
  notifyLoansChanged(borrowerId);
}

export async function editOwnPendingLoan(req: Request, res: Response, next: NextFunction): Promise<void> {
  const result = updateOwnLoanSchema.safeParse(req.body);
  if (!result.success) {
    next(new AppError('Dados de entrada inválidos', 400, result.error.flatten().fieldErrors));
    return;
  }
  try {
    const { items, notes } = result.data;
    await changeOwnPendingLoan(req, { notes }, items);
    sendSuccess(res, null, 'Empréstimo atualizado');
  } catch (err) {
    next(err);
  }
}

export async function cancelOwnPendingLoan(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    await changeOwnPendingLoan(req, { status: LoanStatus.cancelled });
    sendSuccess(res, null, 'Empréstimo cancelado');
  } catch (err) {
    next(err);
  }
}

export async function updateLoanStatus(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const id = getParam(req.params.id);
    const { status, labObservation, dueDate, confirmedPickupAt, confirmedReturnAt, returnCondition, returnObservation, damagedItems, expectedUpdatedAt } =
      updateLoanStatusSchema.parse(req.body);

    const newDueDate = status === LoanStatus.active && dueDate ? scheduledLoanDueDate(dueDate) : undefined;
    const result = await prisma.$transaction(async (tx) => {
      const loan = await tx.loan.findUnique({ where: { id } });

      if (!loan) throw new AppError('Empréstimo não encontrado', 404);

      if (expectedUpdatedAt && loan.updatedAt.toISOString() !== expectedUpdatedAt) {
        throw new AppError('O pedido mudou. Confira os dados atualizados antes de tentar novamente.', 409);
      }

      if (status === LoanStatus.active && loan.borrowerId === req.user?.id) {
        throw new AppError('Você não pode aprovar seu próprio empréstimo', 403);
      }

      if (loan.status === status) {
        throw new AppError('O empréstimo já está neste estado', 400);
      }

      if (loan.status === LoanStatus.cancelled) {
        throw new AppError('Este empréstimo foi cancelado', 409);
      }

      const transitions: Record<LoanStatus, LoanStatus[]> = {
        pending: [LoanStatus.in_review, LoanStatus.active, LoanStatus.cancelled],
        in_review: [LoanStatus.active, LoanStatus.cancelled],
        active: [LoanStatus.overdue, LoanStatus.returned],
        overdue: [LoanStatus.returned],
        returned: [],
        cancelled: [],
      };
      if (!transitions[loan.status].includes(status)) {
        throw new AppError('Transição inválida para este empréstimo.', 409);
      }
      if (status === LoanStatus.overdue && !pastDue(loan.dueDate, new Date())) {
        throw new AppError('Ainda não passou um dia útil após o vencimento.', 409);
      }

      const updatePayload: Prisma.LoanUpdateManyMutationInput = { status };
      if (status === LoanStatus.active) {
        const returnAt = confirmedReturnAt ? new Date(confirmedReturnAt) : loan.proposedReturnAt;
        const effectiveDate = returnAt ? appointmentDueDate(returnAt, newDueDate) : newDueDate ?? loan.dueDate;
        if (!isWeekdayDueDate(effectiveDate)) {
          throw new AppError('Escolha uma data de devolução de segunda a sexta-feira', 400);
        }
        const day = loanCalendarDay(effectiveDate);
        if (day <= campusDay.format(new Date())) {
          throw new AppError('A data de devolução deve ser posterior a hoje. Escolha outra data.', 400);
        }
        const daysFromRequest = businessDaysBetween(campusDay.format(loan.loanDate), day);
        if (daysFromRequest < 7) {
          throw new AppError('A devolução deve ser pelo menos 7 dias úteis após o pedido.', 400);
        }
        const pickup = confirmedPickupAt ? new Date(confirmedPickupAt) : loan.proposedPickupAt;
        if (pickup || returnAt) {
          await ensureLoanAppointmentsAvailable(tx, pickup, effectiveDate, returnAt);
          if (pickup) updatePayload.confirmedPickupAt = pickup;
          if (returnAt) updatePayload.confirmedReturnAt = returnAt;
        }
        if (returnAt || newDueDate) updatePayload.dueDate = effectiveDate;
      }

      const wasAwaitingDecision = awaitingDecision.includes(loan.status);
      const isDecision = status === LoanStatus.active || status === LoanStatus.cancelled;
      if (isDecision) updatePayload.labObservation = labObservation;

      if (
        status === LoanStatus.returned &&
        (loan.status === LoanStatus.active || loan.status === LoanStatus.overdue)
      ) {
        const returnedDate = new Date();
        updatePayload.returnedDate = returnedDate;
        updatePayload.returnedLate = pastDue(loan.dueDate, returnedDate);
        updatePayload.returnCondition = returnCondition;
        updatePayload.returnObservation = returnObservation || undefined;
      }

      // Disputa a transição antes de movimentar o estoque, inclusive contra cancelamento pelo titular.
      const { count } = await tx.loan.updateMany({
        where: { id, status: loan.status, ...(expectedUpdatedAt && { updatedAt: new Date(expectedUpdatedAt) }) },
        data: updatePayload,
      });
      if (!count) throw new AppError('O estado do empréstimo mudou. Atualize e tente novamente.', 409);

      // Read the current items after claiming the transition, so a preceding edit is visible.
      if ((wasAwaitingDecision && isDecision) || status === LoanStatus.returned) {
        const items = await tx.loanItem.findMany({
          where: { loanId: id },
          orderBy: { inventoryItemId: 'asc' },
        });

        requireLinkedItems(items);
        if (status === LoanStatus.cancelled) {
          await releaseReservation(tx, items);
        } else if (status === LoanStatus.returned) {
          await restoreReturnedStock(tx, items, damagedItems ?? []);
        } else {
          for (const item of items) {
            await tx.inventoryItem.update({
              where: { id: item.inventoryItemId },
              data: { loanedQuantity: { increment: item.quantity } },
            });
          }
        }
      }

      if (wasAwaitingDecision && isDecision) {
        const approved = status === LoanStatus.active;
        const decision = await tx.notification.create({
          data: {
            title: approved ? 'Empréstimo Aprovado' : 'Empréstimo Rejeitado',
            body: approved
              ? `Seu pedido de empréstimo (ID: ${loan.id.slice(0, 8)}) foi aprovado.`
              : `Seu pedido de empréstimo (ID: ${loan.id.slice(0, 8)}) foi rejeitado. Observação: ${labObservation || 'Nenhuma'}`,
            type: approved ? 'approval' : 'rejection',
            userId: loan.borrowerId,
          },
          select: { id: true, type: true },
        });
        return { borrowerId: loan.borrowerId, decision };
      }
      return { borrowerId: loan.borrowerId, decision: null };
    });

    const { borrowerId, decision } = result;
    if (decision && (decision.type === 'approval' || decision.type === 'rejection')) {
      notifyNotificationsChanged(borrowerId);
      notifyLoanDecision(borrowerId, decision.type, decision.id);
    }
    notifyLoansChanged(borrowerId);
    sendSuccess(res, null, 'Status do empréstimo atualizado');
  } catch (err) {
    if (isQuarantineBalanceConflict(err)) {
      next(new AppError('O saldo do item precisa ser conferido antes de registrar a devolução.', 409));
    } else if (err instanceof z.ZodError) {
      next(
        new AppError('Status inválido', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}
