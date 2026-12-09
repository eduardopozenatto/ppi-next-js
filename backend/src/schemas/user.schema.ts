import { z } from 'zod';
import { UserRole } from '../generated/prisma/enums';
import { validCpf } from '../utils/cpf';
import { tagPermissionsSchema } from './tag.schema';

export const searchUsersSchema = z.object({
  search: z.string().trim().max(254).default(''),
  tagId: z.string().trim().min(1).max(128).nullable().optional(),
  tagIds: z.array(z.string().trim().min(1).max(128)).transform(ids => [...new Set(ids)]).optional(),
  includeUntagged: z.boolean().optional(),
  origin: z.enum(['custom', 'default']).optional(),
  sort: z.enum(['recent', 'name-asc', 'name-desc']).default('recent'),
  page: z.number().int().min(1).max(1_000_000).default(1),
}).refine(({ tagId, tagIds, includeUntagged }) =>
  tagId === undefined || (tagIds === undefined && includeUntagged === undefined),
);

export const updateUserSchema = z.object({
  name: z.string().min(2, 'O nome deve ter no mínimo 2 caracteres').optional(),
  email: z.string().email('E-mail inválido').optional(),
  phone: z.string().nullable().optional(),
  avatarUrl: z.string().nullable().optional(),
  matricula: z.string().nullable().optional(),
  // Campos restritos a admin / gerenciar_usuarios
  tagId: z.string().nullable().optional(),
  role: z.nativeEnum(UserRole, { message: 'Role inválido' }).optional(),
  isActive: z.boolean().optional(),
});

export const updateUserTagSchema = z.strictObject({
  tagId: z.string().trim().min(1).max(128).nullable(),
});

// Para o override de permissões
export const updatePermissionOverrideSchema = z.object({
  customOverrides: tagPermissionsSchema.partial(),
});

export const createUserSchema = z.strictObject({
  accessType: z.enum(['local', 'sigaa', 'ldap']).optional(),
  name: z.string().trim().min(2, 'O nome deve ter no mínimo 2 caracteres'),
  email: z.string().trim().toLowerCase().email('E-mail inválido').optional(),
  cpf: z.string().trim().optional(),
  matricula: z.string().trim().optional(),
  tagId: z.string().trim().min(1, 'Perfil/Tag é obrigatória'),
  role: z.nativeEnum(UserRole, { message: 'Role inválido' }).optional(),
  isActive: z.boolean().optional(),
}).superRefine((user, ctx) => {
  const add = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (!user.accessType || user.accessType === 'local') {
    if (!user.email) add('email', 'Informe o e-mail da conta local.');
    if (user.cpf !== undefined) add('cpf', 'CPF é usado somente no acesso institucional.');
  } else if (!user.cpf || !validCpf(user.cpf)) {
    add('cpf', 'Informe um CPF válido para o acesso institucional.');
  }
  if (user.accessType !== undefined && user.matricula !== undefined) {
    add('matricula', 'A matrícula pode ser preenchida depois, ao editar o cadastro.');
  }
});

export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type UpdatePermissionOverrideInput = z.infer<typeof updatePermissionOverrideSchema>;
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const confirmInstitutionalLinkSchema = z.strictObject({
  provider: z.enum(['sigaa', 'ldap'], { message: 'Selecione SIGAA ou LDAP.' }),
  cpf: z.string().max(14).refine(validCpf, 'Informe um CPF válido.')
    .transform(value => value.trim().replace(/[.-]/g, '')),
  confirmed: z.literal(true, { message: 'Confirme a conferência do registro institucional.' }),
});
