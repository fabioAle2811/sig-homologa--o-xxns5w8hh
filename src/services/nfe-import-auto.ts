import pb from '@/lib/pocketbase/client'
import { invalidateLancamentosSummaryCache } from './lancamentos'

export interface NfeXmlFileItem {
  name: string
  content: string
}

export interface NfeBatchFileResult {
  fileName: string
  status: 'created' | 'duplicated' | 'error'
  numero_nota?: string
  chave_acesso?: string
  fornecedor?: string
  valor?: number
  data_emissao?: string
  vencimento?: string
  filial?: string
  message: string
  existing_id?: string
  id?: string
}

export interface NfeBatchImportResponse {
  summary: {
    total: number
    created: number
    duplicated: number
    errors: number
  }
  batchId: string
  results: NfeBatchFileResult[]
}

/**
 * Envia um lote de arquivos XML de NF-e para processamento automático no backend.
 * O backend lê cada arquivo, extrai fornecedor, valor total, data de emissão, número da nota e vencimento,
 * realiza deduplicação determinística por número de nota/fornecedor/chave de acesso e cria lançamentos
 * de despesa em modo rascunho com aguardando_aprovacao = true e origem_importacao = "importacao-automatica-nfe".
 */
export async function importNfeBatch(files: NfeXmlFileItem[]): Promise<NfeBatchImportResponse> {
  if (!files || files.length === 0) {
    throw new Error('Nenhum arquivo XML selecionado para importação.')
  }

  const response = await pb.send<NfeBatchImportResponse>('/backend/v1/import/nfe-batch', {
    method: 'POST',
    body: { files },
    requestKey: null,
  })

  invalidateLancamentosSummaryCache()
  return response
}

/**
 * Aprova um lançamento individual da fila de importação automática, tornando-o um lançamento normal.
 */
export async function aprovarLancamento(id: string): Promise<void> {
  await pb.collection('lancamentos').update(
    id,
    {
      aguardando_aprovacao: false,
    },
    { requestKey: null },
  )
  invalidateLancamentosSummaryCache()
}

/**
 * Aprova múltiplos lançamentos da fila em lote.
 */
export async function aprovarLancamentosLote(
  ids: string[],
): Promise<{ sucessos: number; falhas: number }> {
  let sucessos = 0
  let falhas = 0

  await Promise.all(
    ids.map(async (id) => {
      try {
        await pb.collection('lancamentos').update(
          id,
          {
            aguardando_aprovacao: false,
          },
          { requestKey: null },
        )
        sucessos++
      } catch (err) {
        console.error(`[aprovarLancamentosLote] Falha ao aprovar lançamento ${id}:`, err)
        falhas++
      }
    }),
  )

  invalidateLancamentosSummaryCache()
  return { sucessos, falhas }
}

/**
 * Rejeita ou exclui um lançamento rascunho da fila.
 */
export async function rejeitarLancamento(id: string): Promise<void> {
  await pb.collection('lancamentos').delete(id, { requestKey: null })
  invalidateLancamentosSummaryCache()
}
