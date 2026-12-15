import { useNavigate } from 'react-router-dom'
import { Clock, HelpCircle, ArrowUpRight } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { type HojeData, formatarMoeda } from '@/services/dashboard-f360'

interface HojeCardProps {
  data: HojeData
  loading?: boolean
}

export function HojeCard({ data, loading }: HojeCardProps) {
  const navigate = useNavigate()
  const { recebidoHoje, aReceberHoje, pagoHoje, aPagarHoje } = data

  // Cálculo proporcional das barras
  const totalReceitas = recebidoHoje + aReceberHoje
  const pctRecebido = totalReceitas > 0 ? (recebidoHoje / totalReceitas) * 100 : 0
  const pctAReceber = totalReceitas > 0 ? (aReceberHoje / totalReceitas) * 100 : 0

  const totalDespesas = pagoHoje + aPagarHoje
  const pctPago = totalDespesas > 0 ? (pagoHoje / totalDespesas) * 100 : 0
  const pctAPagar = totalDespesas > 0 ? (aPagarHoje / totalDespesas) * 100 : 0

  return (
    <Card className="border-[#a7c5c9] bg-white shadow-2xs h-full flex flex-col justify-between">
      <CardHeader className="p-4 pb-2 border-b border-[#a7c5c9]/40 flex flex-row items-center justify-between">
        <div className="flex items-center gap-1.5">
          <CardTitle className="text-base font-bold text-[#6a1228] flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[#2e6073]" />
            Hoje
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <HelpCircle className="w-3.5 h-3.5 text-[#2e6073]/60 cursor-help" />
                </TooltipTrigger>
                <TooltipContent className="bg-[#6a1228] text-white text-xs max-w-xs">
                  Entradas e saídas financeiras previstas e liquidadas para o dia de hoje.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </CardTitle>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate('/lancamentos')}
          className="h-7 text-xs text-[#2e6073] hover:text-[#1d4352] hover:bg-[#2e6073]/10"
        >
          Abrir detalhes <ArrowUpRight className="w-3.5 h-3.5 ml-0.5" />
        </Button>
      </CardHeader>

      <CardContent className="p-4 space-y-5 flex-1 flex flex-col justify-center">
        {loading ? (
          <div className="space-y-4 animate-pulse">
            <div className="h-10 bg-[#a7c5c9]/20 rounded-lg" />
            <div className="h-10 bg-[#a7c5c9]/20 rounded-lg" />
          </div>
        ) : (
          <>
            {/* Bloco 1: Recebido / A receber */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <div className="flex flex-col">
                  <span className="text-[#2e6073] tabular-nums font-extrabold text-sm">
                    {formatarMoeda(recebidoHoje)}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[#2e6073]/80">
                    Recebido
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-[#2e6073] tabular-nums font-extrabold text-sm">
                    {formatarMoeda(aReceberHoje)}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[#2e6073]/80">
                    A receber
                  </span>
                </div>
              </div>

              {/* Barra comparativa de receitas (Teal petróleo + Água) */}
              <div className="h-3 w-full bg-[#e8ecef] rounded-full overflow-hidden flex shadow-inner">
                {totalReceitas > 0 ? (
                  <>
                    <div
                      style={{ width: `${pctRecebido}%` }}
                      className="bg-[#2e6073] transition-all duration-500 rounded-l-full"
                      title={`Recebido: ${pctRecebido.toFixed(0)}%`}
                    />
                    <div
                      style={{ width: `${pctAReceber}%` }}
                      className="bg-[#a7c5c9] transition-all duration-500 rounded-r-full"
                      title={`A receber: ${pctAReceber.toFixed(0)}%`}
                    />
                  </>
                ) : (
                  <div className="w-full bg-[#e8ecef] flex items-center justify-center text-[9px] text-[#2e6073]/50">
                    Sem movimento
                  </div>
                )}
              </div>
            </div>
            {/* Bloco 2: Pago / A pagar */}
            <div className="space-y-1.5 pt-1 border-t border-[#a7c5c9]/30">
              <div className="flex items-center justify-between text-xs font-semibold">
                <div className="flex flex-col">
                  <span className="text-[#912b45] tabular-nums font-extrabold text-sm">
                    {formatarMoeda(pagoHoje)}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[#6a1228]/80">
                    Pago
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-[#912b45] tabular-nums font-extrabold text-sm">
                    {formatarMoeda(aPagarHoje)}
                  </span>
                  <span className="text-[10px] uppercase tracking-wider text-[#6a1228]/80">
                    A pagar
                  </span>
                </div>
              </div>

              {/* Barra comparativa de despesas (Plum vinho + Rosa suave) */}
              <div className="h-3 w-full bg-[#e8ecef] rounded-full overflow-hidden flex shadow-inner">
                {totalDespesas > 0 ? (
                  <>
                    <div
                      style={{ width: `${pctPago}%` }}
                      className="bg-[#912b45] transition-all duration-500 rounded-l-full"
                      title={`Pago: ${pctPago.toFixed(0)}%`}
                    />
                    <div
                      style={{ width: `${pctAPagar}%` }}
                      className="bg-[#d3b5b9] transition-all duration-500 rounded-r-full"
                      title={`A pagar: ${pctAPagar.toFixed(0)}%`}
                    />
                  </>
                ) : (
                  <div className="w-full bg-[#e8ecef] flex items-center justify-center text-[9px] text-[#6a1228]/50">
                    Sem pagamentos hoje
                  </div>
                )}
              </div>
            </div>{' '}
          </>
        )}
      </CardContent>
    </Card>
  )
}
