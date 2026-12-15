import { describe, it, expect, vi, beforeEach } from 'vitest'

// Estado compartilhado do fake do PocketBase (hoisted para o vi.mock)
const state = vi.hoisted(() => ({
  rows: [] as Array<Record<string, unknown>>,
  summaryBatchCalls: 0,
}))

vi.mock('@/lib/pocketbase/client', () => {
  const collection = (name: string) => ({
    getList: async (page: number, perPage: number, opts?: { fields?: string }) => {
      if (name === 'lancamentos') {
        // Consulta em lote do resumo usa `fields`; a página visível usa expand
        if (opts?.fields) state.summaryBatchCalls++
        const items = state.rows
        return { page: 1, perPage, totalItems: items.length, totalPages: 1, items }
      }
      return { page: 1, perPage, totalItems: 0, totalPages: 1, items: [] }
    },
    getFullList: async () => [],
    create: async (data: Record<string, unknown>) => data,
    update: async (_id: string, data: Record<string, unknown>) => data,
    delete: async () => true,
  })
  return { default: { collection } }
})

import { listLancamentosPaginated, invalidateSummaryCache } from './lancamentos'

const debitoRow = (id: string, valor: number) => ({
  id,
  data: '2026-10-01 00:00:00.000Z',
  valor,
  tipo: 'Debito',
  natureza: 'Debito',
  tipo_mov: '',
  validado: false,
  is_rateio_master: false,
})

describe('cache do resumo de lançamentos', () => {
  beforeEach(() => {
    state.rows = [debitoRow('a1', 100)]
    state.summaryBatchCalls = 0
    invalidateSummaryCache()
  })

  it('(a) duas leituras consecutivas do mesmo filtro usam o cache, sem segunda consulta', async () => {
    const filters = { favorecido: 'x3osd0gnzxdaosk' }
    const first = await listLancamentosPaginated(filters, 1, 75)
    const callsAfterFirst = state.summaryBatchCalls
    const second = await listLancamentosPaginated(filters, 1, 75)

    expect(callsAfterFirst).toBe(1)
    expect(state.summaryBatchCalls).toBe(1)
    expect(second.summary.totalDebitos).toBe(first.summary.totalDebitos)
  })

  it('(b) após invalidateSummaryCache a próxima leitura consulta o banco de novo', async () => {
    const filters = { favorecido: 'x3osd0gnzxdaosk' }
    await listLancamentosPaginated(filters, 1, 75)
    expect(state.summaryBatchCalls).toBe(1)

    invalidateSummaryCache()
    await listLancamentosPaginated(filters, 1, 75)
    expect(state.summaryBatchCalls).toBe(2)
  })

  it('(c) os totais após invalidação refletem os dados alterados', async () => {
    const filters = { favorecido: 'x3osd0gnzxdaosk' }
    const before = await listLancamentosPaginated(filters, 1, 75)
    expect(before.summary.totalDebitos).toBe(100)

    // Simula uma escrita (ex.: recriação de lote) que adiciona um débito
    state.rows = [debitoRow('a1', 100), debitoRow('b2', 50)]
    invalidateSummaryCache()

    const after = await listLancamentosPaginated(filters, 1, 75)
    expect(after.summary.totalDebitos).toBe(150)
    expect(after.summary.totalDebitos).not.toBe(before.summary.totalDebitos)
  })

  it('invalidateSummaryCache é seguro com cache vazio', () => {
    expect(() => invalidateSummaryCache()).not.toThrow()
    expect(() => invalidateSummaryCache()).not.toThrow()
  })
})
