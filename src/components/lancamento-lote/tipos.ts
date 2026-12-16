// tipos — tipos do lançamento em lote (opções, props, linha da grade, cabeçalho)
// (Onda 3a, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento; o LancamentoLote reexporta tudo, então quem importa de lá não muda.
import type { LancamentoFiliais } from '@/types/lancamentos'

export interface ComboboxOption {
  value: string
  label: string
  sublabel?: string
  searchText?: string
  color?: string
  badge?: string
}

export interface LancamentoLoteProps {
  open: boolean
  onClose: () => void
  editLoteId: string | null
  duplicateLoteId?: string | null
  editSeriesId?: string | null
  editSeriesFrom?: string | null
  autoImport?: 'xml' | 'pdf'
  defaultTipoLancamento?: string
  defaultFavorecidoId?: string
  defaultPlanoContaId?: string
  defaultDescricao?: string
  defaultValor?: number
  defaultVencimento?: string
  compromissoId?: string
  onSavedCompromisso?: () => void
}

export interface GridLine {
  id: string
  conta: string // plano_contas_itens id
  /**
   * Item de estoque vinculado à linha (SKU ou Produto).
   *
   * CORREÇÃO 12/11/2026: a linha só carregava `conta` e o vínculo ao item se
   * perdia. Ao escolher a conta, o código buscava o SKU correspondente apenas
   * para pré-preencher Unidade e Qtd — e depois descartava o id. O lançamento
   * era gravado com `conta` correta e `sku` vazio, então o motor de estoque e
   * o Kardex não tinham o que baixar (caso NF 19652 / Caixa de Pizza 35cm).
   */
  sku?: string // skus.id (quando a conta aponta para um insumo)
  produto?: string // produtos.id (quando a conta aponta para um produto)
  favorecido?: string // opcional por linha (fornecedores id)
  qtd: number | string
  unidade_medida: string // unidades_medida id
  peso_total: string // formatted string with 3 decimal places e.g. "1,234" or "1.234,567"
  peso_total_num: number // underlying raw numeric value
  valor_total: string // formatted currency string typed by user e.g. "R$ 1.250,00"
  valor_total_num: number // underlying raw numeric value of $ Total input
  valor_peso_kg_num: number // calculated per-unit/per-kg cost
  /** Razão valor/peso GRAVADA no registro (campo `valor_peso_kg` da base).
   *  Não é o custo calculado da linha: é a chave que identifica o item entre as
   *  parcelas. Dois itens diferentes podem ter a MESMA descrição no mesmo lote
   *  (Giro Sicredi: amortização R$ 4.088,87 e juros R$ 1.706,88) e só esta
   *  razão os separa — o `valor` fatia, porque a última parcela arredonda. */
  valor_peso_kg_gravado?: number
  vencimento: string // ISO date string "yyyy-mm-dd" or empty ""
  vencimento_display: string // formatted display string "dd/mm/aaaa" or empty ""
  vencimento_auto: boolean // true if auto-calculated from credit card cycle
  manualEdited?: boolean // true if user manually edited Data Vcto for this line
  tipo_mov: string // 'Nao Gera XML' | 'Gera XML'
  /** APONTAMENTO DE RH (Fábio, 07/12/2026): a marca é por OCORRÊNCIA, como o
   *  Emitir XML. Só aparece quando o favorecido tem perfil. Aditiva: a linha
   *  continua no financeiro e passa a constar no livro de apontamentos. */
  aponta_folha?: boolean
  destino: string // auto-filled with header Filial on save
  descricao: string // histórico, max 200 chars
  validado?: boolean
  aguardando_aprovacao?: boolean
  origem_importacao?: string
  /** Índice da ocorrência quando a recorrência é "Mais de uma vez".
   *  Casa os itens da MESMA parcela (ex.: amortização + juros): permite
   *  editar/excluir o par junto e travar a parcela já paga. */
  parcelaAtual?: number | null
  /** Total de parcelas da série. */
  numParcelas?: number | null
  /** id do registro de origem na base (null em linha nova). */
  registroId?: string | null
  /** Mapa parcela → id do registro de origem (parcela 1 quando não parcelado). Liga cada
   *  par linha × parcela ao registro que ele substitui na gravação atômica (15/12/2026). */
  registrosPorParcela?: Record<number, string>
  /** true quando a PARCELA (não só a linha) está liquidada — o par trava junto. */
  parcelaLiquidada?: boolean
  ativo?: boolean
  // Metadados do XML para aprendizado de-para (Mudanças 3 e 4)
  codigo_xml?: string
  descricao_xml?: string
  fornecedor_id?: string
  unidade_xml?: string
  conta_aprendida?: boolean
}

export interface HeaderState {
  favorecido: string
  data: string
  data_display: string
  documento: string
  filial: LancamentoFiliais | ''
  natureza: 'Debito' | 'Credito'
  tipo: string
  conta_pagamento: string
  recorrencia: 'Nao se repete' | 'Mais de uma vez' | 'Sempre'
  // Conditional for "Mais de uma vez"
  num_parcelas: string
  primeiro_vencimento: string
  intervalo_dias: string
  // Secondary row
  conciliado: boolean
  nf_assinada: boolean
  conferente_id: string
  codigo_barras: string
  transf_mogo: 'Pendente' | 'Confirmado' | 'Erro'
  aponta_folha?: boolean
  vencimento_lote: string // ISO date string "yyyy-mm-dd"
  vencimento_lote_display: string // "dd/mm/aaaa"
  parcelas_xml?: Array<{
    numero: string
    vencimento: string
    valor: number
  }>
}
