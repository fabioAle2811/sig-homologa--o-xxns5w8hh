import type { RecordModel } from 'pocketbase'

export type Natureza = 'Insumo' | 'Produção' | 'Venda'
export type SubNatureza =
  | 'Matéria-prima'
  | 'Consumo interno'
  | 'Intermediário'
  | 'Acabado'
  | 'Revenda'
  | 'Produzido'
export type Destino = 'Santo Disco' | 'Spazio Santo Disco' | 'Ambas' | 'BSide'

export interface SKUExpand {
  natureza?: { id: string; nome: string }
  sub_natureza?: { id: string; nome: string }
  marca?: { id: string; nome: string }
  item_pai?: SKU
  fornecedor?: Fornecedor[]
}

export interface SKU extends RecordModel {
  cod_chave: number
  chave: string
  cod_grupo: number
  grupo: string
  codigo: number
  item: string
  created: string
  updated: string
  subgrupo: string
  unidade_compra: string
  unidade_consumo: string
  unidade_contagem: string
  marca: string
  natureza: string
  sub_natureza?: string
  item_pai?: string
  fator_derivacao?: number
  destino: string[] | string
  fator_conversao_compra: number
  fator_correcao: number
  fator_conversao_estoque: number
  fator_transformacao: number
  estoque_atual?: number | null
  estoque_minimo: number
  custo: number
  custo_fallback?: boolean
  ativo: boolean
  conta_estoque?: boolean
  fornecedor: string[]
  observacoes?: string
  venda_canais?: { canal_id: string; habilitado: boolean; preco: number }[]
  expand?: SKUExpand
}

export type TipoPessoa = 'PF' | 'PJ'
export type TipoFavorecido = 'Fornecedor' | 'Cliente' | 'Ambos'
export type DocumentoPadrao = 'Nota Fiscal' | 'Recibo' | 'RPA' | 'Fatura' | 'Holerite'
export type MeioPagamento =
  | 'PIX'
  | 'Boleto'
  | 'Cartão de Crédito/Débito'
  | 'Transferência'
  | 'Dinheiro'

export type TipoChavePix = 'CPF' | 'CNPJ' | 'Email' | 'Telefone' | 'Aleatória'

export interface Fornecedor extends RecordModel {
  nome: string
  cnpj: string
  tempo_entrega_medio: number | null
  categoria_principal: string
  contato: string
  contato2?: string | null
  ativo: boolean
  created: string
  updated: string
  razao_social: string
  codigo_externo: string
  indicador_ie?: string
  inscricao_estadual: string
  inscricao_municipal: string
  inscricao_suframa?: string
  email: string
  plano_contas_padrao: string
  tipo_pessoa: TipoPessoa
  tipo_favorecido: TipoFavorecido
  documento_padrao: DocumentoPadrao | ''
  meio_pagamento_padrao: string | null
  planos_contas: string[]
  // Endereço
  logradouro?: string
  numero?: string
  complemento?: string
  bairro?: string
  cidade?: string
  estado?: string
  cep?: string
  // Dados Financeiros
  chave_pix?: string
  tipo_chave_pix?: TipoChavePix | ''
  cod_banco?: string
  banco?: string
  agencia?: string
  digito_agencia?: string
  conta?: string
  digito?: string
  // Folha de Pagamento
  registrado_na_empresa?: string
  codigo_do_funcionario?: string
  regra_de_rateio?: string
  // Observação
  observacao?: string
}

export interface Grupo extends RecordModel {
  cod_chave: number
  chave: string
  cod_grupo: number
  grupo: string
  itens_de: number
  itens_ate: number
  limite_itens: number
  created: string
  updated: string
}

export interface SKUFilters {
  search?: string
  grupo?: string
  chave?: string
  subNatureza?: string
  page?: number
  perPage?: number
  sortField?: keyof SKU | 'cod_chave' | 'chave' | 'cod_grupo' | 'grupo' | 'codigo' | 'item'
  sortOrder?: 'asc' | 'desc'
}

export interface SKUListResult {
  items: SKU[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

export interface DashboardStats {
  totalInsumos: number
  totalGrupos: number
  custosVariaveisCount: number
  despesasFixasCount: number
  groupCounts: { grupo: string; count: number; cod_chave: number }[]
}

export interface GrupoWithCount extends Grupo {
  itemCount: number
}

/* ===== Catálogos (/catalogos) ===== */

export type TipoFilial = 'Pizzaria' | 'Restaurante' | 'Bar' | 'Misto'
export type StatusFilial = 'Ativa' | 'Rascunho' | 'Inativa'

export type ClassificacaoCnae =
  | 'Primario'
  | 'Secundario'
  | 'Terciario'
  | 'Quarto'
  | 'Quinto'
  | 'Sexto'
  | 'Outros'

export interface FilialCnae {
  id: string
  filial: string
  codigo: string
  descricao: string
  classificacao: ClassificacaoCnae
  created: string
  updated: string
}

export interface Filial extends RecordModel {
  nome: string
  tipo: TipoFilial
  ativa: boolean
  /** true = só gestão administrativa, sem estoque (ex.: Matriz GSD). Não abre contagem. */
  sem_estoque_proprio?: boolean
  /** Ponte para o campo legado contagens.unidade (texto). Nunca comparar nome de filial. */
  unidade_legado?: string
  razao_social: string
  cnpj: string
  cor_identificacao?: string
  conta_padrao?: string
  nome_fantasia?: string
  inscricao_estadual?: string
  inscricao_municipal?: string
  data_fundacao?: string
  endereco_logradouro?: string
  endereco_numero?: string
  endereco_complemento?: string
  endereco_bairro?: string
  endereco_cidade?: string
  endereco_uf?: string
  endereco_cep?: string
  telefone?: string
  telefone_fixo?: string
  celular?: string
  whatsapp?: string
  email?: string
  website?: string
  logo?: string
  observacoes?: string
  grupo_economico?: string
  filial_pai?: string
  status?: StatusFilial
  instagram?: string
  facebook?: string
  formatos_atendimento?: string[]
  regime_tributario?: string
  participacao_societaria?: { nome: string; percentual: number }[] | null
  created: string
  updated: string
  expand?: {
    filial_pai?: Filial
    conta_padrao?: RecordModel
  }
}

export interface UnidadeMedida extends RecordModel {
  sigla: string
  descricao: string
  ativo: boolean
  created: string
  updated: string
}

export interface Categoria extends RecordModel {
  nome: string
  ativo: boolean
  created: string
  updated: string
}

export interface Subgrupo extends RecordModel {
  nome: string
  categoria: string
  ativo: boolean
  created: string
  updated: string
  expand?: { categoria?: Categoria }
}

export interface CategoriaWithCount extends Categoria {
  subgrupoCount: number
}

export type ImportErroTipo = 'skus' | 'grupos'
export type ImportErroStatus = 'pendente' | 'corrigido' | 'descartado'

export interface ImportErro extends RecordModel {
  tipo: ImportErroTipo
  motivo: string
  linha: number
  arquivo: string
  dados: Record<string, any>
  status: ImportErroStatus
  created: string
  updated: string
}
