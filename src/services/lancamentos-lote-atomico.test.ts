import { describe, it, expect, vi, beforeEach } from 'vitest'

const chamadas: Array<{ op: string; args: unknown[] }> = []
const sendMock = vi.fn()

vi.mock('@/lib/pocketbase/client', () => {
  const colecao = {
    update: (...args: unknown[]) => chamadas.push({ op: 'update', args }),
    create: (...args: unknown[]) => chamadas.push({ op: 'create', args }),
    delete: (...args: unknown[]) => chamadas.push({ op: 'delete', args }),
  }
  const pb = { createBatch: () => ({ collection: () => colecao, send: sendMock }) }
  return { default: pb, pb }
})
vi.mock('../lib/pocketbase/client', () => {
  const colecao = {
    update: (...args: unknown[]) => chamadas.push({ op: 'update', args }),
    create: (...args: unknown[]) => chamadas.push({ op: 'create', args }),
    delete: (...args: unknown[]) => chamadas.push({ op: 'delete', args }),
  }
  const pb = { createBatch: () => ({ collection: () => colecao, send: sendMock }) }
  return { default: pb, pb }
})

import { salvarLoteAtomico, montarPayloadCriacao, montarPayloadAtualizacao } from './lancamentos'
import type { LancamentoCreate } from '../types/lancamentos'

const base = {
  data: '2026-12-01',
  conta: 'c1',
  filial: 'f1',
  valor: 10,
  tipo: 'Debito',
  descricao: ' Ovo ',
  conciliado: false,
  sku: 'sku1',
  peso_por_parcela: true,
} as unknown as LancamentoCreate

describe('salvarLoteAtomico', () => {
  beforeEach(() => {
    chamadas.length = 0
    sendMock.mockReset()
  })

  it('manda atualizar, criar e excluir numa única requisição, nessa ordem', async () => {
    sendMock.mockResolvedValue([
      { status: 200, body: { id: 'a1' } },
      { status: 200, body: { id: 'novo1' } },
      { status: 204, body: null },
    ])
    const r = await salvarLoteAtomico({
      atualizar: [{ id: 'a1', dados: { valor: 20 } }],
      criar: [base],
      excluir: ['x1'],
    })
    expect(sendMock).toHaveBeenCalledTimes(1)
    expect(chamadas.map((c) => c.op)).toEqual(['update', 'create', 'delete'])
    expect(r).toEqual({ atualizados: ['a1'], criados: ['novo1'], excluidos: ['x1'] })
  })

  it('usa a mesma whitelist do create e do update unitários', async () => {
    sendMock.mockResolvedValue([{ status: 200, body: { id: 'n' } }])
    await salvarLoteAtomico({ atualizar: [], criar: [base], excluir: [] })
    expect(chamadas[0].args[0]).toEqual(montarPayloadCriacao(base))
    const corpo = chamadas[0].args[0] as Record<string, unknown>
    expect(corpo.descricao).toBe('Ovo')
    expect(corpo.sku).toBe('sku1')
    expect(corpo.peso_por_parcela).toBe(true)
    expect(montarPayloadAtualizacao({ editado: true }).editado).toBe(true)
  })

  it('não faz requisição quando não há nada a gravar', async () => {
    const r = await salvarLoteAtomico({ atualizar: [], criar: [], excluir: [] })
    expect(sendMock).not.toHaveBeenCalled()
    expect(r.criados).toEqual([])
  })

  it('propaga a recusa do servidor sem gravar nada (transação única)', async () => {
    sendMock.mockRejectedValue(new Error('recusado'))
    await expect(
      salvarLoteAtomico({ atualizar: [], criar: [base], excluir: ['x'] }),
    ).rejects.toThrow('recusado')
  })
})
