import React, { useState, useEffect, useCallback, useMemo } from 'react'
import {
  Download,
  Loader2,
  RefreshCw,
  ChevronRight,
  ChevronDown,
  ChevronsUpDown,
  Maximize2,
  Minimize2,
  FileSpreadsheet,
  AlertCircle,
  HelpCircle,
  Plus,
  Trash2,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'

import { useToast } from '@/hooks/use-toast'
import { useNavigate } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { fetchFiliais } from '@/services/filiais'
import {
  fetchDRE as fetchDREService,
  type DRETreeNode,
  type DREBreakdownItem,
  type DREResponse,
  type DRERegime,
} from '@/services/dre'
import type { Filial } from '@/types/inventory'
import { fetchDreAnalitico } from '@/services/dreAnalitico'
import { exportarDreAnalitico } from '@/lib/exportarDreAnalitico'

export type { DRETreeNode, DREBreakdownItem, DREResponse }

export interface PeriodConfig {
  id: string
  label: string
  dataDe: string
  dataAte: string
}

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

function formatCurrency(val: number): string {
  return currencyFormatter.format(val || 0)
}

function formatPercent(val: number): string {
  // Mantém o sinal negativo quando o percentual for negativo
  const v = Number(val || 0)
  return `${v.toFixed(1)}%`
}

function calcPercentOfReceitaBruta(val: number, receitaBruta: number): string {
  if (!receitaBruta || receitaBruta === 0) return '0.0%'
  const p = (val / receitaBruta) * 100
  return `${p.toFixed(1)}%`
}

function calcPercentOfReceitaLiquida(val: number, receitaLiquida: number): string {
  if (!receitaLiquida || receitaLiquida === 0) return '0.0%'
  const p = (val / receitaLiquida) * 100
  return `${p.toFixed(1)}%`
}

function formatPeriodMMAA(p: PeriodConfig): string {
  // Extrair mm/aa do período selecionado
  const extractMMAA = (dateStr?: string) => {
    if (!dateStr) return ''
    const parts = dateStr.split('-')
    if (parts.length >= 2) {
      const year = parts[0]
      const month = parts[1]
      return `${month}/${year.slice(-2)}`
    }
    return ''
  }

  const fromDe = extractMMAA(p.dataDe)
  const fromAte = extractMMAA(p.dataAte)

  if (fromDe && fromAte) {
    if (fromDe === fromAte) return fromDe
    return `${fromDe} - ${fromAte}`
  }
  return fromDe || fromAte || p.label
}

function getFirstDayOfCurrentMonth(): string {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}-01`
}

function getTodayString(): string {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getPreviousMonthRange(): { de: string; ate: string } {
  const now = new Date()
  const prevMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1)
  const y = prevMonthDate.getFullYear()
  const m = String(prevMonthDate.getMonth() + 1).padStart(2, '0')
  const lastDay = new Date(y, prevMonthDate.getMonth() + 1, 0).getDate()
  return {
    de: `${y}-${m}-01`,
    ate: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
  }
}

function getTwoMonthsAgoRange(): { de: string; ate: string } {
  const now = new Date()
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 2, 1)
  const y = prevDate.getFullYear()
  const m = String(prevDate.getMonth() + 1).padStart(2, '0')
  const lastDay = new Date(y, prevDate.getMonth() + 1, 0).getDate()
  return {
    de: `${y}-${m}-01`,
    ate: `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
  }
}

// Estrutura unificada de linha clássica do DRE
export interface UnifiedDRELine {
  id: string
  name: string
  code?: string
  nivel: number
  isBlockSubtotal?: boolean
  isDeductionOrExpense?: boolean
  values: Record<string, number> // periodId -> number
  directValues?: Record<string, number>
  children?: UnifiedDRELine[]
}

export default function DRE() {
  const { toast } = useToast()
  const navigate = useNavigate()

  // Filtros de períodos (suporte a 1, 2 ou 3 períodos)
  const [periods, setPeriods] = useState<PeriodConfig[]>([
    {
      id: 'p1',
      label: 'Período 1',
      dataDe: getFirstDayOfCurrentMonth(),
      dataAte: getTodayString(),
    },
  ])

  // Filtros compartilhados (filial e regime)
  const [filial, setFilial] = useState<string>('Todas')
  const [regime, setRegime] = useState<DRERegime>('competencia')

  // Lista de filiais lidas da coleção filiais
  const [filiaisList, setFiliaisList] = useState<Filial[]>([])
  const [loadingFiliais, setLoadingFiliais] = useState<boolean>(true)

  // Controle de visão (sintética = só nível 1 e subtotais / expandida = todos os níveis)
  const [visao, setVisao] = useState<'sintetica' | 'expandida'>('expandida')

  // Conjunto de nós expandidos (por id)
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set())

  // Estados de dados e UX por período
  const [loading, setLoading] = useState<boolean>(false)
  const [periodData, setPeriodData] = useState<Record<string, DREResponse>>({})
  const [error, setError] = useState<string | null>(null)
  const [hasSearched, setHasSearched] = useState<boolean>(false)

  // Carrega a lista de filiais da coleção filiais
  useEffect(() => {
    let active = true
    async function loadFiliais() {
      try {
        setLoadingFiliais(true)
        const list = await fetchFiliais()
        if (active) {
          const activeOnly = list.filter((f) => f.ativa !== false)
          setFiliaisList(activeOnly.length > 0 ? activeOnly : list)
        }
      } catch (err) {
        console.error('Erro ao carregar filiais:', err)
      } finally {
        if (active) setLoadingFiliais(false)
      }
    }
    loadFiliais()
    return () => {
      active = false
    }
  }, [])

  // Dispara a busca do DRE para todos os períodos configurados
  const fetchAllDRE = useCallback(
    async (customPeriods?: PeriodConfig[], overrideFilial?: string, overrideRegime?: DRERegime) => {
      const activePeriods = customPeriods || periods
      const fil = overrideFilial !== undefined ? overrideFilial : filial
      const reg = overrideRegime !== undefined ? overrideRegime : regime

      // Validar períodos
      for (const p of activePeriods) {
        if (!p.dataDe || !p.dataAte) {
          return
        }
      }

      setLoading(true)
      setError(null)

      try {
        const promises = activePeriods.map(async (p) => {
          const res = await fetchDREService({
            data_de: p.dataDe,
            data_ate: p.dataAte,
            filial: fil,
            regime: reg,
          })
          return { id: p.id, data: res }
        })

        const results = await Promise.all(promises)
        const newMap: Record<string, DREResponse> = {}
        results.forEach((r) => {
          newMap[r.id] = r.data
        })

        setPeriodData(newMap)
        setHasSearched(true)

        // Por padrão ao carregar, abrir raízes (N4 fica disponível pelos botões expandir/recolher)
        const initialExpanded = new Set<string>()
        results.forEach((r) => {
          if (r.data.tree) {
            r.data.tree.forEach((node) => {
              if (node.children && node.children.length > 0) {
                initialExpanded.add(node.id)
              }
            })
          }
        })
        setExpandedKeys(initialExpanded)
      } catch (err: unknown) {
        console.error('Erro ao gerar DRE:', err)
        const errMsg = 'Não foi possível gerar a DRE. Verifique os dados e tente novamente.'
        setError(errMsg)
        setPeriodData({})
        setHasSearched(true)
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar os dados da DRE.',
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={() => fetchAllDRE(activePeriods, fil, reg)}
              className="border-white/20 text-xs text-white hover:bg-white/10"
            >
              Tentar novamente
            </Button>
          ),
        })
      } finally {
        setLoading(false)
      }
    },
    [periods, filial, regime, toast],
  )

  // Carrega automaticamente o DRE inicial
  useEffect(() => {
    fetchAllDRE()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const handleGerar = (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (loading) return
    fetchAllDRE()
  }

  // Manipulação de Períodos para Comparação
  const handleAddPeriod = () => {
    if (periods.length >= 3) return
    const nextIdx = periods.length + 1
    let defaultRange = getPreviousMonthRange()
    if (nextIdx === 3) {
      defaultRange = getTwoMonthsAgoRange()
    }
    const newP: PeriodConfig = {
      id: `p${Date.now()}`,
      label: `Período ${nextIdx}`,
      dataDe: defaultRange.de,
      dataAte: defaultRange.ate,
    }
    const updated = [...periods, newP]
    setPeriods(updated)
    fetchAllDRE(updated)
  }

  const handleRemovePeriod = (idToRemove: string) => {
    if (periods.length <= 1) return
    const updated = periods.filter((p) => p.id !== idToRemove)
    setPeriods(updated)
    fetchAllDRE(updated)
  }

  const handlePeriodChange = (id: string, field: 'dataDe' | 'dataAte' | 'label', value: string) => {
    setPeriods((prev) => prev.map((p) => (p.id === id ? { ...p, [field]: value } : p)))
  }

  // Toggle expandir/recolher por nó individual
  const toggleNode = useCallback((nodeId: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) {
        next.delete(nodeId)
      } else {
        next.add(nodeId)
      }
      return next
    })
  }, [])

  // Construir a árvore unificada em blocos clássicos com subtotais
  // Blocos clássicos:
  // 1. Receita Bruta (tree node root-receita-bruta)
  // 2. (-) Deduções da Receita (tree node root-deducoes)
  //    (=) RECEITA LÍQUIDA (subtotal)
  // 3. (-) CMV (tree node root-cmv)
  //    (=) LUCRO BRUTO (subtotal: Receita Líquida - CMV)
  // 4. (-) Despesas Fixas (tree node root-despesas-fixas)
  //    (=) RESULTADO OPERACIONAL (subtotal: Lucro Bruto - Despesas Fixas)
  // 5. (+) Receitas Não Operacionais (tree node root-receitas-nao-op)
  // 6. (-) Despesas Não Operacionais (tree node root-despesas-nao-op)
  //    (=) RESULTADO NÃO OPERACIONAL / ANTES DOS INVESTIMENTOS
  // 7. (-) Investimento (tree node root-investimento)
  //    (=) RESULTADO DO PERÍODO (subtotal: Resultado Líquido)
  const unifiedClassicBlocks = useMemo<UnifiedDRELine[]>(() => {
    // Coletar nós raiz de cada período
    // Mapeamento de nós por root ID:
    const rootIds = [
      'root-receita-bruta',
      'root-deducoes',
      'root-cmv',
      'root-despesas-fixas',
      'root-receitas-nao-op',
      'root-despesas-nao-op',
      'root-investimento',
    ]

    const rootMeta: Record<string, { name: string; code: string; isDeductionOrExpense?: boolean }> =
      {
        'root-receita-bruta': { name: 'Receita Bruta', code: '1.00.00.00' },
        'root-deducoes': {
          name: '(-) Deduções da Receita',
          code: '2.00.00.00',
          isDeductionOrExpense: true,
        },
        'root-cmv': {
          name: '(-) CMV',
          code: '3.00.00.00',
          isDeductionOrExpense: true,
        },
        'root-despesas-fixas': {
          name: '(-) Despesas Fixas',
          code: '4.00.00.00',
          isDeductionOrExpense: true,
        },
        'root-receitas-nao-op': {
          name: '(+) Receitas Não Operacionais',
          code: '5.00.00.00',
        },
        'root-despesas-nao-op': {
          name: '(-) Despesas Não Operacionais',
          code: '6.00.00.00',
          isDeductionOrExpense: true,
        },
        'root-investimento': {
          name: '(-) Investimento',
          code: '7.00.00.00',
          isDeductionOrExpense: true,
        },
      }

    // Função para mesclar árvores filhas de múltiplos períodos recursivamente
    function mergeChildren(
      periodTrees: { periodId: string; nodes?: DRETreeNode[] }[],
      currentLevel: number,
    ): UnifiedDRELine[] {
      const nodeMap = new Map<
        string,
        {
          id: string
          name: string
          code?: string
          nivel: number
          values: Record<string, number>
          directValues: Record<string, number>
          childrenPeriods: { periodId: string; nodes?: DRETreeNode[] }[]
        }
      >()

      for (const pt of periodTrees) {
        if (!pt.nodes) continue
        for (const n of pt.nodes) {
          if (!nodeMap.has(n.id)) {
            nodeMap.set(n.id, {
              id: n.id,
              name: n.name,
              code: n.code,
              nivel: n.nivel || currentLevel,
              values: {},
              directValues: {},
              childrenPeriods: [],
            })
          }
          const item = nodeMap.get(n.id)!
          item.values[pt.periodId] = n.value || 0
          if (n.directValue !== undefined) {
            item.directValues[pt.periodId] = n.directValue
          }
          if (n.children && n.children.length > 0) {
            item.childrenPeriods.push({
              periodId: pt.periodId,
              nodes: n.children,
            })
          }
        }
      }

      const result: UnifiedDRELine[] = []
      for (const [, item] of nodeMap) {
        // Garantir que todos os períodos tenham valor definido (0 se ausente)
        for (const p of periods) {
          if (item.values[p.id] === undefined) {
            item.values[p.id] = 0
          }
          if (item.directValues[p.id] === undefined) {
            item.directValues[p.id] = 0
          }
        }

        const childMerged =
          item.childrenPeriods.length > 0
            ? mergeChildren(item.childrenPeriods, item.nivel + 1)
            : undefined

        result.push({
          id: item.id,
          name: item.name,
          code: item.code,
          nivel: item.nivel,
          values: item.values,
          directValues: item.directValues,
          children: childMerged && childMerged.length > 0 ? childMerged : undefined,
        })
      }

      // Ordenar por código
      result.sort((a, b) => (a.code || '').localeCompare(b.code || ''))
      return result
    }

    // Para cada rootId, extrair o nó correspondente de cada período
    function getRootUnified(rootId: string): UnifiedDRELine {
      const meta = rootMeta[rootId]
      const values: Record<string, number> = {}
      const childrenPeriods: { periodId: string; nodes?: DRETreeNode[] }[] = []

      for (const p of periods) {
        const pRes = periodData[p.id]
        let foundNode: DRETreeNode | undefined
        if (pRes && pRes.tree) {
          foundNode = pRes.tree.find((t) => t.id === rootId)
        }

        if (foundNode) {
          values[p.id] = foundNode.value || 0
          if (foundNode.children && foundNode.children.length > 0) {
            childrenPeriods.push({
              periodId: p.id,
              nodes: foundNode.children,
            })
          }
        } else {
          // Fallback para valores do objeto principal se a árvore não tiver o nó
          if (rootId === 'root-receita-bruta') values[p.id] = pRes?.receitaBruta || 0
          else if (rootId === 'root-deducoes') values[p.id] = pRes?.deducoes || 0
          else if (rootId === 'root-cmv') values[p.id] = pRes?.cmv || 0
          else if (rootId === 'root-despesas-fixas') values[p.id] = pRes?.despesasFixas || 0
          else if (rootId === 'root-receitas-nao-op') values[p.id] = pRes?.receitasNaoOp || 0
          else if (rootId === 'root-despesas-nao-op')
            values[p.id] =
              (pRes as (DREResponse & { despesasNaoOp?: number }) | undefined)?.despesasNaoOp || 0
          else if (rootId === 'root-investimento') values[p.id] = pRes?.investimento || 0
          else values[p.id] = 0
        }
      }

      const mergedChildren =
        childrenPeriods.length > 0 ? mergeChildren(childrenPeriods, 2) : undefined

      return {
        id: rootId,
        name: meta.name,
        code: meta.code,
        nivel: 1,
        isDeductionOrExpense: meta.isDeductionOrExpense,
        values,
        children: mergedChildren && mergedChildren.length > 0 ? mergedChildren : undefined,
      }
    }

    const rootReceitaBruta = getRootUnified('root-receita-bruta')
    const rootDeducoes = getRootUnified('root-deducoes')
    const rootCmv = getRootUnified('root-cmv')
    const rootDespesasFixas = getRootUnified('root-despesas-fixas')
    const rootReceitasNaoOp = getRootUnified('root-receitas-nao-op')
    const rootDespesasNaoOp = getRootUnified('root-despesas-nao-op')
    const rootInvestimento = getRootUnified('root-investimento')

    // Subtotal 1: (=) RECEITA LÍQUIDA
    const subtotalReceitaLiquida: UnifiedDRELine = {
      id: 'subtotal-receita-liquida',
      name: '(=) Receita Líquida',
      nivel: 1,
      isBlockSubtotal: true,
      values: periods.reduce(
        (acc, p) => {
          const rb = rootReceitaBruta.values[p.id] || 0
          const ded = rootDeducoes.values[p.id] || 0
          acc[p.id] = rb - ded
          return acc
        },
        {} as Record<string, number>,
      ),
    }

    // Subtotal 2: (=) LUCRO BRUTO (Receita Líquida - CMV)
    const subtotalLucroBruto: UnifiedDRELine = {
      id: 'subtotal-lucro-bruto',
      name: '(=) Lucro Bruto',
      nivel: 1,
      isBlockSubtotal: true,
      values: periods.reduce(
        (acc, p) => {
          const rl = subtotalReceitaLiquida.values[p.id] || 0
          const cmvVal = rootCmv.values[p.id] || 0
          acc[p.id] = rl - cmvVal
          return acc
        },
        {} as Record<string, number>,
      ),
    }

    // Subtotal 3: (=) RESULTADO OPERACIONAL (Lucro Bruto - Despesas Fixas)
    const subtotalResultadoOperacional: UnifiedDRELine = {
      id: 'subtotal-resultado-operacional',
      name: '(=) Resultado Operacional',
      nivel: 1,
      isBlockSubtotal: true,
      values: periods.reduce(
        (acc, p) => {
          const lb = subtotalLucroBruto.values[p.id] || 0
          const df = rootDespesasFixas.values[p.id] || 0
          acc[p.id] = lb - df
          return acc
        },
        {} as Record<string, number>,
      ),
    }

    // Subtotal 4: (=) RESULTADO NÃO OPERACIONAL (Receitas Não Operacionais - Despesas Não Operacionais)
    const subtotalResultadoNaoOp: UnifiedDRELine = {
      id: 'subtotal-resultado-nao-op',
      name: '(=) Resultado Não Operacional',
      nivel: 1,
      isBlockSubtotal: true,
      values: periods.reduce(
        (acc, p) => {
          acc[p.id] = (rootReceitasNaoOp.values[p.id] || 0) - (rootDespesasNaoOp.values[p.id] || 0)
          return acc
        },
        {} as Record<string, number>,
      ),
    }

    // Subtotal 5: (=) RESULTADO DO PERÍODO (Resultado Operacional + Receitas Não Op - Despesas Não Op - Investimento)
    const subtotalResultadoPeriodo: UnifiedDRELine = {
      id: 'subtotal-resultado-periodo',
      name: '(=) Resultado do Período',
      nivel: 1,
      isBlockSubtotal: true,
      values: periods.reduce(
        (acc, p) => {
          const ro = subtotalResultadoOperacional.values[p.id] || 0
          const rno = rootReceitasNaoOp.values[p.id] || 0
          const dno = rootDespesasNaoOp.values[p.id] || 0
          const inv = rootInvestimento.values[p.id] || 0
          acc[p.id] = ro + rno - dno - inv
          return acc
        },
        {} as Record<string, number>,
      ),
    }

    // Montar os blocos clássicos ordenados
    return [
      rootReceitaBruta,
      rootDeducoes,
      subtotalReceitaLiquida,
      rootCmv,
      subtotalLucroBruto,
      rootDespesasFixas,
      subtotalResultadoOperacional,
      rootReceitasNaoOp,
      rootDespesasNaoOp,
      subtotalResultadoNaoOp,
      rootInvestimento,
      subtotalResultadoPeriodo,
    ]
  }, [periods, periodData])

  // Coletar todos os IDs de nós que têm filhos para Expandir/Recolher
  const allExpandableIds = useMemo(() => {
    const ids: string[] = []
    const walk = (nodes: UnifiedDRELine[]) => {
      for (const n of nodes) {
        if (n.children && n.children.length > 0) {
          ids.push(n.id)
          walk(n.children)
        }
      }
    }
    walk(unifiedClassicBlocks)
    return ids
  }, [unifiedClassicBlocks])

  // Expandir todos
  const handleExpandAll = () => {
    setExpandedKeys(new Set(allExpandableIds))
    setVisao('expandida')
  }

  // Recolher todos
  const handleCollapseAll = () => {
    setExpandedKeys(new Set())
  }

  // ===== EXPORTAR ANALÍTICO (XLSX) =====
  //
  // Leva TODAS as linhas do período, marcando quais entram na DRE.
  // A classificação é do BACKEND (lancamentos_dre_analitico.js), que usa a
  // mesma régua de lancamentos_dre.js. Aqui só buscamos, montamos e baixamos.
  const [exportando, setExportando] = useState(false)

  const handleExportarAnalitico = async () => {
    if (exportando) return
    const p = periods[0]
    if (!p || !p.dataDe || !p.dataAte) {
      toast({ variant: 'destructive', title: 'Selecione um período antes de exportar.' })
      return
    }
    setExportando(true)
    try {
      const resp = await fetchDreAnalitico({
        data_de: p.dataDe,
        data_ate: p.dataAte,
        filial,
        regime,
      })
      if (!resp.linhas || resp.linhas.length === 0) {
        toast({ title: 'Nenhum lançamento no período selecionado.' })
        return
      }
      exportarDreAnalitico(resp)
      toast({
        title: 'Analítico exportado',
        description: `${resp.total_linhas} linhas: ${resp.linhas_na_dre} entram na DRE, ${resp.linhas_fora} ficam fora.`,
      })
    } catch (err) {
      console.error('Erro ao exportar analítico:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível exportar o analítico.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportarAnalitico}
            className="border-white/20 text-xs text-white hover:bg-white/10"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setExportando(false)
    }
  }

  // Mudança de visão
  const handleVisaoChange = (newVisao: 'sintetica' | 'expandida') => {
    setVisao(newVisao)
    if (newVisao === 'sintetica') {
      setExpandedKeys(new Set())
    } else {
      setExpandedKeys(new Set(allExpandableIds))
    }
  }

  // Mapa de Receita Bruta por período (usada como base dos percentuais)
  const receitaBrutaByPeriod = useMemo(() => {
    const map: Record<string, number> = {}
    for (const p of periods) {
      const res = periodData[p.id]
      if (res) {
        map[p.id] = res.receitaBruta || 0
      } else {
        map[p.id] = 0
      }
    }
    return map
  }, [periods, periodData])

  // Mapa de Receita Líquida por período (usada nos cards informativos)
  const receitaLiquidaByPeriod = useMemo(() => {
    const map: Record<string, number> = {}
    for (const p of periods) {
      const res = periodData[p.id]
      if (res) {
        const rl =
          res.receitaLiquida !== undefined
            ? res.receitaLiquida
            : (res.receitaBruta || 0) - (res.deducoes || 0)
        map[p.id] = rl
      } else {
        map[p.id] = 0
      }
    }
    return map
  }, [periods, periodData])

  // Exportar dados atuais em CSV com blocos clássicos, Investimento, Resultado do Período e múltiplos períodos
  const handleExportar = () => {
    if (unifiedClassicBlocks.length === 0) return

    const rows: string[] = []

    // Cabeçalho CSV
    const headerCols: string[] = ['Conta']
    for (const p of periods) {
      const pLabel = `${p.label} (${p.dataDe} a ${p.dataAte})`
      headerCols.push(`${pLabel} - Valor (R$)`)
      headerCols.push(`${pLabel} - % Rec. Br.`)
    }
    rows.push(headerCols.join(';'))

    const walk = (nodes: UnifiedDRELine[]) => {
      for (const node of nodes) {
        const escapedName = `"${node.name.replace(/"/g, '""')}"`
        const indent = '  '.repeat(Math.max(0, node.nivel - 1))
        const rowCols: string[] = [`${indent}${escapedName}`]

        for (const p of periods) {
          const val = node.values[p.id] || 0
          const rb = receitaBrutaByPeriod[p.id] || 0
          const pct = calcPercentOfReceitaBruta(val, rb)

          // Sinal para deduções
          const displayVal = node.isDeductionOrExpense && val > 0 ? -val : val

          rowCols.push(displayVal.toFixed(2))
          rowCols.push(pct)
        }

        rows.push(rowCols.join(';'))

        if (node.children && node.children.length > 0) {
          walk(node.children)
        }
      }
    }

    walk(unifiedClassicBlocks)

    // Adiciona seção de síntese e fechamento
    rows.push('')
    rows.push('RESUMO E FECHAMENTO;;;')
    const credCols = ['Total de Créditos']
    const debCols = ['Total de Débitos']
    const saldoCols = ['Saldo Financeiro']
    const resCols = ['Resultado do Período']

    for (const p of periods) {
      const pRes = periodData[p.id]
      credCols.push((pRes?.totalCreditos || 0).toFixed(2), '')
      debCols.push((pRes?.totalDebitos || 0).toFixed(2), '')
      saldoCols.push((pRes?.saldo || 0).toFixed(2), '')
      resCols.push((pRes?.resultadoLiquido || 0).toFixed(2), '')
    }

    rows.push(credCols.join(';'))
    rows.push(debCols.join(';'))
    rows.push(saldoCols.join(';'))
    rows.push(resCols.join(';'))

    const csvContent = '\uFEFF' + rows.join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.setAttribute('download', `DRE_Comparativo_${filial}_${regime}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)

    toast({
      title: 'Exportação concluída',
      description: 'O arquivo CSV da DRE comparativa foi baixado com sucesso.',
    })
  }

  // Verifica se todos os períodos pesquisados estão vazios
  const isEmpty = useMemo(() => {
    if (!hasSearched || loading || error) return false
    const keys = Object.keys(periodData)
    if (keys.length === 0) return true
    return keys.every((k) => {
      const p = periodData[k]
      return p.totalCreditos === 0 && p.totalDebitos === 0
    })
  }, [hasSearched, loading, error, periodData])

  const isSuccess = hasSearched && !loading && !error && !isEmpty

  // Renderizar linha da árvore e seus filhos recursivamente
  const renderTreeRows = (nodes: UnifiedDRELine[]): React.ReactNode => {
    return nodes.map((node) => {
      const hasChildren = Boolean(node.children && node.children.length > 0)
      const isExpanded = expandedKeys.has(node.id)

      // Em visão sintética, só exibe nós de nível 1 e subtotais
      if (visao === 'sintetica' && node.nivel > 1) {
        return null
      }

      // Indentação por nível: nível 1 = 0, nível 2 = 1.25rem (20px), nível 3 = 2.5rem (40px), nível 4 = 3.75rem (60px)
      const indentPx = (node.nivel - 1) * 20

      const isSubtotal = Boolean(node.isBlockSubtotal)
      const isLevel1 = node.nivel === 1
      const isLevel2 = node.nivel === 2
      const isLevel3 = node.nivel === 3
      const isLevel4 = node.nivel === 4

      return (
        <React.Fragment key={node.id}>
          <TableRow
            className={cn(
              'hover:bg-stone-50/80 transition-colors',
              isSubtotal &&
                'bg-amber-50/70 dark:bg-amber-950/20 font-bold border-y-2 border-amber-300 text-stone-900',
              !isSubtotal &&
                isLevel1 &&
                'bg-stone-100/70 font-semibold border-t-2 border-stone-200 text-stone-900',
              !isSubtotal && isLevel2 && 'bg-stone-50/40 font-medium text-stone-800',
              !isSubtotal && isLevel3 && 'text-stone-700 text-xs sm:text-sm',
              !isSubtotal && isLevel4 && 'text-stone-600 text-xs',
            )}
          >
            {/* Nome da conta com código no TOOLTIP e sem coluna nível */}
            <TableCell className="py-1 sm:py-1.5 pl-3 pr-2">
              <div className="flex items-center gap-1.5" style={{ paddingLeft: `${indentPx}px` }}>
                {hasChildren ? (
                  <button
                    type="button"
                    onClick={() => toggleNode(node.id)}
                    className="p-1 -ml-1 text-stone-500 hover:text-stone-900 hover:bg-stone-200/60 rounded transition-colors focus:outline-hidden"
                    aria-label={isExpanded ? 'Recolher nó' : 'Expandir nó'}
                  >
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4" />
                    ) : (
                      <ChevronRight className="w-4 h-4" />
                    )}
                  </button>
                ) : (
                  <span className="w-4 h-4 inline-block shrink-0" />
                )}

                {/* Account Code como Tooltip no hover do nome da conta */}
                {node.code ? (
                  <TooltipProvider delayDuration={150}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          className={cn(
                            'truncate cursor-default',
                            isSubtotal &&
                              'text-stone-900 font-extrabold text-sm sm:text-base tracking-tight',
                            !isSubtotal &&
                              isLevel1 &&
                              'text-stone-900 font-bold text-sm sm:text-base',
                            !isSubtotal &&
                              isLevel2 &&
                              'text-stone-800 font-semibold text-xs sm:text-sm',
                            !isSubtotal && isLevel3 && 'text-stone-700 font-medium',
                            !isSubtotal && isLevel4 && 'text-stone-600 font-normal',
                          )}
                        >
                          {node.name}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="text-xs font-mono">
                        Código: {node.code}
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : (
                  <span
                    className={cn(
                      'truncate',
                      isSubtotal &&
                        'text-stone-900 font-extrabold text-sm sm:text-base tracking-tight',
                      !isSubtotal && isLevel1 && 'text-stone-900 font-bold text-sm sm:text-base',
                      !isSubtotal && isLevel2 && 'text-stone-800 font-semibold text-xs sm:text-sm',
                      !isSubtotal && isLevel3 && 'text-stone-700 font-medium',
                      !isSubtotal && isLevel4 && 'text-stone-600 font-normal',
                    )}
                  >
                    {node.name}
                  </span>
                )}

                {node.children && node.children.length > 0 && (
                  <span className="text-[10px] text-stone-400 font-normal hidden sm:inline">
                    ({node.children.length})
                  </span>
                )}
              </div>
            </TableCell>

            {/* Colunas por período (Valor e % Rec. Br.) */}
            {periods.map((p) => {
              const val = node.values[p.id] || 0
              const rb = receitaBrutaByPeriod[p.id] || 0
              const isNegative = val < 0
              const isDeduction = Boolean(node.isDeductionOrExpense)

              // Dedução com valor positivo mostra sinal de menos no fluxo contábil
              const isDeductionOrExpenseLine = isDeduction || isNegative

              // Percentual baseado na Receita Bruta (mantendo sinal negativo)
              const pctStr = calcPercentOfReceitaBruta(val, rb)

              return (
                <React.Fragment key={p.id}>
                  {/* Valor */}
                  <TableCell
                    className={cn(
                      'py-1 sm:py-1.5 px-3 text-right font-medium text-xs sm:text-sm whitespace-nowrap tabular-nums',
                      isDeductionOrExpenseLine ? 'text-rose-600' : 'text-stone-900',
                      isSubtotal &&
                        (val >= 0
                          ? 'text-stone-900 font-extrabold'
                          : 'text-rose-700 font-extrabold'),
                      !isSubtotal && isLevel1 && 'font-bold text-sm sm:text-base',
                    )}
                  >
                    {isDeduction && val > 0 ? (
                      <span>- {formatCurrency(val)}</span>
                    ) : (
                      <span>{formatCurrency(val)}</span>
                    )}
                  </TableCell>

                  {/* % Receita Bruta */}
                  <TableCell
                    className={cn(
                      'py-1 sm:py-1.5 pr-3 pl-2 text-right text-xs whitespace-nowrap tabular-nums',
                      isSubtotal ? 'font-bold text-stone-800' : 'text-stone-500 font-medium',
                    )}
                  >
                    {pctStr}
                  </TableCell>
                </React.Fragment>
              )
            })}
          </TableRow>

          {/* Renderizar filhos se expandido e não estiver em visão sintética */}
          {hasChildren && isExpanded && visao !== 'sintetica' && renderTreeRows(node.children!)}
        </React.Fragment>
      )
    })
  }

  // Agrupamento consolidado do breakdown por classe com soma de Créditos e Débitos
  const consolidatedBreakdown = useMemo(() => {
    // Coletar todos os grupos presentes no breakdown de qualquer período
    const groupMap = new Map<
      string,
      Record<string, { creditos: number; debitos: number; total: number }>
    >()

    // Garantir que as 5 classes contábeis mencionadas no escopo estejam presentes na ordem correta
    const fixedGroups = ['RECEITAS', 'CMV', 'DESPESAS', 'INVESTIMENTO', 'DEDUCOES']
    for (const g of fixedGroups) {
      groupMap.set(g, {})
    }

    for (const p of periods) {
      const res = periodData[p.id]
      if (res && res.breakdown) {
        for (const item of res.breakdown) {
          let g = item.grupo
          if (g === 'DEDUÇÕES') g = 'DEDUCOES'
          if (!groupMap.has(g)) {
            groupMap.set(g, {})
          }
          const pEntry = groupMap.get(g)!
          const cred = item.creditos || 0
          const deb = item.debitos || 0
          pEntry[p.id] = {
            creditos: cred,
            debitos: deb,
            total: cred + deb,
          }
        }
      }
      // Se tiver valor de investimento mas não estiver explícito no breakdown
      if (res && res.investimento && res.investimento > 0) {
        const invEntry = groupMap.get('INVESTIMENTO')!
        if (!invEntry[p.id]) {
          invEntry[p.id] = {
            creditos: 0,
            debitos: res.investimento,
            total: res.investimento,
          }
        }
      }
      // Se tiver valor de deduções mas não estiver explícito no breakdown
      if (res && res.deducoes && res.deducoes > 0) {
        const dedEntry = groupMap.get('DEDUCOES')!
        if (!dedEntry[p.id]) {
          dedEntry[p.id] = {
            creditos: 0,
            debitos: res.deducoes,
            total: res.deducoes,
          }
        }
      }
    }

    // Filtrar apenas grupos com movimentação ou os fixos
    const result: {
      grupo: string
      periodData: Record<string, { creditos: number; debitos: number; total: number }>
    }[] = []

    for (const [g, pMap] of groupMap) {
      // Grupo TRANSITÓRIO: passa a constar no breakdown quando o backend o enviar.
      // O hook lancamentos_dre.js já é seletivo — ele exclui o grupo 9999 inteiro
      // EXCETO a conta de suspenso 99991010 e seus descendentes. Ou seja, o que
      // chega aqui com grupo TRANSITORIO é só o suspenso: compra que ninguém
      // classificou. Escondê-lo na tela era o que fazia R$ 166 mil de compras
      // desaparecerem do DRE sem aviso. Se o backend um dia voltar a mandar
      // transferências nesse grupo, o filtro correto é lá, não aqui.

      // Verificar se há algum valor em algum período
      let hasAny = false
      for (const p of periods) {
        const entry = pMap[p.id]
        if (entry && (entry.creditos !== 0 || entry.debitos !== 0 || entry.total !== 0)) {
          hasAny = true
          break
        }
      }
      // Manter os grupos fixos ou os que têm valores
      if (fixedGroups.includes(g) || hasAny) {
        result.push({
          grupo: g,
          periodData: pMap,
        })
      }
    }

    return result
  }, [periods, periodData])

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-12">
      {/* SECTION A — HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">DRE</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Demonstrativo de Resultado do Exercício — Blocos Clássicos &amp; Comparativo
          </p>
          <button
            type="button"
            onClick={() => navigate('/dre-analise')}
            className="text-xs text-stone-500 hover:text-stone-900 underline underline-offset-2 mt-1"
          >
            Ver casos da dedução →
          </button>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={handleExportar}
            disabled={loading || unifiedClassicBlocks.length === 0}
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[40px] border-stone-300"
          >
            <Download className="w-4 h-4 text-stone-600" />
            Exportar CSV
          </Button>
        </div>
      </div>

      {/* SECTION B — FILTERS & CONTROLS (Multi-Períodos 1 a 3) */}
      <div className="bg-white p-4 sm:p-5 rounded-xl border border-stone-200/80 shadow-xs space-y-4">
        <form onSubmit={handleGerar}>
          {/* Linha superior: Filial, Regime e Botões Globais */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end pb-3 border-b border-stone-100">
            {/* 1. Filial */}
            <div className="lg:col-span-4 space-y-1">
              <Label className="text-xs text-muted-foreground font-medium">Filial</Label>
              <Select value={filial} onValueChange={setFilial} disabled={loading || loadingFiliais}>
                <SelectTrigger className="min-h-[38px] text-xs" aria-label="Filtrar por filial">
                  <SelectValue placeholder={loadingFiliais ? 'Carregando filiais...' : 'Todas'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas as filiais</SelectItem>
                  {filiaisList.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* 2. Regime: Competência vs Caixa */}
            <div className="lg:col-span-4 space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground font-medium">Regime</Label>
                <TooltipProvider delayDuration={150}>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="cursor-help">
                        <HelpCircle className="w-3.5 h-3.5 text-stone-400" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent className="max-w-xs text-xs">
                      <p>
                        <strong>Competência:</strong> Considera a competência de cada lançamento.
                      </p>
                      <p className="mt-1">
                        <strong>Caixa:</strong> Considera a data de vencimento da operação.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <Select
                value={regime}
                onValueChange={(val: 'competencia' | 'caixa') => setRegime(val)}
                disabled={loading}
              >
                <SelectTrigger className="min-h-[38px] text-xs" aria-label="Regime">
                  <SelectValue placeholder="Regime de competência" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="competencia">Regime de competência</SelectItem>
                  <SelectItem value="caixa">Regime de caixa</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* 3. Ações: Adicionar Período & Gerar DRE */}
            <div className="lg:col-span-4 flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={loading || periods.length >= 3}
                onClick={handleAddPeriod}
                className="flex-1 min-h-[38px] text-xs gap-1.5 border-stone-300"
              >
                <Plus className="w-3.5 h-3.5" />
                Comparar ({periods.length}/3)
              </Button>

              <Button
                type="submit"
                disabled={loading}
                className="flex-1 min-h-[38px] bg-[#2e6073] hover:bg-[#24505f] text-[#f6f1ea] shadow-xs gap-2 font-medium text-xs"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Gerando...
                  </>
                ) : (
                  'Gerar DRE'
                )}
              </Button>
            </div>
          </div>

          {/* Seletores de Períodos Dinâmicos (1 a 3 colunas) */}
          <div className="pt-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {periods.map((p, idx) => (
              <div
                key={p.id}
                className="p-3 bg-stone-50 rounded-lg border border-stone-200/80 space-y-2 relative"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#C2410C]" />
                    <Input
                      value={p.label}
                      onChange={(e) => handlePeriodChange(p.id, 'label', e.target.value)}
                      disabled={loading}
                      className="h-6 text-xs font-semibold bg-transparent border-none p-0 focus-visible:ring-0 w-32 text-stone-800"
                    />
                  </div>

                  {periods.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => handleRemovePeriod(p.id)}
                      disabled={loading}
                      className="h-6 w-6 p-0 text-stone-400 hover:text-rose-600 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground uppercase font-semibold">
                      De
                    </Label>
                    <Input
                      type="date"
                      required
                      value={p.dataDe}
                      onChange={(e) => handlePeriodChange(p.id, 'dataDe', e.target.value)}
                      disabled={loading}
                      className="h-7 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground uppercase font-semibold">
                      Até
                    </Label>
                    <Input
                      type="date"
                      required
                      value={p.dataAte}
                      onChange={(e) => handlePeriodChange(p.id, 'dataAte', e.target.value)}
                      disabled={loading}
                      className="h-7 text-xs bg-white"
                    />
                  </div>
                </div>

                {/* Atalhos rápidos para este período */}
                <div className="flex items-center gap-1 pt-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date()
                      const y = now.getFullYear()
                      const m = String(now.getMonth() + 1).padStart(2, '0')
                      const lastDay = new Date(y, now.getMonth() + 1, 0).getDate()
                      handlePeriodChange(p.id, 'dataDe', `${y}-${m}-01`)
                      handlePeriodChange(
                        p.id,
                        'dataAte',
                        `${y}-${m}-${String(lastDay).padStart(2, '0')}`,
                      )
                    }}
                    className="text-stone-500 hover:text-stone-900 underline underline-offset-2"
                  >
                    Mês Atual
                  </button>
                  <span className="text-stone-300">•</span>
                  <button
                    type="button"
                    onClick={() => {
                      const prev = getPreviousMonthRange()
                      handlePeriodChange(p.id, 'dataDe', prev.de)
                      handlePeriodChange(p.id, 'dataAte', prev.ate)
                    }}
                    className="text-stone-500 hover:text-stone-900 underline underline-offset-2"
                  >
                    Mês Anterior
                  </button>
                  <span className="text-stone-300">•</span>
                  <button
                    type="button"
                    onClick={() => {
                      const y = new Date().getFullYear()
                      handlePeriodChange(p.id, 'dataDe', `${y}-01-01`)
                      handlePeriodChange(p.id, 'dataAte', `${y}-12-31`)
                    }}
                    className="text-stone-500 hover:text-stone-900 underline underline-offset-2"
                  >
                    Ano
                  </button>
                </div>
              </div>
            ))}
          </div>
        </form>

        {/* Barra de Controles da Árvore (Visão, Expandir Todos, Recolher Todos) */}
        <div className="pt-3 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <span className="text-stone-500 font-medium">Visão:</span>
            <div className="inline-flex rounded-lg border border-stone-200 bg-stone-50 p-0.5">
              <button
                type="button"
                onClick={() => handleVisaoChange('sintetica')}
                disabled={loading}
                className={cn(
                  'px-3 py-1 rounded-md font-medium transition-colors',
                  visao === 'sintetica'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900',
                )}
              >
                Visão sintética
              </button>
              <button
                type="button"
                onClick={() => handleVisaoChange('expandida')}
                disabled={loading}
                className={cn(
                  'px-3 py-1 rounded-md font-medium transition-colors',
                  visao === 'expandida'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900',
                )}
              >
                Visão expandida
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExpandAll}
              disabled={loading || unifiedClassicBlocks.length === 0}
              className="h-8 text-xs gap-1.5 border-stone-300 text-stone-700"
            >
              <Maximize2 className="w-3.5 h-3.5 text-stone-500" />
              Expandir Todos
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCollapseAll}
              disabled={loading || unifiedClassicBlocks.length === 0}
              className="h-8 text-xs gap-1.5 border-stone-300 text-stone-700"
            >
              <Minimize2 className="w-3.5 h-3.5 text-stone-500" />
              Recolher Todos
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleExportarAnalitico}
              disabled={loading || exportando}
              className="h-8 text-xs gap-1.5 border-stone-300 text-stone-700"
              title="Baixa um XLSX com todas as linhas do período, marcando quais entram na DRE"
            >
              {exportando ? (
                <Loader2 className="w-3.5 h-3.5 text-stone-500 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-3.5 h-3.5 text-stone-500" />
              )}
              {exportando ? 'Exportando...' : 'Exportar analítico'}
            </Button>
          </div>
        </div>
      </div>

      {/* SECTION C — FOUR UX STATES */}

      {/* 1. LOADING: Skeleton no formato da árvore hierárquica */}
      {loading && (
        <div className="bg-white rounded-xl border border-stone-200/80 shadow-xs p-6 space-y-6">
          <div className="flex items-center justify-between pb-3 border-b border-stone-100">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-6 w-32" />
          </div>

          <div className="space-y-3">
            {/* Bloco 1 */}
            <div className="flex items-center justify-between py-2 border-b border-stone-100">
              <div className="flex items-center gap-3 w-1/2">
                <Skeleton className="h-4 w-4 rounded" />
                <Skeleton className="h-5 w-48 font-bold" />
              </div>
              <Skeleton className="h-5 w-28" />
            </div>
            {/* Filhos N2 */}
            <div className="flex items-center justify-between py-1.5 pl-8 border-b border-stone-50">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-4 w-20" />
            </div>
            {/* Subtotal Líquida */}
            <div className="flex items-center justify-between py-2.5 bg-amber-50/50 px-4 rounded border border-amber-200/60">
              <Skeleton className="h-5 w-52 font-bold" />
              <Skeleton className="h-5 w-28" />
            </div>

            {/* Bloco CMV */}
            <div className="flex items-center justify-between py-2 border-b border-stone-100 pt-3">
              <div className="flex items-center gap-3 w-1/2">
                <Skeleton className="h-4 w-4 rounded" />
                <Skeleton className="h-5 w-40 font-bold" />
              </div>
              <Skeleton className="h-5 w-24" />
            </div>
            {/* Subtotal Lucro Bruto */}
            <div className="flex items-center justify-between py-2.5 bg-amber-50/50 px-4 rounded border border-amber-200/60">
              <Skeleton className="h-5 w-44 font-bold" />
              <Skeleton className="h-5 w-28" />
            </div>
          </div>
        </div>
      )}

      {/* 2. ERROR STATE: Mensagem amigável com ação Tentar novamente */}
      {!loading && error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-stone-900 text-lg">Não foi possível gerar a DRE</h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">
              Ocorreu uma instabilidade ao calcular o demonstrativo. Por favor, tente novamente.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={() => fetchAllDRE()}
            className="gap-2 min-h-[40px] border-stone-300 bg-white hover:bg-stone-50"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* 3. EMPTY STATE: Mensagem explicativa em PT-BR */}
      {!loading && !error && isEmpty && (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/70 p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-stone-100 text-[#C2410C] flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="font-semibold text-stone-900 text-lg">
              Nenhum lançamento no período selecionado
            </h3>
            <p className="text-sm text-muted-foreground">
              Não foram encontrados créditos ou débitos para as datas informadas nos períodos
              selecionados no regime de {regime === 'caixa' ? 'caixa' : 'competência'}.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                const now = new Date()
                const firstDay = `${now.getFullYear()}-01-01`
                const today = getTodayString()
                const updated = periods.map((p, idx) =>
                  idx === 0 ? { ...p, dataDe: firstDay, dataAte: today } : p,
                )
                setPeriods(updated)
                fetchAllDRE(updated)
              }}
              className="gap-2 border-stone-300 bg-white"
            >
              Ajustar para ano atual
            </Button>
          </div>
        </div>
      )}

      {/* 4. SUCCESS STATE: BLOCS CLÁSSICOS + MULTIPERÍODO + SUMMARY CARDS */}
      {isSuccess && (
        <div className="space-y-6 animate-in fade-in duration-300">
          {/* CARDS DE RESUMO OPERACIONAL E FINANCEIRO DO PERÍODO PRINCIPAL (P1) OU SELECIONADOS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* Card 1: Receita Líquida */}
            <Card className="p-4 bg-white border-stone-200/80 shadow-xs space-y-1">
              <span className="text-xs text-stone-500 font-medium">Receita Líquida</span>
              <div className="text-xl font-bold text-stone-900 tabular-nums">
                {formatCurrency(periodData[periods[0].id]?.receitaLiquida || 0)}
              </div>
              <div className="text-[11px] text-stone-500">
                {periods.length > 1
                  ? `${formatPeriodMMAA(periods[0])}`
                  : `${calcPercentOfReceitaLiquida(
                      periodData[periods[0].id]?.receitaLiquida || 0,
                      periodData[periods[0].id]?.receitaLiquida || 0,
                    )} (% da Rec. Líquida)`}
              </div>
            </Card>

            {/* Card 2: Lucro Bruto */}
            <Card className="p-4 bg-white border-stone-200/80 shadow-xs space-y-1">
              <span className="text-xs text-stone-500 font-medium">Lucro Bruto</span>
              <div
                className={cn(
                  'text-xl font-bold tabular-nums',
                  (periodData[periods[0].id]?.margemBruta || 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-600',
                )}
              >
                {formatCurrency(periodData[periods[0].id]?.margemBruta || 0)}
              </div>
              <div className="text-[11px] text-stone-500">
                Margem:{' '}
                {calcPercentOfReceitaLiquida(
                  periodData[periods[0].id]?.margemBruta || 0,
                  receitaLiquidaByPeriod[periods[0].id] || 0,
                )}
              </div>
            </Card>

            {/* Card 3: Resultado Operacional */}
            <Card className="p-4 bg-white border-stone-200/80 shadow-xs space-y-1">
              <span className="text-xs text-stone-500 font-medium">Resultado Operacional</span>
              <div
                className={cn(
                  'text-xl font-bold',
                  (periodData[periods[0].id]?.resultadoOperacional || 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-600',
                )}
              >
                {formatCurrency(periodData[periods[0].id]?.resultadoOperacional || 0)}
              </div>
              <div className="text-[11px] text-stone-500">
                Margem:{' '}
                {calcPercentOfReceitaLiquida(
                  periodData[periods[0].id]?.resultadoOperacional || 0,
                  receitaLiquidaByPeriod[periods[0].id] || 0,
                )}
              </div>
            </Card>

            {/* Card 4: Investimento (Nova Classe) */}
            <Card className="p-4 bg-white border-stone-200/80 shadow-xs space-y-1">
              <span className="text-xs text-stone-500 font-medium">Investimentos</span>
              <div className="text-xl font-bold text-amber-700 tabular-nums">
                {formatCurrency(periodData[periods[0].id]?.investimento || 0)}
              </div>
              <div className="text-[11px] text-stone-500">
                {calcPercentOfReceitaLiquida(
                  periodData[periods[0].id]?.investimento || 0,
                  receitaLiquidaByPeriod[periods[0].id] || 0,
                )}{' '}
                da Rec. Líquida
              </div>
            </Card>

            {/* Card 5: (=) Resultado do Período */}
            <Card
              className={cn(
                'p-4 border shadow-xs space-y-1 transition-colors',
                (periodData[periods[0].id]?.resultadoLiquido || 0) >= 0
                  ? 'bg-emerald-50/60 border-emerald-200'
                  : 'bg-rose-50/60 border-rose-200',
              )}
            >
              <span className="text-xs text-stone-700 font-medium">(=) Resultado do Período</span>
              <div
                className={cn(
                  'text-xl font-extrabold tabular-nums',
                  (periodData[periods[0].id]?.resultadoLiquido || 0) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700',
                )}
              >
                {formatCurrency(periodData[periods[0].id]?.resultadoLiquido || 0)}
              </div>
              <div className="text-[11px] font-semibold text-stone-600">
                Resultado Líquido:{' '}
                {calcPercentOfReceitaLiquida(
                  periodData[periods[0].id]?.resultadoLiquido || 0,
                  receitaLiquidaByPeriod[periods[0].id] || 0,
                )}
              </div>
            </Card>
          </div>

          {/* TREE-TABLE COM BLOCOS CLÁSSICOS & COMPARAÇÃO LADO A LADO */}
          <Card className="bg-white border-stone-200/80 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-stone-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                  <ChevronsUpDown className="w-4 h-4 text-stone-500" />
                  Demonstração do Resultado do Exercício
                </h2>
                <p className="text-xs text-stone-500">
                  {regime === 'caixa'
                    ? 'Regime de Caixa (Vencimento)'
                    : 'Regime de Competência (Competência)'}{' '}
                  —{' '}
                  {filial === 'Todas'
                    ? 'Todas as Filiais'
                    : filiaisList.find((f) => f.id === filial)?.nome || filial}
                </p>
              </div>

              <div className="flex items-center gap-2 text-xs text-stone-500">
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-500" /> Receitas
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-rose-500 ml-2" /> Custos /
                Despesas
                <span className="inline-block w-2.5 h-2.5 rounded-full bg-amber-500 ml-2" />{' '}
                Investimentos
              </div>
            </div>

            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-stone-50/80">
                  <TableRow>
                    {/* Conta/Grupo com código no tooltip (coluna Nível e Código removidas) */}
                    <TableHead
                      className={cn(
                        'pl-4 font-semibold text-stone-700',
                        periods.length === 1 ? 'w-[60%]' : 'w-[40%]',
                      )}
                    >
                      Conta / Estrutura DRE
                    </TableHead>

                    {/* Colunas por período com mm/aa */}
                    {periods.map((p) => (
                      <React.Fragment key={p.id}>
                        <TableHead className="text-right font-semibold text-stone-700 px-3 whitespace-nowrap">
                          {formatPeriodMMAA(p)} (R$)
                        </TableHead>
                        <TableHead className="text-right pr-4 font-semibold text-stone-700 whitespace-nowrap">
                          % da Rec. Bruta
                        </TableHead>
                      </React.Fragment>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {unifiedClassicBlocks.length > 0 ? (
                    renderTreeRows(unifiedClassicBlocks)
                  ) : (
                    <TableRow>
                      <TableCell
                        colSpan={1 + periods.length * 2}
                        className="text-center py-8 text-stone-500"
                      >
                        Nenhuma conta com movimentação no período selecionado.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </Card>

          {/* DETALHAMENTO POR CLASSE SIMPLIFICADO (SOMA CRÉDITOS + DÉBITOS E VARIAÇÃO ENTRE PERÍODOS CONSECUTIVOS) */}
          {consolidatedBreakdown.length > 0 && (
            <Card className="bg-white border-stone-200/80 shadow-xs overflow-hidden">
              <div className="p-4 border-b border-stone-100">
                <h3 className="text-sm font-bold text-stone-800">Detalhamento por Classe</h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Movimentação agregada por classe contábil (soma de créditos e débitos) e variação
                  entre períodos
                </p>
              </div>
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader className="bg-stone-50/80">
                    <TableRow>
                      <TableHead className="pl-4 font-semibold text-stone-700">
                        Classe Contábil
                      </TableHead>
                      {periods.map((p, idx) => (
                        <React.Fragment key={p.id}>
                          <TableHead className="text-right font-semibold text-stone-700 px-3 whitespace-nowrap">
                            {formatPeriodMMAA(p)}
                          </TableHead>
                          {idx > 0 && (
                            <TableHead className="text-right font-semibold text-stone-700 px-3 whitespace-nowrap">
                              % Var.
                            </TableHead>
                          )}
                        </React.Fragment>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {consolidatedBreakdown.map((item) => (
                      <TableRow key={item.grupo} className="hover:bg-stone-50/60">
                        <TableCell className="py-1 sm:py-1.5 pl-4 font-medium text-stone-800 text-xs sm:text-sm">
                          {item.grupo}
                        </TableCell>
                        {periods.map((p, idx) => {
                          const pValues = item.periodData[p.id] || {
                            creditos: 0,
                            debitos: 0,
                            total: 0,
                          }
                          const currentTotal = pValues.total

                          let varPctStr = '—'
                          let varVal: number | null = null
                          if (idx > 0) {
                            const prevP = periods[idx - 1]
                            const prevVal = item.periodData[prevP.id]?.total ?? 0
                            if (prevVal === 0) {
                              varPctStr = '—'
                            } else {
                              const pct = ((currentTotal - prevVal) / Math.abs(prevVal)) * 100
                              varVal = pct
                              const sign = pct > 0 ? '+' : ''
                              varPctStr = `${sign}${pct.toFixed(1)}%`
                            }
                          }

                          return (
                            <React.Fragment key={p.id}>
                              <TableCell className="py-1 sm:py-1.5 px-3 text-right font-medium text-stone-900 text-xs sm:text-sm whitespace-nowrap">
                                {formatCurrency(currentTotal)}
                              </TableCell>
                              {idx > 0 && (
                                <TableCell
                                  className={cn(
                                    'py-1 sm:py-1.5 px-3 text-right font-medium text-xs whitespace-nowrap',
                                    varVal === null || varVal === 0
                                      ? 'text-stone-500'
                                      : varVal > 0
                                        ? 'text-emerald-700'
                                        : 'text-rose-600',
                                  )}
                                >
                                  {varPctStr}
                                </TableCell>
                              )}
                            </React.Fragment>
                          )
                        })}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* SÍNTESE DE FECHAMENTO COM RESULTADO DO PERÍODO */}
          <Card className="bg-white border-stone-200/80 shadow-xs p-4 sm:p-5">
            <h3 className="text-sm font-bold text-stone-800 mb-3">Síntese de Fechamento</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
              {/* Total de Créditos */}
              <div className="p-3 bg-stone-50 rounded-lg space-y-1">
                <span className="text-stone-500 font-medium">Total de Créditos:</span>
                <div className="text-base font-bold text-emerald-700">
                  {formatCurrency(periodData[periods[0].id]?.totalCreditos || 0)}
                </div>
                {periods.length > 1 && (
                  <div className="text-[11px] text-stone-400">
                    {periods
                      .map(
                        (p) =>
                          `${formatPeriodMMAA(p)}: ${formatCurrency(periodData[p.id]?.totalCreditos || 0)}`,
                      )
                      .join(' | ')}
                  </div>
                )}
              </div>

              {/* Total de Débitos */}
              <div className="p-3 bg-stone-50 rounded-lg space-y-1">
                <span className="text-stone-500 font-medium">Total de Débitos:</span>
                <div className="text-base font-bold text-rose-600">
                  {formatCurrency(periodData[periods[0].id]?.totalDebitos || 0)}
                </div>
                {periods.length > 1 && (
                  <div className="text-[11px] text-stone-400">
                    {periods
                      .map(
                        (p) =>
                          `${formatPeriodMMAA(p)}: ${formatCurrency(periodData[p.id]?.totalDebitos || 0)}`,
                      )
                      .join(' | ')}
                  </div>
                )}
              </div>

              {/* Saldo Financeiro */}
              <div className="p-3 bg-stone-50 rounded-lg space-y-1">
                <span className="text-stone-500 font-medium">
                  Saldo Financeiro (Créditos - Débitos):
                </span>
                <div
                  className={cn(
                    'text-base font-bold',
                    (periodData[periods[0].id]?.saldo || 0) >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-600',
                  )}
                >
                  {formatCurrency(periodData[periods[0].id]?.saldo || 0)}
                </div>
                {periods.length > 1 && (
                  <div className="text-[11px] text-stone-400">
                    {periods
                      .map(
                        (p) =>
                          `${formatPeriodMMAA(p)}: ${formatCurrency(periodData[p.id]?.saldo || 0)}`,
                      )
                      .join(' | ')}
                  </div>
                )}
              </div>

              {/* Resultado do Período */}
              <div className="p-3 bg-amber-50/60 rounded-lg border border-amber-200/50 space-y-1">
                <span className="text-stone-700 font-medium">Resultado do Período:</span>
                <div
                  className={cn(
                    'text-base font-bold',
                    (periodData[periods[0].id]?.resultadoLiquido || 0) >= 0
                      ? 'text-emerald-700'
                      : 'text-rose-700',
                  )}
                >
                  {formatCurrency(periodData[periods[0].id]?.resultadoLiquido || 0)}
                </div>
                {periods.length > 1 && (
                  <div className="text-[11px] text-stone-500 font-medium">
                    {periods
                      .map(
                        (p) =>
                          `${formatPeriodMMAA(p)}: ${formatCurrency(periodData[p.id]?.resultadoLiquido || 0)}`,
                      )
                      .join(' | ')}
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
