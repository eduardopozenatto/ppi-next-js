import type { LabSessionUser } from "@/types/lab-session";

export type NavItemId =
  | "items"
  | "loans"
  | "calendar"
  | "notifications"
  | "storage"
  | "aprovations"
  | "manageCalendar"
  | "users"
  | "reports"
  | "operationalDashboard"
  | "lateFees"
  | "config"
  | "carshop";

export interface NavItemConfig {
  id: NavItemId;
  href: string;
  label: string;
  iconSrc: string;
  /** Chave em userPermissions; omitido = sempre visível quando a secção aparece */
  permission?: keyof LabSessionUser["userPermissions"];
  section: "main" | "admin" | "footer";
}

export const NAV_ITEMS: NavItemConfig[] = [
  {
    id: "items",
    href: "/items",
    label: "Buscar itens",
    iconSrc: "/buttonIcons/search.svg",
    permission: "ver_itens",
    section: "main",
  },
  {
    id: "loans",
    href: "/loans",
    label: "Meus Empréstimos",
    iconSrc: "/buttonIcons/calendar.svg",
    permission: "pedir_emprestimos",
    section: "main",
  },
  {
    id: "calendar",
    href: "/calendar",
    label: "Calendário",
    iconSrc: "/buttonIcons/calendar.svg",
    section: "main",
  },
  {
    id: "carshop",
    href: "/cart",
    label: "Carrinho",
    iconSrc: "/buttonIcons/carshop.svg",
    permission: "pedir_emprestimos",
    section: "main",
  },
  {
    id: "notifications",
    href: "/notifications",
    label: "Notificações",
    iconSrc: "/buttonIcons/bell.svg",
    permission: "ver_notificacoes",
    section: "main",
  },
  {
    id: "storage",
    href: "/inventory",
    label: "Estoque",
    iconSrc: "/buttonIcons/box.svg",
    permission: "manipular_estoque",
    section: "main",
  },
  {
    id: "operationalDashboard",
    href: "/admin/dashboard",
    label: "Painel operacional",
    iconSrc: "/buttonIcons/reports.svg",
    permission: "consultar_dashboard_operacional",
    section: "admin",
  },
  {
    id: "aprovations",
    href: "/approvals",
    label: "Aprovações",
    iconSrc: "/buttonIcons/aprovation.svg",
    permission: "aprovar_emprestimos",
    section: "admin",
  },
  {
    id: "manageCalendar",
    href: "/admin/calendar",
    label: "Calendário de empréstimos",
    iconSrc: "/buttonIcons/calendar.svg",
    permission: "gerenciar_calendario",
    section: "admin",
  },
  {
    id: "users",
    href: "/admin/users",
    label: "Usuários",
    iconSrc: "/buttonIcons/users.svg",
    permission: "gerenciar_usuarios",
    section: "admin",
  },
  {
    id: "lateFees",
    href: "/admin/late-fees",
    label: "Atrasos",
    iconSrc: "/buttonIcons/calendar.svg",
    permission: "consultar_atrasos",
    section: "admin",
  },
  {
    id: "reports",
    href: "/admin/reports",
    label: "Relatórios",
    iconSrc: "/buttonIcons/reports.svg",
    permission: "gerar_relatorios",
    section: "admin",
  },
  {
    id: "config",
    href: "/settings",
    label: "Configurações",
    iconSrc: "/buttonIcons/settings.svg",
    section: "footer",
  },
];

export function navVisible(item: NavItemConfig, user: LabSessionUser): boolean {
  return !item.permission || user.userPermissions[item.permission] === true;
}

export function canOpenAdminPage(path: string, user: LabSessionUser): boolean {
  const permissions = user.userPermissions;
  switch (path) {
    case "/admin/settings/categories": return permissions.gerenciar_categorias === true;
    case "/admin/settings/tags":
    case "/admin/settings/permissions": return permissions.gerenciar_acessos === true;
    case "/admin/settings":
      return permissions.gerenciar_categorias === true || permissions.gerenciar_acessos === true;
    default:
      return NAV_ITEMS.some(item => item.section === "admin" && item.href === path && navVisible(item, user));
  }
}
