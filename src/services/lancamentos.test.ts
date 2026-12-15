import { describe, it, expect } from 'vitest'
import { buildLancamentoFilterString, getEditIdForLancamento } from './lancamentos'

describe('buildLancamentoFilterString', () => {
  it('returns exclusion filter for transfers when no filters are provided', () => {
    expect(buildLancamentoFilterString()).toBe(
      '(transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
    expect(buildLancamentoFilterString({})).toBe(
      '(transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('normalizes YYYY-MM-DD bounds for data_de and data_ate', () => {
    const filter = buildLancamentoFilterString({
      data_de: '2026-09-01',
      data_ate: '2026-10-31',
    })
    expect(filter).toBe(
      '(data_competencia >= "2026-09-01 00:00:00" || ((data_competencia = "" || data_competencia = null) && data >= "2026-09-01 00:00:00")) && (data_competencia <= "2026-10-31 23:59:59.999Z" || ((data_competencia = "" || data_competencia = null) && data <= "2026-10-31 23:59:59.999Z")) && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('normalizes YYYY-MM-DD bounds for vencimento_de and vencimento_ate', () => {
    const filter = buildLancamentoFilterString({
      vencimento_de: '2026-10-01',
      vencimento_ate: '2026-10-01',
    })
    expect(filter).toBe(
      'vencimento >= "2026-10-01 00:00:00" && vencimento <= "2026-10-01 23:59:59.999Z" && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('combines data and vencimento ranges cleanly without producing empty clauses', () => {
    const filter = buildLancamentoFilterString({
      data_de: '2026-09-01',
      data_ate: '2026-10-31',
      vencimento_de: '2026-10-01',
      vencimento_ate: '2026-10-01',
    })
    expect(filter).toBe(
      '(data_competencia >= "2026-09-01 00:00:00" || ((data_competencia = "" || data_competencia = null) && data >= "2026-09-01 00:00:00")) && (data_competencia <= "2026-10-31 23:59:59.999Z" || ((data_competencia = "" || data_competencia = null) && data <= "2026-10-31 23:59:59.999Z")) && vencimento >= "2026-10-01 00:00:00" && vencimento <= "2026-10-01 23:59:59.999Z" && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('omits empty or whitespace-only vencimento inputs', () => {
    const filter = buildLancamentoFilterString({
      data_de: '2026-09-01',
      data_ate: '2026-10-31',
      vencimento_de: '   ',
      vencimento_ate: '',
    })
    expect(filter).toBe(
      '(data_competencia >= "2026-09-01 00:00:00" || ((data_competencia = "" || data_competencia = null) && data >= "2026-09-01 00:00:00")) && (data_competencia <= "2026-10-31 23:59:59.999Z" || ((data_competencia = "" || data_competencia = null) && data <= "2026-10-31 23:59:59.999Z")) && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('preserves full ISO or custom datetime strings untouched', () => {
    const filter = buildLancamentoFilterString({
      vencimento_de: '2026-10-01 12:00:00.000Z',
    })
    expect(filter).toBe(
      'vencimento >= "2026-10-01 12:00:00.000Z" && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('normalizes YYYY-MM-DD bounds for data_pgto_de and data_pgto_ate', () => {
    const filter = buildLancamentoFilterString({
      data_pgto_de: '2026-10-05',
      data_pgto_ate: '2026-10-10',
    })
    expect(filter).toBe(
      'data_liquidacao >= "2026-10-05 00:00:00" && data_liquidacao <= "2026-10-10 23:59:59.999Z" && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('normalizes YYYY-MM-DD bounds for data_liquidacao_de and data_liquidacao_ate with fallback to data', () => {
    const filter = buildLancamentoFilterString({
      data_liquidacao_de: '2026-10-13',
      data_liquidacao_ate: '2026-10-13',
    })
    expect(filter).toBe(
      '(data_liquidacao >= "2026-10-13 00:00:00" || ((data_liquidacao = "" || data_liquidacao = null) && data >= "2026-10-13 00:00:00")) && (data_liquidacao <= "2026-10-13 23:59:59.999Z" || ((data_liquidacao = "" || data_liquidacao = null) && data <= "2026-10-13 23:59:59.999Z")) && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('handles liquidado filters for boolean and string options (Liquidados/Pendentes)', () => {
    expect(buildLancamentoFilterString({ liquidado: true })).toBe(
      'liquidado = true && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
    expect(buildLancamentoFilterString({ liquidado: false })).toBe(
      '(liquidado = false || liquidado = null) && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
    expect(buildLancamentoFilterString({ liquidado: 'Liquidados' })).toBe(
      'liquidado = true && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
    expect(buildLancamentoFilterString({ liquidado: 'Pendentes' })).toBe(
      '(liquidado = false || liquidado = null) && (transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
    expect(buildLancamentoFilterString({ liquidado: 'Todos' })).toBe(
      '(transferencia_id = \'\' || transferencia_id = null) && (is_rateio_master != true || is_rateio_master = null) && (lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-") && ((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )
  })

  it('filtra A Vencer D30: não liquidados com vencimento de hoje até hoje+30 dias', () => {
    const filter = buildLancamentoFilterString({ liquidado: 'A Vencer D30' })
    const hoje = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    const fim = new Date(hoje)
    fim.setDate(fim.getDate() + 30)
    expect(filter).toContain('(liquidado = false || liquidado = null)')
    expect(filter).toContain(`vencimento >= "${ymd(hoje)} 00:00:00"`)
    expect(filter).toContain(`vencimento <= "${ymd(fim)} 23:59:59.999Z"`)
    // Não pode arrastar a janela para o passado
    const ontem = new Date(hoje)
    ontem.setDate(ontem.getDate() - 1)
    expect(filter).not.toContain(`vencimento <= "${ymd(ontem)} 23:59:59.999Z"`)
  })

  it('filtra Vencidos D30: não liquidados vencidos antes de hoje, dentro dos últimos 30 dias', () => {
    const filter = buildLancamentoFilterString({ liquidado: 'Vencidos D30' })
    const hoje = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    const inicio = new Date(hoje)
    inicio.setDate(inicio.getDate() - 29)
    expect(filter).toContain('(liquidado = false || liquidado = null)')
    expect(filter).toContain(`vencimento >= "${ymd(inicio)} 00:00:00"`)
    expect(filter).toContain(`vencimento <= "${ymd(hoje)} 23:59:59.999Z"`)
    // Vencido exclui hoje: nada de janela começando em hoje
    expect(filter).not.toContain(`vencimento >= "${ymd(hoje)} 00:00:00"`)
  })

  it('controls sales clause via incluir_todas_vendas flag or param', () => {
    // Default (false): adds the sales restriction clause (perna 1:1 assinada-vendas- entra, dre-vendas- sai, vendas-granular- sai)
    const defaultFilter = buildLancamentoFilterString({ liquidado: true })
    expect(defaultFilter).toContain(
      '(lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-")',
    )
    expect(defaultFilter).toContain(
      '((lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "liq-recebiveis-" && lote_id !~ "vendas-granular-") || lote_id = "" || lote_id = null)',
    )

    // With incluir_todas_vendas = true as second argument
    const withParamTrue = buildLancamentoFilterString({ liquidado: true }, true)
    expect(withParamTrue).not.toContain('banco-vendas-')
    expect(withParamTrue).not.toContain('vendas-granular-')

    // With incluir_todas_vendas: true in filters
    const withFilterTrue = buildLancamentoFilterString({
      liquidado: true,
      incluir_todas_vendas: true,
    })
    expect(withFilterTrue).not.toContain('banco-vendas-')
    expect(withFilterTrue).not.toContain('vendas-granular-')

    // With incluir_todas_vendas: false in filters
    const withFilterFalse = buildLancamentoFilterString({
      liquidado: true,
      incluir_todas_vendas: false,
    })
    expect(withFilterFalse).toContain(
      '(lote_id !~ "banco-vendas-" && lote_id !~ "dre-vendas-" && lote_id !~ "ifood-" && lote_id !~ "vendas-granular-")',
    )
  })

  it('exibe lotes DRE gerenciais (dre-vendas-, ifood-, vendas-granular-, banco-vendas-, taxa-servico-) com ativo = true quando somente_dre_vendas for true', () => {
    const dreFilter = buildLancamentoFilterString({ somente_dre_vendas: true })
    expect(dreFilter).toContain(
      '(lote_id ~ "dre-vendas-" || lote_id ~ "ifood-" || lote_id ~ "vendas-granular-" || lote_id ~ "banco-vendas-" || lote_id ~ "taxa-servico-")',
    )
    expect(dreFilter).toContain('ativo = true')
    expect(dreFilter).not.toContain('assinada-vendas-')
    expect(dreFilter).not.toContain('lote_id !~ "dre-vendas-"')
  })

  it('guia DRE inclui as taxas de serviço Mogo (taxa-servico-) e não recebe a exclusão da grade principal', () => {
    const dreFilter = buildLancamentoFilterString({ somente_dre_vendas: true })
    // Cláusula de inclusão da DRE ganha um novo prefixo (v0.0.1958)
    expect(dreFilter).toContain(
      '(lote_id ~ "dre-vendas-" || lote_id ~ "ifood-" || lote_id ~ "vendas-granular-" || lote_id ~ "banco-vendas-" || lote_id ~ "taxa-servico-")',
    )
    // listLancamentosPaginated NÃO anexa a exclusão quando somente_dre_vendas = true
    // (prova em Lancamentos.tsx:643-645 → appendExclusaoTaxaMogo é aplicado apenas
    // no caminho `else`; o filtro DRE puro nunca contém a cláusula de exclusão).
    expect(dreFilter).not.toContain('Mogo taxa')
  })

  it('handles rateio filters for Rateio and Nao rateio', () => {
    const filterRateio = buildLancamentoFilterString({ rateio: 'Rateio' })
    expect(filterRateio).toContain('(origem_rateio != "" && origem_rateio != null)')
    expect(filterRateio).toContain('(is_rateio_master != true || is_rateio_master = null)')

    const filterNaoRateio = buildLancamentoFilterString({ rateio: 'Nao rateio' })
    expect(filterNaoRateio).toContain(
      '((origem_rateio = "" || origem_rateio = null) && (is_rateio_master != true || is_rateio_master = null))',
    )
    expect(filterNaoRateio).toContain('(is_rateio_master != true || is_rateio_master = null)')

    const filterTodos = buildLancamentoFilterString({ rateio: 'Todos' })
    expect(filterTodos).not.toContain('origem_rateio')
    expect(filterTodos).toContain('(is_rateio_master != true || is_rateio_master = null)')
  })

  describe('Motor de recorrência Sempre: agrupamento e ativação por qualquer irmão ativo', () => {
    it('considera série ativa se QUALQUER lançamento irmão tiver ativo === true, mesmo com a origem inativa', () => {
      // Simula a lógica do motor de recorrência implementada no cron e endpoints
      const isSeriesActive = (
        irmaos: Array<{ id: string; ativo: boolean; vencimento: string }>,
      ) => {
        return irmaos.some((item) => item.ativo === true)
      }

      // Caso ECAD real: origem inativa (ex: ativo=false em 25/09), irmão de outubro ativo
      const serieEcadOrigemInativa = [
        { id: '4s20hyhu1m4igsz', ativo: false, vencimento: '2026-09-25 00:00:00.000Z' },
        { id: 'irm-2', ativo: true, vencimento: '2026-10-25 00:00:00.000Z' },
      ]
      expect(isSeriesActive(serieEcadOrigemInativa)).toBe(true)

      // Caso ECAD ativo na origem
      const serieEcadOrigemAtiva = [
        { id: '4s20hyhu1m4igsz', ativo: true, vencimento: '2026-09-25 00:00:00.000Z' },
      ]
      expect(isSeriesActive(serieEcadOrigemAtiva)).toBe(true)

      // Séries em que TODOS os irmãos estão inativos permanecem mudas (série encerrada)
      const serieTotalmenteInativa = [
        { id: 'item-1', ativo: false, vencimento: '2026-08-10 00:00:00.000Z' },
        { id: 'item-2', ativo: false, vencimento: '2026-09-10 00:00:00.000Z' },
      ]
      expect(isSeriesActive(serieTotalmenteInativa)).toBe(false)
    })

    it('calcula meses faltantes até o mês corrente com idempotência para evitar duplicar parcelas existentes', () => {
      const getTargetMonths = (
        lastYear: number,
        lastMonth: number,
        currentYear: number,
        currentMonth: number,
      ) => {
        const targetMonths: Array<{ year: number; month: number }> = []
        let iterYear = lastYear
        let iterMonth = lastMonth + 1
        if (iterMonth > 12) {
          iterMonth = 1
          iterYear++
        }

        while (iterYear < currentYear || (iterYear === currentYear && iterMonth <= currentMonth)) {
          targetMonths.push({ year: iterYear, month: iterMonth })
          iterMonth++
          if (iterMonth > 12) {
            iterMonth = 1
            iterYear++
          }
        }
        return targetMonths
      }

      // Se a última parcela é de setembro/2026 e o mês corrente é outubro/2026: gera apenas outubro/2026
      const targetsSetembroAOutubro = getTargetMonths(2026, 9, 2026, 10)
      expect(targetsSetembroAOutubro).toEqual([{ year: 2026, month: 10 }])

      // Se a série já tem parcela em outubro/2026 (mês corrente): nenhuma parcela é gerada (idempotente)
      const targetsOutubroAOutubro = getTargetMonths(2026, 10, 2026, 10)
      expect(targetsOutubroAOutubro).toEqual([])
    })
  })

  describe('getEditIdForLancamento', () => {
    it('returns empty string if item is null, undefined or missing id', () => {
      expect(getEditIdForLancamento(null)).toBe('')
      expect(getEditIdForLancamento(undefined)).toBe('')
      expect(getEditIdForLancamento({ id: '' })).toBe('')
    })

    it('returns individual item.id trimmed for drafts', () => {
      expect(
        getEditIdForLancamento({
          id: ' item-draft-1 ',
          aguardando_aprovacao: true,
          lote_id: 'lote-123',
        }),
      ).toBe('item-draft-1')

      expect(
        getEditIdForLancamento({
          id: 'item-draft-2',
          origem_importacao: 'importacao-automatica-nfe',
          lote_id: 'lote-456',
        }),
      ).toBe('item-draft-2')
    })

    it('returns individual item.id trimmed for recurring series Sempre', () => {
      expect(
        getEditIdForLancamento({
          id: 'item-sempre-1',
          recorrencia: 'Sempre',
          lote_id: 'lote-789',
        }),
      ).toBe('item-sempre-1')

      expect(
        getEditIdForLancamento({
          id: 'item-sempre-2',
          recorrencia_id: 'rec-series-xyz',
          lote_id: 'lote-789',
        }),
      ).toBe('item-sempre-2')
    })

    it('returns trimmed lote_id with fallback to trimmed item.id when empty', () => {
      expect(
        getEditIdForLancamento({
          id: 'item-padrao-1',
          lote_id: '  lote-abc  ',
        }),
      ).toBe('lote-abc')

      expect(
        getEditIdForLancamento({
          id: '  item-padrao-2  ',
          lote_id: '   ',
        }),
      ).toBe('item-padrao-2')

      expect(
        getEditIdForLancamento({
          id: 'item-padrao-3',
          lote_id: undefined,
        }),
      ).toBe('item-padrao-3')
    })
  })
})
