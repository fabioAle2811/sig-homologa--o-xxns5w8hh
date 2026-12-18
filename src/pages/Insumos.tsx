import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Search,
  ArrowUpDown,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
  Package,
  RefreshCw,
  Loader2,
  Download,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Check,
  Minus,
  Link2,
  Columns,
  Lock,
  FilterX,
  Plus,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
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
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover'
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useToast } from '@/hooks/use-toast'
import { useSkus } from '@/hooks/use-skus'
import { useDebounce } from '@/hooks/use-debounce'
import { fetchFornecedores } from '@/services/fornecedores'
import { fetchNaturezas } from '@/services/naturezas'
import { fetchSubNaturezas } from '@/services/sub-naturezas'
import { fetchFiliais } from '@/services/filiais'
import { fetchGruposInsumos } from '@/services/grupos'
import { fetchSubgruposCadastros } from '@/services/subgrupos-cadastros'
import { fetchMarcas } from '@/services/marcas'
import { bulkUpdateSkus } from '@/services/skus'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import pb from '@/lib/pocketbase/client'
import type {
  SKU,
  Fornecedor,
  Natureza,
  SubNatureza,
  Destino,
  Filial,
  Grupo,
} from '@/types/inventory'
import type {
  Natureza as NaturezaCad,
  SubNatureza as SubNaturezaCad,
  SubgrupoCadastros,
  Marca as MarcaCad,
} from '@/types/cadastros'

/* ----------------------------- constants ----------------------------- */

const NATUREZAS: Natureza[] = ['Insumo', 'Produção', 'Venda']
// Sub-naturezas: a grade lê o cadastro `sub_naturezas` (18/12/2026); as listas fixas saíram.
const DESTINOS: Destino[] = ['Santo Disco', 'Spazio Santo Disco', 'Ambas', 'BSide']
const PAGE_SIZES = [50, 100, 150]

type SortField = keyof SKU
type SortOrder = 'asc' | 'desc'

const NATUREZA_FILTERS = ['Todos', ...NATUREZAS] as const
const DESTINO_FILTERS = ['Todos', ...DESTINOS] as const
const ATIVO_FILTERS = ['Todos', 'Ativos', 'Inativos'] as const

/**
 * Sub-natureza options conditional on the selected Natureza.
 * Used by both the toolbar filter, the inline table cell and the create form.
 */
const SUB_NATUREZA_OPTIONS: Record<Natureza, SubNatureza[]> = {
  Insumo: ['Matéria-prima', 'Consumo interno', 'Intermediário'],
  Produção: ['Intermediário', 'Acabado'],
  Venda: ['Revenda', 'Produzido'],
}

/** Resolve a natureza label from a SKU, using expand, legacy string, or local cache lookup by ID. */
function naturezaLabel(sku: SKU, naturezaIdToName?: Map<string, string>): string {
  const nat = sku.natureza as unknown as string | undefined
  if (!nat) return ''
  // legacy text value
  if (nat === 'Insumo' || nat === 'Produção' || nat === 'Venda') return nat
  // relation id — first check expanded record, fallback to cache
  if (sku.expand?.natureza?.nome) return sku.expand.natureza.nome
  if (naturezaIdToName?.has(nat)) return naturezaIdToName.get(nat)!
  return ''
}

/** Resolve a sub-natureza label from a SKU (expand, legacy string, or local cache lookup by ID). */
function subNaturezaLabel(sku: SKU, subNaturezaIdToName?: Map<string, string>): string {
  const sn = sku.sub_natureza as unknown as string | undefined
  if (!sn) return ''
  const known: SubNatureza[] = [
    'Matéria-prima',
    'Consumo interno',
    'Intermediário',
    'Acabado',
    'Revenda',
    'Produzido',
  ]
  if (known.includes(sn as SubNatureza)) return sn
  if (sku.expand?.sub_natureza?.nome) return sku.expand.sub_natureza.nome
  if (subNaturezaIdToName?.has(sn)) return subNaturezaIdToName.get(sn)!
  return ''
}

/** Resolve a marca label from a SKU (expand, or local cache lookup by ID). */
function marcaLabel(sku: SKU, marcaIdToName?: Map<string, string>): string {
  const mc = sku.marca as unknown as string | undefined
  if (!mc) return ''
  if (sku.expand?.marca?.nome) return sku.expand.marca.nome
  if (marcaIdToName?.has(mc)) return marcaIdToName.get(mc)!
  return mc
}

function subNaturezaOptionsFor(natureza: string | null | undefined): SubNatureza[] {
  if (!natureza || natureza === 'Todos') return []
  return SUB_NATUREZA_OPTIONS[natureza as Natureza] || []
}

/* campos editáveis em massa (exclui campos únicos como Código e Item) */
const BULK_FIELDS = [
  { value: 'natureza', label: 'Natureza' },
  { value: 'sub_natureza', label: 'Sub-natureza' },
  { value: 'destino', label: 'Filial' },
  // grupo saiu da edição em massa (18/12/2026): vem da conta N3 do Plano (hook derivado_do_plano.js)
  { value: 'marca', label: 'Marca' },
  { value: 'ativo', label: 'Ativo' },
  // conta_estoque saiu da edição em massa (16/12/2026): Controla Estoque é definido no Plano de Contas
  { value: 'fornecedor', label: 'Fornecedor' },
] as const

/* Natureza badge colors keyed by label */
const NATUREZA_STYLE: Record<Natureza, { bg: string; text: string; border: string }> = {
  Insumo: {
    bg: 'hsl(152 62% 38% / 0.15)',
    text: 'hsl(152 62% 20%)',
    border: '1px solid hsl(152 62% 38% / 0.30)',
  },
  Produção: {
    bg: 'hsl(270 70% 55% / 0.15)',
    text: 'hsl(270 70% 30%)',
    border: '1px solid hsl(270 70% 55% / 0.30)',
  },
  Venda: {
    bg: 'hsl(215 90% 50% / 0.15)',
    text: 'hsl(215 90% 25%)',
    border: '1px solid hsl(215 90% 50% / 0.30)',
  },
}

/* Destino badge colors keyed by label or common ID */
const DESTINO_STYLE: Record<string, { bg: string; text: string; border: string }> = {
  'Santo Disco': {
    bg: 'hsl(152 62% 38% / 0.10)',
    text: 'hsl(152 62% 20%)',
    border: '1px solid hsl(152 62% 38% / 0.20)',
  },
  'Spazio Santo Disco': {
    bg: 'hsl(280 60% 50% / 0.10)',
    text: 'hsl(280 60% 25%)',
    border: '1px solid hsl(280 60% 50% / 0.20)',
  },
  Ambas: {
    bg: 'hsl(215 16% 47% / 0.10)',
    text: 'hsl(215 20% 25%)',
    border: '1px solid hsl(215 16% 47% / 0.20)',
  },
  BSide: {
    bg: 'hsl(35 90% 50% / 0.10)',
    text: 'hsl(35 90% 25%)',
    border: '1px solid hsl(35 90% 50% / 0.20)',
  },
}
const BADGE_BADGE_CLASS =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold leading-none'

/* Sub-natureza badge colors keyed by label */
const SUB_NATUREZA_STYLE: Record<SubNatureza, { bg: string; text: string; border: string }> = {
  'Matéria-prima': {
    bg: 'hsl(152 62% 38% / 0.08)',
    text: 'hsl(152 62% 25%)',
    border: '1px solid hsl(152 62% 38% / 0.15)',
  },
  'Consumo interno': {
    bg: 'hsl(35 90% 50% / 0.08)',
    text: 'hsl(35 90% 25%)',
    border: '1px solid hsl(35 90% 50% / 0.15)',
  },
  Intermediário: {
    bg: 'hsl(270 70% 55% / 0.08)',
    text: 'hsl(270 70% 30%)',
    border: '1px solid hsl(270 70% 55% / 0.15)',
  },
  Acabado: {
    bg: 'hsl(270 70% 55% / 0.12)',
    text: 'hsl(270 70% 25%)',
    border: '1px solid hsl(270 70% 55% / 0.20)',
  },
  Revenda: {
    bg: 'hsl(215 90% 50% / 0.08)',
    text: 'hsl(215 90% 25%)',
    border: '1px solid hsl(215 90% 50% / 0.15)',
  },
  Produzido: {
    bg: 'hsl(215 90% 50% / 0.12)',
    text: 'hsl(215 90% 25%)',
    border: '1px solid hsl(215 90% 50% / 0.20)',
  },
}

const SUB_NATUREZA_BADGE_CLASS =
  'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[2px] text-[11px] font-semibold leading-none'

/* styled toast helper: success / error variants with icon + brand colors */
type ToastKind = 'success' | 'error'

function styledToast(
  toastFn: ReturnType<typeof useToast>['toast'],
  kind: ToastKind,
  title: string,
) {
  const isError = kind === 'error'
  const icon = isError ? (
    <AlertCircle className="w-4 h-4 shrink-0" />
  ) : (
    <CheckCircle2 className="w-4 h-4 shrink-0" />
  )
  toastFn({
    title: (
      <span className="flex items-center gap-2 text-white text-sm font-medium">
        {icon}
        {title}
      </span>
    ),
    className:
      'insumos-toast-in border-0 rounded-lg px-4 py-3 text-sm shadow-[0_4px_12px_rgba(0,0,0,0.15)] ' +
      (isError ? 'bg-[hsl(0_84%_60%)] text-white' : 'bg-[hsl(152_62%_38%)] text-white'),
    variant: isError ? 'destructive' : 'default',
  } as unknown as Parameters<typeof toastFn>[0])
}

/* CSV export columns in the exact order required by the task */
const CSV_COLUMNS: { key: keyof SKU; label: string }[] = [
  { key: 'codigo', label: 'codigo' },
  { key: 'item', label: 'item' },
  { key: 'grupo', label: 'grupo' },
  { key: 'subgrupo', label: 'subgrupo' },
  { key: 'natureza', label: 'natureza' },
  { key: 'sub_natureza', label: 'sub_natureza' },
  { key: 'unidade_compra', label: 'unidade_compra' },
  { key: 'unidade_consumo', label: 'unidade_consumo' },
  { key: 'unidade_contagem', label: 'unidade_contagem' },
  { key: 'fator_conversao_compra', label: 'fator_conversao_compra' },
  { key: 'fator_correcao', label: 'fator_correcao' },
  { key: 'fator_conversao_estoque', label: 'fator_conversao_estoque' },
  { key: 'fator_transformacao', label: 'fator_transformacao' },
  { key: 'estoque_atual', label: 'estoque_atual' },
  { key: 'estoque_minimo', label: 'estoque_minimo' },
  { key: 'custo', label: 'custo' },
  { key: 'destino', label: 'Classificação' },
  { key: 'marca', label: 'marca' },
  { key: 'item_pai', label: 'item_pai' },
  { key: 'fator_derivacao', label: 'fator_derivacao' },
  { key: 'ativo', label: 'ativo' },
]

/* table column config (desktop) */
interface ColumnDef {
  field: SortField
  label: string
  tooltip?: string
  numeric?: boolean
  width?: string
}

const COLUMNS: ColumnDef[] = [
  { field: 'codigo', label: 'Código', width: 'min-w-[70px]' },
  { field: 'item', label: 'Item', width: 'min-w-[180px]' },
  { field: 'grupo', label: 'Grupo', width: 'min-w-[130px]' },
  { field: 'subgrupo', label: 'Subgrupo', width: 'min-w-[110px]' },
  { field: 'natureza', label: 'Natureza', width: 'min-w-[100px]' },
  { field: 'sub_natureza', label: 'Sub-natureza', width: 'min-w-[115px]' },
  { field: 'unidade_compra', label: 'Unid. Compra', width: 'min-w-[95px]' },
  { field: 'unidade_consumo', label: 'Unid. Consumo', width: 'min-w-[95px]' },
  { field: 'unidade_contagem', label: 'Unid. Contagem', width: 'min-w-[95px]' },
  {
    field: 'fator_conversao_compra',
    label: 'FC Compras',
    // E3 (Fábio, 17/11/2026): o FCCE é só informativo — não converte nem calcula.
    tooltip:
      'Fator de conversão informativo (ex.: 1 Unid = 5 KG). Não altera quantidade, custo nem estoque.',
    numeric: true,
    width: 'min-w-[95px]',
  },
  { field: 'fator_correcao', label: 'FC Perda', numeric: true, width: 'min-w-[80px]' },
  {
    field: 'fator_conversao_estoque',
    label: 'FC Contagem',
    numeric: true,
    width: 'min-w-[104px]',
  },
  { field: 'fator_transformacao', label: 'FC Ganho', numeric: true, width: 'min-w-[80px]' },
  {
    field: 'estoque_atual',
    label: 'Estoque',
    tooltip: 'Estoque atual',
    numeric: true,
    width: 'min-w-[70px]',
  },
  {
    field: 'estoque_minimo',
    label: 'Mínimo',
    tooltip: 'Estoque mínimo',
    numeric: true,
    width: 'min-w-[70px]',
  },
  {
    field: 'custo',
    label: 'Custo médio',
    tooltip: 'Custo médio de 4 meses',
    numeric: true,
    width: 'min-w-[105px]',
  },
  { field: 'destino', label: 'Classificação', width: 'min-w-[120px]' },
  { field: 'marca', label: 'Marca', width: 'min-w-[90px]' },
  { field: 'item_pai', label: 'Item Pai', width: 'min-w-[130px]' },
  { field: 'fator_derivacao', label: 'Qtd. Receitas', numeric: true, width: 'min-w-[95px]' },
  { field: 'fornecedor', label: 'Fornecedor', width: 'min-w-[110px]' },
  { field: 'ativo', label: 'Ativo', width: 'min-w-[70px]' },
  { field: 'conta_estoque', label: 'Conta Estoque', width: 'min-w-[95px]' },
]

/**
 * Default visibility configuration for columns in Gestão de Itens (/insumos).
 * Columns default hidden per requirements:
 * "Subgrupo" (subgrupo), "Unid Compra" (unidade_compra), "Unid Consumo" (unidade_consumo), "Unid Contagem" (unidade_contagem),
 * "FC Compras e Estoque" (fator_conversao_compra), "FC Perda" (fator_correcao),
 * "FC Contagem" (fator_conversao_estoque), "FC Ganho" (fator_transformacao),
 * "Classificação" (destino), "Marca" (marca), "Item Pai" (item_pai), "Qtd Receitas" (fator_derivacao) and "Fornecedor" (fornecedor).
 */
const STORAGE_KEY_VISIBLE_COLUMNS = 'insumos_visible_columns_v2'

const DEFAULT_VISIBLE_COLUMNS: Record<SortField, boolean> = {
  codigo: true,
  item: true,
  grupo: true,
  subgrupo: false,
  natureza: true,
  sub_natureza: true,
  unidade_compra: false,
  unidade_consumo: false,
  unidade_contagem: false,
  fator_conversao_compra: false,
  fator_correcao: false,
  fator_conversao_estoque: false,
  fator_transformacao: false,
  estoque_atual: true,
  estoque_minimo: true,
  custo: true,
  destino: false,
  marca: false,
  item_pai: false,
  fator_derivacao: false,
  fornecedor: false,
  ativo: true,
  conta_estoque: true,
}

/* ------------------------------ helpers ------------------------------ */

function formatBRL(value: number): string {
  if (value === null || value === undefined || isNaN(value)) return 'R$ 0,00'
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value)
}

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return ''
  const str = Array.isArray(value) ? value.join(';') : String(value)
  if (/[",;\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadCSV(
  rows: SKU[],
  filename: string,
  items: SKU[],
  lookups?: {
    naturezaIdToName?: Map<string, string>
    subNaturezaIdToName?: Map<string, string>
    marcaIdToName?: Map<string, string>
    filialIdToName?: Map<string, string>
  },
) {
  // build a quick id -> codigo lookup for exporting item_pai as the parent's codigo
  const codigoById = new Map<string, number>()
  for (const it of items) codigoById.set(it.id, it.codigo)

  const header = CSV_COLUMNS.map((c) => c.label).join(',')
  const body = rows
    .map((row) =>
      CSV_COLUMNS.map((c) => {
        let raw: unknown
        if (c.key === 'item_pai') {
          raw = row.item_pai ? (codigoById.get(row.item_pai) ?? '') : ''
        } else if (c.key === 'natureza') {
          raw = naturezaLabel(row, lookups?.naturezaIdToName)
        } else if (c.key === 'sub_natureza') {
          raw = subNaturezaLabel(row, lookups?.subNaturezaIdToName)
        } else if (c.key === 'marca') {
          raw = marcaLabel(row, lookups?.marcaIdToName)
        } else if (c.key === 'destino') {
          raw = destinoNames(row.destino, lookups?.filialIdToName)
        } else {
          raw = row[c.key]
        }
        return csvEscape(raw)
      }).join(','),
    )
    .join('\n')
  const csv = `${header}\n${body}`
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
function isEmptyValue(value: unknown): boolean {
  return value === null || value === undefined || value === '' || value === '—'
}

/* ------------------------ editable cell types ------------------------ */

type EditState = { id: string; field: keyof SKU } | null

/* ============================ main page ============================== */

export default function Insumos() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { items, parentMap, parentOptions, total, loading, error, refetch, updateItem } = useSkus()

  // fornecedores, filiais, grupos & subgrupos lookups
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([])
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [subgruposCad, setSubgruposCad] = useState<SubgrupoCadastros[]>([])
  // naturezas / sub_naturezas / marcas lookups
  const [naturezasCad, setNaturezasCad] = useState<NaturezaCad[]>([])
  const [subNaturezasCad, setSubNaturezasCad] = useState<SubNaturezaCad[]>([])
  const [marcasCad, setMarcasCad] = useState<MarcaCad[]>([])

  useEffect(() => {
    document.title = 'Gestão de Insumos'
  }, [])

  useEffect(() => {
    let cancelled = false
    Promise.all([
      fetchFornecedores(),
      fetchFiliais(),
      fetchNaturezas(),
      fetchSubNaturezas(),
      fetchGruposInsumos(),
      fetchSubgruposCadastros(),
      fetchMarcas(),
    ])
      .then(([f, fil, nat, snat, , subgrps, mrcs]) => {
        if (cancelled) return
        setFornecedores(f)
        setFiliais(fil)
        setNaturezasCad(nat)
        setSubNaturezasCad(snat)
        setSubgruposCad(subgrps)
        setMarcasCad(mrcs)
      })
      .catch((e) => console.error('Error fetching lookups', e))
    return () => {
      cancelled = true
    }
  }, [])

  // name → record lookups
  const naturezasById = useMemo(() => {
    const m = new Map<string, NaturezaCad>()
    for (const n of naturezasCad) m.set(n.nome, n)
    return m
  }, [naturezasCad])
  const subNaturezasByName = useMemo(() => {
    const m = new Map<string, SubNaturezaCad>()
    for (const s of subNaturezasCad) m.set(s.nome, s)
    return m
  }, [subNaturezasCad])
  const marcasByName = useMemo(() => {
    const m = new Map<string, { id: string; nome: string }>()
    for (const mc of marcasCad) m.set(mc.nome, mc)
    return m
  }, [marcasCad])
  // id → name for relation lookups when realtime update brings only relation IDs without expand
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
  /**
   * SUB-NATUREZA PELO CADASTRO (Fabio, 18/12/2026).
   * A grade usava uma lista fixa de 6 nomes, sem filtrar pela natureza do item: nao
   * conhecia 'Embalagem' e oferecia 'Acabado'/'Revenda' para Insumo. Agora celula,
   * filtro e edicao em massa usam a colecao `sub_naturezas` (ativas), filtrada pela
   * natureza — mesma regua da ficha do insumo.
   */
  const subNaturezasPorNatureza = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const s of subNaturezasCad) {
      if (s.ativo === false) continue
      const nat = naturezaIdToName.get(s.natureza_id) || ''
      if (!nat) continue
      const lista = m.get(nat) || []
      lista.push(s.nome)
      m.set(nat, lista)
    }
    return m
  }, [subNaturezasCad, naturezaIdToName])
  const subNaturezasAtivas = useMemo(
    () => subNaturezasCad.filter((s) => s.ativo !== false),
    [subNaturezasCad],
  )
  const marcaIdToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const mc of marcasCad) m.set(mc.id, mc.nome)
    return m
  }, [marcasCad])
  const filialIdToName = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of filiais) m.set(f.id, f.nome)
    return m
  }, [filiais])

  /* ----- search params from URL ----- */
  const [searchParams] = useSearchParams()

  /* ----- toolbar filters ----- */
  const [searchInput, setSearchInput] = useState('')
  const debouncedSearchInput = useDebounce(searchInput, 300)
  const [search, setSearch] = useState('') // debounced
  const [naturezaFilter, setNaturezaFilter] = useState<string>('Todos')
  const [subNaturezaFilter, setSubNaturezaFilter] = useState<string>('Todos')
  const [grupoFilter, setGrupoFilter] = useState<string>(() => {
    const grupoParam = searchParams.get('grupo')
    return grupoParam && grupoParam.trim() !== '' ? grupoParam.trim() : 'Todos'
  })
  const [destinoFilter, setDestinoFilter] = useState<string[]>([])
  const [ativoFilter, setAtivoFilter] = useState<string>('Ativos')
  const [contaEstoqueFilter, setContaEstoqueFilter] = useState<string>('Todos')

  // Sync grupo filter if URL search param changes
  useEffect(() => {
    const grupoParam = searchParams.get('grupo')
    if (grupoParam && grupoParam.trim() !== '') {
      setGrupoFilter(grupoParam.trim())
    }
  }, [searchParams])

  // debounce search 300ms using useDebounce
  useEffect(() => {
    setSearch(debouncedSearchInput.trim())
  }, [debouncedSearchInput])

  /* ----- column visibility state with localStorage persistence ----- */
  const [visibleColumns, setVisibleColumns] = useState<Record<SortField, boolean>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_VISIBLE_COLUMNS)
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Record<SortField, boolean>>
        return { ...DEFAULT_VISIBLE_COLUMNS, ...parsed }
      }
    } catch (e) {
      console.error('Error reading visible columns from localStorage', e)
    }
    return DEFAULT_VISIBLE_COLUMNS
  })

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_VISIBLE_COLUMNS, JSON.stringify(visibleColumns))
    } catch (e) {
      console.error('Error saving visible columns to localStorage', e)
    }
  }, [visibleColumns])

  const toggleColumnVisibility = useCallback((field: SortField) => {
    setVisibleColumns((prev) => ({
      ...prev,
      [field]: !prev[field],
    }))
  }, [])

  const resetColumnVisibility = useCallback(() => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS)
  }, [])

  const visibleColumnDefs = useMemo(() => {
    return COLUMNS.filter((col) => visibleColumns[col.field])
  }, [visibleColumns])

  // distinct grupo options derived from loaded items
  const grupoOptions = useMemo(() => {
    const set = new Set<string>()
    for (const it of items) {
      if (it.grupo) set.add(it.grupo)
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b))
  }, [items])

  // distinct natureza options derived from loaded items (ensuring at minimum 'Insumo' and 'Venda')
  const naturezaOptions = useMemo(() => {
    const set = new Set<string>()
    set.add('Insumo')
    set.add('Venda')
    for (const it of items) {
      const label = naturezaLabel(it, naturezaIdToName)
      if (label && label.trim() !== '') {
        set.add(label.trim())
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [items, naturezaIdToName])

  /* ----- sort ----- */
  const [sortField, setSortField] = useState<SortField>('codigo')
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc')

  /* ----- pagination ----- */
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(50)

  /* ----- inline edit ----- */
  const [editState, setEditState] = useState<EditState>(null)
  const [savingCell, setSavingCell] = useState<string | null>(null)
  const [recentlyChanged, setRecentlyChanged] = useState<Set<string>>(new Set())
  const recentlyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flashRow = useCallback((id: string) => {
    setRecentlyChanged((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
    if (recentlyTimerRef.current) clearTimeout(recentlyTimerRef.current)
    recentlyTimerRef.current = setTimeout(() => {
      setRecentlyChanged(new Set())
    }, 1500)
  }, [])

  /* ----- derived: filtered + sorted ----- */
  const filteredItems = useMemo(() => {
    const term = search.toLowerCase()
    return items.filter((it) => {
      try {
        if (!it) return false
        const matchesSearch =
          !term ||
          String(it.codigo ?? '')
            .toLowerCase()
            .includes(term) ||
          (it.item || '').toLowerCase().includes(term)
        const matchesNatureza =
          naturezaFilter === 'Todos' || naturezaLabel(it, naturezaIdToName) === naturezaFilter
        const matchesSubNatureza =
          subNaturezaFilter === 'Todos' ||
          subNaturezaLabel(it, subNaturezaIdToName) === subNaturezaFilter
        const matchesGrupo = grupoFilter === 'Todos' || it.grupo === grupoFilter
        const matchesDestino = (() => {
          if (destinoFilter.length === 0) return true
          if (!it.destino) return false

          let itemFiliais: string[] = []
          if (Array.isArray(it.destino)) {
            itemFiliais = it.destino as string[]
          } else if (typeof it.destino === 'string') {
            itemFiliais = (it.destino as string)
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean)
          }

          // Lógica de Inclusão e Interseção (E):
          // Um item pertence a uma filial se o seu campo destino contiver a filial (pelo ID ou pelo Nome)
          // OU se contiver os termos legados "TODAS" ou "Ambas".
          // Quando múltiplas filiais são selecionadas, o item deve pertencer a TODAS as filiais selecionadas simultaneamente.
          return destinoFilter.every((filterId) => {
            const filterName = filialIdToName.get(filterId)
            return itemFiliais.some((f) => {
              if (f === filterId) return true
              if (filterName && f === filterName) return true
              if (f === 'TODAS' || f === 'Ambas') return true
              return false
            })
          })
        })()
        const matchesAtivo =
          ativoFilter === 'Todos' ||
          (ativoFilter === 'Ativos' && it.ativo) ||
          (ativoFilter === 'Inativos' && !it.ativo)
        const matchesContaEstoque =
          contaEstoqueFilter === 'Todos' ||
          (contaEstoqueFilter === 'Sim' && !!it.conta_estoque) ||
          (contaEstoqueFilter === 'Não' && !it.conta_estoque)
        return (
          matchesSearch &&
          matchesNatureza &&
          matchesSubNatureza &&
          matchesGrupo &&
          matchesDestino &&
          matchesAtivo &&
          matchesContaEstoque
        )
      } catch {
        return false
      }
    })
  }, [
    items,
    search,
    naturezaFilter,
    subNaturezaFilter,
    grupoFilter,
    destinoFilter,
    ativoFilter,
    contaEstoqueFilter,
    naturezaIdToName,
    subNaturezaIdToName,
    filialIdToName,
  ])

  const sortedItems = useMemo(() => {
    const arr = filteredItems.slice()
    arr.sort((a, b) => {
      try {
        const av = a ? a[sortField] : undefined
        const bv = b ? b[sortField] : undefined
        let cmp = 0
        if (typeof av === 'number' && typeof bv === 'number') {
          cmp = av - bv
        } else if (Array.isArray(av) && Array.isArray(bv)) {
          cmp = av.length - bv.length
        } else {
          const sa = av === null || av === undefined ? '' : String(av)
          const sb = bv === null || bv === undefined ? '' : String(bv)
          cmp = sa.localeCompare(sb, 'pt-BR')
        }
        return sortOrder === 'asc' ? cmp : -cmp
      } catch {
        return 0
      }
    })
    return arr
  }, [filteredItems, sortField, sortOrder])

  const totalPages = Math.max(1, Math.ceil(sortedItems.length / perPage))
  const safePage = Math.min(page, totalPages)
  const pagedItems = useMemo(
    () => sortedItems.slice((safePage - 1) * perPage, safePage * perPage),
    [sortedItems, safePage, perPage],
  )

  /* TEMP diagnostic: trace the render pipeline so an empty /insumos table can
     be pinpointed to its source (fetch vs. filter vs. sort). */
  useEffect(() => {
    console.log('[Insumos] render chain', {
      items: items.length,
      filtered: filteredItems.length,
      sorted: sortedItems.length,
      loading,
      error,
      filters: {
        naturezaFilter,
        subNaturezaFilter,
        grupoFilter,
        ativoFilter,
        contaEstoqueFilter,
        destinoFilter: destinoFilter.length,
        search,
      },
    })
  }, [
    items,
    filteredItems,
    sortedItems,
    loading,
    error,
    naturezaFilter,
    subNaturezaFilter,
    grupoFilter,
    ativoFilter,
    contaEstoqueFilter,
    destinoFilter,
    search,
  ])

  // reset to page 1 when filters/search/sort/pageSize change
  useEffect(() => {
    setPage(1)
  }, [
    search,
    naturezaFilter,
    subNaturezaFilter,
    grupoFilter,
    destinoFilter,
    ativoFilter,
    contaEstoqueFilter,
    sortField,
    sortOrder,
    perPage,
  ])

  /* ----- bulk edit (seleção em massa) ----- */
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkField, setBulkField] = useState<string>('')
  const [bulkValue, setBulkValue] = useState<string>('')
  const [bulkTextValue, setBulkTextValue] = useState<string>('')
  const [bulkFornecedores, setBulkFornecedores] = useState<string[]>([])
  const [bulkFiliais, setBulkFiliais] = useState<string[]>([])
  const [bulkApplying, setBulkApplying] = useState(false)

  const pageIds = useMemo(() => pagedItems.map((s) => s.id), [pagedItems])
  const selectedCount = selectedIds.size
  const allPageSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id))
  const somePageSelected = pageIds.some((id) => selectedIds.has(id)) && !allPageSelected

  // Smart Selection Summary: unique 'grupo' names among currently selected items
  const selectedGroups = useMemo(() => {
    if (selectedIds.size === 0) return []
    const itemsMap = new Map<string, SKU>()
    for (const item of items) {
      itemsMap.set(item.id, item)
    }
    const groupSet = new Set<string>()
    selectedIds.forEach((id) => {
      const item = itemsMap.get(id)
      const groupName = item?.grupo?.trim() || 'Sem Grupo'
      groupSet.add(groupName)
    })
    return Array.from(groupSet).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [selectedIds, items])

  const deselectGroup = useCallback(
    (groupName: string) => {
      setSelectedIds((prev) => {
        const next = new Set(prev)
        const itemsMap = new Map<string, SKU>()
        for (const item of items) {
          itemsMap.set(item.id, item)
        }
        prev.forEach((id) => {
          const item = itemsMap.get(id)
          const gName = item?.grupo?.trim() || 'Sem Grupo'
          if (gName === groupName) {
            next.delete(id)
          }
        })
        return next
      })
    },
    [items],
  )

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (pageIds.length > 0 && pageIds.every((id) => next.has(id))) {
        pageIds.forEach((id) => next.delete(id))
      } else {
        pageIds.forEach((id) => next.add(id))
      }
      return next
    })
  }, [pageIds])

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set())
    setBulkField('')
    setBulkValue('')
    setBulkTextValue('')
    setBulkFornecedores([])
    setBulkFiliais([])
  }, [])

  const handleBulkFieldChange = useCallback((v: string) => {
    setBulkField(v)
    setBulkValue('')
    setBulkTextValue('')
    setBulkFornecedores([])
    setBulkFiliais([])
  }, [])

  const bulkValueReady = (() => {
    if (!bulkField) return false
    if (
      bulkField === 'natureza' ||
      bulkField === 'sub_natureza' ||
      bulkField === 'ativo' ||
      bulkField === 'conta_estoque'
    )
      return bulkValue !== ''
    if (bulkField === 'marca') return bulkTextValue.trim() !== ''
    if (bulkField === 'fornecedor' || bulkField === 'destino') return true
    return false
  })()

  const canApply = selectedCount >= 2 && bulkValueReady && !bulkApplying

  const handleBulkApply = useCallback(async () => {
    if (!canApply) return
    let value: unknown
    if (bulkField === 'ativo') {
      value = bulkValue === 'Ativo'
    } else if (bulkField === 'conta_estoque') {
      value = bulkValue === 'Sim'
    } else if (bulkField === 'destino') {
      value = bulkFiliais
    } else if (bulkField === 'fornecedor') {
      value = bulkFornecedores
    } else if (bulkField === 'marca') {
      const trimmed = bulkTextValue.trim()
      const target = marcasByName.get(trimmed)
      if (!target) {
        styledToast(toast, 'error', 'Marca não encontrada. Cadastre-a em Cadastros → Marcas.')
        return
      }
      value = target.id
    } else if (bulkField === 'natureza') {
      const target = naturezasById.get(bulkValue)
      if (!target) {
        styledToast(toast, 'error', 'Natureza não encontrada.')
        return
      }
      value = target.id
    } else if (bulkField === 'sub_natureza') {
      const target = subNaturezasByName.get(bulkValue)
      if (!target) {
        styledToast(toast, 'error', 'Sub-natureza não encontrada.')
        return
      }
      // Só aplica a itens da mesma natureza da sub-natureza escolhida (regra da ficha).
      const naturezaAlvo = naturezaIdToName.get(target.natureza_id) || ''
      const foraDaNatureza = items.filter(
        (it) => selectedIds.has(it.id) && naturezaLabel(it, naturezaIdToName) !== naturezaAlvo,
      ).length
      if (foraDaNatureza > 0) {
        styledToast(
          toast,
          'error',
          `${foraDaNatureza} ${foraDaNatureza === 1 ? 'item selecionado não é' : 'itens selecionados não são'} da natureza ${naturezaAlvo || '—'}. "${target.nome}" só vale para ${naturezaAlvo || '—'}.`,
        )
        return
      }
      value = target.id
    } else {
      value = bulkValue
    }
    setBulkApplying(true)
    try {
      const res = await bulkUpdateSkus(Array.from(selectedIds), bulkField, value)
      if (res.failed && res.failed.length > 0 && res.updated === 0) {
        const firstError = res.failed[0]?.error || 'Erro ao atualizar'
        styledToast(toast, 'error', `Falha na atualização: ${firstError}`)
      } else {
        styledToast(toast, 'success', `${res.updated} itens atualizados com sucesso`)
        clearSelection()
      }
    } catch (err) {
      console.error(err)
      styledToast(
        toast,
        'error',
        obterMensagemErroUnificada(err, 'Não foi possível atualizar os itens. Tente novamente.'),
      )
    } finally {
      setBulkApplying(false)
    }
  }, [
    canApply,
    bulkField,
    bulkValue,
    bulkFornecedores,
    bulkFiliais,
    bulkTextValue,
    selectedIds,
    naturezasById,
    subNaturezasByName,
    naturezaIdToName,
    items,
    marcasByName,
    toast,
    clearSelection,
  ])

  // Escape cancela a seleção e fecha a barra de edição em massa
  useEffect(() => {
    if (selectedCount < 2) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearSelection()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [selectedCount, clearSelection])

  /* ----- handlers ----- */
  const handleSort = useCallback(
    (field: SortField) => {
      if (sortField === field) {
        setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'))
      } else {
        setSortField(field)
        setSortOrder('asc')
      }
    },
    [sortField],
  )

  const handleClearFilters = useCallback(() => {
    setSearchInput('')
    setSearch('')
    setNaturezaFilter('Todos')
    setSubNaturezaFilter('Todos')
    setGrupoFilter('Todos')
    setDestinoFilter([])
    setAtivoFilter('Ativos')
    setContaEstoqueFilter('Todos')
    setPage(1)
  }, [])

  const handleExport = useCallback(() => {
    downloadCSV(sortedItems, 'itens_export.csv', items, {
      naturezaIdToName,
      subNaturezaIdToName,
      marcaIdToName,
      filialIdToName,
    })
  }, [sortedItems, items, naturezaIdToName, subNaturezaIdToName, marcaIdToName, filialIdToName])

  /* inline cell save */
  const handleCellSave = useCallback(
    async (sku: SKU, field: keyof SKU, value: unknown) => {
      const prevValue = sku[field]
      setEditState(null)
      // no-op if unchanged
      const same =
        Array.isArray(prevValue) && Array.isArray(value)
          ? prevValue.length === value.length && prevValue.every((v, i) => v === value[i])
          : prevValue === value
      if (same) return

      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { [field]: value } as Partial<SKU>)
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
        // revert handled by realtime not firing / local state unchanged
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow],
  )

  /**
   * Save the `natureza` field. The column shows the natureza NAME, but the SKU
   * stores a relation ID, so we resolve the selected name back to its ID via
   * the cached naturezas list before persisting.
   */
  const handleNaturezaCellSave = useCallback(
    async (sku: SKU, nome: string) => {
      setEditState(null)
      const target = naturezasById.get(nome)
      const currentId = (sku.natureza as unknown as string) || sku.expand?.natureza?.id || ''
      if (!target) {
        styledToast(toast, 'error', 'Natureza não encontrada.')
        return
      }
      if (target.id === currentId) return
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { natureza: target.id } as Partial<SKU>)
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow, naturezasById],
  )

  /** Save `sub_natureza` — resolve name → relation ID via cached sub_naturezas. */
  const handleSubNaturezaCellSave = useCallback(
    async (sku: SKU, nome: string) => {
      setEditState(null)
      const target = subNaturezasByName.get(nome)
      const currentId =
        (sku.sub_natureza as unknown as string) || sku.expand?.sub_natureza?.id || ''
      if (!target) {
        // allow clearing
        if (nome === '') {
          if (!currentId) return
          setSavingCell(sku.id)
          try {
            await updateItem(sku.id, { sub_natureza: null } as Partial<SKU>)
            flashRow(sku.id)
          } catch (err) {
            console.error(err)
            styledToast(
              toast,
              'error',
              obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
            )
          } finally {
            setSavingCell(null)
          }
          return
        }
        styledToast(toast, 'error', 'Sub-natureza não encontrada.')
        return
      }
      if (target.id === currentId) return
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { sub_natureza: target.id } as Partial<SKU>)
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow, subNaturezasByName],
  )

  /** Save `marca` — resolve name → relation ID via cached marcas (create on demand). */
  const handleMarcaCellSave = useCallback(
    async (sku: SKU, nome: string) => {
      setEditState(null)
      const trimmed = nome.trim()
      const currentId = (sku.marca as unknown as string) || sku.expand?.marca?.id || ''
      // clearing
      if (trimmed === '') {
        if (!currentId) return
        setSavingCell(sku.id)
        try {
          await updateItem(sku.id, { marca: null } as Partial<SKU>)
          flashRow(sku.id)
        } catch (err) {
          console.error(err)
          styledToast(
            toast,
            'error',
            obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
          )
        } finally {
          setSavingCell(null)
        }
        return
      }
      const existing = marcasByName.get(trimmed)
      const targetId = existing?.id
      if (!targetId) {
        styledToast(toast, 'error', 'Marca não encontrada. Cadastre-a em Cadastros → Marcas.')
        return
      }
      if (targetId === currentId) return
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { marca: targetId } as Partial<SKU>)
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow, marcasByName],
  )

  const handleAtivoToggle = useCallback(
    async (sku: SKU, next: boolean) => {
      if (sku.ativo === next) return
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { ativo: next })
        styledToast(toast, 'success', 'Insumo atualizado com sucesso.')
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow],
  )

  const handleContaEstoqueToggle = useCallback(
    async (sku: SKU, next: boolean) => {
      if (sku.conta_estoque === next) return
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { conta_estoque: next })
        styledToast(toast, 'success', 'Insumo atualizado com sucesso.')
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow],
  )

  const handleFornecedorChange = useCallback(
    async (sku: SKU, ids: string[]) => {
      setSavingCell(sku.id)
      try {
        await updateItem(sku.id, { fornecedor: ids })
        flashRow(sku.id)
      } catch (err) {
        console.error(err)
        styledToast(
          toast,
          'error',
          obterMensagemErroUnificada(err, 'Não foi possível salvar. Tente novamente.'),
        )
      } finally {
        setSavingCell(null)
      }
    },
    [updateItem, toast, flashRow],
  )

  const renderSortCaret = (field: SortField) => {
    if (sortField !== field) {
      return (
        <ArrowUpDown
          className="w-3.5 h-3.5 ml-1 text-muted-foreground opacity-50 transition-opacity"
          aria-hidden
        />
      )
    }
    return sortOrder === 'asc' ? (
      <ChevronUp className="w-3.5 h-3.5 ml-1 text-primary" />
    ) : (
      <ChevronDown className="w-3.5 h-3.5 ml-1 text-primary" />
    )
  }

  const ariaSort = (field: SortField): 'ascending' | 'descending' | 'none' => {
    if (sortField !== field) return 'none'
    return sortOrder === 'asc' ? 'ascending' : 'descending'
  }

  const filtersActive =
    searchInput !== '' ||
    naturezaFilter !== 'Todos' ||
    subNaturezaFilter !== 'Todos' ||
    grupoFilter !== 'Todos' ||
    destinoFilter.length > 0 ||
    ativoFilter !== 'Ativos' ||
    contaEstoqueFilter !== 'Todos'

  /* ----- render helpers ----- */

  const renderToolbar = () => (
    // Grafite: card de filtros com canto reto e sem sombra (era rounded-xl + shadow-xs)
    <div className="insumos-toolbar bg-card border-b border-border sticky top-16 z-[5] p-3 space-y-2.5 rounded-sm border border-border">
      {/* Proporcoes em desktop: Filial e Sub-natureza com metade da largura,
          Status ~80% e as acoes (so-icone) na ultima posicao — tudo em 1 linha. */}
      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-[1fr_1fr_0.5fr_1fr_0.5fr_1fr_0.8fr_auto] items-end gap-2.5">
        {/* search */}
        <div className="space-y-1">
          <Label
            htmlFor="toolbar-search-insumos"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Buscar
          </Label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="toolbar-search-insumos"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Buscar por código ou nome..."
              disabled={loading}
              aria-label="Buscar por código ou nome"
              className="h-8 pl-8 pr-10 text-xs rounded-sm border-border bg-card placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Limpar busca"
                className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* grupo */}
        <div className="space-y-1 sm:col-span-2 lg:col-span-1">
          <Label
            htmlFor="toolbar-filter-grupo"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Grupo
          </Label>
          <Select value={grupoFilter} onValueChange={setGrupoFilter} disabled={loading}>
            <SelectTrigger
              id="toolbar-filter-grupo"
              className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              aria-label="Filtrar por grupo"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-[300px]">
              <SelectItem value="Todos">Todos</SelectItem>
              {grupoOptions.map((g) => (
                <SelectItem key={g} value={g}>
                  {g}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* filial (multi-select popover) */}
        <div className="space-y-1 sm:col-span-2 lg:col-span-1">
          <Label
            id="label-toolbar-filial"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Filial
          </Label>
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                disabled={loading}
                aria-labelledby="label-toolbar-filial"
                className="h-8 w-full justify-between rounded-sm border-border bg-card text-xs font-normal text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                aria-label="Filtrar por filial"
              >
                <span className="truncate">
                  {destinoFilter.length === 0
                    ? 'Todas'
                    : destinoFilter.length === 1
                      ? filialIdToName.get(destinoFilter[0]) || '1 selecionada'
                      : `${destinoFilter.length} selecionadas`}
                </span>
                <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 opacity-50" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-60 p-2 bg-popover border border-border rounded-lg shadow-lg"
              align="start"
            >
              <div className="flex items-center justify-between border-b border-border pb-1.5 px-2 mb-1">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Filiais
                </span>
                {filiais.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (destinoFilter.length === filiais.length) {
                        setDestinoFilter([])
                      } else {
                        setDestinoFilter(filiais.map((f) => f.id))
                      }
                    }}
                    aria-label={
                      destinoFilter.length === filiais.length
                        ? 'Desmarcar todas as filiais'
                        : 'Selecionar todas as filiais'
                    }
                    className="text-xs text-primary font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md min-h-[36px] inline-flex items-center"
                  >
                    {destinoFilter.length === filiais.length
                      ? 'Desmarcar todas'
                      : 'Selecionar Todas'}
                  </button>
                )}
              </div>
              <div className="max-h-60 overflow-y-auto space-y-1">
                {filiais.length === 0 ? (
                  <p className="text-xs text-muted-foreground px-2 py-2">
                    Nenhuma filial cadastrada.
                  </p>
                ) : (
                  filiais.map((f) => {
                    const checked = destinoFilter.includes(f.id)
                    return (
                      <label
                        key={f.id}
                        className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px] select-none text-xs text-foreground"
                      >
                        <Checkbox
                          checked={checked}
                          aria-label={`Filial ${f.nome}`}
                          onCheckedChange={() => {
                            setDestinoFilter((prev) =>
                              prev.includes(f.id)
                                ? prev.filter((id) => id !== f.id)
                                : [...prev, f.id],
                            )
                          }}
                        />
                        <span className="truncate">{f.nome}</span>
                      </label>
                    )
                  })
                )}
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* natureza */}
        <div className="space-y-1 lg:col-span-1">
          <Label
            htmlFor="toolbar-filter-natureza"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Natureza
          </Label>
          <Select value={naturezaFilter} onValueChange={setNaturezaFilter} disabled={loading}>
            <SelectTrigger
              id="toolbar-filter-natureza"
              className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              aria-label="Filtrar por natureza"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              {naturezaOptions.map((n) => (
                <SelectItem key={n} value={n}>
                  {n}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* sub-natureza */}
        <div className="space-y-1 sm:col-span-2 lg:col-span-1">
          <Label
            htmlFor="toolbar-filter-subnatureza"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Sub-natureza
          </Label>
          <Select value={subNaturezaFilter} onValueChange={setSubNaturezaFilter} disabled={loading}>
            <SelectTrigger
              id="toolbar-filter-subnatureza"
              className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:bg-muted"
              aria-label="Filtrar por sub-natureza"
            >
              <SelectValue placeholder="Todas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              {(naturezaFilter !== 'Todos'
                ? subNaturezasPorNatureza.get(naturezaFilter) || []
                : Array.from(new Set(subNaturezasAtivas.map((s) => s.nome)))
              ).map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* controla estoque */}
        <div className="space-y-1">
          <Label
            htmlFor="toolbar-filter-contaestoque"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Controla Estoque
          </Label>
          <Select
            value={contaEstoqueFilter}
            onValueChange={setContaEstoqueFilter}
            disabled={loading}
          >
            <SelectTrigger
              id="toolbar-filter-contaestoque"
              className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              aria-label="Filtrar por controla estoque"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Sim">Sim</SelectItem>
              <SelectItem value="Não">Não</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* status */}
        <div className="space-y-1">
          <Label
            htmlFor="toolbar-filter-status"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Status
          </Label>
          <Select value={ativoFilter} onValueChange={setAtivoFilter} disabled={loading}>
            <SelectTrigger
              id="toolbar-filter-status"
              className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              aria-label="Filtrar por status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ATIVO_FILTERS.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Ações da toolbar: Colunas e Exportar só-ícone. Ficam DENTRO do grid
            como a 8a coluna — antes estavam fora, e o grid de 9 colunas com 8
            itens empurrava a linha seguinte. */}
        <div className="flex items-center gap-2 justify-end">
          {filtersActive && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleClearFilters}
                  className="h-8 w-8 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                  aria-label="Limpar filtros"
                >
                  <FilterX className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">Limpar filtros</p>
              </TooltipContent>
            </Tooltip>
          )}

          {/* Seletor de colunas */}
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                title="Colunas"
                className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-lg border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                aria-label="Gerenciar colunas visíveis"
              >
                <Columns className="w-4 h-4 text-muted-foreground" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="w-64 p-3 bg-popover border border-border rounded-lg shadow-lg"
              align="end"
            >
              <div className="flex items-center justify-between pb-2 mb-2 border-b border-border">
                <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Colunas Visíveis
                </span>
                <button
                  type="button"
                  onClick={resetColumnVisibility}
                  aria-label="Restaurar padrão de colunas"
                  className="text-[0.75rem] text-primary hover:underline font-medium min-h-[36px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                >
                  Restaurar padrão
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                {COLUMNS.map((col) => {
                  const checked = !!visibleColumns[col.field]
                  return (
                    <label
                      key={col.field}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-muted cursor-pointer text-xs select-none min-h-[36px]"
                    >
                      <Checkbox
                        checked={checked}
                        aria-label={`Exibir coluna ${col.label}`}
                        onCheckedChange={() => toggleColumnVisibility(col.field)}
                        className="data-[state=checked]:bg-primary"
                      />
                      <span className="text-foreground font-medium">{col.label}</span>
                    </label>
                  )
                })}
              </div>
            </PopoverContent>
          </Popover>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                onClick={handleExport}
                disabled={loading || sortedItems.length === 0}
                title="Exportar"
                aria-label="Exportar insumos em CSV"
                className="h-11 w-11 min-h-[44px] min-w-[44px] rounded-lg border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
              >
                <Download className="w-4 h-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-xs">Exportar</p>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  )

  const renderEmptyState = () => {
    // total empty (no items at all)
    if (filteredItems.length === 0 && !filtersActive && !loading && !error) {
      return (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
          <Package className="w-12 h-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">Nenhum insumo cadastrado</h3>
          <p className="text-sm text-muted-foreground max-w-[320px]">
            Cadastre seu primeiro insumo para começar.
          </p>
          <div className="flex flex-col items-center gap-2">
            <Button
              onClick={() => navigate('/plano-contas?modo=novo&nivel=4')}
              aria-label="Novo item"
              className="min-h-[44px] h-11 px-5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm inline-flex items-center gap-2 hover:bg-primary/90 active:scale-[0.99] transition-all focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              Novo item
            </Button>
            <p className="text-xs text-muted-foreground/45 max-w-[340px] text-center">
              Novos itens são criados no Plano de Contas e aparecem aqui automaticamente.
            </p>
          </div>
        </div>
      )
    }
    // filtered empty
    if (sortedItems.length === 0 && !loading) {
      return (
        <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
          <Search className="w-12 h-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold text-foreground">Nenhum insumo encontrado</h3>
          <p className="text-sm text-muted-foreground max-w-[320px]">
            Tente ajustar os filtros ou o termo de busca.
          </p>
          <button
            type="button"
            onClick={handleClearFilters}
            aria-label="Limpar filtros aplicados"
            className="text-[0.8rem] text-muted-foreground hover:text-foreground hover:underline bg-transparent px-2 py-2 min-h-[44px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            Limpar filtros
          </button>
        </div>
      )
    }
    return null
  }

  const renderErrorState = () => (
    <div className="flex flex-col items-center gap-4 py-12 px-4 text-center">
      <AlertCircle className="w-12 h-12 text-destructive" />
      <h3 className="text-lg font-semibold text-foreground">
        Não foi possível carregar os insumos. Tente novamente.
      </h3>
      <Button
        variant="outline"
        onClick={refetch}
        aria-label="Tentar carregar insumos novamente"
        className="mt-2 min-h-[44px] h-11 border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
      >
        <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
      </Button>
    </div>
  )

  const renderSkeletonRows = () =>
    Array.from({ length: 10 }).map((_, i) => (
      <tr key={i} className="h-[44px]">
        <td className="w-[36px] px-2 py-2" />
        {visibleColumnDefs.map((c) => (
          <td key={c.field} className="px-2.5 py-2">
            <div
              className={`insumos-skeleton h-4 rounded ${c.numeric ? 'ml-auto w-12' : 'w-20'}`}
            />
          </td>
        ))}
      </tr>
    ))

  /* ----- desktop table row ----- */
  const renderRow = (sku: SKU) => {
    return (
      <InsumoTableRow
        key={sku.id}
        sku={sku}
        isSelected={selectedIds.has(sku.id)}
        isSaving={savingCell === sku.id}
        isActiveRow={!!editState && editState.id === sku.id}
        editState={editState}
        visibleColumns={visibleColumns}
        visibleColumnDefsLength={visibleColumnDefs.length}
        naturezaIdToName={naturezaIdToName}
        subNaturezaIdToName={subNaturezaIdToName}
        subNaturezasPorNatureza={subNaturezasPorNatureza}
        marcaIdToName={marcaIdToName}
        filialIdToName={filialIdToName}
        filiais={filiais}
        fornecedores={fornecedores}
        parentMap={parentMap}
        parentOptions={parentOptions}
        onToggleSelect={toggleSelect}
        onNavigate={navigate}
        onSetEditState={setEditState}
        onCellSave={handleCellSave}
        onNaturezaCellSave={handleNaturezaCellSave}
        onSubNaturezaCellSave={handleSubNaturezaCellSave}
        onMarcaCellSave={handleMarcaCellSave}
        onFornecedorChange={handleFornecedorChange}
        onContaEstoqueToggle={handleContaEstoqueToggle}
      />
    )
  }

  /* ----- mobile card ----- */
  const renderMobileCard = (sku: SKU) => (
    <MobileCard
      key={sku.id}
      sku={sku}
      fornecedores={fornecedores}
      parentMap={parentMap}
      naturezaIdToName={naturezaIdToName}
      subNaturezaIdToName={subNaturezaIdToName}
      marcaIdToName={marcaIdToName}
      filialIdToName={filialIdToName}
      saving={savingCell === sku.id}
      flashing={recentlyChanged.has(sku.id)}
      selected={selectedIds.has(sku.id)}
      onToggleSelect={() => toggleSelect(sku.id)}
      onToggleAtivo={(next) => handleAtivoToggle(sku, next)}
      onContaEstoqueToggle={(next) => handleContaEstoqueToggle(sku, next)}
      onFornecedorChange={(ids) => handleFornecedorChange(sku, ids)}
    />
  )

  /* ====== error toast on load failure ====== */
  useEffect(() => {
    if (error) {
      styledToast(toast, 'error', 'Não foi possível carregar os insumos.')
    }
  }, [error, toast])

  /* =========================== render =========================== */
  return (
    <main className="grafite-flat space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">Gestão de Insumos</h1>
            <Badge
              variant="secondary"
              className="bg-secondary text-secondary-foreground border border-border font-mono tabular-nums"
            >
              {loading ? '…' : `${sortedItems.length} insumos`}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Matéria-prima, consumo interno e intermediários.
          </p>
        </div>
        <div className="flex flex-row items-center justify-end gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                onClick={() => navigate('/plano-contas?modo=novo&nivel=4')}
                disabled={loading}
                aria-label="Novos itens são criados no Plano de Contas e aparecem aqui automaticamente."
                className="h-8 w-8 p-0 rounded-sm bg-foreground text-background hover:bg-foreground/90 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-xs">
                Novos itens são criados no Plano de Contas e aparecem aqui automaticamente.
              </p>
            </TooltipContent>
          </Tooltip>
        </div>
      </header>
      {/* Toolbar */}
      {renderToolbar()}
      {/* Table / states */}
      <div className="bg-card rounded-sm border border-border overflow-hidden flex flex-col">
        {error ? (
          renderErrorState()
        ) : loading ? (
          <div className="hidden md:block overflow-x-auto">
            <table className="grafite-table w-full text-left border-collapse">
              <thead className="sticky top-0 z-10 bg-foreground">
                <tr className="select-none">
                  <th scope="col" className="w-[36px] px-2 py-1.5" />
                  {COLUMNS.map((c) => (
                    <th
                      key={c.field}
                      scope="col"
                      title={c.tooltip}
                      className={`px-2.5 py-1.5 text-[10.5px] font-medium uppercase tracking-wide text-background whitespace-nowrap ${c.numeric ? 'text-right' : 'text-left'} ${c.width || ''}`}
                    >
                      {c.tooltip ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="cursor-help underline decoration-dotted underline-offset-2">
                              {c.label}
                            </span>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p className="text-xs">{c.tooltip}</p>
                          </TooltipContent>
                        </Tooltip>
                      ) : (
                        c.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>{renderSkeletonRows()}</tbody>
            </table>
          </div>
        ) : sortedItems.length === 0 ? (
          renderEmptyState()
        ) : (
          <>
            {/* Desktop spreadsheet */}
            <div className="hidden md:block overflow-x-auto">
              <table className="grafite-table insumos-table w-full text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-background">
                  <tr className="border-b border-border select-none">
                    <th
                      scope="col"
                      className="w-[36px] px-2 py-2.5 text-center border-b border-border"
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={somePageSelected ? 'mixed' : allPageSelected}
                        aria-label="Selecionar todos os itens da página"
                        onClick={toggleSelectAll}
                        className={`inline-flex min-w-[36px] min-h-[36px] shrink-0 items-center justify-center rounded-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md`}
                      >
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-sm border border-input ${
                            allPageSelected || somePageSelected
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-transparent'
                          }`}
                        >
                          {allPageSelected ? (
                            <Check className="h-3.5 w-3.5" />
                          ) : somePageSelected ? (
                            <Minus className="h-3.5 w-3.5" />
                          ) : null}
                        </span>
                      </button>
                    </th>
                    {visibleColumnDefs.map((c) => (
                      <th
                        key={c.field}
                        scope="col"
                        aria-sort={ariaSort(c.field)}
                        title={c.tooltip}
                        className={`px-2.5 py-2.5 text-xs font-medium uppercase tracking-wider text-muted-foreground border-b border-border whitespace-nowrap ${c.numeric ? 'text-right' : 'text-left'} ${c.width || ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSort(c.field)}
                          aria-label={`Ordenar por ${c.label}`}
                          title={c.tooltip}
                          className={`inline-flex items-center min-h-[36px] whitespace-nowrap group hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md px-0.5 ${
                            c.numeric ? 'ml-auto flex-row-reverse' : ''
                          } ${sortField === c.field ? 'font-semibold' : ''}`}
                        >
                          {c.tooltip ? (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="cursor-help underline decoration-dotted underline-offset-2">
                                  {c.label}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent>
                                <p className="text-xs">{c.tooltip}</p>
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            <span>{c.label}</span>
                          )}
                          {renderSortCaret(c.field)}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>{pagedItems.map(renderRow)}</tbody>
              </table>
            </div>

            {/* Mobile cards */}
            <div className="md:hidden p-4">{pagedItems.map(renderMobileCard)}</div>

            {/* Pagination */}
            <nav
              aria-label="Paginação da tabela de insumos"
              className="border-t border-border bg-card px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-4"
            >
              <span className="text-[0.8rem] text-muted-foreground">
                Exibindo <strong className="text-foreground">{pagedItems.length}</strong> de{' '}
                <strong className="text-foreground">{sortedItems.length}</strong> insumos
                {sortedItems.length !== items.length && <> (de {items.length} no total)</>}
              </span>

              <div className="flex items-center gap-2 flex-wrap justify-center">
                <div className="flex items-center gap-2">
                  <label
                    htmlFor="insumos-per-page-select"
                    className="text-[0.8rem] text-muted-foreground hidden sm:inline"
                  >
                    Itens por página
                  </label>
                  <Select value={String(perPage)} onValueChange={(val) => setPerPage(Number(val))}>
                    <SelectTrigger
                      id="insumos-per-page-select"
                      aria-label="Itens por página"
                      className="h-8 w-[80px] text-xs rounded-sm border-border bg-card focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAGE_SIZES.map((s) => (
                        <SelectItem key={s} value={String(s)}>
                          {s}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="h-5 w-px bg-border hidden sm:block" />

                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1 || loading}
                  onClick={() => setPage(1)}
                  aria-label="Primeira página"
                  title="Primeira página"
                  className="h-8 w-8 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <ChevronsLeft className="w-4 h-4" />
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1 || loading}
                  onClick={() => setPage(safePage - 1)}
                  aria-label="Página anterior"
                  className="h-8 px-2.5 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <ChevronLeft className="w-4 h-4 mr-1" /> Anterior
                </Button>

                <span className="text-xs font-mono text-muted-foreground px-2">
                  Página {safePage} de {totalPages || 1}
                </span>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages || loading}
                  onClick={() => setPage(safePage + 1)}
                  aria-label="Próxima página"
                  className="h-8 px-2.5 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  Próxima <ChevronRight className="w-4 h-4 ml-1" />
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages || loading}
                  onClick={() => setPage(totalPages)}
                  aria-label="Última página"
                  title="Última página"
                  className="h-8 w-8 border-border bg-card text-xs text-foreground disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                >
                  <ChevronsRight className="w-4 h-4" />
                </Button>
              </div>
            </nav>
          </>
        )}
      </div>
      {/* Bulk edit floating bar */}
      {selectedCount >= 2 && (
        <div
          role="toolbar"
          aria-label="Edição em massa"
          className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-3 border border-border bg-card/95 backdrop-blur-sm px-5 py-2.5 rounded-sm shadow-[0_8px_30px_rgba(0,0,0,0.12)] max-w-[92vw] sm:max-w-[90vw] transition-all ${
            bulkApplying ? 'pointer-events-none opacity-60' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            {selectedGroups.length > 1 && (
              <AlertTriangle
                className="w-4 h-4 text-amber-500 shrink-0 animate-pulse"
                aria-label="Atenção: itens de mais de uma categoria estão selecionados"
              />
            )}
            <span className="text-sm font-semibold text-foreground">
              {selectedCount} itens selecionados
            </span>
          </div>

          {/* Smart Selection Summary: Category Badges */}
          {selectedGroups.length > 0 && (
            <div className="flex items-center gap-1.5 max-w-[360px] overflow-x-auto py-0.5 scrollbar-none flex-wrap sm:flex-nowrap">
              {selectedGroups.map((grupo) => (
                <Badge
                  key={grupo}
                  variant="outline"
                  className="h-6 gap-1 border-primary/30 bg-primary/10 text-primary text-[0.7rem] font-medium pl-2 pr-1 rounded-full whitespace-nowrap shrink-0 transition-colors hover:bg-primary/20"
                >
                  <span className="max-w-[120px] truncate" title={grupo}>
                    {grupo}
                  </span>
                  <button
                    type="button"
                    onClick={() => deselectGroup(grupo)}
                    aria-label={`Remover grupo ${grupo} da seleção`}
                    className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full hover:bg-primary/30 text-primary transition-colors focus-visible:outline-none"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </Badge>
              ))}
            </div>
          )}

          {/* Campo */}
          <Select value={bulkField} onValueChange={handleBulkFieldChange}>
            <SelectTrigger
              className="min-h-[44px] h-11 w-[170px] rounded-lg border-border bg-card text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
              aria-label="Selecionar campo para edição em massa"
            >
              <SelectValue placeholder="Selecionar campo..." />
            </SelectTrigger>
            <SelectContent>
              {BULK_FIELDS.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Valor — Natureza */}
          {bulkField === 'natureza' && (
            <Select value={bulkValue || undefined} onValueChange={setBulkValue}>
              <SelectTrigger
                className="min-h-[44px] h-11 w-[170px] rounded-lg border-border bg-card text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                aria-label="Valor do campo natureza"
              >
                <SelectValue placeholder="Selecionar valor..." />
              </SelectTrigger>
              <SelectContent>
                {NATUREZAS.map((n) => (
                  <SelectItem key={n} value={n}>
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Valor — Sub-natureza */}
          {bulkField === 'sub_natureza' && (
            <Select value={bulkValue || undefined} onValueChange={setBulkValue}>
              <SelectTrigger
                className="min-h-[44px] h-11 w-[180px] rounded-lg border-border bg-card text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                aria-label="Valor do campo sub-natureza"
              >
                <SelectValue placeholder="Selecionar valor..." />
              </SelectTrigger>
              <SelectContent>
                {subNaturezasAtivas.map((s) => (
                  <SelectItem key={s.id} value={s.nome}>
                    {s.nome}
                    {naturezaIdToName.get(s.natureza_id)
                      ? ` (${naturezaIdToName.get(s.natureza_id)})`
                      : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {/* Valor — Filial (multi-select popover) */}
          {bulkField === 'destino' && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  aria-label="Selecionar filiais para edição em massa"
                  className="min-h-[44px] h-11 w-[210px] rounded-lg border-border justify-start text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                >
                  {bulkFiliais.length > 0
                    ? `${bulkFiliais.length} selecionada(s)`
                    : 'Selecionar filiais'}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 p-2" align="start">
                <div className="max-h-60 overflow-y-auto space-y-1">
                  {filiais.length === 0 ? (
                    <p className="text-xs text-muted-foreground px-2 py-2">
                      Nenhuma filial cadastrada.
                    </p>
                  ) : (
                    filiais.map((f) => {
                      const checked = bulkFiliais.includes(f.id)
                      return (
                        <label
                          key={f.id}
                          className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px]"
                        >
                          <Checkbox
                            checked={checked}
                            aria-label={`Filial ${f.nome}`}
                            onCheckedChange={() =>
                              setBulkFiliais((prev) =>
                                prev.includes(f.id)
                                  ? prev.filter((x) => x !== f.id)
                                  : [...prev, f.id],
                              )
                            }
                          />
                          <span className="text-xs text-foreground truncate">{f.nome}</span>
                        </label>
                      )
                    })
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}

          {/* Valor — Ativo */}
          {bulkField === 'ativo' && (
            <Select value={bulkValue || undefined} onValueChange={setBulkValue}>
              <SelectTrigger
                className="min-h-[44px] h-11 w-[150px] rounded-lg border-border bg-card text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                aria-label="Valor do campo status ativo"
              >
                <SelectValue placeholder="Selecionar valor..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Ativo">Ativo</SelectItem>
                <SelectItem value="Inativo">Inativo</SelectItem>
              </SelectContent>
            </Select>
          )}

          {/* Valor — Conta Estoque */}
          {bulkField === 'conta_estoque' && (
            <Select value={bulkValue || undefined} onValueChange={setBulkValue}>
              <SelectTrigger
                className="min-h-[44px] h-11 w-[150px] rounded-lg border-border bg-card text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                aria-label="Valor do campo conta estoque"
              >
                <SelectValue placeholder="Selecionar valor..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Sim">Sim</SelectItem>
                <SelectItem value="Não">Não</SelectItem>
              </SelectContent>
            </Select>
          )}

          {/* Valor — Marca (texto) */}
          {bulkField === 'marca' && (
            <Input
              value={bulkTextValue}
              onChange={(e) => setBulkTextValue(e.target.value)}
              placeholder="Digite a marca..."
              className="min-h-[44px] h-11 w-[210px] rounded-lg border-border text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
              aria-label={`Valor para ${bulkField}`}
            />
          )}

          {/* Valor — Fornecedor (multi-select popover) */}
          {bulkField === 'fornecedor' && (
            <BulkFornecedorPicker
              bulkFornecedores={bulkFornecedores}
              setBulkFornecedores={setBulkFornecedores}
              fornecedores={fornecedores}
            />
          )}

          <Button
            type="button"
            onClick={handleBulkApply}
            disabled={!canApply}
            aria-label="Aplicar edição em massa"
            className="min-h-[44px] h-11 rounded-lg bg-primary font-semibold text-white hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            {bulkApplying ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" /> Aplicando…
              </span>
            ) : (
              'Aplicar'
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={clearSelection}
            aria-label="Cancelar seleção em massa"
            className="min-h-[44px] h-11 rounded-lg border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            Cancelar
          </Button>

          <button
            type="button"
            onClick={clearSelection}
            aria-label="Fechar edição em massa"
            className="ml-auto inline-flex min-w-[44px] min-h-[44px] w-11 h-11 items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </main>
  )
}

/* ====================== memoized table row ====================== */

interface InsumoTableRowProps {
  sku: SKU
  isSelected: boolean
  isSaving: boolean
  isActiveRow: boolean
  editState: EditState
  visibleColumns: Record<SortField, boolean>
  visibleColumnDefsLength: number
  naturezaIdToName: Map<string, string>
  subNaturezaIdToName: Map<string, string>
  /** nome da natureza → sub-naturezas ativas do cadastro (opções da célula) */
  subNaturezasPorNatureza: Map<string, string[]>
  marcaIdToName: Map<string, string>
  filialIdToName: Map<string, string>
  filiais: Filial[]
  fornecedores: Fornecedor[]
  parentMap: Map<string, string>
  parentOptions: SKU[]
  onToggleSelect: (id: string) => void
  onNavigate: (path: string) => void
  onSetEditState: (state: EditState) => void
  onCellSave: (sku: SKU, field: keyof SKU, value: unknown) => void
  onNaturezaCellSave: (sku: SKU, value: string) => void
  onSubNaturezaCellSave: (sku: SKU, value: string) => void
  onMarcaCellSave: (sku: SKU, value: string) => void
  onFornecedorChange: (sku: SKU, ids: string[]) => void
  onContaEstoqueToggle: (sku: SKU, next: boolean) => void
}

const InsumoTableRow = React.memo(function InsumoTableRow({
  sku,
  isSelected,
  isSaving,
  isActiveRow,
  editState,
  visibleColumns,
  visibleColumnDefsLength,
  naturezaIdToName,
  subNaturezaIdToName,
  subNaturezasPorNatureza,
  marcaIdToName,
  filialIdToName,
  filiais,
  fornecedores,
  parentMap,
  parentOptions,
  onToggleSelect,
  onNavigate,
  onSetEditState,
  onCellSave,
  onNaturezaCellSave,
  onSubNaturezaCellSave,
  onMarcaCellSave,
  onFornecedorChange,
  onContaEstoqueToggle,
}: InsumoTableRowProps) {
  try {
    const isEditing = (field: keyof SKU) => editState?.id === sku.id && editState.field === field

    return (
      <tr
        key={sku.id}
        /* Grafite: hover e selecao no AZUL SUAVE do template (#eef3ff) */
        className={`group border-b border-[#eceef1] text-xs text-foreground transition-colors hover:bg-[#eef3ff] cursor-pointer [&>td]:py-1 ${
          isActiveRow ? 'bg-[#eef3ff] !border-l-[3px] !border-l-foreground' : ''
        }`}
      >
        {/* Seleção */}
        <td className="w-[36px] px-2 py-2.5 align-middle text-center">
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelect(sku.id)}
            aria-label={`Selecionar item ${sku.codigo}`}
            className="data-[state=checked]:bg-primary data-[state=checked]:text-white"
          />
        </td>

        {/* Código (read-only) */}
        {visibleColumns.codigo && (
          <td className="px-2.5 py-2.5 align-middle font-mono text-sm font-medium text-muted-foreground tabular-nums">
            {sku.codigo}
          </td>
        )}

        {/* Item — clickable link to /insumos/:id */}
        {visibleColumns.item && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <button
              type="button"
              onClick={() => onNavigate(`/insumos/${sku.id}`)}
              title={sku.item}
              aria-label={`Ver detalhes do insumo ${sku.item || sku.codigo}`}
              className="font-semibold text-left w-full px-1.5 py-0.5 rounded min-h-[28px] truncate cursor-pointer text-foreground hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              {sku.item || <span className="text-muted-foreground">—</span>}
            </button>
          </td>
        )}

        {/* Grupo */}
        {visibleColumns.grupo && (
          <td
            className="px-2.5 py-2.5 align-middle text-xs text-foreground"
            title="Vem da conta do Plano de Contas — muda-se no Plano"
          >
            {/* Grupo é espelho da conta N3 do Plano (18/12/2026): só leitura, como na ficha. */}
            {sku.grupo || <span className="text-muted-foreground">—</span>}
          </td>
        )}

        {/* Subgrupo */}
        {visibleColumns.subgrupo && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableTextCell
              value={sku.subgrupo}
              editing={isEditing('subgrupo')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'subgrupo' })}
              onSave={(v) => onCellSave(sku, 'subgrupo', v)}
              onCancel={() => onSetEditState(null)}
            />
          </td>
        )}

        {/* Natureza */}
        {visibleColumns.natureza && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableSelectCell
              value={naturezaLabel(sku, naturezaIdToName)}
              options={NATUREZAS}
              editing={isEditing('natureza')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'natureza' })}
              onSave={(v) => onNaturezaCellSave(sku, v)}
              onCancel={() => onSetEditState(null)}
              badgeRender={(v) => <NaturezaBadge value={v as Natureza} />}
            />
          </td>
        )}

        {/* Sub-natureza */}
        {visibleColumns.sub_natureza && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableSelectCell
              value={subNaturezaLabel(sku, subNaturezaIdToName) || ''}
              options={subNaturezasPorNatureza.get(naturezaLabel(sku, naturezaIdToName)) || []}
              editing={isEditing('sub_natureza')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'sub_natureza' })}
              onSave={(v) => onSubNaturezaCellSave(sku, v)}
              onCancel={() => onSetEditState(null)}
              badgeRender={(v) => <SubNaturezaBadge value={v as SubNatureza} />}
            />
          </td>
        )}

        {/* Unid. Compra */}
        {visibleColumns.unidade_compra && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableTextCell
              value={sku.unidade_compra}
              editing={isEditing('unidade_compra')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'unidade_compra' })}
              onSave={(v) => onCellSave(sku, 'unidade_compra', v)}
              onCancel={() => onSetEditState(null)}
            />
          </td>
        )}

        {/* Unid. Consumo */}
        {visibleColumns.unidade_consumo && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableTextCell
              value={sku.unidade_consumo}
              editing={isEditing('unidade_consumo')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'unidade_consumo' })}
              onSave={(v) => onCellSave(sku, 'unidade_consumo', v)}
              onCancel={() => onSetEditState(null)}
            />
          </td>
        )}

        {/* Unid. Contagem */}
        {visibleColumns.unidade_contagem && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableTextCell
              value={sku.unidade_contagem}
              editing={isEditing('unidade_contagem')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'unidade_contagem' })}
              onSave={(v) => onCellSave(sku, 'unidade_contagem', v)}
              onCancel={() => onSetEditState(null)}
            />
          </td>
        )}

        {/* numeric factors */}
        {visibleColumns.fator_conversao_compra && (
          <NumericCell
            sku={sku}
            field="fator_conversao_compra"
            editing={isEditing('fator_conversao_compra')}
            saving={isSaving}
            onStartEdit={() => onSetEditState({ id: sku.id, field: 'fator_conversao_compra' })}
            onSave={(v) => onCellSave(sku, 'fator_conversao_compra', v)}
            onCancel={() => onSetEditState(null)}
          />
        )}
        {visibleColumns.fator_correcao && (
          <NumericCell
            sku={sku}
            field="fator_correcao"
            editing={isEditing('fator_correcao')}
            saving={isSaving}
            onStartEdit={() => onSetEditState({ id: sku.id, field: 'fator_correcao' })}
            onSave={(v) => onCellSave(sku, 'fator_correcao', v)}
            onCancel={() => onSetEditState(null)}
          />
        )}
        {visibleColumns.fator_conversao_estoque && (
          <NumericCell
            sku={sku}
            field="fator_conversao_estoque"
            editing={isEditing('fator_conversao_estoque')}
            saving={isSaving}
            onStartEdit={() => onSetEditState({ id: sku.id, field: 'fator_conversao_estoque' })}
            onSave={(v) => onCellSave(sku, 'fator_conversao_estoque', v)}
            onCancel={() => onSetEditState(null)}
          />
        )}
        {visibleColumns.fator_transformacao && (
          <NumericCell
            sku={sku}
            field="fator_transformacao"
            editing={isEditing('fator_transformacao')}
            saving={isSaving}
            onStartEdit={() => onSetEditState({ id: sku.id, field: 'fator_transformacao' })}
            onSave={(v) => onCellSave(sku, 'fator_transformacao', v)}
            onCancel={() => onSetEditState(null)}
          />
        )}
        {visibleColumns.estoque_atual && (
          <td className="px-2.5 py-2.5 text-right align-middle font-mono tabular-nums text-sm text-foreground">
            {sku.estoque_atual === null ||
            sku.estoque_atual === undefined ||
            sku.estoque_atual === 0 ? (
              <span className="text-muted-foreground">0</span>
            ) : (
              sku.estoque_atual
            )}
          </td>
        )}
        {visibleColumns.estoque_minimo && (
          <NumericCell
            sku={sku}
            field="estoque_minimo"
            editing={isEditing('estoque_minimo')}
            saving={isSaving}
            onStartEdit={() => onSetEditState({ id: sku.id, field: 'estoque_minimo' })}
            onSave={(v) => onCellSave(sku, 'estoque_minimo', v)}
            onCancel={() => onSetEditState(null)}
          />
        )}

        {/* Custo (currency) */}
        {visibleColumns.custo && (
          <td className="px-2.5 py-2.5 text-right align-middle">
            <span className="font-mono tabular-nums font-semibold text-foreground">
              {formatBRL(sku.custo)}
            </span>
            {sku.custo_fallback && (
              <span className="text-[11px] font-normal font-sans text-muted-foreground select-none ml-1">
                (última compra)
              </span>
            )}
          </td>
        )}

        {/* Destino */}
        {visibleColumns.destino && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <DestinoBadge
              value={sku.destino}
              filialIdToName={filialIdToName}
              todasFiliais={filiais}
            />
          </td>
        )}

        {/* Marca */}
        {visibleColumns.marca && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <EditableTextCell
              value={marcaLabel(sku, marcaIdToName)}
              editing={isEditing('marca')}
              saving={isSaving}
              onStartEdit={() => onSetEditState({ id: sku.id, field: 'marca' })}
              onSave={(v) => onMarcaCellSave(sku, v)}
              onCancel={() => onSetEditState(null)}
            />
          </td>
        )}

        {/* Item Pai */}
        {visibleColumns.item_pai && (
          <td className="px-2.5 py-2.5 align-middle text-sm text-foreground">
            <ItemPaiCell
              value={sku.item_pai}
              parentMap={parentMap}
              parentOptions={parentOptions}
              saving={isSaving}
              onSave={(v) => onCellSave(sku, 'item_pai', v)}
            />
          </td>
        )}

        {/* Qtd. Receitas (fator_derivacao) */}
        {visibleColumns.fator_derivacao && (
          <td className="px-2.5 py-2.5 align-middle">
            {isEmptyValue(sku.item_pai) ? (
              <div className="w-full text-center">
                <span className="text-muted-foreground">—</span>
              </div>
            ) : isEditing('fator_derivacao') ? (
              <div className="text-right font-mono tabular-nums text-sm text-foreground">
                <EditableNumberInput
                  value={sku.fator_derivacao ?? 1}
                  saving={isSaving}
                  onSave={(v) => onCellSave(sku, 'fator_derivacao', v)}
                  onCancel={() => onSetEditState(null)}
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onSetEditState({ id: sku.id, field: 'fator_derivacao' })}
                className="w-full text-right font-mono tabular-nums text-[0.875rem] text-foreground font-medium hover:bg-[hsl(210_20%_98%)] rounded px-1 py-1 min-h-[28px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              >
                {sku.fator_derivacao === null || sku.fator_derivacao === undefined
                  ? '1,00'
                  : new Intl.NumberFormat('pt-BR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(sku.fator_derivacao)}
              </button>
            )}
          </td>
        )}

        {/* Fornecedor */}
        {visibleColumns.fornecedor && (
          <td className="px-2.5 py-2.5 align-middle">
            <FornecedorCell
              sku={sku}
              fornecedores={fornecedores}
              saving={isSaving}
              onChange={(ids) => onFornecedorChange(sku, ids)}
            />
          </td>
        )}

        {/* Ativo */}
        {visibleColumns.ativo && (
          <td className="px-2.5 py-2.5 align-middle">
            <div className="flex items-center gap-1.5">
              <span
                className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                  sku.ativo ? 'bg-green-500' : 'bg-gray-400'
                }`}
              />
              <span className="text-sm text-foreground select-none">
                {sku.ativo ? 'Ativo' : 'Inativo'}
              </span>
            </div>
          </td>
        )}

        {/* Conta Estoque */}
        {visibleColumns.conta_estoque && (
          <td className="px-2.5 py-2.5 align-middle">
            <div className="flex items-center justify-center">
              <Switch
                checked={!!sku.conta_estoque}
                disabled
                title="Definido no Plano de Contas (conta de mesmo código)"
                onCheckedChange={(next) => onContaEstoqueToggle(sku, next)}
                aria-label={`Conta estoque do item ${sku.item}`}
                className={sku.conta_estoque ? 'data-[state=checked]:bg-primary' : ''}
              />
            </div>
          </td>
        )}
      </tr>
    )
  } catch (err) {
    console.warn('Erro ao renderizar linha da tabela de insumos:', err)
    const colSpan = visibleColumnDefsLength + 1
    return (
      <tr key={sku?.id || Math.random()} className="border-b border-border bg-card">
        <td colSpan={colSpan} className="px-2.5 py-2.5 text-center text-xs text-muted-foreground">
          Erro ao exibir este item
        </td>
      </tr>
    )
  }
})

/* ====================== inline editable cells ====================== */

interface EditableTextCellProps {
  value: string
  editing: boolean
  saving: boolean
  onStartEdit: () => void
  onSave: (v: string) => void
  onCancel: () => void
  className?: string
}

function EditableTextCell({
  value,
  editing,
  saving,
  onStartEdit,
  onSave,
  onCancel,
  className,
}: EditableTextCellProps) {
  const [draft, setDraft] = useState(value)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) {
      setDraft(value)
      requestAnimationFrame(() => inputRef.current?.select())
    }
  }, [editing, value])

  const commit = () => onSave(draft.trim())

  if (editing) {
    return (
      <div className="relative bg-white rounded shadow-[inset_0_0_0_2px_hsl(var(--primary))] px-2 py-1">
        <Input
          ref={inputRef}
          aria-label="Editar texto"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit()
            else if (e.key === 'Escape') onCancel()
          }}
          disabled={saving}
          className="min-h-[28px] h-8 border-0 outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 px-0 text-sm bg-transparent"
        />
        {saving && (
          <span className="insumos-spin absolute right-1.5 top-1/2 -translate-y-1/2 inline-block h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent" />
        )}
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={onStartEdit}
      aria-label={`Editar valor: ${value || 'vazio'}`}
      className={`w-full text-left px-2 py-0.5 rounded hover:bg-[hsl(210_20%_98%)] min-h-[28px] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md cursor-pointer truncate ${className || ''}`}
      title={value}
    >
      {isEmptyValue(value) ? <span className="text-muted-foreground">—</span> : value}
    </button>
  )
}

interface EditableSelectCellProps {
  value: string
  options: readonly string[]
  editing: boolean
  saving: boolean
  onStartEdit: () => void
  onSave: (v: string) => void
  onCancel: () => void
  badgeRender?: (value: string) => React.ReactNode
  /** when true the cell is not editable and shows a muted placeholder */
  disabled?: boolean
}

function EditableSelectCell({
  value,
  options,
  editing,
  saving,
  onStartEdit,
  onSave,
  onCancel,
  badgeRender,
  disabled,
}: EditableSelectCellProps) {
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    if (editing) setDraft(value)
  }, [editing, value])

  const commit = (val: string) => {
    setDraft(val)
    onSave(val)
  }

  if (disabled) {
    return (
      <div className="w-full text-left px-2 py-1 rounded min-h-[28px] text-muted-foreground">—</div>
    )
  }

  if (editing) {
    return (
      <Select
        value={draft || undefined}
        onValueChange={commit}
        onOpenChange={(open) => {
          if (!open) onCancel()
        }}
        open
      >
        <SelectTrigger
          aria-label="Opções de seleção"
          className="min-h-[28px] h-8 text-sm bg-white border-primary focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  if (badgeRender && value) {
    return (
      <button
        type="button"
        onClick={onStartEdit}
        aria-label={`Editar valor: ${value}`}
        className="w-full text-left px-1 py-0.5 rounded hover:bg-[hsl(210_20%_98%)] min-h-[28px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md cursor-pointer truncate"
        title={value}
      >
        {badgeRender(value)}
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onStartEdit}
      aria-label={`Editar valor: ${value || 'vazio'}`}
      className="w-full text-left px-2 py-0.5 rounded hover:bg-[hsl(210_20%_98%)] min-h-[28px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md cursor-pointer truncate"
      title={value}
    >
      {value || <span className="text-muted-foreground">—</span>}
    </button>
  )
}

/* Natureza badge */
function NaturezaBadge({ value }: { value: Natureza | string | null | undefined }) {
  const label = value || 'Insumo'
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-border bg-muted px-2 py-[2px] text-[11px] font-medium text-muted-foreground leading-none">
      <Lock className="w-3 h-3 shrink-0" />
      {label}
    </span>
  )
}

/* Sub-natureza badge */
const SUB_NATUREZA_FALLBACK: { bg: string; text: string; border: string } = {
  bg: 'hsl(215 16% 47% / 0.08)',
  text: 'hsl(215 20% 25%)',
  border: '1px solid hsl(215 16% 47% / 0.15)',
}

function SubNaturezaBadge({ value }: { value: SubNatureza | string | null | undefined }) {
  const s = value ? SUB_NATUREZA_STYLE[value as SubNatureza] : undefined
  const style = s ?? SUB_NATUREZA_FALLBACK
  const label = value || '—'
  return (
    <span
      className={SUB_NATUREZA_BADGE_CLASS}
      style={{ background: style.bg, color: style.text, border: style.border }}
    >
      {label}
    </span>
  )
}

/** Converts raw destino array or string into comma-separated names using filialIdToName cache. */
function destinoNames(
  value: string[] | string | undefined | null,
  filialIdToName?: Map<string, string>,
): string {
  if (!value) return ''
  const arr = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? value.split(',').map((s) => s.trim())
      : []
  if (arr.length === 0) return ''
  return arr
    .map((item) => (filialIdToName?.has(item) ? filialIdToName.get(item)! : item))
    .join(', ')
}

/* Destino badge */
function DestinoBadge({
  value,
  filialIdToName,
  todasFiliais,
}: {
  value: string[] | string
  filialIdToName?: Map<string, string>
  todasFiliais?: Filial[]
}) {
  if (!value) return <span className="text-muted-foreground">—</span>
  const arr = Array.isArray(value)
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? value.split(',').map((s) => s.trim())
      : []
  if (arr.length === 0) return <span className="text-muted-foreground">—</span>

  // Se houver filiais cadastradas no sistema e o item incluir "TODAS", "Ambas",
  // ou se contiver explicitamente todas as filiais ativas do cadastro:
  const ativasCount = todasFiliais ? todasFiliais.filter((f) => f.ativa !== false).length : 0
  const containsTodasWord = arr.some((item) => item === 'TODAS' || item === 'Ambas')

  const matchesAllByCount =
    todasFiliais &&
    ativasCount > 0 &&
    todasFiliais
      .filter((f) => f.ativa !== false)
      .every((f) =>
        arr.some(
          (item) => item === f.id || item === f.nome || item === 'TODAS' || item === 'Ambas',
        ),
      )

  if (containsTodasWord || matchesAllByCount) {
    const s = DESTINO_STYLE.Ambas
    return (
      <span
        className={BADGE_BADGE_CLASS}
        style={{ background: s.bg, color: s.text, border: s.border }}
      >
        TODAS
      </span>
    )
  }

  return (
    <div className="flex flex-wrap gap-1">
      {arr.map((item) => {
        const displayName = filialIdToName?.has(item) ? filialIdToName.get(item)! : item
        const s = DESTINO_STYLE[displayName] || DESTINO_STYLE[item] || DESTINO_STYLE.Ambas
        return (
          <span
            key={item}
            className={BADGE_BADGE_CLASS}
            style={{ background: s.bg, color: s.text, border: s.border }}
          >
            {displayName}
          </span>
        )
      })}
    </div>
  )
}
interface NumericCellProps {
  sku: SKU
  field: keyof SKU
  editing: boolean
  saving: boolean
  onStartEdit: () => void
  onSave: (v: number | null) => void
  onCancel: () => void
}

function NumericCell({
  sku,
  field,
  editing,
  saving,
  onStartEdit,
  onSave,
  onCancel,
}: NumericCellProps) {
  const raw = sku[field] as number
  return (
    <td className="px-2.5 py-2 text-right align-middle font-mono tabular-nums text-sm text-foreground">
      {editing ? (
        <EditableNumberInput value={raw} saving={saving} onSave={onSave} onCancel={onCancel} />
      ) : (
        <button
          type="button"
          onClick={onStartEdit}
          aria-label={`Editar ${String(field)}: ${raw ?? 0}`}
          className="w-full text-right font-mono tabular-nums text-foreground hover:bg-[hsl(210_20%_98%)] rounded px-1 py-0.5 min-h-[28px] inline-flex items-center justify-end focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md cursor-pointer"
        >
          {raw === null || raw === undefined || raw === 0 ? (
            <span className="text-muted-foreground">0</span>
          ) : (
            raw
          )}
        </button>
      )}
    </td>
  )
}

interface EditableNumberInputProps {
  value: number
  saving: boolean
  onSave: (v: number | null) => void
  onCancel: () => void
}

function EditableNumberInput({ value, saving, onSave, onCancel }: EditableNumberInputProps) {
  const [draft, setDraft] = useState<string>(
    value !== null && value !== undefined ? String(value) : '',
  )
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    requestAnimationFrame(() => inputRef.current?.select())
  }, [])

  const commit = () => {
    const trimmed = draft.trim()
    if (trimmed === '') {
      onSave(null)
      return
    }
    const num = Number(trimmed.replace(',', '.'))
    if (isNaN(num)) {
      onCancel()
      return
    }
    onSave(num)
  }

  return (
    <div className="relative bg-white rounded shadow-[inset_0_0_0_2px_hsl(var(--primary))] px-2 py-1">
      <Input
        ref={inputRef}
        aria-label="Editar número"
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          else if (e.key === 'Escape') onCancel()
        }}
        disabled={saving}
        className="min-h-[28px] h-8 border-0 outline-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 px-0 text-right font-mono tabular-nums text-sm bg-transparent"
      />
      {saving && (
        <span className="insumos-spin absolute left-1.5 top-1/2 -translate-y-1/2 inline-block h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent" />
      )}
    </div>
  )
}

/* ====================== item pai cell (combobox) ====================== */

interface ItemPaiCellProps {
  value: string | null | undefined
  parentMap: Map<string, string>
  parentOptions: SKU[]
  saving: boolean
  onSave: (v: string | null) => void
}

function ItemPaiCell({ value, parentMap, parentOptions, saving, onSave }: ItemPaiCellProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const parentName = value ? parentMap.get(value) : undefined

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return parentOptions
    return parentOptions.filter(
      (p) => String(p.codigo).toLowerCase().includes(q) || (p.item || '').toLowerCase().includes(q),
    )
  }, [parentOptions, query])

  const select = (id: string) => {
    onSave(id)
    setOpen(false)
    setQuery('')
  }

  const clear = () => {
    onSave(null)
    setOpen(false)
    setQuery('')
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={saving}
          className="w-full text-left px-2 py-0.5 rounded hover:bg-[hsl(210_20%_98%)] min-h-[28px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md cursor-pointer truncate text-sm text-foreground"
          aria-label="Editar item pai"
        >
          {saving ? (
            <span className="insumos-spin inline-block h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent" />
          ) : parentName ? (
            <span className="inline-flex items-center gap-1.5 truncate text-[0.8rem] text-foreground font-medium">
              <Link2 className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{parentName}</span>
            </span>
          ) : (
            <span className="block w-full text-center text-muted-foreground">—</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-72 p-2 bg-popover border border-border rounded-lg shadow-[0_4px_12px_rgba(0,0,0,0.15)]"
        align="start"
        style={{ maxHeight: '320px', overflowY: 'auto' }}
      >
        <Input
          id="item-pai-popover-search"
          aria-label="Buscar item pai por código ou nome"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar por código ou nome..."
          className="min-h-[44px] h-11 w-full text-sm mb-2 rounded-md border-border px-3 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          autoFocus
        />
        <div className="space-y-0.5">
          {filtered.length === 0 ? (
            <p className="text-xs text-muted-foreground px-3 py-2">
              Nenhum item elegível encontrado.
            </p>
          ) : (
            filtered.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => select(p.id)}
                aria-label={`Selecionar item pai ${p.codigo} - ${p.item}`}
                className={`w-full min-h-[44px] text-left px-3 py-2 rounded hover:bg-accent text-sm cursor-pointer inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md ${
                  value === p.id ? 'bg-accent font-medium' : ''
                }`}
              >
                <span className="font-mono text-muted-foreground">{p.codigo}</span>
                {' — '}
                <span className="text-foreground">{p.item}</span>
              </button>
            ))
          )}
        </div>
        {value && (
          <button
            type="button"
            onClick={clear}
            aria-label="Remover item pai"
            className="mt-1 min-h-[44px] w-full text-left text-sm text-destructive hover:underline px-3 py-2 border-t border-border inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            Remover
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}

/* ====================== fornecedor cell ====================== */

interface FornecedorCellProps {
  sku: SKU
  fornecedores: Fornecedor[]
  saving: boolean
  onChange: (ids: string[]) => void
}

function FornecedorCell({ sku, fornecedores, saving, onChange }: FornecedorCellProps) {
  const [open, setOpen] = useState(false)
  const [searchFornecedor, setSearchFornecedor] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const selected = sku.fornecedor || []
  const selectedNames = fornecedores.filter((f) => selected.includes(f.id)).map((f) => f.nome)

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchFornecedor.trim().toLowerCase())
    }, 300)
    return () => clearTimeout(handler)
  }, [searchFornecedor])

  const filteredFornecedores = useMemo(() => {
    if (!debouncedSearch) return fornecedores
    return fornecedores.filter((f) => (f.nome || '').toLowerCase().includes(debouncedSearch))
  }, [fornecedores, debouncedSearch])

  const displayedFornecedores = useMemo(() => {
    return filteredFornecedores.slice(0, 50)
  }, [filteredFornecedores])

  const toggle = (id: string) => {
    if (selected.includes(id)) {
      onChange(selected.filter((x) => x !== id))
    } else {
      onChange([...selected, id])
    }
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) {
          setSearchFornecedor('')
          setDebouncedSearch('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={saving}
          className="text-xs px-2 py-0.5 rounded hover:bg-[hsl(210_20%_98%)] min-h-[44px] md:min-h-[28px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md text-foreground w-full text-left cursor-pointer"
          aria-label="Editar fornecedores"
        >
          {saving ? (
            <span className="insumos-spin inline-block h-3.5 w-3.5 rounded-full border-2 border-primary border-t-transparent" />
          ) : selected.length > 0 ? (
            <span className="inline-flex items-center rounded-full border border-border bg-secondary px-2 py-0.25 text-[11px] font-medium text-secondary-foreground">
              {selected.length} forn.
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-2 py-1">
          Fornecedores
        </div>
        <div className="px-1 pb-2">
          <Input
            autoFocus
            id="cell-fornecedor-search"
            aria-label="Buscar fornecedor"
            type="text"
            placeholder="Buscar fornecedor..."
            value={searchFornecedor}
            onChange={(e) => setSearchFornecedor(e.target.value)}
            className="min-h-[44px] h-11 text-xs rounded-md border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          />
        </div>
        <div className="max-h-60 overflow-y-auto space-y-1">
          {filteredFornecedores.length === 0 ? (
            <p className="text-xs text-muted-foreground px-2 py-2">
              {fornecedores.length === 0
                ? 'Nenhum fornecedor cadastrado.'
                : 'Nenhum fornecedor encontrado.'}
            </p>
          ) : (
            displayedFornecedores.map((f) => {
              const checked = selected.includes(f.id)
              return (
                <label
                  key={f.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px]"
                >
                  <Checkbox
                    checked={checked}
                    aria-label={`Fornecedor ${f.nome}`}
                    onCheckedChange={() => toggle(f.id)}
                  />
                  <span className="text-xs text-foreground truncate">{f.nome}</span>
                </label>
              )
            })
          )}
        </div>
        {filteredFornecedores.length > 50 && (
          <p className="text-[11px] text-muted-foreground px-2 pt-2 border-t border-border">
            Mostrando 50 de {filteredFornecedores.length} fornecedores. Use a busca para filtrar.
          </p>
        )}
        {selectedNames.length > 0 && (
          <div className="mt-2 pt-2 border-t border-border px-2">
            <p className="text-[10px] text-muted-foreground">
              Selecionados: {selectedNames.join(', ')}
            </p>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}

/* ====================== mobile card ====================== */

interface MobileCardProps {
  sku: SKU
  fornecedores: Fornecedor[]
  parentMap: Map<string, string>
  naturezaIdToName?: Map<string, string>
  subNaturezaIdToName?: Map<string, string>
  marcaIdToName?: Map<string, string>
  filialIdToName?: Map<string, string>
  saving: boolean
  flashing: boolean
  selected: boolean
  onToggleSelect: () => void
  onToggleAtivo: (next: boolean) => void
  onContaEstoqueToggle: (next: boolean) => void
  onFornecedorChange: (ids: string[]) => void
}

function MobileCard({
  sku,
  fornecedores,
  parentMap,
  naturezaIdToName,
  subNaturezaIdToName,
  marcaIdToName,
  filialIdToName,
  saving,
  flashing,
  selected,
  onToggleSelect,
  onToggleAtivo,
  onContaEstoqueToggle,
  onFornecedorChange,
}: MobileCardProps) {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const natLabel = naturezaLabel(sku, naturezaIdToName)
  const subNatLabel = subNaturezaLabel(sku, subNaturezaIdToName)
  const mcLabel = marcaLabel(sku, marcaIdToName)

  return (
    <div
      onClick={() => navigate(`/insumos/${sku.id}`)}
      className={`border border-border rounded-lg p-4 mb-3 cursor-pointer hover:bg-muted/30 bg-card transition-colors ${
        flashing ? 'animate-fade-in' : ''
      }`}
    >
      <div className="space-y-2">
        {/* nome do item */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="text-base font-medium text-foreground line-clamp-2">
              {sku.item || <span className="text-muted-foreground">—</span>}
            </span>
          </div>
          <div onClick={(e) => e.stopPropagation()}>
            <Checkbox
              checked={selected}
              onCheckedChange={onToggleSelect}
              aria-label={`Selecionar item ${sku.codigo}`}
              className="data-[state=checked]:bg-primary data-[state=checked]:text-white shrink-0"
            />
          </div>
        </div>

        {/* badge de Natureza e ponto de status */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <NaturezaBadge value={natLabel} />
            <DestinoBadge value={sku.destino} filialIdToName={filialIdToName} />
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                sku.ativo ? 'bg-green-500' : 'bg-gray-400'
              }`}
            />
            <span className="text-xs text-muted-foreground select-none">
              {sku.ativo ? 'Ativo' : 'Inativo'}
            </span>
          </div>
        </div>

        {/* grid grid-cols-2 gap-2: custo e estoque mínimo */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="space-y-0.5">
            <span className="text-xs text-muted-foreground">Custo médio (4 meses)</span>
            <div className="text-sm font-medium font-mono text-foreground flex items-baseline gap-1">
              <span>{formatBRL(sku.custo)}</span>
              {sku.custo_fallback && (
                <span className="text-[11px] font-sans font-normal text-muted-foreground select-none">
                  (última compra)
                </span>
              )}
            </div>
          </div>
          <div className="space-y-0.5">
            <span className="text-xs text-muted-foreground">Estoque Mínimo</span>
            <div className="text-sm font-medium text-foreground">
              {sku.estoque_minimo !== null && sku.estoque_minimo !== undefined
                ? sku.estoque_minimo
                : '—'}
            </div>
          </div>
        </div>

        <Collapsible open={open} onOpenChange={setOpen} onClick={(e) => e.stopPropagation()}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              aria-label={open ? `Recolher detalhes de ${sku.item}` : `Ver detalhes de ${sku.item}`}
              className="w-full flex items-center justify-between text-left text-[0.8rem] text-muted-foreground hover:text-foreground hover:underline py-2 border-t border-border mt-2 min-h-[44px] focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              Ver detalhes
              <ChevronDown
                className={`insumos-mobile-chevron w-4 h-4 transition-transform duration-200 ${
                  open ? 'rotate-180' : ''
                }`}
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <MobileField label="Código" value={sku.codigo} />
              <div className="space-y-0.5">
                <span className="text-[0.7rem] uppercase text-muted-foreground">Sub-natureza</span>
                <div>
                  {subNatLabel ? (
                    <SubNaturezaBadge value={subNatLabel as SubNatureza} />
                  ) : (
                    <span className="text-sm text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              <div className="space-y-0.5">
                <span className="text-[0.7rem] uppercase text-muted-foreground">Item Pai</span>
                <div className="text-[0.875rem] text-foreground font-medium">
                  {sku.item_pai ? (
                    parentMap.get(sku.item_pai) || '—'
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              <div className="space-y-0.5">
                <span className="text-[0.7rem] uppercase text-muted-foreground">Qtd. Receitas</span>
                <div className="text-[0.875rem] font-mono tabular-nums text-foreground">
                  {sku.item_pai ? (
                    sku.fator_derivacao === null || sku.fator_derivacao === undefined ? (
                      '1,00'
                    ) : (
                      new Intl.NumberFormat('pt-BR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      }).format(sku.fator_derivacao)
                    )
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </div>
              </div>
              <MobileField label="Grupo" value={sku.grupo} className="text-xs" />
              <MobileField label="Subgrupo" value={sku.subgrupo} />
              <MobileField label="Unid. Compra" value={sku.unidade_compra} />
              <MobileField label="Unid. Consumo" value={sku.unidade_consumo} />
              <MobileField label="Unid. Contagem" value={sku.unidade_contagem} />
              <MobileField label="FCCE" value={sku.fator_conversao_compra} />
              <MobileField label="FC Perda" value={sku.fator_correcao} />
              <MobileField label="FC Contagem" value={sku.fator_conversao_estoque} />
              <MobileField label="FC Ganho" value={sku.fator_transformacao} />
              <MobileField label="Marca" value={mcLabel} />
            </div>

            {/* switches */}
            <div className="flex items-center justify-between pt-2 border-t border-border">
              <span className="text-xs text-muted-foreground">Ativo</span>
              <Switch
                checked={!!sku.ativo}
                disabled={saving}
                onCheckedChange={onToggleAtivo}
                aria-label={`Ativar item ${sku.item}`}
                className={sku.ativo ? 'data-[state=checked]:bg-primary' : ''}
              />
            </div>
            <div className="flex items-center justify-between">
              <span className="text-xs text-muted-foreground">Conta Estoque</span>
              <Switch
                checked={!!sku.conta_estoque}
                disabled
                title="Definido no Plano de Contas (conta de mesmo código)"
                onCheckedChange={onContaEstoqueToggle}
                aria-label={`Conta estoque do item ${sku.item}`}
                className={sku.conta_estoque ? 'data-[state=checked]:bg-primary' : ''}
              />
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-[0.7rem] uppercase text-muted-foreground">Fornecedores</span>
              <FornecedorCell
                sku={sku}
                fornecedores={fornecedores}
                saving={saving}
                onChange={onFornecedorChange}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </div>
    </div>
  )
}

function MobileField({
  label,
  value,
  className,
}: {
  label: string
  value: unknown
  className?: string
}) {
  return (
    <div className="space-y-0.5">
      <span className="text-[0.7rem] uppercase text-muted-foreground">{label}</span>
      <div className={`text-sm text-foreground ${className || ''}`}>
        {isEmptyValue(value) ? '—' : String(value)}
      </div>
    </div>
  )
}

/* ====================== fornecedor picker (bulk edit) ====================== */

interface BulkFornecedorPickerProps {
  bulkFornecedores: string[]
  setBulkFornecedores: React.Dispatch<React.SetStateAction<string[]>>
  fornecedores: Fornecedor[]
}

function BulkFornecedorPicker({
  bulkFornecedores,
  setBulkFornecedores,
  fornecedores,
}: BulkFornecedorPickerProps) {
  const [open, setOpen] = useState(false)
  const [searchFornecedor, setSearchFornecedor] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchFornecedor.trim().toLowerCase())
    }, 300)
    return () => clearTimeout(handler)
  }, [searchFornecedor])

  const filteredFornecedores = useMemo(() => {
    if (!debouncedSearch) return fornecedores
    return fornecedores.filter((f) => (f.nome || '').toLowerCase().includes(debouncedSearch))
  }, [fornecedores, debouncedSearch])

  const displayedFornecedores = useMemo(() => {
    return filteredFornecedores.slice(0, 50)
  }, [filteredFornecedores])

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen)
        if (!nextOpen) {
          setSearchFornecedor('')
          setDebouncedSearch('')
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label="Selecionar fornecedores para edição em massa"
          className="min-h-[44px] h-11 w-[210px] rounded-lg border-border justify-start text-sm focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
        >
          {bulkFornecedores.length > 0
            ? `${bulkFornecedores.length} selecionado(s)`
            : 'Selecionar fornecedores'}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72 p-2" align="start">
        <div className="px-1 pb-2">
          <Input
            autoFocus
            id="bulk-fornecedor-search"
            aria-label="Buscar fornecedor"
            type="text"
            placeholder="Buscar fornecedor..."
            value={searchFornecedor}
            onChange={(e) => setSearchFornecedor(e.target.value)}
            className="min-h-[44px] h-11 text-xs rounded-md border-border focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          />
        </div>
        <div className="max-h-60 overflow-y-auto space-y-1">
          {filteredFornecedores.length === 0 ? (
            <p className="text-xs text-muted-foreground px-2 py-2">
              {fornecedores.length === 0
                ? 'Nenhum fornecedor cadastrado.'
                : 'Nenhum fornecedor encontrado.'}
            </p>
          ) : (
            displayedFornecedores.map((f) => {
              const checked = bulkFornecedores.includes(f.id)
              return (
                <label
                  key={f.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px]"
                >
                  <Checkbox
                    checked={checked}
                    aria-label={`Fornecedor ${f.nome}`}
                    onCheckedChange={() =>
                      setBulkFornecedores((prev) =>
                        prev.includes(f.id) ? prev.filter((x) => x !== f.id) : [...prev, f.id],
                      )
                    }
                  />
                  <span className="text-xs text-foreground truncate">{f.nome}</span>
                </label>
              )
            })
          )}
        </div>
        {filteredFornecedores.length > 50 && (
          <p className="text-[11px] text-muted-foreground px-2 pt-2 border-t border-border">
            Mostrando 50 de {filteredFornecedores.length} fornecedores. Use a busca para filtrar.
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}
