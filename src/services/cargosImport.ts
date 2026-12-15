import pb from '@/lib/pocketbase/client'
import Papa from 'papaparse'
import type { Cargo } from '@/types/cadastros'
import { fetchCargos } from '@/services/cargos'

export interface CargoImportRecord {
  id?: string
  nome?: string
  item?: string
  ativo?: boolean | string | number
  ordem?: number | string
  [key: string]: any
}

export interface CargoImportBatchResponse {
  totalReceived: number
  created: number
  updated: number
  errors: Array<{
    rowIndex: number
    nome: string
    reason: string
  }>
}

const TIMEOUT_MS = 28_000

/**
 * Exporta todos os cargos em formato CSV ordenados por ordem, nome,
 * incluindo BOM (\uFEFF) para visualização correta no Excel.
 */
export async function exportCargosCSV(): Promise<void> {
  const cargos: Cargo[] = await fetchCargos()

  const rows = cargos.map((c) => ({
    id: c.id || '',
    nome: c.nome || '',
    ativo: c.ativo ? 'Sim' : 'Não',
    ordem: c.ordem ?? 1,
  }))

  const csv = Papa.unparse(rows, {
    quotes: true,
    delimiter: ',',
    header: true,
  })

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  const dateStr = new Date().toISOString().split('T')[0]
  a.href = url
  a.download = `cargos_template_${dateStr}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Envia lote de cargos para a rota do servidor POST /backend/v1/import-cargos.
 */
export async function importCargosBatch(
  records: CargoImportRecord[],
): Promise<CargoImportBatchResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const raw = await pb.send('/backend/v1/import-cargos', {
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
      throw new Error('Tempo limite excedido ao importar o lote de cargos.')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}
