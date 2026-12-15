import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Link2,
  Search,
  FilterX,
  Loader2,
  ChevronLeft,
  ChevronRight,
  AlertCircle,
  Sparkles,
  CheckCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { SkuCombobox } from '@/components/SkuCombobox'
import { getFriendlyErrorMessage } from '@/services/errors'
import {
  listLancamentosSemVinculo,
  vincularLancamentoItem,
  fetchSkusParaVinculacao,
  fetchFornecedoresFiltro,
  findLancamentosMesmaDescricao,
  type LancamentoSemVinculo,
  type SkuOptionItem,
  type FavorecidoOptionItem,
  type ListSemVinculoFilters,
} from '@/services/vinculacaoInsumos'

function getDefaultDateRange(): { data_de: string; data_ate: string } {
  const end = new Date()
  const start = new Date()
  start.setDate(end.getDate() - 60)

  const format = (d: Date) => {
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  return {
    data_de: format(start),
    data_ate: format(end),
  }
}

function formatDate(iso: string): string {
  if (!iso) return '-'
  try {
    const d = new Date(iso)
    if (isNaN(d.getTime())) return iso.slice(0, 10)
    return d.toLocaleDateString('pt-BR', { timeZone: 'UTC' })
  } catch {
    return iso.slice(0, 10)
  }
}

function formatMoeda(val?: number): string {
  if (val === undefined || isNaN(val)) return '-'
  return val.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

function formatQtd(val?: number): string {
  if (val === undefined || isNaN(val)) return '-'
  return val.toLocaleString('pt-BR', {
    maximumFractionDigits: 3,
  })
}

export default function VinculacaoInsumos() {
  const { toast } = useToast()

  // Filtros padrão (últimos 60 dias)
  const defaultDates = useMemo(() => getDefaultDateRange(), [])
  const [dataDe, setDataDe] = useState<string>(defaultDates.data_de)
  const [dataAte, setDataAte] = useState<string>(defaultDates.data_ate)
  const [favorecido, setFavorecido] = useState<string>('todos')
  const [busca, setBusca] = useState<string>('')

  // Estado de dados
  const [loading, setLoading] = useState<boolean>(true)
  const [allLancamentos, setAllLancamentos] = useState<LancamentoSemVinculo[]>([])
  // Diagnóstico do resultado: POR QUE a lista está vazia.
  // Antes a tela mostrava sempre check verde de "tudo vinculado".
  const [diagnostico, setDiagnostico] = useState({
    candidatos: 0,
    jaIdentificadosPelaConta: 0,
    foraDoUniverso: 0,
    semItemNaConta: 0,
  })
  const [page, setPage] = useState<number>(1)
  const pageSize = 50

  // Catálogos
  const [skus, setSkus] = useState<SkuOptionItem[]>([])
  const [fornecedores, setFornecedores] = useState<FavorecidoOptionItem[]>([])

  // Seleções inline por linha { [lancamentoId]: skuId }
  const [rowSkuSelection, setRowSkuSelection] = useState<Record<string, string>>({})
  const [savingRowId, setSavingRowId] = useState<string | null>(null)

  // Seleção múltipla para lote
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [batchSkuId, setBatchSkuId] = useState<string>('')
  const [batchRunning, setBatchRunning] = useState<boolean>(false)
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  })

  // Modal de sugestão de vincular restantes com mesma descrição
  const [duplicateModal, setDuplicateModal] = useState<{
    open: boolean
    descricao: string
    skuId: string
    skuItem: string
    matchingItems: LancamentoSemVinculo[]
    loadingMatches: boolean
    applying: boolean
  }>({
    open: false,
    descricao: '',
    skuId: '',
    skuItem: '',
    matchingItems: [],
    loadingMatches: false,
    applying: false,
  })

  // Carregar catálogos iniciais
  useEffect(() => {
    let active = true

    async function loadCatalogs() {
      try {
        const [skusList, fornsList] = await Promise.all([
          fetchSkusParaVinculacao(),
          fetchFornecedoresFiltro(),
        ])
        if (active) {
          setSkus(skusList)
          setFornecedores(fornsList)
        }
      } catch (err) {
        console.error('[VinculacaoInsumos] Erro ao carregar catálogos:', err)
        toast({
          title: 'Erro ao carregar dados',
          description: 'Não foi possível carregar a lista de insumos e fornecedores.',
          variant: 'destructive',
        })
      }
    }

    loadCatalogs()

    return () => {
      active = false
    }
  }, [toast])

  // Derivações do resultado filtrado
  const totalItems = allLancamentos.length
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize))

  // Garante que a página atual seja válida caso a lista encolha
  const currentPage = Math.min(page, totalPages)

  // Itens visíveis na página atual
  const lancamentos = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize
    return allLancamentos.slice(startIndex, startIndex + pageSize)
  }, [allLancamentos, currentPage, pageSize])

  // Carregar lista de lançamentos
  const carregarLancamentos = useCallback(
    async (targetPage?: number) => {
      setLoading(true)
      try {
        const filters: ListSemVinculoFilters = {
          data_de: dataDe,
          data_ate: dataAte,
          favorecido: favorecido !== 'todos' ? favorecido : undefined,
          busca: busca.trim() || undefined,
        }

        const res = await listLancamentosSemVinculo(filters)
        setAllLancamentos(res.items)
        setDiagnostico({
          candidatos: res.candidatos ?? 0,
          jaIdentificadosPelaConta: res.jaIdentificadosPelaConta ?? 0,
          foraDoUniverso: res.foraDoUniverso ?? 0,
          semItemNaConta: res.semItemNaConta ?? 0,
        })
        if (targetPage !== undefined) {
          setPage(targetPage)
        }
        // Limpa seleção que não está mais visível
        setSelectedIds(new Set())
      } catch (err) {
        console.error('[VinculacaoInsumos] Erro ao listar lançamentos:', err)
        toast({
          title: 'Erro ao consultar lançamentos',
          description: 'Não foi possível obter os lançamentos sem vínculo de insumo.',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    },
    [dataDe, dataAte, favorecido, busca, toast],
  )

  useEffect(() => {
    carregarLancamentos(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataDe, dataAte, favorecido])

  // Disparo manual para busca por texto ao submeter ou limpar
  const handleBuscar = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    carregarLancamentos(1)
  }

  const handleLimparFiltros = () => {
    const defaults = getDefaultDateRange()
    setDataDe(defaults.data_de)
    setDataAte(defaults.data_ate)
    setFavorecido('todos')
    setBusca('')
    // useEffect disparará com as novas datas
  }

  // Vincular linha individual
  const handleVincularIndividual = async (item: LancamentoSemVinculo) => {
    const chosenItemId = rowSkuSelection[item.id]
    if (!chosenItemId) {
      toast({
        title: 'Selecione um item',
        description: 'Escolha o insumo ou produto de revenda antes de vincular.',
        variant: 'destructive',
      })
      return
    }

    const itemObj = skus.find((s) => s.id === chosenItemId)
    const itemName = itemObj?.item || 'Item'
    const itemTipo = itemObj?.tipo || 'sku'

    setSavingRowId(item.id)
    try {
      await vincularLancamentoItem(item.id, chosenItemId, itemTipo)
      toast({
        title: 'Lançamento vinculado',
        description: `Vinculado a ${itemName} — custo médio atualizado.`,
      })

      // Remove da lista localmente
      setAllLancamentos((prev) => prev.filter((row) => row.id !== item.id))
      setSelectedIds((prev) => {
        const next = new Set(prev)
        next.delete(item.id)
        return next
      })

      // Checa se há outros registros com a mesma descrição
      if (item.descricao && item.descricao.trim()) {
        try {
          const matches = await findLancamentosMesmaDescricao(item.descricao, item.id)
          if (matches.length > 0) {
            setDuplicateModal({
              open: true,
              descricao: item.descricao,
              skuId: chosenItemId,
              skuItem: itemName,
              matchingItems: matches,
              loadingMatches: false,
              applying: false,
            })
          }
        } catch (matchErr) {
          console.warn('[VinculacaoInsumos] Erro ao buscar repetidos:', matchErr)
        }
      }
    } catch (err) {
      console.error('[VinculacaoInsumos] Erro ao vincular lançamento individual:', err)
      toast({
        title: 'Erro ao vincular',
        description: getFriendlyErrorMessage(
          err,
          'Não foi possível vincular este lançamento. Tente novamente.',
        ),
        variant: 'destructive',
      })
    } finally {
      setSavingRowId(null)
    }
  }

  // Confirmar vínculo em lote dos itens com mesma descrição
  const handleConfirmarRestantesMesmaDescricao = async () => {
    const { matchingItems, skuId, skuItem } = duplicateModal
    if (matchingItems.length === 0 || !skuId) return

    setDuplicateModal((prev) => ({ ...prev, applying: true }))

    const itemObj = skus.find((s) => s.id === skuId)
    const itemTipo = itemObj?.tipo || 'sku'

    let sucessos = 0
    let falhas = 0

    for (const match of matchingItems) {
      try {
        await vincularLancamentoItem(match.id, skuId, itemTipo)
        sucessos++
      } catch (err) {
        console.error(`[VinculacaoInsumos] Erro ao vincular repetido ${match.id}:`, err)
        falhas++
      }
    }

    setDuplicateModal((prev) => ({ ...prev, open: false, applying: false }))

    if (falhas === 0) {
      toast({
        title: 'Lote concluído com sucesso',
        description: `${sucessos} lançamentos restantes vinculados a ${skuItem} — custo médio atualizado.`,
      })
    } else {
      toast({
        title: 'Vínculo em lote concluído com avisos',
        description: `${sucessos} vinculados com sucesso e ${falhas} falhas.`,
        variant: 'destructive',
      })
    }

    // Recarrega lista para atualizar contagens
    carregarLancamentos(currentPage)
  }

  // Seleção múltipla
  const handleToggleSelectAll = () => {
    if (selectedIds.size === lancamentos.length && lancamentos.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(lancamentos.map((l) => l.id)))
    }
  }

  const handleToggleRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  // Vincular em lote dos selecionados
  const handleVincularSelecionados = async () => {
    if (selectedIds.size === 0) {
      toast({
        title: 'Nenhum lançamento selecionado',
        description: 'Marque ao menos um lançamento na tabela para vincular em lote.',
        variant: 'destructive',
      })
      return
    }

    if (!batchSkuId) {
      toast({
        title: 'Selecione o item do lote',
        description: 'Escolha qual insumo ou produto será atribuído aos lançamentos selecionados.',
        variant: 'destructive',
      })
      return
    }

    const itemObj = skus.find((s) => s.id === batchSkuId)
    const itemName = itemObj?.item || 'Item'
    const itemTipo = itemObj?.tipo || 'sku'
    const idsArray = Array.from(selectedIds)
    const total = idsArray.length

    setBatchRunning(true)
    setBatchProgress({ current: 0, total })

    let sucessos = 0
    let falhas = 0

    for (let i = 0; i < total; i++) {
      const id = idsArray[i]
      setBatchProgress({ current: i + 1, total })
      try {
        await vincularLancamentoItem(id, batchSkuId, itemTipo)
        sucessos++
      } catch (err) {
        console.error(`[VinculacaoInsumos] Falha ao vincular ${id}:`, err)
        falhas++
      }
    }

    setBatchRunning(false)
    setSelectedIds(new Set())
    setBatchSkuId('')

    if (falhas === 0) {
      toast({
        title: 'Vínculo em lote concluído',
        description: `${sucessos} lançamentos vinculados a ${itemName} com sucesso — custo médio atualizado.`,
      })
    } else {
      toast({
        title: 'Vínculo em lote concluído com pendências',
        description: `${sucessos} lançamentos vinculados e ${falhas} falhas detectadas.`,
        variant: 'destructive',
      })
    }

    carregarLancamentos(currentPage)
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2 border-b">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <Link2 className="h-6 w-6 text-primary" />
              Vincular Itens
            </h1>
            <Badge variant="secondary" className="font-semibold text-xs px-2.5 py-0.5">
              {totalItems} lançamentos sem vínculo
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Vincule compras aos insumos ou produtos de revenda cadastrados para calcular e manter
            atualizado o custo médio móvel ponderado dos últimos 4 meses automaticamente.
          </p>
        </div>
      </div>

      {/* Barra de Filtros */}
      <div className="bg-card border rounded-lg p-4 shadow-xs space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {/* Período De */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Data inicial
            </label>
            <Input
              type="date"
              value={dataDe}
              onChange={(e) => setDataDe(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          {/* Período Até */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Data final
            </label>
            <Input
              type="date"
              value={dataAte}
              onChange={(e) => setDataAte(e.target.value)}
              className="h-9 text-xs"
            />
          </div>

          {/* Favorecido */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Favorecido
            </label>
            <Select value={favorecido} onValueChange={setFavorecido}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Todos os favorecidos" />
              </SelectTrigger>
              <SelectContent className="max-h-[250px]">
                <SelectItem value="todos">Todos os favorecidos</SelectItem>
                {fornecedores.map((f) => (
                  <SelectItem key={f.id} value={f.id} className="text-xs">
                    {f.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Busca por Descrição */}
          <div>
            <label className="text-xs font-medium text-muted-foreground block mb-1">
              Buscar na descrição
            </label>
            <div className="flex gap-1.5">
              <Input
                placeholder="Ex: Queijo Mussarela..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleBuscar()
                }}
                className="h-9 text-xs flex-1"
              />
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleBuscar()}
                className="h-9 px-3"
                title="Filtrar por texto"
              >
                <Search className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-2 border-t text-xs">
          <span className="text-muted-foreground">
            {totalItems === 0
              ? 'Nenhum lançamento sem vínculo para os filtros atuais.'
              : `Exibindo página ${currentPage} de ${totalPages} (${totalItems} no total).`}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleLimparFiltros}
            className="h-8 text-xs text-muted-foreground hover:text-foreground"
          >
            <FilterX className="h-3.5 w-3.5 mr-1.5" />
            Limpar filtros
          </Button>
        </div>
      </div>

      {/* Ação em lote flutuante/acima da tabela */}
      {selectedIds.size > 0 && (
        <div className="bg-primary/5 border border-primary/20 rounded-lg p-3 flex flex-col md:flex-row items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCheck className="h-4 w-4 text-primary" />
            <span className="text-xs font-semibold text-foreground">
              {selectedIds.size}{' '}
              {selectedIds.size === 1 ? 'lançamento selecionado' : 'lançamentos selecionados'}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-2 w-full md:w-auto">
            <div className="w-full sm:w-[320px]">
              <SkuCombobox
                skus={skus}
                value={batchSkuId}
                onChange={setBatchSkuId}
                disabled={batchRunning}
                placeholder="Escolha o insumo ou revenda para os selecionados..."
              />
            </div>
            <Button
              type="button"
              size="sm"
              onClick={handleVincularSelecionados}
              disabled={batchRunning || !batchSkuId}
              className="h-9 text-xs whitespace-nowrap w-full sm:w-auto"
            >
              {batchRunning ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Vinculando {batchProgress.current} de {batchProgress.total}…
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 mr-1.5" />
                  Vincular selecionados
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* Progresso de lote inline se ativo */}
      {batchRunning && (
        <div className="space-y-1">
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>Vinculando registros em lote...</span>
            <span>
              {batchProgress.current} / {batchProgress.total}
            </span>
          </div>
          <Progress
            value={(batchProgress.current / Math.max(1, batchProgress.total)) * 100}
            className="h-2"
          />
        </div>
      )}

      {/* Tabela de Lançamentos */}
      <div className="border rounded-lg bg-card shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left grafite-head">
            {/* Cabecalho no padrao Grafite: tinta com texto Papel.
                Antes era `bg-muted/60`, classe que NAO existe no CSS gerado
                (o Tailwind nao cria opacidade para var solida) — o thead ficava
                transparente e o texto herdava o cinza fraco do text-muted-foreground.
                `.grafite-head` toca SO o thead: as linhas seguem como estavam. */}
            <thead className="font-semibold border-b">
              <tr>
                <th className="py-2.5 px-3 w-10 text-center">
                  <Checkbox
                    checked={
                      lancamentos.length > 0 && selectedIds.size === lancamentos.length
                        ? true
                        : selectedIds.size > 0
                          ? 'indeterminate'
                          : false
                    }
                    onCheckedChange={handleToggleSelectAll}
                    aria-label="Selecionar todos os lançamentos da página"
                  />
                </th>
                <th className="py-2.5 px-3 w-24">Data</th>
                <th className="py-2.5 px-3 min-w-[200px]">Descrição</th>
                <th className="py-2.5 px-3 w-28">Documento</th>
                <th className="py-2.5 px-3 min-w-[140px]">Favorecido</th>
                <th className="py-2.5 px-3 w-20 text-right">Qtd</th>
                <th className="py-2.5 px-3 w-20">Unidade</th>
                <th className="py-2.5 px-3 w-24 text-right">Valor Unit.</th>
                <th className="py-2.5 px-3 w-24 text-right">Valor</th>
                <th className="py-2.5 px-3 min-w-[280px]">Vincular a Item</th>
                <th className="py-2.5 px-3 w-24 text-center">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Loader2 className="h-6 w-6 animate-spin text-primary" />
                      <span>Carregando lançamentos sem vínculo...</span>
                    </div>
                  </td>
                </tr>
              ) : lancamentos.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-12 text-center text-muted-foreground">
                    <div className="flex flex-col items-center justify-center gap-2">
                      {diagnostico.candidatos === 0 ? (
                        <>
                          <Search className="h-8 w-8 text-muted-foreground opacity-50" />
                          <span className="font-medium text-foreground">
                            Nenhuma compra no período de {formatDate(dataDe)} a{' '}
                            {formatDate(dataAte)}
                          </span>
                          <span className="text-xs text-muted-foreground max-w-md">
                            Não há lançamento com quantidade neste intervalo de datas. Ajuste as
                            datas acima para conferir outro período.
                          </span>
                        </>
                      ) : diagnostico.jaIdentificadosPelaConta === diagnostico.candidatos ? (
                        <>
                          <CheckCheck className="h-8 w-8 text-emerald-600 opacity-60" />
                          <span className="font-medium text-foreground">
                            Tudo vinculado de fato
                          </span>
                          <span className="text-xs text-muted-foreground max-w-md">
                            As {diagnostico.candidatos} compras do período já têm o insumo
                            identificado na própria conta do Plano de Contas. Nenhuma pendência.
                          </span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="h-8 w-8 text-amber-600 opacity-70" />
                          <span className="font-medium text-foreground">
                            Nada a vincular por aqui — e o motivo não é vínculo
                          </span>
                          <span className="text-xs text-muted-foreground max-w-md">
                            Nenhuma das {diagnostico.candidatos} compras do período está em conta de
                            insumo ou produto de revenda. {diagnostico.foraDoUniverso}{' '}
                            {diagnostico.foraDoUniverso === 1 ? 'está' : 'estão'} em contas de
                            despesa, imobilizado ou sem conta — o que não passa por esta tela.
                          </span>
                          <span className="text-[11px] text-muted-foreground max-w-md">
                            Para aparecer aqui, a conta do lançamento precisa chegar a um nó de
                            insumo ou produto (MPP / 3010000 / 3000050).
                          </span>
                        </>
                      )}
                    </div>{' '}
                  </td>
                </tr>
              ) : (
                lancamentos.map((item) => {
                  const isSelected = selectedIds.has(item.id)
                  const isSavingThis = savingRowId === item.id
                  const currentSelectedSku = rowSkuSelection[item.id]

                  return (
                    <tr
                      key={item.id}
                      className={cn(
                        'hover:bg-muted/40 transition-colors',
                        isSelected && 'bg-primary/5',
                      )}
                    >
                      <td className="py-2 px-3 text-center">
                        <Checkbox
                          checked={isSelected}
                          onCheckedChange={() => handleToggleRow(item.id)}
                          aria-label={`Selecionar lançamento ${item.descricao}`}
                        />
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-muted-foreground">
                        {formatDate(item.data)}
                      </td>
                      <td className="py-2 px-3">
                        <div
                          className="font-medium text-foreground max-w-[280px] truncate"
                          title={item.descricao}
                        >
                          {item.descricao || '(Sem descrição)'}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-muted-foreground whitespace-nowrap">
                        {item.documento || '-'}
                      </td>
                      <td className="py-2 px-3">
                        <div
                          className="max-w-[180px] truncate text-muted-foreground"
                          title={item.favorecido_nome || item.favorecido}
                        >
                          {item.favorecido_nome || '-'}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right font-mono">{formatQtd(item.qtd)}</td>
                      <td className="py-2 px-3 text-muted-foreground">
                        {item.unidade_sigla || '-'}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-muted-foreground">
                        {formatMoeda(item.valor_unit)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium text-foreground">
                        {formatMoeda(item.valor)}
                      </td>
                      <td className="py-2 px-3">
                        <SkuCombobox
                          skus={skus}
                          value={currentSelectedSku}
                          onChange={(newItemId) =>
                            setRowSkuSelection((prev) => ({
                              ...prev,
                              [item.id]: newItemId,
                            }))
                          }
                          disabled={isSavingThis || batchRunning}
                          placeholder="Escolha o item..."
                        />
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={!currentSelectedSku || isSavingThis || batchRunning}
                          onClick={() => handleVincularIndividual(item)}
                          className="h-8 px-2.5 text-xs text-primary hover:text-primary hover:bg-primary/10 border-primary/30"
                        >
                          {isSavingThis ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>
                              <Link2 className="h-3.5 w-3.5 mr-1" />
                              Vincular
                            </>
                          )}
                        </Button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t bg-muted/20 text-xs">
            <span className="text-muted-foreground">
              Página {currentPage} de {totalPages} · {totalItems} lançamentos
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || loading}
                className="h-8 px-2.5"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                Anterior
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || loading}
                className="h-8 px-2.5"
              >
                Próxima
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Dialog de sugestão: Vincular N restantes com mesma descrição */}
      <Dialog
        open={duplicateModal.open}
        onOpenChange={(isOpen) => {
          if (!duplicateModal.applying) {
            setDuplicateModal((prev) => ({ ...prev, open: isOpen }))
          }
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-semibold">
              <Sparkles className="h-5 w-5 text-amber-500" />
              Vincular outros itens com a mesma descrição?
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground pt-1">
              Encontramos outros{' '}
              <strong className="text-foreground">
                {duplicateModal.matchingItems.length} lançamentos sem vínculo
              </strong>{' '}
              com a mesma descrição exata.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="p-2.5 rounded-md bg-muted/50 border space-y-1">
              <div className="text-muted-foreground font-medium">Descrição:</div>
              <div className="font-semibold text-foreground break-all">
                {duplicateModal.descricao}
              </div>
              <div className="text-muted-foreground pt-1 font-medium">Item a vincular:</div>
              <div className="font-semibold text-primary">{duplicateModal.skuItem}</div>
            </div>

            <p className="text-muted-foreground">
              Deseja vincular automaticamente todos os{' '}
              <strong>{duplicateModal.matchingItems.length}</strong> restantes agora? Isso
              atualizará o custo médio de <strong>{duplicateModal.skuItem}</strong> de uma só vez.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={duplicateModal.applying}
              onClick={() => setDuplicateModal((prev) => ({ ...prev, open: false }))}
              className="text-xs"
            >
              Não agora
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={duplicateModal.applying}
              onClick={handleConfirmarRestantesMesmaDescricao}
              className="text-xs"
            >
              {duplicateModal.applying ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                  Vinculando {duplicateModal.matchingItems.length}…
                </>
              ) : (
                <>
                  <CheckCheck className="h-3.5 w-3.5 mr-1.5" />
                  Vincular {duplicateModal.matchingItems.length} restantes
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
