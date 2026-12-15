import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip as RechartsTooltip } from 'recharts'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  type ModalidadeAnaliseItem,
  formatarMoeda,
  formatarNumero,
  formatarDataBR,
} from '@/services/dashboard-f360'

interface AnaliseVendasModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: ModalidadeAnaliseItem[]
  valorTotal: number
  dataInicio: string
  dataFim: string
  filialNome?: string
}

export function AnaliseVendasModal({
  open,
  onOpenChange,
  data,
  valorTotal,
  dataInicio,
  dataFim,
  filialNome,
}: AnaliseVendasModalProps) {
  const temDados = data.length > 0 && valorTotal > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl bg-white border border-[#a7c5c9] p-6 text-foreground">
        <DialogHeader className="border-b border-[#a7c5c9]/40 pb-3 flex flex-row items-center justify-between">
          <div>
            <DialogTitle className="text-lg font-bold text-[#6a1228]">
              Análise das vendas
            </DialogTitle>
            <p className="text-xs text-[#2e6073] mt-0.5">
              {formatarDataBR(dataInicio)} a {formatarDataBR(dataFim)}
              {filialNome && filialNome !== 'Todas' ? ` • ${filialNome}` : ' • Todas as empresas'}
            </p>
          </div>
          <div className="text-right">
            <span className="text-xs text-[#2e6073] font-medium block">Total no período</span>
            <span className="text-xl font-extrabold text-[#6a1228] tabular-nums">
              {formatarMoeda(valorTotal)}
            </span>
          </div>
        </DialogHeader>

        {temDados ? (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center py-4">
            {/* Gráfico de Pizza Donut com Recharts */}
            <div className="md:col-span-6 h-[260px] w-full flex items-center justify-center">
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
                    innerRadius={55}
                    outerRadius={95}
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

            {/* Legenda com % e valores detalhados */}
            <div className="md:col-span-6 space-y-2 max-h-[280px] overflow-y-auto pr-1">
              <div className="text-xs font-bold text-[#2e6073] uppercase tracking-wider mb-2">
                Distribuição por Modalidade
              </div>
              {data.map((item) => (
                <div
                  key={item.modalidade}
                  className="flex items-center justify-between text-xs p-1.5 rounded-md hover:bg-[#f8f9fa] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0 pr-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: item.cor }}
                    />
                    <span className="font-semibold text-[#6a1228] truncate">{item.modalidade}</span>
                    <span className="text-[10px] text-[#2e6073]/70 hidden sm:inline">
                      ({formatarNumero(item.quantidade)} un)
                    </span>
                  </div>

                  <div className="text-right shrink-0">
                    <span className="font-bold text-[#2e6073] tabular-nums block">
                      {item.percentual.toFixed(1)}%
                    </span>
                    <span className="text-[11px] text-[#2e6073]/80 tabular-nums">
                      {formatarMoeda(item.valor)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm font-semibold text-[#2e6073]">
              Nenhuma venda encontrada para o período e filial selecionados
            </p>
            <p className="text-xs text-[#2e6073]/60">
              Tente selecionar outro preset de período ou todas as filiais.
            </p>
          </div>
        )}

        <div className="border-t border-[#a7c5c9]/40 pt-3 flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            className="border-[#a7c5c9] text-[#2e6073] hover:bg-[#2e6073]/10"
          >
            Voltar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
