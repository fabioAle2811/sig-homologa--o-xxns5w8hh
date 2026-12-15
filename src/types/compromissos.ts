export type TipoCompromisso = 'Licença' | 'Certificado' | 'Contrato' | 'Seguro' | 'Alvará' | 'Outro'

export type StatusCompromisso = 'Vigente' | 'Atenção' | 'Vencido' | 'Renovado' | 'Arquivado'

export interface PlanoContaItem {
  id: string
  codigo: number
  nome: string
  nivel: number
  tipo: string
  natureza: string
  grupo: string
  conta_pai: string | null
  conta_pai_codigo?: number | null
  conta_pai_nome: string | null
  ativo: boolean
  habilita_compromissos: boolean
  origem_tipo?: string | null
  origem_id?: string | null
}

export interface PlanoContaOption {
  id: string
  nome: string
  codigo: number
  nivel: number
  caminho_completo: string
}

export interface CompromissoExpand {
  filial_id?: {
    id: string
    nome: string
    [key: string]: unknown
  }
  responsavel_id?:
    | {
        id: string
        name: string
        [key: string]: unknown
      }
    | Array<{
        id: string
        name: string
        [key: string]: unknown
      }>
  criado_por?: {
    id: string
    name: string
    [key: string]: unknown
  }
  plano_conta_id?: PlanoContaItem & {
    [key: string]: unknown
  }
}

export interface Compromisso {
  id: string
  titulo: string
  tipo: TipoCompromisso
  descricao: string | null
  filial_id: string
  responsavel_id: string[]
  responsaveis?: Array<{ id: string; name: string }>
  plano_conta_id: string | null
  data_emissao: string | null
  data_vencimento: string
  dias_alerta: number
  status: StatusCompromisso
  arquivo: string | null
  documento_tipo: string | null
  documento_numero: string | null
  documento_emissor: string | null
  documento_data_emissao: string | null
  versao: number
  compromisso_anterior_id: string | null
  observacoes: string | null
  criado_por: string | null
  created_at: string
  updated_at: string
  expand?: CompromissoExpand
}

export interface FilialOption {
  id: string
  nome: string
  tipo: string
}

export interface UserOption {
  id: string
  name: string
}

export interface CreateCompromissoInput {
  titulo: string
  tipo: TipoCompromisso
  filial_id: string
  responsavel_id?: string[]
  plano_conta_id?: string | null
  data_emissao?: string | null
  data_vencimento: string
  dias_alerta?: number
  descricao?: string | null
  observacoes?: string | null
  arquivo?: File | null
  documento_tipo?: string | null
  documento_numero?: string | null
  documento_emissor?: string | null
  documento_data_emissao?: string | null
}

export interface UpdateCompromissoInput {
  titulo: string
  tipo: TipoCompromisso
  filial_id: string
  responsavel_id?: string[]
  plano_conta_id?: string | null
  data_emissao?: string | null
  data_vencimento: string
  dias_alerta?: number
  descricao?: string | null
  observacoes?: string | null
  arquivo?: File | null
  manterArquivoExistente?: boolean
  documento_tipo?: string | null
  documento_numero?: string | null
  documento_emissor?: string | null
  documento_data_emissao?: string | null
}

export interface CompromissosFilterParams {
  filial_id?: string | null
  status?: string | null
  search?: string
}

export interface CompromissosListResult {
  items: Compromisso[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

export interface AnalyzeDocumentResponse {
  documento_tipo: string | null
  documento_numero: string | null
  documento_emissor: string | null
  documento_data_emissao: string | null
  data_vencimento: string | null
  titulo_sugerido: string
  tipo_sugerido: string
  descricao_sugerida: string | null
}
