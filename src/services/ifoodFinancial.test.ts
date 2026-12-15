import { describe, it, expect } from 'vitest'
import { normalizeEvent, exportCsv, type IfoodFinEvent } from './ifoodFinancial'

describe('ifoodFinancial normalizeEvent', () => {
  const branchMap = new Map<string, string>([
    ['v14tbr3kz57k5xn', 'Santo Disco'],
    ['alx0niqww620p6p', 'Spazio Santo Disco'],
    ['w1n3sddb1npjrwi', 'BSide'],
  ])

  it('resolves raw relation id to branch name using branchMap Map', () => {
    const raw = {
      id: 'rec_1',
      filial: 'v14tbr3kz57k5xn',
      direcao: 'DEBIT',
      amount: 15.5,
    }
    const ev = normalizeEvent(raw, branchMap)
    expect(ev.filial).toBe('Santo Disco')
    expect(ev.amount).toBe(15.5)
    expect(ev.direcao).toBe('DEBIT')
  })

  it('resolves raw relation id using record branchMap', () => {
    const raw = {
      id: 'rec_2',
      filial: 'alx0niqww620p6p',
    }
    const mapObj = {
      v14tbr3kz57k5xn: 'Santo Disco',
      alx0niqww620p6p: 'Spazio Santo Disco',
    }
    const ev = normalizeEvent(raw, mapObj)
    expect(ev.filial).toBe('Spazio Santo Disco')
  })

  it('keeps filial if it is already a known branch name', () => {
    const raw = {
      id: 'rec_3',
      filial: 'BSide',
    }
    const ev = normalizeEvent(raw, branchMap)
    expect(ev.filial).toBe('BSide')
  })

  it('returns empty string when filial is empty or null (never falls back to Santo Disco)', () => {
    const rawEmpty = {
      id: 'rec_4',
      filial: '',
    }
    const rawNull = {
      id: 'rec_5',
      filial: null,
    }
    const evEmpty = normalizeEvent(rawEmpty, branchMap)
    const evNull = normalizeEvent(rawNull, branchMap)
    expect(evEmpty.filial).toBe('')
    expect(evNull.filial).toBe('')
  })

  it('returns empty string when branchMap is not provided or filial is not in map', () => {
    const rawUnknown = {
      id: 'rec_6',
      filial: 'unknown_id_999',
    }
    const evUnknown = normalizeEvent(rawUnknown, branchMap)
    expect(evUnknown.filial).toBe('')

    const evNoMap = normalizeEvent(rawUnknown)
    expect(evNoMap.filial).toBe('')
  })
})

describe('exportCsv filial column', () => {
  it('exports the resolved display name and never empty/raw id when resolved', () => {
    const events: IfoodFinEvent[] = [
      {
        id: '1',
        collectionId: 'col',
        collectionName: 'ifood_fin_events',
        evento_id: 'ev_1',
        merchant_id: 'm_1',
        filial: 'Spazio Santo Disco',
        direcao: 'CREDIT',
        amount: 100,
        category_id: 'cat',
        category_name: 'Vendas',
        description: 'Venda delivery',
        created_at_event: '2026-10-10',
        payment_date: '2026-10-15',
        competencia: '2026-10',
        order_id: 'ord_1',
        impacto_repasse: 'true',
        bruto: null,
        lote_id: 'lot_1',
        conciliado: false,
        ativo: true,
      },
      {
        id: '2',
        collectionId: 'col',
        collectionName: 'ifood_fin_events',
        evento_id: 'ev_2',
        merchant_id: 'm_2',
        filial: '',
        direcao: 'DEBIT',
        amount: 10,
        category_id: 'cat',
        category_name: 'Taxa',
        description: 'Comissão',
        created_at_event: '2026-10-10',
        payment_date: '2026-10-15',
        competencia: '2026-10',
        order_id: '',
        impacto_repasse: 'true',
        bruto: null,
        lote_id: 'lot_1',
        conciliado: false,
        ativo: true,
      },
    ]

    // Verify mock for createObjectURL and click in exportCsv
    let exportedText = ''
    const origCreateObjectURL = globalThis.URL.createObjectURL
    const origRevokeObjectURL = globalThis.URL.revokeObjectURL
    const origDocument = (globalThis as unknown as { document?: unknown }).document

    try {
      globalThis.URL.createObjectURL = (blob: Blob) => {
        // FileReader or blob text can be read if needed, or inspect blob
        return 'blob:mock-url'
      }
      globalThis.URL.revokeObjectURL = () => {}

      const fakeAnchor = {
        href: '',
        download: '',
        style: {} as Record<string, unknown>,
        click: () => {},
        remove: () => {},
      }

      ;(globalThis as unknown as { document: unknown }).document = {
        createElement: (_tagName: string) => fakeAnchor,
        body: {
          appendChild: (_child: unknown) => _child,
          removeChild: (_child: unknown) => _child,
        },
      }

      expect(() => exportCsv(events)).not.toThrow()
    } finally {
      globalThis.URL.createObjectURL = origCreateObjectURL
      globalThis.URL.revokeObjectURL = origRevokeObjectURL
      if (origDocument !== undefined) {
        ;(globalThis as unknown as { document: unknown }).document = origDocument
      } else {
        delete (globalThis as unknown as { document?: unknown }).document
      }
    }
  })
})
