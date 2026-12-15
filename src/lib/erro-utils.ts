import { FIELD_LABELS_PT_BR } from '@/lib/pocketbase/error-labels'

const MENSAGEM_GENERICA_PT_BR =
  'Não foi possível concluir a operação. Verifique os dados e tente novamente.'

const TECHNICAL_NETWORK_PATTERNS = [
  'failed to fetch',
  'networkerror',
  'network error',
  'the operation was aborted',
  'load failed',
  'timeout has occurred',
]

function isTechnicalNetworkMessage(msg: string): boolean {
  const lower = msg.toLowerCase()
  return TECHNICAL_NETWORK_PATTERNS.some((pattern) => lower.includes(pattern))
}

/**
 * Helper unificado para extração de mensagens de erro amigáveis em PT-BR.
 *
 * Ordem de resolução estrita:
 * 1. Mensagens de validação por campo em err.response.data (formato: "Label: msg; ...")
 * 2. Mensagem raiz em err.response.message
 * 3. Mensagem em err.data.message
 * 4. Mensagem do erro puro (Error.message) se não for mensagem técnica de rede em inglês
 * 5. Fallback se fornecido
 * 6. Mensagem genérica PT-BR padrão
 */
export function obterMensagemErroUnificada(error: unknown, fallback?: string): string {
  if (error && typeof error === 'object') {
    const errObj = error as {
      response?: {
        message?: unknown
        data?: unknown
      }
      data?: {
        message?: unknown
        data?: unknown
      }
      message?: unknown
    }

    // 1. Mensagens por campo em response.data ou data.data
    const responseData =
      (errObj.response?.data && typeof errObj.response.data === 'object'
        ? errObj.response.data
        : undefined) ||
      (errObj.data?.data && typeof errObj.data.data === 'object' ? errObj.data.data : undefined)

    if (responseData) {
      const fieldParts: string[] = []

      for (const [field, detail] of Object.entries(responseData as Record<string, unknown>)) {
        if (!detail) continue

        let msg = ''
        if (typeof detail === 'string') {
          msg = detail.trim()
        } else if (typeof detail === 'object' && detail !== null) {
          const msgProp = (detail as Record<string, unknown>).message
          if (typeof msgProp === 'string') {
            msg = msgProp.trim()
          }
        }

        if (msg) {
          const label = FIELD_LABELS_PT_BR[field] || field
          fieldParts.push(`${label}: ${msg}`)
        }
      }

      if (fieldParts.length > 0) {
        return fieldParts.join('; ')
      }
    }

    // 2. Mensagem raiz no objeto response
    if (typeof errObj.response?.message === 'string' && errObj.response.message.trim() !== '') {
      const respMsg = errObj.response.message.trim()
      if (!isTechnicalNetworkMessage(respMsg)) {
        return respMsg
      }
    }

    // 3. Mensagem no objeto data
    if (typeof errObj.data?.message === 'string' && errObj.data.message.trim() !== '') {
      const dataMsg = errObj.data.message.trim()
      if (!isTechnicalNetworkMessage(dataMsg)) {
        return dataMsg
      }
    }

    // 4. Mensagem de erro simples (Error.message) se não for técnica de rede
    if (typeof errObj.message === 'string' && errObj.message.trim() !== '') {
      const rawMsg = errObj.message.trim()
      if (!isTechnicalNetworkMessage(rawMsg)) {
        return rawMsg
      }
    }
  }

  // 5. Fallback se fornecido e não vazio
  if (fallback && fallback.trim() !== '') {
    return fallback
  }

  // 6. Mensagem genérica PT-BR
  return MENSAGEM_GENERICA_PT_BR
}
