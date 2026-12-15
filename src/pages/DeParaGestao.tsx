import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import {
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Plus,
  Search,
  Loader2,
  Edit2,
  PowerOff,
  Power,
  RotateCcw,
  Layers,
  Check,
  ChevronsUpDown,
  Download,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { ToastAction } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import {
  listDeparaItens,
  createDeparaItem,
  updateDeparaItem,
  deactivateDeparaItem,
  reactivateDeparaItem,
  type DeparaItem,
  type DeparaConfianca,
} from '@/services/depara'
import { cn } from '@/lib/utils'

interface SimpleFornecedor {
  id: string
  nome: string
  cnpj?: string
}

interface SimpleSku {
  id: string
  codigo: number
  item: string
}

// Remote search combobox for Fornecedor
function FornecedorRemoteSelect({
  value,
  onChange,
  disabled,
  hasError,
  placeholder = 'Selecione o fornecedor...',
  ariaLabel = 'Selecionar fornecedor',
  selectedDisplay,
}: {
  value: string
  onChange: (id: string, fornecedor?: SimpleFornecedor) => void
  disabled?: boolean
  hasError?: boolean
  placeholder?: string
  ariaLabel?: string
  selectedDisplay?: SimpleFornecedor | null
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<SimpleFornecedor[]>([])
  const [loading, setLoading] = useState(false)

  // Fetch initial/searched fornecedores
  const fetchOptions = useCallback(async (query: string) => {
    setLoading(true)
    try {
      const filterParts: string[] = []
      if (query.trim()) {
        const escaped = query.trim().replace(/'/g, "\\'")
        filterParts.push(
          `(nome ~ '${escaped}' || razao_social ~ '${escaped}' || cnpj ~ '${escaped}')`,
        )
      }
      const filter = filterParts.join(' && ')
      const res = await pb.collection('fornecedores').getList<SimpleFornecedor>(1, 50, {
        filter,
        sort: 'nome',
        fields: 'id,nome,cnpj',
        requestKey: null,
      })
      setItems(res.items)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      fetchOptions(search)
    }
  }, [open, search, fetchOptions])

  const selectedItem = useMemo(() => {
    if (!value) return null
    const found = items.find((it) => it.id === value)
    if (found) return found
    if (selectedDisplay && selectedDisplay.id === value) return selectedDisplay
    return null
  }, [value, items, selectedDisplay])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'flex h-10 w-full items-center justify-between rounded-md border border-input bg-card px-3 py-2 text-sm text-left transition-colors',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            hasError && 'border-destructive focus-visible:ring-destructive',
            disabled && 'opacity-50 cursor-not-allowed bg-muted/30',
          )}
        >
          <span
            className={selectedItem ? 'text-foreground truncate' : 'text-muted-foreground truncate'}
          >
            {selectedItem ? selectedItem.nome : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[320px] p-2 shadow-lg z-[100]">
        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome ou CNPJ..."
            className="h-9 w-full rounded-md pl-9 text-xs"
            autoFocus
          />
        </div>
        <div className="max-h-60 overflow-y-auto space-y-0.5">
          {loading ? (
            <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              Carregando fornecedores...
            </div>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Nenhum fornecedor encontrado.
            </p>
          ) : (
            items.map((f) => {
              const isSelected = value === f.id
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    onChange(isSelected ? '' : f.id, isSelected ? undefined : f)
                    setOpen(false)
                    setSearch('')
                  }}
                  className={cn(
                    'flex w-full items-center justify-between py-2 px-2.5 text-xs rounded-sm hover:bg-muted/50 cursor-pointer text-left transition-colors min-h-[36px]',
                    isSelected && 'bg-muted/60 font-medium',
                  )}
                >
                  <div className="truncate pr-2">
                    <p className="font-medium text-foreground truncate">{f.nome}</p>
                    {f.cnpj && (
                      <p className="text-[11px] text-muted-foreground truncate">{f.cnpj}</p>
                    )}
                  </div>
                  {isSelected && <Check className="w-4 h-4 shrink-0 text-primary" />}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// Remote search combobox for SKU (Conta/Insumo)
function SkuRemoteSelect({
  value,
  onChange,
  disabled,
  hasError,
  placeholder = 'Selecione o insumo (código + nome)...',
  ariaLabel = 'Selecionar insumo',
  selectedDisplay,
}: {
  value: string
  onChange: (id: string, sku?: SimpleSku) => void
  disabled?: boolean
  hasError?: boolean
  placeholder?: string
  ariaLabel?: string
  selectedDisplay?: SimpleSku | null
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [items, setItems] = useState<SimpleSku[]>([])
  const [loading, setLoading] = useState(false)

  const fetchOptions = useCallback(async (query: string) => {
    setLoading(true)
    try {
      const filterParts: string[] = []
      if (query.trim()) {
        const escaped = query.trim().replace(/'/g, "\\'")
        const isNum = !isNaN(Number(escaped))
        if (isNum) {
          filterParts.push(`(codigo = ${escaped} || item ~ '${escaped}')`)
        } else {
          filterParts.push(`item ~ '${escaped}'`)
        }
      }
      const filter = filterParts.join(' && ')
      const res = await pb.collection('skus').getList<SimpleSku>(1, 50, {
        filter,
        sort: 'codigo',
        fields: 'id,codigo,item',
        requestKey: null,
      })
      setItems(res.items)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (open) {
      fetchOptions(search)
    }
  }, [open, search, fetchOptions])

  const selectedItem = useMemo(() => {
    if (!value) return null
    const found = items.find((it) => it.id === value)
    if (found) return found
    if (selectedDisplay && selectedDisplay.id === value) return selectedDisplay
    return null
  }, [value, items, selectedDisplay])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          className={cn(
            'flex h-10 w-full items-center justify-between rounded-md border border-input bg-card px-3 py-2 text-sm text-left transition-colors',
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            hasError && 'border-destructive focus-visible:ring-destructive',
            disabled && 'opacity-50 cursor-not-allowed bg-muted/30',
          )}
        >
          <span
            className={selectedItem ? 'text-foreground truncate' : 'text-muted-foreground truncate'}
          >
            {selectedItem ? `${selectedItem.codigo} — ${selectedItem.item}` : placeholder}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[360px] p-2 shadow-lg z-[100]">
        <div className="relative mb-2">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por código ou descrição..."
            className="h-9 w-full rounded-md pl-9 text-xs"
            autoFocus
          />
        </div>
        <div className="max-h-60 overflow-y-auto space-y-0.5">
          {loading ? (
            <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin mr-2" />
              Carregando insumos...
            </div>
          ) : items.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Nenhum insumo encontrado.
            </p>
          ) : (
            items.map((sku) => {
              const isSelected = value === sku.id
              return (
                <button
                  key={sku.id}
                  type="button"
                  onClick={() => {
                    onChange(isSelected ? '' : sku.id, isSelected ? undefined : sku)
                    setOpen(false)
                    setSearch('')
                  }}
                  className={cn(
                    'flex w-full items-center justify-between py-2 px-2.5 text-xs rounded-sm hover:bg-muted/50 cursor-pointer text-left transition-colors min-h-[36px]',
                    isSelected && 'bg-muted/60 font-medium',
                  )}
                >
                  <div className="truncate pr-2">
                    <span className="font-mono font-semibold text-primary mr-1.5 tabular-nums">
                      {sku.codigo}
                    </span>
                    <span className="text-foreground">{sku.item}</span>
                  </div>
                  {isSelected && <Check className="w-4 h-4 shrink-0 text-primary" />}
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}

// Confiança badge
function ConfiancaBadge({ value }: { value?: DeparaConfianca }) {
  if (value === 'auto') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
        <span
          className="w-1.5 h-1.5 rounded-full bg-emerald-600 dark:bg-emerald-400 shrink-0"
          aria-hidden="true"
        />
        Automática
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
      <span
        className="w-1.5 h-1.5 rounded-full bg-amber-600 dark:bg-amber-400 shrink-0"
        aria-hidden="true"
      />
      Manual
    </span>
  )
}

interface FormState {
  fornecedor: string
  sku: string
  codigo_xml: string
  descricao_xml: string
  unidade_xml: string
  fator_conversao: number
  confianca: DeparaConfianca
  ativo: boolean
}

const initialFormState: FormState = {
  fornecedor: '',
  sku: '',
  codigo_xml: '',
  descricao_xml: '',
  unidade_xml: '',
  fator_conversao: 1,
  confianca: 'manual',
  ativo: true,
}

export default function DeParaGestao() {
  const { toast } = useToast()

  // Filters
  const [fornecedorFilter, setFornecedorFilter] = useState('')
  const [selectedFornecedorFilterObj, setSelectedFornecedorFilterObj] =
    useState<SimpleFornecedor | null>(null)
  const [confiancaFilter, setConfiancaFilter] = useState<'Todas' | 'auto' | 'manual'>('Todas')
  const [statusFilter, setStatusFilter] = useState<'Todos' | 'Ativos' | 'Inativos'>('Todos')
  const [searchFilter, setSearchFilter] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')

  // Pagination & Sorting
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(20)
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc') // default descending

  // Data state
  const [items, setItems] = useState<DeparaItem[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [hasError, setHasError] = useState(false)

  // Dialogs
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<DeparaItem | null>(null)
  const [form, setForm] = useState<FormState>(initialFormState)
  const [formTouched, setFormTouched] = useState(false)
  const [dialogSubmitting, setDialogSubmitting] = useState(false)

  // Deactivate confirmation dialog
  const [deactivateItem, setDeactivateItem] = useState<DeparaItem | null>(null)
  const [deactivating, setDeactivating] = useState(false)

  // Debounce search filter input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchFilter)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchFilter])

  // Reset page on filter changes
  useEffect(() => {
    setPage(1)
  }, [fornecedorFilter, confiancaFilter, statusFilter, debouncedSearch])

  // Load items with single automatic retry on failure
  const loadData = useCallback(
    async (isRetry = false) => {
      setLoading(true)
      setHasError(false)
      try {
        const result = await listDeparaItens({
          page,
          perPage,
          fornecedorId: fornecedorFilter || undefined,
          confianca: confiancaFilter,
          status: statusFilter,
          search: debouncedSearch,
          sortOrder,
        })
        setItems(result.items)
        setTotalItems(result.totalItems)
        setTotalPages(result.totalPages)
        setHasError(false)
      } catch {
        if (!isRetry) {
          // Automatic single retry
          try {
            const result = await listDeparaItens({
              page,
              perPage,
              fornecedorId: fornecedorFilter || undefined,
              confianca: confiancaFilter,
              status: statusFilter,
              search: debouncedSearch,
              sortOrder,
            })
            setItems(result.items)
            setTotalItems(result.totalItems)
            setTotalPages(result.totalPages)
            setHasError(false)
            return
          } catch {
            // Fall through to error
          }
        }
        setHasError(true)
        toast({
          variant: 'destructive',
          title: 'Erro',
          description: 'Não foi possível carregar as associações',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => loadData(false)}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoading(false)
      }
    },
    [
      page,
      perPage,
      fornecedorFilter,
      confiancaFilter,
      statusFilter,
      debouncedSearch,
      sortOrder,
      toast,
    ],
  )

  const loadDataRef = useRef(loadData)
  loadDataRef.current = loadData

  useEffect(() => {
    loadDataRef.current()
  }, [page, perPage, fornecedorFilter, confiancaFilter, statusFilter, debouncedSearch, sortOrder])

  // ---- EXPORTAÇÃO (backup antes de zerar a base) ----
  //
  // O de-para é a memória do sistema: é o que faz a próxima nota do mesmo
  // fornecedor entrar resolvida. Zerar sem backup é perder meses de
  // aprendizado. Este botão leva TODOS os registros (não só a página atual)
  // para um .xlsx com as colunas que importam para re-semear depois.
  const [exportando, setExportando] = useState(false)

  const exportarTudo = async () => {
    setExportando(true)
    try {
      // Import dinâmico e TIPADO: `xlsx` já está nas dependências e é usado em
      // Importar.tsx. O tipo evita o erro de `tsc` no CI (o build do Skip não
      // roda typecheck, então isso só apareceria depois, no GitHub).
      const XLSX: typeof import('xlsx') = await import('xlsx')
      const res = await pb.collection('depara_itens').getFullList({
        expand: 'fornecedor,sku',
        sort: 'created',
        requestKey: null,
      })

      const linhas = res.map((r: any) => {
        const forn = r.expand?.fornecedor
        const sku = r.expand?.sku
        return {
          fornecedor_nome: forn?.nome || '',
          fornecedor_cnpj: forn?.cnpj || '',
          codigo_xml: r.codigo_xml || '',
          descricao_xml: r.descricao_xml || '',
          sku_codigo: sku?.codigo ?? '',
          sku_item: sku?.item || '',
          unidade_xml: r.unidade_xml || '',
          unidade_estoque: r.unidade_estoque || '',
          fator_conversao: r.fator_conversao ?? '',
          direcao: r.direcao || 'multiplicar',
          fator_origem: r.fator_origem || '',
          divergencia_xml: r.divergencia_xml ?? '',
          revisar: r.revisar ? 'sim' : '',
          confianca: r.confianca || '',
          usos: r.usos ?? 0,
          ativo: r.ativo ? 'sim' : 'nao',
          created: r.created || '',
          id: r.id,
        }
      })

      const ws = XLSX.utils.json_to_sheet(linhas)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'de-para')
      const agora = new Date().toISOString().slice(0, 10)
      XLSX.writeFile(wb, `de-para_${agora}_${linhas.length}registros.xlsx`)

      toast({
        title: 'Exportação concluída',
        description: `${linhas.length} registros salvos. Guarde o arquivo antes de zerar a base.`,
      })
    } catch (err) {
      console.error('[DeParaGestao] erro ao exportar:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível exportar',
        description: 'Nada foi alterado na base. Tente novamente.',
      })
    } finally {
      setExportando(false)
    }
  }

  // Toggle sort on usos column
  const toggleUsosSort = () => {
    setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))
  }

  // Open Create Dialog
  const handleOpenCreate = () => {
    setEditingItem(null)
    setForm(initialFormState)
    setFormTouched(false)
    setDialogOpen(true)
  }

  // Open Edit Dialog
  const handleOpenEdit = (item: DeparaItem) => {
    setEditingItem(item)
    setForm({
      fornecedor: item.fornecedor,
      sku: item.sku,
      codigo_xml: item.codigo_xml || '',
      descricao_xml: item.descricao_xml || '',
      unidade_xml: item.unidade_xml || '',
      fator_conversao: item.fator_conversao ?? 1,
      confianca: item.confianca || 'manual',
      ativo: item.ativo ?? true,
    })
    setFormTouched(false)
    setDialogOpen(true)
  }

  // Submit Create or Edit
  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormTouched(true)

    // PT-BR Validation
    if (!form.fornecedor.trim() || !form.sku.trim()) {
      return
    }

    setDialogSubmitting(true)
    try {
      if (editingItem) {
        await updateDeparaItem(editingItem.id, {
          fornecedor: form.fornecedor,
          sku: form.sku,
          codigo_xml: form.codigo_xml,
          descricao_xml: form.descricao_xml,
          unidade_xml: form.unidade_xml,
          fator_conversao: Number(form.fator_conversao) || 1,
          confianca: form.confianca,
          ativo: form.ativo,
        })
        toast({
          title: 'Associação atualizada',
          description: 'A associação foi atualizada com sucesso.',
        })
      } else {
        await createDeparaItem({
          fornecedor: form.fornecedor,
          sku: form.sku,
          codigo_xml: form.codigo_xml,
          descricao_xml: form.descricao_xml,
          unidade_xml: form.unidade_xml,
          fator_conversao: Number(form.fator_conversao) || 1,
          confianca: form.confianca,
          ativo: form.ativo,
        })
        toast({
          title: 'Associação criada',
          description: 'A nova associação foi salva com sucesso.',
        })
      }
      setDialogOpen(false)
      loadData(false)
    } catch (err: unknown) {
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar associação',
        description: err instanceof Error ? err.message : 'Verifique os dados e tente novamente.',
      })
    } finally {
      setDialogSubmitting(false)
    }
  }

  // Deactivate action
  const handleConfirmDeactivate = async () => {
    if (!deactivateItem) return
    setDeactivating(true)
    try {
      await deactivateDeparaItem(deactivateItem.id)
      toast({
        title: 'Associação desativada',
        description: 'A associação foi desativada com sucesso.',
      })
      setDeactivateItem(null)
      loadData(false)
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro ao desativar',
        description: 'Não foi possível desativar a associação. Tente novamente.',
      })
    } finally {
      setDeactivating(false)
    }
  }

  // Reactivate action
  const handleReactivate = async (item: DeparaItem) => {
    try {
      await reactivateDeparaItem(item.id)
      toast({
        title: 'Associação reativada',
        description: 'A associação foi reativada com sucesso.',
      })
      loadData(false)
    } catch {
      toast({
        variant: 'destructive',
        title: 'Erro ao reativar',
        description: 'Não foi possível reativar a associação. Tente novamente.',
      })
    }
  }

  // Validation flags for form
  const fornecedorInvalid = formTouched && !form.fornecedor.trim()
  const skuInvalid = formTouched && !form.sku.trim()

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
            Gestão do De-Para
          </h1>
          <p className="text-xs md:text-sm text-muted-foreground mt-1">
            Gerencie o mapeamento automático e manual de itens importados de XML para Conta/Insumo.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={exportarTudo}
            disabled={exportando}
            aria-label="Exportar todos os registros para planilha"
            className="h-10 px-4 gap-2"
          >
            {exportando ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            Exportar
          </Button>
          <Button
            type="button"
            onClick={handleOpenCreate}
            disabled={loading && items.length === 0}
            aria-label="Nova associação"
            className="h-10 px-4 font-semibold gap-2 shadow-xs focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {loading && items.length === 0 ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Plus className="w-4 h-4" />
            )}
            Nova associação
          </Button>
        </div>
      </div>

      {/* Filter Row */}
      <div className="p-3.5 rounded-lg bg-card border border-border shadow-xs">
        <div className="flex flex-wrap items-end gap-3">
          {/* Fornecedor Remote Combobox */}
          <div className="flex-1 min-w-[200px]">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Fornecedor
            </label>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <FornecedorRemoteSelect
                  value={fornecedorFilter}
                  onChange={(id, forn) => {
                    setFornecedorFilter(id)
                    setSelectedFornecedorFilterObj(forn || null)
                  }}
                  selectedDisplay={selectedFornecedorFilterObj}
                  placeholder="Todos os fornecedores"
                  ariaLabel="Filtrar por fornecedor"
                />
              </div>
              {fornecedorFilter && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setFornecedorFilter('')
                    setSelectedFornecedorFilterObj(null)
                  }}
                  aria-label="Limpar filtro de fornecedor"
                  className="h-10 px-2.5 text-xs text-muted-foreground hover:text-foreground shrink-0"
                >
                  Limpar
                </Button>
              )}
            </div>
          </div>

          {/* Confiança Select */}
          <div className="w-full sm:w-44 shrink-0">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Confiança
            </label>
            <Select
              value={confiancaFilter}
              onValueChange={(val) => setConfiancaFilter(val as 'Todas' | 'auto' | 'manual')}
            >
              <SelectTrigger aria-label="Filtrar por confiança" className="h-10 text-sm bg-card">
                <SelectValue placeholder="Todas" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todas">Todas</SelectItem>
                <SelectItem value="auto">Automática</SelectItem>
                <SelectItem value="manual">Manual</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Status Select */}
          <div className="w-full sm:w-40 shrink-0">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Status</label>
            <Select
              value={statusFilter}
              onValueChange={(val) => setStatusFilter(val as 'Todos' | 'Ativos' | 'Inativos')}
            >
              <SelectTrigger aria-label="Filtrar por status" className="h-10 text-sm bg-card">
                <SelectValue placeholder="Todos" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Todos">Todos</SelectItem>
                <SelectItem value="Ativos">Ativos</SelectItem>
                <SelectItem value="Inativos">Inativos</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Search XML (codigo_xml or descricao_xml) */}
          <div className="flex-1 min-w-[220px]">
            <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
              Código ou Descrição XML
            </label>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                type="text"
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Buscar código ou descrição..."
                aria-label="Buscar por código ou descrição XML"
                className="h-10 pl-9 text-sm"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Content Area */}
      {loading ? (
        /* STATE 1: LOADING (Skeletons) */
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="hidden md:block overflow-x-auto">
            {/* `.grafite-head` no <table>: o seletor e `.grafite-head > thead`,
                entao a classe tem de ficar no elemento que CONTEM o thead. */}
            <Table className="grafite-head">
              <TableHeader className="border-b border-border">
                <TableRow className="border-b border-border hover:bg-transparent">
                  <TableHead className="min-w-[150px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Fornecedor
                  </TableHead>
                  <TableHead className="min-w-[110px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Código XML
                  </TableHead>
                  <TableHead className="min-w-[200px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Descrição XML
                  </TableHead>
                  <TableHead className="min-w-[200px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Conta/Insumo
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Unidade XML
                  </TableHead>
                  <TableHead className="min-w-[120px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Fator de Conversão
                  </TableHead>
                  <TableHead className="min-w-[110px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Confiança
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Usos
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Ativo
                  </TableHead>
                  <TableHead className="min-w-[100px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Ações
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Array.from({ length: 8 }).map((_, idx) => (
                  <TableRow key={idx} className="border-b border-border">
                    <TableCell className="py-2">
                      <Skeleton className="h-4 w-32 animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2">
                      <Skeleton className="h-4 w-16 animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2">
                      <Skeleton className="h-4 w-44 animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2">
                      <Skeleton className="h-4 w-36 animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-center">
                      <Skeleton className="h-4 w-8 mx-auto animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <Skeleton className="h-4 w-12 ml-auto animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-center">
                      <Skeleton className="h-5 w-24 mx-auto rounded-full animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <Skeleton className="h-4 w-8 ml-auto animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-center">
                      <Skeleton className="h-5 w-14 mx-auto rounded-full animate-pulse" />
                    </TableCell>
                    <TableCell className="py-2 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Skeleton className="h-8 w-8 rounded-md animate-pulse" />
                        <Skeleton className="h-8 w-8 rounded-md animate-pulse" />
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="md:hidden p-4 space-y-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div key={idx} className="p-4 rounded-lg border border-border bg-card space-y-2.5">
                <Skeleton className="h-4 w-3/4 animate-pulse" />
                <Skeleton className="h-3.5 w-1/2 animate-pulse" />
                <Skeleton className="h-3.5 w-2/3 animate-pulse" />
                <div className="flex justify-end gap-2 pt-2 border-t border-border">
                  <Skeleton className="h-8 w-8 rounded-md animate-pulse" />
                  <Skeleton className="h-8 w-8 rounded-md animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : hasError ? (
        /* STATE 3: ERROR */
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-destructive">
            Não foi possível carregar as associações
          </p>
          <p className="text-xs text-muted-foreground">
            Ocorreu uma falha na comunicação com o servidor. Tente novamente.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => loadData(false)}
            aria-label="Tentar novamente"
            className="min-h-[44px] h-11 gap-2"
          >
            <RotateCcw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      ) : items.length === 0 ? (
        /* STATE 2: EMPTY */
        <div className="rounded-lg border border-dashed border-border p-12 text-center flex flex-col items-center justify-center space-y-4 bg-card">
          <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
            <Layers className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-base text-muted-foreground">
              Nenhuma associação encontrada
            </h3>
            <p className="text-sm text-muted-foreground max-w-sm">
              Nenhum mapeamento de-para cadastrado ou compatível com os filtros atuais.
            </p>
          </div>
          <Button
            type="button"
            onClick={handleOpenCreate}
            aria-label="Nova associação"
            className="h-10 px-4 font-semibold gap-2 shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Nova associação
          </Button>
        </div>
      ) : (
        /* STATE 4: SUCCESS */
        <div
          key={`depara-table-${page}-${perPage}-${sortOrder}-${fornecedorFilter}-${confiancaFilter}-${statusFilter}-${debouncedSearch}`}
          className="space-y-4 animate-in fade-in duration-300 ease-out"
        >
          {/* Desktop Table (>= md) */}
          <div className="hidden md:block rounded-lg border border-border bg-card overflow-x-auto">
            <Table className="grafite-head">
              <TableHeader className="border-b border-border">
                <TableRow className="border-b border-border hover:bg-transparent">
                  <TableHead className="min-w-[150px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Fornecedor
                  </TableHead>
                  <TableHead className="min-w-[110px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Código XML
                  </TableHead>
                  <TableHead className="min-w-[200px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Descrição XML
                  </TableHead>
                  <TableHead className="min-w-[200px] py-2 text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Conta/Insumo
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Unidade XML
                  </TableHead>
                  <TableHead className="min-w-[120px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Fator de Conversão
                  </TableHead>
                  <TableHead className="min-w-[110px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Confiança
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    <button
                      type="button"
                      onClick={toggleUsosSort}
                      aria-label={`Ordenar por usos. Atual: ${sortOrder === 'desc' ? 'decrescente' : 'crescente'}`}
                      className="inline-flex items-center gap-1.5 font-semibold text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:rounded ml-auto"
                    >
                      <span>Usos</span>
                      {sortOrder === 'desc' ? (
                        <ArrowDown className="w-3.5 h-3.5 text-primary" />
                      ) : (
                        <ArrowUp className="w-3.5 h-3.5 text-primary" />
                      )}
                    </button>
                  </TableHead>
                  <TableHead className="min-w-[90px] py-2 text-center text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Ativo
                  </TableHead>
                  <TableHead className="min-w-[100px] py-2 text-right text-[0.75rem] font-semibold uppercase tracking-wider text-muted-foreground">
                    Ações
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((row) => {
                  const isInactive = row.ativo === false
                  const fornecedorNome = row.expand?.fornecedor?.nome || '—'
                  const skuDisplay = row.expand?.sku
                    ? `${row.expand.sku.codigo} — ${row.expand.sku.item}`
                    : '—'

                  return (
                    <TableRow
                      key={row.id}
                      className={cn(
                        'border-b border-border transition-colors hover:bg-muted/50',
                        isInactive && 'opacity-50 text-muted-foreground hover:bg-muted/30',
                      )}
                    >
                      <TableCell
                        className="py-2 font-medium truncate max-w-[220px]"
                        title={fornecedorNome}
                      >
                        <span className={cn(isInactive && 'text-muted-foreground')}>
                          {fornecedorNome}
                        </span>
                      </TableCell>
                      <TableCell className="py-2 font-mono text-xs tabular-nums text-muted-foreground">
                        {row.codigo_xml || '—'}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-2 truncate max-w-[260px]',
                          isInactive ? 'text-muted-foreground' : 'text-foreground',
                        )}
                        title={row.descricao_xml || ''}
                      >
                        {row.descricao_xml || '—'}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'py-2 font-medium truncate max-w-[260px]',
                          isInactive ? 'text-muted-foreground' : 'text-foreground',
                        )}
                        title={skuDisplay}
                      >
                        {skuDisplay}
                      </TableCell>
                      <TableCell className="py-2 text-center font-mono text-xs text-muted-foreground">
                        {row.unidade_xml || '—'}
                      </TableCell>
                      <TableCell className="py-2 text-right tabular-nums font-mono text-xs text-muted-foreground">
                        {row.fator_conversao ?? 1}
                      </TableCell>
                      <TableCell className="py-2 text-center">
                        <ConfiancaBadge value={row.confianca} />
                      </TableCell>
                      <TableCell className="py-2 text-right tabular-nums font-mono text-xs text-muted-foreground">
                        {row.usos ?? 0}
                      </TableCell>
                      <TableCell className="py-2 text-center">
                        {row.ativo ? (
                          <Badge
                            variant="outline"
                            className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20 text-[11px]"
                          >
                            Ativo
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="bg-muted text-muted-foreground border-border text-[11px]"
                          >
                            Inativo
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell className="py-2 text-right">
                        <TooltipProvider delayDuration={150}>
                          <div className="flex items-center justify-end gap-1">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  onClick={() => handleOpenEdit(row)}
                                  aria-label={`Editar associação do fornecedor ${fornecedorNome}`}
                                  className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent side="top">Editar</TooltipContent>
                            </Tooltip>

                            {row.ativo ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => setDeactivateItem(row)}
                                    aria-label={`Desativar associação do fornecedor ${fornecedorNome}`}
                                    className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                                  >
                                    <PowerOff className="w-3.5 h-3.5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent side="top">Desativar</TooltipContent>
                              </Tooltip>
                            ) : (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    onClick={() => handleReactivate(row)}
                                    aria-label={`Reativar associação do fornecedor ${fornecedorNome}`}
                                    className="h-8 w-8 text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                                  >
                                    <Power className="w-3.5 h-3.5" />
                                  </Button>
                                </TooltipTrigger>
                                <TooltipContent side="top">Reativar</TooltipContent>
                              </Tooltip>
                            )}
                          </div>
                        </TooltipProvider>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile Card List (< md) */}
          <div className="md:hidden space-y-3">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs text-muted-foreground">
                Total: {totalItems} mapeamento(s)
              </span>
              <button
                type="button"
                onClick={toggleUsosSort}
                aria-label={`Ordenar por usos. Atual: ${sortOrder === 'desc' ? 'decrescente' : 'crescente'}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span>Ordenar por Usos</span>
                <ArrowUpDown className="w-3.5 h-3.5" />
              </button>
            </div>
            {items.map((row) => {
              const isInactive = row.ativo === false
              const fornecedorNome = row.expand?.fornecedor?.nome || '—'
              const skuDisplay = row.expand?.sku
                ? `${row.expand.sku.codigo} — ${row.expand.sku.item}`
                : '—'

              return (
                <div
                  key={row.id}
                  className={cn(
                    'p-4 rounded-lg border border-border bg-card space-y-2.5 shadow-xs transition-colors',
                    isInactive && 'opacity-60 bg-muted/20',
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-foreground truncate">
                        {fornecedorNome}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">
                        Código XML: <span className="font-mono">{row.codigo_xml || '—'}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <ConfiancaBadge value={row.confianca} />
                      {row.ativo ? (
                        <Badge
                          variant="outline"
                          className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px]"
                        >
                          Ativo
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="bg-stone-100 text-stone-600 border-stone-200 text-[10px]"
                        >
                          Inativo
                        </Badge>
                      )}
                    </div>
                  </div>

                  <div className="text-xs space-y-1">
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">Descrição XML:</span>{' '}
                      {row.descricao_xml || '—'}
                    </p>
                    <p className="text-muted-foreground">
                      <span className="font-medium text-foreground">Conta/Insumo:</span>{' '}
                      <span className="font-semibold text-foreground">{skuDisplay}</span>
                    </p>
                    <div className="flex items-center gap-4 pt-1 text-muted-foreground">
                      <span>
                        Unid.: <strong className="text-foreground">{row.unidade_xml || '—'}</strong>
                      </span>
                      <span>
                        Fator:{' '}
                        <strong className="text-foreground">{row.fator_conversao ?? 1}</strong>
                      </span>
                      <span>
                        Usos: <strong className="text-foreground">{row.usos ?? 0}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                    <TooltipProvider delayDuration={150}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleOpenEdit(row)}
                            aria-label={`Editar associação do fornecedor ${fornecedorNome}`}
                            className="h-8 w-8 text-muted-foreground hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="top">Editar</TooltipContent>
                      </Tooltip>

                      {row.ativo ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeactivateItem(row)}
                              aria-label={`Desativar associação do fornecedor ${fornecedorNome}`}
                              className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                            >
                              <PowerOff className="w-3.5 h-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">Desativar</TooltipContent>
                        </Tooltip>
                      ) : (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              onClick={() => handleReactivate(row)}
                              aria-label={`Reativar associação do fornecedor ${fornecedorNome}`}
                              className="h-8 w-8 text-muted-foreground hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 rounded-md"
                            >
                              <Power className="w-3.5 h-3.5" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">Reativar</TooltipContent>
                        </Tooltip>
                      )}
                    </TooltipProvider>
                  </div>
                </div>
              )
            })}
          </div>

          {/* Paginacao: componente padrao do sistema (primeira/anterior/proxima/ultima) */}
          <PaginadorGrafite
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            shown={items.length}
            perPage={perPage}
            onPageChange={setPage}
            onPerPageChange={(novo) => {
              setPerPage(novo)
              setPage(1)
            }}
            itemLabel="registro(s)"
            loading={loading}
            idSuffix="depara"
          />
        </div>
      )}

      {/* CREATE / EDIT DIALOG */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <form onSubmit={handleSubmitForm}>
            <DialogHeader>
              <DialogTitle>
                {editingItem ? 'Editar associação de-para' : 'Nova associação de-para'}
              </DialogTitle>
            </DialogHeader>

            <div className="py-4 space-y-4">
              {/* Fornecedor */}
              <div className="space-y-1.5">
                <Label htmlFor="depara-fornecedor">
                  Fornecedor <span className="text-destructive">*</span>
                </Label>
                <FornecedorRemoteSelect
                  value={form.fornecedor}
                  onChange={(id) => setForm((prev) => ({ ...prev, fornecedor: id }))}
                  hasError={fornecedorInvalid}
                  disabled={dialogSubmitting}
                  placeholder="Selecione o fornecedor..."
                  ariaLabel="Selecionar fornecedor da associação"
                  selectedDisplay={
                    editingItem?.expand?.fornecedor
                      ? {
                          id: editingItem.expand.fornecedor.id,
                          nome: editingItem.expand.fornecedor.nome,
                        }
                      : null
                  }
                />
                {fornecedorInvalid && (
                  <p className="text-xs text-destructive">O fornecedor é obrigatório.</p>
                )}
              </div>

              {/* SKU (Conta/Insumo) */}
              <div className="space-y-1.5">
                <Label htmlFor="depara-sku">
                  Conta/Insumo <span className="text-destructive">*</span>
                </Label>
                <SkuRemoteSelect
                  value={form.sku}
                  onChange={(id) => setForm((prev) => ({ ...prev, sku: id }))}
                  hasError={skuInvalid}
                  disabled={dialogSubmitting}
                  placeholder="Selecione o insumo (código + nome)..."
                  ariaLabel="Selecionar insumo correspondente"
                  selectedDisplay={
                    editingItem?.expand?.sku
                      ? {
                          id: editingItem.expand.sku.id,
                          codigo: editingItem.expand.sku.codigo,
                          item: editingItem.expand.sku.item,
                        }
                      : null
                  }
                />
                {skuInvalid && <p className="text-xs text-destructive">O insumo é obrigatório.</p>}
              </div>

              {/* Código XML */}
              <div className="space-y-1.5">
                <Label htmlFor="depara-codigo-xml">Código XML</Label>
                <Input
                  id="depara-codigo-xml"
                  value={form.codigo_xml}
                  onChange={(e) => setForm((prev) => ({ ...prev, codigo_xml: e.target.value }))}
                  disabled={dialogSubmitting}
                  placeholder="Ex: 00123"
                  className="h-10 text-sm"
                />
              </div>

              {/* Descrição XML */}
              <div className="space-y-1.5">
                <Label htmlFor="depara-descricao-xml">Descrição XML</Label>
                <Input
                  id="depara-descricao-xml"
                  value={form.descricao_xml}
                  onChange={(e) => setForm((prev) => ({ ...prev, descricao_xml: e.target.value }))}
                  disabled={dialogSubmitting}
                  placeholder="Descrição do item no XML da nota fiscal"
                  className="h-10 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Unidade XML */}
                <div className="space-y-1.5">
                  <Label htmlFor="depara-unidade-xml">Unidade XML</Label>
                  <Input
                    id="depara-unidade-xml"
                    value={form.unidade_xml}
                    onChange={(e) => setForm((prev) => ({ ...prev, unidade_xml: e.target.value }))}
                    disabled={dialogSubmitting}
                    placeholder="Ex: KG, UN, CX"
                    className="h-10 text-sm font-mono"
                  />
                </div>

                {/* Fator de Conversão */}
                <div className="space-y-1.5">
                  <Label htmlFor="depara-fator">Fator de Conversão</Label>
                  <Input
                    id="depara-fator"
                    type="number"
                    step="any"
                    min="0"
                    value={form.fator_conversao}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        fator_conversao: parseFloat(e.target.value) || 0,
                      }))
                    }
                    disabled={dialogSubmitting}
                    placeholder="1"
                    className="h-10 text-sm font-mono"
                  />
                </div>
              </div>

              {/* Confiança */}
              <div className="space-y-1.5">
                <Label htmlFor="depara-confianca">Confiança</Label>
                <Select
                  value={form.confianca}
                  onValueChange={(val) =>
                    setForm((prev) => ({ ...prev, confianca: val as DeparaConfianca }))
                  }
                  disabled={dialogSubmitting}
                >
                  <SelectTrigger
                    id="depara-confianca"
                    aria-label="Selecionar confiança do mapeamento"
                    className="h-10 text-sm"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="manual">Manual</SelectItem>
                    <SelectItem value="auto">Automática</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Ativo (Only shown in edit mode) */}
              {editingItem && (
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <div className="space-y-0.5">
                    <Label htmlFor="depara-ativo">Mapeamento Ativo</Label>
                    <p className="text-xs text-muted-foreground">
                      Define se esta regra de de-para será considerada nas importações.
                    </p>
                  </div>
                  <Switch
                    id="depara-ativo"
                    checked={form.ativo}
                    onCheckedChange={(val) => setForm((prev) => ({ ...prev, ativo: val }))}
                    disabled={dialogSubmitting}
                    aria-label="Ativar ou desativar associação"
                  />
                </div>
              )}
            </div>

            <DialogFooter className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setDialogOpen(false)}
                disabled={dialogSubmitting}
                aria-label="Cancelar edição"
                className="h-10 text-muted-foreground hover:text-foreground"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={dialogSubmitting}
                aria-label="Salvar associação"
                className="h-10 gap-2 font-semibold"
              >
                {dialogSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Salvar
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DEACTIVATE CONFIRMATION DIALOG */}
      <AlertDialog
        open={!!deactivateItem}
        onOpenChange={(open) => {
          if (!open) setDeactivateItem(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desativar esta associação?</AlertDialogTitle>
            <AlertDialogDescription>
              Desativar esta associação? O histórico de mapeamento será preservado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={deactivating}
              aria-label="Cancelar desativação"
              className="min-h-[44px] h-11"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeactivate}
              disabled={deactivating}
              aria-label="Confirmar desativação da associação"
              className="min-h-[44px] h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deactivating && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
              Desativar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
