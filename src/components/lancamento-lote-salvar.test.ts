// Retrato do que o salvar do lote envia ao banco (Onda 3c-3, 18/12/2026).
//
// O banco (`pb`) é simulado e registra cada chamada; os serviços de gravação
// (salvarLoteAtomico, criarLancamentoRateio, findPossibleDuplicates...) rodam de verdade,
// então o retrato é o que iria pelo fio. Cenários fixos, data fixa e ids previsíveis.
// Serve de linha de base: qualquer mudança no salvar que altere o que é gravado aparece
// aqui como diferença de snapshot — de propósito ou não.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Chamada = { op: string; colecao?: string; id?: string; dados?: unknown; rota?: string }
const chamadas: Chamada[] = []
let seqId = 0

vi.mock('@/lib/pocketbase/client', () => {
  const colecao = (nome: string) => ({
    getList: vi.fn(async () => ({ items: [], totalItems: 0, page: 1, perPage: 1, totalPages: 0 })),
    getFullList: vi.fn(async () => []),
    getFirstListItem: vi.fn(async () => {
      throw Object.assign(new Error('not found'), { status: 404 })
    }),
    getOne: vi.fn(async (id: string) => {
      throw Object.assign(new Error('not found ' + id), { status: 404 })
    }),
    create: vi.fn(async (dados: unknown) => {
      chamadas.push({ op: 'create', colecao: nome, dados })
      return { id: `novo-${++seqId}`, ...(dados as object) }
    }),
    update: vi.fn(async (id: string, dados: unknown) => {
      chamadas.push({ op: 'update', colecao: nome, id, dados })
      return { id, ...(dados as object) }
    }),
    delete: vi.fn(async (id: string) => {
      chamadas.push({ op: 'delete', colecao: nome, id })
      return true
    }),
  })
  const pb = {
    collection: vi.fn(colecao),
    send: vi.fn(async (rota: string, opcoes: { body?: unknown }) => {
      chamadas.push({ op: 'send', rota, dados: opcoes?.body })
      return {}
    }),
    createBatch: vi.fn(() => {
      const fila: Chamada[] = []
      return {
        collection: (nome: string) => ({
          create: (dados: unknown) => fila.push({ op: 'batch.create', colecao: nome, dados }),
          update: (id: string, dados: unknown) =>
            fila.push({ op: 'batch.update', colecao: nome, id, dados }),
          delete: (id: string) => fila.push({ op: 'batch.delete', colecao: nome, id }),
        }),
        send: vi.fn(async () => {
          chamadas.push(...fila)
          return fila.map((c) => ({
            status: 200,
            body: { id: c.id ?? `novo-${++seqId}`, ...((c.dados as object) ?? {}) },
          }))
        }),
      }
    }),
    authStore: { record: { id: 'usuario-teste' }, model: { id: 'usuario-teste' }, isValid: true },
    autoCancellation: vi.fn(),
  }
  return { default: pb }
})

const toasts: unknown[] = []
vi.mock('@/hooks/use-toast', () => ({
  toast: (t: { title?: unknown; description?: unknown; variant?: unknown }) => {
    toasts.push({ title: t?.title, variant: t?.variant })
    return { id: 't', dismiss: () => {}, update: () => {} }
  },
}))

import { montarSalvarLote, type SalvarLoteParams } from './lancamento-lote/salvarLote'
import { createEmptyGridLine, getInitialHeaderState } from './lancamento-lote/utilitarios'
import type { GridLine, HeaderState } from './lancamento-lote/tipos'

const FILIAL = 'filial-santo'
const FILIAL_2 = 'filial-spazio'
const FAV = 'fav-1'
const CONTA_PG = 'conta-sicredi'
const CONTA_1 = 'conta-farinha'
const CONTA_2 = 'conta-queijo'

const ref = <T>(v: T) => ({ current: v }) as { current: T }

function linha(conta: string, valor: number, desc: string): GridLine {
  return {
    ...createEmptyGridLine(),
    id: `linha-${conta}`,
    conta,
    qtd: '1',
    valor_total: `R$ ${valor.toFixed(2).replace('.', ',')}`,
    valor_total_num: valor,
    descricao: desc,
    destino: FILIAL,
  }
}

function cabecalho(extra: Partial<HeaderState> = {}): HeaderState {
  return {
    ...getInitialHeaderState('2027-01-10'),
    favorecido: FAV,
    data: '2026-12-18',
    data_display: '18/12/2026',
    documento: '12345',
    filial: FILIAL as HeaderState['filial'],
    natureza: 'Debito',
    tipo: 'Boleto',
    conta_pagamento: CONTA_PG,
    vencimento_lote: '2027-01-10',
    ...extra,
  } as HeaderState
}

function params(extra: Partial<SalvarLoteParams> = {}) {
  const criados: unknown[] = []
  const base = {
    batchTotal: 0,
    chaveAcessoLote: '',
    combinedFavorecidosOptions: [{ value: FAV, label: 'MOINHO TESTE' }],
    commitCreatedIdsRef: ref<string[]>([]),
    createLancamentoMutateAsync: vi.fn(async (d: unknown) => {
      criados.push(d)
      chamadas.push({ op: 'createLancamento', dados: d })
      return { id: `novo-${++seqId}`, ...(d as object) }
    }),
    currentLoteIdRef: ref<string | null>(null),
    dataVctoLoteRef: ref(null),
    deleteLancamentoMutateAsync: vi.fn(async (id: string) => {
      chamadas.push({ op: 'deleteLancamento', id })
    }),
    draftOrigemImportacaoRef: ref<string | null>(null),
    duplicateLoteId: undefined,
    editSeriesId: undefined,
    editableParcelas: [],
    existingRateioMasterRecordRef: ref(null),
    existingRecordIdsRef: ref<string[]>([]),
    existingRecordsMapRef: ref(new Map()),
    existingRecorrenciaIdRef: ref<string | null>(null),
    favorecidoMode: 'unico',
    focusField: () => true,
    header: cabecalho(),
    importedEnvelopeRef: ref(null),
    isCreationFlow: true,
    isDraftEdit: false,
    isLockedRateio: false,
    isRateioParcelaEdit: false,
    isVendasLote: false,
    knownFavorecidosRef: ref(new Map([[FAV, { value: FAV, label: 'MOINHO TESTE' }]])),
    lines: [linha(CONTA_1, 100, 'FARINHA')],
    loteNaturezaMistaRef: ref(false),
    manuallyEditedParcelas: new Set<number>(),
    mapaRegistrosAmbiguoRef: ref(false),
    onClose: vi.fn(),
    onSavedCompromisso: vi.fn(),
    originalFavorecidoByRecordIdRef: ref(new Map()),
    originalRecordsMapRef: ref(new Map()),
    pendingPayloadsToSaveRef: ref<unknown[]>([]),
    planoContasOptions: [
      { value: CONTA_1, label: '3011101 - Farinha' },
      { value: CONTA_2, label: '3011102 - Queijo' },
    ],
    printFile: null,
    rateioAtivo: false,
    rateioPercentuais: {},
    rawContasPagamento: [
      {
        id: CONTA_PG,
        nome: 'Sicredi Santo Disco',
        tipo: 'Conta Corrente',
        filiais: [FILIAL, FILIAL_2],
      },
    ],
    rawFiliais: [
      { id: FILIAL, nome: 'Santo Disco' },
      { id: FILIAL_2, nome: 'Spazio Santo Disco' },
    ],
    resolveFilialIdFromLabel: (l: string) => l,
    seriesLineIdsMapRef: ref(new Map()),
    setDuplicateMatches: vi.fn(),
    setDuplicateTotalCount: vi.fn(),
    setHeaderErrors: vi.fn(),
    setIsSaving: vi.fn(),
    setLineErrors: vi.fn(),
    setNfeShockMatch: vi.fn(),
    setRateioAtivo: vi.fn(),
    setRateioPercentuais: vi.fn(),
    setShowDuplicatesDialog: vi.fn(),
    setShowNfeShockDialog: vi.fn(),
    unidadesMedidaOptions: [{ value: 'un', label: 'Unid' }],
    updateLancamentoMutate: vi.fn(async (id: string, d: unknown) => {
      chamadas.push({ op: 'updateLancamento', id, dados: d })
      return { id, ...(d as object) }
    }),
    userEditedVctoLoteRef: ref(false),
  }
  return { ...base, ...extra } as unknown as SalvarLoteParams
}

async function salvar(p: SalvarLoteParams) {
  const { handleSave } = montarSalvarLote(p)
  await handleSave()
  // Deixa terminar o que o salvar dispara sem aguardar (aprendizado, cache).
  await vi.runAllTimersAsync()
  return {
    chamadas: JSON.parse(JSON.stringify(chamadas)),
    toasts: JSON.parse(JSON.stringify(toasts)),
    fechou: (p.onClose as ReturnType<typeof vi.fn>).mock.calls.length,
    erros: {
      cabecalho: (p.setHeaderErrors as ReturnType<typeof vi.fn>).mock.calls,
      linhas: (p.setLineErrors as ReturnType<typeof vi.fn>).mock.calls,
    },
  }
}

beforeEach(() => {
  chamadas.length = 0
  toasts.length = 0
  seqId = 0
  vi.useFakeTimers({ shouldAdvanceTime: false })
  vi.setSystemTime(new Date('2026-12-18T15:00:00-03:00'))
  let n = 0
  vi.spyOn(crypto, 'randomUUID').mockImplementation(
    () =>
      `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`,
  )
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'debug').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('salvar do lote — retrato do que vai ao banco', () => {
  it('lote novo, 1 item, não se repete', async () => {
    expect(await salvar(params())).toMatchSnapshot()
  })

  it('lote novo, 2 itens, 3 parcelas de 30 em 30 dias', async () => {
    const p = params({
      header: cabecalho({
        recorrencia: 'Mais de uma vez',
        num_parcelas: '3',
        primeiro_vencimento: '2027-01-10',
        intervalo_dias: '30',
      }),
      lines: [linha(CONTA_1, 300, 'FARINHA'), linha(CONTA_2, 150, 'QUEIJO')],
    })
    expect(await salvar(p)).toMatchSnapshot()
  })

  it('lote novo com rateio 60/40 entre as filiais', async () => {
    const p = params({
      rateioAtivo: true,
      rateioPercentuais: { [FILIAL]: 60, [FILIAL_2]: 40 },
      lines: [linha(CONTA_1, 1000, 'ALUGUEL RATEADO')],
    })
    expect(await salvar(p)).toMatchSnapshot()
  })

  it('duplicação de lote parcelado (hoje cai no caminho de edição)', async () => {
    const p = params({
      isCreationFlow: false,
      duplicateLoteId: 'lote-origem',
      header: cabecalho({
        recorrencia: 'Mais de uma vez',
        num_parcelas: '3',
        primeiro_vencimento: '2027-01-10',
        intervalo_dias: '30',
      }),
      lines: [linha(CONTA_1, 300, 'FARINHA')],
    })
    expect(await salvar(p)).toMatchSnapshot()
  })

  it('NF 161241: 5 itens, parcelas digitadas 335,71 x 3 — cada parcela grava 335,71', async () => {
    const itens: [string, number][] = [
      ['CASAS DEL TOQUI', 174.26],
      ['CAVA NEGRA', 190.04],
      ['CHAC CHAC', 213.11],
      ['ALECRIM', 350.64],
      ['SCHOLA', 79.08],
    ]
    const p = params({
      batchTotal: 1007.13,
      header: cabecalho({
        recorrencia: 'Mais de uma vez',
        num_parcelas: '3',
        primeiro_vencimento: '2026-12-03',
        intervalo_dias: '30',
      }),
      lines: itens.map(([d, v], i) => ({ ...linha(`conta-${i}`, v, d), id: `linha-${i}` })),
      editableParcelas: [
        { numero: 1, vencimento: '2026-12-03', data_competencia: '2026-11-03', valor: 335.71 },
        { numero: 2, vencimento: '2026-12-18', data_competencia: '2026-11-03', valor: 335.71 },
        { numero: 3, vencimento: '2027-01-04', data_competencia: '2026-11-03', valor: 335.71 },
      ],
      planoContasOptions: itens.map((_, i) => ({
        value: `conta-${i}`,
        label: `30111${i} - Vinho`,
      })),
    })
    const r = await salvar(p)
    const criados = r.chamadas.filter((c: { op: string }) => c.op === 'batch.create')
    expect(criados).toHaveLength(15)
    const porParcela = new Map<number, number>()
    const porItem = new Map<string, number>()
    for (const c of criados) {
      const d = c.dados as {
        parcela_atual: number
        valor: number
        descricao: string
        vencimento: string
      }
      porParcela.set(
        d.parcela_atual,
        Math.round(((porParcela.get(d.parcela_atual) || 0) + d.valor) * 100) / 100,
      )
      porItem.set(d.descricao, Math.round(((porItem.get(d.descricao) || 0) + d.valor) * 100) / 100)
    }
    expect([...porParcela.entries()].sort()).toEqual([
      [1, 335.71],
      [2, 335.71],
      [3, 335.71],
    ])
    itens.forEach(([d, v]) => expect(porItem.get(d)).toBe(v))
    expect(r).toMatchSnapshot()
  })

  it('duplicação com a grade preenchida grava o mesmo que com a grade vazia', async () => {
    const base = {
      isCreationFlow: false,
      duplicateLoteId: 'lote-origem',
      header: cabecalho({
        recorrencia: 'Mais de uma vez',
        num_parcelas: '3',
        primeiro_vencimento: '2027-01-10',
        intervalo_dias: '30',
      }),
      lines: [linha(CONTA_1, 300, 'FARINHA')],
    }
    const semGrade = await salvar(params(base))
    chamadas.length = 0
    toasts.length = 0
    seqId = 0
    let n = 0
    vi.mocked(crypto.randomUUID).mockImplementation(
      () =>
        `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` as `${string}-${string}-${string}-${string}-${string}`,
    )
    const comGrade = await salvar(
      params({
        ...base,
        batchTotal: 300,
        editableParcelas: [
          { numero: 1, vencimento: '2027-01-10', data_competencia: '2026-12-18', valor: 100 },
          { numero: 2, vencimento: '2027-02-10', data_competencia: '2026-12-18', valor: 100 },
          { numero: 3, vencimento: '2027-03-10', data_competencia: '2026-12-18', valor: 100 },
        ],
      }),
    )
    const resumo = (r: { chamadas: { dados?: unknown }[] }) =>
      r.chamadas.map((c) => {
        const d = c.dados as { valor: number; vencimento: string; parcela_atual: number }
        return [d.parcela_atual, d.valor, d.vencimento]
      })
    expect(resumo(comGrade)).toEqual(resumo(semGrade))
    expect(resumo(comGrade)).toHaveLength(3)
  })

  it('edição de um registro não pago (troca o valor)', async () => {
    const reg = 'reg-existente-1'
    const l = {
      ...linha(CONTA_1, 250, 'FARINHA'),
      registroId: reg,
      registrosPorParcela: { 1: reg },
    }
    const p = params({
      isCreationFlow: false,
      existingRecordIdsRef: ref([reg]),
      existingRecordsMapRef: ref(new Map([[reg, { conta: CONTA_1 }]])),
      originalRecordsMapRef: ref(
        new Map([
          [reg, { liquidado: false, lote_id: 'lote-1', valor: 200, vencimento: '2027-01-10' }],
        ]),
      ),
      originalFavorecidoByRecordIdRef: ref(new Map([[reg, FAV]])),
      currentLoteIdRef: ref('lote-1'),
      lines: [l],
    })
    expect(await salvar(p)).toMatchSnapshot()
  })
})
