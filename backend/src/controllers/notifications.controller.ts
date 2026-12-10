import { Request, Response } from 'express';
import { prisma } from '../config/database';
import type { Prisma } from '../generated/prisma/client';
import { sendPaginated } from '../utils/response';
import { notifyNotificationsChanged } from '../services/loan-notifications';
import { getParam } from '../utils/params';
import { updateNotificationSchema } from '../schemas/notification.schema';

export const getNotifications = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    // Fast unread count support
    if (getParam(req.query.unread_count) === 'true') {
      const unread = await prisma.notification.count({
        where: { userId, read: false },
      });
      return res.json({ success: true, message: 'Contagem de não lidas', data: { unread } });
    }

    const page = Number(getParam(req.query.page)) || 1;
    const limit = Number(getParam(req.query.limit)) || 50;
    const unreadOnly = getParam(req.query.unreadOnly) === 'true';
    const type = getParam(req.query.type);

    const where: Prisma.NotificationWhereInput = { userId };
    if (unreadOnly) {
      where.read = false;
    }
    if (type) {
      where.type = type as Prisma.NotificationWhereInput['type'];
    }

    const notifications = await prisma.notification.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      omit: { loanId: true },
      include: {
        loan: {
          select: {
            id: true,
            borrowerId: true,
            borrower: { select: { name: true } },
            items: {
              select: { inventoryItemName: true, quantity: true },
              orderBy: { id: 'asc' },
              take: 2,
            },
            _count: { select: { items: true } },
          },
        },
      },
    });

    const total = await prisma.notification.count({ where });

    const canReview = req.user!.userPermissions.aprovar_emprestimos === true;
    const data = notifications.map(({ loan, ...notification }) => {
      const isQueueNotice = notification.type === 'loan_request';
      const canOpen = isQueueNotice ? canReview : notification.type !== 'new_item' && loan?.borrowerId === userId;
      if (!loan || !canOpen) return { ...notification, loan: null };

      const body = isQueueNotice
        ? notification.body.replace(/^O pedido [a-z0-9]{8} aguarda análise (em Pedidos|na aba Aprovações)\.$/, 'O pedido aguarda análise.')
        : notification.body.replace(/^Seu pedido de empréstimo \(ID: [a-z0-9]{8}\) foi /, 'Seu pedido de empréstimo foi ');
      return {
        ...notification,
        body,
        loan: {
          id: loan.id,
          requesterName: loan.borrower.name,
          items: loan.items,
          additionalItemCount: loan._count.items - loan.items.length,
        },
      };
    });

    return sendPaginated(res, data, total, page, limit);
  } catch (error) {
    console.error('[getNotifications]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao buscar notificações', errors: [String(error)] });
  }
};

export const markAllAsRead = async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;

    const { count } = await prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });

    if (count) notifyNotificationsChanged(userId);
    return res.json({ success: true, message: 'Todas as notificações foram marcadas como lidas' });
  } catch (error) {
    console.error('[markAllAsRead]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao marcar notificações', errors: [String(error)] });
  }
};

export const markAsRead = async (req: Request, res: Response) => {
  try {
    const id = getParam(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'ID não fornecido' });

    const userId = req.user!.id;

    const validatedData = updateNotificationSchema.parse(req.body);

    const existingNotification = await prisma.notification.findFirst({
      where: { id, userId }, // ensures the notification belongs to the user
    });

    if (!existingNotification) {
      return res.status(404).json({ success: false, message: 'Notificação não encontrada' });
    }

    const notification = await prisma.notification.update({
      where: { id },
      data: { read: validatedData.read },
      omit: { loanId: true },
    });

    notifyNotificationsChanged(userId);
    return res.json({ success: true, message: 'Notificação atualizada com sucesso', data: notification });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return res.status(400).json({ success: false, message: 'Dados inválidos', errors: error.errors });
    }
    console.error('[markAsRead]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao atualizar notificação', errors: [String(error)] });
  }
};

export const deleteAllNotifications = async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const { count } = await prisma.notification.deleteMany({ where: { userId } });

  if (count) notifyNotificationsChanged(userId);
  return res.json({ success: true, message: 'Notificações excluídas', data: { count } });
};

export const deleteNotification = async (req: Request, res: Response) => {
  try {
    const id = getParam(req.params.id);
    if (!id) return res.status(400).json({ success: false, message: 'ID não fornecido' });

    const userId = req.user!.id;

    // Verificar que a notificação pertence ao usuário
    const existing = await prisma.notification.findFirst({
      where: { id, userId },
    });

    if (!existing) {
      return res.status(404).json({ success: false, message: 'Notificação não encontrada' });
    }

    await prisma.notification.delete({ where: { id } });
    notifyNotificationsChanged(userId);

    return res.json({ success: true, message: 'Notificação excluída' });
  } catch (error) {
    console.error('[deleteNotification]', error);
    return res.status(500).json({ success: false, message: 'Erro interno ao excluir notificação', errors: [String(error)] });
  }
};
