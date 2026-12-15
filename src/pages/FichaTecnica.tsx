import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { useParams, Link } from 'react-router-dom'
import {
  ArrowLeft,
  ClipboardList,
  Trash2,
  AlertCircle,
  RefreshCw,
  Loader2,
  Plus,
  Info,
  X,
  GripVertical,
  ChevronUp,
  ChevronDown,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useFichaTecnica } from '@/hooks/use-ficha-tecnica'
import { fetchNaturezas } from '@/services/naturezas'
import { fetchSubNaturezas } from '@/services/sub-naturezas'
import { fichaTecnicaService } from '@/services/ficha-tecnica'
import pb from '@/lib/pocketbase/client'
import { calcularCustoLiquido } from '@/lib/ficha-tecnica-fc'
import {
  resolverCustoProdutoRecursivo as resolverCustoProdutoRecursivoFn,
  getComponenteCustoInfo as getComponenteCustoInfoFn,
  calcularCustoTotalFicha,
} from '@/lib/ficha-tecnica-custo'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import type { Natureza as NaturezaCad, SubNatureza as SubNaturezaCad } from '@/types/cadastros'
import {
  digitsToQuantity3Decimals,
  formatQuantity3Decimals,
  parseQuantity3Decimals,
} from '@/lib/mascara-moeda'
import type { ProdutoTipo } from '@/types/produtos'
import type { ProdutoInsumo, ProdutoComponenteSelectorItem } from '@/types/ficha-tecnica'

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Check, ChevronsUpDown } from 'lucide-react'

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const ID_LOOKUP = /^[a-z0-9]{15}$/

/**
 * Normaliza um valor de unidade vindo da base.
 *
 * DEFEITO QUE ESTE GUARD CORRIGE (Fabio, 05/12/2026):
 * `produtos.unidade_compra` e uma RELACAO para `unidades_medida`, mas o codigo
 * lia o campo cru — que vem como o ID de 15 caracteres quando a relacao nao e
 * expandida. Esse ID era copiado para `produto_insumos.unidade` (texto livre) e
 * aparecia na coluna QTD da ficha, ao lado da quantidade.
 *
 * Regra: valor que parece ID de registro nunca e exibido nem gravado.
 */
function pareceIdDeRegistro(valor: string | null | undefined): boolean {
  return !!valor && ID_LOOKUP.test(valor.trim())
}

function resolveUnidade(valor: string | null | undefined): string | null {
  if (!valor) return null
  const limpo = String(valor).trim()
  if (!limpo || pareceIdDeRegistro(limpo)) return null
  return limpo
}

function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return '0,00'
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function getHeaderTipoBadge(tipo: ProdutoTipo) {
  switch (tipo) {
    case 'Producao':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] ml-[12px] bg-[#DCFCE7] text-[#166534] border border-[#BBF7D0] dark:bg-[rgba(22,101,52,0.2)] dark:text-[#86EFAC] dark:border-[rgba(187,247,208,0.3)]">
          Produção
        </span>
      )
    case 'Revenda':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] ml-[12px] bg-[#DBEAFE] text-[#1E40AF] border border-[#BFDBFE] dark:bg-[rgba(30,64,175,0.2)] dark:text-[#93C5FD] dark:border-[rgba(191,219,254,0.3)]">
          Revenda
        </span>
      )
    case 'Composto':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] ml-[12px] bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)]">
          Composto
        </span>
      )
    default:
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] ml-[12px] bg-muted text-muted-foreground border border-border">
          {tipo}
        </span>
      )
  }
}

export interface ItemTaxonomiaLookups {
  naturezaIdToName?: Map<string, string>
  subNaturezaIdToName?: Map<string, string>
  preparadosComFichaSet?: Set<string>
  produtoPorCodigo?: (codigo: string) => any
}

export function getItemTipoBadge(
  item: 'sku' | 'produto' | ProdutoInsumo,
  lookups?: ItemTaxonomiaLookups,
): React.ReactElement {
  // Se for string legado ('sku' | 'produto'), aplicar fallback legado diretamente
  if (typeof item === 'string') {
    if (item === 'produto') {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              role="button"
              className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)] cursor-help focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-full"
            >
              Preparado
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[280px] text-xs font-normal normal-case tracking-normal">
            Este item possui ficha própria e será expandido em insumos primários no consumo
          </TooltipContent>
        </Tooltip>
      )
    }
    return (
      <span className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] dark:bg-[rgba(55,65,81,0.3)] dark:text-[#D1D5DB] dark:border-[rgba(229,231,235,0.2)]">
        Primário
      </span>
    )
  }

  // É um objeto ProdutoInsumo
  // Obter o objeto referenciado (sku ou produto componente)
  let referencedObj =
    item.item_tipo === 'sku' ? item.expand?.sku_id : (item.expand?.produto_componente_id as any)

  // Fallback: se for SKU inativo e houver produto vivo com mesmo código, tratar como o produto
  let fallbackProdutoId = ''
  if (item.item_tipo === 'sku' && lookups?.produtoPorCodigo) {
    const isAtivo = (item.expand?.sku_id as any)?.ativo
    const cod = String((item.expand?.sku_id as any)?.codigo || (item as any)?.codigo || '').trim()
    if (isAtivo === false && cod) {
      const prodSub = lookups.produtoPorCodigo(cod)
      if (prodSub) {
        referencedObj = prodSub
        fallbackProdutoId = prodSub.id
      }
    }
  }

  // 1. Resolução do nome da Natureza
  let resolvedNatureza = ''
  const rawNat = referencedObj?.natureza
  if (rawNat) {
    if (typeof rawNat === 'object' && rawNat !== null && 'nome' in rawNat) {
      resolvedNatureza = String(rawNat.nome || '').trim()
    } else if (typeof rawNat === 'string') {
      const trimmed = rawNat.trim()
      if (['Insumo', 'Produção', 'Venda'].includes(trimmed)) {
        resolvedNatureza = trimmed
      } else if (lookups?.naturezaIdToName?.has(trimmed)) {
        resolvedNatureza = lookups.naturezaIdToName.get(trimmed)!
      }
    }
  }

  // 1. Resolução do nome da Sub-natureza
  let resolvedSubNatureza = ''
  const rawSubNat = referencedObj?.sub_natureza
  if (rawSubNat) {
    if (typeof rawSubNat === 'object' && rawSubNat !== null && 'nome' in rawSubNat) {
      resolvedSubNatureza = String(rawSubNat.nome || '').trim()
    } else if (typeof rawSubNat === 'string') {
      const trimmed = rawSubNat.trim()
      const known = [
        'Matéria-prima',
        'Consumo interno',
        'Intermediário',
        'Acabado',
        'Revenda',
        'Produzido',
      ]
      if (known.includes(trimmed)) {
        resolvedSubNatureza = trimmed
      } else if (lookups?.subNaturezaIdToName?.has(trimmed)) {
        resolvedSubNatureza = lookups.subNaturezaIdToName.get(trimmed)!
      }
    }
  }

  // 2. Se natureza resolvida === "Produção" OU sub_natureza resolvida ∈ {Acabado, Produzido, Intermediário}: item é "preparado".
  const subNatPreparados = ['Acabado', 'Produzido', 'Intermediário']
  const isPreparado =
    resolvedNatureza === 'Produção' || subNatPreparados.includes(resolvedSubNatureza)

  if (isPreparado) {
    // Verificar se existe algum registro de produto_insumos referenciando o item como produto_componente_id
    // O id do produto é item.produto_componente_id (ou item.expand.produto_componente_id.id ou referencedObj.id)
    const targetProdId = item.produto_componente_id || fallbackProdutoId || referencedObj?.id
    const hasFicha = Boolean(targetProdId && lookups?.preparadosComFichaSet?.has(targetProdId))

    if (hasFicha) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              role="button"
              className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)] cursor-help focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-full"
            >
              Preparado
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[280px] text-xs font-normal normal-case tracking-normal">
            Este item possui ficha própria e será expandido em insumos primários no consumo
          </TooltipContent>
        </Tooltip>
      )
    }

    // Badge âmbar "Preparado sem ficha"
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            role="button"
            className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/40 cursor-help focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-full"
          >
            Preparado sem ficha
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-[280px] text-xs font-normal normal-case tracking-normal">
          Este item é preparado mas ainda não possui ficha técnica cadastrada
        </TooltipContent>
      </Tooltip>
    )
  }

  // 3. Se a taxonomia do item estiver vazia -> comportamento atual baseado em item_tipo
  if (!resolvedNatureza && !resolvedSubNatureza) {
    if (item.item_tipo === 'produto') {
      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              tabIndex={0}
              role="button"
              className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)] cursor-help focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-full"
            >
              Preparado
            </span>
          </TooltipTrigger>
          <TooltipContent className="max-w-[280px] text-xs font-normal normal-case tracking-normal">
            Este item possui ficha própria e será expandido em insumos primários no consumo
          </TooltipContent>
        </Tooltip>
      )
    }
    return (
      <span className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] dark:bg-[rgba(55,65,81,0.3)] dark:text-[#D1D5DB] dark:border-[rgba(229,231,235,0.2)]">
        Primário
      </span>
    )
  }

  // 4. Todo outro item: badge cinza "Primário"
  return (
    <span className="inline-flex items-center justify-center w-fit rounded-full text-[0.6875rem] font-semibold px-[10px] py-[3px] bg-[#F3F4F6] text-[#374151] border border-[#E5E7EB] dark:bg-[rgba(55,65,81,0.3)] dark:text-[#D1D5DB] dark:border-[rgba(229,231,235,0.2)]">
      Primário
    </span>
  )
}

export default function FichaTecnica() {
  const { id } = useParams<{ id: string }>()
  const { user } = useAuth()
  const { toast } = useToast()

  const userRole = (user?.role as string) || ''
  const isAdmin = userRole === 'Admin'
  const isGestor = userRole === 'Gestor'
  const canManage = isAdmin || isGestor
  const canDelete = isAdmin

  const {
    produto,
    componentes,
    setComponentes,
    skus,
    produtosDisponiveis,
    isLoading,
    isError,
    errorMessage,
    refresh,
    createComponente,
    updateComponente,
    deleteComponente,
  } = useFichaTecnica(id)

  // Lookups taxonômicos e conjunto de produtos com ficha própria
  const [naturezasCad, setNaturezasCad] = useState<NaturezaCad[]>([])
  const [subNaturezasCad, setSubNaturezasCad] = useState<SubNaturezaCad[]>([])
  const [preparadosComFichaSet, setPreparadosComFichaSet] = useState<Set<string>>(new Set())

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetchNaturezas(),
      fetchSubNaturezas(),
      pb.collection('produto_insumos').getFullList<{ produto_componente_id?: string }>({
        filter: 'produto_componente_id != ""',
        fields: 'produto_componente_id',
        requestKey: null,
      }),
    ])
      .then(([nats, subNats, piRecords]) => {
        if (cancelled) return
        setNaturezasCad(nats)
        setSubNaturezasCad(subNats)
        const set = new Set<string>()
        for (const r of piRecords) {
          if (r.produto_componente_id) set.add(r.produto_componente_id)
        }
        setPreparadosComFichaSet(set)
      })
      .catch((e) => {
        console.error('[FichaTecnica] Erro ao carregar lookups de taxonomia/preparados:', e)
      })

    return () => {
      cancelled = true
    }
  }, [])

  const naturezaIdToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const n of naturezasCad) m.set(n.id, n.nome)
    return m
  }, [naturezasCad])

  const subNaturezaIdToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const s of subNaturezasCad) m.set(s.id, s.nome)
    return m
  }, [subNaturezasCad])

  const produtoPorCodigo = useCallback(
    (codigo: string) => {
      const trimmed = String(codigo || '').trim()
      if (!trimmed) return null
      return (
        produtosDisponiveis.find(
          (p) => String(p.codigo || '').trim() === trimmed && Boolean(p.ativo),
        ) || null
      )
    },
    [produtosDisponiveis],
  )

  const itemTaxonomiaLookups: ItemTaxonomiaLookups = useMemo(
    () => ({
      naturezaIdToName,
      subNaturezaIdToName,
      preparadosComFichaSet,
      produtoPorCodigo,
    }),
    [naturezaIdToName, subNaturezaIdToName, preparadosComFichaSet, produtoPorCodigo],
  )

  // Mapa com os componentes (produto_insumos) dos produtos componentes usados na ficha técnica
  const [subComponentesPorProduto, setSubComponentesPorProduto] = useState<
    Map<string, ProdutoInsumo[]>
  >(new Map())

  // Carregamento paralelo em lote dos insumos de cada produto componente da ficha
  useEffect(() => {
    let cancelled = false

    const produtoComponenteIds = Array.from(
      new Set(
        componentes
          .filter((c) => c.item_tipo === 'produto' && c.produto_componente_id)
          .map((c) => c.produto_componente_id as string),
      ),
    )

    if (produtoComponenteIds.length === 0) {
      setSubComponentesPorProduto(new Map())
      return
    }

    fichaTecnicaService
      .listByProdutoIds(produtoComponenteIds)
      .then((records) => {
        if (cancelled) return
        const map = new Map<string, ProdutoInsumo[]>()
        for (const rec of records) {
          const list = map.get(rec.produto_id) || []
          list.push(rec)
          map.set(rec.produto_id, list)
        }
        setSubComponentesPorProduto(map)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        console.error('[FichaTecnica] Erro ao carregar componentes aninhados:', err)
        const errorMsg =
          getErrorMessage(err) || 'Não foi possível carregar os componentes aninhados da receita.'
        toast({
          title: 'Erro ao carregar componentes aninhados',
          description: errorMsg,
          variant: 'destructive',
        })
      })

    return () => {
      cancelled = true
    }
  }, [componentes, toast])

  // Track newly created and deleting IDs for animation
  const [newlyCreatedId, setNewlyCreatedId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // Estados do formulário de adição
  const [selectedItemValue, setSelectedItemValue] = useState<string>('')
  const [comboboxOpen, setComboboxOpen] = useState(false)
  const [comboboxSearch, setComboboxSearch] = useState('')
  const [addQuantidade, setAddQuantidade] = useState<string>('')
  const [addObservacao, setAddObservacao] = useState<string>('')
  const [isSubmittingAdd, setIsSubmittingAdd] = useState(false)

  // Estados de drag and drop
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null)
  const [dragOverTarget, setDragOverTarget] = useState<{
    id: string
    position: 'above' | 'below'
  } | null>(null)
  const [isReordering, setIsReordering] = useState(false)
  const [hasManuallyReordered, setHasManuallyReordered] = useState(false)

  // Estados do modal de edição
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)
  const [selectedComponenteToEdit, setSelectedComponenteToEdit] = useState<ProdutoInsumo | null>(
    null,
  )
  const [editQuantidade, setEditQuantidade] = useState<string>('')
  const [editUnidade, setEditUnidade] = useState<string>('')
  const [editObservacao, setEditObservacao] = useState<string>('')
  const [isSubmittingEdit, setIsSubmittingEdit] = useState(false)

  // Estados de confirmação de exclusão
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)
  const [componenteToDelete, setComponenteToDelete] = useState<ProdutoInsumo | null>(null)
  const [isSubmittingDelete, setIsSubmittingDelete] = useState(false)

  // Helper para verificar se um produto é considerado "Preparado" segundo a taxonomia
  const isProdutoPreparado = useCallback(
    (p: ProdutoComponenteSelectorItem): boolean => {
      let resolvedNatureza = ''
      const rawNat = p.natureza
      if (rawNat) {
        if (typeof rawNat === 'object' && rawNat !== null && 'nome' in rawNat) {
          resolvedNatureza = String(rawNat.nome || '').trim()
        } else if (typeof rawNat === 'string') {
          const trimmed = rawNat.trim()
          if (['Insumo', 'Produção', 'Venda'].includes(trimmed)) {
            resolvedNatureza = trimmed
          } else if (naturezaIdToName.has(trimmed)) {
            resolvedNatureza = naturezaIdToName.get(trimmed)!
          }
        }
      }

      let resolvedSubNatureza = ''
      const rawSubNat = p.sub_natureza
      if (rawSubNat) {
        if (typeof rawSubNat === 'object' && rawSubNat !== null && 'nome' in rawSubNat) {
          resolvedSubNatureza = String(rawSubNat.nome || '').trim()
        } else if (typeof rawSubNat === 'string') {
          const trimmed = rawSubNat.trim()
          const known = [
            'Matéria-prima',
            'Consumo interno',
            'Intermediário',
            'Acabado',
            'Revenda',
            'Produzido',
          ]
          if (known.includes(trimmed)) {
            resolvedSubNatureza = trimmed
          } else if (subNaturezaIdToName.has(trimmed)) {
            resolvedSubNatureza = subNaturezaIdToName.get(trimmed)!
          }
        }
      }

      const subNatPreparados = ['Acabado', 'Produzido', 'Intermediário']
      const hasTaxonomiaPreparado =
        resolvedNatureza === 'Produção' || subNatPreparados.includes(resolvedSubNatureza)

      // Fallback seguro: se não tiver taxonomia definida mas o tipo for Producao ou estiver em preparadosComFichaSet
      return hasTaxonomiaPreparado || p.tipo === 'Producao' || preparadosComFichaSet.has(p.id)
    },
    [naturezaIdToName, subNaturezaIdToName, preparadosComFichaSet],
  )

  // Produtos preparados disponíveis para seleção em ficha Producao (excluindo a própria ficha)
  const produtosPreparadosDisponiveis = useMemo(() => {
    return produtosDisponiveis.filter((p) => {
      if (produto && p.id === produto.id) return false
      return isProdutoPreparado(p)
    })
  }, [produtosDisponiveis, produto, isProdutoPreparado])

  // Helper para detectar se um ID selecionado pertence a um produto (ou a um SKU)
  const resolveSelectedItemTipo = useCallback(
    (itemId: string | null | undefined): 'sku' | 'produto' => {
      if (!itemId) return 'sku'
      const isProduto = produtosDisponiveis.some((p) => p.id === itemId)
      if (isProduto) return 'produto'
      return 'sku'
    },
    [produtosDisponiveis],
  )

  // Helper para obter a unidade herdada de um item
  const getInheritedUnit = useCallback(
    (itemTipo: 'sku' | 'produto', itemId: string | null | undefined): string | null => {
      if (!itemId) return null
      if (itemTipo === 'sku') {
        const sku = skus.find((s) => s.id === itemId)
        return sku?.unidade_contagem || null
      } else {
        const prod = produtosDisponiveis.find((p) => p.id === itemId)
        return resolveUnidade(prod?.unidade_compra)
      }
    },
    [skus, produtosDisponiveis],
  )

  // Unidade herdada do item selecionado no form de adição
  const currentAddUnit = useMemo(() => {
    if (!selectedItemValue || !produto) return null
    const itemTipo =
      produto.tipo === 'Producao' ? resolveSelectedItemTipo(selectedItemValue) : 'produto'
    return getInheritedUnit(itemTipo, selectedItemValue)
  }, [selectedItemValue, produto, resolveSelectedItemTipo, getInheritedUnit])

  // Helper para obter o código do item (preferindo sku expandido, depois produto expandido)
  const getComponenteCodigo = (item: ProdutoInsumo): string => {
    if (item.item_tipo === 'sku') {
      const skuCodigo =
        item.expand?.sku_id?.codigo ?? skus.find((s) => s.id === item.sku_id)?.codigo
      if (skuCodigo !== undefined && skuCodigo !== null && String(skuCodigo).trim() !== '') {
        return String(skuCodigo)
      }
    } else {
      const prodCodigo =
        item.expand?.produto_componente_id?.codigo ??
        produtosDisponiveis.find((p) => p.id === item.produto_componente_id)?.codigo
      if (prodCodigo !== undefined && prodCodigo !== null && String(prodCodigo).trim() !== '') {
        return String(prodCodigo)
      }
    }
    return '—'
  }

  // Helper para obter nome do componente
  const getComponenteNome = (item: ProdutoInsumo): string => {
    if (item.item_tipo === 'sku') {
      if (item.expand?.sku_id?.item) {
        return item.expand.sku_id.item
      }
      const match = skus.find((s) => s.id === item.sku_id)
      if (match) return match.item
      return 'Insumo (SKU)'
    } else {
      if (item.expand?.produto_componente_id?.nome) {
        return item.expand.produto_componente_id.nome
      }
      const match = produtosDisponiveis.find((p) => p.id === item.produto_componente_id)
      if (match) return match.nome
      return 'Produto Componente'
    }
  }

  // Resolução recursiva de custo de produto preparado (profundidade máxima 5) delegada ao módulo compartilhado
  const resolverCustoProdutoRecursivo = useCallback(
    (prodId: string, depth = 1, visited: Set<string> = new Set()): number => {
      return resolverCustoProdutoRecursivoFn(
        prodId,
        subComponentesPorProduto,
        skus,
        depth,
        visited,
        produtosDisponiveis,
      )
    },
    [subComponentesPorProduto, skus, produtosDisponiveis],
  )

  // Helper para custo unitário bruto, fator de correção e custo unitário líquido delegado ao módulo compartilhado
  const getComponenteCustoInfo = useCallback(
    (item: ProdutoInsumo): { custoBruto: number; fatorCorrecao: number; custoLiquido: number } => {
      return getComponenteCustoInfoFn(item, subComponentesPorProduto, skus, produtosDisponiveis)
    },
    [subComponentesPorProduto, skus, produtosDisponiveis],
  )

  // Componentes (receita) do item composto em edição — exibidos somente leitura no modal "Editar Componente"
  const subComponentesDoItemEmEdicao = useMemo(() => {
    const item = selectedComponenteToEdit
    if (!item || item.item_tipo !== 'produto' || !item.produto_componente_id) return []
    return subComponentesPorProduto.get(item.produto_componente_id) || []
  }, [selectedComponenteToEdit, subComponentesPorProduto])

  // Custo total estimado (apenas para Produção) — baseado no custo líquido dos insumos via módulo compartilhado
  const custoTotalEstimado = React.useMemo(() => {
    if (produto?.tipo !== 'Producao') return 0
    return calcularCustoTotalFicha(componentes, subComponentesPorProduto, skus, produtosDisponiveis)
  }, [produto, componentes, subComponentesPorProduto, skus, produtosDisponiveis])

  // Lista ordenada de componentes:
  // Se o usuário já reordenou manualmente nesta sessão (hasManuallyReordered === true),
  // a ordem do estado `componentes` prevalece.
  // Caso contrário, ordenação padrão:
  // - Para Produção: Part. % decrescente; itens com Part. % zero/inválido ao final (preservando ordem relativa por 'ordem').
  // - Para outros (Composto): ordem normal por 'ordem'.
  const componentesOrdenados = useMemo(() => {
    if (hasManuallyReordered) {
      return componentes
    }

    if (produto?.tipo !== 'Producao') {
      return componentes
    }

    return [...componentes].sort((a, b) => {
      const infoA = getComponenteCustoInfo(a)
      const qtdA = Number(a.quantidade) || 0
      const linhaA = infoA.custoLiquido * qtdA
      const shareA =
        custoTotalEstimado > 0 && infoA.custoLiquido > 0 && linhaA > 0
          ? (linhaA / custoTotalEstimado) * 100
          : 0

      const infoB = getComponenteCustoInfo(b)
      const qtdB = Number(b.quantidade) || 0
      const linhaB = infoB.custoLiquido * qtdB
      const shareB =
        custoTotalEstimado > 0 && infoB.custoLiquido > 0 && linhaB > 0
          ? (linhaB / custoTotalEstimado) * 100
          : 0

      const isZeroA = shareA <= 0
      const isZeroB = shareB <= 0

      // Se um tem share > 0 e o outro é 0, o que tem > 0 vem primeiro
      if (!isZeroA && isZeroB) return -1
      if (isZeroA && !isZeroB) return 1

      // Se ambos têm share > 0, maior share primeiro
      if (!isZeroA && !isZeroB) {
        if (shareB !== shareA) {
          return shareB - shareA
        }
      }

      // Desempate / ambos zero: preservar ordem pelo campo 'ordem'
      const ordemA = a.ordem !== null && a.ordem !== undefined ? Number(a.ordem) : Infinity
      const ordemB = b.ordem !== null && b.ordem !== undefined ? Number(b.ordem) : Infinity
      return ordemA - ordemB
    })
  }, [componentes, hasManuallyReordered, produto, getComponenteCustoInfo, custoTotalEstimado])

  // Submissão de Adicionar Componente
  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManage || !produto) return

    if (!selectedItemValue) {
      toast({
        title: 'Componente obrigatório',
        description:
          produto.tipo === 'Producao'
            ? 'Por favor, selecione um insumo ou produto preparado.'
            : 'Por favor, selecione um produto componente.',
        variant: 'destructive',
      })
      return
    }

    const qtdNum = parseQuantity3Decimals(addQuantidade)
    if (qtdNum === null || isNaN(qtdNum) || qtdNum <= 0) {
      toast({
        title: 'Quantidade inválida',
        description: 'A quantidade deve ser um número maior que zero.',
        variant: 'destructive',
      })
      return
    }

    setIsSubmittingAdd(true)
    try {
      const itemTipo =
        produto.tipo === 'Producao' ? resolveSelectedItemTipo(selectedItemValue) : 'produto'
      const inheritedUnit = currentAddUnit
      // Atribuir automaticamente a próxima ordem na lista
      const maxOrdem = componentes.reduce((max, c) => Math.max(max, c.ordem || 0), 0)
      const nextOrdem = (maxOrdem || componentes.length) + 1
      const payload: any = {
        item_tipo: itemTipo,
        quantidade: qtdNum,
        unidade: inheritedUnit ? inheritedUnit.trim() : null,
        ordem: nextOrdem,
        observacao: addObservacao.trim() || null,
      }

      if (itemTipo === 'sku') {
        payload.sku_id = selectedItemValue
      } else {
        payload.produto_componente_id = selectedItemValue
      }

      const created = await createComponente(payload)
      if (created && created.id) {
        setNewlyCreatedId(created.id)
        setTimeout(() => setNewlyCreatedId(null), 850)
      }

      toast({
        title: 'Componente adicionado com sucesso',
        description: 'O item foi incluído na ficha técnica.',
      })

      // Limpar formulário
      setSelectedItemValue('')
      setComboboxSearch('')
      setComboboxOpen(false)
      setAddQuantidade('')
      setAddObservacao('')
    } catch (err: any) {
      console.error('[handleAddSubmit error]', err)
      const errorMsg =
        getErrorMessage(err) || 'Não foi possível adicionar o componente. Tente novamente.'
      toast({
        title: 'Erro ao adicionar componente',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setIsSubmittingAdd(false)
    }
  }

  // Abertura de Edição
  const handleOpenEditModal = (item: ProdutoInsumo) => {
    if (!canManage) return
    setSelectedComponenteToEdit(item)
    let initialQtd = ''
    if (item.quantidade !== null && item.quantidade !== undefined) {
      const num = Number(item.quantidade)
      initialQtd = !isNaN(num) ? formatQuantity3Decimals(num) : ''
    }
    const inheritedUnit =
      getInheritedUnit(
        item.item_tipo,
        item.item_tipo === 'sku' ? item.sku_id : item.produto_componente_id,
      ) ||
      item.unidade ||
      ''
    setEditQuantidade(initialQtd)
    setEditUnidade(inheritedUnit)
    setEditObservacao(item.observacao || '')
    setIsEditModalOpen(true)
  }

  // Funções de reordenação com persistência otimista
  const handleReorder = async (fromIndex: number, toIndex: number) => {
    if (!canManage || fromIndex === toIndex || isReordering) return
    const baseList = componentesOrdenados
    if (fromIndex < 0 || fromIndex >= baseList.length) return
    if (toIndex < 0 || toIndex >= baseList.length) return

    const previousList = [...componentes]
    const updatedList = [...baseList]
    const [moved] = updatedList.splice(fromIndex, 1)
    updatedList.splice(toIndex, 0, moved)

    // Atribuição de novas ordens sequenciais 1..N
    const reorderedList = updatedList.map((item, idx) => ({
      ...item,
      ordem: idx + 1,
    }))

    // Atualização otimista imediata do estado local
    setComponentes(reorderedList)
    setHasManuallyReordered(true)
    setIsReordering(true)

    try {
      // Persistência usando o update individual existente de ficha-tecnica.ts
      const updates = reorderedList
        .filter(
          (item, idx) =>
            previousList[idx]?.id !== item.id || previousList[idx]?.ordem !== item.ordem,
        )
        .map((item) => updateComponente(item.id, { ordem: item.ordem }))

      await Promise.all(updates)
    } catch (err: any) {
      console.error('[handleReorder error]', err)
      // Reverter estado local em caso de erro
      setComponentes(previousList)
      const errorMsg =
        getErrorMessage(err) || 'Não foi possível salvar a nova ordem dos componentes.'
      toast({
        title: 'Erro ao reordenar',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setIsReordering(false)
    }
  }

  const handleMoveUp = (index: number) => {
    if (index > 0) {
      handleReorder(index, index - 1)
    }
  }

  const handleMoveDown = (index: number) => {
    if (index < componentesOrdenados.length - 1) {
      handleReorder(index, index + 1)
    }
  }

  // HTML5 Drag and drop handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    if (!canManage) return
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
    setDraggedItemId(id)
  }

  const handleDragOver = (e: React.DragEvent, id: string) => {
    if (!canManage || !draggedItemId || draggedItemId === id) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    const targetRect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const midpointY = targetRect.top + targetRect.height / 2
    const position = e.clientY < midpointY ? 'above' : 'below'
    setDragOverTarget({ id, position })
  }

  const handleDragLeave = (e: React.DragEvent, id: string) => {
    if (dragOverTarget?.id === id) {
      setDragOverTarget(null)
    }
  }

  const handleDrop = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault()
    const sourceId = draggedItemId || e.dataTransfer.getData('text/plain')
    setDraggedItemId(null)
    setDragOverTarget(null)

    if (!sourceId || sourceId === targetId) return

    const sourceIndex = componentesOrdenados.findIndex((c) => c.id === sourceId)
    const targetIndex = componentesOrdenados.findIndex((c) => c.id === targetId)
    if (sourceIndex === -1 || targetIndex === -1) return

    await handleReorder(sourceIndex, targetIndex)
  }

  const handleDragEnd = () => {
    setDraggedItemId(null)
    setDragOverTarget(null)
  }

  // Submissão de Edição
  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!canManage || !selectedComponenteToEdit) return

    const qtdNum = parseQuantity3Decimals(editQuantidade)
    if (qtdNum === null || isNaN(qtdNum) || qtdNum <= 0) {
      toast({
        title: 'Quantidade inválida',
        description: 'A quantidade deve ser um número maior que zero.',
        variant: 'destructive',
      })
      return
    }

    setIsSubmittingEdit(true)
    try {
      const inheritedUnit =
        getInheritedUnit(
          selectedComponenteToEdit.item_tipo,
          selectedComponenteToEdit.item_tipo === 'sku'
            ? selectedComponenteToEdit.sku_id
            : selectedComponenteToEdit.produto_componente_id,
        ) ||
        editUnidade ||
        null

      await updateComponente(selectedComponenteToEdit.id, {
        quantidade: qtdNum,
        unidade: inheritedUnit ? inheritedUnit.trim() : null,
        observacao: editObservacao.trim() || null,
      })

      toast({
        title: 'Componente atualizado com sucesso',
        description: 'As alterações foram salvas.',
      })

      setIsEditModalOpen(false)
      setSelectedComponenteToEdit(null)
    } catch (err: any) {
      console.error('[handleEditSubmit error]', err)
      const errorMsg =
        getErrorMessage(err) || 'Não foi possível atualizar o componente. Tente novamente.'
      toast({
        title: 'Erro ao atualizar componente',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setIsSubmittingEdit(false)
    }
  }

  // Abertura de Confirmação de Exclusão
  const handleOpenDeleteDialog = (item: ProdutoInsumo) => {
    if (!canDelete) return
    setComponenteToDelete(item)
    setIsDeleteDialogOpen(true)
  }

  // Confirmação de Exclusão
  const handleConfirmDelete = async () => {
    if (!componenteToDelete) return
    const idToDelete = componenteToDelete.id
    setIsSubmittingDelete(true)
    try {
      setDeletingId(idToDelete)
      // Wait 300ms ease-in collapse animation before deleting from DB
      await new Promise((resolve) => setTimeout(resolve, 300))
      await deleteComponente(idToDelete)
      toast({
        title: 'Componente removido com sucesso',
        description: 'O item foi excluído da ficha técnica.',
      })
      setIsDeleteDialogOpen(false)
      setComponenteToDelete(null)
      setDeletingId(null)
    } catch (err: any) {
      console.error('[handleConfirmDelete error]', err)
      setDeletingId(null)
      const errorMsg =
        getErrorMessage(err) || 'Não foi possível remover o componente. Tente novamente.'
      toast({
        title: 'Erro ao remover componente',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setIsSubmittingDelete(false)
    }
  }

  return (
    <main className="space-y-0 pb-16">
      {/* Scoped CSS for Ficha Técnica */}
      <style>{`
        .ft-table-container {
          background-color: var(--card);
          border-radius: 12px;
          border: 1px solid var(--border);
          margin: 20px;
          overflow: hidden;
        }

        .ft-table-scroll {
          max-height: calc(100vh - 280px);
          overflow-y: auto;
          scrollbar-width: thin;
          scrollbar-color: var(--border) transparent;
        }
        .ft-table-scroll::-webkit-scrollbar {
          width: 8px;
        }
        .ft-table-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .ft-table-scroll::-webkit-scrollbar-thumb {
          background-color: var(--border);
          border-radius: 4px;
        }
        .ft-table-scroll::-webkit-scrollbar-thumb:hover {
          background-color: hsla(var(--muted-foreground) / 0.5);
        }

        .ft-field-label {
          font-size: 0.8125rem;
          font-weight: 600;
          color: var(--muted-foreground);
          margin-bottom: 6px;
          display: block;
        }

        /* Densidade da tabela de componentes (Fabio, 05/12):
           o rodape da esquerda estava vazio e os numeros encostados na direita.
           Estes utilitarios aproximam o numero do rotulo e da direita da coluna,
           matando o vao morto de 8px de padding em cada lado. */
        .ft-cell {
          padding-left: 6px;
          padding-right: 6px;
        }

        .ft-cell-num {
          padding-left: 6px;
          padding-right: 4px;
          text-align: left;
        }

        .ft-cell-num.th {
          text-align: left;
        }


        @keyframes ft-row-flash {
          0% {
            background-color: hsla(var(--primary) / 0.15);
          }
          100% {
            background-color: transparent;
          }
        }
        .ft-row-new {
          animation: ft-row-flash 800ms ease-out forwards;
        }

        @keyframes ft-row-collapse {
          0% {
            opacity: 1;
            max-height: 52px;
            transform: scaleY(1);
          }
          100% {
            opacity: 0;
            max-height: 0px;
            transform: scaleY(0);
            padding-top: 0 !important;
            padding-bottom: 0 !important;
            margin: 0 !important;
            border-bottom: 0 !important;
          }
        }
        .ft-row-deleting {
          animation: ft-row-collapse 300ms ease-in forwards !important;
          overflow: hidden;
        }

        @keyframes ft-pulse-skeleton {
          0% {
            opacity: 0.5;
          }
          100% {
            opacity: 1;
          }
        }
        .ft-skeleton-pulse {
          animation: ft-pulse-skeleton 1.5s ease-in-out infinite alternate;
        }


      `}</style>

      {/* PAGE HEADER:
          Container: background --card, border-bottom 1px solid --border, padding 20px 24px, sticky top 0, z-index 10.
          Back button: 36px square, border-radius 8px, border 1px solid --border, transparent background, hover background --accent. Arrow-left icon 18px, color --foreground, margin-right 16px.
          Title "Ficha Tecnica — [product nome]": font-weight 700, font-size 1.25rem, color --foreground, inline-flex with the back button, align-items center.
          Tipo badge: same color scheme as the Produtos page ("Producao" green tint, "Revenda" blue tint, "Composto" purple tint). Pill shape, font-size 0.6875rem, font-weight 600, padding 3px 10px, border-radius 9999px, margin-left 12px from title.
      */}
      <div className="sticky top-0 z-10 bg-card border-b border-border p-[20px_24px]">
        <div className="flex items-center flex-wrap">
          <Link
            to="/produtos"
            aria-label="Voltar para Produtos"
            className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[8px] border border-border bg-transparent hover:bg-accent inline-flex items-center justify-center mr-[16px] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            <ArrowLeft className="w-[18px] h-[18px] text-foreground" />
          </Link>

          {isLoading ? (
            <div className="inline-flex items-center">
              <div className="h-6 w-56 bg-muted/20 rounded-[4px] ft-skeleton-pulse" />
              <div className="h-5 w-20 bg-muted/20 rounded-full ml-[12px] ft-skeleton-pulse" />
            </div>
          ) : produto ? (
            <div className="inline-flex items-center flex-wrap">
              <h1 className="font-bold text-[1.25rem] text-foreground inline-flex items-center">
                Ficha Técnica — {produto.nome}
              </h1>
              {getHeaderTipoBadge(produto.tipo)}
            </div>
          ) : (
            <h1 className="font-bold text-[1.25rem] text-foreground inline-flex items-center">
              Ficha Técnica
            </h1>
          )}
        </div>
      </div>

      {/* BODY CONTENT */}
      {isError ? (
        <div className="bg-card rounded-[12px] border border-border p-12 text-center m-[20px]">
          <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-4">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h3 className="text-lg font-semibold text-foreground mb-1">
            Não foi possível carregar a ficha técnica
          </h3>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
            {errorMessage || 'Não foi possível carregar a ficha técnica. Tente novamente.'}
          </p>
          <button
            type="button"
            onClick={refresh}
            aria-label="Tentar novamente"
            className="min-h-[44px] h-11 px-4 rounded-[8px] border border-border bg-transparent text-foreground hover:bg-accent font-medium text-[0.875rem] inline-flex items-center gap-2 transition-colors mx-auto focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </button>
        </div>
      ) : isLoading ? (
        /* LOADING SKELETON:
            Table skeleton: 4 rows, row height 52px. Cells: Ordem 30px bar, Componente 180px bar, Tipo 60px bar, Quantidade 80px bar, Observacao 120px bar, Acoes 32px square bar. Background --muted at 20% opacity, border-radius 4px. Pulse opacity 0.5→1, 1.5s infinite ease-in-out alternate.
            Add form skeleton: inputs show skeleton bars, "Adicionar" button shows skeleton.
        */
        <div className="space-y-0">
          {/* Table Skeleton (Desktop md+) */}
          <div className="hidden md:block ft-table-container">
            <div className="bg-muted/15 p-[12px_16px] border-b border-border text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] flex items-center">
              <span className="w-[84px] min-w-[84px] text-center">Ordem</span>
              <span className="w-[100px] min-w-[100px]">Código</span>
              <span className="w-[28%] min-w-[140px]">Componente</span>
              <span className="w-[160px] min-w-[160px]">Tipo</span>
              <span className="w-[140px] min-w-[140px]">Quantidade</span>
              {produto?.tipo === 'Producao' && (
                <>
                  <span className="w-[120px] min-w-[120px]">CUSTO MÉDIO</span>
                  <span className="w-[130px] min-w-[130px]">CUSTO UNIT</span>
                  <span className="w-[90px] min-w-[90px] text-right">Part. %</span>
                </>
              )}
              <span className="flex-1 min-w-[150px]">Observação</span>
              <span className="w-[100px] min-w-[100px] text-center">Ações</span>
            </div>
            <div className="divide-y divide-border/50">
              {[1, 2, 3, 4].map((row) => (
                <div
                  key={row}
                  className="h-[52px] px-[16px] flex items-center bg-card border-b border-border/50 ft-skeleton-pulse"
                >
                  <div className="w-[84px] min-w-[84px] flex justify-center">
                    <div className="h-4 w-[40px] bg-muted/20 rounded-[4px]" />
                  </div>
                  <div className="w-[100px] min-w-[100px]">
                    <div className="h-4 w-[60px] bg-muted/20 rounded-[4px]" />
                  </div>
                  <div className="w-[28%] min-w-[140px]">
                    <div className="h-4 w-[130px] bg-muted/20 rounded-[4px]" />
                  </div>
                  <div className="w-[160px] min-w-[160px]">
                    <div className="h-5 w-[70px] bg-muted/20 rounded-full" />
                  </div>
                  <div className="w-[140px] min-w-[140px]">
                    <div className="h-4 w-[80px] bg-muted/20 rounded-[4px]" />
                  </div>
                  {produto?.tipo === 'Producao' && (
                    <>
                      <div className="w-[120px] min-w-[120px]">
                        <div className="h-4 w-[80px] bg-muted/20 rounded-[4px]" />
                      </div>
                      <div className="w-[130px] min-w-[130px]">
                        <div className="h-4 w-[85px] bg-muted/20 rounded-[4px]" />
                      </div>
                      <div className="w-[90px] min-w-[90px] flex justify-end">
                        <div className="h-4 w-[50px] bg-muted/20 rounded-[4px]" />
                      </div>
                    </>
                  )}
                  <div className="flex-1 min-w-[150px]">
                    <div className="h-4 w-[120px] bg-muted/20 rounded-[4px]" />
                  </div>
                  <div className="w-[100px] min-w-[100px] flex justify-center">
                    <div className="h-8 w-16 bg-muted/20 rounded-[6px]" />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Add form skeleton */}
          <div className="bg-card rounded-[12px] border border-border border-t-[3px] border-t-primary p-[20px] m-[20px] space-y-4">
            <div className="h-4 w-48 bg-muted/20 rounded-[4px] ft-skeleton-pulse" />
            <div className="grid grid-cols-1 md:flex md:gap-4 gap-3">
              <div className="h-11 md:w-[35%] bg-muted/20 rounded-[8px] ft-skeleton-pulse" />
              <div className="h-11 md:w-[20%] bg-muted/20 rounded-[8px] ft-skeleton-pulse" />
              <div className="h-11 md:w-[15%] bg-muted/20 rounded-[8px] ft-skeleton-pulse" />
              <div className="h-11 md:w-[30%] bg-muted/20 rounded-[8px] ft-skeleton-pulse" />
            </div>
            <div className="flex justify-end pt-2">
              <div className="h-11 w-32 bg-muted/20 rounded-[8px] ft-skeleton-pulse" />
            </div>
          </div>
        </div>
      ) : produto?.tipo === 'Revenda' ? (
        /* REVENDA INFO STATE:
            Info icon 48px, color --muted-foreground at 50% opacity.
            Title 1.125rem font-weight 600 color --foreground margin-top 16px.
            Description 0.875rem color --muted-foreground margin-top 8px, max-width 360px, centered.
            Back button styled like the "Novo Produto" button in the Produtos page toolbar, margin-top 24px.
        */
        <div className="bg-card rounded-[12px] border border-border p-12 flex flex-col items-center justify-center text-center m-[20px]">
          <Info className="w-12 h-12 text-muted-foreground/50" />
          <h3 className="text-[1.125rem] font-semibold text-foreground mt-4">
            Este produto não possui ficha técnica
          </h3>
          <p className="text-[0.875rem] text-muted-foreground mt-2 max-w-[360px] text-center">
            Produtos de revenda têm o custo definido pelo custo de compra, sem necessidade de
            composição de insumos.
          </p>
          <Link
            to="/produtos"
            aria-label="Voltar para Produtos"
            className="mt-6 min-h-[44px] h-11 px-5 rounded-[8px] bg-primary text-primary-foreground font-semibold text-[0.875rem] inline-flex items-center justify-center gap-2 hover:opacity-90 active:scale-[0.99] transition-all focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            <ArrowLeft className="w-[18px] h-[18px]" />
            Voltar para Produtos
          </Link>
        </div>
      ) : (
        /* PRODUCAO / COMPOSTO */
        <div>
          {/* COMPONENT TABLE / CARDS / EMPTY STATE */}
          {componentes.length === 0 ? (
            /* EMPTY STATE:
                Clipboard-list icon 48px, color --muted-foreground at 50% opacity.
                Title 1.125rem font-weight 600 color --foreground margin-top 16px.
                Description 0.875rem color --muted-foreground margin-top 8px, max-width 340px, centered.
            */
            <div className="bg-card rounded-[12px] border border-border p-12 flex flex-col items-center justify-center text-center m-[20px]">
              <ClipboardList className="w-12 h-12 text-muted-foreground/50" />
              <h3 className="text-[1.125rem] font-semibold text-foreground mt-4">
                Nenhum componente cadastrado
              </h3>
              <p className="text-[0.875rem] text-muted-foreground mt-2 max-w-[340px] text-center">
                {produto?.tipo === 'Producao'
                  ? 'Adicione insumos para compor a ficha técnica deste produto.'
                  : 'Adicione produtos para compor este combo.'}
              </p>
            </div>
          ) : (
            <div className="ft-table-container">
              {/* DESKTOP TABLE (md+) */}
              <div className="hidden md:block ft-table-scroll">
                <table className="grafite-head w-full text-left border-collapse table-fixed">
                  {/* Larguras em PORCENTAGEM (Fabio, 05/12): com uma unica coluna
                      flexivel, COMPONENTE engolia toda a sobra da tela larga
                      (888px num container de 1600) e as colunas de dados ficavam
                      congeladas e apinhadas. Em % a sobra se divide entre todas. */}
                  <colgroup>
                    <col style={{ width: '3.6%' }} />
                    <col style={{ width: '5%' }} />
                    <col style={{ width: '32%' }} />
                    <col style={{ width: '7.6%' }} />
                    <col style={{ width: '11.5%' }} />
                    {produto?.tipo === 'Producao' && (
                      <>
                        <col style={{ width: '11.5%' }} />
                        <col style={{ width: '11.5%' }} />
                        <col style={{ width: '7.8%' }} />
                      </>
                    )}
                    <col style={{ width: '4.2%' }} />
                    <col style={{ width: '5.3%' }} />
                  </colgroup>
                  <thead className="sticky top-0 z-5">
                    <tr className="border-b">
                      <th scope="col" className="px-[8px] text-center" aria-label="Ordem">
                        Ord
                      </th>
                      <th scope="col" className="px-[8px]">
                        Cód
                      </th>
                      <th scope="col" className="px-[8px]">
                        Componente
                      </th>
                      <th scope="col" className="px-[8px]">
                        Tipo
                      </th>
                      <th scope="col" className="ft-cell-num">
                        Qtd
                      </th>
                      {produto?.tipo === 'Producao' && (
                        <>
                          <th scope="col" className="ft-cell-num">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  tabIndex={0}
                                  role="button"
                                  className="inline-flex cursor-help items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-sm"
                                >
                                  $ Insumo
                                </span>
                              </TooltipTrigger>
                              <TooltipContent className="w-[300px] whitespace-normal break-words text-left text-xs font-normal normal-case tracking-normal">
                                Custo dos insumos com média móvel de quatro meses.
                              </TooltipContent>
                            </Tooltip>
                          </th>
                          <th scope="col" className="ft-cell-num">
                            $ Proporcional
                          </th>
                          <th scope="col" className="ft-cell-num">
                            Part.
                          </th>
                        </>
                      )}
                      <th scope="col" className="px-[8px] text-center" aria-label="Observação">
                        <span className="sr-only">Observação</span>
                      </th>
                      <th scope="col" className="px-[8px] text-center" aria-label="Ações">
                        <span className="sr-only">Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {componentesOrdenados.map((item, index) => {
                      const isNew = item.id === newlyCreatedId
                      const isDeleting = item.id === deletingId
                      const isDragging = draggedItemId === item.id
                      const isDropTargetAbove =
                        dragOverTarget?.id === item.id && dragOverTarget.position === 'above'
                      const isDropTargetBelow =
                        dragOverTarget?.id === item.id && dragOverTarget.position === 'below'
                      const isSelected = isEditModalOpen && selectedComponenteToEdit?.id === item.id

                      return (
                        <tr
                          key={item.id}
                          data-state={isSelected ? 'selected' : undefined}
                          aria-selected={isSelected ? true : undefined}
                          draggable={canManage && !isReordering}
                          onDragStart={(e) => handleDragStart(e, item.id)}
                          onDragOver={(e) => handleDragOver(e, item.id)}
                          onDragLeave={(e) => handleDragLeave(e, item.id)}
                          onDrop={(e) => handleDrop(e, item.id)}
                          onDragEnd={handleDragEnd}
                          className={cn(
                            'h-[36px] border-b border-border/50 hover:bg-muted/50 transition-colors duration-150 ease-out select-none',
                            isNew && 'ft-row-new',
                            isDeleting && 'ft-row-deleting',
                            isDragging && '!opacity-40 !bg-muted/40',
                            isDropTargetAbove && 'border-t-2 border-t-primary',
                            isDropTargetBelow && 'border-b-2 border-b-primary',
                          )}
                        >
                          {/* Ordem cell: drag handle + botões acessíveis de subir/descer */}
                          <td className="w-[84px] px-[8px] align-middle">
                            <div className="flex items-center justify-center gap-1">
                              {canManage ? (
                                <>
                                  <div
                                    title="Arrastar para reordenar"
                                    className="cursor-grab rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground touch-none active:cursor-grabbing"
                                  >
                                    <GripVertical className="h-3.5 w-3.5" />
                                  </div>
                                  <div className="flex flex-col">
                                    <button
                                      type="button"
                                      disabled={index === 0 || isReordering}
                                      onClick={() => handleMoveUp(index)}
                                      aria-label={`Mover ${getComponenteNome(item)} para cima`}
                                      className="inline-flex h-[14px] w-[22px] items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-20 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
                                    >
                                      <ChevronUp className="h-3 w-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={
                                        index === componentesOrdenados.length - 1 || isReordering
                                      }
                                      onClick={() => handleMoveDown(index)}
                                      aria-label={`Mover ${getComponenteNome(item)} para baixo`}
                                      className="inline-flex h-[14px] w-[22px] items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-20 focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1"
                                    >
                                      <ChevronDown className="h-3 w-3" />
                                    </button>
                                  </div>
                                </>
                              ) : (
                                <span className="font-medium text-[0.8125rem] text-foreground tabular-nums">
                                  {item.ordem !== null && item.ordem !== undefined
                                    ? item.ordem
                                    : '—'}
                                </span>
                              )}
                            </div>
                          </td>

                          {/* Código cell: mono pequeno, antes de Componente */}
                          <td className="ft-cell align-middle">
                            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                              {getComponenteCodigo(item)}
                            </span>
                          </td>

                          {/* Componente cell: font-weight 600, font-size 0.875rem, color --foreground. */}
                          <td className="ft-cell align-middle text-[12.5px] font-semibold text-foreground">
                            {canManage ? (
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(item)}
                                aria-label={`Editar componente ${getComponenteNome(item)}`}
                                className="block w-full truncate text-left font-semibold text-[12.5px] text-foreground hover:underline"
                              >
                                {getComponenteNome(item)}
                              </button>
                            ) : (
                              <span className="block truncate">{getComponenteNome(item)}</span>
                            )}
                          </td>

                          {/* Tipo cell */}
                          <td className="ft-cell align-middle">
                            {getItemTipoBadge(item, itemTaxonomiaLookups)}
                          </td>

                          {/* Quantidade cell: font-weight 600, font-size 0.9375rem, color --foreground, tabular-nums; unidade shown after the number at font-size 0.75rem, color --muted-foreground, margin-left 4px. */}
                          <td className="ft-cell-num align-middle tabular-nums">
                            <span className="text-[12.5px] text-foreground">
                              {Number(item.quantidade).toLocaleString('pt-BR', {
                                minimumFractionDigits: 3,
                                maximumFractionDigits: 3,
                              })}
                            </span>
                            {resolveUnidade(item.unidade) ? (
                              <span className="ml-[3px] text-[10px] text-muted-foreground">
                                {resolveUnidade(item.unidade)}
                              </span>
                            ) : null}
                          </td>

                          {/* Colunas de Custo Médio e Custo Unit (apenas Produção) */}
                          {produto?.tipo === 'Producao' && (
                            <>
                              <td className="ft-cell-num align-middle tabular-nums">
                                {(() => {
                                  const { custoLiquido } = getComponenteCustoInfo(item)
                                  if (!custoLiquido) {
                                    return <span className="text-muted-foreground/60">—</span>
                                  }
                                  return (
                                    <span className="text-[12px] text-muted-foreground">
                                      R$ {formatCurrency(custoLiquido)}
                                    </span>
                                  )
                                })()}
                              </td>

                              <td className="ft-cell-num align-middle tabular-nums">
                                {(() => {
                                  const { custoLiquido } = getComponenteCustoInfo(item)
                                  const qtd = Number(item.quantidade) || 0
                                  const custoTotalLinha = custoLiquido * qtd
                                  if (!custoLiquido || !custoTotalLinha) {
                                    return <span className="text-muted-foreground/60">—</span>
                                  }
                                  return (
                                    <span className="font-semibold text-[12.5px] text-foreground">
                                      R$ {formatCurrency(custoTotalLinha)}
                                    </span>
                                  )
                                })()}
                              </td>

                              <td className="ft-cell-num align-middle tabular-nums">
                                {(() => {
                                  const { custoLiquido } = getComponenteCustoInfo(item)
                                  const qtd = Number(item.quantidade) || 0
                                  const custoTotalLinha = custoLiquido * qtd
                                  if (
                                    custoTotalEstimado <= 0 ||
                                    !custoLiquido ||
                                    !custoTotalLinha
                                  ) {
                                    return <span className="text-muted-foreground/60">—</span>
                                  }
                                  const percentualParticipacao =
                                    (custoTotalLinha / custoTotalEstimado) * 100
                                  return (
                                    <span className="text-[12.5px] font-semibold tabular-nums text-foreground">
                                      {percentualParticipacao.toFixed(1).replace('.', ',')}%
                                    </span>
                                  )
                                })()}
                              </td>
                            </>
                          )}

                          {/* Observacao cell: vira um traco discreto quando vazia; o texto completo fica no title */}
                          <td className="ft-cell align-middle text-center">
                            {item.observacao ? (
                              <span
                                className="block truncate text-[12px] text-muted-foreground"
                                title={item.observacao}
                              >
                                {item.observacao}
                              </span>
                            ) : (
                              <span className="text-muted-foreground/45">—</span>
                            )}
                          </td>

                          {/* Acoes cell: centered, 100px wide. Botão de excluir mantendo >= 44px de touch target. */}
                          <td className="px-[2px] text-center align-middle">
                            {canManage ? (
                              <div className="flex items-center justify-center gap-1">
                                {canDelete ? (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDeleteDialog(item)}
                                    disabled={isDeleting}
                                    aria-label={`Excluir ${getComponenteNome(item)}`}
                                    title="Excluir"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-[0.8125rem] text-muted-foreground/60">
                                    —
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[0.8125rem] text-muted-foreground/60">—</span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Linha de total FORA da area rolavel (Fabio, 06/12): dentro dela
                  a linha nascia 33px abaixo da dobra e so aparecia rolando, e
                  position:sticky no td nao pega aqui — a tabela usa
                  border-collapse: collapse e sticky morre dentro de tabela
                  colapsada. Repete o colgroup para o numero cair no mesmo x. */}
              {produto?.tipo === 'Producao' && (
                <div className="hidden md:block border-t-2 border-border bg-muted">
                  <table className="w-full border-collapse text-left table-fixed">
                    <colgroup>
                      <col style={{ width: '3.6%' }} />
                      <col style={{ width: '5%' }} />
                      <col style={{ width: '32%' }} />
                      <col style={{ width: '7.6%' }} />
                      <col style={{ width: '11.5%' }} />
                      <col style={{ width: '11.5%' }} />
                      <col style={{ width: '11.5%' }} />
                      <col style={{ width: '7.8%' }} />
                      <col style={{ width: '4.2%' }} />
                      <col style={{ width: '5.3%' }} />
                    </colgroup>
                    <tbody>
                      <tr>
                        <td
                          colSpan={6}
                          className="ft-cell-num py-[6px] text-right text-[11px] font-semibold uppercase tracking-[0.05em] text-muted-foreground"
                        >
                          Custo da ficha
                        </td>
                        <td className="ft-cell-num py-[6px] align-middle text-[12.5px] font-bold tabular-nums text-foreground">
                          R$ {formatCurrency(custoTotalEstimado)}
                        </td>
                        <td colSpan={3} />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}

              {/* COMPONENT CARDS (mobile, below md):
                  Card: border border-border rounded-lg p-4 mb-3.
                  Mostrando nome do insumo, quantidade, unidade e reordenação.
              */}
              <div className="md:hidden space-y-0 p-4">
                {componentesOrdenados.map((item, index) => {
                  const isNew = item.id === newlyCreatedId
                  const isDeleting = item.id === deletingId
                  const isDragging = draggedItemId === item.id
                  const isDropTargetAbove =
                    dragOverTarget?.id === item.id && dragOverTarget.position === 'above'
                  const isDropTargetBelow =
                    dragOverTarget?.id === item.id && dragOverTarget.position === 'below'

                  return (
                    <div
                      key={item.id}
                      draggable={canManage && !isReordering}
                      onDragStart={(e) => handleDragStart(e, item.id)}
                      onDragOver={(e) => handleDragOver(e, item.id)}
                      onDragLeave={(e) => handleDragLeave(e, item.id)}
                      onDrop={(e) => handleDrop(e, item.id)}
                      onDragEnd={handleDragEnd}
                      onClick={() => {
                        if (canManage) handleOpenEditModal(item)
                      }}
                      className={cn(
                        'border border-border rounded-lg p-4 mb-3 cursor-pointer hover:bg-muted/50 bg-card flex flex-col gap-2 transition-colors duration-150 ease-out select-none',
                        isNew && 'ft-row-new',
                        isDeleting && 'ft-row-deleting',
                        isDragging && 'opacity-40 bg-muted/40',
                        isDropTargetAbove && 'border-t-2 border-t-primary',
                        isDropTargetBelow && 'border-b-2 border-b-primary',
                      )}
                    >
                      {/* Top bar do card: Drag handle + Nome do Componente + Botões de mover */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 flex-1 min-w-0">
                          {canManage && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              title="Arrastar para reordenar"
                              className="cursor-grab active:cursor-grabbing p-1 -ml-1 text-muted-foreground hover:text-foreground touch-none shrink-0"
                            >
                              <GripVertical className="w-5 h-5" />
                            </div>
                          )}
                          <div className="flex flex-col min-w-0">
                            <span className="font-mono text-xs text-muted-foreground tabular-nums">
                              Código: {getComponenteCodigo(item)}
                            </span>
                            <h4 className="text-base font-medium text-foreground leading-snug break-words">
                              {getComponenteNome(item)}
                            </h4>
                          </div>
                        </div>
                        {canManage && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="flex items-center gap-1 shrink-0"
                          >
                            <button
                              type="button"
                              disabled={index === 0 || isReordering}
                              onClick={() => handleMoveUp(index)}
                              aria-label={`Mover ${getComponenteNome(item)} para cima`}
                              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-md border border-border/60 hover:bg-accent inline-flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 focus-visible:rounded-sm"
                            >
                              <ChevronUp className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              disabled={index === componentesOrdenados.length - 1 || isReordering}
                              onClick={() => handleMoveDown(index)}
                              aria-label={`Mover ${getComponenteNome(item)} para baixo`}
                              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-md border border-border/60 hover:bg-accent inline-flex items-center justify-center text-muted-foreground hover:text-foreground disabled:opacity-30 disabled:cursor-not-allowed transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1 focus-visible:rounded-sm"
                            >
                              <ChevronDown className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Badge de tipo */}
                      <div className="pt-0.5">{getItemTipoBadge(item, itemTaxonomiaLookups)}</div>

                      {/* Quantidade e Unidade empilhadas */}
                      <div className="grid grid-cols-2 gap-2 pt-1 text-sm">
                        <div className="space-y-0.5">
                          <span className="text-xs text-muted-foreground block">Quantidade</span>
                          <span className="font-semibold text-foreground tabular-nums">
                            {Number(item.quantidade).toLocaleString('pt-BR', {
                              minimumFractionDigits: 3,
                              maximumFractionDigits: 3,
                            })}
                          </span>
                        </div>
                        <div className="space-y-0.5">
                          <span className="text-xs text-muted-foreground block">Unidade</span>
                          <span className="text-foreground">{item.unidade || 'Sem unidade'}</span>
                        </div>
                      </div>

                      {/* Custos no mobile (apenas Produção): Custo Médio, Custo Unit e Part. % */}
                      {produto?.tipo === 'Producao' &&
                        (() => {
                          const { custoLiquido } = getComponenteCustoInfo(item)
                          const qtd = Number(item.quantidade) || 0
                          const custoTotalLinha = custoLiquido * qtd
                          const percentualParticipacao =
                            custoTotalEstimado > 0
                              ? (custoTotalLinha / custoTotalEstimado) * 100
                              : 0

                          return (
                            <div className="pt-2 text-xs border-t border-border/40 flex flex-col gap-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">$ Insumo:</span>
                                <span className="font-medium text-foreground tabular-nums">
                                  {custoLiquido ? (
                                    `R$ ${formatCurrency(custoLiquido)}`
                                  ) : (
                                    <span className="text-muted-foreground/60">—</span>
                                  )}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">$ Proporcional:</span>
                                <span className="font-medium text-foreground tabular-nums">
                                  {custoTotalLinha ? (
                                    `R$ ${formatCurrency(custoTotalLinha)}`
                                  ) : (
                                    <span className="text-muted-foreground/60">—</span>
                                  )}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-muted-foreground">Part. %:</span>
                                <span className="font-medium text-foreground tabular-nums">
                                  {custoTotalEstimado > 0 && custoTotalLinha > 0 ? (
                                    `${percentualParticipacao.toFixed(1).replace('.', ',')}%`
                                  ) : (
                                    <span className="text-muted-foreground/60">—</span>
                                  )}
                                </span>
                              </div>
                            </div>
                          )
                        })()}

                      {/* Observação */}
                      {item.observacao && (
                        <p className="text-xs text-muted-foreground truncate pt-0.5">
                          <span className="font-medium">Obs:</span> {item.observacao}
                        </p>
                      )}

                      {/* Actions no card mobile: Excluir à direita (clique no card abre editor) */}
                      {canManage && canDelete ? (
                        <div className="flex items-center justify-end pt-2 border-t border-border/50 mt-1">
                          <div onClick={(e) => e.stopPropagation()}>
                            <button
                              type="button"
                              onClick={() => handleOpenDeleteDialog(item)}
                              disabled={isDeleting}
                              aria-label={`Excluir ${getComponenteNome(item)}`}
                              title="Excluir"
                              className="min-h-[44px] min-w-[44px] w-11 h-11 inline-flex items-center justify-center rounded-[6px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Trash2 className="w-4 h-4 text-[#DC2626]" />
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  )
                })}
              </div>

              {/* SUMMARY BAR / INDICADORES:
                  Total de componentes, Custo Médio (estoque), Valor Total Ficha Técnica Gerencial e CMV Teórico
              */}
              <div className="flex flex-col gap-2 border-t border-border bg-muted px-[12px] py-[10px] md:flex-row md:items-center md:justify-between md:gap-6">
                <div className="text-[11px] font-medium text-muted-foreground">
                  {componentes.length} {componentes.length === 1 ? 'componente' : 'componentes'}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 text-right sm:gap-6">
                  {/* Valor Total Ficha Tecnica — no desktop ele vive na propria tabela
                      (tfoot, sob a coluna $ Proporcional). Aqui so no mobile. */}
                  <div className="flex items-baseline gap-1.5 tabular-nums md:hidden">
                    <span className="mr-1.5 font-medium text-muted-foreground">Custo da ficha</span>
                    <span className="text-foreground font-bold">
                      R$ {formatCurrency(custoTotalEstimado)}
                    </span>
                  </div>

                  {/* CMV Teórico: % de custo teórico = custoTotalEstimado ÷ preco_venda × 100
                      Mesmo corpo do antigo Custo da ficha (Fabio, 06/12): a barra
                      agora tem um numero so, e ele nao pode nascer menor que o vizinho. */}
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="mr-1.5 font-medium text-muted-foreground">CMV Teórico</span>
                    <span className="text-foreground font-bold tabular-nums">
                      {(() => {
                        const precoVenda = Number(produto?.preco_venda) || 0
                        if (precoVenda <= 0) {
                          return <span className="text-muted-foreground/60">—</span>
                        }
                        const cmvPercentual = (custoTotalEstimado / precoVenda) * 100
                        return `${cmvPercentual.toFixed(1).replace('.', ',')}%`
                      })()}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ADD FORM:
              Container: background --card, border 1px solid --border, border-radius 12px, padding 20px, margin 20px, border-top 3px solid --primary.
              Form title "Adicionar Componente" (Producao) or "Adicionar Produto Componente" (Composto): font-weight 600, 0.9375rem, color --foreground, margin-bottom 16px.
              Fields grid: desktop — Select 40%, Quantidade 15%, Unidade 15%, Ordem 10%, Observacao 20%. Mobile — stack vertically with 12px gap.
              Each field: label 0.8125rem, font-weight 600, color --muted-foreground, margin-bottom 6px. Input height 40px, border-radius 8px, border 1px solid --border, font-size 0.875rem, padding 0 12px. Focus: border-color --primary, box-shadow 0 0 0 3px rgba(--primary, 0.15).
              "Adicionar" button: height 40px, padding 0 20px, border-radius 8px, background --primary, white text, font-weight 600, 0.875rem, plus icon 18px left with 8px gap. Hover slightly darker. Disabled opacity 0.5, cursor not-allowed. Desktop: align-self end, margin-top 24px. Mobile: full width.
          */}
          {canManage && (
            <div className="bg-card border border-border rounded-[12px] p-[20px] m-[20px] border-t-[3px] border-t-primary shadow-xs">
              <h3 className="font-semibold text-[0.9375rem] text-foreground mb-[16px]">
                {produto?.tipo === 'Producao'
                  ? 'Adicionar Componente'
                  : 'Adicionar Produto Componente'}
              </h3>

              <form onSubmit={handleAddSubmit} className="flex flex-col gap-[12px] md:gap-[16px]">
                {/* Desktop layout: Select 35%, Quantidade 20%, Unidade 15%, Observação 30%
                    Mobile layout: Combobox full-width, depois Quantidade e Unidade em grid 2 cols, depois Observação full-width */}
                <div className="flex flex-col md:flex-row md:items-end gap-3 md:gap-4">
                  {/* Combobox full width mobile / 35% desktop */}
                  <div className="w-full md:w-[35%] flex flex-col">
                    <label htmlFor="add-item-select" className="ft-field-label">
                      {produto?.tipo === 'Producao'
                        ? 'Componente (Insumo ou Preparado)'
                        : 'Produto Componente'}
                    </label>
                    {produto?.tipo === 'Producao'
                      ? (() => {
                          const selectedSku = skus.find((s) => s.id === selectedItemValue)
                          const selectedPrep = produtosPreparadosDisponiveis.find(
                            (p) => p.id === selectedItemValue,
                          )
                          const searchLower = comboboxSearch.trim().toLowerCase()
                          const filteredSkus = skus.filter((sku) => {
                            if (!searchLower) return true
                            const codigoMatch = String(sku.codigo || '')
                              .toLowerCase()
                              .includes(searchLower)
                            const itemMatch = String(sku.item || '')
                              .toLowerCase()
                              .includes(searchLower)
                            return codigoMatch || itemMatch
                          })

                          const filteredPreparados = produtosPreparadosDisponiveis.filter(
                            (prod) => {
                              if (!searchLower) return true
                              const codigoMatch = String(prod.codigo || '')
                                .toLowerCase()
                                .includes(searchLower)
                              const nomeMatch = String(prod.nome || '')
                                .toLowerCase()
                                .includes(searchLower)
                              return codigoMatch || nomeMatch
                            },
                          )

                          const hasResults =
                            filteredSkus.length > 0 || filteredPreparados.length > 0

                          let displayLabel = 'Selecione um insumo ou preparado'
                          if (selectedSku) {
                            displayLabel = `${selectedSku.codigo} — ${selectedSku.item}`
                          } else if (selectedPrep) {
                            displayLabel = `${selectedPrep.codigo} — ${selectedPrep.nome} (Preparado)`
                          } else if (selectedItemValue) {
                            displayLabel = selectedItemValue
                          }

                          return (
                            <Popover open={comboboxOpen} onOpenChange={setComboboxOpen}>
                              <PopoverTrigger asChild>
                                <button
                                  id="add-item-select"
                                  type="button"
                                  role="combobox"
                                  aria-expanded={comboboxOpen}
                                  aria-label="Selecionar componente"
                                  disabled={isSubmittingAdd}
                                  className={cn(
                                    'flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background text-left cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 transition-colors',
                                    !selectedItemValue &&
                                      'text-muted-foreground/45 dark:text-muted-foreground/40',
                                    isSubmittingAdd && 'opacity-50 cursor-not-allowed',
                                  )}
                                >
                                  {' '}
                                  <span className="truncate flex items-center gap-1.5">
                                    {selectedPrep && (
                                      <span className="inline-flex items-center rounded-full text-[0.625rem] font-semibold px-1.5 py-0.5 bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)] shrink-0">
                                        Preparado
                                      </span>
                                    )}
                                    <span className="truncate">{displayLabel}</span>
                                  </span>
                                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent
                                className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0 shadow-lg border border-border bg-popover z-[100]"
                                align="start"
                              >
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder="Buscar por código ou nome..."
                                    value={comboboxSearch}
                                    onValueChange={setComboboxSearch}
                                    className="h-10 text-sm placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                                  />
                                  <CommandList className="max-h-[300px] overflow-y-auto">
                                    {!hasResults ? (
                                      <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                                        Nenhum item encontrado.
                                      </CommandEmpty>
                                    ) : (
                                      <>
                                        {filteredPreparados.length > 0 && (
                                          <CommandGroup heading="Produtos Preparados">
                                            {filteredPreparados.map((prod) => {
                                              const isSelected = selectedItemValue === prod.id
                                              return (
                                                <CommandItem
                                                  key={`prod-${prod.id}`}
                                                  value={prod.id}
                                                  onSelect={() => {
                                                    setSelectedItemValue(prod.id)
                                                    setComboboxOpen(false)
                                                    setComboboxSearch('')
                                                  }}
                                                  className="flex items-center justify-between text-sm py-2 px-3 cursor-pointer"
                                                >
                                                  <div className="flex items-center gap-2 truncate">
                                                    <span className="inline-flex items-center rounded-full text-[0.625rem] font-semibold px-1.5 py-0.5 bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)] shrink-0">
                                                      Preparado
                                                    </span>
                                                    <span className="truncate">
                                                      {prod.codigo} — {prod.nome}
                                                    </span>
                                                  </div>
                                                  {isSelected && (
                                                    <Check className="ml-2 h-4 w-4 text-primary shrink-0" />
                                                  )}
                                                </CommandItem>
                                              )
                                            })}
                                          </CommandGroup>
                                        )}

                                        {filteredSkus.length > 0 && (
                                          <CommandGroup heading="Insumos (SKUs)">
                                            {filteredSkus.map((sku) => {
                                              const isSelected = selectedItemValue === sku.id
                                              return (
                                                <CommandItem
                                                  key={`sku-${sku.id}`}
                                                  value={sku.id}
                                                  onSelect={() => {
                                                    setSelectedItemValue(sku.id)
                                                    setComboboxOpen(false)
                                                    setComboboxSearch('')
                                                  }}
                                                  className="flex items-center justify-between text-sm py-2 px-3 cursor-pointer"
                                                >
                                                  <span className="truncate">
                                                    {sku.codigo} — {sku.item}
                                                  </span>
                                                  {isSelected && (
                                                    <Check className="ml-2 h-4 w-4 text-primary shrink-0" />
                                                  )}
                                                </CommandItem>
                                              )
                                            })}
                                          </CommandGroup>
                                        )}
                                      </>
                                    )}
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                          )
                        })()
                      : (() => {
                          const selectedProd = produtosDisponiveis.find(
                            (p) => p.id === selectedItemValue,
                          )
                          const searchLower = comboboxSearch.trim().toLowerCase()
                          const filteredProdutos = produtosDisponiveis.filter((prod) => {
                            if (!searchLower) return true
                            const codigoMatch = String(prod.codigo || '')
                              .toLowerCase()
                              .includes(searchLower)
                            const nomeMatch = String(prod.nome || '')
                              .toLowerCase()
                              .includes(searchLower)
                            return codigoMatch || nomeMatch
                          })

                          return (
                            <Popover open={comboboxOpen} onOpenChange={setComboboxOpen}>
                              <PopoverTrigger asChild>
                                <button
                                  id="add-item-select"
                                  type="button"
                                  role="combobox"
                                  aria-expanded={comboboxOpen}
                                  aria-label="Selecionar produto componente"
                                  disabled={isSubmittingAdd}
                                  className={cn(
                                    'flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background text-left cursor-pointer select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 transition-colors',
                                    !selectedItemValue &&
                                      'text-muted-foreground/45 dark:text-muted-foreground/40',
                                    isSubmittingAdd && 'opacity-50 cursor-not-allowed',
                                  )}
                                >
                                  {' '}
                                  <span className="truncate">
                                    {selectedProd
                                      ? `${selectedProd.codigo} — ${selectedProd.nome}`
                                      : selectedItemValue || undefined
                                        ? selectedItemValue
                                        : 'Selecione o produto componente'}
                                  </span>
                                  <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                                </button>
                              </PopoverTrigger>
                              <PopoverContent
                                className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0 shadow-lg border border-border bg-popover z-[100]"
                                align="start"
                              >
                                <Command shouldFilter={false}>
                                  <CommandInput
                                    placeholder="Buscar produto componente..."
                                    value={comboboxSearch}
                                    onValueChange={setComboboxSearch}
                                    className="h-10 text-sm placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                                  />
                                  <CommandList className="max-h-[300px] overflow-y-auto">
                                    {filteredProdutos.length === 0 ? (
                                      <CommandEmpty className="py-6 text-center text-sm text-muted-foreground">
                                        Nenhum produto encontrado.
                                      </CommandEmpty>
                                    ) : (
                                      <CommandGroup>
                                        {filteredProdutos.map((prodComp) => {
                                          const isSelected = selectedItemValue === prodComp.id
                                          return (
                                            <CommandItem
                                              key={prodComp.id}
                                              value={prodComp.id}
                                              onSelect={() => {
                                                setSelectedItemValue(prodComp.id)
                                                setComboboxOpen(false)
                                                setComboboxSearch('')
                                              }}
                                              className="flex items-center justify-between text-sm py-2 px-3 cursor-pointer"
                                            >
                                              <span className="truncate">
                                                {prodComp.codigo} — {prodComp.nome}
                                              </span>
                                              {isSelected && (
                                                <Check className="ml-2 h-4 w-4 text-primary shrink-0" />
                                              )}
                                            </CommandItem>
                                          )
                                        })}
                                      </CommandGroup>
                                    )}
                                  </CommandList>
                                </Command>
                              </PopoverContent>
                            </Popover>
                          )
                        })()}
                  </div>

                  {/* Quantidade e Unidade lado a lado em grid 2 cols no mobile, separadas no desktop */}
                  <div className="grid grid-cols-2 gap-3 md:contents w-full">
                    {/* Quantidade 20% */}
                    <div className="w-full md:w-[20%] flex flex-col">
                      <label htmlFor="add-quantidade" className="ft-field-label">
                        Quantidade <span className="text-red-500">*</span>
                      </label>
                      <Input
                        id="add-quantidade"
                        type="text"
                        inputMode="numeric"
                        placeholder="0,000"
                        value={addQuantidade}
                        onChange={(e) => {
                          const { formatted } = digitsToQuantity3Decimals(e.target.value)
                          setAddQuantidade(formatted)
                        }}
                        disabled={isSubmittingAdd}
                        required
                        className="w-full tabular-nums border border-input rounded-md h-10 focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                      />
                    </div>

                    {/* Unidade Herdada (Read-only Badge) 15% */}
                    <div className="w-full md:w-[15%] flex flex-col">
                      <label className="ft-field-label">Unidade</label>
                      <div className="h-10 min-h-[40px] flex items-center">
                        {currentAddUnit ? (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-semibold bg-primary/10 text-primary border border-primary/20">
                            {currentAddUnit}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-normal text-muted-foreground bg-muted border border-border">
                            Sem unidade
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Observacao 30% */}
                  <div className="w-full md:w-[30%] flex flex-col">
                    <label htmlFor="add-observacao" className="ft-field-label">
                      Observação
                    </label>
                    <Input
                      id="add-observacao"
                      type="text"
                      maxLength={200}
                      placeholder="Instruções ou detalhes..."
                      value={addObservacao}
                      onChange={(e) => setAddObservacao(e.target.value)}
                      disabled={isSubmittingAdd}
                      className="w-full border border-input rounded-md h-10 focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                    />
                  </div>
                </div>

                {/* Submit button: height 40px, padding 0 20px, border-radius 8px, background --primary, white text, font-weight 600, 0.875rem, plus icon 18px left with 8px gap. Hover slightly darker. Disabled opacity 0.5, cursor not-allowed. Desktop: align-self end, margin-top 24px. Mobile: full width. */}
                <div className="flex md:justify-end md:mt-[24px]">
                  <Button
                    type="submit"
                    variant="default"
                    size="lg"
                    disabled={isSubmittingAdd}
                    aria-label={
                      produto?.tipo === 'Producao'
                        ? 'Adicionar componente'
                        : 'Adicionar produto componente'
                    }
                    className="w-full md:w-auto min-h-[44px] h-11 px-5 rounded-[8px] font-semibold text-[0.875rem]"
                  >
                    {isSubmittingAdd ? (
                      <>
                        <Loader2 className="w-[18px] h-[18px] animate-spin" />
                        <span>Adicionando...</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-[18px] h-[18px]" />
                        <span>Adicionar</span>
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* EDIT MODAL:
          Overlay: rgba(0,0,0,0.5), backdrop-blur 4px, fade-in 200ms.
          Modal: max-width 480px, width 90% mobile. Background --card, border-radius 12px, box-shadow 0 20px 60px rgba(0,0,0,0.15). Scale-in 0.95→1, opacity 0→1, 200ms ease-out.
          Header: padding 20px 24px, border-bottom 1px solid --border. Title "Editar Componente" font-weight 700, 1.125rem. Close X 20px top-right, color --muted-foreground, hover --foreground.
          Body: padding 24px, fields same as add form. Read-only fields (component name, item_tipo): background --muted at 20% opacity, color --muted-foreground, cursor default, no focus styles, dashed border.
          Footer: padding 20px 24px, border-top 1px solid --border, flex row justify-end, gap 12px. "Cancelar" height 40px, padding 0 16px, border 1px solid --border, transparent background, color --foreground, border-radius 8px, font-weight 500. "Salvar" height 40px, padding 0 20px, background --primary, white, border-radius 8px, font-weight 600.
      */}
      <Dialog open={isEditModalOpen} onOpenChange={setIsEditModalOpen}>
        {/* [&>button]:hidden: esconde o X embutido do DialogContent (shadcn) — o header já tem seu próprio X único */}
        <DialogContent className="max-w-[600px] w-[94%] max-h-[90vh] bg-card rounded-[12px] border border-border p-0 shadow-[0_20px_60px_rgba(0,0,0,0.15)] overflow-hidden flex flex-col duration-200 [&>button]:hidden">
          {/* Header: padding 20px 24px, border-bottom 1px solid --border */}
          <div className="p-[20px_24px] border-b border-border flex items-center justify-between shrink-0">
            <DialogHeader className="p-0 text-left space-y-0">
              <DialogTitle className="font-bold text-[1.125rem] text-foreground">
                Editar Componente
              </DialogTitle>
              <DialogDescription className="sr-only">
                Edite a quantidade, unidade e detalhes do componente da ficha técnica.
              </DialogDescription>
            </DialogHeader>
            <button
              type="button"
              onClick={() => setIsEditModalOpen(false)}
              aria-label="Fechar modal de edição"
              className="min-w-[44px] min-h-[44px] w-11 h-11 inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors p-1 rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              <X className="w-[20px] h-[20px]" />
            </button>
          </div>

          {/* Body: padding 24px */}
          {selectedComponenteToEdit && (
            <form onSubmit={handleEditSubmit} className="flex flex-col flex-1 overflow-hidden">
              {/* ------------------------------------------------------------------
                  MODAL "EDITAR COMPONENTE" — reformulado (Fabio, 05/12/2026)
                  Antes: 6 blocos empilhados de largura e altura iguais, 4 deles
                  so-leitura vestidos de input. Com sub-lista o conteudo ia a
                  746px numa janela de 382px e os 2 campos editaveis ficavam
                  364px abaixo da dobra.
                  Agora, tres zonas: (1) identidade em faixa cinza; (2) so o
                  que se edita, lado a lado, no topo; (3) composicao em
                  sanfona ABERTA por padrao — o dono quer conferir os itens
                  do preparado de relance.
                  ------------------------------------------------------------------ */}

              {/* ZONA 1 — identidade: o que o componente E (so leitura) */}
              <div className="bg-muted/60 border-b border-border px-[20px] py-[11px] flex items-center justify-between gap-[18px] shrink-0">
                <div className="min-w-0">
                  <div className="text-[8.5px] font-bold uppercase tracking-[0.09em] text-muted-foreground mb-[2px]">
                    Componente
                  </div>
                  <div className="flex items-center gap-[7px] min-w-0">
                    <span
                      className="text-[14px] font-semibold text-foreground truncate"
                      title={getComponenteNome(selectedComponenteToEdit)}
                    >
                      {getComponenteNome(selectedComponenteToEdit)}
                    </span>
                    <span className="inline-flex shrink-0 items-center rounded-[4px] border border-border bg-card px-[6px] py-[2px] text-[10px] font-semibold text-muted-foreground">
                      {selectedComponenteToEdit.item_tipo === 'sku'
                        ? `INSUMO · SKU ${getComponenteCodigo(selectedComponenteToEdit)}`
                        : `PRODUTO ${getComponenteCodigo(selectedComponenteToEdit)}`}
                    </span>
                  </div>
                </div>
                {produto?.tipo === 'Producao' &&
                  (() => {
                    const { custoBruto, fatorCorrecao, custoLiquido } =
                      getComponenteCustoInfo(selectedComponenteToEdit)
                    if (!custoBruto && !custoLiquido) return null
                    const temFC = fatorCorrecao > 0 && fatorCorrecao < 100
                    return (
                      <div className="text-right shrink-0">
                        <div className="text-[8.5px] font-bold uppercase tracking-[0.09em] text-muted-foreground mb-[2px]">
                          Custo unitário
                        </div>
                        <div className="text-[13px] font-semibold text-foreground tabular-nums whitespace-nowrap">
                          {temFC ? (
                            <>
                              <span className="font-normal text-muted-foreground">
                                R$ {formatCurrency(custoBruto)}
                              </span>
                              <span className="mx-[5px] font-normal text-muted-foreground">→</span>
                              R$ {formatCurrency(custoLiquido)}
                              <span className="ml-[6px] rounded-full bg-[#DCFCE7] px-[6px] py-[1px] text-[10px] font-bold text-[#166534] dark:bg-[rgba(22,101,52,0.25)] dark:text-[#86EFAC]">
                                FC {fatorCorrecao}%
                              </span>
                            </>
                          ) : (
                            <>
                              R$ {formatCurrency(custoLiquido)}
                              <span className="font-normal text-muted-foreground"> · sem FC</span>
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })()}
              </div>

              {/* Corpo: flex-col sem rolagem geral — cada area cuida do seu excesso */}
              <div className="px-[20px] pt-[15px] pb-[16px] overflow-y-auto flex-1">
                {/* ZONA 2 — o que se edita, no topo, lado a lado */}
                <div className="grid grid-cols-2 gap-[13px]">
                  <div className="flex flex-col gap-[4px]">
                    <label htmlFor="edit-quantidade" className="ft-field-label">
                      Quantidade <span className="text-red-500">*</span>
                    </label>
                    <div className="flex h-11 items-center rounded-md border border-input bg-card px-[11px] focus-within:ring-2 focus-within:ring-ring">
                      <Input
                        id="edit-quantidade"
                        type="text"
                        inputMode="numeric"
                        placeholder="0,000"
                        value={editQuantidade}
                        onChange={(e) => {
                          const { formatted } = digitsToQuantity3Decimals(e.target.value)
                          setEditQuantidade(formatted)
                        }}
                        disabled={isSubmittingEdit}
                        required
                        className="h-full flex-1 border-0 bg-transparent p-0 text-[15px] font-semibold tabular-nums shadow-none focus-visible:ring-0"
                      />
                      <span className="ml-[7px] shrink-0 rounded-[4px] bg-muted px-[6px] py-[2px] text-[10px] font-bold uppercase tracking-[0.05em] text-muted-foreground">
                        {(() => {
                          const unidade = resolveUnidade(
                            getInheritedUnit(
                              selectedComponenteToEdit.item_tipo,
                              selectedComponenteToEdit.item_tipo === 'sku'
                                ? selectedComponenteToEdit.sku_id
                                : selectedComponenteToEdit.produto_componente_id,
                            ) || selectedComponenteToEdit.unidade,
                          )
                          return unidade || 'sem un.'
                        })()}
                      </span>
                    </div>
                  </div>

                  {/* Impacto: o numero que a tabela ja calcula mas o modal escondia */}
                  <div className="flex flex-col gap-[4px]">
                    <span className="ft-field-label">Participação na ficha</span>
                    <div className="flex h-11 items-center justify-between gap-[7px] rounded-md border border-border bg-muted px-[11px]">
                      <span className="text-[8.5px] font-bold uppercase leading-[1.2] tracking-[0.07em] text-muted-foreground">
                        Custo
                        <br />
                        aqui
                      </span>
                      {(() => {
                        const qtd = parseQuantity3Decimals(editQuantidade)
                        const { custoLiquido } = getComponenteCustoInfo(selectedComponenteToEdit)
                        const custoLinha = custoLiquido * qtd
                        if (!custoLiquido || !custoLinha) {
                          return <span className="text-[13px] text-muted-foreground">—</span>
                        }
                        const pct =
                          custoTotalEstimado > 0 ? (custoLinha / custoTotalEstimado) * 100 : 0
                        return (
                          <span className="flex items-baseline gap-[6px]">
                            <span className="text-[14.5px] font-bold tabular-nums text-foreground">
                              R$ {formatCurrency(custoLinha)}
                            </span>
                            {pct > 0 && (
                              <span className="rounded-[4px] border border-border bg-card px-[5px] py-[1px] text-[10px] font-bold tabular-nums text-muted-foreground">
                                {pct.toFixed(1).replace('.', ',')}%
                              </span>
                            )}
                          </span>
                        )
                      })()}
                    </div>
                  </div>
                </div>
                {/* ZONA 3 — composicao do preparado, sanfona ABERTA */}
                {subComponentesDoItemEmEdicao.length > 0 &&
                  (() => {
                    const linhas = subComponentesDoItemEmEdicao.map((sub) => {
                      const qtd = Number(sub.quantidade) || 0
                      const info = getComponenteCustoInfo(sub)
                      return {
                        id: sub.id,
                        nome: getComponenteNome(sub),
                        unidade:
                          getInheritedUnit(
                            sub.item_tipo,
                            sub.item_tipo === 'sku' ? sub.sku_id : sub.produto_componente_id,
                          ) ||
                          sub.unidade ||
                          '',
                        qtd,
                        unitario: info.custoLiquido,
                        naLinha: info.custoLiquido * qtd,
                      }
                    })
                    const totalComposicao = linhas.reduce((acc, l) => acc + l.naLinha, 0)
                    const { custoLiquido: custoUnitKit } =
                      getComponenteCustoInfo(selectedComponenteToEdit)
                    const divergencia = Math.abs(totalComposicao - custoUnitKit)
                    return (
                      <details
                        open
                        className="mt-[13px] overflow-hidden rounded-md border border-border"
                      >
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-[10px] border-b border-border bg-muted px-[11px] py-[9px] text-[11px] [&::-webkit-details-marker]:hidden">
                          <span className="flex items-center gap-[7px] font-semibold text-foreground">
                            <span className="text-[8px] text-muted-foreground">▼</span>
                            Composição do preparado
                          </span>
                          <span className="tabular-nums text-[10.5px] text-muted-foreground">
                            {linhas.length} {linhas.length === 1 ? 'item' : 'itens'} · R${' '}
                            {formatCurrency(totalComposicao)}
                          </span>
                        </summary>
                        <table className="grafite-head w-full text-[11.5px]">
                          <thead>
                            <tr className="border-b">
                              <th className="px-[8px] text-left font-medium">Item</th>
                              <th className="px-[8px] text-right font-medium whitespace-nowrap">
                                Qtd
                              </th>
                              <th className="px-[8px] text-right font-medium whitespace-nowrap">
                                $ Insumo
                              </th>
                              <th className="px-[8px] text-right font-medium whitespace-nowrap">
                                $ Proporcional
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {linhas.map((l) => (
                              <tr key={l.id} className="border-b border-border/60 last:border-0">
                                <td
                                  className="max-w-0 truncate px-[8px] text-foreground"
                                  title={l.nome}
                                >
                                  {l.nome}
                                </td>
                                <td className="whitespace-nowrap px-[8px] text-right tabular-nums text-muted-foreground">
                                  {formatQuantity3Decimals(l.qtd)}
                                  {l.unidade ? ` ${l.unidade}` : ''}
                                </td>
                                <td className="whitespace-nowrap px-[8px] text-right tabular-nums text-muted-foreground">
                                  {l.unitario ? `R$ ${formatCurrency(l.unitario)}` : '—'}
                                </td>
                                <td className="whitespace-nowrap px-[8px] text-right tabular-nums text-foreground">
                                  {l.naLinha ? `R$ ${formatCurrency(l.naLinha)}` : '—'}
                                </td>
                              </tr>
                            ))}
                            <tr className="bg-muted font-semibold">
                              <td className="px-[8px] text-foreground">Total do preparado</td>
                              <td />
                              <td />
                              <td className="whitespace-nowrap px-[8px] text-right tabular-nums text-foreground">
                                R$ {formatCurrency(totalComposicao)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                        {divergencia >= 0.01 && (
                          <div className="border-t border-border bg-amber-50 px-[11px] py-[7px] text-[10.5px] leading-[1.4] text-amber-800 dark:bg-[rgba(146,64,14,0.15)] dark:text-amber-300">
                            A soma dos itens (R$ {formatCurrency(totalComposicao)}) difere do custo
                            do preparado (R$ {formatCurrency(custoUnitKit)}). Há item sem custo
                            carregado na composição.
                          </div>
                        )}
                      </details>
                    )
                  })()}
                {/* Observacao */}
                <div className="mt-[13px] flex flex-col gap-[4px]">
                  <label htmlFor="edit-observacao" className="ft-field-label">
                    Observação
                  </label>
                  <Textarea
                    id="edit-observacao"
                    rows={2}
                    maxLength={200}
                    value={editObservacao}
                    onChange={(e) => setEditObservacao(e.target.value)}
                    disabled={isSubmittingEdit}
                    placeholder="Instruções ou detalhes..."
                    className="min-h-[56px] py-[8px] text-[12.5px] border border-input rounded-md focus-visible:ring-2 focus-visible:ring-ring placeholder:text-muted-foreground/45"
                  />
                  <div className="flex items-center justify-between gap-[10px]">
                    <span className="text-[9.5px] text-muted-foreground">
                      Vale só para este componente, não para a ficha.
                    </span>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      {editObservacao.length} / 200
                    </span>
                  </div>
                </div>
              </div>

              {/* Footer: padding 20px 24px, border-top 1px solid --border, flex row justify-end, gap 12px. "Cancelar" height 40px, padding 0 16px, border 1px solid --border, transparent background, color --foreground, border-radius 8px, font-weight 500. "Salvar" height 40px, padding 0 20px, background --primary, white, border-radius 8px, font-weight 600. */}
              <div className="p-[20px_24px] border-t border-border flex flex-row justify-end gap-[12px] bg-card shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  disabled={isSubmittingEdit}
                  aria-label="Cancelar edição"
                  className="min-h-[44px] h-11 px-[16px] border border-border bg-transparent text-foreground rounded-[8px] font-medium text-[0.875rem] hover:bg-accent disabled:opacity-50 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEdit}
                  aria-label="Salvar alterações"
                  className="min-h-[44px] h-11 px-[20px] bg-primary text-primary-foreground rounded-[8px] font-semibold text-[0.875rem] inline-flex items-center gap-2 hover:opacity-90 active:scale-[0.99] disabled:opacity-50 transition-all focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                >
                  {isSubmittingEdit ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    'Salvar'
                  )}
                </button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* DIÁLOGO DE CONFIRMAÇÃO DE EXCLUSÃO */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="max-w-[480px] w-[90%] bg-card rounded-[12px] border border-border p-[24px] shadow-[0_20px_60px_rgba(0,0,0,0.15)]">
          <AlertDialogHeader className="text-left space-y-2">
            <AlertDialogTitle className="font-bold text-[1.125rem] text-foreground">
              Remover Componente
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[0.875rem] text-muted-foreground">
              Tem certeza que deseja remover este componente da ficha técnica? Esta ação não pode
              ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex flex-row justify-end gap-[12px] mt-6">
            <AlertDialogCancel
              disabled={isSubmittingDelete}
              aria-label="Cancelar exclusão"
              className="min-h-[44px] h-11 px-[16px] border border-border bg-transparent text-foreground rounded-[8px] font-medium text-[0.875rem] hover:bg-accent transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                handleConfirmDelete()
              }}
              disabled={isSubmittingDelete}
              aria-label="Confirmar exclusão de componente"
              className="min-h-[44px] h-11 px-[20px] bg-destructive text-destructive-foreground hover:bg-destructive/90 rounded-[8px] font-semibold text-[0.875rem] inline-flex items-center justify-center gap-2 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              {isSubmittingDelete ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Removendo...</span>
                </>
              ) : (
                'Sim, remover'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}
