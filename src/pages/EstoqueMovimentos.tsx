import { useState, useEffect, useCallback, useTransition } from 'react'
import {
  ArrowDownLeft,
  ArrowDownRight,
  RotateCcw,
  SlidersHorizontal,
  Plus,
  RefreshCw,
  Search,
  Building2,
  Calendar,
  AlertCircle,
  Inbox,
  ArrowLeftRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import { fetchFiliais } from '@/services/filiais'
import type { Filial } from '@/types/inventory'
import type {
  MovimentacaoEstoque,
  TipoMovimentacaoEstoque,
  MovimentacoesFilterParams,
} from '@/types/estoque'
import {
  listMovimentacoesEstoque,
  listItensElegiveis,
  type ItemElegivelMovimento,
} from '@/services/movimentacoes-estoque'
import { NovaMovimentacaoDialog } from '@/components/estoque/NovaMovimentacaoDialog'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

function formatDateBR(dateString: string): string {
  if (!dateString) return '-'
  try {
    const raw = dateString.slice(0, 10)
    const [year, month, day] = raw.split('-')
    if (year && month && day) {
      return `${day}/${month}/${year}`
    }
    return new Date(dateString).toLocaleDateString('pt-BR')
  } catch {
    return dateString
  }
}

function getTipoBadge(tipo: TipoMovimentacaoEstoque) {
  switch (tipo) {
    case 'entrada':
      return (
        <Badge
          variant="outline"
          className="bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800"
        >
          <ArrowDownLeft className="w-3 h-3 mr-1" />
          Entrada
        </Badge>
      )
    case 'baixa':
      return (
        <Badge
          variant="outline"
          className="bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800"
        >
          <ArrowDownRight className="w-3 h-3 mr-1" />
          Baixa
        </Badge>
      )
    case 'estorno':
      return (
        <Badge
          variant="outline"
          className="bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-400 dark:border-blue-800"
        >
          <RotateCcw className="w-3 h-3 mr-1" />
          Estorno
        </Badge>
      )
    case 'ajuste':
      return (
        <Badge
          variant="outline"
          className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800"
        >
          <SlidersHorizontal className="w-3 h-3 mr-1" />
          Ajuste
        </Badge>
      )
    default:
      return <Badge variant="secondary">{tipo}</Badge>
  }
}

function getOrigemBadge(origem: string) {
  switch (origem) {
    case 'nfe':
      return (
        <Badge variant="secondary" className="text-xs">
          NF-e
        </Badge>
      )
    case 'manual':
      return (
        <Badge variant="outline" className="text-xs">
          Manual
        </Badge>
      )
    case 'inventario':
      return (
        <Badge
          variant="secondary"
          className="text-xs bg-purple-50 text-purple-700 border-purple-200"
        >
          Inventário
        </Badge>
      )
    default:
      return (
        <Badge variant="outline" className="text-xs">
          {origem}
        </Badge>
      )
  }
}

export default function EstoqueMovimentos() {
  const { toast } = useToast()
  const [, startTransition] = useTransition()

  // Filtros
  const [periodoDe, setPeriodoDe] = useState<string>('')
  const [periodoAte, setPeriodoAte] = useState<string>('')
  const [tipo, setTipo] = useState<TipoMovimentacaoEstoque | 'todos'>('todos')
  const [filialId, setFilialId] = useState<string>('todas')
  const [searchItem, setSearchItem] = useState<string>('')

  // Estado da listagem
  const [movimentos, setMovimentos] = useState<MovimentacaoEstoque[]>([])
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState<number>(1)
  const [totalPages, setTotalPages] = useState<number>(1)
  const [totalItems, setTotalItems] = useState<number>(0)

  // Dialog nova movimentação
  const [dialogOpen, setDialogOpen] = useState<boolean>(false)
  const [itensElegiveis, setItensElegiveis] = useState<ItemElegivelMovimento[]>([])
  const [itensLoading, setItensLoading] = useState<boolean>(false)

  // Filiais do sistema
  const [filiais, setFiliais] = useState<Filial[]>([])

  useEffect(() => {
    fetchFiliais()
      .then((data) => setFiliais(data.filter((f) => f.ativa)))
      .catch((err) => console.error('[EstoqueMovimentos] erro ao buscar filiais:', err))
  }, [])

  const carregarMovimentos = useCallback(async () => {
    try {
      setLoading(true)
      setError(null)
      const filterParams: MovimentacoesFilterParams = {
        periodoDe: periodoDe || undefined,
        periodoAte: periodoAte || undefined,
        tipo,
        filialId,
        searchItem: searchItem || undefined,
      }

      const res = await listMovimentacoesEstoque({
        page,
        perPage: 25,
        filterParams,
      })

      startTransition(() => {
        setMovimentos(res.items)
        setTotalPages(res.totalPages || 1)
        setTotalItems(res.totalItems || 0)
      })
    } catch (err) {
      console.error('[EstoqueMovimentos] erro ao listar:', err)
      setError('Não foi possível carregar as movimentações de estoque.')
      toast({
        title: 'Erro ao carregar movimentações',
        description: 'Falha ao buscar registros de estoque. Clique em tentar novamente.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, periodoDe, periodoAte, tipo, filialId, searchItem, toast])

  useEffect(() => {
    carregarMovimentos()
  }, [carregarMovimentos])

  // Realtime hook para auto-atualizar a lista quando houver novidades
  useRealtime<MovimentacaoEstoque>('movimentacoes_estoque', () => {
    carregarMovimentos()
  })

  // Carregar itens elegíveis ao abrir o dialog
  const handleOpenDialog = async () => {
    setDialogOpen(true)
    if (itensElegiveis.length === 0) {
      try {
        setItensLoading(true)
        const itens = await listItensElegiveis()
        setItensElegiveis(itens)
      } catch (err) {
        console.error('[EstoqueMovimentos] erro ao buscar itens elegíveis:', err)
        toast({
          title: 'Erro ao listar itens',
          description: 'Não foi possível carregar os itens controlados no estoque.',
          variant: 'destructive',
        })
      } finally {
        setItensLoading(false)
      }
    }
  }

  const limparFiltros = () => {
    setPeriodoDe('')
    setPeriodoAte('')
    setTipo('todos')
    setFilialId('todas')
    setSearchItem('')
    setPage(1)
  }

  return (
    <div className="grafite-flat w-full max-w-none px-3 py-4 md:px-4 space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="h-6 w-6 text-primary" />
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              Movimentações de Estoque
            </h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Histórico completo de entradas, baixas, estornos e ajustes de estoque.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={carregarMovimentos}
            disabled={loading}
            className="gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  onClick={handleOpenDialog}
                  size="sm"
                  aria-label="Nova Movimentação"
                  title="Nova Movimentação"
                  className="h-8 w-8 p-0 bg-foreground text-background hover:bg-foreground/90"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.5} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">Nova Movimentação</TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      {/* Barra de Filtros */}
      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3">
            {/* Busca textual de item */}
            <div className="md:col-span-2 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar por insumo, produto, doc ou obs..."
                value={searchItem}
                onChange={(e) => {
                  setSearchItem(e.target.value)
                  setPage(1)
                }}
                className="pl-9"
              />
            </div>

            {/* Filtro por tipo */}
            <div>
              <Select
                value={tipo}
                onValueChange={(val: TipoMovimentacaoEstoque | 'todos') => {
                  setTipo(val)
                  setPage(1)
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Tipo de movimento" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  <SelectItem value="entrada">Entradas</SelectItem>
                  <SelectItem value="baixa">Baixas</SelectItem>
                  <SelectItem value="estorno">Estornos</SelectItem>
                  <SelectItem value="ajuste">Ajustes</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Filtro por filial */}
            <div>
              <Select
                value={filialId}
                onValueChange={(val: string) => {
                  setFilialId(val)
                  setPage(1)
                }}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Todas as filiais" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas as filiais</SelectItem>
                  {filiais.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Período de/até */}
            <div className="flex items-center gap-2">
              <Input
                type="date"
                value={periodoDe}
                onChange={(e) => {
                  setPeriodoDe(e.target.value)
                  setPage(1)
                }}
                className="text-xs"
                title="Data inicial"
              />
              <span className="text-muted-foreground text-xs">até</span>
              <Input
                type="date"
                value={periodoAte}
                onChange={(e) => {
                  setPeriodoAte(e.target.value)
                  setPage(1)
                }}
                className="text-xs"
                title="Data final"
              />
            </div>
          </div>

          {(periodoDe || periodoAte || tipo !== 'todos' || filialId !== 'todas' || searchItem) && (
            <div className="flex justify-end pt-1">
              <Button
                variant="ghost"
                size="sm"
                onClick={limparFiltros}
                className="text-xs text-muted-foreground hover:text-foreground h-7"
              >
                Limpar filtros
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Conteúdo: 4 Estados (Loading / Erro / Vazio / Tabela) */}
      {loading && movimentos.length === 0 ? (
        <div className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </div>
      ) : error ? (
        <Card className="border-destructive/40">
          <CardContent className="flex flex-col items-center justify-center p-8 text-center space-y-3">
            <AlertCircle className="h-10 w-10 text-destructive" />
            <h3 className="font-semibold text-lg">Erro ao carregar movimentações</h3>
            <p className="text-sm text-muted-foreground max-w-md">{error}</p>
            <Button variant="outline" onClick={carregarMovimentos} className="gap-2">
              <RefreshCw className="h-4 w-4" />
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      ) : movimentos.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center p-12 text-center space-y-3">
            <Inbox className="h-12 w-12 text-muted-foreground/40" />
            <h3 className="font-semibold text-lg">Nenhuma movimentação encontrada</h3>
            <p className="text-sm text-muted-foreground max-w-md">
              Não há registros de movimentação para os filtros selecionados. Crie uma nova
              movimentação manual ou ajuste os filtros.
            </p>
            <Button onClick={handleOpenDialog} size="sm" className="gap-2 mt-2">
              <Plus className="h-4 w-4" />
              Nova Movimentação
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Tabela para Desktop (md+) */}
          <div className="hidden md:block rounded-sm border border-[#eceef1] bg-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="grafite-table w-full text-sm text-left">
                <thead className="bg-foreground text-background/70 text-[10.5px] uppercase tracking-wide">
                  <tr>
                    <th className="py-1.5 px-3 font-medium">Data</th>
                    <th className="py-1.5 px-3 font-medium">Item</th>
                    <th className="py-1.5 px-3 font-medium">Tipo</th>
                    <th className="py-1.5 px-3 font-medium text-right">Quantidade</th>
                    <th className="py-1.5 px-3 font-medium">Filial</th>
                    <th className="py-1.5 px-3 font-medium">Origem</th>
                    <th className="py-1.5 px-3 font-medium">Observação</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {movimentos.map((mov) => {
                    const isSku = mov.item_tipo === 'sku'
                    const nomeItem = isSku
                      ? mov.expand?.item_sku?.item || 'Insumo #' + mov.item_sku
                      : mov.expand?.item_produto?.nome || 'Produto #' + mov.item_produto
                    const nomeFilial = mov.expand?.filial?.nome || 'Filial #' + mov.filial
                    const unidade =
                      mov.unidade || (isSku ? mov.expand?.item_sku?.unidade_contagem : 'UN') || ''

                    return (
                      <tr key={mov.id} className="hover:bg-[#eef3ff] transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap text-muted-foreground">
                          {formatDateBR(mov.data)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <Badge
                              variant="outline"
                              className={
                                isSku
                                  ? 'bg-amber-50 text-amber-800 border-amber-200 text-[10px] px-1.5'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px] px-1.5'
                              }
                            >
                              {isSku ? 'Insumo' : 'Revenda'}
                            </Badge>
                            <span
                              className="font-medium text-foreground truncate max-w-xs"
                              title={nomeItem}
                            >
                              {nomeItem}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">{getTipoBadge(mov.tipo)}</td>
                        <td className="py-3 px-4 whitespace-nowrap text-right font-medium tabular-nums">
                          {mov.tipo === 'baixa' ? '-' : mov.tipo === 'entrada' ? '+' : ''}
                          {mov.quantidade} {unidade}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-muted-foreground">
                          {nomeFilial}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {getOrigemBadge(mov.origem)}
                        </td>
                        <td
                          className="py-3 px-4 text-xs text-muted-foreground max-w-xs truncate"
                          title={mov.observacao || ''}
                        >
                          {mov.observacao || '-'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Cards para Mobile (abaixo de md) */}
          <div className="grid grid-cols-1 gap-3 md:hidden">
            {movimentos.map((mov) => {
              const isSku = mov.item_tipo === 'sku'
              const nomeItem = isSku
                ? mov.expand?.item_sku?.item || 'Insumo #' + mov.item_sku
                : mov.expand?.item_produto?.nome || 'Produto #' + mov.item_produto
              const nomeFilial = mov.expand?.filial?.nome || 'Filial #' + mov.filial
              const unidade =
                mov.unidade || (isSku ? mov.expand?.item_sku?.unidade_contagem : 'UN') || ''

              return (
                <Card key={mov.id} className="p-4 space-y-2.5">
                  <div className="flex justify-between items-start gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge
                        variant="outline"
                        className={
                          isSku
                            ? 'bg-amber-50 text-amber-800 border-amber-200 text-[10px]'
                            : 'bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]'
                        }
                      >
                        {isSku ? 'Insumo' : 'Revenda'}
                      </Badge>
                      <span className="font-semibold text-sm line-clamp-1">{nomeItem}</span>
                    </div>
                    {getTipoBadge(mov.tipo)}
                  </div>

                  <div className="flex justify-between items-center text-sm pt-1 border-t">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{formatDateBR(mov.data)}</span>
                    </div>
                    <span className="font-bold tabular-nums">
                      {mov.tipo === 'baixa' ? '-' : mov.tipo === 'entrada' ? '+' : ''}
                      {mov.quantidade} {unidade}
                    </span>
                  </div>

                  <div className="flex justify-between items-center text-xs text-muted-foreground pt-1">
                    <div className="flex items-center gap-1">
                      <Building2 className="h-3 w-3" />
                      <span>{nomeFilial}</span>
                    </div>
                    <div>{getOrigemBadge(mov.origem)}</div>
                  </div>

                  {mov.observacao && (
                    <p className="text-xs text-muted-foreground bg-muted/40 p-2 rounded">
                      {mov.observacao}
                    </p>
                  )}
                </Card>
              )
            })}
          </div>

          {/* Paginação */}
          <div className="flex flex-col sm:flex-row justify-between items-center gap-3 pt-2 text-sm text-muted-foreground">
            <div>
              Exibindo {movimentos.length} de {totalItems} movimentações
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page <= 1 || loading}
              >
                Anterior
              </Button>
              <span className="text-xs px-2">
                Página {page} de {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages || loading}
              >
                Próxima
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Dialog Nova Movimentação */}
      <NovaMovimentacaoDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        filiais={filiais}
        itens={itensElegiveis}
        itensLoading={itensLoading}
        onSuccess={() => {
          carregarMovimentos()
        }}
      />
    </div>
  )
}
