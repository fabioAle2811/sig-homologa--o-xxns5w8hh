import { useNavigate } from 'react-router-dom'
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts'
import { CheckCircle2, HelpCircle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { type ConciliacaoData, formatarMoeda } from '@/services/dashboard-f360'

export const PALETA_CONCILIACAO = {
  cartoes: {
    primaria: '#d9822b', // Âmbar elegante
    fundo: '#f0e3d6',
  },
  bancos: {
    primaria: '#912b45', // Vinho Op6
    fundo: '#ebd8dd',
  },
} as const

interface ConciliacaoCardProps {
  data: ConciliacaoData
  loading?: boolean
}

export function ConciliacaoCard({ data, loading }: ConciliacaoCardProps) {
  const navigate = useNavigate()
  const { cartoes, bancos } = data

  const renderDonut = (
    titulo: string,
    pct: number,
    total: number,
    conciliado: number,
    corPrimaria: string,
    corFundo: string,
    linkRota: string,
    botaoTexto: string,
  ) => {
    const pieData = [
      { name: 'Conciliado', value: Math.max(0, Math.min(100, pct)) },
      { name: 'Pendente', value: Math.max(0, 100 - Math.min(100, pct)) },
    ]

    return (
      <div className="flex flex-col items-center justify-between p-2 flex-1 min-w-[140px]">
        {/* Gráfico Donut com percentual no centro */}
        <div className="relative w-28 h-28">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={pieData}
                innerRadius={38}
                outerRadius={50}
                startAngle={90}
                endAngle={-270}
                paddingAngle={2}
                dataKey="value"
                stroke="none"
              >
                <Cell fill={corPrimaria} />
                <Cell fill={corFundo} />
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span
              className="text-xl font-extrabold tabular-nums drop-shadow-sm"
              style={{ color: corPrimaria }}
            >
              {pct}%
            </span>
            <span className="text-[9px] uppercase font-bold text-[#f6f1ea]/80 tracking-wider drop-shadow-sm">
              {titulo}
            </span>
          </div>
        </div>

        {/* Detalhe de valores */}
        <div className="text-center mt-1 bg-[#6a1228] rounded-lg px-2 py-1.5">
          <div className="text-[11px] font-semibold text-[#f6f1ea] tabular-nums">
            {formatarMoeda(conciliado)} / {formatarMoeda(total)}
          </div>
        </div>

        {/* Botão de ação */}
        <Button
          variant="outline"
          size="sm"
          onClick={() => navigate(linkRota)}
          className="h-6 text-[10px] mt-2 border-[#a7c5c9] text-[#2e6073] hover:bg-[#2e6073]/10 w-full max-w-[130px]"
        >
          {botaoTexto}
        </Button>
      </div>
    )
  }

  return (
    <Card className="border-[#a7c5c9] bg-white shadow-2xs h-full flex flex-col justify-between">
      <CardHeader className="p-4 pb-2 border-b border-[#a7c5c9]/40 flex flex-row items-center justify-between">
        <div className="flex items-center gap-1.5">
          <CardTitle className="text-base font-bold text-[#6a1228] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[#2e6073]" />
            Conciliação
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <HelpCircle className="w-3.5 h-3.5 text-[#2e6073]/60 cursor-help" />
                </TooltipTrigger>
                <TooltipContent className="bg-[#6a1228] text-white text-xs max-w-xs">
                  Percentual de transações e movimentações já conciliadas no período selecionado.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardTitle>
        </div>
      </CardHeader>

      <CardContent className="p-4 flex-1 flex items-center justify-center">
        {loading ? (
          <div className="flex items-center justify-around w-full animate-pulse">
            <div className="w-28 h-28 rounded-full bg-[#a7c5c9]/20" />
            <div className="w-28 h-28 rounded-full bg-[#a7c5c9]/20" />
          </div>
        ) : (
          <div className="flex flex-row items-center justify-around w-full gap-2">
            {/* Donut Cartões: Âmbar/Ocre suave ou Teal */}
            {renderDonut(
              'Cartões',
              cartoes.percentual,
              cartoes.total,
              cartoes.conciliado,
              PALETA_CONCILIACAO.cartoes.primaria,
              PALETA_CONCILIACAO.cartoes.fundo,
              '/conciliacao-vendas',
              'Conciliar cartões',
            )}

            <div className="w-px h-24 bg-[#a7c5c9]/40" />

            {/* Donut Bancos: Vinho/Plum */}
            {renderDonut(
              'Bancos',
              bancos.percentual,
              bancos.total,
              bancos.conciliado,
              PALETA_CONCILIACAO.bancos.primaria,
              PALETA_CONCILIACAO.bancos.fundo,
              '/conciliacao',
              'Conciliar bancos',
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
