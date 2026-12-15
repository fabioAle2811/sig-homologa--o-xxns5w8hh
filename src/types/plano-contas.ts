import type { RecordModel } from 'pocketbase'

/* ===== Classificação (galho) — contas Analíticas N4 ===== */
export type PlanoContaGalho = 'insumo' | 'produto' | 'conta_contabil' | ''

export const GALHO_OPCOES: { valor: Exclude<PlanoContaGalho, ''>; rotulo: string }[] = [
  { valor: 'insumo', rotulo: 'Insumo' },
  { valor: 'produto', rotulo: 'Produto' },
  { valor: 'conta_contabil', rotulo: 'Conta Contábil' },
]

/** Labels dos switches da seção Classificação (mesmos em criar e editar) */
export const GALHO_SWITCHES: {
  campo:
    | 'destinado_venda'
    | 'participa_ft'
    | 'controla_estoque'
    | 'apura_custo_medio'
    | 'habilita_lancamentos'
  rotulo: string
  descricao: string
}[] = [
  {
    campo: 'destinado_venda',
    rotulo: 'Destinado a venda',
    descricao: 'Item vendido diretamente ao cliente no caixa ou delivery',
  },
  {
    campo: 'participa_ft',
    rotulo: 'Participa de ficha técnica',
    descricao: 'Entra como ingrediente nas fichas técnicas de preparações',
  },
  {
    campo: 'controla_estoque',
    rotulo: 'Controla estoque',
    descricao: 'Possui saldo de estoque controlado por movimentações',
  },
  {
    campo: 'apura_custo_medio',
    rotulo: 'Apura custo médio',
    descricao: 'Custo médio calculado a partir das compras do item',
  },
  {
    campo: 'habilita_lancamentos',
    rotulo: 'Habilitar para lançamentos',
    descricao: 'Permitir que esta conta seja escolhida ao registrar novos lançamentos.',
  },
]

/** Texto do tooltip dos switches desabilitados (mesmo padrão disabled-with-tooltip do projeto) */
export const GALHO_TOOLTIP_DESABILITADO = 'Esta opção não se aplica ao galho selecionado'

export interface PlanoContasItem extends RecordModel {
  id: string
  chave_contabil: number
  chave_nome: string
  codigo: number
  nome: string
  nivel: number
  tipo: string
  natureza: string
  grupo: string
  conta_pai_codigo: number | null
  conta_pai_nome: string | null
  conta_pai: string | null
  ordem: number
  ativo: boolean
  habilita_compromissos?: boolean
  habilita_recorrencia?: boolean
  habilita_recorrencia_detalhe?: string | null
  unidade_padrao?: string | null
  origem_tipo?: 'produto' | 'insumo' | 'manual' | string | null
  origem_id?: string | null
  comportamento_item?: ComportamentoItem | null
  comportamento_detalhe?: string | null
  galho?: PlanoContaGalho | null
  destinado_venda?: boolean
  participa_ft?: boolean
  controla_estoque?: boolean
  apura_custo_medio?: boolean
  habilita_lancamentos?: boolean
  caixa_diario?: boolean
  created: string
  updated: string
}

export type ComportamentoItem =
  | 'insumo_estoque'
  | 'produto_venda'
  | 'produto_preparado'
  | 'produto_revenda'
  | 'sem_item'

export const COMPORTAMENTO_ITEM_OPCOES: {
  valor: ComportamentoItem
  rotulo: string
}[] = [
  { valor: 'insumo_estoque', rotulo: 'Insumo com estoque' },
  { valor: 'produto_venda', rotulo: 'Produto de venda' },
  { valor: 'produto_preparado', rotulo: 'Produto preparado com ficha' },
  { valor: 'produto_revenda', rotulo: 'Produto de revenda' },
  { valor: 'sem_item', rotulo: 'Sem item vinculado' },
]

/**
 * Mapeamento canônico Comportamento -> Galho
 * - 'insumo_estoque' -> 'insumo'
 * - 'produto_venda' -> 'produto'
 * - 'produto_preparado' -> 'produto'
 * - 'produto_revenda' -> 'produto'   (comprado para vender; é PRODUTO, não SKU)
 * - 'sem_item' -> 'conta_contabil'
 */
export const GALHO_POR_COMPORTAMENTO: Record<ComportamentoItem, Exclude<PlanoContaGalho, ''>> = {
  insumo_estoque: 'insumo',
  produto_venda: 'produto',
  produto_preparado: 'produto',
  produto_revenda: 'produto',
  sem_item: 'conta_contabil',
}

/**
 * MATRIZ do Tronco — a MESMA que o servidor aplica em `plano_tronco_guard.js`.
 *
 * Regra (Fábio 11/11/2026): o servidor NORMALIZA estes indicadores; a tela
 * apenas reflete. Por isso cada switch tem três estados possíveis:
 *   true / false  → GOVERN, a tela desabilita o switch e mostra o valor
 *   null          → LIVRE, o operador decide
 *
 * Fonte única: se esta tabela divergir do guard, o guard ganha — mas a tela
 * passa a mentir. Elas têm de andar juntas.
 */
export const MATRIZ_TRONCO: Record<
  ComportamentoItem,
  {
    galho: Exclude<PlanoContaGalho, ''>
    destinado_venda: boolean | null
    participa_ft: boolean | null
    controla_estoque: boolean | null
    apura_custo_medio: boolean | null
    habilita_lancamentos: boolean | null
  }
> = {
  insumo_estoque: {
    galho: 'insumo',
    destinado_venda: false,
    participa_ft: null,
    controla_estoque: true,
    apura_custo_medio: true,
    habilita_lancamentos: true,
  },
  // PARTICIPA_FT LIVRE (Fábio, 08/12/2026).
  // Antes era `true` fixo e o guard INVENTAVA o valor em 131 contas: medido na
  // base, ZERO das 131 são usadas como componente de ficha. Valor travado que
  // ninguém usa é dado falso — e ainda bloqueia o caso legítimo do COMBO (item
  // de venda que vira ingrediente de outro item).
  // `null` = LIVRE, como já é em produto_preparado. Default da tela: false.
  produto_venda: {
    galho: 'produto',
    destinado_venda: true,
    participa_ft: null,
    controla_estoque: false,
    apura_custo_medio: null,
    habilita_lancamentos: false,
  },
  // PRODUTO PREPARADO COM FICHA (Fábio, 14/11/2026): os três LIVRES.
  // Este comportamento cobre dois casos opostos que a matriz não separa:
  // preparado de VENDA (pizza, prato, sobremesa, gelato) e preparado SEM venda
  // (Caprese, base, molho). E "participa de ficha técnica" idem: o preparado
  // final tem ficha própria mas não entra como ingrediente de outra ficha.
  // DEFAULTS ao criar: destinado_venda=true · controla_estoque=false · participa_ft=false.
  produto_preparado: {
    galho: 'produto',
    destinado_venda: null,
    participa_ft: null,
    controla_estoque: null,
    apura_custo_medio: null,
    habilita_lancamentos: false,
  },
  // PARTICIPA_FT LIVRE (Fábio, 08/12/2026). Mesma lógica do produto_venda:
  // revenda é comprada para VENDER, não para compor — os 5 ativos estavam
  // `true` por imposição da matriz, não por uso. Mas o caso existe (Kit Talher
  // Descartável mora em MPP EMBALAGENS e é embalagem que PODE compor ficha),
  // então o operador decide. Default da tela: false.
  produto_revenda: {
    galho: 'produto',
    destinado_venda: true,
    participa_ft: null,
    controla_estoque: true,
    apura_custo_medio: true,
    habilita_lancamentos: true,
  },
  sem_item: {
    galho: 'conta_contabil',
    destinado_venda: false,
    participa_ft: false,
    controla_estoque: false,
    // 13/11/2026 — era `false` e travava o switch no Plano de Contas.
    // O servidor (plano_tronco_guard.js) sempre teve `null` aqui: `sem_item` NÃO
    // governa o custo médio. Com `false` a tela mentia — mostrava o switch travado
    // e desligado, e o operador não podia marcar Energia/Telefonia.
    // `null` = LIVRE, o operador decide. As duas tabelas voltam a andar juntas.
    apura_custo_medio: null,
    habilita_lancamentos: null,
  },
}

/** Um campo é governado quando a matriz traz true/false (não null). */
export function campoGovernado(
  comportamento: ComportamentoItem | null | undefined,
  campo:
    | 'destinado_venda'
    | 'participa_ft'
    | 'controla_estoque'
    | 'apura_custo_medio'
    | 'habilita_lancamentos',
): boolean | null {
  if (!comportamento) return null
  const linha = MATRIZ_TRONCO[comportamento]
  if (!linha) return null
  return linha[campo]
}

export interface PlanoContasTreeNode extends PlanoContasItem {
  children?: PlanoContasTreeNode[]
}

export interface CreatePlanoContaDTO {
  chave_contabil: number
  chave_nome: string
  codigo: number
  nome: string
  nivel: number
  tipo?: 'Sintetica' | 'Analitica' | string
  natureza: string
  grupo: string
  conta_pai?: string | null
  conta_pai_codigo?: number | null
  conta_pai_nome?: string | null
  ordem?: number
  ativo?: boolean
  unidade_padrao?: string | null
  origem_tipo?: 'produto' | 'insumo' | 'manual' | string | null
  origem_id?: string | null
  comportamento_item?: ComportamentoItem | null
  comportamento_detalhe?: string | null
  galho?: PlanoContaGalho | null
  destinado_venda?: boolean
  participa_ft?: boolean
  controla_estoque?: boolean
  apura_custo_medio?: boolean
  habilita_lancamentos?: boolean
}

export interface UpdatePlanoContaDTO {
  nome?: string
  natureza?: string
  grupo?: string
  ordem?: number
  ativo?: boolean
  habilita_compromissos?: boolean
  habilita_recorrencia?: boolean
  habilita_recorrencia_detalhe?: string | null
  unidade_padrao?: string | null
  origem_tipo?: 'produto' | 'insumo' | 'manual' | string | null
  origem_id?: string | null
  comportamento_item?: ComportamentoItem | null
  comportamento_detalhe?: string | null
  conta_pai?: string | null
  galho?: PlanoContaGalho | null
  destinado_venda?: boolean
  participa_ft?: boolean
  controla_estoque?: boolean
  apura_custo_medio?: boolean
  habilita_lancamentos?: boolean
  caixa_diario?: boolean
}

export interface ChaveContabilOption {
  chave: number
  nome: string
  label: string
}

export const CHAVES_CONTABEIS: ChaveContabilOption[] = [
  { chave: 1000, nome: 'RECEITAS', label: '1000 - Receitas' },
  { chave: 1900, nome: 'RECEITAS NAO OPERACIONAIS', label: '1900 - Receitas Não Operacionais' },
  { chave: 2000, nome: 'DEDUCOES', label: '2000 - Deduções' },
  { chave: 3000, nome: 'CUSTOS VARIAVEIS', label: '3000 - Custos Variáveis' },
  { chave: 4000, nome: 'DESPESAS FIXAS', label: '4000 - Despesas Fixas' },
  { chave: 4900, nome: 'INVESTIMENTO', label: '4900 - Investimento' },
  { chave: 5000, nome: 'ATIVO', label: '5000 - Ativo' },
  { chave: 6000, nome: 'PASSIVO', label: '6000 - Passivo' },
  { chave: 6900, nome: 'DESPESAS', label: '6900 - Despesas Não Operacionais' },
  { chave: 7000, nome: 'PATRIMONIO LIQUIDO', label: '7000 - Patrimônio Líquido' },
  { chave: 9999, nome: 'TRANSITORIA', label: '9999 - Transitória' },
]
