import pb from '@/lib/pocketbase/client'
import Papa from 'papaparse'
import type { ExtratoMovement, ExtratoOrigem } from './extratoParser'

export interface ExtratoImportErrorItem {
  rowIndex: number
  reason: string
}

export interface ExtratoImportBatchResponse {
  totalReceived: number
  created: number
  ignored: number
  errors: ExtratoImportErrorItem[]
}

const TIMEOUT_MS = 28_000

/**
 * Faz download de modelo CSV para importação de extrato bancário
 * com cabeçalhos: data, valor, descricao, num_documento, tipo
 * e uma linha de exemplo.
 */
export function downloadExtratoCSVTemplate(): void {
  const exampleRows = [
    {
      data: '2026-04-01',
      valor: -150.0,
      descricao: 'Pagamento Fornecedor Alimentos Ltda',
      num_documento: 'DOC123456',
      tipo: 'Debito',
    },
    {
      data: '2026-04-02',
      valor: 2500.5,
      descricao: 'Recebimento Vendas Balcao',
      num_documento: 'TED987654',
      tipo: 'Credito',
    },
  ]

  const csv = Papa.unparse(exampleRows, {
    quotes: true,
    delimiter: ',',
    header: true,
  })

  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `modelo_extrato_bancario.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/**
 * Envia lote de movimentos do extrato para a rota do servidor
 * POST /backend/v1/import-extrato via pb.send com timeout de 28s.
 * identificador: BANKID/ACCTID extraídos do cabeçalho OFX — o backend valida
 * a titularidade (número da conta do arquivo × conta selecionada).
 */
export async function sendImportExtrato(
  contaId: string,
  origem: ExtratoOrigem,
  movements: ExtratoMovement[],
  identificador?: { bankId?: string; acctId?: string },
): Promise<ExtratoImportBatchResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)

  try {
    const raw = await pb.send('/backend/v1/import-extrato', {
      method: 'POST',
      body: {
        conta_id: contaId,
        origem,
        movements,
        ofx_identificador: identificador || undefined,
      },
      requestKey: null,
      signal: controller.signal,
    })

    return {
      totalReceived: Number(raw?.totalReceived) || 0,
      created: Number(raw?.created) || 0,
      ignored: Number(raw?.ignored) || 0,
      errors: Array.isArray(raw?.errors) ? raw.errors : [],
    }
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao importar o extrato bancário (28s).')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

/**
 * CSV do Portal iFood (conta virtual): caminho DEDICADO — POST /backend/v1/import/extrato-ifood,
 * a mesma rota do ingest por script (mesmo de-para por categoria, mesma idempotência por hash).
 * O backend resolve a conta iFood Digital pela filial.
 */
export async function sendImportExtratoIfood(
  csvBase64: string,
  filial: string,
): Promise<{ criados: number; duplicados: number; por_categoria: Record<string, number> }> {
  const raw = await pb.send('/backend/v1/import/extrato-ifood', {
    method: 'POST',
    body: { csv_base64: csvBase64, filial },
    requestKey: null,
  })
  return {
    criados: Number(raw?.criados) || 0,
    duplicados: Number(raw?.duplicados) || 0,
    por_categoria: raw?.por_categoria || {},
  }
}
