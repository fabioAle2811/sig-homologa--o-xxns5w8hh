import type { RecordModel } from 'pocketbase'

export interface BranchOption {
  id: string
  nome: string
}

export type CaixaFilial = string

export type CaixaStatus = 'aberto' | 'fechado' | 'cancelado'

export type TipoMovimentacaoCaixa =
  | 'pagamento_freelancer'
  | 'pagamento_servico'
  | 'compra_insumo'
  | 'entrada_pedido'
  | 'outra_entrada'
  | 'suprimento_troco'
  | 'sangria'
  | 'transferencia_conta'

export type StatusMovimentacaoCaixa = 'pendente' | 'aprovado' | 'rejeitado'

export type TipoContagemNotas = 'abertura' | 'fechamento'

export type DenominacaoNota = '2' | '5' | '10' | '20' | '50' | '100' | '200'
export const DENOMINACOES_NOTAS: DenominacaoNota[] = ['2', '5', '10', '20', '50', '100', '200']

export type PerfilCaixa = 'freelancer' | 'funcionario' | 'generico'

export const PERFIL_CAIXA_LABELS: Record<PerfilCaixa, string> = {
  freelancer: 'Freelancer',
  funcionario: 'Funcionário',
  generico: 'Genérico',
}

/** Conta do Plano Gerencial que recebe vale/adiantamento. */
export const CONTA_ADIANTAMENTO = 4800016

export const TIPO_MOVIMENTACAO_LABELS: Record<TipoMovimentacaoCaixa, string> = {
  pagamento_freelancer: 'Adiantamento / vale (pessoa)',
  pagamento_servico: 'Pagamento de serviço',
  compra_insumo: 'Pequena compra / despesa',
  entrada_pedido: 'Entrada de pedido em espécie',
  outra_entrada: 'Suprimento (repique / aporte)',
  suprimento_troco: 'Suprimento de troco',
  sangria: 'Retirada (sangria)',
  transferencia_conta: 'Transferência para conta-corrente',
}

export const TIPO_MOVIMENTACAO_OPTIONS: { value: TipoMovimentacaoCaixa; label: string }[] = [
  { value: 'pagamento_freelancer', label: 'Adiantamento / vale (pessoa)' },
  { value: 'compra_insumo', label: 'Pequena compra / despesa' },
  { value: 'suprimento_troco', label: 'Suprimento (repique / aporte)' },
  { value: 'sangria', label: 'Retirada (sangria)' },
  { value: 'transferencia_conta', label: 'Transferência para conta-corrente' },
  { value: 'pagamento_servico', label: 'Pagamento de serviço' },
]

export const EXPENSE_TYPES: TipoMovimentacaoCaixa[] = [
  'pagamento_freelancer',
  'pagamento_servico',
  'compra_insumo',
  'sangria',
  'transferencia_conta',
]

export const ENTRADA_TYPES: TipoMovimentacaoCaixa[] = [
  'entrada_pedido',
  'outra_entrada',
  'suprimento_troco',
]

export function isExpenseType(tipo: TipoMovimentacaoCaixa): boolean {
  return EXPENSE_TYPES.includes(tipo)
}

export function isEntradaType(tipo: TipoMovimentacaoCaixa): boolean {
  return ENTRADA_TYPES.includes(tipo)
}

/** Conta do plano gerencial habilitada para o Caixa Diário (flag caixa_diario). */
export interface ContaCaixa {
  id: string
  codigo: number
  nome: string
  grupo: string
}

export interface Caixa extends RecordModel {
  filial: string
  filialNome?: string
  data: string
  status: CaixaStatus
  saldo_inicial: number
  operador: string
  observacao?: string
  saldo_contado?: number
  created: string
  updated: string
  expand?: {
    filial?: { id: string; nome: string }
    operador?: { id: string; name: string; email: string }
  }
}

export interface MovimentacaoCaixa extends RecordModel {
  caixa: string
  tipo: TipoMovimentacaoCaixa
  valor: number
  descricao: string
  data: string
  plano_conta?: string
  fornecedor?: string
  conta_pagamento?: string
  codigo_pedido?: string
  status: StatusMovimentacaoCaixa
  criado_por: string
  motivo_rejeicao?: string
  lancamento_id?: string
  perfil_destino?: PerfilCaixa
  created: string
  updated: string
  expand?: {
    caixa?: Caixa
    plano_conta?: { id: string; codigo: number; nome: string; tipo?: string }
    fornecedor?: { id: string; nome: string; perfis?: string[] }
    conta_pagamento?: { id: string; nome: string }
    criado_por?: { id: string; name: string; email: string }
  }
}

export interface ContagemNotaItem {
  denominacao: DenominacaoNota
  quantidade: number
}

export interface ContagemNotaRecord extends RecordModel {
  caixa: string
  tipo: TipoContagemNotas
  denominacao: DenominacaoNota
  quantidade: number
  criado_por: string
  created: string
  updated: string
}

export interface AberturaCaixaInput {
  filial: string
  filialNome?: string
  data: string
  notas: Record<DenominacaoNota, number>
  observacao?: string
}

export interface FechamentoCaixaInput {
  caixaId: string
  notas: Record<DenominacaoNota, number>
  observacao?: string
}

export interface NovaMovimentacaoInput {
  caixa: string
  tipo: TipoMovimentacaoCaixa
  valor: number
  descricao: string
  data: string
  plano_conta?: string
  fornecedor?: string
  conta_pagamento?: string
  codigo_pedido?: string
  perfil_destino?: PerfilCaixa
}

/** Uma venda em dinheiro capturada do PDV — exibida, nao somada. */
export interface VendaDinheiroItem {
  id: string
  numero_pedido: string
  hora: string
  valor: number
  canal: string
  modalidade: string
  cliente: string
}

/**
 * Vendas em dinheiro do ultimo dia aberto.
 * ATENCAO: NAO entram no saldo do caixa. O valor em especie ja esta
 * dentro da contagem de abertura (paliativo ate a API em tempo real).
 */
export interface VendaDinheiroDia {
  data: string
  total: number
  quantidade: number
  itens: VendaDinheiroItem[]
}

export interface CaixaResumoValores {
  saldoInicial: number
  entradas: number
  /** Informativo: vendas em dinheiro de D-1. NAO compoe o saldo. */
  vendasDinheiro: number
  vendasQuantidade: number
  vendasData: string | null
  saidas: number
  saldoEsperado: number
  saldoContado?: number
  divergencia?: number
  divergenciaTipo?: 'sobra' | 'falta' | 'exato'
}
