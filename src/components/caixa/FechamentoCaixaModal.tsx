import React, { useState, useMemo, useEffect } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Textarea } from '@/components/ui/textarea'
import { AlertCircle, Lock, Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react'
import type { DenominacaoNota } from '@/types/caixa'
import { DENOMINACOES_NOTAS } from '@/types/caixa'

interface FechamentoCaixaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  saldoEsperado: number
  onSubmit: (data: {
    notas: Record<DenominacaoNota, number>
    observacao?: string
  }) => Promise<boolean>
  isLoading: boolean
}

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val || 0)
}

export const FechamentoCaixaModal: React.FC<FechamentoCaixaModalProps> = ({
  open,
  onOpenChange,
  saldoEsperado,
  onSubmit,
  isLoading,
}) => {
  const [observacao, setObservacao] = useState<string>('')
  const [quantidades, setQuantidades] = useState<Record<DenominacaoNota, string>>({
    '2': '0',
    '5': '0',
    '10': '0',
    '20': '0',
    '50': '0',
    '100': '0',
    '200': '0',
  })
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setObservacao('')
      setQuantidades({
        '2': '0',
        '5': '0',
        '10': '0',
        '20': '0',
        '50': '0',
        '100': '0',
        '200': '0',
      })
      setErrorMessage(null)
    }
  }, [open])

  const handleQtyChange = (denominacao: DenominacaoNota, value: string) => {
    const clean = value.replace(/[^0-9]/g, '')
    setQuantidades((prev) => ({
      ...prev,
      [denominacao]: clean,
    }))
    setErrorMessage(null)
  }

  // Subtotais por denominação
  const linhaTotais = useMemo(() => {
    const totais: Record<DenominacaoNota, number> = {
      '2': 0,
      '5': 0,
      '10': 0,
      '20': 0,
      '50': 0,
      '100': 0,
      '200': 0,
    }
    for (const d of DENOMINACOES_NOTAS) {
      const q = parseInt(quantidades[d] || '0', 10) || 0
      totais[d] = Number(d) * q
    }
    return totais
  }, [quantidades])

  // Saldo contado
  const saldoContado = useMemo(() => {
    return Object.values(linhaTotais).reduce((sum, current) => sum + current, 0)
  }, [linhaTotais])

  // Diferença: saldoContado - saldoEsperado
  const diferenca = useMemo(() => {
    return Math.round((saldoContado - saldoEsperado) * 100) / 100
  }, [saldoContado, saldoEsperado])

  const temDivergencia = Math.abs(diferenca) > 0.001

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    // Validação estrita das notas
    const notasParsed: Record<DenominacaoNota, number> = {
      '2': 0,
      '5': 0,
      '10': 0,
      '20': 0,
      '50': 0,
      '100': 0,
      '200': 0,
    }

    for (const d of DENOMINACOES_NOTAS) {
      const valStr = quantidades[d]?.trim() || '0'
      const parsed = Number(valStr)
      if (!Number.isInteger(parsed) || parsed < 0) {
        setErrorMessage(
          'Todas as quantidades de notas devem ser números inteiros maiores ou iguais a zero.',
        )
        return
      }
      notasParsed[d] = parsed
    }

    // Regra estrita: Se o contado difere do esperado, observacao é obrigatória
    if (temDivergencia && !observacao.trim()) {
      setErrorMessage(
        'A contagem não confere com o saldo esperado. Informe a justificativa para fechar.',
      )
      return
    }

    const success = await onSubmit({
      notas: notasParsed,
      observacao: observacao.trim() || undefined,
    })

    if (success) {
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-[#1C1917]">
                Fechamento de Caixa
              </DialogTitle>
              <DialogDescription className="text-xs text-[#78716C]">
                Realize a contagem física final das cédulas do caixa para apuração de sobre ou
                falta.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4 pt-2">
          {/* Card Comparativo (Esperado vs Contado) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 bg-stone-50 rounded-xl border border-[#E7E5E4]">
            <div className="space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Saldo Esperado
              </p>
              <p className="text-base font-bold text-[#1C1917] font-mono">
                {formatCurrency(saldoEsperado)}
              </p>
            </div>

            <div className="space-y-0.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Saldo Contado
              </p>
              <p className="text-base font-bold text-[#1C1917] font-mono">
                {formatCurrency(saldoContado)}
              </p>
            </div>

            <div className="space-y-0.5 sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#78716C]">
                Divergência
              </p>
              <div className="flex sm:justify-end">
                {diferenca === 0 ? (
                  <Badge
                    variant="outline"
                    className="bg-emerald-50 text-emerald-700 border-emerald-300 font-semibold gap-1 text-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Exato
                  </Badge>
                ) : diferenca > 0 ? (
                  <Badge
                    variant="outline"
                    className="bg-blue-50 text-blue-700 border-blue-300 font-semibold gap-1 text-xs"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Sobra: +{formatCurrency(diferenca)}
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="bg-rose-50 text-rose-700 border-rose-300 font-semibold gap-1 text-xs"
                  >
                    <AlertCircle className="w-3.5 h-3.5" />
                    Falta: {formatCurrency(diferenca)}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          {/* Tabela de contagem */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-[#1C1917]">
                Contagem de Cédulas (Fechamento) *
              </Label>
              <span className="text-[11px] text-[#78716C]">Denominações em R$</span>
            </div>

            <div className="border border-[#E7E5E4] rounded-lg overflow-hidden bg-white shadow-2xs">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#F5F5F4] border-b border-[#E7E5E4] text-[11px] font-semibold text-[#78716C] uppercase tracking-wider text-left">
                    <th className="py-2 px-3">Cédula</th>
                    <th className="py-2 px-3 text-center">Quantidade</th>
                    <th className="py-2 px-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4]">
                  {DENOMINACOES_NOTAS.map((d) => (
                    <tr key={d} className="hover:bg-stone-50/50">
                      <td className="py-2 px-3 font-medium text-[#1C1917]">R$ {d},00</td>
                      <td className="py-1 px-3 text-center">
                        <Input
                          type="text"
                          inputMode="numeric"
                          min="0"
                          aria-label={`Quantidade de notas de R$ ${d},00`}
                          value={quantidades[d]}
                          onChange={(e) => handleQtyChange(d, e.target.value)}
                          className="h-9 w-24 mx-auto text-center font-mono text-sm focus-visible:ring-1 focus-visible:ring-primary"
                        />
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium text-[#1C1917]">
                        {formatCurrency(linhaTotais[d])}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-[#F5F5F4] border-t-2 border-[#E7E5E4] font-bold text-sm">
                    <td colSpan={2} className="py-3 px-3 text-[#1C1917]">
                      Total Saldo Contado
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-base text-[#1C1917]">
                      {formatCurrency(saldoContado)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Justificativa / Observação */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="fechamento-obs" className="text-xs font-semibold text-[#1C1917]">
                Justificativa / Observação {temDivergencia ? '*' : '(opcional)'}
              </Label>
              {temDivergencia && (
                <span className="text-[11px] text-red-600 font-semibold">
                  Obrigatória devido à divergência
                </span>
              )}
            </div>
            <Textarea
              id="fechamento-obs"
              value={observacao}
              onChange={(e) => {
                setObservacao(e.target.value)
                setErrorMessage(null)
              }}
              placeholder={
                temDivergencia
                  ? 'Informe o motivo da divergência entre a contagem e o saldo esperado...'
                  : 'Observações finais do turno (opcional)...'
              }
              rows={3}
              className={`text-sm ${
                temDivergencia && !observacao.trim()
                  ? 'border-red-300 focus-visible:ring-red-400'
                  : ''
              }`}
            />
          </div>

          {/* Alerta de Erro */}
          {errorMessage && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
              className="h-10 text-sm"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isLoading}
              className="h-10 bg-red-600 hover:bg-red-700 text-white font-medium text-sm gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Fechando Caixa...</span>
                </>
              ) : (
                <span>Confirmar Fechamento</span>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
export default FechamentoCaixaModal
