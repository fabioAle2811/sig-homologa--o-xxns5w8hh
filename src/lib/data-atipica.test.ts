import { describe, it, expect } from 'vitest'
import {
  LIMIAR_DIAS_DATA_ATIPICA,
  avaliarDataAtipica,
  formatarDataBr,
  normalizarIsoDate,
  isOrigemAutomaticaOuRecorrente,
  deveExibirBadgeDataAtipica,
} from './data-atipica'

describe('data-atipica module', () => {
  const baseHoje = new Date(2025, 3, 15, 12, 0, 0) // 15 de abril de 2025

  it('normaliza formatos de data para ISO YYYY-MM-DD com segurança', () => {
    expect(normalizarIsoDate('2025-04-15')).toBe('2025-04-15')
    expect(normalizarIsoDate('2025-04-15T00:00:00.000Z')).toBe('2025-04-15')
    expect(normalizarIsoDate('15/04/2025')).toBe('2025-04-15')
    expect(normalizarIsoDate('15/04/25')).toBe('2025-04-15')
    expect(normalizarIsoDate('')).toBe('')
    expect(normalizarIsoDate(null)).toBe('')
    expect(normalizarIsoDate(undefined)).toBe('')
    expect(normalizarIsoDate('texto invalido')).toBe('')
  })

  it('formata ISO YYYY-MM-DD para padrão brasileiro dd/mm/aaaa', () => {
    expect(formatarDataBr('2025-10-16')).toBe('16/10/2025')
    expect(formatarDataBr('2025-01-10')).toBe('10/01/2025')
    expect(formatarDataBr('')).toBe('')
    expect(formatarDataBr('invalido')).toBe('')
  })

  it('identifica data atípica quando > 180 dias no passado ou futuro', () => {
    // 15/04/2025 - 181 dias no passado ~ 15 de outubro de 2024
    const resPassadoAtipico = avaliarDataAtipica('2024-10-01', baseHoje)
    expect(resPassadoAtipico.isAtipica).toBe(true)
    expect(resPassadoAtipico.isPassado).toBe(true)
    expect(resPassadoAtipico.isFuturo).toBe(false)
    expect(resPassadoAtipico.diferencaDias).toBeGreaterThan(180)
    expect(resPassadoAtipico.dataBr).toBe('01/10/2024')

    // Data atípica no futuro (> 180 dias)
    const resFuturoAtipico = avaliarDataAtipica('2025-11-01', baseHoje)
    expect(resFuturoAtipico.isAtipica).toBe(true)
    expect(resFuturoAtipico.isFuturo).toBe(true)
    expect(resFuturoAtipico.diferencaDias).toBeGreaterThan(180)

    // Data dentro da janela normal (ex: 30 dias atrás)
    const resNormal = avaliarDataAtipica('2025-03-15', baseHoje)
    expect(resNormal.isAtipica).toBe(false)
    expect(resNormal.diferencaDias).toBe(31)

    // Data de exatamente hoje
    const resHoje = avaliarDataAtipica('2025-04-15', baseHoje)
    expect(resHoje.isAtipica).toBe(false)
    expect(resHoje.diferencaDias).toBe(0)
  })

  it('limiar exato de 180 dias é respeitado', () => {
    expect(LIMIAR_DIAS_DATA_ATIPICA).toBe(180)

    // Data a exatamente 180 dias: NÃO deve ser atípica (está no limite)
    // 15/04/2025 - 180 dias = 17/10/2024
    const res180 = avaliarDataAtipica('2024-10-17', baseHoje)
    expect(res180.diferencaDias).toBe(180)
    expect(res180.isAtipica).toBe(false)

    // Data a 181 dias: DEVE ser atípica
    const res181 = avaliarDataAtipica('2024-10-16', baseHoje)
    expect(res181.diferencaDias).toBe(181)
    expect(res181.isAtipica).toBe(true)
  })

  it('nunca lança exceção com valores corrompidos ou tipos inesperados', () => {
    expect(() => avaliarDataAtipica(undefined)).not.toThrow()
    expect(() => avaliarDataAtipica(null)).not.toThrow()
    expect(() => avaliarDataAtipica({})).not.toThrow()
    expect(() => avaliarDataAtipica([])).not.toThrow()
    expect(() => avaliarDataAtipica('9999-99-99')).not.toThrow()

    const res = avaliarDataAtipica(null)
    expect(res.isAtipica).toBe(false)
    expect(res.diferencaDias).toBe(0)
    expect(res.dataBr).toBe('')
  })

  it('identifica origens de serviços, importações e séries de recorrência', () => {
    // Digitação manual do usuário
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'lote_manual_123' })).toBe(false)
    expect(isOrigemAutomaticaOuRecorrente({})).toBe(false)
    expect(isOrigemAutomaticaOuRecorrente(null)).toBe(false)

    // auto_rec_ (NF-e)
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'auto_rec_abc_nf_123' })).toBe(true)

    // Serviços automatizados
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'liq-recebiveis-2025' })).toBe(true)
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'dre-vendas-2025' })).toBe(true)
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'ifood-batch-1' })).toBe(true)
    expect(isOrigemAutomaticaOuRecorrente({ lote_id: 'banco-vendas-1' })).toBe(true)

    // Origem importação
    expect(isOrigemAutomaticaOuRecorrente({ origem_importacao: 'importacao-automatica-nfe' })).toBe(
      true,
    )

    // Recorrência
    expect(isOrigemAutomaticaOuRecorrente({ recorrencia_id: 'rec_serie_999' })).toBe(true)
  })

  it('deveExibirBadgeDataAtipica só retorna true para lançamentos digitados pelo usuário com data atípica', () => {
    // Data atípica mas veio de importação NF-e -> NÃO exibe
    expect(deveExibirBadgeDataAtipica('2024-01-01', { lote_id: 'auto_rec_123' }, baseHoje)).toBe(
      false,
    )

    // Data atípica mas veio de série de recorrência -> NÃO exibe
    expect(
      deveExibirBadgeDataAtipica('2024-01-01', { recorrencia_id: 'serie_123' }, baseHoje),
    ).toBe(false)

    // Data atípica digitada pelo usuário -> EXIBE
    expect(deveExibirBadgeDataAtipica('2024-01-01', { lote_id: 'manual_123' }, baseHoje)).toBe(true)

    // Data normal digitada pelo usuário -> NÃO exibe
    expect(deveExibirBadgeDataAtipica('2025-04-10', { lote_id: 'manual_123' }, baseHoje)).toBe(
      false,
    )
  })
})
