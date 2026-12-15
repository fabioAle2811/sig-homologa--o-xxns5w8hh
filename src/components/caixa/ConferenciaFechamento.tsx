import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Scale, CheckCircle2, AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react'
import type { CaixaResumoValores } from '@/types/caixa'

interface ConferenciaFechamentoProps {
  resumo: CaixaResumoValores
}

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)

/**
 * Conferência do fechamento: saldo calculado × saldo contado × sobra/falta.
 *
 * É o que faz o caixa fechado valer a pena consultar depois: sem ela o número
 * contado existe no banco mas o operador não vê a diferença.
 *
 * Regra da divergência:
 *   contado > calculado -> SOBRA
 *   contado < calculado -> FALTA
 *   iguais              -> EXATO
 */
export const ConferenciaFechamento: React.FC<ConferenciaFechamentoProps> = ({ resumo }) => {
  const calculado = resumo.saldoEsperado
  const contado = resumo.saldoContado
  const temContagem = typeof contado === 'number'
  const diferenca = temContagem ? (contado as number) - calculado : 0
  const exato = Math.abs(diferenca) < 0.005

  const corContainer = !temContagem
    ? 'border-stone-200 bg-stone-50'
    : exato
      ? 'border-emerald-200 bg-emerald-50'
      : 'border-amber-200 bg-amber-50'

  const corTexto = !temContagem ? 'text-stone-600' : exato ? 'text-emerald-800' : 'text-amber-900'

  const Icone = !temContagem
    ? Scale
    : exato
      ? CheckCircle2
      : diferenca > 0
        ? TrendingUp
        : TrendingDown

  const rotulo = !temContagem
    ? 'Sem contagem registrada'
    : exato
      ? 'Caixa exato — sem divergência'
      : diferenca > 0
        ? `Sobra de ${formatCurrency(Math.abs(diferenca))}`
        : `Falta de ${formatCurrency(Math.abs(diferenca))}`

  return (
    <Card className={`shadow-2xs ${corContainer}`}>
      <CardContent className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Icone className={`w-4 h-4 shrink-0 ${corTexto}`} />
            <span className={`text-[11px] font-semibold uppercase tracking-wider ${corTexto}`}>
              Conferência de fechamento
            </span>
          </div>
          {temContagem && !exato && (
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-amber-800 bg-amber-100 rounded px-1.5 py-0.5">
              <AlertTriangle className="w-3 h-3" />
              conferir
            </span>
          )}
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <p className="text-[10.5px] uppercase tracking-wider text-[#78716C]">Calculado</p>
            <p className="text-base font-bold font-mono text-[#1C1917]">
              {formatCurrency(calculado)}
            </p>
            <p className="text-[10px] text-[#A8A29E] leading-tight">abertura + entradas − saídas</p>
          </div>
          <div>
            <p className="text-[10.5px] uppercase tracking-wider text-[#78716C]">Contado</p>
            <p className="text-base font-bold font-mono text-[#1C1917]">
              {temContagem ? formatCurrency(contado as number) : '—'}
            </p>
            <p className="text-[10px] text-[#A8A29E] leading-tight">contagem de fechamento</p>
          </div>
          <div>
            <p className="text-[10.5px] uppercase tracking-wider text-[#78716C]">Diferença</p>
            <p className={`text-base font-bold font-mono ${corTexto}`}>
              {temContagem ? `${diferenca > 0 ? '+' : ''}${formatCurrency(diferenca)}` : '—'}
            </p>
            <p className="text-[10px] text-[#A8A29E] leading-tight">{rotulo}</p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default ConferenciaFechamento
