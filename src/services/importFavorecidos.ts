import pb from '@/lib/pocketbase/client'
import type { ImportBatchResponse, FavorecidoImportRecord } from '@/types/importFavorecidos'

const ENDPOINT = '/backend/v1/fornecedores/import-batch'
/** Overall operation timeout in milliseconds (28 seconds). */
const TIMEOUT_MS = 28_000

/**
 * Sends a batch of favorecido records to the import endpoint and returns
 * the server response. Aborts the request after 28 seconds.
 *
 * @throws {Error} when the network call fails, times out or returns a
 *   non-2xx status. The caller is responsible for retry/cancel handling.
 */
export async function importFavorecidosBatch(
  records: FavorecidoImportRecord[],
): Promise<ImportBatchResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const raw = await pb.send(ENDPOINT, {
      method: 'POST',
      body: { records },
      requestKey: null,
      signal: controller.signal,
    })

    return {
      totalReceived: Number(raw?.totalReceived) || 0,
      created: Number(raw?.created) || 0,
      updated: Number(raw?.updated) || 0,
      errors: Array.isArray(raw?.errors) ? raw.errors : [],
    }
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao importar o lote.')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
