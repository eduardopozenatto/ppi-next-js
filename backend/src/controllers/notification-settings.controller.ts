import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { announcementAudience, publishAnnouncement } from '../services/announcements';
import { sendSuccess } from '../utils/response';

const tagIdsSchema = z.array(z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)).max(100);
const audienceSchema = z.object({
  audience: z.enum(['all', 'tags']),
  tagIds: tagIdsSchema,
}).refine(({ audience, tagIds }) => (audience === 'tags') === (tagIds.length > 0), {
  message: 'Escolha ao menos uma tag ou selecione todos os usuários.',
});

const announcementFields = z.object({
  requestId: z.uuid(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(2000),
});

const preferencesSchema = z.object({ inApp: z.boolean(), email: z.boolean() }).strict();
const preferencesSelect = { catalogNotifyInApp: true, catalogNotifyEmail: true, emailVerifiedAt: true } as const;

export async function getNotificationPreferences(req: Request, res: Response) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: preferencesSelect });
  res.set('Cache-Control', 'no-store');
  sendSuccess(res, { inApp: user.catalogNotifyInApp, email: user.catalogNotifyEmail, emailVerified: !!user.emailVerifiedAt });
}

export async function updateNotificationPreferences(req: Request, res: Response) {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError('Informe os dois canais de aviso.', 400);
  const { inApp, email } = parsed.data;
  const id = req.user!.id;
  const user = await prisma.$transaction(async tx => {
    const updated = await tx.user.updateMany({
      where: { id, isActive: true, ...(email ? { emailVerifiedAt: { not: null } } : {}) },
      data: { catalogNotifyInApp: inApp, catalogNotifyEmail: email },
    });
    if (!updated.count) throw new AppError('Verifique seu e-mail antes de ativar esse canal.', 409);
    if (!email) {
      await tx.catalogEmailDelivery.updateMany({
        where: { userId: id, status: 'pending' }, data: { status: 'cancelled' },
      });
    }
    return tx.user.findUniqueOrThrow({ where: { id }, select: preferencesSelect });
  });
  sendSuccess(res, { inApp: user.catalogNotifyInApp, email: user.catalogNotifyEmail, emailVerified: !!user.emailVerifiedAt });
}

export async function getAnnouncementTags(_req: Request, res: Response) {
  const tags = await prisma.tag.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
  sendSuccess(res, tags);
}

export async function previewAnnouncement(req: Request, res: Response) {
  const parsed = audienceSchema.safeParse(req.body);
  if (!parsed.success) throw new AppError('Selecione um público válido.', 400);
  const recipients = await announcementAudience(prisma, parsed.data.tagIds);
  sendSuccess(res, { count: recipients.length });
}

export async function sendAnnouncement(req: Request, res: Response) {
  const audience = audienceSchema.safeParse(req.body);
  const fields = announcementFields.safeParse(req.body);
  if (!audience.success || !fields.success) throw new AppError('Confira o título, a mensagem e o público do comunicado.', 400);
  const result = await publishAnnouncement(req.user!, { ...fields.data, tagIds: audience.data.tagIds });
  sendSuccess(res, result, 'Comunicado publicado');
}
