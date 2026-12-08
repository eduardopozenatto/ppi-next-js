import { createHmac, randomInt } from 'node:crypto';
import { prisma } from '../config/database';
import { env } from '../config/env';
import { AppError } from '../middlewares/errorHandler';
import { sendSmsCode } from '../utils/sms';

export function canSendPhoneVerification() {
  const localMode = 'PHONE_VERIFICATION_LOG_CODE' in env && env.PHONE_VERIFICATION_LOG_CODE === true;
  return localMode || [env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN, env.TWILIO_PHONE_NUMBER]
    .every(value => Boolean(value?.trim()));
}

export function normalizePhone(input: string) {
  const digits = input.replace(/\D/g, '');
  return /^55\d{10,11}$/.test(digits) ? digits.slice(2) : digits;
}

function digest(userId: string, phone: string, code: string) {
  return createHmac('sha256', env.JWT_SECRET)
    .update(JSON.stringify(['phone-verification', userId, phone, code])).digest('hex');
}

export async function requestPhoneCode(userId: string, phone: string) {
  if (!canSendPhoneVerification()) {
    throw new AppError('A verificação por SMS está indisponível. Para recuperar a senha, use seu e-mail verificado.', 503);
  }

  const challenge = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { phone: true, phoneVerifiedAt: true } });
    if (user.phoneVerifiedAt && user.phone && normalizePhone(user.phone) === phone) {
      throw new AppError('Este telefone já está verificado.', 409);
    }

    const previous = await tx.phoneVerification.findUnique({ where: { userId } });
    const now = Date.now();
    if (previous && now - previous.issuedAt.getTime() < 60_000) {
      throw new AppError('Aguarde um minuto antes de solicitar outro código.', 429);
    }

    let code: string;
    let hash: string;
    do {
      code = randomInt(100000, 1000000).toString();
      hash = digest(userId, phone, code);
    } while (hash === previous?.digest);
    const data = { phone, digest: hash, issuedAt: new Date(now), expiresAt: new Date(now + 900_000), attempts: 5 };
    await tx.phoneVerification.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return { code, hash };
  });

  try {
    await sendSmsCode(phone, challenge.code);
  } catch {
    await prisma.phoneVerification.updateMany({ where: { userId, digest: challenge.hash }, data: { attempts: 0 } });
    throw new AppError('Não foi possível enviar o SMS de confirmação. Tente novamente em instantes.', 503);
  }
}

export async function confirmPhoneCode(userId: string, phone: string, code: string) {
  const updated = await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const valid = { userId, phone, expiresAt: { gt: new Date() }, attempts: { gt: 0 } };
    const consumed = await tx.phoneVerification.deleteMany({ where: { ...valid, digest: digest(userId, phone, code) } });
    if (!consumed.count) {
      await tx.phoneVerification.updateMany({ where: valid, data: { attempts: { decrement: 1 } } });
      return null;
    }
    return tx.user.update({ where: { id: userId }, data: { phone, phoneVerifiedAt: new Date() }, select: { phone: true } });
  });
  if (!updated) throw new AppError('Código inválido ou expirado para este número.', 400);
  return updated;
}
