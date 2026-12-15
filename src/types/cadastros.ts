import type { RecordModel } from 'pocketbase'

export type TipoUnidadeMedida = 'Peso' | 'Volume' | 'Unidade' | 'Comprimento'

export interface UnidadeMedida extends RecordModel {
  sigla: string
  nome?: string
  descricao?: string
  tipo?: TipoUnidadeMedida
  ativo: boolean
}

export type UnidadeMedidaCreateInput = {
  sigla: string
  nome: string
  descricao?: string
  tipo?: TipoUnidadeMedida
  ativo?: boolean
}

export type UnidadeMedidaUpdateInput = Partial<UnidadeMedidaCreateInput>

export interface Grupo extends RecordModel {
  nome: string
  descricao?: string
  ativo: boolean
}

export type GrupoCreateInput = {
  nome: string
  descricao?: string
  ativo?: boolean
}

export type GrupoUpdateInput = Partial<GrupoCreateInput>

export interface Natureza extends RecordModel {
  nome: string
  descricao?: string
  ativo: boolean
}

export type NaturezaCreateInput = {
  nome: string
  descricao?: string
  ativo?: boolean
}

export type NaturezaUpdateInput = Partial<NaturezaCreateInput>

export interface SubNatureza extends RecordModel {
  nome: string
  natureza_id: string
  ativo: boolean
  expand?: {
    natureza_id?: Natureza
  }
}

export type SubNaturezaCreateInput = {
  nome: string
  natureza_id: string
  ativo?: boolean
}

export type SubNaturezaUpdateInput = Partial<SubNaturezaCreateInput>

export interface SubgrupoCadastros extends RecordModel {
  nome: string
  grupo_id?: string
  categoria?: string
  ativo: boolean
  expand?: {
    grupo_id?: Grupo
  }
}

export type SubgrupoCadastrosCreateInput = {
  nome: string
  grupo_id: string
  ativo?: boolean
}

export type SubgrupoCadastrosUpdateInput = Partial<SubgrupoCadastrosCreateInput>

export interface Marca extends RecordModel {
  nome: string
  ativo: boolean
}

export type MarcaCreateInput = {
  nome: string
  ativo?: boolean
}

export type MarcaUpdateInput = Partial<MarcaCreateInput>

export type TipoContaPagamento =
  | 'Conta Corrente'
  | 'Cartao Credito'
  | 'Cartao Debito'
  | 'PIX'
  | 'Dinheiro'
  | 'Conta Poupanca'
  | 'Caixa Dinheiro'
  | 'Conta Aplicacao'

export type ChavePixTipo = 'CPF' | 'CNPJ' | 'Email' | 'Telefone' | 'Aleatoria'

export interface ChavePixItem {
  tipo: ChavePixTipo | string
  chave: string
}

export type IntegracaoBancariaTipo = 'Nenhuma' | 'F360' | 'Mogo'

export interface ContaPagamento extends RecordModel {
  nome: string
  tipo: TipoContaPagamento
  banco?: string
  agencia?: string
  digito?: string
  conta?: string
  limite?: number
  dia_vencimento?: number
  dia_fechamento?: number
  ativo: boolean
  filiais?: string[]
  saldo_inicial?: number
  data_saldo_inicial?: string
  codigo_externo?: string
  titular?: string
  chaves_pix?: ChavePixItem[]
  integracao_bancaria?: IntegracaoBancariaTipo
  padrao?: boolean
}

export type ContaPagamentoCreateInput = {
  nome: string
  tipo: TipoContaPagamento
  banco?: string
  agencia?: string
  digito?: string
  conta?: string
  limite?: number | null
  dia_vencimento?: number | null
  dia_fechamento?: number | null
  ativo?: boolean
  filiais?: string[]
  saldo_inicial?: number | null
  data_saldo_inicial?: string | null
  codigo_externo?: string
  titular?: string
  chaves_pix?: ChavePixItem[]
  integracao_bancaria?: IntegracaoBancariaTipo
  padrao?: boolean
}

export type ContaPagamentoUpdateInput = Partial<ContaPagamentoCreateInput>

export type BandeiraFormaPgto = 'Visa' | 'Mastercard' | 'Elo' | 'Amex' | 'Hipercard' | 'Outros'

export interface FormaPgto extends RecordModel {
  nome: string
  cor: string
  ordem: number
  bandeira?: BandeiraFormaPgto | ''
  dias_fechamento?: number | null
  contas_compativeis?: string[]
  ativo: boolean
  expand?: {
    contas_compativeis?: ContaPagamento[]
  }
}

export type FormaPgtoCreateInput = {
  nome: string
  cor: string
  ordem: number
  bandeira?: BandeiraFormaPgto | ''
  dias_fechamento?: number | null
  contas_compativeis?: string[]
  ativo?: boolean
}

export type FormaPgtoUpdateInput = Partial<FormaPgtoCreateInput>

export interface Conferente extends RecordModel {
  nome: string
  ativo: boolean
  habilitado?: boolean
  fornecedor_id?: string
}

export type ConferenteCreateInput = {
  nome: string
  ativo?: boolean
  habilitado?: boolean
  fornecedor_id?: string
}

export type ConferenteUpdateInput = Partial<ConferenteCreateInput>

export interface TipoLancamentoCadastro extends RecordModel {
  nome: string
  cor?: string
  ordem?: number
  ativo: boolean
}

export type TipoLancamentoCadastroCreateInput = {
  nome: string
  cor?: string
  ordem?: number | null
  ativo?: boolean
}

export type TipoLancamentoCadastroUpdateInput = Partial<TipoLancamentoCadastroCreateInput>

export interface DocumentoPadrao extends RecordModel {
  nome: string
  ativo: boolean
  ordem: number
}

export type DocumentoPadraoCreateInput = {
  nome: string
  ativo?: boolean
  ordem?: number
}

export type DocumentoPadraoUpdateInput = Partial<DocumentoPadraoCreateInput>

export interface Cargo extends RecordModel {
  nome: string
  ativo: boolean
  ordem: number
}

export type CargoCreateInput = {
  nome: string
  ativo?: boolean
  ordem?: number
}

export type CargoUpdateInput = Partial<CargoCreateInput>

export type ClassificacaoCnae =
  | 'Primario'
  | 'Secundario'
  | 'Terciario'
  | 'Quarto'
  | 'Quinto'
  | 'Sexto'
  | 'Outros'

export interface SocioParticipacao {
  nome: string
  percentual: number
}

export interface FilialCnae {
  id: string
  filial: string
  codigo: string
  descricao: string
  classificacao: ClassificacaoCnae
  created: string
  updated: string
}

export type FilialCnaeCreateInput = {
  filial: string
  codigo: string
  descricao: string
  classificacao: ClassificacaoCnae
}

export type FilialCnaeUpdateInput = Partial<FilialCnaeCreateInput>
