import { createHmac, randomInt } from 'node:crypto';
import { prisma } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../middlewares/errorHandler';
import { hashPassword } from '../utils/crypto';
import { sendResetCodeEmail } from '../utils/email';

const recipient = (email: string) => ({
  email,
  isActive: true,
  emailVerifiedAt: { not: null },
  sigaaIdentity: { is: null },
});

function digest(userId: string, email: string, verifiedAt: Date, code: string) {
  return createHmac('sha256', env.JWT_SECRET)
    .update(JSON.stringify(['password-recovery', userId, email, verifiedAt.toISOString(), code]))
    .digest('hex');
}

export async function requestPasswordRecovery(email: string) {
  if (!env.SMTP_USER || !env.SMTP_PASS) {
    throw new AppError('A recuperação por e-mail está temporariamente indisponível.', 503);
  }

  const challenge = await prisma.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: recipient(email), select: { id: true } });
    if (!user) return null;

    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.user.findFirst({
      where: { id: user.id, ...recipient(email) }, select: { emailVerifiedAt: true },
    });
    if (!current?.emailVerifiedAt) return null;

    const previous = await tx.passwordRecovery.findUnique({ where: { userId: user.id } });
    const now = Date.now();
    if (previous && now - previous.issuedAt.getTime() < 60_000) return null;

    const verifiedAt = current.emailVerifiedAt;
    let code: string;
    let hash: string;
    do {
      code = randomInt(100000, 1000000).toString();
      hash = digest(user.id, email, verifiedAt, code);
    } while (hash === previous?.digest);
    const data = { digest: hash, issuedAt: new Date(now), expiresAt: new Date(now + 900_000), attempts: 5 };
    await tx.passwordRecovery.upsert({
      where: { userId: user.id }, create: { userId: user.id, ...data }, update: data,
    });
    return { userId: user.id, code, hash };
  });

  if (!challenge) return;

  try {
    await sendResetCodeEmail(email, challenge.code);
  } catch {
    await prisma.passwordRecovery.updateMany({
      where: { userId: challenge.userId, digest: challenge.hash }, data: { attempts: 0 },
    });
    console.warn('[password-recovery] Falha na entrega do e-mail.');
  }
}

export async function confirmPasswordRecovery(email: string, code: string, newPassword: string) {
  const changed = await prisma.$transaction(async tx => {
    const user = await tx.user.findFirst({ where: recipient(email), select: { id: true } });
    if (!user) return false;

    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
    const current = await tx.user.findFirst({
      where: { id: user.id, ...recipient(email) }, select: { emailVerifiedAt: true },
    });
    if (!current?.emailVerifiedAt) return false;

    const valid = { userId: user.id, attempts: { gt: 0 }, expiresAt: { gt: new Date() } };
    const consumed = await tx.passwordRecovery.deleteMany({
      where: { ...valid, digest: digest(user.id, email, current.emailVerifiedAt, code) },
    });
    if (!consumed.count) {
      await tx.passwordRecovery.updateMany({ where: valid, data: { attempts: { decrement: 1 } } });
      return false;
    }

    await tx.user.update({
      where: { id: user.id }, data: { password: await hashPassword(newPassword), mustChangePassword: false },
    });
    return true;
  });

  if (!changed) throw new AppError('Código inválido ou expirado', 400);
}
