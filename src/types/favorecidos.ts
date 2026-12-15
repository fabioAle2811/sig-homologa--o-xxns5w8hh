import type { RecordModel } from 'pocketbase'

/**
 * Tipo de dados de um favorecido (registro da collection `fornecedores`).
 * Representa a fonte unificada de fornecedores, clientes e funcionários.
 * NUNCA use `any` — todos os campos são tipados explicitamente.
 */
import type { TipoFavorecido } from '@/types/tiposFavorecido'

export interface Favorecido extends RecordModel {
  id: string
  nome: string
  tipo_pessoa: string
  cnpj: string | null
  razao_social: string | null
  email: string | null
  isFornecedor: boolean
  isCliente: boolean
  isFuncionario: boolean
  tipos?: string[] | null
  tiposExpanded?: TipoFavorecido[]
  perfis: string[] | string | null
  perfis_display: string
  categoria_principal: string | null
  prazo_pagamento: number | null
  tempo_entrega_medio: number | null
  codigo_externo: string | null
  limite_credito: number | null
  cargo: string | null
  data_admissao: string | null
  salario_base: number | null
  tipo_vinculo: string | null
  contato: string | null
  contato2?: string | null
  logradouro: string | null
  numero: string | null
  complemento: string | null
  bairro: string | null
  cidade: string | null
  estado: string | null
  cep: string | null
  chave_pix: string | null
  tipo_chave_pix: string | null
  cod_banco: string | null
  banco: string | null
  agencia: string | null
  digito_agencia: string | null
  conta: string | null
  digito: string | null
  documento_padrao: string | null
  meio_pagamento_padrao: string | null
  plano_contas_padrao: string | null
  planos_contas?: string[] | null
  observacao: string | null
  /** Flag de gestão: aparece (ou não) no Caixa Diário. */
  caixa_diario?: boolean
  origem_cadastro?: 'manual' | 'sistema' | string | null
  ativo: boolean
  created: string
  updated: string
  expand?: {
    perfis?: TipoFavorecido[] | TipoFavorecido
    tipos?: TipoFavorecido[] | TipoFavorecido
    [key: string]: unknown
  }
}

/** Filtro de perfil aplicado à lista de favorecidos: 'todos', array de IDs/chaves selecionadas, ou string única. */
export type ProfileFilter = 'todos' | string[] | string

/** Filtro de status de ativação aplicado à lista de favorecidos. */
export type FavorecidoStatusFilter = 'Todos' | 'Ativos' | 'Inativos'

/** Payload de criação de um favorecido. */
export interface FavorecidoCreateInput {
  nome: string
  tipo_pessoa: string
  cnpj?: string
  razao_social?: string
  email?: string
  contato?: string
  contato2?: string | null
  tipos?: string[]
  perfis?: string[]
  isFornecedor?: boolean
  isCliente?: boolean
  isFuncionario?: boolean
  categoria_principal?: string
  prazo_pagamento?: number | null
  tempo_entrega_medio?: number | null
  codigo_externo?: string
  limite_credito?: number | null
  cargo?: string
  data_admissao?: string
  salario_base?: number | null
  tipo_vinculo?: string
  logradouro?: string
  numero?: string
  complemento?: string
  bairro?: string
  cidade?: string
  estado?: string
  cep?: string
  chave_pix?: string
  tipo_chave_pix?: string
  cod_banco?: string
  banco?: string
  agencia?: string
  digito_agencia?: string
  conta?: string
  digito?: string
  documento_padrao?: string
  meio_pagamento_padrao?: string
  plano_contas_padrao?: string
  planos_contas?: string[]
  observacao?: string
  caixa_diario?: boolean
  origem_cadastro?: string
  ativo?: boolean
}

export type FavorecidoUpdateInput = Partial<FavorecidoCreateInput>
