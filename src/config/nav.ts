/* ============================================================
   MENU LATERAL — o menu vira DADO, não array dentro do Layout
   (Vivaldi, 11/12/2026 · proposta aprovada pelo Fábio)

   POR QUE ESTE ARQUIVO EXISTE:
   os 31 itens viviam num array dentro de Layout.tsx (14 KB). Cada tela nova
   virava um patch no mesmo arquivo, e o agrupamento não existia. Aqui o menu
   fica declarado por GRUPO, com as abas como filhos — a tela nova é uma linha
   neste arquivo, e o Layout não precisa saber o que é "Financeiro".

   REGRAS QUE VALEM (todas vieram de medição, não de gosto):
   1. Grupo é navegação; módulo é permissão. Relação N:1 — nunca um módulo por
      grupo. O filtro continua sendo por `modulo` do ITEM.
   2. Nenhuma tela é apagada. As 31 continuam a um clique: as que viram aba
      aparecem como filho do item, e a rota antiga segue viva.
   3. Grupo sem item visível não aparece — não existe "em breve" no menu.
   4. Nome de tela que se usa todo dia não muda (Lançamentos, Vendas, DRE,
      Conciliação, Caixa seguem escritos assim).
   5. Item ativo é o de match MAIS LONGO: prefixo ingênuo ativaria Caixa e
      Validação de Caixa ao mesmo tempo. `/` só casa exato.
   ============================================================ */
import type { ElementType } from 'react'
import {
  LayoutDashboard,
  Receipt,
  CreditCard,
  ArrowLeftRight,
  TrendingUp,
  CalendarClock,
  ShoppingBag,
  Users,
  Wallet,
  TableProperties,
  Package,
  ClipboardList,
  Handshake,
  Inbox,
  FolderTree,
  Settings,
  User,
  Plug,
  FileSpreadsheet,
  BookOpen,
} from 'lucide-react'
import type { Modulo } from '@/types/permissoes'

export interface NavScreen {
  title: string
  href: string
  modulo?: Modulo
  adminOnly?: boolean
}

export interface NavItem extends NavScreen {
  icon: ElementType
  /** Telas que viram aba/segunda lente deste item. Continuam rota própria. */
  children?: NavScreen[]
}

export interface NavGroup {
  id: string
  title: string
  items: NavItem[]
}

/* A raiz fica solta, fora de grupo: é o que a Home unificada (Roadmap 5.4)
   vai ocupar quando existir. Não vira item de grupo. */
export const HOME: NavItem = {
  title: 'Visão Geral',
  href: '/',
  icon: LayoutDashboard,
}

export const navGroups: NavGroup[] = [
  {
    id: 'financeiro',
    title: 'Financeiro',
    items: [
      {
        title: 'Lançamentos',
        href: '/lancamentos',
        icon: Receipt,
        modulo: 'financeiro',
      },
      {
        title: 'Faturas',
        href: '/faturas',
        icon: CreditCard,
        modulo: 'financeiro',
      },
      {
        title: 'Conciliação',
        href: '/conciliacao',
        icon: ArrowLeftRight,
        modulo: 'financeiro',
        children: [
          { title: 'Bancária', href: '/conciliacao', modulo: 'financeiro' },
          { title: 'Vendas', href: '/conciliacao-vendas', modulo: 'financeiro' },
        ],
      },
      /* Financial iFood mora AQUI, não em Vendas (Fábio, 11/12/2026):
         é dinheiro de terceiro entrando (repasse do iFood), matéria de
         conciliação — não pedido de cliente. Fica ao lado de Conciliação
         porque a pergunta que ele responde é a mesma: "o que o iFood
         repassou bate com o que foi vendido?". Continua sendo módulo de
         homologação; o grupo é o assunto, não o estágio do projeto. */
      {
        title: 'Financial iFood',
        href: '/ifood-financial',
        icon: Wallet,
        modulo: 'financeiro',
      },
      /* PAGAMENTOS fica ao lado da Conciliação (12/12/2026): a pergunta é a
         mesma — "este dinheiro que saiu do banco quitou quais títulos?".
         Um PIX de R$ 905,00 que quita 3 títulos é UM pagamento, não três. */
      {
        title: 'Pagamentos',
        href: '/pagamentos',
        icon: CreditCard,
        modulo: 'financeiro',
      },
      {
        title: 'DRE',
        href: '/dre',
        icon: TrendingUp,
        modulo: 'financeiro',
        children: [
          { title: 'Resultado', href: '/dre', modulo: 'financeiro' },
          { title: 'Análise de casos', href: '/dre-analise', modulo: 'financeiro' },
        ],
      },
      {
        title: 'Caixa',
        href: '/caixa',
        icon: FileSpreadsheet,
        modulo: 'caixa_diario',
        children: [
          { title: 'Diário', href: '/caixa', modulo: 'caixa_diario' },
          { title: 'Validação', href: '/caixa/validacao', modulo: 'caixa_diario' },
        ],
      },
      {
        title: 'Compromissos',
        href: '/compromissos',
        icon: CalendarClock,
        modulo: 'financeiro',
      },
    ],
  },
  {
    id: 'vendas',
    title: 'Vendas',
    items: [
      {
        title: 'Vendas',
        href: '/vendas',
        icon: ShoppingBag,
        modulo: 'financeiro',
        children: [
          { title: 'Pedidos', href: '/vendas', modulo: 'financeiro' },
          { title: 'Itens vendidos', href: '/itens-vendidos', modulo: 'financeiro' },
          { title: 'Consumo da equipe', href: '/consumo-equipe', modulo: 'consumo_diario' },
        ],
      },
      {
        title: 'Clientes',
        href: '/clientes',
        icon: Users,
        modulo: 'financeiro',
      },
      /* CARDÁPIOS (13/12/2026): o cardápio é uma vista gerada do cadastro.
         Módulo estoque porque lê Produtos/Insumos e o Plano de Contas; a
         escrita (vínculo) exige Admin ou Gestor nas regras da coleção. */
      {
        title: 'Cardápios',
        href: '/cardapios/de-para',
        icon: BookOpen,
        modulo: 'estoque',
        children: [{ title: 'De-Para', href: '/cardapios/de-para', modulo: 'estoque' }],
      },
    ],
  },
  {
    id: 'estoque',
    title: 'Estoque e Compras',
    items: [
      {
        title: 'Insumos',
        href: '/insumos',
        icon: TableProperties,
        modulo: 'estoque',
      },
      {
        title: 'Produtos',
        href: '/produtos',
        icon: Package,
        modulo: 'estoque',
        children: [
          { title: 'Produtos', href: '/produtos', modulo: 'estoque' },
          { title: 'Ficha técnica', href: '/ficha-tecnica', modulo: 'estoque' },
        ],
      },
      {
        title: 'Estoque',
        href: '/estoque-movimentos',
        icon: ArrowLeftRight,
        modulo: 'estoque',
        children: [
          { title: 'Movimentos', href: '/estoque-movimentos', modulo: 'estoque' },
          { title: 'Kardex', href: '/kardex', modulo: 'estoque' },
          { title: 'Fechamento', href: '/estoque/fechamento', modulo: 'estoque' },
        ],
      },
      {
        title: 'Lista de Compras',
        href: '/lista-compras',
        icon: ShoppingBag,
        modulo: 'estoque',
      },
      {
        title: 'Contagem',
        href: '/contagens',
        icon: ClipboardList,
        modulo: 'estoque',
        children: [
          { title: 'Contagens', href: '/contagens', modulo: 'estoque' },
          { title: 'Ambientes', href: '/ambientes', modulo: 'estoque' },
          { title: 'Templates', href: '/templates', modulo: 'estoque' },
        ],
      },
      {
        title: 'De-Para',
        href: '/de-para',
        icon: Handshake,
        modulo: 'estoque',
        children: [
          { title: 'Por fornecedor', href: '/de-para', modulo: 'estoque' },
          { title: 'Pendências', href: '/de-para-pendentes', modulo: 'estoque' },
          { title: 'Vincular itens', href: '/vinculacao-insumos', modulo: 'estoque' },
        ],
      },
      {
        title: 'NF-e',
        href: '/nfe-recebimentos',
        icon: Inbox,
        modulo: 'financeiro',
        children: [
          { title: 'Recebimentos', href: '/nfe-recebimentos', modulo: 'financeiro' },
          { title: 'Fila', href: '/nfe-fila', modulo: 'financeiro' },
        ],
      },
    ],
  },
  {
    id: 'cadastros',
    title: 'Cadastros',
    items: [
      {
        title: 'Favorecidos',
        href: '/fornecedores',
        icon: Users,
        modulo: 'estoque',
      },
      {
        title: 'Plano de Contas',
        href: '/plano-contas',
        icon: FolderTree,
        modulo: 'administracao_central',
      },
      {
        title: 'Cadastros',
        href: '/cadastros',
        icon: Settings,
        modulo: 'estoque',
        children: [
          { title: 'Tabelas de apoio', href: '/cadastros', modulo: 'estoque' },
          { title: 'Grupos', href: '/grupos', modulo: 'estoque' },
          { title: 'Importações', href: '/importar', modulo: 'estoque' },
          { title: 'Erros de importação', href: '/erros-importacao', modulo: 'estoque' },
        ],
      },
    ],
  },
  {
    id: 'governanca',
    title: 'Governança',
    items: [
      {
        title: 'Usuários',
        href: '/usuarios',
        icon: User,
        adminOnly: true,
      },
      {
        title: 'Integrações',
        href: '/f360-integracao',
        icon: Plug,
        modulo: 'financeiro',
        children: [{ title: 'F360', href: '/f360-integracao', modulo: 'financeiro' }],
      },
    ],
  },
]

/** Todas as telas em lista plana — é o que o Ctrl+K consome.
 *  Se o CommandPalette recebesse os grupos, perderia tudo. */
export const allScreens: NavItem[] = [
  HOME,
  ...navGroups.flatMap((g) =>
    g.items.flatMap((item) => [
      item,
      ...(item.children || []).map((c) => ({ ...c, icon: item.icon, children: undefined })),
    ]),
  ),
]

/** Um item/aba está ativo? `/` só casa exato — senão Visão Geral acenderia em tudo. */
export function isActivePath(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(href + '/')
}

/** O href ativo de MAIOR comprimento. Prefixo ingênuo acenderia
 *  Caixa e Validação de Caixa juntos. */
export function findActiveHref(pathname: string): string {
  let best = ''
  for (const s of allScreens) {
    if (isActivePath(pathname, s.href) && s.href.length > best.length) best = s.href
  }
  return best
}

/** Id do grupo que contém o href ativo (para abrir sozinho no deep link). */
export function groupOfHref(href: string): string | null {
  for (const g of navGroups) {
    for (const item of g.items) {
      if (item.href === href) return g.id
      if ((item.children || []).some((c) => c.href === href)) return g.id
    }
  }
  return null
}
