import { describe, it, expect, vi, beforeEach } from 'vitest'
import pb from '@/lib/pocketbase/client'
import { persistContagemItensReorder, reorderArrayWithinGroup } from './contagem-reorder'

describe('reorderArrayWithinGroup', () => {
  const sampleItems = [
    { id: '1', nome: 'Item 1', ordem: 1 },
    { id: '2', nome: 'Item 2', ordem: 2 },
    { id: '3', nome: 'Item 3', ordem: 3 },
    { id: '4', nome: 'Item 4', ordem: 4 },
  ]

  it('moves item downwards correctly', () => {
    // Arrastar item 1 para baixo do item 3
    const result = reorderArrayWithinGroup(sampleItems, '1', '3', 'below')
    expect(result.map((it) => it.id)).toEqual(['2', '3', '1', '4'])
    expect(result.map((it) => it.ordem)).toEqual([1, 2, 3, 4])
  })

  it('moves item upwards correctly', () => {
    // Arrastar item 4 para cima do item 2
    const result = reorderArrayWithinGroup(sampleItems, '4', '2', 'above')
    expect(result.map((it) => it.id)).toEqual(['1', '4', '2', '3'])
    expect(result.map((it) => it.ordem)).toEqual([1, 2, 3, 4])
  })

  it('returns same array if source equals target', () => {
    const result = reorderArrayWithinGroup(sampleItems, '2', '2', 'above')
    expect(result).toEqual(sampleItems)
  })

  it('returns same array if item not found', () => {
    const result = reorderArrayWithinGroup(sampleItems, '999', '2', 'above')
    expect(result).toEqual(sampleItems)
  })
})

describe('persistContagemItensReorder', () => {
  let mockBatchUpdateContagem: ReturnType<typeof vi.fn>
  let mockBatchUpdateTemplate: ReturnType<typeof vi.fn>
  let mockBatchSend: ReturnType<typeof vi.fn>
  let mockCreateBatch: ReturnType<typeof vi.fn>
  let mockGetFullListTemplate: ReturnType<typeof vi.fn>
  let mockGetFullListContagem: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.restoreAllMocks()

    mockBatchUpdateContagem = vi.fn()
    mockBatchUpdateTemplate = vi.fn()
    mockBatchSend = vi.fn().mockResolvedValue([])

    mockCreateBatch = vi.fn(() => ({
      collection: (name: string) => {
        if (name === 'contagem_itens') {
          return { update: mockBatchUpdateContagem }
        }
        if (name === 'template_itens') {
          return { update: mockBatchUpdateTemplate }
        }
        return { update: vi.fn() }
      },
      send: mockBatchSend,
    }))

    // Substituir temporariamente createBatch no pb
    ;(pb as unknown as { createBatch: typeof mockCreateBatch }).createBatch = mockCreateBatch

    mockGetFullListTemplate = vi.fn().mockResolvedValue([])
    mockGetFullListContagem = vi.fn().mockResolvedValue([])

    vi.spyOn(pb, 'collection').mockImplementation((name: string) => {
      if (name === 'template_itens') {
        return {
          getFullList: mockGetFullListTemplate,
        } as unknown as ReturnType<typeof pb.collection>
      }
      if (name === 'contagem_itens') {
        return {
          getFullList: mockGetFullListContagem,
        } as unknown as ReturnType<typeof pb.collection>
      }
      return {} as unknown as ReturnType<typeof pb.collection>
    })
  })

  it('does nothing when orderedItens is empty', async () => {
    await persistContagemItensReorder({
      contagemId: 'c1',
      orderedItens: [],
    })

    expect(mockCreateBatch).not.toHaveBeenCalled()
    expect(mockBatchSend).not.toHaveBeenCalled()
  })

  it('does not send batch when no items changed position (ordemAnterior provided)', async () => {
    await persistContagemItensReorder({
      contagemId: 'c1',
      orderedItens: [
        { id: 'item1', ordem: 1, ordemAnterior: 1, skuId: 'sku1' },
        { id: 'item2', ordem: 2, ordemAnterior: 2, skuId: 'sku2' },
        { id: 'item3', ordem: 3, ordemAnterior: 3, skuId: 'sku3' },
      ],
    })

    expect(mockCreateBatch).not.toHaveBeenCalled()
    expect(mockBatchSend).not.toHaveBeenCalled()
  })

  it('includes ONLY items that changed position in the batch', async () => {
    // De 4 itens, apenas item 2 e item 3 trocaram de ordem
    await persistContagemItensReorder({
      contagemId: 'c1',
      orderedItens: [
        { id: 'item1', ordem: 1, ordemAnterior: 1, skuId: 'sku1' },
        { id: 'item2', ordem: 3, ordemAnterior: 2, skuId: 'sku2' }, // mudou
        { id: 'item3', ordem: 2, ordemAnterior: 3, skuId: 'sku3' }, // mudou
        { id: 'item4', ordem: 4, ordemAnterior: 4, skuId: 'sku4' },
      ],
    })

    expect(mockCreateBatch).toHaveBeenCalledTimes(1)
    expect(mockBatchUpdateContagem).toHaveBeenCalledTimes(2)
    expect(mockBatchUpdateContagem).toHaveBeenCalledWith('item2', { ordem: 3 })
    expect(mockBatchUpdateContagem).toHaveBeenCalledWith('item3', { ordem: 2 })
    expect(mockBatchSend).toHaveBeenCalledTimes(1)
  })

  it('includes both contagem_itens and template_itens in the SAME batch', async () => {
    mockGetFullListTemplate.mockResolvedValueOnce([
      { id: 't1', skuId: 'sku2', ambienteId: 'ambA', ordem: 2 }, // precisa mudar para 3
      { id: 't2', skuId: 'sku1', ambienteId: 'ambA', ordem: 1 }, // continua 1
    ])

    await persistContagemItensReorder({
      contagemId: 'c1',
      templateId: 'tmpl1',
      orderedItens: [
        { id: 'ci1', ordem: 1, ordemAnterior: 1, skuId: 'sku1', ambienteId: 'ambA' },
        { id: 'ci2', ordem: 3, ordemAnterior: 2, skuId: 'sku2', ambienteId: 'ambA' }, // mudou
      ],
    })

    expect(mockCreateBatch).toHaveBeenCalledTimes(1)
    // 1 contagem_item atualizado
    expect(mockBatchUpdateContagem).toHaveBeenCalledTimes(1)
    expect(mockBatchUpdateContagem).toHaveBeenCalledWith('ci2', { ordem: 3 })
    // 1 template_item atualizado no mesmo batch
    expect(mockBatchUpdateTemplate).toHaveBeenCalledTimes(1)
    expect(mockBatchUpdateTemplate).toHaveBeenCalledWith('t1', { ordem: 3 })
    // batch enviado uma única vez
    expect(mockBatchSend).toHaveBeenCalledTimes(1)
  })

  it('falls back to fetching current orders from DB when ordemAnterior is not provided', async () => {
    mockGetFullListContagem.mockResolvedValueOnce([
      { id: 'ci1', ordem: 1 },
      { id: 'ci2', ordem: 2 },
    ])

    await persistContagemItensReorder({
      contagemId: 'c1',
      orderedItens: [
        { id: 'ci1', ordem: 1 }, // igual
        { id: 'ci2', ordem: 5 }, // mudou de 2 para 5
      ],
    })

    expect(mockGetFullListContagem).toHaveBeenCalledTimes(1)
    expect(mockCreateBatch).toHaveBeenCalledTimes(1)
    expect(mockBatchUpdateContagem).toHaveBeenCalledTimes(1)
    expect(mockBatchUpdateContagem).toHaveBeenCalledWith('ci2', { ordem: 5 })
    expect(mockBatchSend).toHaveBeenCalledTimes(1)
  })
})
