import { useState } from 'react'
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from 'recharts'
import { PieChart as PieIcon, ExternalLink, HelpCircle } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  type ModalidadeAnaliseItem,
  formatarMoeda,
  formatarNumero,
  formatarDataBR,
} from '@/services/dashboard-f360'
import { AnaliseVendasModal } from './AnaliseVendasModal'

interface AnaliseVendasCardProps {
  data: ModalidadeAnaliseItem[]
  valorTotal: number
  dataInicio: string
  dataFim: string
  filialNome?: string
  loading?: boolean
}

export function AnaliseVendasCard({
  data,
  valorTotal,
  dataInicio,
  dataFim,
  filialNome,
  loading,
}: AnaliseVendasCardProps) {
  const [modalOpen, setModalOpen] = useState(false)
  const temDados = data.length > 0 && valorTotal > 0

  return (
    <>
      <Card className="border-[#a7c5c9] bg-white shadow-2xs overflow-hidden">
        <CardHeader className="p-4 pb-2 border-b border-[#a7c5c9]/40 flex flex-row items-center justify-between">
          <div className="flex items-center gap-1.5">
            <CardTitle className="text-base font-bold text-[#6a1228] flex items-center gap-1.5">
              <PieIcon className="w-4 h-4 text-[#2e6073]" />
              Vendas por Modalidade
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <HelpCircle className="w-3.5 h-3.5 text-[#2e6073]/60 cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent className="bg-[#6a1228] text-white text-xs max-w-xs">
                    Participação percentual e financeira de cada forma de pagamento no período.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </CardTitle>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setModalOpen(true)}
            className="h-7 text-xs text-[#2e6073] hover:text-[#1d4352] hover:bg-[#2e6073]/10"
          >
            Ver ampliado <ExternalLink className="w-3.5 h-3.5 ml-1" />
          </Button>
        </CardHeader>

        <CardContent className="p-4">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
              <div className="h-44 bg-[#a7c5c9]/20 rounded-xl" />
              <div className="h-44 bg-[#a7c5c9]/15 rounded-xl" />
            </div>
          ) : temDados ? (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              {/* Pizza Donut */}
              <div className="md:col-span-5 h-[190px] w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <RechartsTooltip
                      contentStyle={{
                        backgroundColor: '#6a1228',
                        border: 'none',
                        borderRadius: '8px',
                        color: '#f6f1ea',
                        fontSize: '11px',
                      }}
                      itemStyle={{ color: '#f6f1ea' }}
                      labelStyle={{ color: '#f6f1ea', fontWeight: 700 }}
                      formatter={(val: any, name: any, item: any) => [
                        `${formatarMoeda(Number(val) || 0)} (${item.payload.percentual.toFixed(1)}%)`,
                        name,
                      ]}
                    />
                    <Pie
                      data={data}
                      dataKey="valor"
                      nameKey="modalidade"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={2}
                    >
                      {data.map((entry, index) => (
                        <Cell
                          key={`cell-${index}`}
                          fill={entry.cor}
                          stroke="#fff"
                          strokeWidth={1.5}
                        />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Legenda compacta e elegante com top modalidades */}
              <div className="md:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[190px] overflow-y-auto pr-1">
                {data.map((item) => (
                  <div
                    key={item.modalidade}
                    className="flex items-center justify-between p-2 rounded-lg bg-[#f8f9fa] border border-[#a7c5c9]/40"
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.cor }}
                      />
                      <span className="text-xs font-semibold text-[#6a1228] truncate">
                        {item.modalidade}
                      </span>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-xs font-bold text-[#2e6073] tabular-nums block">
                        {item.percentual.toFixed(1)}%
                      </span>
                      <span className="text-[10px] text-[#2e6073]/70 tabular-nums">
                        {formatarMoeda(item.valor, 0)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="h-32 flex flex-col items-center justify-center text-center p-4 bg-[#f8f9fa] rounded-lg border border-dashed border-[#a7c5c9]">
              <span className="text-xs font-semibold text-[#2e6073]">
                Sem vendas para análise de modalidade
              </span>
              <span className="text-[11px] text-[#2e6073]/60 mt-0.5">
                {formatarDataBR(dataInicio)} a {formatarDataBR(dataFim)}
              </span>
            </div>
          )}
        </CardContent>
      </Card>

      <AnaliseVendasModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        data={data}
        valorTotal={valorTotal}
        dataInicio={dataInicio}
        dataFim={dataFim}
        filialNome={filialNome}
      />
    </>
  )
}
