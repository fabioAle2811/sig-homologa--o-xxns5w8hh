import { obterMensagemErroUnificada } from '@/lib/erro-utils'

/**
 * Helper compartilhado para extrair mensagens de erro em PT-BR a partir de respostas do PocketBase.
 * Delega para obterMensagemErroUnificada.
 */
export function extrairMensagemErro(error: unknown): string {
  return obterMensagemErroUnificada(error)
}
