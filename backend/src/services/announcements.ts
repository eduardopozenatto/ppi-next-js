import { prisma } from '../config/database';
import type { Prisma } from '../generated/prisma/client';
import { AppError } from '../middlewares/errorHandler';
import { effectivePermissions } from '../utils/permissions';
import { notifyNotificationsChanged } from './loan-notifications';

export async function announcementAudience(db: Prisma.TransactionClient, tagIds: string[]) {
  const users = await db.user.findMany({
    where: { isActive: true, deletedAt: null, ...(tagIds.length ? { tagId: { in: tagIds } } : {}) },
    select: {
      id: true,
      tagId: true,
      tag: { select: { permissions: true } },
      permissionOverrides: { select: { tagId: true, customOverrides: true } },
    },
  });
  return users.filter(user => effectivePermissions(user).ver_notificacoes === true);
}

type AnnouncementInput = {
  requestId: string;
  title: string;
  body: string;
  tagIds: string[];
};

export async function publishAnnouncement(author: { id: string; name: string }, input: AnnouncementInput) {
  const result = await prisma.$transaction(async tx => {
    const { requestId, title, body } = input;
    const tagIds = [...new Set(input.tagIds)].sort();
    const key = { authorId: author.id, requestId };
    const recipients = await announcementAudience(tx, tagIds);
    const inserted = await tx.announcement.createMany({
      data: { ...key, title, body, tagIds, authorName: author.name, delivered: recipients.length },
      skipDuplicates: true,
    });
    const record = await tx.announcement.findUniqueOrThrow({ where: { authorId_requestId: key } });

    if (!inserted.count) {
      if (record.title !== title || record.body !== body || record.tagIds.join() !== tagIds.join()) {
        throw new AppError('Este identificador já foi usado em outro comunicado.', 409);
      }
      return { delivered: record.delivered, userIds: [] };
    }
    if (!recipients.length) throw new AppError('Nenhum usuário elegível para o público selecionado.', 422);

    await tx.notification.createMany({
      data: recipients.map(({ id }) => ({
        userId: id, title, body, senderName: author.name, type: 'announcement',
      })),
    });
    return { delivered: record.delivered, userIds: recipients.map(({ id }) => id) };
  });

  for (const id of result.userIds) notifyNotificationsChanged(id);
  return { delivered: result.delivered };
}
