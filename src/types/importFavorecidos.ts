import type { TipoPessoa, TipoFavorecido, DocumentoPadrao, MeioPagamento } from '@/types/inventory'

/**
 * Error returned by the import-batch endpoint for a single record that
 * failed to import. All fields are always present.
 */
export interface BatchError {
  /** 1-based row index inside the request payload (the batch array). */
  rowIndex: number
  /** The CNPJ/CPF value of the record (may be empty string). */
  cnpj: string
  /** Human-readable reason in PT-BR. */
  reason: string
}

/**
 * Response shape of `POST /backend/v1/fornecedores/import-batch`.
 */
export interface ImportBatchResponse {
  totalReceived: number
  created: number
  updated: number
  errors: BatchError[]
}

/**
 * Accumulated results across all batches sent during a single import run.
 */
export interface ImportResults {
  created: number
  updated: number
  errors: BatchError[]
}

/**
 * Maps an F360 source column name (header in the Excel file) to a target
 * field name on the `fornecedores` collection, or to `'__ignore__'` when
 * the column should be skipped during import.
 */
export type ImportMapping = Record<string, string>

/**
 * Status of the import execution.
 */
export type ImportStatus = 'idle' | 'loading' | 'success' | 'error'

/**
 * A single record as it is sent to the import-batch endpoint. Fields match
 * the `fornecedores` collection schema. Only `nome`, `tipo_pessoa` and
 * `tipo_favorecido` are strictly required by the collection.
 */
export interface FavorecidoImportRecord {
  nome: string
  cnpj: string
  razao_social: string
  codigo_externo: string
  contato: string
  contato2?: string
  email: string
  plano_contas_padrao: string
  tipo_pessoa: TipoPessoa
  tipo_favorecido: TipoFavorecido
  documento_padrao: DocumentoPadrao | ''
  meio_pagamento_padrao: string
  planos_contas: string[]
  logradouro: string
  numero: string
  complemento: string
  bairro: string
  cidade: string
  estado: string
  cep: string
  chave_pix: string
  tipo_chave_pix: string
  cod_banco: string
  banco: string
  agencia: string
  digito_agencia: string
  conta: string
  digito: string
  registrado_na_empresa: string
  codigo_do_funcionario: string
  regra_de_rateio: string
  observacao: string
  ativo: boolean
  tempo_entrega_medio: number | null
  categoria_principal: string | null
  inscricao_estadual: string | null
  inscricao_municipal: string | null
}
