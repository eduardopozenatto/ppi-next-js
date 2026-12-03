import { Request, Response } from 'express';
import { prisma } from '../config/database';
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

    const where: any = { userId };
    if (unreadOnly) {
      where.read = false;
    }
    if (type) {
      where.type = type;
    }

    const notifications = await prisma.notification.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    });

    const total = await prisma.notification.count({ where });

    return sendPaginated(res, notifications, total, page, limit);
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
