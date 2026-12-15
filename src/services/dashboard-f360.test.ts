import { describe, it, expect } from 'vitest'
import {
  calcularMetricasHoje,
  isLancamentoTransferencia,
  type LancamentoHojeItem,
} from './dashboard-f360'

describe('Exclusão de transferências no card Hoje do Dashboard', () => {
  const hoje = '2026-10-29'

  describe('isLancamentoTransferencia', () => {
    it('deve identificar como transferência quando tipo_pgto é Transferencia (sem acento)', () => {
      const lanc: LancamentoHojeItem = {
        tipo_pgto: 'Transferencia',
      }
      expect(isLancamentoTransferencia(lanc)).toBe(true)
    })

    it('deve identificar como transferência quando tipo_pgto é Transferência (com acento)', () => {
      const lanc: LancamentoHojeItem = {
        tipo_pgto: 'Transferência',
      }
      expect(isLancamentoTransferencia(lanc)).toBe(true)
    })

    it('deve identificar como transferência quando transferencia_id está preenchido', () => {
      const lanc: LancamentoHojeItem = {
        transferencia_id: 'transf_ip76a2f4708ftome',
      }
      expect(isLancamentoTransferencia(lanc)).toBe(true)
    })

    it('deve identificar como transferência quando tipo_pgto é Transferencia E transferencia_id está preenchido', () => {
      const lanc: LancamentoHojeItem = {
        tipo_pgto: 'Transferencia',
        transferencia_id: 'transf_ip76a2f4708ftome',
      }
      expect(isLancamentoTransferencia(lanc)).toBe(true)
    })

    it('NÃO deve identificar como transferência lançamentos comuns (PIX, Boleto, etc)', () => {
      expect(isLancamentoTransferencia({ tipo_pgto: 'PIX' })).toBe(false)
      expect(isLancamentoTransferencia({ tipo_pgto: 'Boleto' })).toBe(false)
      expect(isLancamentoTransferencia({ tipo_pgto: 'Cartão de Crédito' })).toBe(false)
      expect(isLancamentoTransferencia({ tipo_pgto: 'Debito Automatico' })).toBe(false)
      expect(isLancamentoTransferencia({})).toBe(false)
      expect(isLancamentoTransferencia({ transferencia_id: '' })).toBe(false)
    })
  })

  describe('calcularMetricasHoje', () => {
    it('deve excluir transferências de ontem nos quatro números (Recebido, A Receber, Pago, A Pagar)', () => {
      const lancamentos: LancamentoHojeItem[] = [
        // 1. Recebido real (legítimo)
        {
          id: 'rec_real_1',
          tipo: 'Credito',
          valor: 1200.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'PIX',
        },
        // 2. Par de transferência 50k - Crédito (iFood -> Sicredi Spazio)
        {
          id: 'transf_cred_50k',
          tipo: 'Credito',
          valor: 50000.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_ip76a2f4708ftome',
        },
        // 3. Par de transferência 50k - Débito (Sicredi Spazio)
        {
          id: 'transf_deb_50k',
          tipo: 'Debito',
          valor: 50000.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_ip76a2f4708ftome',
        },
        // 4. Par de transferência 7.865,55 - Crédito (Santo Disco)
        {
          id: 'transf_cred_7k',
          tipo: 'Credito',
          valor: 7865.55,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_w7qzvaflpdqw1866',
        },
        // 5. Par de transferência 7.865,55 - Débito (Santo Disco)
        {
          id: 'transf_deb_7k',
          tipo: 'Debito',
          valor: 7865.55,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_w7qzvaflpdqw1866',
        },
        // 6. Pago real (legítimo: camisetas 1574.70 + sehal 24.00)
        {
          id: 'pago_real_1',
          tipo: 'Debito',
          valor: 1574.7,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'PIX',
        },
        {
          id: 'pago_real_2',
          tipo: 'Debito',
          valor: 24.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'PIX',
        },
        // 7. A Receber pendente legítimo
        {
          id: 'a_receber_real',
          tipo: 'Credito',
          valor: 350.0,
          liquidado: false,
          vencimento: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Boleto',
        },
        // 8. A Receber transferência pendente (NÃO deve entrar)
        {
          id: 'transf_a_receber_pendente',
          tipo: 'Credito',
          valor: 10000.0,
          liquidado: false,
          vencimento: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
        },
        // 9. A Pagar pendente legítimo
        {
          id: 'a_pagar_real',
          tipo: 'Debito',
          valor: 450.0,
          liquidado: false,
          vencimento: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Boleto',
        },
        // 10. A Pagar transferência pendente (NÃO deve entrar)
        {
          id: 'transf_a_pagar_pendente',
          tipo: 'Debito',
          valor: 10000.0,
          liquidado: false,
          vencimento: '2026-10-29 00:00:00.000Z',
          transferencia_id: 'transf_pending_abc',
        },
      ]

      const metricas = calcularMetricasHoje(lancamentos, hoje)

      // Recebido: somente rec_real_1 (1200.00) — sem os 50k e sem os 7865.55
      expect(metricas.recebidoHoje).toBe(1200.0)

      // Pago: pago_real_1 (1574.70) + pago_real_2 (24.00) = 1598.70 — sem os 50k e sem os 7865.55
      expect(metricas.pagoHoje).toBeCloseTo(1598.7, 2)

      // A Receber: somente a_receber_real (350.00) — sem os 10k
      expect(metricas.aReceberHoje).toBe(350.0)

      // A Pagar: somente a_pagar_real (450.00) — sem os 10k
      expect(metricas.aPagarHoje).toBe(450.0)
    })

    it('deve reproduzir o caso exato do usuário: 50.000 de transferência em Spazio não entra em Recebido nem em Pago', () => {
      // No cenário da screenshot (filial Spazio):
      // Recebido tinha apenas o par da transferência (+50.000)
      // Pago tinha 58.168,45 (50.000 de transferência + 8.168,45 de despesas reais pagas)
      const lancamentosSpazio: LancamentoHojeItem[] = [
        {
          id: 'f6adjjvh36pra80',
          tipo: 'Credito',
          valor: 50000.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_ip76a2f4708ftome',
        },
        {
          id: 'g6reoraoc7pcsug',
          tipo: 'Debito',
          valor: 50000.0,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Transferencia',
          transferencia_id: 'transf_ip76a2f4708ftome',
        },
        {
          id: 'despesas_reais',
          tipo: 'Debito',
          valor: 8168.45,
          liquidado: true,
          data_liquidacao: '2026-10-29 00:00:00.000Z',
          tipo_pgto: 'Debito Automatico',
        },
      ]

      const metricas = calcularMetricasHoje(lancamentosSpazio, hoje)

      // Com a exclusão, Recebido Hoje deve ser 0 (não R$ 50.000,00)
      expect(metricas.recebidoHoje).toBe(0)
      // E Pago Hoje deve ser 8.168,45 (não R$ 58.168,45)
      expect(metricas.pagoHoje).toBeCloseTo(8168.45, 2)
    })
  })
})
