// LancamentosResumo — os 5 cards de resumo (créditos, débitos, saldo, XML estoque, % validados)
// (Onda 2c, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam na página.
import { CheckCircle2, DollarSign, Package, TrendingDown, TrendingUp } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

export interface LancamentosResumoProps {
  loading: boolean
  totalCreditos: number
  totalDebitos: number
  saldo: number
  totalXmlEstoque: number
  percentualValidadosDisplay: string
  percentualValidadosSubtitle: string
  formatCurrency: (val: number) => string
}

export function LancamentosResumo({
  loading,
  totalCreditos,
  totalDebitos,
  saldo,
  totalXmlEstoque,
  percentualValidadosDisplay,
  percentualValidadosSubtitle,
  formatCurrency,
}: LancamentosResumoProps) {
  return (
    <>
      {/* C. BARRA DE RESUMO (5 CARDS REATIVOS REDUZIDOS ~20%, ALINHADOS COM O FILTRO E TABELA) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {/* 1. Total Créditos */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total Créditos
            </CardTitle>
            <div className="p-1 rounded-md bg-emerald-50 text-emerald-600 shrink-0">
              <TrendingUp className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-emerald-700 truncate">
                {formatCurrency(totalCreditos)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Entradas no período</p>
          </CardContent>
        </Card>

        {/* 2. Total Débitos */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total Débitos
            </CardTitle>
            <div className="p-1 rounded-md bg-rose-50 text-rose-600 shrink-0">
              <TrendingDown className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-rose-700 truncate">
                {formatCurrency(totalDebitos)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Saídas no período</p>
          </CardContent>
        </Card>

        {/* 3. Saldo Líquido */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">Saldo</CardTitle>
            <div
              className={cn(
                'p-1 rounded-md shrink-0',
                saldo >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600',
              )}
            >
              <DollarSign className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div
                className={cn(
                  'text-base sm:text-lg font-bold truncate',
                  saldo >= 0 ? 'text-emerald-700' : 'text-rose-700',
                )}
              >
                {formatCurrency(saldo)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
              Créditos menos débitos
            </p>
          </CardContent>
        </Card>

        {/* 4. Total XML Estoque */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              Total XML Estoque
            </CardTitle>
            <div className="p-1 rounded-md bg-blue-50 text-blue-600 shrink-0">
              <Package className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-24" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-blue-700 truncate">
                {formatCurrency(totalXmlEstoque)}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">Movimentos Gera XML</p>
          </CardContent>
        </Card>

        {/* 5. % Validados */}
        <Card className="border-stone-200/80 bg-white shadow-xs py-1.5 px-2.5">
          <CardHeader className="flex flex-row items-center justify-between p-0 pb-1 space-y-0">
            <CardTitle className="text-[11px] font-medium text-stone-600 truncate">
              % Validados
            </CardTitle>
            <div className="p-1 rounded-md bg-violet-50 text-violet-600 shrink-0">
              <CheckCircle2 className="w-3.5 h-3.5" />
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <Skeleton className="h-5 w-16" />
            ) : (
              <div className="text-base sm:text-lg font-bold text-violet-700 truncate">
                {percentualValidadosDisplay}
              </div>
            )}
            <p className="text-[10px] text-muted-foreground mt-0.5 truncate">
              {percentualValidadosSubtitle}
            </p>
          </CardContent>
        </Card>
      </div>
    </>
  )
}
