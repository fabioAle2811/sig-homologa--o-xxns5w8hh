// v0.0.1958 — Grade principal de lançamentos EXCLUI as taxas de serviço Mogo
// (documento "Mogo taxa …", lote_id "taxa-servico-*"); a guia DRE de vendas
// (somente_dre_vendas) INCLUI o prefixo 'taxa-servico-' e NÃO recebe a exclusão.
import { describe, it, expect } from 'vitest'
import { buildLancamentoFilterString } from './lancamentos'
import { FILTRO_EXCLUSAO_TAXA_MOGO, appendExclusaoTaxaMogo } from '@/lib/regras-fila'

describe('Exclusão das taxas Mogo na grade principal (v0.0.1958)', () => {
  it('appendExclusaoTaxaMogo anexa a cláusula ao filtro montado da grade', () => {
    const filtroGrade = buildLancamentoFilterString()
    const comExclusao = appendExclusaoTaxaMogo(filtroGrade)
    expect(comExclusao).toBe(filtroGrade + ' && ' + FILTRO_EXCLUSAO_TAXA_MOGO)
  })

  it('o filtro da grade principal (sem exclusão) NÃO menciona "Mogo taxa" — a exclusão é anexada por fora', () => {
    const filtroGrade = buildLancamentoFilterString()
    expect(filtroGrade).not.toContain('Mogo taxa')
    expect(filtroGrade).not.toContain('taxa-servico-')
  })

  it('a exclusão não se aplica à guia DRE (somente_dre_vendas) — inclusão vence', () => {
    const filtroDre = buildLancamentoFilterString({ somente_dre_vendas: true })
    expect(filtroDre).toContain('lote_id ~ "taxa-servico-"')
    expect(filtroDre).not.toContain('Mogo taxa')
  })

  it('cláusula de exclusão mantém registros sem documento/lote nulos coerentes', () => {
    // lote vazio/nulo NÃO é excluído (guard || lote_id = "" || lote_id = null)
    expect(FILTRO_EXCLUSAO_TAXA_MOGO).toContain('lote_id = "" || lote_id = null')
  })
})
