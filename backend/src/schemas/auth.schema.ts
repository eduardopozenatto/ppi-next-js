import { validCpf } from '../utils/cpf';
import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().min(2, 'O nome deve ter no mínimo 2 caracteres'),
  email: z.string().email('E-mail inválido'),
  password: z.string().min(6, 'A senha deve ter no mínimo 6 caracteres'),
  matricula: z.string().optional(),
});

export const loginSchema = z.object({
  user: z.string().optional(),
  pass: z.string().optional(),
  tipo: z.enum(['L', 'S', 'local']).optional(),
  email: z.string().optional(),
  password: z.string().optional(),
}).refine((data) => {
  return Boolean((data.user && data.pass) || (data.email && data.password));
}, {
  message: 'Informe o usuário/CPF e senha para autenticação',
}).transform((data, ctx) => {
  if (data.tipo !== 'S' && data.tipo !== 'L') return data;
  const cpf = (data.user || data.email || '').trim();
  if (!validCpf(cpf)) {
    ctx.addIssue({ code: 'custom', path: ['user'], message: 'Informe um CPF válido para o acesso institucional.' });
    return z.NEVER;
  }
  return { ...data, user: cpf.replace(/[.-]/g, '') };
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Senha atual é obrigatória'),
  newPassword: z.string().min(6, 'Nova senha deve ter no mínimo 6 caracteres'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
});

export const resetPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('E-mail inválido'),
  code: z.string().regex(/^\d{6}$/, 'Código deve ter 6 dígitos'),
  newPassword: z.string().min(6, 'Nova senha deve ter no mínimo 6 caracteres'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const updateProfileSchema = z.object({
  name: z.string().min(2, 'O nome deve ter no mínimo 2 caracteres').optional(),
  phone: z.string().optional(),
});

const contactEmail = z.string().trim().toLowerCase().email('E-mail inválido');
const verificationCode = z.string().regex(/^\d{6}$/, 'Informe o código de 6 dígitos recebido por e-mail.');

export const requestEmailChangeSchema = z.object({ newEmail: contactEmail });
export const confirmEmailChangeSchema = requestEmailChangeSchema.extend({ code: verificationCode });
export const completeProfileSchema = z.object({
  name: z.string().trim().min(1, 'Informe seu nome.'),
  email: contactEmail,
  code: verificationCode,
  phone: z.string().trim().optional(),
  avatarUrl: z.string().trim().min(1).optional(),
});

export const requestPhoneChangeSchema = z.object({
  newPhone: z.string().min(8, 'Número de telefone inválido'),
});

export const confirmPhoneChangeSchema = z.object({
  newPhone: z.string().min(8, 'Número de telefone inválido'),
  code: z.string().length(6, 'O código deve ter 6 dígitos'),
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
export type RequestEmailChangeInput = z.infer<typeof requestEmailChangeSchema>;
export type ConfirmEmailChangeInput = z.infer<typeof confirmEmailChangeSchema>;
export type RequestPhoneChangeInput = z.infer<typeof requestPhoneChangeSchema>;
export type ConfirmPhoneChangeInput = z.infer<typeof confirmPhoneChangeSchema>;

