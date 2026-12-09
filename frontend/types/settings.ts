export interface TagPermissions {
  ver_itens: boolean;
  pedir_emprestimos: boolean;
  ver_notificacoes: boolean;
  enviar_comunicados?: boolean;
  manipular_estoque: boolean;
  gerar_relatorios: boolean;
  consultar_dashboard_operacional?: boolean;
  consultar_atrasos: boolean;
  aprovar_emprestimos: boolean;
  gerenciar_calendario: boolean;
  gerenciar_usuarios: boolean;
  gerenciar_acessos: boolean;
  gerenciar_categorias: boolean;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  description: string;
  permissions: TagPermissions;
  userCount?: number;
}

export interface Category {
  id: string;
  name: string;
  createdAt: string;
  /** Quantidade de itens do estoque vinculados a esta categoria (mock) */
  linkedItemsCount?: number;
}

export interface UserPermissionOverride {
  userId: string;
  tagId: string;
  customOverrides: Partial<TagPermissions>;
}
