import type { TagPermissions } from "./settings";
import type { UserRole } from "./user";

/** Permissões do utilizador na sessão (segue shape da API GET /api/auth/me). */
export type LabUserPermissions = TagPermissions;

export interface LabUserTag {
  name: string;
  /** Classe Tailwind para cor do texto (ex.: text-azure-800). */
  colorClass: string;
}

export interface LabSessionUser {
  id: number;
  role?: UserRole;
  name: string;
  email: string;
  phone?: string | null;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  phoneVerificationAvailable?: boolean;
  matricula?: string;
  avatarUrl?: string | null;
  tag: LabUserTag;
  userPermissions: LabUserPermissions;
  mustChangePassword?: boolean;
  mustCompleteProfile?: boolean;
}
