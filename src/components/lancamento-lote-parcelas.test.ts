// Comportamento da grade de parcelas e das validações do lançamento em lote (Onda 3d-1,
// 19/12/2026). Fixa o que acontece HOJE em cada situação — criação, edição, duplicação,
// parcelas editadas à mão, cartão de crédito, Recalcular — para que a 3d-2 (trava por
// ocorrência na série) e mudanças futuras mostrem na hora o que alteraram.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  recalcularParcelasEditaveis,
  sincronizarParcelasEditaveis,
  validarPainelLote,
  type CtxRecalcularParcelasEditaveis,
  type CtxSincronizarParcelasEditaveis,
  type CtxValidarPainelLote,
  type ParcelaEditavel,
} from './lancamento-lote/parcelasLote'
import { createEmptyGridLine, getInitialHeaderState } from './lancamento-lote/utilitarios'
import type { HeaderState } from './lancamento-lote/tipos'
import type { ComputedParcela } from '@/lib/cartao-vencimento'

const cascata = (valores: number[], vencs: string[]): ComputedParcela[] =>
  valores.map((v, i) => ({
    parcela_atual: i + 1,
    num_parcelas: valores.length,
    valor: v,
    vencimento: vencs[i],
  }))

const header = (extra: Partial<HeaderState> = {}): HeaderState =>
  ({
    ...getInitialHeaderState('2027-01-10'),
    favorecido: 'fav-1',
    data: '2026-12-19',
    filial: 'filial-1',
    tipo: 'Boleto',
    conta_pagamento: 'conta-1',
    vencimento_lote: '2027-01-10',
    recorrencia: 'Mais de uma vez',
    num_parcelas: '3',
    primeiro_vencimento: '2027-01-10',
    intervalo_dias: '30',
    ...extra,
  }) as HeaderState

const CASC = cascata([100, 100, 100], ['2027-01-10', '2027-02-10', '2027-03-10'])

function ctxSinc(
  extra: Partial<CtxSincronizarParcelasEditaveis> = {},
): CtxSincronizarParcelasEditaveis {
  return {
    defaultCompetencia: '2026-12-19',
    header: header(),
    installmentCascade: CASC,
    isCartaoCredito: false,
    isCreationFlow: true,
    isCredito: false,
    manuallyDatedParcelas: new Set(),
    manuallyEditedParcelas: new Set(),
    manuallyValuedParcelas: new Set(),
    manuallyVctoParcelas: new Set(),
    matchedConta: { id: 'conta-1', nome: 'Sicredi', tipo: 'Conta Corrente' },
    montaComoCriacao: true,
    vctoGravadoRef: { current: null },
    ...extra,
  } as CtxSincronizarParcelasEditaveis
}

const p = (
  numero: number,
  valor: number,
  vencimento: string,
  extra: Partial<ParcelaEditavel> = {},
) => ({ numero, valor, vencimento, data_competencia: '2026-12-01', ...extra }) as ParcelaEditavel

describe('sincronizarParcelasEditaveis — criação', () => {
  it('sem edições: a grade é a cascata', () => {
    expect(sincronizarParcelasEditaveis([], ctxSinc())).toEqual([
      {
        numero: 1,
        vencimento: '2027-01-10',
        data_competencia: '2026-12-19',
        valor: 100,
        edited: false,
      },
      {
        numero: 2,
        vencimento: '2027-02-10',
        data_competencia: '2026-12-19',
        valor: 100,
        edited: false,
      },
      {
        numero: 3,
        vencimento: '2027-03-10',
        data_competencia: '2026-12-19',
        valor: 100,
        edited: false,
      },
    ])
  })

  it('valor digitado na parcela 2 sobrevive; as outras seguem a cascata', () => {
    const prev = [p(1, 90, '2027-01-10'), p(2, 150, '2027-02-15'), p(3, 60, '2027-03-10')]
    const r = sincronizarParcelasEditaveis(
      prev,
      ctxSinc({ manuallyEditedParcelas: new Set([1]), manuallyValuedParcelas: new Set([1]) }),
    )
    expect(r.map((x) => x.valor)).toEqual([100, 150, 100])
    expect(r[1]).toBe(prev[1])
  })

  it('parcela editada só na data: valor volta da cascata, data digitada fica', () => {
    const prev = [p(1, 90, '2027-01-10'), p(2, 150, '2027-02-15'), p(3, 60, '2027-03-10')]
    const r = sincronizarParcelasEditaveis(prev, ctxSinc({ manuallyEditedParcelas: new Set([1]) }))
    expect(r[1].valor).toBe(100)
    expect(r[1].vencimento).toBe('2027-02-15')
  })

  it('cartão de crédito: 1ª = Vcto do lote, seguintes pela fatura; editada à mão não muda', () => {
    const prev = [p(1, 100, '2027-01-10'), p(2, 100, '2027-02-20'), p(3, 100, '2027-03-10')]
    const r = sincronizarParcelasEditaveis(
      prev,
      ctxSinc({
        isCredito: true,
        isCartaoCredito: true,
        matchedConta: { id: 'c', nome: 'Cartão', tipo: 'Cartao Credito', dia_vencimento: 5 },
        manuallyEditedParcelas: new Set([1]),
        manuallyValuedParcelas: new Set([1]),
      }),
    )
    expect(r[0].vencimento).toBe('2027-01-10')
    expect(r[1].vencimento).toBe('2027-02-20')
    expect(r[2].vencimento).not.toBe('2027-03-10')
  })
})

describe('sincronizarParcelasEditaveis — edição e duplicação', () => {
  const edicao = { montaComoCriacao: false, isCreationFlow: false }

  it('edição com grade vazia não inventa parcelas', () => {
    const prev: ParcelaEditavel[] = []
    expect(sincronizarParcelasEditaveis(prev, ctxSinc(edicao))).toBe(prev)
  })

  it('edição preserva os valores do banco mesmo que a cascata seja outra', () => {
    const prev = [p(1, 120, '2027-01-10'), p(2, 80, '2027-02-10'), p(3, 100, '2027-03-10')]
    const r = sincronizarParcelasEditaveis(prev, ctxSinc(edicao))
    expect(r.map((x) => x.valor)).toEqual([120, 80, 100])
    expect(r.map((x) => x.vencimento)).toEqual(['2027-01-10', '2027-02-10', '2027-03-10'])
  })

  it('edição: pedir mais parcelas acrescenta as novas pela cascata', () => {
    const prev = [p(1, 150, '2027-01-10'), p(2, 150, '2027-02-10')]
    const r = sincronizarParcelasEditaveis(prev, ctxSinc(edicao))
    expect(r).toHaveLength(3)
    expect(r[0].valor).toBe(150)
    expect(r[2]).toMatchObject({ numero: 3, valor: 100, vencimento: '2027-03-10', edited: false })
  })

  it('edição de cartão com vencimento gravado: a regra da fatura NÃO reescreve as datas', () => {
    const prev = [p(1, 100, '2027-02-15'), p(2, 100, '2027-03-15'), p(3, 100, '2027-04-15')]
    const r = sincronizarParcelasEditaveis(
      prev,
      ctxSinc({
        ...edicao,
        isCredito: true,
        isCartaoCredito: true,
        matchedConta: { id: 'c', nome: 'Cartão', tipo: 'Cartao Credito', dia_vencimento: 5 },
        vctoGravadoRef: { current: { tipo: 'Cartão', conta: 'c', data: '2027-02-15' } },
      }),
    )
    expect(r.map((x) => x.vencimento)).toEqual(['2027-02-15', '2027-03-15', '2027-04-15'])
  })

  it('duplicação (monta como criação) com grade vazia: monta pela cascata (18/12)', () => {
    const r = sincronizarParcelasEditaveis(
      [],
      ctxSinc({ montaComoCriacao: true, isCreationFlow: false }),
    )
    expect(r.map((x) => x.valor)).toEqual([100, 100, 100])
  })
})

function ctxRec(
  extra: Partial<CtxRecalcularParcelasEditaveis> = {},
): CtxRecalcularParcelasEditaveis {
  return {
    batchTotal: 1000,
    defaultCompetencia: '2026-12-19',
    freshCascade: cascata([333.33, 333.33, 333.34], ['2027-01-10', '2027-02-10', '2027-03-10']),
    header: header(),
    manuallyDatedParcelas: new Set(),
    manuallyEditedParcelas: new Set(),
    manuallyValuedParcelas: new Set(),
    manuallyVctoParcelas: new Set(),
    setHasPreservedManualEdits: vi.fn(),
    ...extra,
  } as CtxRecalcularParcelasEditaveis
}

describe('recalcularParcelasEditaveis (Recalcular)', () => {
  it('sem edições: divide por igual, resto na última, e avisa que nada foi preservado', () => {
    const ctx = ctxRec()
    const r = recalcularParcelasEditaveis([], ctx)
    expect(r.map((x) => x.valor)).toEqual([333.33, 333.33, 333.34])
    expect(ctx.setHasPreservedManualEdits).toHaveBeenCalledWith(false)
  })

  it('valor digitado na 1ª fica; o restante é dividido entre as abertas', () => {
    const prev = [
      p(1, 500, '2027-01-10', { id: 'r1' }),
      p(2, 250, '2027-02-10', { id: 'r2' }),
      p(3, 250, '2027-03-10', { id: 'r3' }),
    ]
    const ctx = ctxRec({
      manuallyValuedParcelas: new Set([0]),
      manuallyEditedParcelas: new Set([0]),
    })
    const r = recalcularParcelasEditaveis(prev, ctx)
    expect(r.map((x) => x.valor)).toEqual([500, 250, 250])
    expect(r.map((x) => x.id)).toEqual(['r1', 'r2', 'r3'])
    expect(r[0].edited).toBe(true)
    expect(r[1].edited).toBe(false)
    expect(ctx.setHasPreservedManualEdits).toHaveBeenCalledWith(true)
  })

  it('todas digitadas: mantém os valores digitados', () => {
    const prev = [p(1, 400, '2027-01-10'), p(2, 300, '2027-02-10'), p(3, 300, '2027-03-10')]
    const r = recalcularParcelasEditaveis(
      prev,
      ctxRec({ manuallyValuedParcelas: new Set([0, 1, 2]) }),
    )
    expect(r.map((x) => x.valor)).toEqual([400, 300, 300])
  })
})

function ctxVal(extra: Partial<CtxValidarPainelLote> = {}): CtxValidarPainelLote {
  return {
    header: header(),
    isVendasLote: false,
    lines: [
      {
        ...createEmptyGridLine(),
        conta: 'conta-x',
        valor_total_num: 300,
        valor_total: 'R$ 300,00',
      },
    ],
    montaComoCriacao: true,
    resolveFilialIdFromLabel: (l: string) => l,
    setCascadeFailed: vi.fn(),
    ...extra,
  } as CtxValidarPainelLote
}

describe('validarPainelLote', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-19T12:00:00-03:00'))
  })
  afterEach(() => vi.useRealTimers())

  it('lote completo: válido, sem avisos', () => {
    expect(validarPainelLote(ctxVal())).toEqual({ isValid: true, errors: [], avisos: [] })
  })

  it('edição não valida o painel (só criação e duplicação)', () => {
    expect(
      validarPainelLote(ctxVal({ montaComoCriacao: false, header: header({ favorecido: '' }) })),
    ).toEqual({
      isValid: true,
      errors: [],
      avisos: [],
    })
  })

  it('duplicação com valor zerado trava (teste do dono, 18/12)', () => {
    const r = validarPainelLote(
      ctxVal({ lines: [{ ...createEmptyGridLine(), conta: 'conta-x', valor_total_num: 0 }] }),
    )
    expect(r.isValid).toBe(false)
    expect(r.errors).toEqual(['Informe o valor do item'])
  })

  it('cabeçalho vazio lista o que falta', () => {
    const r = validarPainelLote(
      ctxVal({
        header: header({ favorecido: '', filial: '' as never, tipo: '', vencimento_lote: '' }),
        lines: [createEmptyGridLine()],
      }),
    )
    expect(r.errors).toEqual([
      'Favorecido é obrigatório',
      'Filial não selecionada',
      'Tipo de pagamento é obrigatório',
      'Data de vencimento é obrigatória',
      '1 item sem conta vinculada',
      'Informe o valor do item',
    ])
  })

  it('parcelamento fora da faixa e sem 1º vencimento', () => {
    const r = validarPainelLote(
      ctxVal({
        header: header({ num_parcelas: '1', primeiro_vencimento: '', intervalo_dias: '0' }),
      }),
    )
    expect(r.errors).toEqual([
      'Nº de parcelas entre 2 e 60',
      '1º vencimento é obrigatório',
      'Intervalo mínimo de 1 dia',
    ])
  })

  it('data com mais de 6 meses vira aviso, não erro', () => {
    const r = validarPainelLote(ctxVal({ header: header({ data: '2026-05-01' }) }))
    expect(r.isValid).toBe(true)
    expect(r.avisos).toHaveLength(1)
  })

  it('lote de vendas não exige favorecido', () => {
    const r = validarPainelLote(ctxVal({ isVendasLote: true, header: header({ favorecido: '' }) }))
    expect(r.errors).toEqual([])
  })

  it('filial que não se resolve no cadastro', () => {
    const r = validarPainelLote(ctxVal({ resolveFilialIdFromLabel: () => '' }))
    expect(r.errors).toEqual([
      'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
    ])
  })
})
