export const FILIAIS = ['Santo Disco', 'Spazio', 'BSide'] as const
export type LancamentoFiliais = (typeof FILIAIS)[number]

export const TIPOS_LANCAMENTO = ['Credito', 'Debito'] as const
export type TipoLancamento = (typeof TIPOS_LANCAMENTO)[number]

export const NATUREZAS_LANCAMENTO = ['Debito', 'Credito'] as const
export type NaturezaLancamento = (typeof NATUREZAS_LANCAMENTO)[number]

export const TIPOS_ORIGEM_LANCAMENTO = ['lancamento', 'ajuste_liquidacao'] as const
export type TipoOrigemLancamento = (typeof TIPOS_ORIGEM_LANCAMENTO)[number]

export interface Lancamento {
  id: string
  data: string
  conta: string
  conta_nome?: string
  conta_codigo?: number
  conta_caminho?: string
  filial: LancamentoFiliais
  valor: number
  tipo: TipoLancamento
  natureza?: NaturezaLancamento
  descricao: string
  documento?: string
  conciliado: boolean
  conciliado_mov_id?: string | null
  compromisso_id?: string
  created_at: string
  updated_at: string
  vencimento?: string
  data_competencia?: string | null
  tipo_mov?: string
  favorecido?: string | { id?: string; nome?: string; [key: string]: unknown }
  favorecido_nome?: string
  conta_pagamento?: string | { id?: string; nome?: string; [key: string]: unknown }
  conta_pagamento_nome?: string
  unidade_medida?: string
  qtd?: number
  peso_total?: number
  valor_unit?: number
  valor_peso_kg?: number
  destino?: string
  transf_mogo?: string
  mogo_erro_motivo?: string
  nf_assinada?: boolean
  conferente_id?: string
  lote_id?: string
  modalidade?: string
  recorrencia?: 'Nao se repete' | 'Mais de uma vez' | 'Sempre'
  num_parcelas?: number
  parcela_atual?: number
  peso_por_parcela?: boolean
  tipo_pgto?: string
  chave_acesso?: string | null
  recorrencia_id?: string | null
  ativo?: boolean
  validado?: boolean
  liquidado?: boolean
  aguardando_aprovacao?: boolean
  origem_importacao?: string
  data_liquidacao?: string | null
  conta_liquidacao?: string | { id?: string; nome?: string; [key: string]: unknown }
  conta_liquidacao_nome?: string
  valor_liquidacao?: number | null
  multa?: number | null
  juros?: number | null
  outras_taxas?: number | null
  desconto?: number | null
  liquidacao_id?: string | null
  tipo_origem?: TipoOrigemLancamento
  obs_liquidacao?: string | null
  print?: File | string | null
  sku?: string | null
  produto?: string | null
  editado?: boolean
  /** Rascunho de NF-e conferido e salvo pelo dono. Alimenta o badge azul
   *  "Editado" na lista. NÃO confundir com `editado`, que só marca alteração
   *  real de um registro já existente (Fábio, 14/12/2026). */
  conferido?: boolean
  is_rateio_master?: boolean
  origem_rateio?: string | null
  encerrada_em?: string | null
  expand?: Record<string, any>
}

export interface LancamentoCreate {
  data: string
  conta: string
  filial: LancamentoFiliais | string
  valor: number
  tipo: TipoLancamento | string
  natureza?: NaturezaLancamento | string
  descricao: string
  documento?: string
  conciliado?: boolean
  conciliado_mov_id?: string | null
  compromisso_id?: string
  vencimento?: string | null
  data_competencia?: string | null
  tipo_mov?: string | null
  favorecido?: string | null
  conta_pagamento?: string | null
  unidade_medida?: string | null
  qtd?: number | null
  peso_total?: number | null
  valor_unit?: number | null
  valor_peso_kg?: number | null
  destino?: string | null
  transf_mogo?: string | null
  mogo_erro_motivo?: string | null
  nf_assinada?: boolean
  conferente_id?: string | null
  lote_id?: string | null
  modalidade?: string | null
  recorrencia?: 'Nao se repete' | 'Mais de uma vez' | 'Sempre' | null
  num_parcelas?: number | null
  parcela_atual?: number | null
  tipo_pgto?: string | null
  chave_acesso?: string | null
  recorrencia_id?: string | null
  ativo?: boolean
  validado?: boolean
  liquidado?: boolean
  aguardando_aprovacao?: boolean
  origem_importacao?: string
  data_liquidacao?: string | null
  conta_liquidacao?: string | null
  valor_liquidacao?: number | null
  multa?: number | null
  juros?: number | null
  outras_taxas?: number | null
  desconto?: number | null
  liquidacao_id?: string | null
  tipo_origem?: TipoOrigemLancamento | string | null
  obs_liquidacao?: string | null
  print?: File | string | null
  sku?: string | null
  produto?: string | null
  codigo_xml?: string | null
  descricao_xml?: string | null
  editado?: boolean
  /** Rascunho de NF-e conferido e salvo pelo dono (ver `Lancamento.conferido`). */
  conferido?: boolean
  is_rateio_master?: boolean
  origem_rateio?: string | null
  encerrada_em?: string | null
  peso_por_parcela?: boolean
}

export type LancamentoUpdate = Partial<LancamentoCreate>

export interface LancamentoFilters {
  incluir_transferencias?: boolean
  somente_ativos?: boolean
  somente_inativos?: boolean
  incluir_todas_vendas?: boolean
  incluir_dre_vendas?: boolean
  somente_dre_vendas?: boolean
  data_de?: string
  data_ate?: string
  vencimento_de?: string
  vencimento_ate?: string
  data_pgto_de?: string
  data_pgto_ate?: string
  data_liquidacao_de?: string
  data_liquidacao_ate?: string
  conta?: string | null
  item?: string | null
  recorrente?: 'Todos' | 'Sim' | 'Nao' | null
  parcelado?: 'Todos' | 'Sim' | 'Nao' | null
  rateio?: 'Todos' | 'Rateio' | 'Nao rateio' | null
  filial?: string
  tipo?: string
  conciliado?: boolean
  liquidado?: boolean | 'Todos' | 'Liquidados' | 'Pendentes' | 'A Vencer D30' | 'Vencidos D30'
  conta_liquidacao?: string
  validado?: 'Todos' | 'Validados' | 'Pendentes'
  aguardando_aprovacao?: boolean | 'Todos' | 'Aguardando' | 'Aprovados' | null
  origem_importacao?: string
  busca?: string
  favorecido?: string
  fornecedor?: string
  fornecedor_id?: string
  conta_pagamento?: string
  tipo_mov?: string
  tipo_pgto?: string
  transf_mogo?: string
  sort?: string
}
