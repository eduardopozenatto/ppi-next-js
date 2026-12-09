import type { TagPermissions } from "@/types/settings";

type Permission = [key: keyof TagPermissions, label: string, description: string];

export const PERMISSION_GROUPS: { title: string; permissions: Permission[] }[] = [
  {
    title: "Uso do laboratório",
    permissions: [
      ["ver_itens", "Consultar catálogo", "Abre a busca e os detalhes dos itens. Quem pode solicitar empréstimos já recebe esse acesso."],
      ["pedir_emprestimos", "Solicitar empréstimos", "Inclui catálogo, carrinho e envio de solicitações."],
      ["ver_notificacoes", "Consultar notificações", "Permite acompanhar e marcar as próprias notificações."],
    ],
  },
  {
    title: "Operação do laboratório",
    permissions: [
      ["aprovar_emprestimos", "Operar empréstimos", "Inclui fila, análise, aprovação, rejeição e devolução."],
      ["enviar_comunicados", "Enviar comunicados", "Permite publicar avisos internos para todos ou para tags selecionadas. Requer acesso a Notificações."],
      ["gerenciar_calendario", "Configurar calendário", "Permite editar horários, eventos, bloqueios e exceções em lote."],
      ["manipular_estoque", "Gerenciar estoque", "Inclui cadastro de itens, fotos, movimentações e quarentena."],
      ["gerenciar_categorias", "Gerenciar categorias", "Permite criar, alterar e excluir categorias do catálogo."],
    ],
  },
  {
    title: "Usuários e acessos",
    permissions: [
      ["gerenciar_usuarios", "Gerenciar usuários", "Permite cadastrar, editar, ativar e excluir contas, além de atribuir tags permitidas."],
      ["gerenciar_acessos", "Gerenciar acessos", "Permite manter tags, atribuí-las e ajustar permissões individuais."],
    ],
  },
  {
    title: "Acompanhamento",
    permissions: [
      ["consultar_dashboard_operacional", "Consultar painel operacional", "Exibe os indicadores da rotina do laboratório."],
      ["gerar_relatorios", "Consultar e exportar relatórios", "Permite analisar os dados do laboratório e exportar os resultados."],
      ["consultar_atrasos", "Consultar estimativas de atraso", "Permite consultar estimativas de atraso por usuário."],
    ],
  },
];

export const DEFAULT_PERMISSIONS: TagPermissions = {
  ver_itens: false, pedir_emprestimos: false, ver_notificacoes: false,
  enviar_comunicados: false,
  manipular_estoque: false, gerar_relatorios: false, consultar_dashboard_operacional: false,
  consultar_atrasos: false, aprovar_emprestimos: false, gerenciar_calendario: false,
  gerenciar_usuarios: false, gerenciar_acessos: false, gerenciar_categorias: false,
};
