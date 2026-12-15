import { describe, it, expect } from 'vitest'
import {
  FILTRO_PENDENTE_CONFERENCIA,
  FILTRO_EXCLUSAO_TAXA_MOGO,
  appendExclusaoTaxaMogo,
  ehPendenteDeConferencia,
  ehMestreDeRateio,
  isTaxaServicoMogo,
} from './regras-fila'

describe('ehPendenteDeConferencia', () => {
  it('(a) aguardando true, validado false e ativo true é pendente', () => {
    expect(
      ehPendenteDeConferencia({ aguardando_aprovacao: true, validado: false, ativo: true }),
    ).toBe(true)
  })

  it('(b) aguardando true e validado true não é pendente', () => {
    expect(
      ehPendenteDeConferencia({ aguardando_aprovacao: true, validado: true, ativo: true }),
    ).toBe(false)
  })

  it('(c) aguardando true e ativo false não é pendente', () => {
    expect(
      ehPendenteDeConferencia({ aguardando_aprovacao: true, validado: false, ativo: false }),
    ).toBe(false)
  })

  it('(d) aguardando true, validado false e ativo null ainda é pendente', () => {
    expect(
      ehPendenteDeConferencia({ aguardando_aprovacao: true, validado: false, ativo: null }),
    ).toBe(true)
  })

  it('(e) null/undefined não lança e retorna false', () => {
    expect(ehPendenteDeConferencia(null)).toBe(false)
    expect(ehPendenteDeConferencia(undefined)).toBe(false)
    expect(ehMestreDeRateio(null)).toBe(false)
    expect(ehMestreDeRateio(undefined)).toBe(false)
  })
})

describe('ehMestreDeRateio', () => {
  it('(f) true somente com is_rateio_master === true', () => {
    expect(ehMestreDeRateio({ is_rateio_master: true })).toBe(true)
    expect(ehMestreDeRateio({ is_rateio_master: 'true' })).toBe(false)
    expect(ehMestreDeRateio({})).toBe(false)
    expect(ehMestreDeRateio({ is_rateio_master: null })).toBe(false)
  })
})

describe('FILTRO_PENDENTE_CONFERENCIA', () => {
  it('(g) contém as três cláusulas exigidas', () => {
    expect(FILTRO_PENDENTE_CONFERENCIA).toContain('aguardando_aprovacao = true')
    expect(FILTRO_PENDENTE_CONFERENCIA).toContain('validado = false || validado = null')
    expect(FILTRO_PENDENTE_CONFERENCIA).toContain('ativo = true || ativo = null')
  })
})

describe('Taxa de serviço Mogo (v0.0.1958)', () => {
  it('(h) isTaxaServicoMogo reconhece documento "Mogo taxa …"', () => {
    expect(isTaxaServicoMogo({ documento: 'Mogo taxa 2026-09-01' })).toBe(true)
    expect(isTaxaServicoMogo({ documento: 'Mogo tx 2026-09-01' })).toBe(false)
    expect(isTaxaServicoMogo({ documento: '' })).toBe(false)
    expect(isTaxaServicoMogo({})).toBe(false)
    expect(isTaxaServicoMogo(null)).toBe(false)
  })

  it('(i) FILTRO_EXCLUSAO_TAXA_MOGO exclui documento e lote taxa-servico-', () => {
    expect(FILTRO_EXCLUSAO_TAXA_MOGO).toContain('documento !~ "Mogo taxa"')
    expect(FILTRO_EXCLUSAO_TAXA_MOGO).toContain('lote_id !~ "taxa-servico-"')
    expect(FILTRO_EXCLUSAO_TAXA_MOGO).toContain('lote_id = "" || lote_id = null')
  })

  it('(j) appendExclusaoTaxaMogo anexa a cláusula ao filtro da grade', () => {
    const filtro = appendExclusaoTaxaMogo('liquidado = true')
    expect(filtro).toBe('liquidado = true && ' + FILTRO_EXCLUSAO_TAXA_MOGO)
    expect(appendExclusaoTaxaMogo('')).toBe(FILTRO_EXCLUSAO_TAXA_MOGO)
  })
})
