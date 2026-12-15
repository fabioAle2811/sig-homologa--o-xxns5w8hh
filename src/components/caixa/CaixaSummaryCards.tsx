import React from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { ArrowDownLeft, ArrowUpRight, Scale, Wallet, Banknote, Info } from 'lucide-react'
import type { CaixaResumoValores } from '@/types/caixa'

interface CaixaSummaryCardsProps {
  resumo: CaixaResumoValores
  onOpenVendas?: () => void
}

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)

const formatDia = (iso?: string | null): string => {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}`
}

export const CaixaSummaryCards: React.FC<CaixaSummaryCardsProps> = ({ resumo, onOpenVendas }) => {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Saldo Inicial */}
        <Card className="border-[#E7E5E4] shadow-2xs bg-white">
          <CardContent className="p-4 flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                Saldo Inicial
              </p>
              <p className="text-xl font-bold tracking-tight text-[#1C1917]">
                {formatCurrency(resumo.saldoInicial)}
              </p>
              <p className="text-[10.5px] text-[#A8A29E]">contagem de abertura</p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-stone-100 text-stone-700 flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* Suprimentos */}
        <Card className="border-[#E7E5E4] shadow-2xs bg-white">
          <CardContent className="p-4 flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                Suprimentos
              </p>
              <p className="text-xl font-bold tracking-tight text-emerald-600">
                +{formatCurrency(resumo.entradas)}
              </p>
              <p className="text-[10.5px] text-[#A8A29E]">repique · caixinha · aporte</p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <ArrowDownLeft className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* Saídas */}
        <Card className="border-[#E7E5E4] shadow-2xs bg-white">
          <CardContent className="p-4 flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#78716C]">
                Saídas
              </p>
              <p className="text-xl font-bold tracking-tight text-rose-600">
                -{formatCurrency(resumo.saidas)}
              </p>
              <p className="text-[10.5px] text-[#A8A29E]">vales · despesas · sangrias</p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
              <ArrowUpRight className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>

        {/* Saldo em caixa */}
        <Card className="border-primary/20 shadow-2xs bg-gradient-to-br from-primary/5 to-white">
          <CardContent className="p-4 flex items-start justify-between">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-primary">
                Saldo em caixa
              </p>
              <p className="text-xl font-bold tracking-tight text-primary">
                {formatCurrency(resumo.saldoEsperado)}
              </p>
              <p className="text-[10.5px] text-[#A8A29E]">abertura + suprimentos − saídas</p>
            </div>
            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Scale className="w-4 h-4" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Vendas em dinheiro: INFORMATIVO, fora do saldo */}
      <button
        type="button"
        onClick={onOpenVendas}
        className="w-full text-left rounded-lg border border-dashed border-stone-300 bg-stone-50/60 hover:bg-stone-100/70 transition-colors px-4 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-600">
          <Banknote className="w-3.5 h-3.5" />
          Vendas em dinheiro
        </span>
        <span className="font-mono text-sm font-bold text-emerald-700">
          {formatCurrency(resumo.vendasDinheiro)}
        </span>
        <span className="text-[11px] text-stone-500">
          {resumo.vendasData
            ? `${resumo.vendasQuantidade} venda${resumo.vendasQuantidade === 1 ? '' : 's'} · ${formatDia(resumo.vendasData)}`
            : 'sem venda em dinheiro'}
        </span>
        <span className="inline-flex items-center gap-1 text-[10.5px] text-amber-800 bg-amber-100/80 rounded px-1.5 py-0.5 font-medium">
          <Info className="w-3 h-3" />
          já contemplado na abertura — não somado
        </span>
        {onOpenVendas && resumo.vendasQuantidade > 0 && (
          <span className="ml-auto text-[11px] font-medium text-primary underline underline-offset-2">
            ver analítico
          </span>
        )}
      </button>
    </div>
  )
}

export default CaixaSummaryCards
