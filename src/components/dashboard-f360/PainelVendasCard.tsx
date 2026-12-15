import { useMemo } from 'react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
} from 'recharts'
import {
  Calendar,
  CreditCard,
  ShoppingBag,
  Hourglass,
  ExternalLink,
  PieChart as PieIcon,
  HelpCircle,
} from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  type PainelVendasData,
  formatarMoeda,
  formatarNumero,
  formatarDataBR,
} from '@/services/dashboard-f360'

interface PainelVendasCardProps {
  data: PainelVendasData
  dataInicio: string
  dataFim: string
  loading?: boolean
  onAbrirAnaliseModalidades?: () => void
}

export function PainelVendasCard({
  data,
  dataInicio,
  dataFim,
  loading,
  onAbrirAnaliseModalidades,
}: PainelVendasCardProps) {
  const {
    valorTotal,
    quantidadeTotal,
    ticketMedio,
    vendasOntem,
    dataOntem,
    totalCartao,
    pmrDias,
    serie,
    labelComparacao,
  } = data

  const maxValor = useMemo(() => {
    if (!serie || serie.length === 0) return 0
    return Math.max(...serie.map((s) => Math.max(s.valor, s.valorComparacao ?? 0)), 100)
  }, [serie])

  const temDados = valorTotal > 0 || (serie && serie.some((s) => s.valor > 0))
  const temComparacao = Boolean(
    labelComparacao && serie && serie.some((s) => (s.valorComparacao ?? 0) > 0),
  )

  return (
    <Card className="border-[#a7c5c9] bg-white shadow-2xs overflow-hidden">
      <CardHeader className="p-4 pb-2 border-b border-[#a7c5c9]/40 flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <CardTitle className="text-base font-bold text-[#6a1228] flex items-center gap-1.5">
            Vendas
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <HelpCircle className="w-3.5 h-3.5 text-[#2e6073]/60 cursor-help" />
                </TooltipTrigger>
                <TooltipContent className="bg-[#6a1228] text-white text-xs max-w-xs">
                  Total de vendas realizadas no período filtrado, evolução diária e indicadores
                  chave.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardTitle>
        </div>

        {onAbrirAnaliseModalidades && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAbrirAnaliseModalidades}
            className="h-7 text-xs border-[#2e6073] text-[#2e6073] hover:bg-[#2e6073]/10"
          >
            <PieIcon className="w-3.5 h-3.5 mr-1" />
            Análise das vendas
          </Button>
        )}
      </CardHeader>

      <CardContent className="p-4 pt-4 space-y-4">
        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="h-28 bg-[#a7c5c9]/20 rounded-xl" />
              <div className="md:col-span-2 h-44 bg-[#a7c5c9]/15 rounded-xl" />
            </div>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-16 bg-[#a7c5c9]/20 rounded-lg" />
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Linha superior: Totais à esquerda + Gráfico de linha/área à direita */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Esquerda: Valor Vendido e Transações */}
              <div className="md:col-span-4 lg:col-span-3 space-y-3 pr-2">
                <div>
                  <div className="text-2xl sm:text-3xl font-extrabold text-[#6a1228] tabular-nums tracking-tight">
                    {formatarMoeda(valorTotal)}
                  </div>
                  <div className="text-xs font-semibold text-[#2e6073]">Valor vendido</div>
                </div>

                <div className="pt-1">
                  <div className="text-xl sm:text-2xl font-bold text-[#2e6073] tabular-nums">
                    {formatarNumero(quantidadeTotal)}
                  </div>
                  <div className="text-xs text-[#2e6073]/80">Transações realizadas</div>
                </div>

                <div className="text-[11px] font-medium text-[#2e6073]/70 pt-1 border-t border-[#a7c5c9]/30">
                  {formatarDataBR(dataInicio)} a {formatarDataBR(dataFim)}
                </div>

                {onAbrirAnaliseModalidades && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={onAbrirAnaliseModalidades}
                    className="h-7 text-xs text-[#6a1228] hover:text-[#912b45] hover:bg-[#6a1228]/10 p-0 font-medium"
                  >
                    Detalhes das vendas <ExternalLink className="w-3 h-3 ml-1" />
                  </Button>
                )}
              </div>

              {/* Direita: Gráfico de Linha/Área por dia */}
              <div className="md:col-span-8 lg:col-span-9 h-[180px] w-full relative">
                {temDados && temComparacao && labelComparacao && (
                  <div className="absolute top-0 right-2.5 z-10 flex items-center gap-1.5 text-[11px] text-[#2e6073]/80 select-none pointer-events-none">
                    <span
                      className="inline-block w-4 border-b-2 border-dashed border-[#3b7a8c]"
                      aria-hidden="true"
                    />
                    <span>{labelComparacao}</span>
                  </div>
                )}
                {temDados ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={serie} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                      <defs>
                        <linearGradient id="corVendasArea" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2e6073" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#2e6073" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="#a7c5c9" strokeOpacity={0.3} vertical={false} />
                      <XAxis
                        dataKey="dataLabel"
                        tickLine={false}
                        axisLine={{ stroke: '#a7c5c9', strokeOpacity: 0.5 }}
                        tick={{ fontSize: 10, fill: '#2e6073' }}
                        interval={Math.max(1, Math.floor(serie.length / 8))}
                      />
                      <YAxis
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 10, fill: '#2e6073' }}
                        tickFormatter={(v: number) =>
                          v >= 1000 ? `R$ ${(v / 1000).toFixed(0)}k` : `R$ ${v}`
                        }
                        domain={[0, maxValor > 0 ? maxValor * 1.1 : 100]}
                        width={65}
                      />
                      <RechartsTooltip
                        contentStyle={{
                          backgroundColor: '#6a1228',
                          border: 'none',
                          borderRadius: '8px',
                          color: '#f6f1ea',
                          fontSize: '11px',
                          boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                        }}
                        itemStyle={{ color: '#f6f1ea' }}
                        labelStyle={{ color: '#f6f1ea', fontWeight: 700 }}
                        formatter={(val: any, name: any) => {
                          const valorNum = Number(val) || 0
                          if (name === 'valorComparacao') {
                            return [formatarMoeda(valorNum), labelComparacao || 'Período anterior']
                          }
                          return [formatarMoeda(valorNum), 'Vendido']
                        }}
                        labelFormatter={(label, payload) => {
                          if (payload && payload[0]?.payload?.data) {
                            const p = payload[0].payload
                            const base = formatarDataBR(p.data)
                            if (p.dataComparacao) {
                              const w = new Date(`${p.data}T12:00:00`).getDay()
                              const wd = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][w]
                              return `${base} (${wd}) · versus ${formatarDataBR(p.dataComparacao)}`
                            }
                            return base
                          }
                          return label
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="valor"
                        stroke="#2e6073"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#corVendasArea)"
                        dot={serie.length <= 15 ? { r: 2.5, fill: '#2e6073' } : false}
                        activeDot={{ r: 4, fill: '#6a1228', stroke: '#fff', strokeWidth: 1.5 }}
                      />
                      <Area
                        type="monotone"
                        dataKey="valorComparacao"
                        stroke="#3b7a8c"
                        strokeWidth={1.5}
                        strokeDasharray="4 4"
                        fillOpacity={0}
                        dot={false}
                        activeDot={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-center p-4 bg-[#f8f9fa] rounded-lg border border-dashed border-[#a7c5c9]">
                    <span className="text-xs font-semibold text-[#2e6073]">
                      Sem vendas no período selecionado
                    </span>
                    <span className="text-[11px] text-[#2e6073]/60 mt-0.5">
                      Altere o intervalo de datas ou a empresa para visualizar os dados.
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* KPIs inferiores (4 blocos como no F360) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-[#a7c5c9]/40">
              {/* 1. Vendas ontem */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
                <div className="w-8 h-8 rounded-lg bg-[#6a1228]/10 text-[#6a1228] flex items-center justify-center shrink-0">
                  <Calendar className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                    {formatarMoeda(vendasOntem)}
                  </div>
                  <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                    Vendas ontem ({formatarDataBR(dataOntem || '').slice(0, 5)})
                  </div>
                </div>
              </div>

              {/* 2. Cartão */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
                <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                    {formatarMoeda(totalCartao)}
                  </div>
                  <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                    Cartão
                  </div>
                </div>
              </div>

              {/* 3. Ticket médio */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
                <div className="w-8 h-8 rounded-lg bg-[#912b45]/10 text-[#912b45] flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <div className="cursor-help">
                          <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                            {formatarMoeda(ticketMedio)}
                          </div>
                          <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                            Ticket médio
                          </div>
                        </div>
                      </TooltipTrigger>{' '}
                      <TooltipContent className="bg-[#f6f1ea] text-[#6a1228] text-xs">
                        {' '}
                        Valor vendido ÷ transações do período: {formatarMoeda(valorTotal)} ÷{' '}
                        {formatarNumero(quantidadeTotal)}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
              </div>

              {/* 4. PMR */}
              <div className="flex items-center gap-3 p-3 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/50">
                <div className="w-8 h-8 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
                  <Hourglass className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-extrabold text-[#6a1228] tabular-nums truncate">
                    {pmrDias !== null ? `${pmrDias} Dias` : '—'}
                  </div>
                  <div className="text-[10px] uppercase font-bold text-[#2e6073] tracking-wider truncate">
                    PMR (Prazo Médio)
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
