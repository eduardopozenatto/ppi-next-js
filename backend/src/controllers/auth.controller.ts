import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { prisma } from '../config/database';
import { AppError } from '../middlewares/errorHandler';
import { sendCreated, sendSuccess } from '../utils/response';
import { hashPassword, comparePassword } from '../utils/crypto';
import { institutionalMatriculas } from '../utils/cpf';
import { signToken } from '../utils/jwt';
import {
  completeProfileSchema,
  registerSchema,
  loginSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  updateProfileSchema,
  requestEmailChangeSchema,
  confirmEmailChangeSchema,
  requestPhoneChangeSchema,
  confirmPhoneChangeSchema,
} from '../schemas/auth.schema';
import { confirmPasswordRecovery, requestPasswordRecovery } from '../services/password-recovery';
import { canSendPhoneVerification, confirmPhoneCode, normalizePhone, requestPhoneCode } from '../services/phone-verification';
import { z } from 'zod';
import { confirmContactEmail, requestContactCode } from '../services/email-verification';
import { storageService } from '../services/storage.service';

export async function register(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = registerSchema.parse(req.body);

    const existingUser = await prisma.user.findUnique({
      where: { email: data.email },
    });

    if (existingUser) {
      throw new AppError('Este e-mail já está em uso', 400);
    }

    if (data.matricula) {
      const existingMatricula = await prisma.user.findUnique({
        where: { matricula: data.matricula },
      });
      if (existingMatricula) {
        throw new AppError('Matrícula já está em uso', 400);
      }
    }

    const hashedPassword = await hashPassword(data.password);

    // Buscar a tag padrão "Aluno" para atribuir a novos usuários
    const defaultTag = await prisma.tag.findFirst({
      where: { name: { equals: 'Aluno', mode: 'insensitive' } },
    });

    const newUser = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        password: hashedPassword,
        matricula: data.matricula,
        tagId: defaultTag?.id, // Atribui a tag "Aluno" por padrão
      },
    });

    // O Frontend nao aguarda Auto-Login caso venha do MockRegister.
    // Ele aguarda Null se der bom, ou uma string de erro limitante.
    sendCreated(res, { id: newUser.id }, 'Usuário criado com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

async function authenticateInstitutional(
  userStr: string,
  passStr: string,
  tipoStr: 'L' | 'S'
): Promise<boolean> {
  try {
    if (!userStr || !userStr.trim() || !passStr || !passStr.trim()) {
      return false;
    }

    const params = new URLSearchParams();
    params.append('user', userStr.trim());
    params.append('pass', passStr);
    params.append('tipo', tipoStr);

    const response = await fetch('https://www3.fw.iffarroupilha.edu.br/auth/index.php', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
      body: params.toString(),
      signal: AbortSignal.timeout(10000),
    });

    if (!response.ok && response.status !== 401) {
      console.warn('[authenticateInstitutional] HTTP', response.status);
      throw new AppError('O portal institucional está indisponível. Tente novamente.', 502);
    }

    const body = (await response.text()).trim();
    if (body === 'fail') return false;
    let result: unknown;
    let format = 'json';
    try {
      result = JSON.parse(body);
    } catch {
      format = !body ? 'vazio' : body.startsWith('<') ? 'marcação' : 'texto';
    }
    const status = result && typeof result === 'object' && 'status' in result ? result.status : undefined;
    const token = typeof status === 'string' ? status.trim().toLowerCase() : '';
    if (token === 'fail') return false;
    if (response.ok && (token === 'success' || token === 'sucess')) return true;

    const knownTokens = ['success', 'sucess', 'fail', 'ok', 'error', 'true', 'false', '1', '0'];
    console.warn('[authenticateInstitutional] Resposta inesperada', {
      http: response.status,
      formato: format,
      redirecionado: response.redirected,
      tipoStatus: typeof status,
      statusReconhecivel: knownTokens.includes(token) ? token : undefined,
    });
    throw new AppError('O portal institucional retornou uma resposta inesperada.', 502);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AppError('O portal institucional demorou para responder. Tente novamente.', 504);
    }
    throw new AppError('Não foi possível conectar ao portal institucional. Tente novamente.', 502);
  }
}

async function resolveInstitutionalUser(userIdentifier: string, tipo: 'S' | 'L') {
  const provider = tipo === 'S' ? 'sigaa' : 'ldap';

  async function linkedUser() {
    const identity = await prisma.sigaaIdentity.findUnique({ where: { cpf: userIdentifier }, include: { user: true } });
    if (identity?.provider && identity.provider !== provider) {
      throw new AppError('Use a opção de acesso institucional vinculada à sua conta.', 409);
    }
    return identity?.user;
  }

  const existing = await linkedUser();
  if (existing) return existing;
  const conflict = 'Seu vínculo institucional precisa ser confirmado. Procure a equipe do laboratório para regularizar o acesso.';
  const legacy = await prisma.user.findFirst({
    where: { matricula: { in: institutionalMatriculas(userIdentifier) } },
    select: { id: true },
  });
  if (legacy) {
    const linked = await linkedUser();
    if (linked) return linked;
    throw new AppError(conflict, 409);
  }
  const tagName = tipo === 'S' ? 'Aluno' : 'Professor';
  let tag = await prisma.tag.findFirst({ where: { name: { equals: tagName, mode: 'insensitive' } } });
  if (!tag && tipo === 'L') {
    tag = await prisma.tag.findFirst({ where: { name: { equals: 'Docente', mode: 'insensitive' } } });
  }
  try {
    return await prisma.user.create({ data: {
      name: '',
      email: `${randomUUID()}@primeiro-acesso.invalid`,
      password: await hashPassword(randomUUID()),
      tagId: tag?.id, mustCompleteProfile: true,
      sigaaIdentity: { create: { cpf: userIdentifier, provider } },
    } });
  } catch (err) {
    if (!(err && typeof err === 'object' && 'code' in err && err.code === 'P2002')) throw err;
    const winner = await linkedUser();
    if (!winner) throw new AppError(conflict, 409);
    return winner;
  }
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = loginSchema.parse(req.body);
    const userIdentifier = data.user || data.email || '';
    const passwordInput = data.pass || data.password || '';
    const tipo = data.tipo || 'local';

    let user;

    if (tipo === 'L' || tipo === 'S') {
      if (!(await authenticateInstitutional(userIdentifier, passwordInput, tipo))) {
        throw new AppError('CPF ou senha incorretos no portal institucional', 401);
      }
      user = await resolveInstitutionalUser(userIdentifier, tipo);
    } else {
      // Login local tradicional (Conta Local / Admin)
      const sanitizedIdentifier = userIdentifier.trim();
      user = await prisma.user.findFirst({
        where: {
          OR: [
            { email: { equals: sanitizedIdentifier, mode: 'insensitive' } },
            { matricula: { equals: sanitizedIdentifier, mode: 'insensitive' } },
          ],
        },
      });

      if (!user || !(await comparePassword(passwordInput, user.password))) {
        throw new AppError('E-mail/Matrícula ou senha incorretos', 401);
      }
    }

    if (!user.isActive) {
      throw new AppError('Esta conta foi desativada', 403);
    }

    // Gerar JWT e assinalar ao HttpOnly Cookie
    const token = signToken(user.id);
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
    });

    sendSuccess(res, { id: user.id }, 'Login realizado com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

export async function logout(
  _req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  res.cookie('token', 'loggedout', {
    httpOnly: true,
    expires: new Date(Date.now() + 10 * 1000), // expira quase instantaneamente
  });
  sendSuccess(res, null, 'Logout realizado com sucesso');
}

export async function getMe(
  req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  res.set('Cache-Control', 'no-store');
  // A tipagem vem injetada no req.user pelo *requireAuth*
  if (!req.user) {
    throw new AppError('Falha ao obter sessão do usuário', 401);
  }
  
  // Como o payload de User requerido pelo `frontend/contexts/AuthContext` é o obj abaixo, exportamos ele da mesma forma:
  sendSuccess(
    res,
    {
      id: req.user.id,
      name: req.user.name,
      role: req.user.role,
      email: req.user.email,
      phone: req.user.phone,
      emailVerified: req.user.emailVerified,
      phoneVerified: req.user.phoneVerified,
      phoneVerificationAvailable: canSendPhoneVerification(),
      matricula: req.user.matricula,
      avatarUrl: req.user.avatarUrl,
      tag: req.user.tag,
      userPermissions: {
        ...req.user.userPermissions,
        gerenciar_roles: req.user.userPermissions.gerenciar_acessos,
      },
      mustChangePassword: req.user.mustChangePassword,
      mustCompleteProfile: req.user.mustCompleteProfile,
    },
    'Sessão ativa recuperada'
  );
}

export async function completeProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const { email, code, ...profile } = completeProfileSchema.parse(req.body);
    const updated = await confirmContactEmail(req.user.id, email, code, profile);
    sendSuccess(res, updated, 'Perfil atualizado com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) return next(new AppError('Informe nome, e-mail válido e código de 6 dígitos.', 400));
    next(err);
  }
}

/* ─── Avatar Upload ────────────────────────────────── */

export async function uploadAvatarHandler(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.file) {
      throw new AppError('Nenhum arquivo enviado', 400);
    }
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const { id, avatarUrl: previous } = req.user;
    const photo = await storageService.preparePhoto(req.file, 'avatar');
    const avatarUrl = photo.url;

    try {
      await prisma.$transaction(async tx => {
        const updated = await tx.user.updateMany({
          where: { id, avatarUrl: previous, isActive: true, deletedAt: null },
          data: { avatarUrl },
        });
        if (updated.count !== 1) throw new AppError('Seu perfil foi alterado em outra sessão. Atualize a página e tente novamente.', 409);
        await storageService.persistPhoto(tx, photo, { userId: id });
      });
    } catch (error) {
      const current = await prisma.user.findUnique({ where: { id }, select: { avatarUrl: true } }).catch(() => undefined);
      if (current !== undefined && current?.avatarUrl !== avatarUrl) await storageService.discardPhoto(photo);
      throw error;
    }

    sendSuccess(res, { avatarUrl }, 'Foto de perfil atualizada');
  } catch (err) {
    next(err);
  }
}

/* ─── Change Password (logged-in user) ────────────── */

export async function changePassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = changePasswordSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
    });

    if (!user) {
      throw new AppError('Usuário não encontrado', 404);
    }

    if (!user.mustChangePassword) {
      const isValid = await comparePassword(data.currentPassword, user.password);
      if (!isValid) {
        throw new AppError('Senha atual incorreta', 400);
      }
    }

    const hashedNew = await hashPassword(data.newPassword);
    await prisma.user.update({
      where: { id: req.user.id },
      data: {
        password: hashedNew,
        mustChangePassword: false,
      },
    });

    sendSuccess(res, null, 'Senha alterada com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

/* ─── Forgot Password (public) ────────────────────── */

export async function forgotPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = forgotPasswordSchema.parse(req.body);

    await requestPasswordRecovery(data.email);
    sendSuccess(res, null, 'Se a conta estiver apta à recuperação, você receberá um código.');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

/* ─── Reset Password (public — with code) ─────────── */

export async function resetPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const data = resetPasswordSchema.parse(req.body);

    await confirmPasswordRecovery(data.email, data.code, data.newPassword);

    sendSuccess(res, null, 'Senha redefinida com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(
        new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any)
      );
    } else {
      next(err);
    }
  }
}

/* ─── Profile & Contact Verification Handlers ───────── */

export async function updateProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = updateProfileSchema.parse(req.body);

    const updatedUser = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        ...(data.name ? { name: data.name } : {}),
        ...(data.phone !== undefined ? { phone: data.phone, phoneVerifiedAt: null } : {}),
      },
    });

    sendSuccess(
      res,
      {
        id: updatedUser.id,
        name: updatedUser.name,
        email: updatedUser.email,
        phone: updatedUser.phone,
      },
      'Perfil atualizado com sucesso'
    );
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any));
    } else {
      next(err);
    }
  }
}

export async function requestEmailChange(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = requestEmailChangeSchema.parse(req.body);

    await requestContactCode(req.user.id, data.newEmail);
    sendSuccess(res, null, 'Código enviado ao endereço informado.');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any));
    } else {
      next(err);
    }
  }
}

export async function confirmEmailChange(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = confirmEmailChangeSchema.parse(req.body);

    const updated = await confirmContactEmail(req.user.id, data.newEmail, data.code);
    sendSuccess(res, { email: updated.email }, 'E-mail confirmado com sucesso.');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any));
    } else {
      next(err);
    }
  }
}

export async function requestPhoneChange(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = requestPhoneChangeSchema.parse(req.body);

    const phone = normalizePhone(data.newPhone);
    if (!/^\d{10,11}$/.test(phone)) throw new AppError('Informe um telefone brasileiro com DDD.', 400);
    await requestPhoneCode(req.user.id, phone);
    sendSuccess(res, null, 'Código de verificação enviado por SMS');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any));
    } else {
      next(err);
    }
  }
}

export async function confirmPhoneChange(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError('Usuário não autenticado', 401);
    }

    const data = confirmPhoneChangeSchema.parse(req.body);

    const phone = normalizePhone(data.newPhone);
    if (!/^\d{10,11}$/.test(phone)) throw new AppError('Informe um telefone brasileiro com DDD.', 400);
    const updated = await confirmPhoneCode(req.user.id, phone, data.code);
    sendSuccess(res, updated, 'Telefone verificado com sucesso');
  } catch (err) {
    if (err instanceof z.ZodError) {
      next(new AppError('Dados inválidos', 400, err.flatten().fieldErrors as any));
    } else {
      next(err);
    }
  }
}
