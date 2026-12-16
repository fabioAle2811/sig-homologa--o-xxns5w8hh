import { describe, it, expect } from 'vitest'
import {
  encontrarParesEGruposConciliacao,
  getDaysDiff,
  valorQueCircula,
  type ItemConciliacaoLancamento,
  type ItemConciliacaoMovimento,
} from './conciliacao-agregada'

describe('conciliacao-agregada', () => {
  it('calcula diferença de dias corretamente', () => {
    expect(getDaysDiff('2026-10-06', '2026-10-06')).toBe(0)
    expect(getDaysDiff('2026-10-06', '2026-10-08')).toBe(2)
    expect(getDaysDiff('2026-10-06', '2026-10-10')).toBe(4)
  })

  it('reproduz o caso exato do usuário: 2 lançamentos somando R$ 3.457,06 conciliam 1 movimento de R$ 3.457,06', () => {
    // Caso do print do usuário:
    // Lançamento 1: R$ 1.321,06 (Débito, 06/10/2026)
    // Lançamento 2: R$ 2.136,00 (Débito, 06/10/2026)
    // Movimento extrato: R$ 3.457,06 (Débito, 06/10/2026)
    // Soma: 1321.06 + 2136.00 = 3457.06
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-1',
      valor: -1321.06,
      tipo: 'Debito',
      data: '2026-10-06',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-2',
      valor: -2136.0,
      tipo: 'Debito',
      data: '2026-10-06',
    }
    const mov1: ItemConciliacaoMovimento = {
      id: 'mov-1',
      valor: -3457.06,
      tipo: 'Debito',
      data: '2026-10-06',
    }

    const selectedLancamentos = new Set(['lanc-1', 'lanc-2'])
    const selectedMovimentos = new Set(['mov-1'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc1, lanc2],
      [mov1],
    )

    expect(pairs.length).toBe(1)
    const grupo = pairs[0]
    expect(grupo.movimentoId).toBe('mov-1')
    expect(grupo.isGroup).toBe(true)
    // O principal é o de maior valor (lanc-2 com R$ 2.136,00)
    expect(grupo.lancamentoId).toBe('lanc-2')
    expect(grupo.lancamentoIds).toEqual(expect.arrayContaining(['lanc-1', 'lanc-2']))
    expect(grupo.lancamentoIds.length).toBe(2)
  })

  it('mantém prioridade para sugestões e pares 1:1 diretos', () => {
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-1',
      valor: -500.0,
      tipo: 'Debito',
      data: '2026-10-01',
    }
    const mov1: ItemConciliacaoMovimento = {
      id: 'mov-1',
      valor: -500.0,
      tipo: 'Debito',
      data: '2026-10-01',
    }

    const pairs = encontrarParesEGruposConciliacao(
      new Set(['lanc-1']),
      new Set(['mov-1']),
      [lanc1],
      [mov1],
      [{ lancamentoId: 'lanc-1', movimentoId: 'mov-1' }],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].isSuggestion).toBe(true)
    expect(pairs[0].isGroup).toBe(false)
    expect(pairs[0].lancamentoId).toBe('lanc-1')
  })

  it('suporta múltiplos pares agregados se selecionados juntos', () => {
    // Grupo A: 100 + 200 = 300
    // Grupo B: 150 + 250 = 400
    const l1: ItemConciliacaoLancamento = {
      id: 'l1',
      valor: -100,
      tipo: 'Debito',
      data: '2026-10-05',
    }
    const l2: ItemConciliacaoLancamento = {
      id: 'l2',
      valor: -200,
      tipo: 'Debito',
      data: '2026-10-05',
    }
    const l3: ItemConciliacaoLancamento = {
      id: 'l3',
      valor: -150,
      tipo: 'Debito',
      data: '2026-10-05',
    }
    const l4: ItemConciliacaoLancamento = {
      id: 'l4',
      valor: -250,
      tipo: 'Debito',
      data: '2026-10-05',
    }

    const m1: ItemConciliacaoMovimento = {
      id: 'm1',
      valor: -300,
      tipo: 'Debito',
      data: '2026-10-05',
    }
    const m2: ItemConciliacaoMovimento = {
      id: 'm2',
      valor: -400,
      tipo: 'Debito',
      data: '2026-10-05',
    }

    const pairs = encontrarParesEGruposConciliacao(
      new Set(['l1', 'l2', 'l3', 'l4']),
      new Set(['m1', 'm2']),
      [l1, l2, l3, l4],
      [m1, m2],
    )

    expect(pairs.length).toBe(2)
  })

  it('respeita tolerância de data de até 3 dias para conciliação agregada', () => {
    const l1: ItemConciliacaoLancamento = {
      id: 'l1',
      valor: -100,
      tipo: 'Debito',
      data: '2026-10-01',
    }
    const l2: ItemConciliacaoLancamento = {
      id: 'l2',
      valor: -200,
      tipo: 'Debito',
      data: '2026-10-02',
    }
    // Movimento em 2026-10-05 (3 dias após l2 -> OK)
    const m1: ItemConciliacaoMovimento = {
      id: 'm1',
      valor: -300,
      tipo: 'Debito',
      data: '2026-10-05',
    }

    const pairs = encontrarParesEGruposConciliacao(
      new Set(['l1', 'l2']),
      new Set(['m1']),
      [l1, l2],
      [m1],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].isGroup).toBe(true)
  })

  it('concilia 1 lançamento com N movimentos de mesmo valor dentro da tolerância de data', () => {
    // Caso real relatado: lançamento j26040pkyd8gjrn de R$ 2.250 conciliado com
    // h454waj2rnv4nf2 e ugyhb2ogqish8g3
    const lanc: ItemConciliacaoLancamento = {
      id: 'j26040pkyd8gjrn',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov1: ItemConciliacaoMovimento = {
      id: 'h454waj2rnv4nf2',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov2: ItemConciliacaoMovimento = {
      id: 'ugyhb2ogqish8g3',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-11',
    }

    const selectedLancamentos = new Set(['j26040pkyd8gjrn'])
    const selectedMovimentos = new Set(['h454waj2rnv4nf2', 'ugyhb2ogqish8g3'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [mov1, mov2],
    )

    // Ambos os movimentos devem gerar um par apontando para o mesmo lançamento
    expect(pairs.length).toBe(2)
    expect(pairs[0].lancamentoId).toBe('j26040pkyd8gjrn')
    expect(pairs[1].lancamentoId).toBe('j26040pkyd8gjrn')
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('h454waj2rnv4nf2')
    expect(pairedMovIds).toContain('ugyhb2ogqish8g3')
  })

  it('deixa não alocado movimento que estiver fora do guard (data > 3 dias ou valor divergente)', () => {
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-1',
      valor: -500.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const movValido: ItemConciliacaoMovimento = {
      id: 'mov-ok',
      valor: -500.0,
      tipo: 'Debito',
      data: '2026-10-11', // +1 dia -> OK
    }
    const movDataFora: ItemConciliacaoMovimento = {
      id: 'mov-data-fora',
      valor: -500.0,
      tipo: 'Debito',
      data: '2026-10-20', // +10 dias -> Fora do guard
    }

    const selectedLancamentos = new Set(['lanc-1'])
    const selectedMovimentos = new Set(['mov-ok', 'mov-data-fora'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [movValido, movDataFora],
    )

    // Apenas o mov-ok deve ser pareado (via estágio 1:1 inicial ou estágio 1:N)
    expect(pairs.length).toBe(1)
    expect(pairs[0].movimentoId).toBe('mov-ok')
    expect(pairs[0].lancamentoId).toBe('lanc-1')
    // mov-data-fora permanece não alocado
    expect(pairs.some((p) => p.movimentoId === 'mov-data-fora')).toBe(false)
  })

  it('concilia 1 lançamento quando a soma de N movimentos equivale ao lançamento dentro de ±0,01 e ±3 dias', () => {
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-soma',
      valor: -300.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov1: ItemConciliacaoMovimento = {
      id: 'mov-part-1',
      valor: -100.0,
      tipo: 'Debito',
      data: '2026-10-09',
    }
    const mov2: ItemConciliacaoMovimento = {
      id: 'mov-part-2',
      valor: -200.0,
      tipo: 'Debito',
      data: '2026-10-11',
    }

    const selectedLancamentos = new Set(['lanc-soma'])
    const selectedMovimentos = new Set(['mov-part-1', 'mov-part-2'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [mov1, mov2],
    )

    expect(pairs.length).toBe(2)
    expect(pairs.every((p) => p.lancamentoId === 'lanc-soma')).toBe(true)
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('mov-part-1')
    expect(pairedMovIds).toContain('mov-part-2')
  })

  it('Estágio precoce: concilia 1 lançamento de -2250 com crédito de +2250 e débito de -4500 (saldo líquido com sinal)', () => {
    // Caso exato do bug reportado pelo usuário:
    // Lançamento: -2250 (Débito)
    // Movimento 1: +2250 (Crédito)
    // Movimento 2: -4500 (Débito)
    // Saldo com sinal dos movimentos: +2250 - 4500 = -2250 (igual ao lançamento de -2250)
    // O estágio precoce deve capturar os 2 movimentos ANTES do estágio 2 parear apenas o crédito 1:1.
    // Ambos os movimentos devem ser pareados apontando para o mesmo lancamentoId.
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-c',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const movCred: ItemConciliacaoMovimento = {
      id: 'mov-cred',
      valor: 2250.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }
    const movDeb: ItemConciliacaoMovimento = {
      id: 'mov-deb',
      valor: -4500.0,
      tipo: 'Debito',
      data: '2026-10-11',
    }

    const selectedLancamentos = new Set(['lanc-c'])
    const selectedMovimentos = new Set(['mov-cred', 'mov-deb'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [movCred, movDeb],
    )

    expect(pairs.length).toBe(2)
    expect(pairs[0].lancamentoId).toBe('lanc-c')
    expect(pairs[1].lancamentoId).toBe('lanc-c')
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('mov-cred')
    expect(pairedMovIds).toContain('mov-deb')
  })

  it('CENÁRIO REAL DO USUÁRIO (Sicredi Santo Disco 07/10/2026): estágio precoce dispara MESMO quando há sugestão 1:1 pré-existente entre o lançamento e o crédito', () => {
    // Lançamento: id 'j26040pkyd8gjrn', Débito, -2250, data 2026-10-07
    // Mov 1: id 'h454waj2rnv4nf2', Crédito, +2250, data 2026-10-07
    // Mov 2: id '1cc5dluvpkyzya3', Débito, -4500, data 2026-10-07
    // Sugestão calculada pela UI (mesmo valor absoluto 2250, data 0d diferença): { lancamentoId: 'j26040pkyd8gjrn', movimentoId: 'h454waj2rnv4nf2' }
    // Saldo líquido assinado: +2250 - 4500 = -2250 == -2250 do lançamento.
    // O estágio precoce DEVE ter precedência sobre a sugestão 1:1, produzindo 2 pares (um para cada movimento)
    // apontando para 'j26040pkyd8gjrn' e NUNCA apenas 1 par.
    const lanc: ItemConciliacaoLancamento = {
      id: 'j26040pkyd8gjrn',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-07',
      data_liquidacao: '2026-10-07 00:00:00.000Z',
    }
    const mov1Credito: ItemConciliacaoMovimento = {
      id: 'h454waj2rnv4nf2',
      valor: 2250.0,
      tipo: 'Credito',
      data: '2026-10-07 00:00:00.000Z',
    }
    const mov2Debito: ItemConciliacaoMovimento = {
      id: '1cc5dluvpkyzya3',
      valor: -4500.0,
      tipo: 'Debito',
      data: '2026-10-07 00:00:00.000Z',
    }

    const selectedLancamentos = new Set(['j26040pkyd8gjrn'])
    const selectedMovimentos = new Set(['h454waj2rnv4nf2', '1cc5dluvpkyzya3'])

    // Array de sugestões que a UI passa para encontrarParesEGruposConciliacao
    const suggestions = [{ lancamentoId: 'j26040pkyd8gjrn', movimentoId: 'h454waj2rnv4nf2' }]

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [mov1Credito, mov2Debito],
      suggestions,
    )

    // DEVE gerar 2 pares (contador do botão "Conciliar selecionados" exibirá 2)
    expect(pairs.length).toBe(2)
    expect(pairs[0].lancamentoId).toBe('j26040pkyd8gjrn')
    expect(pairs[1].lancamentoId).toBe('j26040pkyd8gjrn')
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('h454waj2rnv4nf2')
    expect(pairedMovIds).toContain('1cc5dluvpkyzya3')
  })

  it('quando o saldo líquido NÃO fecha com 1 lançamento e 2 movimentos, apenas o movimento de valor igual casa no estágio 2', () => {
    // Exemplo do briefing: lançamento -2.250 + crédito 2.250 + crédito 3.000
    // Líquido dos movimentos: +2.250 + 3.000 = +5.250 != -2.250.
    // O estágio precoce não fecha.
    // O estágio 2 casa o lançamento -2.250 com o crédito +2.250 (mesmo valor absoluto).
    // O crédito de 3.000 permanece não alocado.
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-2250',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const movCred1: ItemConciliacaoMovimento = {
      id: 'mov-cred-2250',
      valor: 2250.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }
    const movCred2: ItemConciliacaoMovimento = {
      id: 'mov-cred-3000',
      valor: 3000.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }

    const selectedLancamentos = new Set(['lanc-2250'])
    const selectedMovimentos = new Set(['mov-cred-2250', 'mov-cred-3000'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [movCred1, movCred2],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].lancamentoId).toBe('lanc-2250')
    expect(pairs[0].movimentoId).toBe('mov-cred-2250')
    expect(pairs.some((p) => p.movimentoId === 'mov-cred-3000')).toBe(false)
  })

  it('1 lançamento + 1 movimento de valor igual continua gerando 1 par 1:1 (estágio 2, estágio precoce não roda)', () => {
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-single',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov: ItemConciliacaoMovimento = {
      id: 'mov-single',
      valor: 2250.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }

    const selectedLancamentos = new Set(['lanc-single'])
    const selectedMovimentos = new Set(['mov-single'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [mov],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].lancamentoId).toBe('lanc-single')
    expect(pairs[0].movimentoId).toBe('mov-single')
    expect(pairs[0].isGroup).toBe(false)
    expect(pairs[0].isSuggestion).toBe(false)
  })

  it('deixa movimentos não alocados quando o saldo líquido não confere e nenhum valor individual bate', () => {
    const lanc: ItemConciliacaoLancamento = {
      id: 'lanc-divergente',
      valor: -2250.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    // Saldo líquido com sinal: +1000 - 4500 = -3500 != -2250
    const movCred: ItemConciliacaoMovimento = {
      id: 'mov-cred-div',
      valor: 1000.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }
    const movDeb: ItemConciliacaoMovimento = {
      id: 'mov-deb-div',
      valor: -4500.0,
      tipo: 'Debito',
      data: '2026-10-11',
    }

    const selectedLancamentos = new Set(['lanc-divergente'])
    const selectedMovimentos = new Set(['mov-cred-div', 'mov-deb-div'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc],
      [movCred, movDeb],
    )

    // Nenhum par deve ser formado pois estágio precoce não fecha, estágio 2 não bate, e Casos A/B/C falham
    expect(pairs.length).toBe(0)
  })

  it('Passada agrupada por liquidacao_id: casa múltiplos lançamentos do mesmo lote excluindo ajuste_liquidacao e usando menor data_liquidacao como âncora', () => {
    // 2 lançamentos principais de R$ 500,00 e R$ 700,00 com liquidacao_id = 'liq-123'
    // 1 lançamento de ajuste com tipo_origem = 'ajuste_liquidacao' e valor R$ 20,00 (deve ser excluído da soma)
    // Movimento de R$ 1.200,00 com data a até 3 dias da menor data de liquidação
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-liq-1',
      valor: -500.0,
      valor_liquidacao: 500.0,
      tipo: 'Debito',
      data: '2026-10-05',
      data_liquidacao: '2026-10-06',
      liquidacao_id: 'liq-123',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-liq-2',
      valor: -700.0,
      valor_liquidacao: 700.0,
      tipo: 'Debito',
      data: '2026-10-05',
      data_liquidacao: '2026-10-04', // Âncora (menor data: 2026-10-04)
      liquidacao_id: 'liq-123',
    }
    const lancAjuste: ItemConciliacaoLancamento = {
      id: 'lanc-liq-ajuste',
      valor: -20.0,
      valor_liquidacao: 20.0,
      tipo: 'Debito',
      tipo_origem: 'ajuste_liquidacao', // Excluído da soma
      data: '2026-10-05',
      data_liquidacao: '2026-10-05',
      liquidacao_id: 'liq-123',
    }

    const mov: ItemConciliacaoMovimento = {
      id: 'mov-liq-match',
      valor: 1200.0, // 500 + 700 (débito de 1200)
      tipo: 'Debito',
      data: '2026-10-07', // 3 dias após 2026-10-04 -> dentro do limite
    }

    const selectedLancamentos = new Set(['lanc-liq-1', 'lanc-liq-2', 'lanc-liq-ajuste'])
    const selectedMovimentos = new Set(['mov-liq-match'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc1, lanc2, lancAjuste],
      [mov],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].movimentoId).toBe('mov-liq-match')
    expect(pairs[0].isGroup).toBe(true)
    expect(pairs[0].lancamentoId).toBe('lanc-liq-2') // maior valor (700 > 500)
    expect(pairs[0].lancamentoIds).toEqual(
      expect.arrayContaining(['lanc-liq-1', 'lanc-liq-2', 'lanc-liq-ajuste']),
    )
  })

  it('Passada agrupada por liquidacao_id: calcula soma líquida com sinal (créditos e débitos no mesmo grupo)', () => {
    // Grupo com 1 crédito de 1000 e 1 débito de 300 -> soma líquida = +700 (Crédito)
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-misto-1',
      valor: 1000.0,
      valor_liquidacao: 1000.0,
      tipo: 'Credito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-misto',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-misto-2',
      valor: 300.0,
      valor_liquidacao: 300.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-misto',
    }
    const movCredito: ItemConciliacaoMovimento = {
      id: 'mov-cred-700',
      valor: 700.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }

    const pairs = encontrarParesEGruposConciliacao(
      new Set(['lanc-misto-1', 'lanc-misto-2']),
      new Set(['mov-cred-700']),
      [lanc1, lanc2],
      [movCredito],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].movimentoId).toBe('mov-cred-700')
    expect(pairs[0].isGroup).toBe(true)
    expect(pairs[0].lancamentoId).toBe('lanc-misto-1') // maior valor absoluto (1000 > 300)
  })

  it('Passada agrupada por liquidacao_id pula grupos com 1 único membro e deixa para passadas posteriores', () => {
    const lancUnico: ItemConciliacaoLancamento = {
      id: 'lanc-solitario',
      valor: -450.0,
      tipo: 'Debito',
      data: '2026-10-08',
      data_liquidacao: '2026-10-08',
      liquidacao_id: 'liq-solo',
    }
    const mov: ItemConciliacaoMovimento = {
      id: 'mov-solitario',
      valor: -450.0,
      tipo: 'Debito',
      data: '2026-10-08',
    }

    const pairs = encontrarParesEGruposConciliacao(
      new Set(['lanc-solitario']),
      new Set(['mov-solitario']),
      [lancUnico],
      [mov],
    )

    expect(pairs.length).toBe(1)
    expect(pairs[0].isGroup).toBe(false)
    expect(pairs[0].movimentoId).toBe('mov-solitario')
    expect(pairs[0].lancamentoId).toBe('lanc-solitario')
  })

  it('Passada agrupada N lançamentos x M movimentos (sinais opostos): grupo N lançamentos x 2 movimentos de sinais opostos com líquidos iguais propõe match', () => {
    // Grupo com liquidacao_id = 'liq-multi-mov':
    // Lançamento 1: R$ 3.000,00 (Débito)
    // Lançamento 2: R$ 500,00 (Débito)
    // Saldo líquido dos lançamentos: -3.000 - 500 = -3.500
    //
    // Movimentos bancários selecionados de sinais opostos:
    // Movimento 1: R$ 4.500,00 (Débito) -> -4.500
    // Movimento 2: R$ 1.000,00 (Crédito) -> +1.000
    // Saldo líquido dos movimentos: +1.000 - 4.500 = -3.500
    // Saldo líquido igual (-3500 vs -3500), dentro de ±0,01 e ±3 dias da âncora
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-n1',
      valor: -3000.0,
      valor_liquidacao: 3000.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-multi-mov',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-n2',
      valor: -500.0,
      valor_liquidacao: 500.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-multi-mov',
    }

    const mov1Debito: ItemConciliacaoMovimento = {
      id: 'mov-m1-deb',
      valor: -4500.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov2Credito: ItemConciliacaoMovimento = {
      id: 'mov-m2-cred',
      valor: 1000.0,
      tipo: 'Credito',
      data: '2026-10-11',
    }

    const selectedLancamentos = new Set(['lanc-n1', 'lanc-n2'])
    const selectedMovimentos = new Set(['mov-m1-deb', 'mov-m2-cred'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc1, lanc2],
      [mov1Debito, mov2Credito],
    )

    // Deve produzir 2 pares (um para cada movimento selecionado)
    expect(pairs.length).toBe(2)
    expect(pairs.every((p) => p.isGroup === true)).toBe(true)
    // Lançamento principal é o de maior valor (lanc-n1 com 3000 > 500)
    expect(pairs.every((p) => p.lancamentoId === 'lanc-n1')).toBe(true)
    // lancamentoIds deve conter todos os membros do grupo
    expect(pairs[0].lancamentoIds).toEqual(expect.arrayContaining(['lanc-n1', 'lanc-n2']))
    expect(pairs[1].lancamentoIds).toEqual(expect.arrayContaining(['lanc-n1', 'lanc-n2']))
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('mov-m1-deb')
    expect(pairedMovIds).toContain('mov-m2-cred')
  })

  it('Passada agrupada N lançamentos x M movimentos (sinais opostos): líquidos diferentes além de ±0,01 não geram match', () => {
    // Grupo com liquidacao_id = 'liq-diff':
    // Lançamento 1: R$ 3.000,00 (Débito)
    // Lançamento 2: R$ 500,00 (Débito)
    // Saldo líquido dos lançamentos: -3.500
    //
    // Movimentos bancários:
    // Movimento 1: R$ 4.500,00 (Débito)
    // Movimento 2: R$ 900,00 (Crédito)
    // Saldo líquido dos movimentos: +900 - 4500 = -3.600 != -3.500 (diferença de R$ 100,00)
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-diff-1',
      valor: -3000.0,
      valor_liquidacao: 3000.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-diff',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-diff-2',
      valor: -500.0,
      valor_liquidacao: 500.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-diff',
    }

    const mov1Debito: ItemConciliacaoMovimento = {
      id: 'mov-diff-1',
      valor: -4500.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov2Credito: ItemConciliacaoMovimento = {
      id: 'mov-diff-2',
      valor: 900.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }

    const selectedLancamentos = new Set(['lanc-diff-1', 'lanc-diff-2'])
    const selectedMovimentos = new Set(['mov-diff-1', 'mov-diff-2'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc1, lanc2],
      [mov1Debito, mov2Credito],
    )

    // Não deve casar nem produzir pares
    expect(pairs.length).toBe(0)
  })

  it('Passada agrupada N lançamentos x M movimentos (sinais opostos): exclui membros com tipo_origem = ajuste_liquidacao da soma líquida', () => {
    // Grupo com liquidacao_id = 'liq-ajuste-test':
    // Lançamento 1: R$ 2.000,00 (Débito)
    // Lançamento 2: R$ 400,00 (Débito)
    // Lançamento 3: R$ 50,00 (Débito) com tipo_origem = 'ajuste_liquidacao' (deve ser ignorado)
    // Saldo líquido dos pagantes: -2.000 - 400 = -2.400
    //
    // Movimentos bancários:
    // Movimento 1: R$ 3.000,00 (Débito)
    // Movimento 2: R$ 600,00 (Crédito)
    // Saldo líquido dos movimentos: +600 - 3000 = -2.400
    const lanc1: ItemConciliacaoLancamento = {
      id: 'lanc-aj-1',
      valor: -2000.0,
      valor_liquidacao: 2000.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-ajuste-test',
    }
    const lanc2: ItemConciliacaoLancamento = {
      id: 'lanc-aj-2',
      valor: -400.0,
      valor_liquidacao: 400.0,
      tipo: 'Debito',
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-ajuste-test',
    }
    const lancAjuste: ItemConciliacaoLancamento = {
      id: 'lanc-aj-ajuste',
      valor: -50.0,
      valor_liquidacao: 50.0,
      tipo: 'Debito',
      tipo_origem: 'ajuste_liquidacao', // Excluído da soma
      data: '2026-10-10',
      data_liquidacao: '2026-10-10',
      liquidacao_id: 'liq-ajuste-test',
    }

    const mov1Debito: ItemConciliacaoMovimento = {
      id: 'mov-aj-1',
      valor: -3000.0,
      tipo: 'Debito',
      data: '2026-10-10',
    }
    const mov2Credito: ItemConciliacaoMovimento = {
      id: 'mov-aj-2',
      valor: 600.0,
      tipo: 'Credito',
      data: '2026-10-10',
    }

    const selectedLancamentos = new Set(['lanc-aj-1', 'lanc-aj-2', 'lanc-aj-ajuste'])
    const selectedMovimentos = new Set(['mov-aj-1', 'mov-aj-2'])

    const pairs = encontrarParesEGruposConciliacao(
      selectedLancamentos,
      selectedMovimentos,
      [lanc1, lanc2, lancAjuste],
      [mov1Debito, mov2Credito],
    )

    // Se o ajuste não fosse excluído, a soma seria -2.450 e não casaria com -2.400.
    // Como foi excluído, o match deve ocorrer gerando 2 pares.
    expect(pairs.length).toBe(2)
    expect(pairs.every((p) => p.isGroup === true)).toBe(true)
    expect(pairs.every((p) => p.lancamentoId === 'lanc-aj-1')).toBe(true) // maior valor (2000)
    expect(pairs[0].lancamentoIds).toEqual(
      expect.arrayContaining(['lanc-aj-1', 'lanc-aj-2', 'lanc-aj-ajuste']),
    )
    const pairedMovIds = pairs.map((p) => p.movimentoId)
    expect(pairedMovIds).toContain('mov-aj-1')
    expect(pairedMovIds).toContain('mov-aj-2')
  })

  describe('Passada final M lançamentos por N movimentos (M >= 2, N >= 2)', () => {
    // Teste 1: cenário real confirmado: lançamento de 223.99 com sua própria liquidação + grupo de 2 ou mais lançamentos totalizando 1555.10 compartilhando liquidacao_id, contra movimentos de 1331.11 e 447.98
    it('Teste 1: cenário real confirmado - 223.99 avulso + grupo de 1555.10 vs movimentos de 1331.11 e 447.98 (total 1779.09) dentro da tolerância de data', () => {
      // Total dos lançamentos: 223.99 + 1000.00 + 555.10 = 1779.09 (todos Débito)
      const lancAvulso: ItemConciliacaoLancamento = {
        id: 'lanc-avulso-223',
        valor: -223.99,
        valor_liquidacao: 223.99,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-avulso',
      }
      const lancGrupo1: ItemConciliacaoLancamento = {
        id: 'lanc-grp-1',
        valor: -1000.0,
        valor_liquidacao: 1000.0,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }
      const lancGrupo2: ItemConciliacaoLancamento = {
        id: 'lanc-grp-2',
        valor: -555.1,
        valor_liquidacao: 555.1,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }

      // Total dos movimentos: -1331.11 + -447.98 = -1779.09 (ambos Débito)
      const mov1: ItemConciliacaoMovimento = {
        id: 'mov-1331',
        valor: -1331.11,
        tipo: 'Debito',
        data: '2026-10-16',
      }
      const mov2: ItemConciliacaoMovimento = {
        id: 'mov-447',
        valor: -447.98,
        tipo: 'Debito',
        data: '2026-10-15',
      }

      const selectedLancamentos = new Set(['lanc-avulso-223', 'lanc-grp-1', 'lanc-grp-2'])
      const selectedMovimentos = new Set(['mov-1331', 'mov-447'])

      const pairs = encontrarParesEGruposConciliacao(
        selectedLancamentos,
        selectedMovimentos,
        [lancAvulso, lancGrupo1, lancGrupo2],
        [mov1, mov2],
      )

      // Deve produzir exatamente 1 par por movimento (2 pares no total)
      expect(pairs.length).toBe(2)
      expect(pairs.every((p) => p.isGroup === true)).toBe(true)
      // Maior valor é lanc-grp-1 (1000.00)
      expect(pairs.every((p) => p.lancamentoId === 'lanc-grp-1')).toBe(true)
      // Cada par deve carregar TODOS os lançamentos_ids
      const allExpectedLancs = ['lanc-avulso-223', 'lanc-grp-1', 'lanc-grp-2']
      expect(pairs[0].lancamentoIds).toEqual(expect.arrayContaining(allExpectedLancs))
      expect(pairs[1].lancamentoIds).toEqual(expect.arrayContaining(allExpectedLancs))
      expect(pairs[0].lancamentoIds?.length).toBe(3)
      expect(pairs[1].lancamentoIds?.length).toBe(3)

      const pairedMovIds = pairs.map((p) => p.movimentoId)
      expect(pairedMovIds).toContain('mov-1331')
      expect(pairedMovIds).toContain('mov-447')
    })

    // Teste 2: controle negativo - mesma configuração com totais divergindo em mais de 0.01 não deve produzir pares
    it('Teste 2: controle negativo - totais divergentes além de ±0,01 não produzem pares', () => {
      const lancAvulso: ItemConciliacaoLancamento = {
        id: 'lanc-avulso-223',
        valor: -223.99,
        valor_liquidacao: 223.99,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-avulso',
      }
      const lancGrupo1: ItemConciliacaoLancamento = {
        id: 'lanc-grp-1',
        valor: -1000.0,
        valor_liquidacao: 1000.0,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }
      const lancGrupo2: ItemConciliacaoLancamento = {
        id: 'lanc-grp-2',
        valor: -555.1,
        valor_liquidacao: 555.1,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }

      // Movimentos totalizam -1785.00 (divergência de ~5.91)
      const mov1: ItemConciliacaoMovimento = {
        id: 'mov-1331',
        valor: -1335.0,
        tipo: 'Debito',
        data: '2026-10-16',
      }
      const mov2: ItemConciliacaoMovimento = {
        id: 'mov-447',
        valor: -450.0,
        tipo: 'Debito',
        data: '2026-10-15',
      }

      const selectedLancamentos = new Set(['lanc-avulso-223', 'lanc-grp-1', 'lanc-grp-2'])
      const selectedMovimentos = new Set(['mov-1331', 'mov-447'])

      const pairs = encontrarParesEGruposConciliacao(
        selectedLancamentos,
        selectedMovimentos,
        [lancAvulso, lancGrupo1, lancGrupo2],
        [mov1, mov2],
      )

      expect(pairs.length).toBe(0)
    })

    // Teste 3: controle negativo - mesma configuração com datas além da tolerância de ±3 dias não deve produzir pares
    it('Teste 3: controle negativo - movimentos com datas além de ±3 dias da âncora não produzem pares', () => {
      const lancAvulso: ItemConciliacaoLancamento = {
        id: 'lanc-avulso-223',
        valor: -223.99,
        valor_liquidacao: 223.99,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-avulso',
      }
      const lancGrupo1: ItemConciliacaoLancamento = {
        id: 'lanc-grp-1',
        valor: -1000.0,
        valor_liquidacao: 1000.0,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }
      const lancGrupo2: ItemConciliacaoLancamento = {
        id: 'lanc-grp-2',
        valor: -555.1,
        valor_liquidacao: 555.1,
        tipo: 'Debito',
        data: '2026-10-15',
        data_liquidacao: '2026-10-15',
        liquidacao_id: 'liq-compartilhada-1555',
      }

      // Um dos movimentos está a mais de 3 dias de distância (ex.: 2026-10-25 vs 2026-10-15)
      const mov1: ItemConciliacaoMovimento = {
        id: 'mov-1331',
        valor: -1331.11,
        tipo: 'Debito',
        data: '2026-10-25',
      }
      const mov2: ItemConciliacaoMovimento = {
        id: 'mov-447',
        valor: -447.98,
        tipo: 'Debito',
        data: '2026-10-15',
      }

      const selectedLancamentos = new Set(['lanc-avulso-223', 'lanc-grp-1', 'lanc-grp-2'])
      const selectedMovimentos = new Set(['mov-1331', 'mov-447'])

      const pairs = encontrarParesEGruposConciliacao(
        selectedLancamentos,
        selectedMovimentos,
        [lancAvulso, lancGrupo1, lancGrupo2],
        [mov1, mov2],
      )

      expect(pairs.length).toBe(0)
    })

    // Teste 4: guard de regressão - quando uma passada anterior 1:1 já forma pares, a nova passada não deve alterar ou duplicá-los
    it('Teste 4: guard de regressão - emparelhamento 1:1 anterior não é duplicado nem corrompido pela nova passada', () => {
      // 2 lançamentos e 2 movimentos onde cada um casa perfeitamente 1:1 por valor exato
      const lanc1: ItemConciliacaoLancamento = {
        id: 'lanc-exact-1',
        valor: 150.0,
        tipo: 'Credito',
        data: '2026-10-15',
      }
      const lanc2: ItemConciliacaoLancamento = {
        id: 'lanc-exact-2',
        valor: 350.0,
        tipo: 'Credito',
        data: '2026-10-15',
      }

      const mov1: ItemConciliacaoMovimento = {
        id: 'mov-exact-1',
        valor: 150.0,
        tipo: 'Credito',
        data: '2026-10-15',
      }
      const mov2: ItemConciliacaoMovimento = {
        id: 'mov-exact-2',
        valor: 350.0,
        tipo: 'Credito',
        data: '2026-10-15',
      }

      const selectedLancamentos = new Set(['lanc-exact-1', 'lanc-exact-2'])
      const selectedMovimentos = new Set(['mov-exact-1', 'mov-exact-2'])

      const pairs = encontrarParesEGruposConciliacao(
        selectedLancamentos,
        selectedMovimentos,
        [lanc1, lanc2],
        [mov1, mov2],
      )

      // Deve produzir exatamente 2 pares 1:1 normais (isGroup: false), sem duplicações
      expect(pairs.length).toBe(2)
      expect(pairs.every((p) => p.isGroup === false)).toBe(true)

      const pair1 = pairs.find((p) => p.lancamentoId === 'lanc-exact-1')
      const pair2 = pairs.find((p) => p.lancamentoId === 'lanc-exact-2')

      expect(pair1).toBeDefined()
      expect(pair1?.movimentoId).toBe('mov-exact-1')
      expect(pair1?.lancamentoIds).toEqual(['lanc-exact-1'])

      expect(pair2).toBeDefined()
      expect(pair2?.movimentoId).toBe('mov-exact-2')
      expect(pair2?.lancamentoIds).toEqual(['lanc-exact-2'])
    })
  })
})

describe('valor que circula no banco (caso Mútuo10112025SD, 22/10/2026)', () => {
  const base = { tipo: 'Credito', data: '2026-10-22', data_liquidacao: '2026-10-22' }
  const lancs = [
    { ...base, id: 'u1', valor: 1139.29, valor_liquidacao: 1139.29, liquidacao_id: 'liq_a' },
    ...[1, 2, 3, 4].map((i) => ({
      ...base,
      id: `g4_${i}`,
      valor: 1302.28,
      valor_liquidacao: 1302.28,
      liquidacao_id: 'liq_b',
    })),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({
      ...base,
      id: `g9_${i}`,
      valor: 5553.91,
      valor_liquidacao: 5553.91,
      liquidacao_id: 'liq_c',
    })),
    // liquidado com R$ 0,05 de desconto: a face é 5.553,91, o banco viu 5.553,86
    { ...base, id: 'g9_9', valor: 5553.91, valor_liquidacao: 5553.86, liquidacao_id: 'liq_c' },
  ]
  const mov = { id: 'm1', valor: 56333.55, tipo: 'Credito', data: '2026-10-22' }

  it('forma o grupo N→1 pelo valor liquidado, não pelo valor de face', () => {
    const pares = encontrarParesEGruposConciliacao(
      new Set(lancs.map((l) => l.id)),
      new Set(['m1']),
      lancs,
      [mov],
    )
    expect(pares).toHaveLength(1)
    expect(pares[0].movimentoId).toBe('m1')
    expect(new Set(pares[0].lancamentoIds)).toEqual(new Set(lancs.map((l) => l.id)))
  })

  it('ajuste de liquidação vale zero; valor_liquidacao zerado cai no valor', () => {
    expect(
      valorQueCircula({ valor: 0.05, valor_liquidacao: 0, tipo_origem: 'ajuste_liquidacao' }),
    ).toBe(0)
    expect(valorQueCircula({ valor: -10, valor_liquidacao: 0 })).toBe(10)
    expect(valorQueCircula({ valor: 5553.91, valor_liquidacao: 5553.86 })).toBe(5553.86)
  })
})

describe('pares 1:1 com diferença de 1 centavo (caso Sicredi 15/12/2026)', () => {
  // PIX R58-028 85,53 x extrato 85,52 e PIX R58-000 103,00 x extrato 103,01.
  // A soma fecha (188,53) e a passada M×N mandava os dois lançamentos contra
  // cada movimento; o servidor recusava 188,53 x 103,01.
  const lancs: ItemConciliacaoLancamento[] = [
    { id: 'r58-028', valor: 85.53, tipo: 'Credito', data: '2026-12-15' },
    { id: 'r58-000', valor: 103.0, tipo: 'Credito', data: '2026-12-15' },
  ]
  const movs: ItemConciliacaoMovimento[] = [
    { id: 'pix-driele', valor: 85.52, tipo: 'Credito', data: '2026-12-15' },
    { id: 'pix-raquel', valor: 103.01, tipo: 'Credito', data: '2026-12-15' },
  ]

  it('forma dois pares 1:1, um lançamento por movimento', () => {
    const pares = encontrarParesEGruposConciliacao(
      new Set(['r58-028', 'r58-000']),
      new Set(['pix-driele', 'pix-raquel']),
      lancs,
      movs,
    )
    expect(pares).toHaveLength(2)
    const porMov = Object.fromEntries(pares.map((p) => [p.movimentoId, p.lancamentoIds]))
    expect(porMov['pix-driele']).toEqual(['r58-028'])
    expect(porMov['pix-raquel']).toEqual(['r58-000'])
    expect(pares.every((p) => !p.isGroup)).toBe(true)
  })

  it('não casa quando a diferença passa de 1 centavo', () => {
    const pares = encontrarParesEGruposConciliacao(
      new Set(['r58-028', 'r58-000']),
      new Set(['pix-driele', 'pix-raquel']),
      [
        { id: 'r58-028', valor: 85.6, tipo: 'Credito', data: '2026-12-15' },
        { id: 'r58-000', valor: 103.0, tipo: 'Credito', data: '2026-12-15' },
      ],
      movs,
    )
    expect(pares.some((p) => p.movimentoId === 'pix-driele' && !p.isGroup)).toBe(false)
  })
})
