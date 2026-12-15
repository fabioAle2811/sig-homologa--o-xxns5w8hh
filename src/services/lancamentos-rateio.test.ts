import { describe, it, expect } from 'vitest'
import {
  calcularParcelasRateio,
  validarPercentuaisRateio,
  classificarLancamentoRateio,
  isLancamentoRateioMaster,
  isLancamentoRateioParcela,
  resolverFilialPorDestino,
  FILIAIS_RATEIO,
  FILIAIS_RATEIO_MAPEAMENTO,
  type RateioPercentualItem,
  type FilialRecordMinimal,
} from './lancamentosRateio'
import type { Lancamento } from '../types/lancamentos'

describe('lancamentosRateio service', () => {
  describe('calcularParcelasRateio', () => {
    it('aloca a diferença residual de centavos na última parcela para somar exatamente o total (caso de dízima)', () => {
      const valorTotal = 100
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.33 },
        { filial: 'Spazio', percentual: 33.33 },
        { filial: 'BSide', percentual: 33.34 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas).toHaveLength(3)
      expect(parcelas[0].valor).toBe(33.33)
      expect(parcelas[1].valor).toBe(33.33)
      expect(parcelas[2].valor).toBe(33.34)

      const somaValores = parcelas.reduce((acc, p) => acc + p.valor, 0)
      expect(Math.round(somaValores * 100) / 100).toBe(100)
    })

    it('aloca sobras de centavos na última parcela quando há arredondamento', () => {
      // Exemplo: 100.00 dividido em 3 partes de 33.33, 33.33, 33.34 sobre valor 50.00
      // 50 * 0.3333 = 16.665 -> 16.67
      // 50 * 0.3333 = 16.665 -> 16.67
      // Soma inicial = 33.34. Restam 50.00 - 33.34 = 16.66 na última parcela.
      const valorTotal = 50
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.33 },
        { filial: 'Spazio', percentual: 33.33 },
        { filial: 'BSide', percentual: 33.34 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas).toHaveLength(3)
      expect(parcelas[0].valor).toBe(16.67)
      expect(parcelas[1].valor).toBe(16.67)
      expect(parcelas[2].valor).toBe(16.66)

      const somaValores = parcelas.reduce((acc, p) => acc + p.valor, 0)
      expect(Math.round(somaValores * 100) / 100).toBe(50)
    })

    it('retorna array vazio para lista vazia de percentuais', () => {
      expect(calcularParcelasRateio(100, [])).toEqual([])
    })

    it('calcula divisões exatas corretamente', () => {
      const valorTotal = 1500
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 50 },
        { filial: 'Spazio', percentual: 30 },
        { filial: 'BSide', percentual: 20 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas[0].valor).toBe(750)
      expect(parcelas[1].valor).toBe(450)
      expect(parcelas[2].valor).toBe(300)
      expect(parcelas.reduce((acc, p) => acc + p.valor, 0)).toBe(1500)
    })

    it('NUNCA atribui centavos residuais a filiais com 0% (caso do print: 197.77 com 50/50/0)', () => {
      // Caso exato do relatório do usuário:
      // Total R$ 197,77, Santo Disco 50%, Spazio 50%, BSide 0%
      // Antes: Santo Disco = 98.89, Spazio = 98.89, BSide = -0.01 (erro!)
      // Agora: Santo Disco = 98.89, Spazio = 98.88, BSide = 0.00
      const valorTotal = 197.77
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 50 },
        { filial: 'Spazio', percentual: 50 },
        { filial: 'BSide', percentual: 0 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas).toHaveLength(3)
      expect(parcelas[0].filial).toBe('Santo Disco')
      expect(parcelas[0].valor).toBe(98.89)

      expect(parcelas[1].filial).toBe('Spazio')
      expect(parcelas[1].valor).toBe(98.88)

      expect(parcelas[2].filial).toBe('BSide')
      expect(parcelas[2].valor).toBe(0)

      const somaValores = parcelas.reduce((acc, p) => acc + p.valor, 0)
      expect(Math.round(somaValores * 100) / 100).toBe(197.77)
    })

    it('filial com 0% no início ou no meio também fica com 0.00 exatos e a última positiva absorve o residual', () => {
      const valorTotal = 197.77
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 0 },
        { filial: 'Spazio', percentual: 50 },
        { filial: 'BSide', percentual: 50 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas[0].valor).toBe(0)
      expect(parcelas[1].valor).toBe(98.89)
      expect(parcelas[2].valor).toBe(98.88)

      const somaValores = parcelas.reduce((acc, p) => acc + p.valor, 0)
      expect(Math.round(somaValores * 100) / 100).toBe(197.77)
    })

    it('fecha exatamente o total do lote em divisões ímpares (ex.: 100 com 33.33/33.33/33.34)', () => {
      const valorTotal = 197.77
      const percentuais: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.33 },
        { filial: 'Spazio', percentual: 33.33 },
        { filial: 'BSide', percentual: 33.34 },
      ]

      const parcelas = calcularParcelasRateio(valorTotal, percentuais)

      expect(parcelas[0].valor).toBe(65.92)
      expect(parcelas[1].valor).toBe(65.92)
      expect(parcelas[2].valor).toBe(65.93)

      const somaValores = parcelas.reduce((acc, p) => acc + p.valor, 0)
      expect(Math.round(somaValores * 100) / 100).toBe(197.77)
    })
  })

  describe('validarPercentuaisRateio', () => {
    it('retorna null quando a soma dos percentuais é exatamente 100', () => {
      const valido: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.33 },
        { filial: 'Spazio', percentual: 33.33 },
        { filial: 'BSide', percentual: 33.34 },
      ]
      expect(validarPercentuaisRateio(valido)).toBeNull()

      const outroValido: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 50 },
        { filial: 'Spazio', percentual: 25 },
        { filial: 'BSide', percentual: 25 },
      ]
      expect(validarPercentuaisRateio(outroValido)).toBeNull()
    })

    it('retorna mensagem em PT-BR quando a soma é 99.99', () => {
      const invalido: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.33 },
        { filial: 'Spazio', percentual: 33.33 },
        { filial: 'BSide', percentual: 33.33 },
      ]
      expect(validarPercentuaisRateio(invalido)).toBe(
        'A soma dos percentuais deve ser exatamente 100',
      )
    })

    it('retorna mensagem em PT-BR quando a soma é 100.01', () => {
      const invalido: RateioPercentualItem[] = [
        { filial: 'Santo Disco', percentual: 33.34 },
        { filial: 'Spazio', percentual: 33.34 },
        { filial: 'BSide', percentual: 33.33 },
      ]
      expect(validarPercentuaisRateio(invalido)).toBe(
        'A soma dos percentuais deve ser exatamente 100',
      )
    })
  })

  describe('classificação de rateio e simulação de listagem', () => {
    const mockMaster: Lancamento = {
      id: 'master-1',
      data: '2025-05-01',
      conta: 'conta-1',
      filial: 'Santo Disco',
      valor: 1000,
      tipo: 'Debito',
      descricao: 'Despesa Administrativa Central',
      conciliado: false,
      created_at: '2025-05-01T00:00:00Z',
      updated_at: '2025-05-01T00:00:00Z',
      is_rateio_master: true,
      origem_rateio: null,
    }

    const mockParcela1: Lancamento = {
      id: 'parcel-1',
      data: '2025-05-01',
      conta: 'conta-1',
      filial: 'Santo Disco',
      valor: 500,
      tipo: 'Debito',
      descricao: 'Despesa Administrativa Central - Santo Disco',
      conciliado: false,
      created_at: '2025-05-01T00:00:00Z',
      updated_at: '2025-05-01T00:00:00Z',
      is_rateio_master: false,
      origem_rateio: 'master-1',
    }

    const mockParcela2: Lancamento = {
      id: 'parcel-2',
      data: '2025-05-01',
      conta: 'conta-1',
      filial: 'Spazio',
      valor: 500,
      tipo: 'Debito',
      descricao: 'Despesa Administrativa Central - Spazio',
      conciliado: false,
      created_at: '2025-05-01T00:00:00Z',
      updated_at: '2025-05-01T00:00:00Z',
      is_rateio_master: false,
      origem_rateio: 'master-1',
    }

    const mockComum: Lancamento = {
      id: 'comum-1',
      data: '2025-05-01',
      conta: 'conta-2',
      filial: 'BSide',
      valor: 200,
      tipo: 'Debito',
      descricao: 'Material de escritório BSide',
      conciliado: false,
      created_at: '2025-05-01T00:00:00Z',
      updated_at: '2025-05-01T00:00:00Z',
    }

    it('classificarLancamentoRateio identifica master, parcel e comum', () => {
      expect(classificarLancamentoRateio(mockMaster)).toBe('master')
      expect(classificarLancamentoRateio(mockParcela1)).toBe('parcel')
      expect(classificarLancamentoRateio(mockComum)).toBe('comum')
    })

    it('isLancamentoRateioMaster e isLancamentoRateioParcela verificam corretamente', () => {
      expect(isLancamentoRateioMaster(mockMaster)).toBe(true)
      expect(isLancamentoRateioMaster(mockParcela1)).toBe(false)
      expect(isLancamentoRateioMaster(mockComum)).toBe(false)

      expect(isLancamentoRateioParcela(mockMaster)).toBe(false)
      expect(isLancamentoRateioParcela(mockParcela1)).toBe(true)
      expect(isLancamentoRateioParcela(mockParcela2)).toBe(true)
      expect(isLancamentoRateioParcela(mockComum)).toBe(false)
    })

    it('simulação de listagem filtra masters fora e mantém parcelas e lançamentos comuns sem duplicar total', () => {
      const todosLancamentos = [mockMaster, mockParcela1, mockParcela2, mockComum]

      // Na listagem, filtra registros onde is_rateio_master !== true
      const filtrados = todosLancamentos.filter((l) => !isLancamentoRateioMaster(l))

      expect(filtrados).toHaveLength(3)
      expect(filtrados.some((l) => l.id === 'master-1')).toBe(false)
      expect(filtrados.some((l) => l.id === 'parcel-1')).toBe(true)
      expect(filtrados.some((l) => l.id === 'parcel-2')).toBe(true)
      expect(filtrados.some((l) => l.id === 'comum-1')).toBe(true)

      // Total sem o master = 500 + 500 + 200 = 1200
      const total = filtrados.reduce((acc, l) => acc + l.valor, 0)
      expect(total).toBe(1200)

      // Se incluísse o master, inflaria para 2200
      const totalComMaster = todosLancamentos.reduce((acc, l) => acc + l.valor, 0)
      expect(totalComMaster).toBe(2200)
    })
  })

  describe('FILIAIS_RATEIO_MAPEAMENTO e resolverFilialPorDestino', () => {
    const mockFiliais: FilialRecordMinimal[] = [
      { id: 'id-santo-disco', nome: 'Santo Disco' },
      { id: 'alx0niqww620p6p', nome: 'Spazio Santo Disco' },
      { id: 'id-bside', nome: 'BSide' },
    ]

    it('mantém os rótulos de rateio e mapeia para o nome oficial correto', () => {
      expect(FILIAIS_RATEIO).toEqual(['Santo Disco', 'Spazio', 'BSide'])
      expect(FILIAIS_RATEIO_MAPEAMENTO['Santo Disco']).toBe('Santo Disco')
      expect(FILIAIS_RATEIO_MAPEAMENTO['Spazio']).toBe('Spazio Santo Disco')
      expect(FILIAIS_RATEIO_MAPEAMENTO['BSide']).toBe('BSide')
    })

    it('resolve Spazio para o id real de Spazio Santo Disco', () => {
      const resolved = resolverFilialPorDestino('Spazio', mockFiliais)
      expect(resolved).toBe('alx0niqww620p6p')
    })

    it('resolve Santo Disco e BSide para seus respectivos ids', () => {
      expect(resolverFilialPorDestino('Santo Disco', mockFiliais)).toBe('id-santo-disco')
      expect(resolverFilialPorDestino('BSide', mockFiliais)).toBe('id-bside')
    })

    it('NUNCA resolve por correspondência parcial ou prefixo quando o nome oficial não existe', () => {
      // Se a filial oficial mapeada não estiver na lista (ex: apenas 'Spazio Inexistente')
      const filiaisSemOficial: FilialRecordMinimal[] = [
        { id: 'id-qualquer', nome: 'Spazio Parecido Mas Nao Oficial' },
      ]
      expect(resolverFilialPorDestino('Spazio', filiaisSemOficial)).toBeUndefined()
    })

    it('retorna undefined para rótulo não mapeado e que não existe na coleção', () => {
      expect(resolverFilialPorDestino('FilialDesconhecida', mockFiliais)).toBeUndefined()
      expect(resolverFilialPorDestino('', mockFiliais)).toBeUndefined()
      expect(resolverFilialPorDestino(null, mockFiliais)).toBeUndefined()
    })
  })
})
