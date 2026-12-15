import { ClientResponseError } from 'pocketbase'

export interface FriendlyErrorContext {
  [key: string]: unknown
}

export type FieldErrors = Record<string, string>

export function extractFieldErrors(error: unknown): FieldErrors {
  if (!(error instanceof ClientResponseError)) return {}
  const data = error.response?.data
  if (!data || typeof data !== 'object') return {}
  const errors: FieldErrors = {}
  for (const [field, detail] of Object.entries(data)) {
    if (
      detail &&
      typeof detail === 'object' &&
      'message' in detail &&
      typeof (detail as { message: unknown }).message === 'string'
    ) {
      errors[field] = (detail as { message: string }).message
    }
  }
  return errors
}

import { obterMensagemErroUnificada } from '@/lib/erro-utils'

export function getErrorMessage(error: unknown): string {
  return obterMensagemErroUnificada(error)
}

export const FIELD_LABELS_PT_BR: Record<string, string> = {
  filial: 'Filial',
  email: 'E-mail',
  password: 'Senha',
  passwordConfirm: 'Confirmação de Senha',
  oldPassword: 'Senha Antiga',
  name: 'Nome',
  role: 'Função',
  cnpj: 'CNPJ',
  inscricao_estadual: 'Inscrição Estadual',
  regime_tributario: 'Regime Tributário',
  tipo: 'Tipo',
  natureza: 'Natureza',
  data: 'Data',
  valor: 'Valor',
  favorecido: 'Favorecido',
  conta: 'Conta',
  vencimento: 'Vencimento',
}

export function getFriendlyErrorMessage(
  error: unknown,
  fallback = 'Ocorreu um erro inesperado.',
): string {
  return obterMensagemErroUnificada(error, fallback)
}
