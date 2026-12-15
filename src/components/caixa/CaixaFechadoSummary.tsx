import React, { useState } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ChevronDown, ChevronUp, CheckCircle2, Lock } from 'lucide-react'
import type { Caixa, MovimentacaoCaixa } from '@/types/caixa'
import { isEntradaType, isExpenseType } from '@/types/caixa'

interface CaixaFechadoSummaryProps {
  sessao: Caixa
  movimentacoes: MovimentacaoCaixa[]
}

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val || 0)
}

const formatData = (dataStr?: string): string => {
  if (!dataStr) return ''
  try {
    const parts = dataStr.split('T')[0].split('-')
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`
    }
    return dataStr
  } catch {
    return dataStr
  }
}

export const CaixaFechadoSummary: React.FC<CaixaFechadoSummaryProps> = ({
  sessao,
  movimentacoes,
}) => {
  const [detalhesExpandidos, setDetalhesExpandidos] = useState<boolean>(false)

  const saldoInicial = Number(sessao.saldo_inicial || 0)

  let entradas = 0
  let saidas = 0
  for (const mov of movimentacoes) {
    const v = Number(mov.valor || 0)
    if (isEntradaType(mov.tipo)) {
      entradas += v
    } else if (isExpenseType(mov.tipo)) {
      saidas += v
    }
  }

  const saldoEsperado = saldoInicial + entradas - saidas

  return (
    <Card className="border-[#E7E5E4] shadow-2xs bg-white mb-6">
      <CardContent className="p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-[#E7E5E4] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-stone-100 text-stone-700 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-base text-[#1C1917]">
                  Resumo do Último Caixa Fechado
                </h3>
                <Badge
                  variant="outline"
                  className="bg-stone-100 text-stone-700 border-stone-300 text-xs"
                >
                  Sessão Encerrada
                </Badge>
              </div>
              <p className="text-xs text-[#78716C] mt-0.5">
                Filial {sessao.filial} • Turno de {formatData(sessao.data)}
                {sessao.expand?.operador &&
                  ` • Operador: ${sessao.expand.operador.name || sessao.expand.operador.email}`}
              </p>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDetalhesExpandidos((p) => !p)}
            className="text-xs font-semibold text-primary hover:bg-primary/10 self-start sm:self-auto gap-1"
          >
            <span>{detalhesExpandidos ? 'Ocultar detalhes' : 'Ver resumo financeiro'}</span>
            {detalhesExpandidos ? (
              <ChevronUp className="w-4 h-4" />
            ) : (
              <ChevronDown className="w-4 h-4" />
            )}
          </Button>
        </div>

        {detalhesExpandidos && (
          <div className="space-y-4 pt-1">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
              <div className="p-3 rounded-lg bg-card border border-border">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider block">
                  Saldo Inicial
                </span>
                <span className="text-base font-bold text-foreground font-mono mt-1 block">
                  {formatCurrency(saldoInicial)}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-emerald-50/60 border border-emerald-200">
                <span className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wider block">
                  Total Entradas
                </span>
                <span className="text-base font-bold text-emerald-700 font-mono mt-1 block">
                  +{formatCurrency(entradas)}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-rose-50/60 border border-rose-200">
                <span className="text-[11px] font-semibold text-rose-700 uppercase tracking-wider block">
                  Total Saídas
                </span>
                <span className="text-base font-bold text-rose-700 font-mono mt-1 block">
                  -{formatCurrency(saidas)}
                </span>
              </div>

              <div className="p-3 rounded-lg bg-primary/10 border border-primary/30">
                <span className="text-[11px] font-semibold text-primary uppercase tracking-wider block">
                  Saldo Esperado
                </span>
                <span className="text-base font-bold text-primary font-mono mt-1 block">
                  {formatCurrency(saldoEsperado)}
                </span>
              </div>
            </div>

            {sessao.observacao && (
              <div className="p-3 rounded-lg bg-stone-50 border border-stone-200 text-xs">
                <span className="font-semibold text-stone-700 block mb-0.5">
                  Observações / Justificativa de Fechamento:
                </span>
                <p className="text-stone-600 leading-relaxed">{sessao.observacao}</p>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
export default CaixaFechadoSummary
