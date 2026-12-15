import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Calendar,
  AlertTriangle,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Inbox,
  CheckCircle2,
  XCircle,
  HelpCircle,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'
import {
  fetchPrecoPraticado,
  type PrecoPraticadoResponse,
  type PrecoPraticadoProduto,
} from '@/services/precoPraticado'

interface AuditoriaPrecosSectionProps {
  canais: CadastroGeralItem[]
  filial: string
}

function formatMoeda(val: number | undefined | null, allowZero: boolean = false): string {
  if (typeof val !== 'number' || isNaN(val) || (allowZero ? val < 0 : val <= 0)) return '—'
  return val.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatDeltaPct(val: number | null): string {
  if (val === null) return '—'
  // Quando o delta for zero dentro de uma casa decimal, exibir como 0% sem sinal
  if (val === 0) return '0%'
  const formattedNumber = Math.abs(val).toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  if (val > 0) return `+${formattedNumber}%`
  return `−${formattedNumber}%`
}

function obterPrecoTabela(prod: PrecoPraticadoProduto, canalId: string): number {
  let precoTabela = 0
  if (Array.isArray(prod.venda_canais)) {
    const entry = prod.venda_canais.find((e) => e && e.canal_id === canalId)
    if (entry && typeof entry.preco === 'number' && entry.preco > 0) {
      precoTabela = entry.preco
    }
  }
  if (precoTabela <= 0 && prod.preco_venda && prod.preco_venda > 0) {
    precoTabela = prod.preco_venda
  }
  return precoTabela
}

function calcularDelta(praticado: number, precoTabela: number): number | null {
  if (praticado <= 0 || precoTabela <= 0) return null
  const delta = ((praticado - precoTabela) / precoTabela) * 100
  const rounded = Math.round(delta * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

export function AuditoriaPrecosSection({ canais, filial }: AuditoriaPrecosSectionProps) {
  const { toast } = useToast()

  const [dias, setDias] = useState<7 | 30 | 90>(30)
  const [data, setData] = useState<PrecoPraticadoResponse | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [hasError, setHasError] = useState<boolean>(false)

  const carregarDados = useCallback(
    async (diasSelecionados: 7 | 30 | 90, filialSelecionada: string) => {
      setLoading(true)
      setHasError(false)
      try {
        const res = await fetchPrecoPraticado(diasSelecionados, filialSelecionada)
        setData(res)
      } catch (err) {
        console.error('[AuditoriaPrecosSection] Erro ao buscar preços praticados:', err)
        setHasError(true)
        toast({
          title: 'Não foi possível calcular o preço praticado',
          variant: 'destructive',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void carregarDados(diasSelecionados, filialSelecionada)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    void carregarDados(dias, filial)
  }, [dias, filial, carregarDados])

  // Produtos retornados
  const produtos = useMemo(() => {
    return data?.produtos || []
  }, [data])

  // Estatísticas de resumo e métricas de auditoria calculadas sobre os produtos
  const resumo = data?.resumo

  const { paresSinalizadosCount, receitaNaoRealizadaTotal } = useMemo(() => {
    let paresSinalizados = 0
    let receitaNaoRealizada = 0

    for (const prod of produtos) {
      for (const canal of canais) {
        const cData = prod.canais ? prod.canais[canal.id] : undefined
        const praticado = cData ? cData.preco_praticado : 0
        const qtdCanal = cData ? cData.quantidade : 0

        if (praticado <= 0 || qtdCanal <= 0) continue

        const precoTabela = obterPrecoTabela(prod, canal.id)
        if (precoTabela <= 0) continue

        const delta = calcularDelta(praticado, precoTabela)
        if (delta !== null && delta <= -5) {
          paresSinalizados++
          const diff = precoTabela - praticado
          if (diff > 0) {
            receitaNaoRealizada += diff * qtdCanal
          }
        }
      }
    }

    return {
      paresSinalizadosCount: paresSinalizados,
      receitaNaoRealizadaTotal: receitaNaoRealizada,
    }
  }, [produtos, canais])

  return (
    <section
      aria-label="Auditoria de Preços Praticados"
      className="mt-8 bg-card rounded-[12px] border border-border overflow-hidden shadow-xs"
    >
      {/* CABEÇALHO DA AUDITORIA COM SELETOR DE PERÍODO */}
      <div className="p-4 sm:p-5 border-b border-border flex flex-wrap items-center justify-between gap-4 bg-muted/10">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base sm:text-lg font-bold text-foreground">Auditoria de Preços</h3>
            <Badge variant="outline" className="text-xs font-normal border-primary/30 text-primary">
              Somente leitura
            </Badge>
          </div>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Comparativo entre o preço praticado médio nas vendas do período e a tabela de preços
            cadastrada por canal.
          </p>
        </div>

        {/* SELETOR DE PERÍODO (Alvos de toque mínimos de 44px) */}
        <div
          role="group"
          aria-label="Selecionar período da auditoria"
          className="inline-flex items-center rounded-lg border border-border bg-background p-1 shadow-2xs"
        >
          {([7, 30, 90] as const).map((periodo) => {
            const isSelected = dias === periodo
            return (
              <button
                key={periodo}
                type="button"
                onClick={() => setDias(periodo)}
                disabled={loading}
                aria-pressed={isSelected}
                className={cn(
                  'min-h-[44px] min-w-[56px] px-3.5 text-xs font-medium rounded-md transition-all flex items-center justify-center gap-1.5',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                  isSelected
                    ? 'bg-primary text-primary-foreground shadow-xs font-semibold'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
                  loading && 'opacity-50 cursor-not-allowed',
                )}
              >
                <Calendar className="w-3.5 h-3.5" />
                {periodo} dias
              </button>
            )
          })}
        </div>
      </div>

      {/* LINHA DE RESUMO NO TOPO DA AUDITORIA */}
      {!loading && !hasError && data && (
        <div className="px-4 py-3 bg-muted/30 border-b border-border/80 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Pares produto×canal casados:</span>
            <strong className="text-foreground font-semibold">{resumo?.pares_casados ?? 0}</strong>
          </div>
          <div className="h-3.5 w-px bg-border hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Itens excluídos (sem match / taxas):</span>
            <strong className="text-foreground font-semibold">
              {resumo?.itens_excluidos ?? 0}
            </strong>
          </div>
          <div className="h-3.5 w-px bg-border hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Pares sinalizados (≥5% abaixo da tabela):</span>
            <strong
              className={cn(
                'font-semibold px-1.5 py-0.5 rounded text-xs',
                paresSinalizadosCount > 0
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 font-bold'
                  : 'text-foreground',
              )}
            >
              {paresSinalizadosCount}
            </strong>
          </div>
          <div className="h-3.5 w-px bg-border hidden sm:block" />
          <div className="flex items-center gap-2">
            <span className="text-muted-foreground">Receita não realizada:</span>
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <strong
                    className={cn(
                      'font-semibold font-mono px-1.5 py-0.5 rounded text-xs cursor-help inline-flex items-center gap-1',
                      receitaNaoRealizadaTotal > 0
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 font-bold'
                        : 'text-foreground',
                    )}
                    aria-label="Receita não realizada: diferença entre preço de tabela e preço praticado nos pares sinalizados"
                  >
                    {formatMoeda(receitaNaoRealizadaTotal, true)}
                    <HelpCircle className="w-3 h-3 opacity-60" />
                  </strong>
                </TooltipTrigger>
                <TooltipContent side="top" className="text-xs max-w-xs">
                  Diferença entre preço de tabela e preço praticado nos pares sinalizados
                  multiplicada pela quantidade vendida.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>
        </div>
      )}

      {/* ESTADOS: 1. LOADING (Skeleton) */}
      {loading ? (
        <div className="p-4 sm:p-6 space-y-4 animate-pulse">
          <div className="h-5 w-72 bg-muted/30 rounded" />
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((i) => (
              <div
                key={i}
                className="h-14 bg-muted/20 rounded-lg border border-border/40 flex items-center px-4 justify-between"
              >
                <div className="h-4 w-48 bg-muted/40 rounded" />
                <div className="flex items-center gap-6">
                  <div className="h-4 w-20 bg-muted/40 rounded" />
                  <div className="h-4 w-20 bg-muted/40 rounded" />
                  <div className="h-4 w-20 bg-muted/40 rounded" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : hasError ? (
        /* ESTADO 3: ERROR */
        <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mb-3">
            <XCircle className="w-6 h-6" />
          </div>
          <h4 className="text-base font-semibold text-foreground">
            Não foi possível calcular o preço praticado
          </h4>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-sm">
            Houve uma falha ao consultar as vendas do período. Clique abaixo para tentar novamente.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void carregarDados(dias, filial)}
            className="mt-4 min-h-[44px] h-11 px-4 gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      ) : produtos.length === 0 ? (
        /* ESTADO 2: EMPTY */
        <div className="p-8 sm:p-12 text-center flex flex-col items-center justify-center">
          <div className="w-12 h-12 rounded-full bg-muted text-muted-foreground flex items-center justify-center mb-3">
            <Inbox className="w-6 h-6" />
          </div>
          <h4 className="text-base font-semibold text-foreground">Nenhuma venda no período</h4>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1 max-w-md">
            Não foram encontradas vendas correspondidas para os produtos no período selecionado (
            {dias} dias).
          </p>
        </div>
      ) : (
        /* ESTADO 4: SUCCESS com fade-in sutil */
        <div className="animate-in fade-in duration-300 overflow-x-auto produtos-scrollbar">
          <table className="w-full text-left border-collapse min-w-[900px]">
            <thead className="bg-muted/20 border-b border-border text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em]">
              <tr>
                <th scope="col" className="p-3 pl-4 min-w-[200px]">
                  Produto
                </th>
                <th scope="col" className="p-3 text-right w-[110px]">
                  Receita Total
                </th>
                <th scope="col" className="p-3 text-right w-[90px]">
                  Qtd Total
                </th>
                {canais.map((canal) => (
                  <th
                    key={canal.id}
                    scope="col"
                    colSpan={2}
                    className="p-3 text-center border-l border-border/60 min-w-[170px]"
                  >
                    <div className="font-semibold text-foreground">{canal.nome}</div>
                    <div className="text-[10px] font-normal text-muted-foreground lowercase">
                      praticado • delta
                    </div>
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-border/50 text-xs">
              {produtos.map((prod: PrecoPraticadoProduto) => {
                const temVendasPeriodo = prod.quantidade_total > 0

                return (
                  <tr key={prod.id} className="hover:bg-accent/40 transition-colors duration-150">
                    {/* PRODUTO */}
                    <td className="p-3 pl-4 align-middle">
                      <div className="font-medium text-foreground text-sm leading-snug">
                        {prod.nome}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground mt-0.5">
                        <span className="font-mono">#{prod.codigo ?? '—'}</span>
                        {prod.categoria && (
                          <>
                            <span>•</span>
                            <span className="truncate max-w-[120px]">{prod.categoria}</span>
                          </>
                        )}
                      </div>
                    </td>

                    {/* RECEITA TOTAL */}
                    <td className="p-3 text-right align-middle font-mono font-medium text-foreground">
                      {temVendasPeriodo ? formatMoeda(prod.receita_total) : '—'}
                    </td>

                    {/* QUANTIDADE TOTAL */}
                    <td className="p-3 text-right align-middle font-mono text-muted-foreground">
                      {temVendasPeriodo ? prod.quantidade_total.toLocaleString('pt-BR') : '—'}
                    </td>

                    {/* COLUNAS DE CANAL (PRATICADO + DELTA) */}
                    {canais.map((canal) => {
                      const cData = prod.canais ? prod.canais[canal.id] : undefined
                      const praticado = cData ? cData.preco_praticado : 0
                      const qtdCanal = cData ? cData.quantidade : 0

                      // Preço de tabela do canal (venda_canais do produto)
                      const precoTabela = obterPrecoTabela(prod, canal.id)

                      // Cálculo do delta percentual corrigido: ((praticado - tabela) / tabela) * 100
                      const deltaPct = calcularDelta(praticado, precoTabela)

                      // Destacado se praticado estiver pelo menos 5% ABAIXO da tabela (deltaPct <= -5 e com vendas)
                      const isAbaixo5Pct = deltaPct !== null && deltaPct <= -5 && qtdCanal > 0
                      const isAcima = deltaPct !== null && deltaPct > 0

                      // Acessibilidade: label combinando produto, canal e "preco praticado"
                      const ariaLabelPraticado = `${prod.nome} ${canal.nome} preco praticado: ${
                        praticado > 0 ? formatMoeda(praticado) : 'sem vendas'
                      }`
                      const ariaLabelDelta = `${prod.nome} ${canal.nome} delta preco praticado vs tabela: ${
                        deltaPct !== null ? formatDeltaPct(deltaPct) : 'sem dados'
                      }`

                      return (
                        <React.Fragment key={canal.id}>
                          {/* Preço Praticado */}
                          <td
                            className={cn(
                              'p-2.5 text-right font-mono align-middle border-l border-border/40',
                              isAbaixo5Pct && 'bg-rose-500/5',
                              praticado > 0
                                ? 'text-foreground font-medium'
                                : 'text-muted-foreground/50',
                            )}
                            tabIndex={0}
                            aria-label={ariaLabelPraticado}
                            role="cell"
                          >
                            <TooltipProvider delayDuration={200}>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span className="cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded px-1 py-0.5">
                                    {praticado > 0 ? formatMoeda(praticado) : '—'}
                                  </span>
                                </TooltipTrigger>
                                {praticado > 0 && (
                                  <TooltipContent side="top" className="text-xs">
                                    <div className="font-semibold">{canal.nome}</div>
                                    <div>Preço médio: {formatMoeda(praticado)}</div>
                                    <div>Qtd vendida: {qtdCanal.toLocaleString('pt-BR')} un</div>
                                    {precoTabela > 0 && (
                                      <div className="text-muted-foreground mt-0.5">
                                        Tabela: {formatMoeda(precoTabela)}
                                      </div>
                                    )}
                                    {isAbaixo5Pct && (
                                      <div className="text-rose-600 dark:text-rose-400 font-semibold mt-1">
                                        Receita em risco:{' '}
                                        {formatMoeda((precoTabela - praticado) * qtdCanal)}
                                      </div>
                                    )}
                                  </TooltipContent>
                                )}
                              </Tooltip>
                            </TooltipProvider>
                          </td>

                          {/* Delta vs Tabela */}
                          <td
                            className={cn(
                              'p-2 text-center align-middle',
                              isAbaixo5Pct && 'bg-rose-500/5',
                            )}
                            tabIndex={0}
                            aria-label={ariaLabelDelta}
                            role="cell"
                          >
                            {deltaPct !== null ? (
                              <span
                                className={cn(
                                  'inline-flex items-center gap-0.5 font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                  isAbaixo5Pct
                                    ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 ring-1 ring-rose-500/20'
                                    : isAcima
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-muted-foreground',
                                )}
                                title={
                                  isAbaixo5Pct
                                    ? `Alerta: preço praticado ${Math.abs(deltaPct).toLocaleString(
                                        'pt-BR',
                                        { minimumFractionDigits: 1, maximumFractionDigits: 1 },
                                      )}% abaixo da tabela (${formatMoeda(precoTabela)})`
                                    : `Delta: ${formatDeltaPct(deltaPct)} vs tabela`
                                }
                              >
                                {isAbaixo5Pct && (
                                  <AlertTriangle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
                                )}
                                {formatDeltaPct(deltaPct)}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/40 font-mono text-[11px]">
                                —
                              </span>
                            )}
                          </td>
                        </React.Fragment>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
