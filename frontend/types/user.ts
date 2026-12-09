export type UserAccessType = "local" | "sigaa" | "ldap";

export type UserRole = "user" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  matricula?: string | null;
  legacyCpfMatricula?: boolean;
  tagId?: string;
  tag?: { id: string; name: string; color: string } | null;
  avatarUrl?: string;
  phone?: string;
  sigaaIdentity?: { provider: Exclude<UserAccessType, "local"> | null } | null;
  createdAt: string;
  isActive: boolean;
}
