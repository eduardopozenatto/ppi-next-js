import { createHmac, randomInt } from 'node:crypto';
import { prisma } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../middlewares/errorHandler';
import { sendContactCodeEmail } from '../utils/email';

function digest(userId: string, email: string, code: string) {
  return createHmac('sha256', env.JWT_SECRET).update(JSON.stringify([userId, email, code])).digest('hex');
}

export async function requestContactCode(userId: string, email: string) {
  const { code, hash } = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const current = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, emailVerifiedAt: true } });
    if (current.emailVerifiedAt && current.email.toLowerCase() === email) {
      throw new AppError('Este e-mail já está verificado.', 409);
    }
    const taken = await tx.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' }, id: { not: userId } }, select: { id: true },
    });
    if (taken) throw new AppError('Este e-mail já está sendo utilizado.', 409);
    const previous = await tx.emailVerification.findUnique({ where: { userId } });
    const now = Date.now();
    if (previous && now - previous.issuedAt.getTime() < 60000) {
      throw new AppError('Aguarde um minuto antes de solicitar outro código.', 429);
    }
    let code: string;
    let hash: string;
    do {
      code = randomInt(100000, 1000000).toString();
      hash = digest(userId, email, code);
    } while (hash === previous?.digest);
    const challenge = { email, digest: hash, attempts: 5, issuedAt: new Date(now), expiresAt: new Date(now + 900000) };
    await tx.emailVerification.upsert({ where: { userId }, create: { userId, ...challenge }, update: challenge });
    return { code, hash };
  });
  try {
    await sendContactCodeEmail(email, code);
  } catch {
    await prisma.emailVerification.deleteMany({ where: { userId, digest: hash } });
    throw new AppError('Não foi possível enviar o código de confirmação. Tente novamente.', 503);
  }
}

export async function confirmContactEmail(userId: string, email: string, code: string,
  profile?: { name: string; phone?: string; avatarUrl?: string }) {
  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
      const valid = { userId, email, attempts: { gt: 0 }, expiresAt: { gt: new Date() } };
      const consumed = await tx.emailVerification.deleteMany({ where: { ...valid, digest: digest(userId, email, code) } });
      if (!consumed.count) {
        await tx.emailVerification.updateMany({ where: valid, data: { attempts: { decrement: 1 } } });
        return null;
      }
      return tx.user.update({
        where: { id: userId },
        data: { email, emailVerifiedAt: new Date(), ...(profile && { ...profile, mustCompleteProfile: false, ...(profile.phone !== undefined && { phoneVerifiedAt: null }) }) },
        select: { id: true, email: true, name: true, phone: true, avatarUrl: true, mustCompleteProfile: true },
      });
    });
    if (!result) throw new AppError('Código inválido ou expirado. Confira o endereço ou solicite outro código.', 400);
    return result;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
      throw new AppError('Este e-mail já está sendo utilizado.', 409);
    }
    throw err;
  }
}
