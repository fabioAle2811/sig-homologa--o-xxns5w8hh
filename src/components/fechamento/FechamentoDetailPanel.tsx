import React, { useState, useEffect, useCallback, useTransition } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  DollarSign,
  HelpCircle,
  Layers,
  Loader2,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react'
import { formatCurrencyValue, formatQuantity3Decimals } from '@/lib/mascara-moeda'
import { listarItensPaginadosDoFechamento } from '@/services/fechamentosEstoque'
import { StatusBadge } from './FechamentosList'
import type { FechamentoEstoque, FechamentoItem, StatusCustoItem } from '@/types/estoque'
import type { Filial } from '@/types/inventory'

interface FechamentoDetailPanelProps {
  fechamento: FechamentoEstoque
  filiais: Filial[]
  isAdmin: boolean
  onClose: () => void
  onRequestCancelar: (fechamento: FechamentoEstoque) => void
}

export const StatusCustoBadge: React.FC<{ status?: StatusCustoItem }> = ({ status }) => {
  switch (status) {
    case 'Calculado':
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800 text-[11px]"
        >
          Calculado
        </Badge>
      )
    case 'Parcial':
      return (
        <Badge
          variant="outline"
          className="bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800 text-[11px]"
        >
          Parcial
        </Badge>
      )
    case 'Sem custo':
      return (
        <Badge
          variant="outline"
          className="bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800 text-[11px]"
        >
          Sem custo
        </Badge>
      )
    default:
      return (
        <Badge variant="secondary" className="text-[11px]">
          {status || '—'}
        </Badge>
      )
  }
}

export const FechamentoDetailPanel: React.FC<FechamentoDetailPanelProps> = ({
  fechamento,
  filiais,
  isAdmin,
  onClose,
  onRequestCancelar,
}) => {
  const [searchTerm, setSearchTerm] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const [items, setItems] = useState<FechamentoItem[]>([])
  const [totalPages, setTotalPages] = useState(1)
  const [totalItems, setTotalItems] = useState(0)
  const [isLoadingItems, setIsLoadingItems] = useState(false)
  const [errorLoading, setErrorLoading] = useState<string | null>(null)
  const [, startTransition] = useTransition()

  const filialNome = (() => {
    const f = filiais.find((it) => it.id === fechamento.filial)
    return f ? f.nome_fantasia || f.nome : fechamento.filial || 'Sem filial'
  })()

  const formatRef = (refStr: string): string => {
    if (!refStr) return '—'
    const parts = refStr.split('-')
    if (parts.length === 2) {
      return `${parts[1]}/${parts[0]}`
    }
    return refStr
  }

  const formatDataBr = (dataStr?: string): string => {
    if (!dataStr) return '—'
    const parts = dataStr.split('T')[0].split('-')
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`
    }
    return dataStr
  }

  const carregarItens = useCallback(
    async (page: number, search: string) => {
      setIsLoadingItems(true)
      setErrorLoading(null)
      try {
        const res = await listarItensPaginadosDoFechamento({
          fechamentoId: fechamento.id,
          page,
          perPage: 50,
          search,
        })
        setItems(res.items)
        setTotalPages(res.totalPages || 1)
        setTotalItems(res.totalItems)
        setCurrentPage(res.page)
      } catch (err) {
        console.error('[FechamentoDetail] Erro ao carregar itens:', err)
        setErrorLoading('Não foi possível carregar os itens deste fechamento.')
      } finally {
        setIsLoadingItems(false)
      }
    },
    [fechamento.id],
  )

  useEffect(() => {
    carregarItens(1, searchTerm)
    setCurrentPage(1)
  }, [carregarItens, searchTerm])

  const handleSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    startTransition(() => {
      setSearchTerm(val)
    })
  }

  const handlePrevPage = () => {
    if (currentPage > 1) {
      const p = currentPage - 1
      setCurrentPage(p)
      carregarItens(p, searchTerm)
    }
  }

  const handleNextPage = () => {
    if (currentPage < totalPages) {
      const p = currentPage + 1
      setCurrentPage(p)
      carregarItens(p, searchTerm)
    }
  }

  const cobertura = fechamento.cobertura_percentual ?? 0
  const isCoberturaBaixa = cobertura < 90

  return (
    <Card className="border-border shadow-md">
      <CardHeader className="pb-4 border-b border-border/70">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <CardTitle className="text-lg font-bold">
                Detalhes do Fechamento — {formatRef(fechamento.referencia)}
              </CardTitle>
              <StatusBadge status={fechamento.status} />
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Filial: <span className="font-medium text-foreground">{filialNome}</span> • Data
              congelada:{' '}
              <span className="font-medium text-foreground">
                {formatDataBr(fechamento.data_fechamento || fechamento.created)}
              </span>
            </p>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && fechamento.status === 'Consolidado' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => onRequestCancelar(fechamento)}
                className="text-rose-600 border-rose-200 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-900/60 dark:hover:bg-rose-950/40 min-h-[44px] sm:min-h-0"
              >
                <Ban className="w-4 h-4 mr-1.5" />
                Cancelar fechamento
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              aria-label="Fechar detalhes"
              className="h-9 w-9 text-muted-foreground hover:text-foreground"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4 sm:p-6 space-y-5">
        {/* Sumário do Cabeçalho */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {/* Valor Total Congelado */}
          <div className="p-3.5 rounded-lg border border-border bg-card">
            <div className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <DollarSign className="w-3.5 h-3.5 text-primary" />
              Valor total congelado
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-foreground mt-1">
              {formatCurrencyValue(fechamento.valor_total, true) || 'R$ 0,00'}
            </div>
          </div>

          {/* Total de Itens */}
          <div className="p-3.5 rounded-lg border border-border bg-card">
            <div className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <Layers className="w-3.5 h-3.5" />
              Total de itens
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-foreground mt-1">
              {fechamento.itens_total ?? 0}
            </div>
          </div>

          {/* Calculados */}
          <div className="p-3.5 rounded-lg border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/40 dark:bg-emerald-950/20">
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Custo calculado
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-emerald-700 dark:text-emerald-300 mt-1">
              {fechamento.itens_calculados ?? 0}
            </div>
          </div>

          {/* Parciais */}
          <div className="p-3.5 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50/40 dark:bg-amber-950/20">
            <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              Custo parcial
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-amber-700 dark:text-amber-300 mt-1">
              {fechamento.itens_parciais ?? 0}
            </div>
          </div>

          {/* Sem Custo */}
          <div className="p-3.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/40 dark:bg-rose-950/20">
            <div className="text-[11px] text-rose-700 dark:text-rose-400 font-medium flex items-center gap-1">
              <HelpCircle className="w-3.5 h-3.5" />
              Sem custo
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-rose-700 dark:text-rose-300 mt-1">
              {fechamento.itens_sem_custo ?? 0}
            </div>
          </div>

          {/* Cobertura */}
          <div className="p-3.5 rounded-lg border border-border bg-card">
            <div className="text-[11px] text-muted-foreground font-medium flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              Cobertura
            </div>
            <div
              className={`text-base sm:text-lg font-bold font-mono mt-1 ${
                isCoberturaBaixa
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {cobertura.toFixed(1).replace('.', ',')}%
            </div>
          </div>
        </div>

        {/* STEP 4: Aviso explícito em português quando a cobertura for abaixo de 90% */}
        {isCoberturaBaixa && (
          <Alert className="border-amber-300 bg-amber-50/80 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            <AlertTitle className="text-sm font-semibold">
              Atenção: Cobertura de custo abaixo de 90% ({cobertura.toFixed(1).replace('.', ',')}%)
            </AlertTitle>
            <AlertDescription className="text-xs mt-1 text-amber-800 dark:text-amber-300 leading-relaxed">
              Existem itens com saldo de estoque sem custo unitário definido. Itens sem custo tornam
              o custo real apurado otimista, pois seu consumo não será valorizado integralmente no
              resultado do período.
            </AlertDescription>
          </Alert>
        )}

        {/* Observações do fechamento se houver */}
        {fechamento.observacao && (
          <div className="p-3 rounded-md bg-muted/40 border border-border text-xs text-muted-foreground whitespace-pre-wrap">
            <span className="font-semibold text-foreground">Observação: </span>
            {fechamento.observacao}
          </div>
        )}

        {/* Barra de Busca de Itens */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              type="text"
              placeholder="Buscar por código ou nome do item..."
              value={searchTerm}
              onChange={handleSearchChange}
              className="pl-9 h-10 text-sm placeholder:text-muted-foreground/45"
            />
          </div>

          <div className="text-xs text-muted-foreground/80 self-end sm:self-center">
            {totalItems} {totalItems === 1 ? 'item congelado' : 'itens congelados'} (50 por página)
          </div>
        </div>

        {/* Tabela de Itens */}
        {isLoadingItems ? (
          <div className="flex items-center justify-center py-12 text-muted-foreground">
            <Loader2 className="w-6 h-6 animate-spin mr-2" />
            <span className="text-sm">Carregando itens...</span>
          </div>
        ) : errorLoading ? (
          <div className="text-center py-8 text-destructive text-sm">{errorLoading}</div>
        ) : items.length === 0 ? (
          <div className="text-center py-10 border border-dashed rounded-lg border-border text-muted-foreground text-sm">
            Nenhum item encontrado com os critérios de busca informados.
          </div>
        ) : (
          <>
            {/* Tabela Desktop */}
            <div className="hidden md:block rounded-md border border-border overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/50">
                  <TableRow>
                    <TableHead className="font-semibold text-xs w-28">Código</TableHead>
                    <TableHead className="font-semibold text-xs">Item</TableHead>
                    <TableHead className="font-semibold text-xs w-20">Unidade</TableHead>
                    <TableHead className="font-semibold text-xs text-right w-28">
                      Quantidade
                    </TableHead>
                    <TableHead className="font-semibold text-xs text-right w-32">
                      Custo unitário
                    </TableHead>
                    <TableHead className="font-semibold text-xs text-right w-32">
                      Valor total
                    </TableHead>
                    <TableHead className="font-semibold text-xs text-center w-32">
                      Status do custo
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id} className="hover:bg-muted/30">
                      <TableCell className="font-mono text-xs py-3">{item.codigo || '—'}</TableCell>
                      <TableCell className="text-sm py-3 font-medium">
                        {item.nome || '—'}
                        {Boolean(item.componentes_sem_custo && item.componentes_sem_custo > 0) && (
                          <span className="ml-2 text-[11px] text-amber-600 dark:text-amber-400 font-normal">
                            ({item.componentes_sem_custo} comp. sem custo)
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs py-3 text-muted-foreground">
                        {item.unidade || '—'}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono py-3">
                        {formatQuantity3Decimals(item.quantidade)}
                      </TableCell>
                      <TableCell className="text-xs text-right font-mono py-3 text-muted-foreground">
                        {formatCurrencyValue(item.custo_unitario, true) || 'R$ 0,00'}
                      </TableCell>
                      <TableCell className="text-sm text-right font-mono py-3 font-medium">
                        {formatCurrencyValue(item.valor_total, true) || 'R$ 0,00'}
                      </TableCell>
                      <TableCell className="text-center py-3">
                        <StatusCustoBadge status={item.status_custo} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            {/* Cards Mobile */}
            <div className="md:hidden space-y-3">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="p-3.5 rounded-lg border border-border bg-card space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-muted-foreground">
                        Cód: {item.codigo || '—'}
                      </div>
                      <div className="text-sm font-semibold text-foreground">
                        {item.nome || '—'}
                      </div>
                    </div>
                    <StatusCustoBadge status={item.status_custo} />
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs pt-1.5 border-t border-border/60">
                    <div>
                      <span className="text-muted-foreground">Qtd: </span>
                      <span className="font-mono font-medium">
                        {formatQuantity3Decimals(item.quantidade)} {item.unidade || ''}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-muted-foreground">Unit: </span>
                      <span className="font-mono">
                        {formatCurrencyValue(item.custo_unitario, true) || 'R$ 0,00'}
                      </span>
                    </div>
                    <div className="col-span-2 flex justify-between items-center pt-1 border-t border-border/40">
                      <span className="text-muted-foreground font-medium">Valor total:</span>
                      <span className="font-mono font-bold text-sm text-primary">
                        {formatCurrencyValue(item.valor_total, true) || 'R$ 0,00'}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Paginação */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between pt-3 border-t border-border">
                <div className="text-xs text-muted-foreground">
                  Página {currentPage} de {totalPages}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handlePrevPage}
                    disabled={currentPage <= 1 || isLoadingItems}
                    className="h-8 px-2.5 min-h-[44px] sm:min-h-0"
                  >
                    <ChevronLeft className="w-4 h-4 mr-1" />
                    Anterior
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNextPage}
                    disabled={currentPage >= totalPages || isLoadingItems}
                    className="h-8 px-2.5 min-h-[44px] sm:min-h-0"
                  >
                    Próxima
                    <ChevronRight className="w-4 h-4 ml-1" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
