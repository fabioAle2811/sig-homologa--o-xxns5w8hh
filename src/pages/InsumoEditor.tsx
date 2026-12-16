import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Loader2,
  AlertCircle,
  Search,
  RefreshCw,
  Info,
  Lock,
  Package,
  HelpCircle,
} from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { useInsumoEditor } from '@/hooks/use-insumo-editor'
import { cn } from '@/lib/utils'
import type {
  InsumoFormState,
  FornecedorOption,
  FilialOption,
  InsumoVendaCanalEntry,
} from '@/types/insumo-editor'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Check, ChevronsUpDown, X, Search as SearchIcon, Plus } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { FavorecidoDialog } from '@/pages/Favorecidos'
import { favorecidosService } from '@/services/favorecidos'
import * as tiposFavorecidoService from '@/services/tiposFavorecido'
import type { TipoFavorecido } from '@/types/tiposFavorecido'
import type { FavorecidoCreateInput } from '@/types/favorecidos'

/* ------------------------------ constants ------------------------------ */

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/* ============================ page ============================ */

export default function InsumoEditor() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const editor = useInsumoEditor()

  const {
    sku,
    formState,
    dirty,
    loading,
    saving,
    notFound,
    error,
    updateField,
    save,
    refetch,
    grupos,
    filteredSubgrupos,
    naturezas,
    filteredSubNaturezas,
    marcas,
    unidadesMedida,
    fornecedores,
    filiais,
    itemPaiOptions,
    canaisVenda,
    canaisVendaLoading,
    canaisVendaError,
    refetchCanaisVenda,
    updateCanalVenda,
    applyPrecoTodosCanais,
  } = editor

  // confirmation dialog for discarding unsaved changes
  const [discardOpen, setDiscardOpen] = useState(false)
  // pending button-triggered action awaiting confirmation
  const pendingActionRef = useRef<null | (() => void)>(null)

  const prefersReducedMotion = usePrefersReducedMotion()

  const goBack = useCallback(() => {
    navigate('/insumos')
  }, [navigate])

  const navigateToCadastros = useCallback(
    (
      cadastrosTab: 'unidades' | 'grupos' | 'naturezas' | 'sub_naturezas' | 'subgrupos' | 'marcas',
    ) => {
      if (dirty) {
        setDiscardOpen(true)
        pendingActionRef.current = () => navigate(`/cadastros?tab=${cadastrosTab}`)
      } else {
        navigate(`/cadastros?tab=${cadastrosTab}`)
      }
    },
    [dirty, navigate],
  )

  // Warn when the user tries to close/refresh the tab or navigate away while dirty.
  useEffect(() => {
    if (!dirty) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
      return ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [dirty])

  // Intercept explicit navigation: if dirty, ask first.
  const requestNav = useCallback(
    (fn: () => void) => {
      if (dirty) {
        setDiscardOpen(true)
        pendingActionRef.current = fn
      } else {
        fn()
      }
    },
    [dirty],
  )

  const handleBack = useCallback(() => requestNav(goBack), [requestNav, goBack])
  const handleCancel = useCallback(() => requestNav(goBack), [requestNav, goBack])

  const confirmDiscard = useCallback(() => {
    setDiscardOpen(false)
    const fn = pendingActionRef.current
    pendingActionRef.current = null
    if (fn) fn()
  }, [])

  const cancelDiscard = useCallback(() => {
    setDiscardOpen(false)
    pendingActionRef.current = null
  }, [])

  // validation
  const validation = useMemo(() => validateForm(formState), [formState])

  // Resolve entity identification color: from the first selected filial if available, otherwise app primary
  const entityColor = useMemo(() => {
    if (formState?.destino && formState.destino.length > 0) {
      for (const destId of formState.destino) {
        const found = filiais.find((f) => f.id === destId)
        if (found?.cor_identificacao && found.cor_identificacao.trim() !== '') {
          return found.cor_identificacao
        }
      }
    }
    // Fallback: check if the first filial in the options list has cor_identificacao
    const firstWithColor = filiais.find(
      (f) => f.cor_identificacao && f.cor_identificacao.trim() !== '',
    )
    if (firstWithColor?.cor_identificacao) {
      return firstWithColor.cor_identificacao
    }
    return 'hsl(var(--primary))'
  }, [formState?.destino, filiais])

  const handleSave = useCallback(async () => {
    if (!formState) return
    const v = validateForm(formState)
    if (!v.valid) return
    try {
      const result = (await save()) as { ok: boolean; error?: string }
      if (result.ok) {
        toast({
          title: 'Insumo salvo com sucesso',
        })
        window.setTimeout(() => navigate('/insumos'), 600)
      } else {
        toast({
          title: 'Não foi possível salvar o insumo',
          description: result.error || 'Ocorreu um erro ao salvar as alterações.',
          variant: 'destructive',
          action: (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSave}
              className="border-destructive/30 hover:bg-destructive/10 text-destructive-foreground"
            >
              Tentar novamente
            </Button>
          ),
        })
      }
    } catch {
      toast({
        title: 'Não foi possível salvar o insumo',
        description: 'Ocorreu um erro inesperado.',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleSave}
            className="border-destructive/30 hover:bg-destructive/10 text-destructive-foreground"
          >
            Tentar novamente
          </Button>
        ),
      })
    }
  }, [formState, save, toast, navigate])

  const disabledAll = loading || saving

  /* ------------------------------ render ------------------------------ */

  if (error && !loading && !notFound && !sku) {
    return (
      <ErrorState
        title="Erro ao carregar insumo. Tente novamente."
        description="Não foi possível carregar o insumo."
        actionLabel="Tentar novamente"
        onAction={refetch}
      />
    )
  }

  if (loading && !sku) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px]">
        <Loader2
          className={cn(
            'w-8 h-8 text-muted-foreground animate-spin',
            prefersReducedMotion && 'animate-none',
          )}
        />
        <p className="text-sm text-muted-foreground mt-2">Carregando insumo...</p>
      </div>
    )
  }

  if (notFound) {
    return (
      <EmptyState
        title="Insumo nao encontrado"
        description="O insumo solicitado nao existe ou foi removido."
        actionLabel="Voltar para Insumos"
        onAction={goBack}
      />
    )
  }

  const showSkeletons = loading || !formState
  const canSubmit = !saving && !loading && Boolean(formState) && validation.valid
  const isAtivo = Boolean(formState?.ativo)

  return (
    <div className="space-y-6 pb-24 md:pb-12 animate-in fade-in duration-300">
      {/* Header Card with visual anchor bar */}
      <div className="relative rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        {/* Thin horizontal bar in entity identification color */}
        <div
          className="h-1.5 w-full transition-colors duration-300"
          style={{ backgroundColor: entityColor }}
          aria-hidden="true"
        />

        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
                {loading ? <Skeleton className="h-8 w-64" /> : sku?.item || 'Editor de Insumo'}
              </h1>
              {/* StatusPill reflecting Ativo state */}
              {loading ? (
                <Skeleton className="h-6 w-16 rounded-full" />
              ) : (
                <span
                  role="status"
                  aria-label={isAtivo ? 'Insumo ativo' : 'Insumo inativo'}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors',
                    isAtivo
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-muted text-muted-foreground border-border',
                  )}
                >
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full',
                      isAtivo ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-muted-foreground/60',
                    )}
                    aria-hidden="true"
                  />
                  {isAtivo ? 'Ativa' : 'Inativa'}
                </span>
              )}
            </div>
            <p className="text-sm text-muted-foreground">Edição do cadastro do insumo</p>
          </div>

          {/* Desktop Actions fixed to the right of header */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={disabledAll}
              className="h-10 px-4 min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSave}
              disabled={!canSubmit}
              className={cn(
                'h-10 px-5 min-h-[44px] bg-primary text-primary-foreground font-medium shadow hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary',
                !canSubmit && 'opacity-50 cursor-not-allowed pointer-events-none',
              )}
            >
              {saving ? (
                <span className="flex items-center gap-2">
                  <Loader2 className={`w-4 h-4 ${prefersReducedMotion ? '' : 'animate-spin'}`} />
                  Salvando…
                </span>
              ) : (
                'Salvar'
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Formulário contínuo */}
      {showSkeletons ? (
        <FormSkeleton />
      ) : (
        <InsumoFormContinuous
          form={formState!}
          onUpdate={updateField}
          disabled={disabledAll}
          grupos={grupos}
          filteredSubgrupos={filteredSubgrupos}
          naturezas={naturezas}
          filteredSubNaturezas={filteredSubNaturezas}
          marcas={marcas}
          unidadesMedida={unidadesMedida}
          fornecedores={fornecedores}
          filiais={filiais}
          itemPaiOptions={itemPaiOptions}
          onNavigateCadastros={navigateToCadastros}
          canaisVenda={canaisVenda}
          canaisVendaLoading={canaisVendaLoading}
          canaisVendaError={canaisVendaError}
          onRefetchCanaisVenda={refetchCanaisVenda}
          onUpdateCanalVenda={updateCanalVenda}
          onApplyPrecoTodosCanais={applyPrecoTodosCanais}
        />
      )}

      {/* Sticky footer for mobile — actions always visible */}
      <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur border-t border-border p-3 px-4 flex items-center justify-end gap-2 shadow-lg">
        <Button
          type="button"
          variant="outline"
          onClick={handleCancel}
          disabled={disabledAll}
          className="flex-1 h-11 min-h-[44px]"
        >
          Cancelar
        </Button>
        <Button
          type="button"
          onClick={handleSave}
          disabled={!canSubmit}
          className={cn(
            'flex-1 h-11 min-h-[44px] bg-primary text-primary-foreground font-medium shadow hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary',
            !canSubmit && 'opacity-50 cursor-not-allowed pointer-events-none',
          )}
        >
          {saving ? (
            <span className="flex items-center gap-2 justify-center">
              <Loader2 className={`w-4 h-4 ${prefersReducedMotion ? '' : 'animate-spin'}`} />
              Salvando…
            </span>
          ) : (
            'Salvar'
          )}
        </Button>
      </div>

      {/* Discard-changes confirmation */}
      <AlertDialog
        open={discardOpen}
        onOpenChange={(open) => {
          if (!open) cancelDiscard()
          else setDiscardOpen(true)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Descartar alterações?</AlertDialogTitle>
            <AlertDialogDescription>
              As alterações não salvas serão perdidas.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <button type="button" onClick={cancelDiscard}>
                Continuar editando
              </button>
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                confirmDiscard()
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Descartar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

/* ============================ CONTINUOUS FORM ============================ */

interface InsumoFormContinuousProps {
  form: InsumoFormState
  onUpdate: <K extends keyof InsumoFormState>(key: K, value: InsumoFormState[K]) => void
  disabled: boolean
  grupos: { id: string; nome: string; cod_grupo?: number | null }[]
  filteredSubgrupos: { id: string; nome: string; cod_grupo?: number | null }[]
  naturezas: { id: string; nome: string }[]
  filteredSubNaturezas: { id: string; nome: string; natureza_id?: string | null }[]
  marcas: { id: string; nome: string }[]
  unidadesMedida: { id: string; nome: string; sigla: string }[]
  fornecedores: FornecedorOption[]
  filiais: FilialOption[]
  itemPaiOptions: { id: string; item: string }[]
  onNavigateCadastros: (
    tab: 'unidades' | 'grupos' | 'naturezas' | 'sub_naturezas' | 'subgrupos' | 'marcas',
  ) => void
  canaisVenda: import('@/types/cadastrosGerais').CadastroGeralItem[]
  canaisVendaLoading: boolean
  canaisVendaError: boolean
  onRefetchCanaisVenda: () => Promise<unknown>
  onUpdateCanalVenda: (canalId: string, habilitado: boolean, preco?: number) => void
  onApplyPrecoTodosCanais: (preco: number) => void
}

function InsumoFormContinuous({
  form,
  onUpdate,
  disabled,
  grupos,
  filteredSubgrupos,
  filteredSubNaturezas,
  marcas,
  unidadesMedida,
  fornecedores,
  filiais,
  itemPaiOptions,
  onNavigateCadastros,
  canaisVenda,
  canaisVendaLoading,
  canaisVendaError,
  onRefetchCanaisVenda,
  onUpdateCanalVenda,
  onApplyPrecoTodosCanais,
}: InsumoFormContinuousProps) {
  const [destinoOpen, setDestinoOpen] = useState(false)
  const [precoGlobal, setPrecoGlobal] = useState<number | ''>('')

  // Map of filial ID → friendly name, built once from the loaded cadastro list.
  const filialNomeById = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of filiais) map.set(f.id, f.nome)
    return map
  }, [filiais])

  const destinoLabels = useMemo(() => {
    return (form.destino || []).map((id) => filialNomeById.get(id) ?? id)
  }, [form.destino, filialNomeById])

  /**
   * GRUPO — ESPELHO DO PLANO (Fabio, 08/12/2026).
   *
   * Mostra o nome da conta N3 do item. A fonte e `grupos`, que agora traz o
   * NOME REAL da conta (antes trazia 4 apelidos inventados: 'MPP EXPEDIENTE',
   * 'MPP UTILIDADES', 'MPP LIMPEZA' e 'MPP FUNCIONÁRIOS').
   *
   * O vinculo continua numerico (`cod_grupo`), que e a ancora estavel; o texto
   * so exibe. Nao ha mais como o operador escolher um nome que o Plano nao tem.
   */
  const grupoDoPlano = useMemo(() => {
    const cod = Number(form.cod_grupo)
    if (!cod) return ''
    const achado = grupos.find((g) => Number(g.cod_grupo) === cod)
    return achado?.nome ?? form.grupo ?? ''
  }, [form.cod_grupo, form.grupo, grupos])

  const toggleDestino = (filialId: string) => {
    const current = form.destino || []
    if (current.includes(filialId)) {
      onUpdate(
        'destino',
        current.filter((d) => d !== filialId),
      )
    } else {
      onUpdate('destino', [...current, filialId])
    }
  }

  const removeDestino = (e: React.MouseEvent, index: number) => {
    e.stopPropagation()
    if (disabled) return
    const idToRemove = (form.destino || [])[index]
    if (!idToRemove) return
    onUpdate(
      'destino',
      (form.destino || []).filter((d) => d !== idToRemove),
    )
  }

  const isFornecedorEmpty = !form.fornecedor || form.fornecedor.trim() === ''
  const isEstoqueMinimoEmpty =
    form.estoque_minimo === '' || form.estoque_minimo === null || form.estoque_minimo === undefined

  const renderUnidadeSelect = (
    fieldKey: 'unidade_contagem' | 'unidade_compra' | 'unidade_consumo',
    label: string,
    tooltipText: string,
  ) => {
    const currentValue = form[fieldKey]
    const norm = (s?: string | null) => (s || '').trim().toLowerCase()
    const currentNorm = norm(currentValue)
    const selectedObj = unidadesMedida.find((u) => {
      if (!currentNorm) return false
      return u.id === currentValue || norm(u.sigla) === currentNorm || norm(u.nome) === currentNorm
    })

    const selectValue = selectedObj
      ? selectedObj.sigla || selectedObj.nome || selectedObj.id
      : form[fieldKey] || undefined

    const tooltipId = `ie-${fieldKey}-tooltip`

    return (
      <div className="space-y-1.5 w-full min-w-0">
        <div className="h-5 flex items-center">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  tabIndex={-1}
                  aria-hidden={true}
                  className="inline-flex items-center cursor-help select-none"
                >
                  <Label
                    htmlFor={`ie-${fieldKey}`}
                    className="text-[13px] font-normal text-muted-foreground cursor-help block leading-tight pointer-events-none"
                  >
                    {label}
                  </Label>
                </span>
              </TooltipTrigger>
              <TooltipContent id={tooltipId}>
                <p>{tooltipText}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
        <Select
          value={selectValue}
          onValueChange={(val) => onUpdate(fieldKey, val)}
          disabled={disabled}
        >
          <SelectTrigger
            id={`ie-${fieldKey}`}
            aria-describedby={tooltipId}
            title={selectedObj?.nome || undefined}
            className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
          >
            <SelectValue placeholder="Selecione">
              {selectedObj ? selectedObj.sigla : undefined}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {(() => {
              const seen = new Set<string>()
              return unidadesMedida
                .map((u) => {
                  const siglaVal = (u.sigla || u.nome || u.id || '').trim()
                  if (!siglaVal || seen.has(siglaVal)) return null
                  seen.add(siglaVal)
                  return (
                    <SelectItem key={u.id || siglaVal} value={siglaVal}>
                      {u.sigla ? `${u.sigla} - ${u.nome}` : u.nome}
                    </SelectItem>
                  )
                })
                .filter(Boolean)
            })()}
          </SelectContent>
        </Select>
      </div>
    )
  }

  const observacoesCount = (form.observacoes || '').length

  return (
    <div className="space-y-4 w-full">
      {/* 2-column layout on large screens (lg and up); stacked on mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* ================== COLUNA ESQUERDA: Identificação + Observações ================== */}
        <div className="space-y-4 lg:col-span-5">
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <h3 className="text-base font-semibold text-foreground border-b border-border pb-3">
              Identificação
            </h3>

            <div className="flex flex-col gap-4">
              {/* ROW 1: 1. Item (reduzido 40%), 2. Código (deslocado para mesma linha), 3. Ativo */}
              <div className="flex flex-col md:flex-row md:items-end gap-3 min-w-0 w-full">
                {/* 1. Item (largura reduzida em ~40%) */}
                <div className="w-full md:w-[60%] space-y-1.5 min-w-0">
                  <Label
                    htmlFor="ie-item"
                    className="text-[13px] font-normal text-muted-foreground"
                  >
                    Item
                  </Label>
                  <Input
                    id="ie-item"
                    value={form.item}
                    readOnly
                    tabIndex={-1}
                    title="Vem do Plano Gerencial de Contas. Altere na conta, não aqui."
                    disabled={disabled}
                    className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm text-muted-foreground cursor-not-allowed focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent"
                  />
                  {/* ESPELHO SOMENTE-LEITURA DO PLANO (Fábio, 09/12/2026).
                      Era digitável e sem amarra com o Plano: o insumo e a conta de
                      mesmo código eram duas ilhas. O código já era readOnly + disabled
                      (o item não escolhe o próprio código — ele É a conta), então o
                      nome também não é escolha dele. Só o Plano muda. */}
                </div>

                {/* 2. Código (deslocado para o espaço liberado à direita do Item) */}
                <div className="space-y-1.5 w-full md:flex-1 md:min-w-[5.5rem] min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-codigo"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Código <span className="text-destructive">*</span>
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-codigo-tooltip">
                        <p>Identificador único</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <div className="relative">
                    <Input
                      id="ie-codigo"
                      type="number"
                      aria-describedby="ie-codigo-tooltip"
                      value={form.codigo === '' ? '' : String(form.codigo)}
                      readOnly
                      disabled
                      placeholder="Ex: 3000101"
                      className="h-10 w-full rounded-md font-mono bg-muted/50 cursor-not-allowed border border-neutral-300 dark:border-neutral-700 text-muted-foreground placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent"
                      aria-invalid={!validateField('codigo', form.codigo)}
                    />
                  </div>
                </div>

                {/* 3. Ativo: compact control to the right */}
                <div className="h-10 flex items-center shrink-0">
                  <div className="inline-flex items-center gap-2 min-h-[44px] px-1">
                    <Switch
                      id="ie-ativo"
                      checked={form.ativo}
                      onCheckedChange={(val) => onUpdate('ativo', val)}
                      disabled={disabled}
                      className="focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                    />
                    <Label
                      htmlFor="ie-ativo"
                      className="text-[13px] font-normal text-muted-foreground cursor-pointer select-none"
                    >
                      {form.ativo ? 'Ativo' : 'Inativo'}
                    </Label>
                  </div>
                </div>
              </div>

              {/* ROW 2: Natureza, Sub-natureza, Marca */}
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-4">
                {/* 4. Natureza (~w-40 to w-56 fluid) */}
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:max-w-[14rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none">
                            Natureza <span className="text-destructive">*</span>
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-natureza-tooltip">
                        <p>Fixa do insumo</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <div className="h-10 flex items-center">
                    <Badge
                      variant="outline"
                      aria-describedby="ie-natureza-tooltip"
                      className="h-10 w-full justify-start gap-1.5 px-3 border border-neutral-300 dark:border-neutral-700 bg-muted/40 text-foreground text-xs font-medium rounded-md"
                    >
                      <Lock className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span>Insumo</span>
                    </Badge>
                  </div>
                </div>

                {/* 5. Sub-natureza (~w-40 to w-56 fluid) */}
                <div className="space-y-1.5 w-full md:w-48 md:min-w-[10rem] md:max-w-[14rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-sub-natureza"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Sub-natureza
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-sub-natureza-tooltip">
                        <p>
                          {!form.natureza
                            ? 'Selecione uma natureza para filtrar'
                            : filteredSubNaturezas.length === 0
                              ? 'Nenhuma sub-natureza vinculada'
                              : 'Sub-natureza vinculada'}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <Select
                    value={form.sub_natureza || undefined}
                    onValueChange={(val) => onUpdate('sub_natureza', val)}
                    disabled={disabled || !form.natureza || filteredSubNaturezas.length === 0}
                  >
                    <SelectTrigger
                      id="ie-sub-natureza"
                      aria-describedby="ie-sub-natureza-tooltip"
                      className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                    >
                      <SelectValue
                        placeholder={
                          !form.natureza
                            ? 'Selecione uma natureza primeiro'
                            : filteredSubNaturezas.length === 0
                              ? 'Nenhuma sub-natureza disponível'
                              : 'Selecione a sub-natureza'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const seen = new Set<string>()
                        return filteredSubNaturezas
                          .map((s) => {
                            const itemVal = (s.id || s.nome || '').trim()
                            if (!itemVal || seen.has(itemVal)) return null
                            seen.add(itemVal)
                            return (
                              <SelectItem key={s.id || itemVal} value={itemVal}>
                                {s.nome}
                              </SelectItem>
                            )
                          })
                          .filter(Boolean)
                      })()}
                    </SelectContent>
                  </Select>
                </div>

                {/* 10. Marca (~w-40 to w-56 fluid, sharing row where it fits) */}
                <div className="space-y-1.5 w-full md:w-48 md:min-w-[10rem] md:max-w-[14rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-marca"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Marca
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-marca-tooltip">
                        <p>Marca ou fabricante</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <Select
                    value={form.marca || undefined}
                    onValueChange={(val) => onUpdate('marca', val)}
                    disabled={disabled}
                  >
                    <SelectTrigger
                      id="ie-marca"
                      aria-describedby="ie-marca-tooltip"
                      className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                    >
                      <SelectValue placeholder="Selecione a marca" />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const seen = new Set<string>()
                        return marcas
                          .map((m) => {
                            const itemVal = (m.id || m.nome || '').trim()
                            if (!itemVal || seen.has(itemVal)) return null
                            seen.add(itemVal)
                            return (
                              <SelectItem key={m.id || itemVal} value={itemVal}>
                                {m.nome}
                              </SelectItem>
                            )
                          })
                          .filter(Boolean)
                      })()}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* ROW 3: Item Pai (~w-44), Grupo (~w-44), Subgrupo (~w-44) compartilhando linha (largura reduzida em 10%) */}
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-3">
                {/* 6. Item Pai (~w-44 fluid, reduzido 10%) */}
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-item-pai"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Item Pai
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-item-pai-tooltip">
                        <p>Origem de derivação/transformação</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <Select
                    value={form.item_pai || undefined}
                    onValueChange={(val) => onUpdate('item_pai', val)}
                    disabled={disabled}
                  >
                    <SelectTrigger
                      id="ie-item-pai"
                      aria-describedby="ie-item-pai-tooltip"
                      className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                    >
                      <SelectValue placeholder="Selecione o item pai" />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const seen = new Set<string>()
                        return itemPaiOptions
                          .map((p) => {
                            const itemVal = (p.id || p.item || '').trim()
                            if (!itemVal || seen.has(itemVal)) return null
                            seen.add(itemVal)
                            return (
                              <SelectItem key={p.id || itemVal} value={itemVal}>
                                {p.item || itemVal}
                              </SelectItem>
                            )
                          })
                          .filter(Boolean)
                      })()}
                    </SelectContent>
                  </Select>
                </div>

                {/* 7. Grupo (ESPELHO DO PLANO — Fabio, 08/12/2026).
                    Era um Select que gravava `grupo` (texto APELIDO) e `cod_grupo`
                    ao mesmo tempo. O texto vinha de `fetchGruposOptions`, que forjava
                    4 nomes ('MPP EXPEDIENTE', 'MPP UTILIDADES', 'MPP LIMPEZA',
                    'MPP FUNCIONÁRIOS') sobre contas cujo nome e outro — e assim
                    64 insumos ficaram com grupo que nao existe no Plano.
                    Agora so mostra o N3 da conta do item, igual ao nome da conta.
                    Quem muda e o Plano; `cod_grupo` continua sendo gravado (e a
                    ancora numerica), mas `grupo` nao e mais escolha do operador. */}
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-grupo-readonly"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Grupo
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-grupo-tooltip">
                        <p>Vem do Plano Gerencial de Contas. Altere na conta, nao aqui.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <input
                    id="ie-grupo-readonly"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    aria-describedby="ie-grupo-tooltip"
                    value={grupoDoPlano}
                    className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background px-3 text-sm text-muted-foreground cursor-not-allowed focus:outline-none"
                  />
                </div>

                {/* 8. Subgrupo (~w-44 fluid, reduzido 10%) */}
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1 min-w-0">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-block cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-subgrupo"
                            className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                          >
                            Subgrupo
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-subgrupo-tooltip">
                        <p>
                          {!form.cod_grupo
                            ? 'Selecione um grupo para filtrar'
                            : filteredSubgrupos.length === 0
                              ? 'Nenhum subgrupo vinculado'
                              : 'Subgrupo vinculado'}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                  <Select
                    value={form.subgrupo || undefined}
                    onValueChange={(val) => onUpdate('subgrupo', val)}
                    disabled={disabled || !form.cod_grupo || filteredSubgrupos.length === 0}
                  >
                    <SelectTrigger
                      id="ie-subgrupo"
                      aria-describedby="ie-subgrupo-tooltip"
                      className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
                    >
                      <SelectValue
                        placeholder={
                          !form.cod_grupo
                            ? 'Selecione um grupo primeiro'
                            : filteredSubgrupos.length === 0
                              ? 'Nenhum subgrupo disponível'
                              : 'Selecione o subgrupo'
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {(() => {
                        const seen = new Set<string>()
                        return filteredSubgrupos
                          .map((sg) => {
                            const itemVal = (sg.nome || sg.id || '').trim()
                            if (!itemVal || seen.has(itemVal)) return null
                            seen.add(itemVal)
                            return (
                              <SelectItem key={sg.id || itemVal} value={sg.nome}>
                                {sg.nome}
                              </SelectItem>
                            )
                          })
                          .filter(Boolean)
                      })()}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* ROW 4: 9. Fornecedor (reduzido 30% em telas md+: w-full md:w-[70%]) */}
              <div className="space-y-1.5 w-full md:w-[70%] min-w-0">
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={-1}
                        aria-hidden={true}
                        className="inline-block cursor-help select-none"
                      >
                        <Label
                          htmlFor="ie-fornecedor-trigger"
                          className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                        >
                          Fornecedor <span className="text-destructive">*</span>
                        </Label>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent id="ie-fornecedor-tooltip">
                      <p>Fornecedor padrão deste insumo</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                <FornecedorCombobox
                  id="ie-fornecedor-trigger"
                  ariaDescribedby="ie-fornecedor-tooltip"
                  value={form.fornecedor}
                  onChange={(val) => onUpdate('fornecedor', val)}
                  options={fornecedores}
                  disabled={disabled}
                  hasError={isFornecedorEmpty}
                />
                {isFornecedorEmpty && (
                  <p className="text-xs text-destructive mt-1">Selecione ao menos um fornecedor</p>
                )}
              </div>

              {/* ROW 5: Filial de destino (Full width) */}
              <div className="space-y-1.5 w-full min-w-0">
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={-1}
                        aria-hidden={true}
                        className="inline-block cursor-help select-none"
                      >
                        <Label
                          htmlFor="ie-destino-trigger"
                          className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                        >
                          Filial de destino <span className="text-destructive">*</span>
                        </Label>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent id="ie-destino-tooltip">
                      <p>Filiais que utilizam este insumo</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                <Popover open={destinoOpen} onOpenChange={setDestinoOpen}>
                  <PopoverTrigger asChild>
                    <button
                      id="ie-destino-trigger"
                      type="button"
                      aria-describedby="ie-destino-tooltip"
                      disabled={disabled}
                      className={cn(
                        'min-h-[40px] h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background px-3 py-2 text-sm text-left transition-colors flex items-center justify-between gap-2',
                        'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent',
                        disabled && 'opacity-50 cursor-not-allowed bg-muted/30',
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-1.5 overflow-hidden">
                        {form.destino && form.destino.length > 0 ? (
                          form.destino.map((destId, index) => (
                            <span
                              key={destId}
                              className="inline-flex items-center gap-1 rounded border border-border bg-muted px-2 py-0.5 text-xs font-medium text-foreground"
                            >
                              <span>{destinoLabels[index] ?? destId}</span>
                              {!disabled && (
                                <span
                                  role="button"
                                  tabIndex={-1}
                                  onClick={(e) => removeDestino(e, index)}
                                  className="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-muted-foreground/20 hover:text-foreground focus:outline-none"
                                >
                                  <X className="h-3 w-3" />
                                </span>
                              )}
                            </span>
                          ))
                        ) : (
                          <span className="text-muted-foreground/60">Selecione as filiais</span>
                        )}
                      </div>
                      <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    align="start"
                    className="w-[var(--radix-popover-trigger-width)] p-1 shadow-lg z-[100]"
                  >
                    <div className="space-y-1">
                      {filiais.length === 0 ? (
                        <p className="text-xs text-muted-foreground px-3 py-2 text-center">
                          Nenhuma filial cadastrada.
                        </p>
                      ) : (
                        filiais.map((filial) => {
                          const selected = form.destino?.includes(filial.id)
                          return (
                            <div
                              key={filial.id}
                              onClick={() => toggleDestino(filial.id)}
                              className="flex items-center justify-between px-3 py-2 text-sm rounded-md cursor-pointer hover:bg-accent hover:text-accent-foreground"
                            >
                              <div className="flex items-center gap-2">
                                {filial.cor_identificacao && (
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-border shrink-0"
                                    style={{ backgroundColor: filial.cor_identificacao }}
                                  />
                                )}
                                <span>{filial.nome}</span>
                              </div>
                              {selected && <Check className="h-4 w-4 text-primary" />}
                            </div>
                          )
                        })
                      )}
                    </div>
                  </PopoverContent>
                </Popover>
                {!validateField('destino', form.destino) && (
                  <p className="text-xs text-destructive mt-1">
                    Selecione ao menos uma filial de destino.
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* ================== SEÇÃO 4: Observações (Coluna Esquerda) ================== */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <h3 className="text-base font-semibold text-foreground border-b border-border pb-3">
              Observações
            </h3>

            {/* Textarea Obs. com largura reduzida em 30% em telas md+ (w-full md:w-[70%]) */}
            <div className="space-y-1.5 w-full md:w-[70%]">
              <div className="flex items-center justify-between">
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={-1}
                        aria-hidden={true}
                        className="inline-block cursor-help select-none"
                      >
                        <Label
                          htmlFor="ie-observacoes"
                          className="text-[13px] font-normal text-muted-foreground cursor-help inline-block pointer-events-none"
                        >
                          Obs.
                        </Label>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent id="ie-observacoes-tooltip">
                      <p>Anotações internas sobre especificações ou restrições do insumo.</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
                <span
                  className={cn(
                    'text-xs font-mono',
                    observacoesCount >= 150
                      ? 'text-destructive font-medium'
                      : 'text-muted-foreground',
                  )}
                >
                  {observacoesCount}/150
                </span>
              </div>
              <Textarea
                id="ie-observacoes"
                aria-describedby="ie-observacoes-tooltip"
                value={form.observacoes}
                onChange={(e) => onUpdate('observacoes', e.target.value.slice(0, 150))}
                maxLength={150}
                rows={3}
                placeholder="Observações sobre este insumo (máximo 150 caracteres)"
                disabled={disabled}
                className="min-h-[80px] w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent resize-none py-2"
              />
            </div>
          </section>
        </div>

        {/* ================== COLUNA DIREITA: Estoque e Custos + Conversões + Venda por Canal ================== */}
        <div className="space-y-4 lg:col-span-7">
          {/* ================== SEÇÃO 2: Estoque e Custos ================== */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="text-base font-semibold text-foreground">Estoque e Custos</h3>

              {/* Controla Estoque: espelho do Plano de Contas (16/12/2026) — só leitura aqui;
                  quem decide é a conta de mesmo código (hook estoque_controla_espelho_plano). */}
              <div
                className="inline-flex items-center gap-2.5 px-1"
                title="Definido no Plano de Contas: altere o Controla estoque na conta deste item."
              >
                <Switch
                  id="ie-conta-estoque"
                  checked={form.conta_estoque}
                  onCheckedChange={(val) => onUpdate('conta_estoque', val)}
                  disabled
                  className="focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                />
                <Label
                  htmlFor="ie-conta-estoque"
                  className="text-[13px] font-normal text-muted-foreground cursor-pointer select-none leading-tight"
                >
                  Controla Estoque
                  <span className="block text-[11px] text-muted-foreground/80">
                    definido no Plano de Contas
                  </span>
                </Label>
              </div>
            </div>

            {/* Os 6 campos em UMA ÚNICA LINHA em telas largas (grid de 6 colunas em lg/xl, 3 em md, 1 em telas pequenas) */}
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 items-start">
              {/* 1. Estoque Atual */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="h-5 flex items-center gap-1.5">
                  <Label
                    htmlFor="ie-estoque-atual"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight whitespace-nowrap"
                  >
                    Estoque
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre Estoque Atual"
                        className="inline-flex items-center justify-center p-0 text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-estoque-atual-tooltip">
                      <p>Gerenciado por movimentações de estoque</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Input
                  id="ie-estoque-atual"
                  type="number"
                  readOnly
                  disabled
                  value={
                    form.estoque_atual === '' ||
                    form.estoque_atual === null ||
                    form.estoque_atual === undefined
                      ? '0'
                      : String(form.estoque_atual)
                  }
                  className="h-10 w-full rounded-md font-mono border border-neutral-300 dark:border-neutral-700 bg-muted/50 text-muted-foreground cursor-not-allowed text-sm"
                />
              </div>

              {/* 2. Estoque Minimo */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="h-5 flex items-center">
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span
                          tabIndex={-1}
                          aria-hidden={true}
                          className="inline-flex items-center cursor-help select-none"
                        >
                          <Label
                            htmlFor="ie-estoque-minimo"
                            className="text-[13px] font-normal text-muted-foreground cursor-help block leading-tight pointer-events-none whitespace-nowrap"
                          >
                            Mínimo <span className="text-destructive">*</span>
                          </Label>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent id="ie-estoque-minimo-tooltip">
                        <p>Alerta de reposição</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <DecimalNumberInput
                  id="ie-estoque-minimo"
                  aria-describedby="ie-estoque-minimo-tooltip"
                  value={form.estoque_minimo}
                  onChange={(v) => onUpdate('estoque_minimo', v)}
                  placeholder="Ex: 10.00"
                  disabled={disabled}
                  hasError={isEstoqueMinimoEmpty}
                  className="w-full"
                />
                {isEstoqueMinimoEmpty && (
                  <p className="text-xs text-destructive mt-1">Informe o estoque minimo</p>
                )}
              </div>

              {/* 3. Custo médio */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="h-5 flex items-center gap-1.5">
                  <Label
                    htmlFor="ie-custo"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight whitespace-nowrap"
                  >
                    Custo médio
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre Custo Médio"
                        className="inline-flex items-center justify-center p-0 text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-custo-tooltip">
                      <p>Custo médio de 4 meses</p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <div
                  id="ie-custo"
                  aria-describedby="ie-custo-tooltip"
                  className="h-10 w-full rounded-md border border-neutral-300 dark:border-neutral-700 bg-muted/50 px-2.5 flex items-center font-mono text-sm text-foreground select-text gap-1 whitespace-nowrap overflow-hidden text-ellipsis"
                >
                  <span className="truncate">
                    {new Intl.NumberFormat('pt-BR', {
                      style: 'currency',
                      currency: 'BRL',
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(
                      typeof form.custo === 'number' && !isNaN(form.custo) ? form.custo : 0,
                    )}
                  </span>
                  {form.custo_fallback && (
                    <span className="text-[11px] font-sans text-muted-foreground select-none shrink-0">
                      (últ.)
                    </span>
                  )}
                </div>
              </div>

              {/* 4. Contagem */}
              {renderUnidadeSelect('unidade_contagem', 'Contagem', 'Usada na contagem de estoque')}

              {/* 5. Compra */}
              {renderUnidadeSelect('unidade_compra', 'Compra', 'Usada na compra do fornecedor')}

              {/* 6. Consumo */}
              {renderUnidadeSelect('unidade_consumo', 'Consumo', 'Usada no consumo e produção')}
            </div>
          </section>

          {/* ================== SEÇÃO 3: Conversões ================== */}
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <h3 className="text-base font-semibold text-foreground border-b border-border pb-3">
              Conversões
            </h3>

            {/* Fatores compact numeric fields distribuídos proporcionalmente na largura ampliada da coluna direita */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              {/* FCC */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center gap-1.5 leading-tight min-h-[16px]">
                  <Label
                    htmlFor="ie-fcc"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight"
                  >
                    FC Compras (informativo)
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre FCCE (Fator de Conversão de Compras e Estoque)"
                        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] -m-1 p-1 rounded-sm text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-fcc-tooltip">
                      <p>
                        <strong>Fator de Conversão — apenas informativo.</strong> Serve de
                        referência para você converter na hora de lançar. Não altera quantidade,
                        custo, estoque nem nenhum outro cálculo.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Ex.: ovo comprado em UNIDADE e consumido em KG. 1 ovo = 0,045 kg → FCCE =
                        0,045. Se a nota traz 120 ovos, você lança <strong>5,400 kg</strong> (120 ×
                        0,045) — o fator só mostra essa conta, o sistema não a faz sozinho.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        O que entra no estoque é exatamente o que você digitar no Qtd/Peso.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <DecimalNumberInput
                  id="ie-fcc"
                  aria-describedby="ie-fcc-tooltip"
                  value={form.fator_conversao_compra}
                  onChange={(v) => onUpdate('fator_conversao_compra', v)}
                  placeholder="Ex: 0,045"
                  disabled={disabled}
                  useComma={true}
                  decimals={3}
                  className="w-full"
                />
              </div>

              {/* FC */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center gap-1.5 leading-tight min-h-[16px]">
                  <Label
                    htmlFor="ie-fc"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight"
                  >
                    FC Perda
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre FC Perda (Fator de Correção)"
                        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] -m-1 p-1 rounded-sm text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-fc-tooltip">
                      <p>
                        <strong>FC Perda.</strong> Ajusta a quantidade na baixa por ficha técnica
                        quando o insumo <strong>perde</strong> no pré-preparo (casca, apara,
                        descarte).
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        A conta é sempre sobre o BRUTO: 4,500 kg brutos com FC 5% baixam
                        <strong> 4,275 kg líquidos</strong> de estoque (4,500 ÷ 1,05).
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Só perda aqui. Ganho de rendimento (arroz, feijão que absorvem água) fica no
                        <strong> FC Ganho</strong>.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <PercentNumberInput
                  id="ie-fc"
                  aria-describedby="ie-fc-tooltip"
                  value={form.fator_correcao}
                  onChange={(v) => onUpdate('fator_correcao', v)}
                  placeholder="Ex: 5,00%"
                  disabled={disabled}
                  className="w-full"
                />
              </div>

              {/* FCE */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center gap-1.5 leading-tight min-h-[16px]">
                  <Label
                    htmlFor="ie-fce"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight whitespace-nowrap"
                  >
                    FC Contagem
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre FC Contagem (converte unidade de contagem para a de consumo)"
                        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] -m-1 p-1 rounded-sm text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-fce-tooltip">
                      <p>
                        <strong>FC Contagem.</strong> Quantas unidades de CONSUMO há em 1 unidade de
                        CONTAGEM. É o fator que a contagem de estoque usa.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Ex.: guardanapo contado em PACOTE e consumido em UNIDADE. 1 pacote = 50
                        unidades → FC Contagem = 50. Contar 180 pacotes grava 9.000 unidades.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Deixe <strong>1</strong> quando a contagem já é feita na unidade de consumo
                        — na maioria dos insumos é o caso.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <DecimalNumberInput
                  id="ie-fce"
                  aria-describedby="ie-fce-tooltip"
                  value={form.fator_conversao_estoque}
                  onChange={(v) => onUpdate('fator_conversao_estoque', v)}
                  placeholder="Ex: 1,00"
                  disabled={disabled}
                  useComma={true}
                  className="w-full"
                />
              </div>

              {/* FT */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center gap-1.5 leading-tight min-h-[16px]">
                  <Label
                    htmlFor="ie-ft"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight"
                  >
                    FC Ganho
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre FC Ganho (Fator de Transformação/Total)"
                        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] -m-1 p-1 rounded-sm text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-ft-tooltip">
                      <p>
                        <strong>FC Ganho.</strong> Ajusta a quantidade na baixa por ficha técnica
                        quando o insumo <strong>ganha</strong> peso no preparo — cocção, hidratação.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Ex.: 1,000 kg de arroz cru rende 2,500 kg cozido → FT = 2,500. A baixa
                        consome o rendimento, não o peso cru.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Perda fica no <strong>FC Perda</strong>; ganho fica aqui. Um insumo não usa
                        os dois.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <DecimalNumberInput
                  id="ie-ft"
                  aria-describedby="ie-ft-tooltip"
                  value={form.fator_transformacao}
                  onChange={(v) => onUpdate('fator_transformacao', v)}
                  placeholder="Ex: 2,500"
                  disabled={disabled}
                  useComma={true}
                  decimals={3}
                  className="w-full"
                />
              </div>

              {/* Fator Derivação */}
              <div className="space-y-1.5 w-full min-w-0">
                <div className="flex items-center gap-1.5 leading-tight min-h-[16px]">
                  <Label
                    htmlFor="ie-fator-derivacao"
                    className="text-[13px] font-normal text-muted-foreground block leading-tight whitespace-nowrap"
                  >
                    Fator Derivação
                  </Label>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label="Informação sobre Fator Derivação"
                        className="inline-flex items-center justify-center min-w-[24px] min-h-[24px] -m-1 p-1 rounded-sm text-muted-foreground hover:text-foreground cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                      >
                        <HelpCircle className="w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent id="ie-fator-derivacao-tooltip">
                      <p>
                        <strong>Fator de Derivação.</strong> Um item MENOR que replica a ficha
                        técnica de um item de referência, em proporção — sem precisar criar ficha
                        própria.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Ex.: Caprese Grande tem Fator 1 (é a referência). A Caprese Individual usa
                        Fator 0,700 — herda a ficha da Grande com todos os insumos a 70%.
                      </p>
                      <p className="mt-1.5 text-muted-foreground">
                        Mudou a ficha da referência? A derivada muda junto. Precisa de ajuste só
                        dela? Então ela precisa de ficha própria.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </div>
                <Input
                  id="ie-fator-derivacao"
                  type="number"
                  aria-describedby="ie-fator-derivacao-tooltip"
                  value={form.fator_derivacao === '' ? '' : String(form.fator_derivacao)}
                  onChange={(e) =>
                    onUpdate('fator_derivacao', e.target.value === '' ? '' : Number(e.target.value))
                  }
                  placeholder="Ex: 1"
                  disabled={disabled}
                  className="h-10 w-full rounded-md font-mono border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent"
                />
              </div>
            </div>
          </section>

          {/* ================== SEÇÃO 3.5: Venda por Canal (Coluna Direita) ================== */}
          <VendaPorCanalPanel
            formVendaCanais={form.venda_canais || []}
            canaisVenda={canaisVenda}
            loading={canaisVendaLoading}
            error={canaisVendaError}
            disabled={disabled}
            precoGlobal={precoGlobal}
            onPrecoGlobalChange={(val) => {
              setPrecoGlobal(val)
              if (val !== '' && typeof val === 'number') {
                onApplyPrecoTodosCanais(val)
              }
            }}
            onUpdateCanal={onUpdateCanalVenda}
            onRefetch={onRefetchCanaisVenda}
          />
        </div>
      </div>
    </div>
  )
}

/* ------------------------ Form formatting components ------------------------ */

function DecimalNumberInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  className,
  hasError,
  useComma = true,
  decimals = 2,
}: {
  id?: string
  value: number | ''
  onChange: (val: number | '') => void
  placeholder?: string
  disabled?: boolean
  className?: string
  hasError?: boolean
  useComma?: boolean
  /** Casas decimais exibidas. O FCCE usa 3 (ex.: 0,045 kg por ovo). */
  decimals?: number
}) {
  const formatVal = (v: number | ''): string => {
    if (v === '' || v === null || v === undefined || isNaN(v)) return ''
    const formatted = Number(v).toFixed(decimals)
    return useComma ? formatted.replace('.', ',') : formatted
  }

  const [text, setText] = useState<string>(() => formatVal(value))
  const [isFocused, setIsFocused] = useState(false)

  // Sync external changes when not actively editing
  useEffect(() => {
    if (!isFocused) {
      setText(formatVal(value))
    }
  }, [value, isFocused, useComma])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    setText(raw)
    const normalized = raw.trim().replace(',', '.')
    if (normalized === '') {
      onChange('')
    } else {
      const num = Number(normalized)
      if (!isNaN(num)) {
        onChange(num)
      }
    }
  }

  const handleBlur = () => {
    setIsFocused(false)
    const normalized = text.trim().replace(',', '.')
    if (normalized === '') {
      setText('')
      onChange('')
      return
    }
    const num = Number(normalized)
    if (isNaN(num)) {
      setText(formatVal(value))
      if (value === '' || value === null || value === undefined || isNaN(value)) {
        onChange('')
      }
    } else {
      setText(formatVal(num))
      onChange(num)
    }
  }

  return (
    <Input
      id={id}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={handleChange}
      onFocus={() => {
        setIsFocused(true)
        if (value !== '' && value !== null && value !== undefined && !isNaN(value)) {
          // usa `decimals` — antes era fixo em 2 e truncava o 0,045 do FCCE
          const f = Number(value).toFixed(decimals)
          setText(useComma ? f.replace('.', ',') : f)
        }
      }}
      onBlur={handleBlur}
      placeholder={placeholder}
      disabled={disabled}
      className={cn(
        'h-10 rounded-md font-mono border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent',
        hasError && 'border-destructive focus-visible:ring-destructive',
        className,
      )}
    />
  )
}

function PercentNumberInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  className,
}: {
  id?: string
  value: number | ''
  onChange: (val: number | '') => void
  placeholder?: string
  disabled?: boolean
  className?: string
}) {
  const formatVal = (v: number | ''): string => {
    if (v === '' || v === null || v === undefined || isNaN(v)) return ''
    return `${Number(v).toFixed(2).replace('.', ',')}%`
  }

  const [text, setText] = useState<string>(() => formatVal(value))
  const [isFocused, setIsFocused] = useState(false)

  useEffect(() => {
    if (!isFocused) {
      setText(formatVal(value))
    }
  }, [value, isFocused])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    setText(raw)
    const clean = raw.replace('%', '').trim().replace(',', '.')
    if (clean === '') {
      onChange('')
    } else {
      const num = Number(clean)
      if (!isNaN(num)) {
        onChange(num)
      }
    }
  }

  const handleFocus = () => {
    setIsFocused(true)
    // When focusing, show number with comma decimal
    if (value === '' || value === null || value === undefined || isNaN(value)) {
      setText('')
    } else {
      setText(Number(value).toFixed(2).replace('.', ','))
    }
  }

  const handleBlur = () => {
    setIsFocused(false)
    const clean = text.replace('%', '').trim().replace(',', '.')
    if (clean === '') {
      setText('')
      onChange('')
      return
    }
    const num = Number(clean)
    if (isNaN(num)) {
      setText(formatVal(value))
      if (value === '' || value === null || value === undefined || isNaN(value)) {
        onChange('')
      }
    } else {
      setText(formatVal(num))
      onChange(num)
    }
  }

  return (
    <Input
      id={id}
      type="text"
      inputMode="decimal"
      value={text}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      placeholder={placeholder}
      disabled={disabled}
      className={cn(
        'h-10 rounded-md font-mono border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent',
        className,
      )}
    />
  )
}

function CurrencyInput({
  id,
  value,
  onChange,
  placeholder = 'R$ 0,00',
  disabled,
  className,
  hasError,
}: {
  id?: string
  value: number | ''
  onChange: (val: number | '') => void
  placeholder?: string
  disabled?: boolean
  className?: string
  hasError?: boolean
}) {
  const formatAsCurrency = (val: number | ''): string => {
    if (val === '' || val === null || val === undefined || isNaN(val)) return ''
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(val)
  }

  const [text, setText] = useState<string>(() => formatAsCurrency(value))

  useEffect(() => {
    setText(formatAsCurrency(value))
  }, [value])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value
    // Strip all non-digits
    const digits = raw.replace(/\D/g, '')
    if (!digits) {
      setText('')
      onChange('')
      return
    }
    // Convert integer cents into a float number
    const numericValue = Number(digits) / 100
    setText(formatAsCurrency(numericValue))
    onChange(numericValue)
  }

  return (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      value={text}
      onChange={handleChange}
      placeholder={placeholder}
      disabled={disabled}
      className={cn(
        'h-10 rounded-md font-mono border border-neutral-300 dark:border-neutral-700 bg-background text-sm placeholder:text-muted-foreground/60 focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent',
        hasError && 'border-destructive focus-visible:ring-destructive',
        className,
      )}
    />
  )
}

/* ============================ STATES & HELPERS ============================ */

interface VendaPorCanalPanelProps {
  formVendaCanais: InsumoVendaCanalEntry[]
  canaisVenda: import('@/types/cadastrosGerais').CadastroGeralItem[]
  loading: boolean
  error: boolean
  disabled: boolean
  precoGlobal: number | ''
  onPrecoGlobalChange: (val: number | '') => void
  onUpdateCanal: (canalId: string, habilitado: boolean, preco?: number) => void
  onRefetch: () => Promise<unknown>
}

function VendaPorCanalPanel({
  formVendaCanais,
  canaisVenda,
  loading,
  error,
  disabled,
  precoGlobal,
  onPrecoGlobalChange,
  onUpdateCanal,
  onRefetch,
}: VendaPorCanalPanelProps) {
  const { toast } = useToast()
  const errorToastShownRef = useRef(false)

  // Dispara toast de erro em PT-BR quando error for true
  useEffect(() => {
    if (error && !errorToastShownRef.current) {
      errorToastShownRef.current = true
      toast({
        title: 'Não foi possível carregar os canais de venda',
        variant: 'destructive',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              errorToastShownRef.current = false
              void onRefetch()
            }}
            className="border-destructive/30 hover:bg-destructive/10 text-destructive-foreground"
          >
            Tentar novamente
          </Button>
        ),
      })
    } else if (!error) {
      errorToastShownRef.current = false
    }
  }, [error, toast, onRefetch])

  // Map rápido dos drafts por canal_id
  const draftMap = useMemo(() => {
    const map = new Map<string, InsumoVendaCanalEntry>()
    for (const item of formVendaCanais) {
      if (item && item.canal_id) {
        map.set(item.canal_id, item)
      }
    }
    return map
  }, [formVendaCanais])

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
        <h3 className="text-base font-semibold text-foreground">Venda por Canal</h3>

        {!loading && !error && canaisVenda.length > 0 && (
          <div className="flex items-center gap-2.5">
            <Label
              htmlFor="ie-venda-preco-global"
              className="text-[13px] font-normal text-muted-foreground shrink-0 select-none whitespace-nowrap"
            >
              Aplicar preço a todos
            </Label>
            <div className="w-40 sm:w-44 min-w-0">
              <CurrencyInput
                id="ie-venda-preco-global"
                value={precoGlobal}
                onChange={(val) => onPrecoGlobalChange(val)}
                placeholder="Use este campo para alterar todos os preços"
                disabled={disabled}
                className="h-9 w-full placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
              />
            </div>
          </div>
        )}

        {loading && (
          <div className="flex items-center gap-2.5">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-9 w-40 rounded-md" />
          </div>
        )}
      </div>

      {/* 1. LOADING STATE: skeleton rows matching grid shape, inputs disabled, no spinner blocking rest */}
      {loading ? (
        <div className="space-y-3">
          <div className="rounded-md border border-border overflow-hidden">
            <div className="bg-muted/40 p-3 border-b border-border grid grid-cols-12 gap-2 text-xs font-medium text-muted-foreground">
              <span className="col-span-2 sm:col-span-1">Ativo</span>
              <span className="col-span-6 sm:col-span-7">Canal</span>
              <span className="col-span-4 sm:col-span-4 text-right">Preço</span>
            </div>
            <div className="p-3 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-2 sm:col-span-1">
                    <Skeleton className="h-4 w-4 rounded" />
                  </div>
                  <div className="col-span-6 sm:col-span-7">
                    <Skeleton className="h-4 w-28" />
                  </div>
                  <div className="col-span-4 sm:col-span-4">
                    <Skeleton className="h-9 w-full rounded-md" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : error ? (
        /* 3. ERROR STATE: alerta com botão Tentar novamente */
        <div className="py-6 px-4 text-center rounded-lg border border-destructive/30 bg-destructive/5 space-y-3">
          <p className="text-sm text-destructive font-medium">
            Não foi possível carregar os canais de venda
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void onRefetch()}
            className="border-destructive/30 hover:bg-destructive/10 text-destructive-foreground min-h-[36px]"
          >
            Tentar novamente
          </Button>
        </div>
      ) : canaisVenda.length === 0 ? (
        /* 2. EMPTY STATE: sem canais ativos em cadastros */
        <div className="py-8 px-4 text-center rounded-lg border border-border/60 bg-muted/20 space-y-1.5">
          <p className="text-sm font-medium text-foreground">Nenhum canal de venda cadastrado</p>
          <p className="text-xs text-muted-foreground/80">
            Cadastre canais em Cadastros › Canal de Vendas
          </p>
        </div>
      ) : (
        /* Painel com conteúdo */
        <div className="space-y-4">
          {/* Grid with one row per active channel, three columns */}
          <div className="rounded-lg border border-border overflow-hidden bg-background">
            <div className="bg-muted/40 px-3.5 py-2.5 border-b border-border flex items-center gap-3 text-xs font-medium text-muted-foreground">
              <span className="w-8 shrink-0 text-center">Ativo</span>
              <span className="flex-1 min-w-0">Canal</span>
              <span className="w-24 md:w-28 shrink-0 text-right pr-1">Preço</span>
            </div>

            <div className="divide-y divide-border">
              {canaisVenda.map((canal) => {
                const entry = draftMap.get(canal.id)
                const isHabilitado = Boolean(entry?.habilitado)
                const precoVal =
                  entry && typeof entry.preco === 'number' && !isNaN(entry.preco)
                    ? entry.preco
                    : isHabilitado
                      ? 0
                      : ''

                return (
                  <div
                    key={canal.id}
                    className={cn(
                      'px-3.5 py-2.5 flex items-center gap-3 transition-colors',
                      !isHabilitado && 'opacity-60 bg-muted/10',
                    )}
                  >
                    {/* Checkbox for enablement: narrow and vertically centered */}
                    <div className="w-8 shrink-0 flex items-center justify-center">
                      <Checkbox
                        id={`canal-check-${canal.id}`}
                        aria-label={`Habilitar canal ${canal.nome}`}
                        checked={isHabilitado}
                        disabled={disabled}
                        onCheckedChange={(checked) => {
                          const nextHabilitado = checked === true
                          onUpdateCanal(
                            canal.id,
                            nextHabilitado,
                            nextHabilitado ? (entry?.preco ?? 0) : (entry?.preco ?? 0),
                          )
                        }}
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                    </div>

                    {/* Channel name: flexible */}
                    <div className="flex-1 min-w-0">
                      <Label
                        htmlFor={`canal-check-${canal.id}`}
                        className={cn(
                          'text-sm font-medium cursor-pointer truncate block select-none',
                          isHabilitado ? 'text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {canal.nome}
                      </Label>
                    </div>

                    {/* Monetary price input: compact width approx w-24 to w-28 */}
                    <div className="w-24 md:w-28 shrink-0 flex justify-end">
                      <CurrencyInput
                        id={`canal-preco-${canal.id}`}
                        value={precoVal}
                        onChange={(val) => {
                          const num = val === '' ? 0 : Number(val)
                          onUpdateCanal(canal.id, isHabilitado, num)
                        }}
                        placeholder="0,00"
                        disabled={disabled || !isHabilitado}
                        className={cn(
                          'h-9 w-full text-right font-mono text-xs sm:text-sm placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                          (!isHabilitado || disabled) &&
                            'bg-muted/50 text-muted-foreground cursor-not-allowed border-dashed',
                        )}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string
  description: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center min-h-[400px] text-center px-4 py-16 rounded-xl border border-border bg-card shadow-sm">
      <div className="w-16 h-16 rounded-full bg-muted flex items-center justify-center mb-4">
        <Package className="w-8 h-8 text-muted-foreground" aria-hidden />
      </div>
      <h2 className="text-xl font-semibold text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground max-w-[380px] mt-1.5 mb-6">{description}</p>
      <Button onClick={onAction} className="h-10 px-5 min-h-[44px]">
        {actionLabel}
      </Button>
    </div>
  )
}

function ErrorState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string
  description: string
  actionLabel: string
  onAction: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-4 py-16 px-4 text-center">
      <AlertCircle className="w-12 h-12 text-destructive" aria-hidden />
      <h2 className="text-lg font-semibold text-foreground">{title}</h2>
      <p className="text-sm text-muted-foreground max-w-[360px]">{description}</p>
      <Button
        variant="outline"
        onClick={onAction}
        className="h-11 rounded-lg border-border min-h-[44px]"
      >
        <RefreshCw className="w-4 h-4 mr-2" /> {actionLabel}
      </Button>
    </div>
  )
}

function FormSkeleton() {
  return (
    <div className="space-y-4 w-full animate-pulse">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Coluna Esquerda Skeleton: Identificação + Observações */}
        <div className="space-y-4 lg:col-span-5">
          {/* Seção 1 Skeleton: Identificação */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <Skeleton className="h-6 w-32 pb-2" />
            <div className="flex flex-col gap-4">
              {/* Row 1: Item (reduzido) + Código (mesma linha) + Ativo */}
              <div className="flex flex-col md:flex-row md:items-end gap-3 w-full">
                <div className="w-full md:w-[60%] space-y-1.5">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 w-full md:flex-1 md:min-w-[5.5rem]">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="h-10 flex items-center shrink-0">
                  <div className="inline-flex items-center gap-2">
                    <Skeleton className="h-5 w-9 rounded-full" />
                    <Skeleton className="h-4 w-10" />
                  </div>
                </div>
              </div>
              {/* Row 2: Natureza, Sub-natureza, Marca */}
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-4">
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:max-w-[14rem] md:flex-1">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 w-full md:w-48 md:min-w-[10rem] md:max-w-[14rem] md:flex-1">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 w-full md:w-48 md:min-w-[10rem] md:max-w-[14rem] md:flex-1">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
              </div>
              {/* Row 3: Item Pai, Grupo, Subgrupo (reduzidos 10%) */}
              <div className="flex flex-col md:flex-row md:flex-wrap md:items-start gap-3">
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
                <div className="space-y-1.5 w-full md:w-44 md:min-w-[10rem] md:flex-1">
                  <Skeleton className="h-4 w-16" />
                  <Skeleton className="h-10 w-full rounded-md" />
                </div>
              </div>
              {/* Row 4: Fornecedor (reduzido 30% em md+) */}
              <div className="space-y-1.5 w-full md:w-[70%]">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              {/* Row 5: Filial de destino */}
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>

          {/* Seção 4 Skeleton: Observações (Coluna Esquerda - reduzido 30% em md+) */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <Skeleton className="h-6 w-32 pb-2" />
            <div className="space-y-1.5 w-full md:w-[70%]">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-20 w-full rounded-md" />
            </div>
          </div>
        </div>

        {/* Coluna Direita Skeleton: Estoque/Custos + Conversões + Venda por Canal */}
        <div className="space-y-4 lg:col-span-7">
          {/* Seção 2 Skeleton: Estoque e Custos */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <Skeleton className="h-6 w-40" />
              <div className="inline-flex items-center gap-2">
                <Skeleton className="h-5 w-9 rounded-full" />
                <Skeleton className="h-4 w-24" />
              </div>
            </div>
            {/* 6 campos em UMA ÚNICA LINHA em telas largas */}
            <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 items-start">
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <div className="h-5 flex items-center">
                  <Skeleton className="h-4 w-16" />
                </div>
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>

          {/* Seção 3 Skeleton: Conversões */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <Skeleton className="h-6 w-32 pb-2" />
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-12" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="space-y-1.5 w-full">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>

          {/* Seção Skeleton: Venda por Canal (Coluna Direita) */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
              <Skeleton className="h-6 w-36" />
              <div className="flex items-center gap-2.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-9 w-40 rounded-md" />
              </div>
            </div>
            <div className="space-y-3">
              <div className="space-y-2">
                <Skeleton className="h-8 w-full rounded" />
                <Skeleton className="h-8 w-full rounded" />
                <Skeleton className="h-8 w-full rounded" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function validateField(
  field: keyof InsumoFormState,
  value: InsumoFormState[keyof InsumoFormState],
): boolean {
  if (field === 'item') return typeof value === 'string' && value.trim() !== ''
  if (field === 'codigo') return value !== '' && value !== null && !isNaN(Number(value))
  if (field === 'natureza') return value !== ''
  if (field === 'destino') return Array.isArray(value) ? value.length > 0 : Boolean(value)
  return true
}

function validateForm(form: InsumoFormState | null): {
  valid: boolean
  firstInvalidField: keyof InsumoFormState | null
} {
  if (!form) return { valid: false, firstInvalidField: 'item' }
  const required: (keyof InsumoFormState)[] = ['item', 'codigo', 'natureza', 'destino']
  for (const f of required) {
    if (!validateField(f, form[f])) {
      return { valid: false, firstInvalidField: f }
    }
  }
  return { valid: true, firstInvalidField: null }
}

/* ====================== fornecedor searchable combobox ====================== */

/**
 * Normaliza texto para busca server-side e client-side:
 * toLowerCase + NFD + remove acentos + trim
 */
function normalizeFornecedorSearchText(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

interface FornecedorComboboxProps {
  id?: string
  ariaDescribedby?: string
  value: string
  onChange: (val: string) => void
  options?: FornecedorOption[]
  disabled?: boolean
  hasError?: boolean
}

function FornecedorCombobox({
  id,
  ariaDescribedby,
  value,
  onChange,
  disabled,
  hasError,
}: FornecedorComboboxProps) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<FornecedorOption[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedRecord, setSelectedRecord] = useState<FornecedorOption | null>(null)

  // Dialog de cadastro inline de favorecido
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submittingFav, setSubmittingFav] = useState(false)
  const [tiposList, setTiposList] = useState<TipoFavorecido[]>([])
  const [initialFavorecido, setInitialFavorecido] = useState<any>(null)

  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const lastSearchTermRef = useRef<string>('')

  // Map de tipos_favorecido
  const tiposMap = useMemo(() => {
    const map = new Map<string, TipoFavorecido>()
    for (const t of tiposList) {
      if (t && t.id) map.set(t.id, t)
    }
    return map
  }, [tiposList])

  // Carrega tipos de favorecido sob demanda quando dialog abrir
  useEffect(() => {
    if (!dialogOpen) return
    let mounted = true
    tiposFavorecidoService
      .list()
      .then((tipos) => {
        if (mounted && Array.isArray(tipos)) {
          setTiposList(tipos)
        }
      })
      .catch((err) => {
        console.warn('[FornecedorCombobox] Erro ao carregar tipos de favorecido:', err)
      })
    return () => {
      mounted = false
    }
  }, [dialogOpen])

  // Garante que o fornecedor selecionado pelo `value` seja buscado por getOne caso ainda não esteja em cache
  useEffect(() => {
    if (!value) {
      setSelectedRecord(null)
      return
    }

    if (selectedRecord && selectedRecord.id === value) {
      return
    }

    const inResults = results.find((r) => r.id === value)
    if (inResults) {
      setSelectedRecord(inResults)
      return
    }

    let mounted = true
    pb.collection('fornecedores')
      .getOne(value, { fields: 'id,nome', requestKey: null })
      .then((rec) => {
        if (mounted && rec) {
          const opt: FornecedorOption = {
            id: rec.id,
            nome: String(rec.nome || '').trim(),
          }
          setSelectedRecord(opt)
        }
      })
      .catch((err) => {
        // Se registro não existir mais ou falhar, ignora silenciosamente
        console.warn('[FornecedorCombobox] Erro ao buscar fornecedor selecionado:', err)
      })

    return () => {
      mounted = false
    }
  }, [value, selectedRecord, results])

  // Cache com todos os fornecedores ativos carregados paginados até o fim
  const allFornecedoresRef = useRef<FornecedorOption[] | null>(null)
  const isFetchingAllRef = useRef(false)

  // Função central de busca sobre o conjunto COMPLETO de fornecedores ativos
  const executeSearch = useCallback(
    async (searchTerm: string) => {
      lastSearchTermRef.current = searchTerm

      setLoading(true)
      try {
        // Se ainda não temos todos os fornecedores em cache, busca com paginação completa
        if (!allFornecedoresRef.current && !isFetchingAllRef.current) {
          isFetchingAllRef.current = true
          const allLoaded: FornecedorOption[] = []
          let page = 1
          const perPage = 200
          while (true) {
            const res = await pb
              .collection('fornecedores')
              .getList<FornecedorOption>(page, perPage, {
                filter: 'ativo = true && (isFornecedor = true || perfis ~ "iddoqntk0fg38ka")',
                sort: 'nome',
                fields: 'id,nome',
                requestKey: null,
              })
            for (const item of res.items) {
              allLoaded.push({
                id: item.id,
                nome: String(item.nome || '').trim(),
              })
            }
            if (res.page >= res.totalPages || res.items.length === 0) {
              break
            }
            page++
          }
          allFornecedoresRef.current = allLoaded
          isFetchingAllRef.current = false
        }

        const fullList = allFornecedoresRef.current || []
        const rawTrimmed = (searchTerm || '').trim()
        const norm = normalizeFornecedorSearchText(rawTrimmed)

        if (!norm) {
          setResults(fullList)
        } else {
          const filtered = fullList.filter((f) =>
            normalizeFornecedorSearchText(f.nome).includes(norm),
          )
          setResults(filtered)
        }
      } catch (err: unknown) {
        isFetchingAllRef.current = false
        const errObj = err as { name?: string; isAbort?: boolean }
        if (errObj?.name === 'AbortError' || errObj?.isAbort) {
          return
        }
        console.warn('[FornecedorCombobox] Erro ao buscar fornecedores:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível buscar fornecedores',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => executeSearch(searchTerm)}>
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

  // Ao abrir o popover, faz a busca inicial (ou com o termo atual)
  useEffect(() => {
    if (open) {
      executeSearch(query)
    } else {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
      }
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
      }
      setLoading(false)
    }
  }, [open, executeSearch])

  // Debounce de 300ms ao digitar
  const handleQueryChange = (val: string) => {
    setQuery(val)
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current)
    }
    searchTimerRef.current = setTimeout(() => {
      executeSearch(val)
    }, 300)
  }

  // Garante que a opção selecionada permaneça sempre visível no topo
  const displayOptions = useMemo(() => {
    const list = [...results]
    if (value && selectedRecord && !list.some((r) => r.id === value)) {
      list.unshift(selectedRecord)
    }
    return list
  }, [results, value, selectedRecord])

  // Abrir o diálogo de cadastro pré-preenchido
  const handleOpenCreate = () => {
    const trimmed = query.trim()
    setInitialFavorecido({
      id: '',
      nome: trimmed,
      tipo_pessoa: 'PJ',
      isFornecedor: true,
      isCliente: false,
      isFuncionario: false,
      isSocio: false,
    })
    setDialogOpen(true)
  }

  // Salvar novo favorecido criado no diálogo
  const handleSaveFavorecido = async (formData: FavorecidoCreateInput) => {
    setSubmittingFav(true)
    try {
      const payload: FavorecidoCreateInput = {
        ...formData,
        isFornecedor: true,
        isCliente: false,
        isFuncionario: false,
      }
      const created = await favorecidosService.create(payload)
      const newOpt: FornecedorOption = {
        id: created.id,
        nome: created.nome,
      }
      if (allFornecedoresRef.current) {
        allFornecedoresRef.current = [
          newOpt,
          ...allFornecedoresRef.current.filter((r) => r.id !== newOpt.id),
        ]
      }
      setSelectedRecord(newOpt)
      setResults((prev) => [newOpt, ...prev.filter((r) => r.id !== newOpt.id)])
      onChange(created.id)
      setDialogOpen(false)
      setOpen(false)
      setQuery('')
      toast({
        title: 'Sucesso',
        description: 'Fornecedor cadastrado com sucesso',
      })
    } catch (err) {
      console.error('[FornecedorCombobox] Erro ao cadastrar fornecedor:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao cadastrar fornecedor',
        description: 'Não foi possível salvar o fornecedor. Tente novamente.',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => handleSaveFavorecido(formData)}>
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setSubmittingFav(false)
    }
  }

  const selectedName = selectedRecord ? selectedRecord.nome : ''

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            aria-describedby={ariaDescribedby}
            disabled={disabled}
            aria-label="Selecionar fornecedor"
            className={cn(
              'flex h-10 min-h-[40px] w-full items-center justify-between rounded-md border border-neutral-300 dark:border-neutral-700 bg-background px-3 py-2 text-sm text-left transition-colors',
              'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-transparent',
              hasError && 'border-destructive focus-visible:ring-destructive',
              disabled && 'opacity-50 cursor-not-allowed bg-muted/30',
            )}
          >
            <span
              className={selectedName ? 'text-foreground truncate' : 'text-muted-foreground/60'}
            >
              {selectedName || 'Selecione o fornecedor'}
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 opacity-50" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 p-2 shadow-lg z-[100]">
          <div className="relative mb-2">
            <SearchIcon className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="Buscar fornecedor..."
              className="h-9 w-full rounded-md border border-input px-3 py-2 pl-9 pr-8 text-sm placeholder:text-muted-foreground"
              autoFocus
            />
            {loading && (
              <Loader2 className="w-4 h-4 absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground animate-spin pointer-events-none" />
            )}
          </div>
          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {!loading && displayOptions.length === 0 ? (
              <div className="px-2 py-4 text-center space-y-2.5">
                <p className="text-xs text-muted-foreground">Nenhum fornecedor encontrado</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleOpenCreate}
                  className="h-8 text-xs font-medium w-full gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Cadastrar novo fornecedor
                </Button>
              </div>
            ) : (
              displayOptions.map((f) => {
                const isChecked = value === f.id
                return (
                  <label
                    key={f.id}
                    className={cn(
                      'flex items-center gap-2.5 py-2 px-3 text-sm rounded-sm hover:bg-muted/30 cursor-pointer transition-colors',
                      isChecked && 'bg-muted/30 font-medium',
                    )}
                    onClick={(e) => {
                      e.preventDefault()
                      if (isChecked) {
                        onChange('')
                      } else {
                        onChange(f.id)
                        setSelectedRecord(f)
                        setOpen(false)
                        setQuery('')
                      }
                    }}
                  >
                    <Checkbox
                      checked={isChecked}
                      onCheckedChange={() => {
                        if (isChecked) {
                          onChange('')
                        } else {
                          onChange(f.id)
                          setSelectedRecord(f)
                          setOpen(false)
                          setQuery('')
                        }
                      }}
                    />
                    <span className="truncate text-foreground flex-1">{f.nome}</span>
                  </label>
                )
              })
            )}
          </div>
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange('')
                setSelectedRecord(null)
                setOpen(false)
                setQuery('')
              }}
              className="mt-1 w-full text-left text-sm text-destructive hover:underline px-2.5 py-2 border-t border-border"
            >
              Remover fornecedor
            </button>
          )}
        </PopoverContent>
      </Popover>

      {/* Dialog inline para cadastrar novo fornecedor */}
      <FavorecidoDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        favorecido={initialFavorecido}
        activeTipos={tiposList}
        tiposMap={tiposMap}
        onSubmit={handleSaveFavorecido}
        submitting={submittingFav}
      />
    </>
  )
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia(REDUCED_MOTION_QUERY)
    const update = () => setReduced(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return reduced
}
