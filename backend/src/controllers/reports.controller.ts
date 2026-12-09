import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/database';
import ExcelJS from 'exceljs';

import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE, loanCalendarDay, loanQuerySchema } from '../schemas/loan.schema';
import { reportLoanPeriod } from '../schemas/report-period';
import { itemCategories, itemCategoryRelations, itemCategoryWhere } from '../services/inventory-categories';
import { loanReportActivity } from '../services/loan-report-activity';
import { demandStatuses, inventoryDemand, inventoryLowStock, lowStockWhere, rankInventoryDemand } from '../services/inventory-demand';
import { sendPaginated, sendSuccess } from '../utils/response';
import { formatLoan, loanDetails } from './loans.controller';

const pagination = z.object({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
const categorySchema = z.object({ categoryId: z.string().trim().min(1).max(128).optional() });
const loanFilters = loanQuerySchema.pick({ status: true }).extend({
  event: z.enum(['requests', 'returns']).default('requests'),
  itemId: z.string().trim().min(1).max(128).optional(),
});
const stockOrder = [{ name: 'asc' }, { id: 'asc' }] satisfies Prisma.InventoryItemOrderByWithRelationInput[];
const campusDateLabel = new Intl.DateTimeFormat('pt-BR', { timeZone: LOAN_CAMPUS_TIME_ZONE });
const displayDay = (day: string) => day.split('-').reverse().join('/');

function reportLoanSelection(query: Request['query']) {
  const { range, where: period } = reportLoanPeriod(query);
  const parsed = loanFilters.safeParse(query);
  if (!parsed.success) throw new AppError('Filtros de empréstimo inválidos.', 400);
  const { status, event, itemId } = parsed.data;
  const where: Prisma.LoanWhereInput = event === 'returns'
    ? { returnedDate: { ...period.createdAt, not: null } }
    : period;
  if (status) where.status = status === 'awaiting_decision' ? { in: ['pending', 'in_review'] } : status;
  if (itemId) {
    where.AND = [{ status: { in: [...demandStatuses] } }];
    where.items = { some: { inventoryItemId: itemId } };
  }
  const orderBy: Prisma.LoanOrderByWithRelationInput[] = [
    event === 'returns' ? { returnedDate: 'desc' } : { createdAt: 'desc' }, { id: 'desc' },
  ];
  const include = { ...loanDetails, items: itemId ? { where: { inventoryItemId: itemId } } : true };
  return { range, where, orderBy, include, event, itemId, status };
}

export const listReportLoans = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { where, orderBy, include } = reportLoanSelection(req.query);
    const parsed = pagination.safeParse(req.query);
    if (!parsed.success) throw new AppError('Parâmetros de listagem inválidos.', 400);
    const { page, limit } = parsed.data;

    const [total, loans] = await prisma.$transaction([
      prisma.loan.count({ where }),
      prisma.loan.findMany({ where, include, skip: (page - 1) * limit, take: limit, orderBy }),
    ], { isolationLevel: 'RepeatableRead' });
    sendPaginated(res, loans.map(formatLoan), total, page, limit);
  } catch (error) {
    next(error);
  }
};

export const listReportInventory = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = categorySchema.extend({ ...pagination.shape, lowStock: z.enum(['true', 'false']).optional() }).safeParse(req.query);
    if (!parsed.success) throw new AppError('Categoria ou página inválida.', 400);
    const { categoryId, page, limit, lowStock } = parsed.data;
    const where = { ...itemCategoryWhere(categoryId), ...(lowStock === 'true' && lowStockWhere) };
    const orderBy = lowStock === 'true' ? [{ availableQuantity: 'asc' as const }, ...stockOrder] : stockOrder;
    const [total, items] = await prisma.$transaction([
      prisma.inventoryItem.count({ where }),
      prisma.inventoryItem.findMany({
        where, orderBy, skip: (page - 1) * limit, take: limit,
        select: { id: true, name: true, quantity: true, availableQuantity: true, isActive: true, ...itemCategoryRelations },
      }),
    ], { isolationLevel: 'RepeatableRead' });
    sendPaginated(res, items.map(item => ({ ...item, categories: itemCategories(item) })), total, page, limit);
  } catch (error) {
    next(error);
  }
};

export const getReportLoanActivity = async (req: Request, res: Response, next: NextFunction) => {
  try {
    sendSuccess(res, await loanReportActivity(reportLoanPeriod(req.query)));
  } catch (error) {
    next(error);
  }
};

const inventoryDemandQuery = categorySchema.extend({ order: z.enum(['quantity', 'requests']).optional() });

export const getInventoryDemand = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = inventoryDemandQuery.safeParse(req.query);
    if (!parsed.success) throw new AppError('Categoria inválida.', 400);
    sendSuccess(res, await inventoryDemand(reportLoanPeriod(req.query), parsed.data.categoryId, req.query.includeLowStock !== 'false', parsed.data.order));
  } catch (error) {
    next(error);
  }
};

export const getInventoryReport = async (req: Request, res: Response) => {
  try {
    const snapshotAt = new Date().toISOString();
    const data = await prisma.$transaction(async tx => {
      const [itemsByCategory, inventoryTotals, totalUsers, activeUsers, lowStock, ranked] = await Promise.all([
        tx.$queryRaw<{ categoryId: string; categoryName: string; totalItems: number; totalQuantity: number; availableQuantity: number }[]>`
          WITH memberships AS (
            SELECT id AS "itemId", "categoryId" FROM inventory_items
            UNION
            SELECT "itemId", "categoryId" FROM inventory_item_categories
          )
          SELECT c.id AS "categoryId", c.name AS "categoryName", count(*)::int AS "totalItems",
            sum(i.quantity)::double precision AS "totalQuantity",
            sum(i."availableQuantity")::double precision AS "availableQuantity"
          FROM memberships m
          JOIN inventory_items i ON i.id = m."itemId"
          JOIN categories c ON c.id = m."categoryId"
          GROUP BY c.id
          ORDER BY c.id
        `,
        tx.inventoryItem.aggregate({ _count: { _all: true }, _sum: { availableQuantity: true } }),
        tx.user.count(),
        tx.user.count({ where: { isActive: true } }),
        req.query.includeLowStock === 'true' || req.query.includeLowStock === 'counts'
          ? inventoryLowStock(tx, req.query.includeLowStock === 'true')
          : undefined,
        req.query.includeDemand === 'false' ? [] : rankInventoryDemand(reportLoanPeriod({}), undefined, tx),
      ]);
      return {
        snapshotAt,
        summary: {
          totalItems: inventoryTotals._count._all,
          availableQuantity: inventoryTotals._sum.availableQuantity ?? 0,
          totalUsers,
          activeUsers,
        },
        itemsByCategory,
        mostBorrowed: ranked.map(({ itemName, borrowedQuantity }) => ({ itemName, borrowedQuantity })),
        ...(lowStock && { lowStock }),
      };
    }, { isolationLevel: 'RepeatableRead' });
    res.set('Cache-Control', 'no-store');
    sendSuccess(res, data, 'Relatório de inventário gerado');
  } catch (error) {
    console.error('[getInventoryReport]', error);
    res.status(500).json({ success: false, message: 'Erro interno ao gerar relatório', errors: [String(error)] });
  }
};

export const getLoansReport = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { range, where } = reportLoanPeriod(req.query);

    // Status counts
    const loansByStatus = await prisma.loan.groupBy({
      by: ['status'],
      where,
      _count: { _all: true },
    });

    let totalLoans = 0;
    let activeLoans = 0;
    let overdueLoans = 0;
    let returnedLoans = 0;
    let pendingLoans = 0;

    loansByStatus.forEach((group) => {
      totalLoans += group._count._all;
      if (group.status === 'active') activeLoans = group._count._all;
      if (group.status === 'overdue') overdueLoans = group._count._all;
      if (group.status === 'returned') returnedLoans = group._count._all;
      if (group.status === 'pending' || group.status === 'in_review') pendingLoans += group._count._all;
    });

    res.json({
      success: true,
      message: 'Relatório de empréstimos gerado',
      data: {
        range,
        summary: {
          totalLoans,
          activeLoans,
          overdueLoans,
          returnedLoans,
          pendingLoans,
        },
      }
    });
  } catch (error) {
    next(error);
  }
};

/* ─── XLSX Export Endpoints ────────────────────────── */

const STATUS_LABELS: Record<string, string> = {
  pending: 'Pendente',
  in_review: 'Em análise',
  active: 'Ativo',
  overdue: 'Atrasado',
  returned: 'Devolvido',
  cancelled: 'Cancelado',
};

export const exportInventoryXlsx = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const exportedAt = new Date();
    const parsed = categorySchema.safeParse(req.query);
    if (!parsed.success) throw new AppError('Categoria inválida.', 400);
    const { categoryId } = parsed.data;
    const [items, category] = await prisma.$transaction([
      prisma.inventoryItem.findMany({ where: itemCategoryWhere(categoryId), include: itemCategoryRelations, orderBy: stockOrder }),
      prisma.category.findUnique({ where: { id: categoryId ?? '' }, select: { name: true } }),
    ], { isolationLevel: 'RepeatableRead' });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'LabControl';
    workbook.created = exportedAt;

    const sheet = workbook.addWorksheet('Estoque');
    const reference = workbook.addWorksheet('Posição');
    reference.columns = [{ width: 22 }, { width: 44 }];
    reference.addRow(['Escopo', categoryId ? 'Categoria selecionada, ativos e inativos' : 'Estoque completo, ativos e inativos']);
    if (categoryId) reference.addRow(['Categoria', category?.name ?? categoryId]);
    reference.addRow(['Referência', new Intl.DateTimeFormat('pt-BR', {
      dateStyle: 'short', timeStyle: 'short', timeZone: LOAN_CAMPUS_TIME_ZONE,
    }).format(workbook.created)]);
    reference.addRow(['Fuso', LOAN_CAMPUS_TIME_ZONE]);


    sheet.columns = [
      { header: 'Nome', key: 'name', width: 30 },
      { header: 'Categorias', key: 'category', width: 32 },
      { header: 'Quantidade Total', key: 'quantity', width: 18 },
      { header: 'Disponível', key: 'available', width: 15 },
      { header: 'Emprestado', key: 'loaned', width: 15 },
      { header: 'Status', key: 'status', width: 12 },
    ];

    // Style header row
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF4F46E5' },
    };

    items.forEach((item) => {
      sheet.addRow({
        name: item.name,
        category: itemCategories(item).map(category => category.name).join(' · '),
        quantity: item.quantity,
        available: item.availableQuantity,
        loaned: item.loanedQuantity,
        status: item.isActive ? 'Ativo' : 'Inativo',
      });
    });

    // Add summary row
    sheet.addRow({});
    const totalRow = sheet.addRow({
      name: 'TOTAL',
      quantity: items.reduce((sum, i) => sum + i.quantity, 0),
      available: items.reduce((sum, i) => sum + i.availableQuantity, 0),
      loaned: items.reduce((sum, i) => sum + i.loanedQuantity, 0),
    });
    totalRow.font = { bold: true };

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=estoque-${exportedAt.toISOString().split('T')[0]}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
    return;
  } catch (error) {
    if (error instanceof AppError) return next(error);
    console.error('[exportInventoryXlsx]', error);
    return res.status(500).json({ success: false, message: 'Erro ao exportar relatório de estoque' });
  }
};

export const exportLoansXlsx = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { range, where, orderBy, include, event, itemId, status } = reportLoanSelection(req.query);
    const loans = await prisma.loan.findMany({ where, include, orderBy });
    const item = itemId ? await prisma.inventoryItem.findUnique({ where: { id: itemId }, select: { name: true } }) : null;

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'LabControl';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Empréstimos');

    sheet.columns = [
      { header: 'Solicitante', key: 'borrower', width: 25 },
      { header: 'Email', key: 'email', width: 30 },
      { header: 'Itens', key: 'items', width: 40 },
      { header: 'Qtd Total', key: 'quantity', width: 12 },
      { header: 'Data do pedido', key: 'createdAt', width: 18 },
      { header: 'Devolução Prevista', key: 'dueDate', width: 18 },
      { header: 'Devolvido em', key: 'returnedDate', width: 18 },
      { header: 'Status', key: 'status', width: 14 },
      { header: 'Observação', key: 'notes', width: 30 },
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 12 };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF4F46E5' },
    };

    loans.forEach((loan) => {
      sheet.addRow({
        borrower: loan.borrower.name,
        email: loan.borrower.email,
        items: loan.items.map((i) => i.inventoryItemName).join(', '),
        quantity: loan.items.reduce((sum, i) => sum + i.quantity, 0),
        createdAt: campusDateLabel.format(loan.createdAt),
        dueDate: displayDay(loanCalendarDay(loan.dueDate)),
        returnedDate: loan.returnedDate ? campusDateLabel.format(loan.returnedDate) : '—',
        status: STATUS_LABELS[loan.status] || loan.status,
        notes: loan.notes || '',
      });
    });

    const periodSheet = workbook.addWorksheet('Período');
    periodSheet.getColumn(1).width = 24;
    periodSheet.getColumn(2).width = 28;
    periodSheet.addRow(['Referência', event === 'returns' ? 'Data efetiva da devolução' : 'Data de criação do pedido']);
    periodSheet.addRow(['Fuso', LOAN_CAMPUS_TIME_ZONE]);
    if (range) {
      periodSheet.addRow(['Data inicial', displayDay(range.startDate)]);
      periodSheet.addRow(['Data final', displayDay(range.endDate)]);
    } else {
      periodSheet.addRow(['Período', 'Histórico completo']);
    }

    if (itemId) {
      periodSheet.addRow(['Equipamento', item?.name ?? itemId]);
      periodSheet.addRow(['Situações elegíveis', 'Ativo, em atraso e devolvido']);
    }
    if (status) periodSheet.addRow(['Situação', status === 'awaiting_decision' ? 'Aguardando decisão' : STATUS_LABELS[status]]);

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=emprestimos-${new Date().toISOString().split('T')[0]}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
    return;
  } catch (error) {
    if (res.headersSent) {
      res.destroy(error instanceof Error ? error : undefined);
      return;
    }
    next(error);
  }
};
