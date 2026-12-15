import pb from '@/lib/pocketbase/client'
import type { DedupeScanResponse } from '@/types/dedupeClientes'

/**
 * Dispara varredura server-side de cadastros duplicados de clientes.
 * POST /backend/v1/dedupe-clientes/scan com corpo vazio.
 */
export async function dedupeClientScan(): Promise<DedupeScanResponse> {
  return await pb.send<DedupeScanResponse>('/backend/v1/dedupe-clientes/scan', {
    method: 'POST',
    body: {},
  })
}
