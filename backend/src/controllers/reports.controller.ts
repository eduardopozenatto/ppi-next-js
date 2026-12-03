import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../config/database';
import ExcelJS from 'exceljs';

import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { LOAN_CAMPUS_TIME_ZONE, loanCalendarDay, loanQuerySchema } from '../schemas/loan.schema';
import { reportLoanPeriod } from '../schemas/report-period';
import { loanReportActivity } from '../services/loan-report-activity';
import { inventoryDemand, rankInventoryDemand } from '../services/inventory-demand';
import { sendPaginated, sendSuccess } from '../utils/response';
import { formatLoan, loanDetails } from './loans.controller';

const reportLoanOrder = [{ createdAt: 'desc' }, { id: 'desc' }] satisfies Prisma.LoanOrderByWithRelationInput[];
const reportListSchema = loanQuerySchema.pick({ status: true }).extend({
  page: z.coerce.number().int().min(1).max(1_000_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
const campusDateLabel = new Intl.DateTimeFormat('pt-BR', { timeZone: LOAN_CAMPUS_TIME_ZONE });
const displayDay = (day: string) => day.split('-').reverse().join('/');

export const listReportLoans = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { where } = reportLoanPeriod(req.query);
    const parsed = reportListSchema.safeParse(req.query);
    if (!parsed.success) throw new AppError('Parâmetros de listagem inválidos.', 400);
    const { status, page, limit } = parsed.data;
    const filter: Prisma.LoanWhereInput = { ...where };
    if (status) filter.status = status === 'awaiting_decision' ? { in: ['pending', 'in_review'] } : status;

    const [total, loans] = await prisma.$transaction([
      prisma.loan.count({ where: filter }),
      prisma.loan.findMany({
        where: filter, include: loanDetails, skip: (page - 1) * limit, take: limit, orderBy: reportLoanOrder,
      }),
    ], { isolationLevel: 'RepeatableRead' });
    sendPaginated(res, loans.map(formatLoan), total, page, limit);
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

const inventoryDemandQuery = z.object({
  categoryId: z.string().trim().min(1).max(128).optional(),
});

export const getInventoryDemand = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = inventoryDemandQuery.safeParse(req.query);
    if (!parsed.success) throw new AppError('Categoria inválida.', 400);
    sendSuccess(res, await inventoryDemand(reportLoanPeriod(req.query), parsed.data.categoryId));
  } catch (error) {
    next(error);
  }
};

export const getInventoryReport = async (req: Request, res: Response) => {
  try {
    // 1. Total items and available quantity
    const totalItemsCount = await prisma.inventoryItem.count();
    const sumAgg = await prisma.inventoryItem.aggregate({
      _sum: {
        availableQuantity: true,
      },
    });
    const availableQuantity = sumAgg._sum.availableQuantity || 0;

    // 2. Active users count
    const totalUsers = await prisma.user.count();
    const activeUsers = await prisma.user.count({
      where: { isActive: true },
    });

    // 3. Items by category
    const itemsByCategoryRaw = await prisma.inventoryItem.groupBy({
      by: ['categoryId'],
      _sum: {
        quantity: true,
        availableQuantity: true,
      },
      _count: {
        _all: true,
      },
    });

    // Get category names to format the result nicely
    const categories = await prisma.category.findMany({
      where: { id: { in: itemsByCategoryRaw.map((i) => i.categoryId) } },
    });
    
    const itemsByCategory = itemsByCategoryRaw.map((group) => {
      const category = categories.find((c) => c.id === group.categoryId);
      return {
        categoryId: group.categoryId,
        categoryName: category?.name || 'Sem categoria',
        totalItems: group._count._all,
        totalQuantity: group._sum.quantity || 0,
        availableQuantity: group._sum.availableQuantity || 0,
      };
    });

    const ranked = req.query.includeDemand === 'false' ? [] : await rankInventoryDemand(reportLoanPeriod({}));
    const mostBorrowed = ranked.map(({ itemName, borrowedQuantity }) => ({ itemName, borrowedQuantity }));

    return res.json({
      success: true,
      message: 'Relatório de inventário gerado',
      data: {
        summary: {
          totalItems: totalItemsCount,
          availableQuantity,
          totalUsers,
          activeUsers,
        },
        itemsByCategory,
        mostBorrowed,
      }
    });
  } catch (error) {
    console.error('[getInventoryReport]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao gerar relatório', errors: [String(error)] });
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

export const exportInventoryXlsx = async (_req: Request, res: Response) => {
  try {
    const items = await prisma.inventoryItem.findMany({
      include: { category: true },
      orderBy: { name: 'asc' },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'LabControl';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Estoque');

    sheet.columns = [
      { header: 'Nome', key: 'name', width: 30 },
      { header: 'Categoria', key: 'category', width: 20 },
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
        category: item.category?.name || 'Sem categoria',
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
    res.setHeader('Content-Disposition', `attachment; filename=estoque-${new Date().toISOString().split('T')[0]}.xlsx`);

    await workbook.xlsx.write(res);
    res.end();
    return;
  } catch (error) {
    console.error('[exportInventoryXlsx]', error);
    return res.status(500).json({ success: false, message: 'Erro ao exportar relatório de estoque' });
  }
};

export const exportLoansXlsx = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { range, where } = reportLoanPeriod(req.query);

    const loans = await prisma.loan.findMany({
      where,
      include: {
        borrower: { select: { name: true, email: true } },
        items: true,
      },
      orderBy: reportLoanOrder,
    });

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
    periodSheet.addRow(['Referência', 'Data de criação do pedido']);
    periodSheet.addRow(['Fuso', LOAN_CAMPUS_TIME_ZONE]);
    if (range) {
      periodSheet.addRow(['Data inicial', displayDay(range.startDate)]);
      periodSheet.addRow(['Data final', displayDay(range.endDate)]);
    } else {
      periodSheet.addRow(['Período', 'Histórico completo']);
    }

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
