import { env } from '../config/env';
import { prisma } from '../config/database';
import { effectivePermissions } from '../utils/permissions';
import { catalogEmailAvailable, sendCatalogItemEmail } from '../utils/email';
import { notifyNotificationsChanged } from './loan-notifications';

const pollMs = 15_000;
const leaseMs = 10 * 60_000;
const retryDelaysMs = [60_000, 5 * 60_000, 15 * 60_000];

async function fanOutPublication() {
  const recipients = await prisma.$transaction(async tx => {
    const [event] = await tx.$queryRaw<{ itemId: string }[]>`
      SELECT "itemId" FROM "catalog_publications"
      WHERE "processedAt" IS NULL ORDER BY "createdAt", "itemId"
      LIMIT 1 FOR UPDATE SKIP LOCKED
    `;
    if (!event) return null;

    const item = await tx.inventoryItem.findUniqueOrThrow({
      where: { id: event.itemId }, select: { id: true, name: true, isActive: true },
    });
    const users = item.isActive ? await tx.user.findMany({
      where: { isActive: true, deletedAt: null, OR: [{ catalogNotifyInApp: true }, { catalogNotifyEmail: true }] },
      select: {
        id: true, emailVerifiedAt: true, catalogNotifyInApp: true, catalogNotifyEmail: true, tagId: true,
        tag: { select: { permissions: true } },
        permissionOverrides: { select: { tagId: true, customOverrides: true } },
      },
    }) : [];
    const internal = [];
    const emails = [];
    for (const user of users) {
      const grants = effectivePermissions(user);
      if (!grants.ver_itens) continue;
      if (user.catalogNotifyInApp && grants.ver_notificacoes) internal.push(user.id);
      if (user.catalogNotifyEmail && user.emailVerifiedAt) emails.push({ userId: user.id, itemId: item.id });
    }
    if (internal.length) {
      await tx.notification.createMany({
        data: internal.map(userId => ({
          userId, itemId: item.id, type: 'new_item', title: 'Novo equipamento no catálogo',
          body: item.name,
        })),
      });
    }
    if (emails.length) await tx.catalogEmailDelivery.createMany({ data: emails, skipDuplicates: true });
    await tx.catalogPublication.update({ where: { itemId: item.id }, data: { processedAt: new Date() } });
    return internal;
  });

  if (!recipients) return false;
  for (const id of recipients) notifyNotificationsChanged(id);
  return true;
}

function appOrigin() {
  const address = env.NOTIFICATION_APP_URL ?? env.CORS_ORIGIN.split(',').map(value => value.trim()).find(Boolean);
  if (!address || !URL.canParse(address)) return null;
  const url = new URL(address);
  return /^https?:$/.test(url.protocol) ? url.origin : null;
}

function smtpFailure(error: unknown, attempts: number) {
  const smtp = error as { responseCode?: number; code?: string } | null;
  const code = smtp?.responseCode ?? 0;
  if (code >= 400 && code < 500) {
    const delay = retryDelaysMs[attempts - 1];
    if (delay !== undefined) return { status: 'pending', nextAttempt: new Date(Date.now() + delay) } as const;
    return { status: 'failed' } as const;
  }
  if (code >= 500 || smtp?.code === 'EAUTH' || smtp?.code === 'EENVELOPE') return { status: 'failed' } as const;
  return { status: 'uncertain' } as const;
}

async function deliverOne(origin: string) {
  const [record] = await prisma.$queryRaw<{ itemId: string; userId: string; attempts: number }[]>`
    WITH next_delivery AS (
      SELECT "itemId", "userId" FROM "catalog_email_deliveries"
      WHERE status = 'pending' AND "nextAttempt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      ORDER BY "nextAttempt", "itemId", "userId" LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE "catalog_email_deliveries" AS delivery
    SET status = 'sending', "claimedAt" = CURRENT_TIMESTAMP AT TIME ZONE 'UTC', attempts = delivery.attempts + 1
    FROM next_delivery
    WHERE delivery."itemId" = next_delivery."itemId" AND delivery."userId" = next_delivery."userId"
    RETURNING delivery."itemId", delivery."userId", delivery.attempts
  `;
  if (!record) return false;

  const key = { itemId: record.itemId, userId: record.userId };
  const delivery = await prisma.catalogEmailDelivery.findUnique({
    where: { itemId_userId: key },
    include: {
      user: {
        select: {
          email: true, emailVerifiedAt: true, catalogNotifyEmail: true, isActive: true, deletedAt: true, tagId: true,
          tag: { select: { permissions: true } },
          permissionOverrides: { select: { tagId: true, customOverrides: true } },
        },
      },
      publication: { select: { item: { select: { name: true, isActive: true } } } },
    },
  });
  if (!delivery) return true;
  const { user, publication: { item } } = delivery;
  const where = { ...key, attempts: record.attempts, status: 'sending' as const };
  if (!item.isActive || !user.isActive || user.deletedAt || !user.catalogNotifyEmail ||
      !user.emailVerifiedAt || !effectivePermissions(user).ver_itens) {
    await prisma.catalogEmailDelivery.updateMany({ where, data: { status: 'cancelled' } });
    return true;
  }

  const detail = new URL(`/inventory/${encodeURIComponent(key.itemId)}?catalogo=`, origin);
  const preferences = new URL('/notifications#avisos-de-novos-itens', origin);
  try {
    await sendCatalogItemEmail(user.email, item.name, detail.href, preferences.href);
  } catch (error) {
    const failure = smtpFailure(error, record.attempts);
    await prisma.catalogEmailDelivery.updateMany({ where, data: failure });
    console.warn('[avisos-catalogo] Resultado SMTP', failure.status);
    return true;
  }

  await prisma.catalogEmailDelivery.updateMany({ where, data: { status: 'sent' } });
  return true;
}

export function startCatalogNotifications() {
  let stopping = false;
  let running: Promise<void> | undefined;
  const origin = appOrigin();
  if (!origin || !catalogEmailAvailable()) {
    console.warn('[avisos-catalogo] Envio por e-mail pendente de configuração do SMTP ou da URL pública.');
  }
  const run = () => {
    if (running || stopping) return;
    running = (async () => {
      for (let i = 0; i < 5 && !stopping; i++) {
        if (!await fanOutPublication()) break;
      }
      if (!origin || !catalogEmailAvailable() || stopping) return;
      // Uma interrupção após o envio pode ter ocorrido antes de persistir a confirmação.
      const stale = await prisma.catalogEmailDelivery.updateMany({
        where: { status: 'sending', claimedAt: { lt: new Date(Date.now() - leaseMs) } },
        data: { status: 'uncertain' },
      });
      if (stale.count) console.warn('[avisos-catalogo] Envios interrompidos para revisão', stale.count);
      for (let i = 0; i < 5 && !stopping; i++) {
        if (!await deliverOne(origin)) break;
      }
    })().catch(() => {
      console.error('[avisos-catalogo] Falha ao processar a fila.');
    }).finally(() => { running = undefined; });
  };
  const timer = setInterval(run, pollMs);
  timer.unref();
  run();
  return async () => {
    stopping = true;
    clearInterval(timer);
    await running;
  };
}
