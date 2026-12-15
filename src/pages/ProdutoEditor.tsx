import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Loader2,
  Package,
  AlertCircle,
  RefreshCw,
  Check,
  Plus,
  ChevronDown,
  ClipboardList,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FornecedorCombobox } from '@/components/FornecedorCombobox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToastAction } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { produtosService } from '@/services/produtos'
import { fetchCanaisVendaAtivos } from '@/services/cadastrosGerais'
import { fetchFiliais } from '@/services/filiais'
import { planoContasService } from '@/services/plano-contas'
import { fetchFornecedores } from '@/services/fornecedores'
import { fetchNaturezasOptions, fetchSubNaturezasOptions } from '@/services/insumo-editor'
import { cn } from '@/lib/utils'
import { calcularCustoTotalFicha, calcularCmvTeorico } from '@/lib/ficha-tecnica-custo'
import { HistoricoPrecosPanel } from '@/components/produtos/HistoricoPrecosPanel'
import { fichaTecnicaService } from '@/services/ficha-tecnica'
import type { ProdutoInsumo } from '@/types/ficha-tecnica'
import type {
  Produto,
  ProdutoOrigem,
  ProdutoUpdateInput,
  ProdutoVendaCanalEntry,
} from '@/types/produtos'
import type { Filial, Fornecedor } from '@/types/inventory'
import type { PlanoContasItem } from '@/types/plano-contas'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'

/* ------------------------------ formatting helpers ------------------------------ */

function formatProdutoTipoDisplay(tipo: string | null | undefined): string {
  if (!tipo) return '—'
  if (tipo === 'Producao') return 'Produção'
  if (tipo === 'Revenda') return 'Revenda'
  if (tipo === 'Composto') return 'Composto'
  return tipo
}

function formatReverseMask(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '0,00'
  const digits = String(value).replace(/\D/g, '')
  if (!digits) return '0,00'
  const normalizedDigits = digits.replace(/^0+/, '') || ''
  const padded = normalizedDigits.padStart(3, '0')
  const intPart = padded.slice(0, -2)
  const decPart = padded.slice(-2)
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${formattedInt},${decPart}`
}

/* ------------------------------ Currency Input ------------------------------ */

function CurrencyInput({
  id,
  value,
  onChange,
  placeholder = '0,00',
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
  const formatAsCurrency = (val: number | ''): string => {
    if (val === '' || val === null || val === undefined || isNaN(val)) return ''
    return new Intl.NumberFormat('pt-BR', {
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
    const digits = raw.replace(/\D/g, '')
    if (!digits) {
      setText('')
      onChange('')
      return
    }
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
        'h-10 rounded-md font-mono border border-input bg-background text-sm placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1',
        className,
      )}
    />
  )
}

/* ------------------------------ Venda por Canal Panel ------------------------------ */

interface VendaPorCanalPanelProps {
  formVendaCanais: ProdutoVendaCanalEntry[]
  canaisVenda: CadastroGeralItem[]
  loading: boolean
  error: boolean
  disabled: boolean
  precoVenda: string
  onPrecoVendaChange: (digits: string) => void
  onUpdateCanal: (canalId: string, habilitado: boolean, preco?: number) => void
  /** Data de vigência por canal ('' = hoje). */
  datasVigencia: Record<string, string>
  onDataVigenciaChange: (canalId: string, data: string) => void
  custoFicha: number | null
  onRefetch: () => Promise<unknown>
}

function VendaPorCanalPanel({
  formVendaCanais,
  canaisVenda,
  loading,
  error,
  disabled,
  precoVenda,
  onPrecoVendaChange,
  onUpdateCanal,
  datasVigencia,
  onDataVigenciaChange,
  custoFicha,
  onRefetch,
}: VendaPorCanalPanelProps) {
  const { toast } = useToast()
  const errorToastShownRef = useRef(false)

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

  const draftMap = useMemo(() => {
    const map = new Map<string, ProdutoVendaCanalEntry>()
    for (const item of formVendaCanais) {
      if (item && item.canal_id) {
        map.set(item.canal_id, item)
      }
    }
    return map
  }, [formVendaCanais])

  return (
    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <h3 className="text-sm font-semibold text-foreground">Venda por Canal</h3>

        {/* Preço de Venda mestre alinhado à direita no cabeçalho */}
        <div className="flex flex-col items-start sm:items-end gap-1">
          <div className="inline-flex items-center gap-2">
            <Label
              htmlFor="prod-preco-venda"
              className="text-[13px] font-normal text-muted-foreground select-none cursor-pointer whitespace-nowrap"
            >
              Preço de Venda
            </Label>
            <div className="relative w-36 sm:w-40">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-medium pointer-events-none select-none">
                R$
              </span>
              <input
                id="prod-preco-venda"
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                maxLength={10}
                value={precoVenda}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '')
                  onPrecoVendaChange(digits)
                }}
                disabled={disabled}
                className="h-9 sm:h-10 rounded-md border border-input bg-background pl-10 pr-3 text-sm text-foreground placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 transition-colors w-full min-h-[36px]"
              />
            </div>
          </div>
          <p className="text-[11px] sm:text-xs text-muted-foreground/45 dark:text-muted-foreground/40 text-left sm:text-right">
            Preço mestre — preenche os preços dos canais habilitados
          </p>
        </div>
      </div>

      {/* 1. LOADING STATE: skeleton rows matching grid shape */}
      {loading ? (
        <div className="space-y-3">
          <div className="rounded-md border border-border overflow-hidden">
            <div className="bg-muted/40 p-3 border-b border-border grid grid-cols-12 gap-2 text-xs font-medium text-muted-foreground">
              <span className="col-span-2 sm:col-span-1">Ativo</span>
              <span className="col-span-5 sm:col-span-6">Canal</span>
              <span className="col-span-3 sm:col-span-3 text-right">Preço</span>
              <span className="col-span-2 sm:col-span-2 text-right">CMV</span>
            </div>
            <div className="p-3 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-2 sm:col-span-1">
                    <Skeleton className="h-4 w-4 rounded" />
                  </div>
                  <div className="col-span-5 sm:col-span-6">
                    <Skeleton className="h-4 w-28" />
                  </div>
                  <div className="col-span-3 sm:col-span-3">
                    <Skeleton className="h-9 w-full rounded-md" />
                  </div>
                  <div className="col-span-2 sm:col-span-2 flex justify-end items-center">
                    <Skeleton className="h-4 w-10 rounded" />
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
          <div className="rounded-lg border border-border overflow-hidden bg-background">
            <div className="bg-muted/40 px-3.5 py-2.5 border-b border-border flex items-center gap-3 text-xs font-medium text-muted-foreground">
              <span className="w-8 shrink-0 text-center">Ativo</span>
              <span className="flex-1 min-w-0">Canal</span>
              <span className="w-24 md:w-28 shrink-0 text-right">Preço</span>
              <span
                className="w-14 md:w-16 shrink-0 text-right"
                title="CMV = custo total da ficha técnica ÷ preço do canal × 100"
              >
                CMV
              </span>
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
                const precoNumCanal =
                  entry && typeof entry.preco === 'number' && !isNaN(entry.preco) ? entry.preco : 0
                const precoDisplay = formatReverseMask(Math.round(precoNumCanal * 100))

                return (
                  <div
                    key={canal.id}
                    className={cn(
                      'px-3.5 py-2.5 flex items-center gap-3 transition-colors',
                      !isHabilitado && 'opacity-60 bg-muted/10',
                    )}
                  >
                    <div className="w-8 shrink-0 flex items-center justify-center">
                      <Checkbox
                        id={`canal-check-${canal.id}`}
                        aria-label={`Habilitar canal ${canal.nome}`}
                        checked={isHabilitado}
                        disabled={disabled}
                        onCheckedChange={(checked) => {
                          const nextHabilitado = checked === true
                          onUpdateCanal(canal.id, nextHabilitado)
                        }}
                        className="data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                      />
                    </div>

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

                    {/* Data da vigência: vazio = hoje. Só faz sentido em canal habilitado. */}
                    <div className="w-[132px] shrink-0 hidden sm:flex justify-end">
                      <input
                        type="date"
                        value={datasVigencia[canal.id] || ''}
                        onChange={(ev) => onDataVigenciaChange(canal.id, ev.target.value)}
                        disabled={disabled || !isHabilitado}
                        title={
                          datasVigencia[canal.id]
                            ? 'Data em que este preço passa a valer'
                            : 'Em branco: vale a partir de hoje'
                        }
                        aria-label={`Data de vigência do preço em ${canal.nome}`}
                        className={cn(
                          'h-9 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground',
                          (!isHabilitado || disabled) &&
                            'bg-muted/50 text-muted-foreground cursor-not-allowed border-dashed',
                        )}
                      />
                    </div>

                    {/* CMV calculado sobre o preço do canal: custo da ficha ÷ preço × 100 (mesma
                        fonte de custo das telas de custo — ficha-tecnica-custo.ts) */}
                    <div className="w-14 md:w-16 shrink-0 flex justify-end">
                      {custoFicha === null ? (
                        <span
                          className="text-xs sm:text-sm font-mono tabular-nums text-muted-foreground/45 dark:text-muted-foreground/40"
                          title="Custo da ficha técnica em carregamento"
                        >
                          …
                        </span>
                      ) : (
                        (() => {
                          const cmvCanal = calcularCmvTeorico(custoFicha, precoNumCanal)
                          if (cmvCanal === null) {
                            return (
                              <span className="text-xs sm:text-sm font-mono tabular-nums text-muted-foreground/45 dark:text-muted-foreground/40">
                                —
                              </span>
                            )
                          }
                          return (
                            <span
                              className="text-xs sm:text-sm font-mono tabular-nums text-foreground"
                              title={`CMV = R$ ${formatReverseMask(Math.round(custoFicha * 100))} ÷ R$ ${precoDisplay} × 100`}
                            >
                              {cmvCanal.toFixed(1).replace('.', ',')}%
                            </span>
                          )
                        })()
                      )}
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

/* ------------------------------ Empty & Error States ------------------------------ */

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
    <div className="w-full flex flex-col items-center justify-center min-h-[400px] text-center px-4 py-16 rounded-xl border border-border bg-card shadow-sm">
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
    <div className="w-full flex flex-col items-center gap-4 py-16 px-4 text-center rounded-xl border border-border bg-card shadow-sm">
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

/* ------------------------------ Form Skeletons ------------------------------ */

function FormSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Coluna Esquerda: Dados Principais + Classificação */}
        <div className="space-y-6">
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <Skeleton className="h-5 w-36" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-5 w-9 rounded-full" />
                <Skeleton className="h-4 w-24" />
              </div>
            </div>
            <div className="grid grid-cols-12 gap-4">
              <div className="col-span-12 sm:col-span-8 space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-4 space-y-1.5">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-1.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-1.5">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <Skeleton className="h-5 w-28 pb-2" />
            <div className="grid grid-cols-12 gap-4">
              <div className="col-span-12 sm:col-span-4 space-y-1.5">
                <Skeleton className="h-4 w-16" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-4 space-y-1.5">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-4 space-y-1.5">
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-1.5">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
              <div className="col-span-12 sm:col-span-6 space-y-1.5">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-10 w-full rounded-md" />
              </div>
            </div>
          </div>
        </div>

        {/* Coluna Direita: Preços (se Revenda) + Venda por Canal + Descrição */}
        <div className="space-y-6">
          {/* Venda por Canal Skeleton com Preço mestre no cabeçalho */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
              <Skeleton className="h-5 w-32" />
              <div className="flex flex-col items-start sm:items-end gap-1">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-4 w-28" />
                  <Skeleton className="h-10 w-36 sm:w-40 rounded-md" />
                </div>
                <Skeleton className="h-3 w-56" />
              </div>
            </div>
            <div className="rounded-md border border-border overflow-hidden">
              <div className="bg-muted/40 p-3 border-b border-border grid grid-cols-12 gap-2">
                <Skeleton className="col-span-2 sm:col-span-1 h-3 w-8" />
                <Skeleton className="col-span-6 sm:col-span-7 h-3 w-16" />
                <Skeleton className="col-span-4 sm:col-span-4 h-3 w-12 ml-auto" />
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

          {/* Seção Descrição Skeleton */}
          <div className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
            <Skeleton className="h-5 w-24 pb-2" />
            <div className="space-y-1.5">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="h-24 w-full rounded-md" />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/* ============================ MAIN PAGE COMPONENT ============================ */

export default function ProdutoEditor() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const { toast } = useToast()

  const [produto, setProduto] = useState<Produto | null>(null)
  const [abaAtiva, setAbaAtiva] = useState<'cadastro' | 'precos'>('cadastro')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [saveSuccess, setSaveSuccess] = useState(false)

  const [filiais, setFiliais] = useState<Filial[]>([])
  const [planoContasNivel3, setPlanoContasNivel3] = useState<PlanoContasItem[]>([])
  const [fornecedores, setFornecedores] = useState<Fornecedor[]>([])

  const [canaisVenda, setCanaisVenda] = useState<CadastroGeralItem[]>([])
  const [canaisVendaLoading, setCanaisVendaLoading] = useState(true)
  const [canaisVendaError, setCanaisVendaError] = useState(false)

  // Custo total da Ficha Técnica do produto (mesma fonte das telas de custo — ficha-tecnica-custo.ts).
  // null = ainda carregando; 0 = sem ficha técnica ou custo zero.
  const [custoFicha, setCustoFicha] = useState<number | null>(null)

  const [unidades, setUnidades] = useState<Array<{ id: string; sigla: string; nome: string }>>([])
  const [unidadesLoading, setUnidadesLoading] = useState(true)
  const [unidadesError, setUnidadesError] = useState(false)

  const [naturezas, setNaturezas] = useState<Array<{ id: string; label: string }>>([])
  const [subNaturezas, setSubNaturezas] = useState<
    Array<{ id: string; label: string; natureza_id?: string | { id?: string } | null }>
  >([])
  const [naturezasLoading, setNaturezasLoading] = useState(true)
  /**
   * Data de vigência por canal. Vazio = hoje (decisão do Fábio, 06/12/2026:
   * "salva hoje, mas permite editar no grid"). Só os canais alterados usam.
   */
  const [vigenciasDatas, setVigenciasDatas] = useState<Record<string, string>>({})

  const [formNatureza, setFormNatureza] = useState('')
  const [formSubNatureza, setFormSubNatureza] = useState('')

  const [form, setForm] = useState<{
    nome: string
    preco_venda: string
    categoria: string
    descricao: string
    fornecedor: string
    custo_compra: string
    unidade_compra: string
    origem: ProdutoOrigem
    filial_origem_id: string
    filiais: string[]
    venda_canais: ProdutoVendaCanalEntry[]
    ativo: boolean
  }>({
    nome: '',
    preco_venda: '',
    categoria: '',
    descricao: '',
    fornecedor: '',
    custo_compra: '',
    unidade_compra: '',
    origem: 'Interno',
    filial_origem_id: '',
    filiais: [],
    venda_canais: [],
    ativo: true,
  })

  // Ref para função de salvamento reutilizável na ação do toast "Tentar novamente"
  const handleSaveRef = useRef<(destino?: 'lista' | 'ficha') => Promise<boolean>>(async () => false)

  const loadUnidades = useCallback(async () => {
    setUnidadesLoading(true)
    setUnidadesError(false)
    try {
      const records = await pb.collection('unidades_medida').getFullList<{
        id: string
        sigla: string
        nome?: string
        ativo?: boolean
      }>({
        filter: 'ativo = true',
        sort: 'sigla',
        requestKey: null,
      })
      const items = records.map((r) => ({
        id: r.id,
        sigla: r.sigla,
        nome: r.nome || r.sigla,
      }))
      setUnidades(items)
      return items
    } catch (err) {
      console.error('[ProdutoEditor] Erro ao carregar unidades de medida:', err)
      setUnidadesError(true)
      toast({
        title: 'Não foi possível carregar as unidades',
        variant: 'destructive',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void loadUnidades()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
      return []
    } finally {
      setUnidadesLoading(false)
    }
  }, [toast])

  const loadNaturezas = useCallback(async () => {
    setNaturezasLoading(true)
    let naturezasFailed = false

    let natList: Array<{ id: string; label: string }> = []
    try {
      const records = await fetchNaturezasOptions()
      natList = records.map((n) => ({ id: n.id, label: n.nome }))
      setNaturezas(natList)
    } catch (natErr) {
      console.error('[ProdutoEditor] Erro ao carregar naturezas:', natErr)
      naturezasFailed = true
    }

    let subNatList: Array<{
      id: string
      label: string
      natureza_id?: string | { id?: string } | null
    }> = []
    try {
      const records = await fetchSubNaturezasOptions()
      subNatList = records.map((sn) => ({
        id: sn.id,
        label: sn.nome,
        natureza_id: sn.natureza_id,
      }))
      setSubNaturezas(subNatList)
    } catch (subErr) {
      console.error('[ProdutoEditor] Erro ao carregar sub-naturezas:', subErr)
      naturezasFailed = true
    }

    setNaturezasLoading(false)

    if (naturezasFailed) {
      toast({
        title: 'Não foi possível carregar as naturezas',
        variant: 'destructive',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => {
              void loadNaturezas()
            }}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }

    return { natList, subNatList }
  }, [toast])

  const loadData = useCallback(async () => {
    if (!id || id === 'new') {
      setNotFound(true)
      setLoading(false)
      return
    }

    try {
      setLoading(true)
      setNotFound(false)
      setLoadError(false)

      setCanaisVendaLoading(true)
      setCanaisVendaError(false)

      const [record, filiaisList, planoList, fornecedoresList, activeChannels] = await Promise.all([
        produtosService.getById(id),
        fetchFiliais(),
        planoContasService.listAtivos(),
        fetchFornecedores(),
        fetchCanaisVendaAtivos().catch((chErr) => {
          console.error('[ProdutoEditor] Erro ao carregar canais de venda:', chErr)
          setCanaisVendaError(true)
          return [] as CadastroGeralItem[]
        }),
        loadUnidades(),
        loadNaturezas(),
      ])

      setFiliais(filiaisList)
      setCanaisVenda(activeChannels)
      setPlanoContasNivel3(planoList.filter((p) => p.nivel === 3))
      setFornecedores(fornecedoresList)
      setProduto(record)

      // Hidratar formNatureza e formSubNatureza
      const recordRaw = record as Record<string, unknown>
      const rawNat = recordRaw.natureza
      const rawSubNat = recordRaw.sub_natureza
      const expand = (recordRaw.expand as Record<string, unknown> | undefined) || {}

      let initialNatId = ''
      if (typeof rawNat === 'string' && rawNat.trim()) {
        initialNatId = rawNat.trim()
      } else if (rawNat && typeof rawNat === 'object' && 'id' in rawNat) {
        initialNatId = String((rawNat as { id?: unknown }).id || '')
      } else if (
        expand.natureza &&
        typeof expand.natureza === 'object' &&
        'id' in expand.natureza
      ) {
        initialNatId = String((expand.natureza as { id?: unknown }).id || '')
      }

      let initialSubNatId = ''
      if (typeof rawSubNat === 'string' && rawSubNat.trim()) {
        initialSubNatId = rawSubNat.trim()
      } else if (rawSubNat && typeof rawSubNat === 'object' && 'id' in rawSubNat) {
        initialSubNatId = String((rawSubNat as { id?: unknown }).id || '')
      } else if (
        expand.sub_natureza &&
        typeof expand.sub_natureza === 'object' &&
        'id' in expand.sub_natureza
      ) {
        initialSubNatId = String((expand.sub_natureza as { id?: unknown }).id || '')
      }

      setFormNatureza(initialNatId)
      setFormSubNatureza(initialSubNatId)

      let initialPrecoVenda = ''
      if (
        record.preco_venda !== null &&
        record.preco_venda !== undefined &&
        !isNaN(Number(record.preco_venda))
      ) {
        initialPrecoVenda = formatReverseMask(Math.round(Number(record.preco_venda) * 100))
      }

      let initialCustoCompra = ''
      if (
        record.custo_compra !== null &&
        record.custo_compra !== undefined &&
        !isNaN(Number(record.custo_compra))
      ) {
        initialCustoCompra = formatReverseMask(Math.round(Number(record.custo_compra) * 100))
      }

      const loadedFiliais: string[] =
        Array.isArray(record.filiais) && record.filiais.length > 0
          ? record.filiais
          : record.filial_id
            ? [record.filial_id]
            : []

      // Hydrate venda_canais with active channels:
      // - Keep existing entries (including inactive channels, preserving stored data)
      // - For active channels missing in stored JSON, add row with habilitado: false, preco: 0
      const storedVendaCanais: ProdutoVendaCanalEntry[] = Array.isArray(record.venda_canais)
        ? record.venda_canais.map((v) => ({
            canal_id: String(v.canal_id || ''),
            habilitado: Boolean(v.habilitado),
            preco: typeof v.preco === 'number' && !isNaN(v.preco) ? Number(v.preco) : 0,
          }))
        : []

      const storedMap = new Map<string, ProdutoVendaCanalEntry>()
      for (const entry of storedVendaCanais) {
        if (entry.canal_id) {
          storedMap.set(entry.canal_id, entry)
        }
      }

      const hydratedList: ProdutoVendaCanalEntry[] = [...storedVendaCanais]
      for (const ch of activeChannels) {
        if (!storedMap.has(ch.id)) {
          const newEntry: ProdutoVendaCanalEntry = {
            canal_id: ch.id,
            habilitado: false,
            preco: 0,
          }
          storedMap.set(ch.id, newEntry)
          hydratedList.push(newEntry)
        }
      }

      setForm({
        nome: typeof record.nome === 'string' ? record.nome : '',
        preco_venda: initialPrecoVenda,
        categoria: typeof record.categoria === 'string' ? record.categoria : '',
        descricao: typeof record.descricao === 'string' ? record.descricao : '',
        fornecedor: typeof record.fornecedor === 'string' ? record.fornecedor : '',
        custo_compra: initialCustoCompra,
        unidade_compra:
          typeof record.unidade_compra === 'string' && record.unidade_compra.trim()
            ? record.unidade_compra.trim()
            : record.expand?.unidade_compra?.id
              ? record.expand.unidade_compra.id
              : '',
        origem: (record.origem as ProdutoOrigem) || 'Interno',
        filiais: loadedFiliais,
        filial_origem_id:
          typeof record.filial_origem_id === 'string' ? record.filial_origem_id : '',
        venda_canais: hydratedList,
        ativo: record.ativo !== false,
      })
    } catch (err: unknown) {
      console.error('[ProdutoEditor] Erro ao carregar dados do produto:', err)
      const is404 =
        err &&
        typeof err === 'object' &&
        'status' in err &&
        (err as { status?: number }).status === 404
      if (is404) {
        setNotFound(true)
      } else {
        setLoadError(true)
      }
    } finally {
      setLoading(false)
      setCanaisVendaLoading(false)
    }
  }, [id, loadUnidades, loadNaturezas])

  const loadCanaisVenda = useCallback(async () => {
    setCanaisVendaLoading(true)
    setCanaisVendaError(false)
    try {
      const activeChannels = await fetchCanaisVendaAtivos()
      setCanaisVenda(activeChannels)

      // Se o formulário já tem venda_canais carregado, re-hidrata com canais ativos que possam estar faltando
      setForm((prev) => {
        const currentList = [...(prev.venda_canais || [])]
        const map = new Map<string, ProdutoVendaCanalEntry>()
        for (const item of currentList) {
          if (item?.canal_id) map.set(item.canal_id, item)
        }
        for (const ch of activeChannels) {
          if (!map.has(ch.id)) {
            const row: ProdutoVendaCanalEntry = {
              canal_id: ch.id,
              habilitado: false,
              preco: 0,
            }
            map.set(ch.id, row)
            currentList.push(row)
          }
        }
        return { ...prev, venda_canais: currentList }
      })
      return activeChannels
    } catch (err: unknown) {
      console.error('[ProdutoEditor] Erro ao recarregar canais de venda:', err)
      setCanaisVendaError(true)
      return []
    } finally {
      setCanaisVendaLoading(false)
    }
  }, [])

  // Carrega os insumos da Ficha Técnica (e sub-receitas de Preparados) para calcular o custo total
  // com o módulo compartilhado ficha-tecnica-custo.ts — mesma fonte das telas de custo.
  useEffect(() => {
    if (!id || loading) {
      return
    }
    let active = true

    const carregarCustoFicha = async () => {
      setCustoFicha(null)
      try {
        const insumos = await fichaTecnicaService.listByProdutoId(id)
        if (!active) return

        const subComponentesMap: Record<string, ProdutoInsumo[]> = {}
        let pendingIds = new Set<string>()
        const fetchedIds = new Set<string>()
        if (id) {
          fetchedIds.add(id)
        }

        for (const item of insumos) {
          if (!item.produto_id) continue
          if (!subComponentesMap[item.produto_id]) {
            subComponentesMap[item.produto_id] = []
          }
          subComponentesMap[item.produto_id].push(item)

          if (
            item.item_tipo === 'produto' &&
            item.produto_componente_id &&
            !fetchedIds.has(item.produto_componente_id)
          ) {
            pendingIds.add(item.produto_componente_id)
          }
        }

        // Cascata: sub-receitas de componentes Preparados (profundidade máx. 5)
        let depth = 0
        while (pendingIds.size > 0 && depth < 5) {
          depth++
          const toFetch = Array.from(pendingIds).filter((fid) => !fetchedIds.has(fid))
          if (toFetch.length === 0) break
          for (const fid of toFetch) {
            fetchedIds.add(fid)
          }

          const subItems = await fichaTecnicaService.listByProdutoIds(toFetch)
          if (!active) return

          const nextPending = new Set<string>()
          for (const item of subItems) {
            if (!item.produto_id) continue
            if (!subComponentesMap[item.produto_id]) {
              subComponentesMap[item.produto_id] = []
            }
            subComponentesMap[item.produto_id].push(item)

            if (
              item.item_tipo === 'produto' &&
              item.produto_componente_id &&
              !fetchedIds.has(item.produto_componente_id)
            ) {
              nextPending.add(item.produto_componente_id)
            }
          }
          pendingIds = nextPending
        }

        const total = calcularCustoTotalFicha(insumos, subComponentesMap, undefined, undefined)
        if (active) {
          setCustoFicha(total)
        }
      } catch (err) {
        console.error('[ProdutoEditor] Erro ao calcular custo da ficha técnica:', err)
        if (active) {
          setCustoFicha(0)
        }
      }
    }

    void carregarCustoFicha()
    return () => {
      active = false
    }
  }, [id, loading])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const goBack = useCallback(() => {
    navigate('/produtos')
  }, [navigate])

  const handleCancel = useCallback(() => {
    navigate('/produtos')
  }, [navigate])

  const planoContaNome = useMemo(() => {
    if (!produto) return '—'
    if (produto.expand?.plano_conta_pai) {
      const code = produto.expand.plano_conta_pai.codigo ?? ''
      const name = produto.expand.plano_conta_pai.nome ?? ''
      return code && name ? `${code} — ${name}` : name || (code ? String(code) : '—')
    }
    if (produto.plano_conta_pai) {
      const match = planoContasNivel3.find((p) => p.id === produto.plano_conta_pai)
      if (match) return `${match.codigo} — ${match.nome}`
      return produto.plano_conta_pai
    }
    return '—'
  }, [produto, planoContasNivel3])

  /**
   * CATEGORIA — ESPELHO DO PLANO (Fabio, 08/12/2026).
   *
   * O campo na tela e `produtos.plano_conta_pai` (a N3) e o rotulo mostra o nome
   * dela. Nao ha mais valor editavel: quem manda e a conta.
   *
   * `produtos.categoria` continua existindo no banco — o dado ja foi corrigido
   * para bater com o Plano — mas a tela NAO grava mais nele. Fica como coluna
   * derivada, util para exportacao e filtro, sem poder divergir.
   */
  const categoriaDoPlano = useMemo(() => {
    if (!produto) return ''
    const expandida = produto.expand?.plano_conta_pai as
      | { nome?: string; codigo?: number }
      | undefined
    if (expandida?.nome) return String(expandida.nome)
    if (produto.plano_conta_pai) {
      const match = planoContasNivel3.find((p) => p.id === produto.plano_conta_pai)
      if (match?.nome) return match.nome
    }
    return ''
  }, [produto, planoContasNivel3])

  const allUnits = useMemo(() => {
    const list = [...unidades]
    if (
      produto?.expand?.unidade_compra?.id &&
      !list.some((u) => u.id === produto.expand!.unidade_compra!.id)
    ) {
      list.unshift({
        id: produto.expand.unidade_compra.id,
        sigla: produto.expand.unidade_compra.sigla,
        nome: produto.expand.unidade_compra.nome || produto.expand.unidade_compra.sigla,
      })
    }
    return list
  }, [unidades, produto])

  const subNaturezaOptions = useMemo(() => {
    if (!formNatureza) return []
    return subNaturezas.filter((sn) => {
      const rawParent = sn.natureza_id
      const parentId =
        typeof rawParent === 'string'
          ? rawParent
          : rawParent && typeof rawParent === 'object' && 'id' in rawParent
            ? String(rawParent.id || '')
            : ''
      return parentId === formNatureza
    })
  }, [subNaturezas, formNatureza])

  // Handler para atualizar canal no grid
  // Quando habilitado passa a true: preenche preco com o valor atual de preco_venda do formulário (fallback 0 se vazio/inválido)
  const handleUpdateCanalVenda = useCallback(
    (canalId: string, habilitado: boolean, preco?: number) => {
      setForm((prev) => {
        const currentPriceNum = parseFloat(prev.preco_venda.replace(/\./g, '').replace(',', '.'))
        const fallbackPreco = !isNaN(currentPriceNum) && currentPriceNum > 0 ? currentPriceNum : 0

        const list = [...(prev.venda_canais || [])]
        const idx = list.findIndex((it) => it.canal_id === canalId)
        if (idx >= 0) {
          const current = list[idx]
          const nextPreco =
            preco !== undefined
              ? preco
              : habilitado
                ? current.preco !== undefined && current.preco !== null && current.preco > 0
                  ? current.preco
                  : fallbackPreco
                : (current.preco ?? 0)

          list[idx] = {
            ...current,
            habilitado,
            preco: nextPreco,
          }
        } else {
          list.push({
            canal_id: canalId,
            habilitado,
            preco: preco !== undefined ? preco : habilitado ? fallbackPreco : 0,
          })
        }
        return { ...prev, venda_canais: list }
      })
    },
    [],
  )

  // Handler para alteração do Preço de Venda mestre
  // Quando o valor draft do Preço de Venda mudar para um número válido (> 0), propaga para o preco de todos os canais HABILITADOS
  // Linhas desabilitadas nunca são tocadas; valor vazio ou inválido não propaga e não zera linhas
  const handlePrecoVendaChange = useCallback((digits: string) => {
    const formatted = digits ? formatReverseMask(digits) : ''
    setForm((prev) => {
      let nextVendaCanais = prev.venda_canais
      if (digits) {
        const numVal = Number(digits) / 100
        if (!isNaN(numVal) && numVal > 0) {
          nextVendaCanais = (prev.venda_canais || []).map((entry) => {
            if (entry.habilitado) {
              return { ...entry, preco: numVal }
            }
            return entry
          })
        }
      }
      return {
        ...prev,
        preco_venda: formatted,
        venda_canais: nextVendaCanais,
      }
    })
  }, [])

  // Validação idêntica à do Sheet original
  // destino: 'lista' (padrão, botão Salvar) ou 'ficha' (botão Ficha Técnica salva antes de navegar)
  // Retorna true quando o registro foi gravado com sucesso; false em validação/erro (nenhuma navegação).
  const handleSave = useCallback(
    async (destino: 'lista' | 'ficha' = 'lista'): Promise<boolean> => {
      if (!produto) return false

      if (!form.nome.trim()) {
        toast({
          title: 'Nome obrigatório',
          description: 'Por favor, informe o nome do produto.',
          variant: 'destructive',
        })
        return false
      }
      const rawPrecoVenda = form.preco_venda
        ? form.preco_venda.replace(/\./g, '').replace(',', '.')
        : ''
      const precoVendaNum = rawPrecoVenda ? parseFloat(rawPrecoVenda) : 0
      if (rawPrecoVenda && (isNaN(precoVendaNum) || precoVendaNum < 0)) {
        toast({
          title: 'Preço de venda inválido',
          description: 'O preço de venda não pode ser negativo.',
          variant: 'destructive',
        })
        return false
      }

      if (produto.tipo === 'Revenda') {
        if (!form.fornecedor) {
          toast({
            title: 'Fornecedor obrigatório',
            description: 'Produtos de revenda devem ter um fornecedor vinculado.',
            variant: 'destructive',
          })
          return false
        }

        // CUSTO DE COMPRA NAO E EXIGIDO (Fábio, 11/12/2026).
        // O custo da revenda é automático — média móvel de 4 meses das compras
        // vinculadas (o campo na tela é somente-leitura). Exigir > 0 no salvar
        // travava produtos novos/compra ainda não lançada sem motivo.
        if (!form.unidade_compra.trim()) {
          toast({
            title: 'Unidade de compra obrigatória',
            description: 'Informe a unidade de compra para produtos de revenda.',
            variant: 'destructive',
          })
          return false
        }
      }

      if (form.origem === 'Transferencia') {
        if (!form.filial_origem_id) {
          toast({
            title: 'Filial de origem obrigatória',
            description: 'Para produtos de transferência, selecione a filial de origem.',
            variant: 'destructive',
          })
          return false
        }
        const currentTargetFiliais = form.filiais.length > 0 ? form.filiais : [produto.filial_id]
        if (currentTargetFiliais.includes(form.filial_origem_id)) {
          toast({
            title: 'Filial de origem inválida',
            description: 'A filial de origem deve ser diferente das filiais de destino.',
            variant: 'destructive',
          })
          return false
        }
      }

      if (form.filiais.length === 0 && !produto.filial_id) {
        toast({
          title: 'Filial obrigatória',
          description: 'Selecione pelo menos uma filial.',
          variant: 'destructive',
        })
        return false
      }

      setSaving(true)
      try {
        const nextFiliais =
          form.filiais.length > 0 ? form.filiais : produto.filial_id ? [produto.filial_id] : []

        const isCreate = !produto.id
        const targetFilialId = isCreate ? nextFiliais[0] || produto.filial_id : produto.filial_id

        const payload: ProdutoUpdateInput = {
          // NOME NÃO É MAIS GRAVADO AQUI (Fábio, 09/12/2026).
          // O campo da tela é somente-leitura e espelha a conta de mesmo código.
          // Enviar `nome` recriaria a ilha que acabamos de eliminar — e o guard
          // do Tronco (B5) rejeitaria com 400 se divergisse do Plano.
          preco_venda: precoVendaNum,
          // CATEGORIA NAO E MAIS GRAVADA AQUI (Fabio, 08/12/2026).
          // O campo da tela e somente-leitura e espelha `plano_conta_pai`.
          // Gravar `form.categoria` recriaria a copia divergente que acabamos de
          // eliminar (47 itens tinham valor inexistente no Plano). O valor em
          // `produtos.categoria` fica como coluna derivada, corrigida em 08/12.
          descricao: form.descricao.trim() || null,
          origem: form.origem || null,
          natureza: formNatureza || null,
          sub_natureza: formSubNatureza || null,
          filiais: nextFiliais,
          filial_id: targetFilialId,
          venda_canais: Array.isArray(form.venda_canais)
            ? form.venda_canais.map((v) => ({
                canal_id: v.canal_id,
                habilitado: Boolean(v.habilitado),
                preco: typeof v.preco === 'number' && !isNaN(v.preco) ? v.preco : 0,
              }))
            : [],
          ativo: form.ativo,
        }

        if (produto.tipo === 'Revenda') {
          payload.fornecedor = form.fornecedor || null
          // custo_compra não vai no payload: é calculado automaticamente pelas
          // compras vinculadas (média móvel de 4 meses) e o campo da tela é
          // somente-leitura — gravar NaN/0 por cima apagaria o custo real.
          payload.unidade_compra = form.unidade_compra.trim() || null
        } else {
          payload.unidade_compra = form.unidade_compra.trim() || null
        }

        if (form.origem === 'Transferencia') {
          payload.filial_origem_id = form.filial_origem_id
        } else {
          payload.filial_origem_id = null
        }

        const updated = await produtosService.update(produto.id, payload)
        setProduto(updated)
        setSaveSuccess(true)

        // ------------------------------------------------------------------
        // PREÇOS -> HISTÓRICO (decisão do Fábio, 06/12/2026)
        //
        // O grid "Venda por Canal" grava o preço em `produtos.venda_canais`.
        // A partir daqui ele TAMBÉM alimenta a série histórica, canal a canal.
        //
        // Regras que vêm das respostas dele:
        //  · data = hoje, mas o grid permite escolher outra data por canal
        //  · canal DESABILITADO não entra e NÃO encerra a vigência dele
        //  · o "Preço de Venda" mestre é só atalho de digitação — quem entra no
        //    histórico são os preços dos canais
        //
        // A rota compara com o preço que VALE HOJE e só cria vigência onde
        // mudou. Salvar sem mexer em preço não cria nada (idempotente).
        // ------------------------------------------------------------------
        try {
          const canaisHabilitados = (payload.venda_canais || [])
            .filter((v) => v.habilitado && Number(v.preco) > 0)
            .map((v) => ({
              canal_id: v.canal_id,
              preco: v.preco,
              ...(vigenciasDatas[v.canal_id]
                ? { vigencia_inicio: vigenciasDatas[v.canal_id] }
                : {}),
            }))

          if (canaisHabilitados.length > 0) {
            const r = await pb.send<{ criadas: number; detalhe: unknown[] }>(
              '/backend/v1/produtos/sincronizar-precos',
              {
                method: 'POST',
                body: { produto_id: produto.id, canais: canaisHabilitados, dry_run: false },
              },
            )
            if (r && r.criadas > 0) {
              toast({
                title: 'Histórico de preços atualizado',
                description: `${r.criadas} ${r.criadas === 1 ? 'nova vigência registrada' : 'novas vigências registradas'}.`,
              })
            }
          }
        } catch (errPreco) {
          // O preço do canal JÁ foi salvo no produto. Falhar aqui não pode
          // derrubar o salvamento — mas o dono precisa saber que o histórico
          // não acompanhou.
          console.error('[ProdutoEditor] Falha ao sincronizar histórico de preços:', errPreco)
          toast({
            title: 'Preços salvos, mas o histórico não foi atualizado',
            description:
              'O cadastro foi gravado. Abra a aba Histórico de Preços do produto para conferir.',
            variant: 'destructive',
          })
        }

        toast({
          title: 'Produto salvo com sucesso',
          description: `O produto "${payload.nome}" foi salvo com sucesso.`,
        })

        if (destino === 'ficha') {
          // Botão Ficha Técnica: navega direto para a ficha do produto (mesma rota de antes)
          navigate(`/produtos/${produto.id}/ficha-tecnica`)
        } else {
          window.setTimeout(() => {
            navigate('/produtos')
          }, 500)
        }
        return true
      } catch (err: unknown) {
        console.error('[ProdutoEditor] Erro ao atualizar produto:', err)
        const msg = extrairMensagemErro(err)
        const responseMsg =
          typeof (err as { response?: { message?: string } })?.response?.message === 'string'
            ? (err as { response?: { message?: string } }).response?.message?.trim()
            : ''
        const descricaoErro =
          msg !== 'Não foi possível concluir a operação. Verifique os dados e tente novamente.'
            ? msg
            : responseMsg || msg

        toast({
          title: 'Não foi possível salvar o produto',
          description: descricaoErro,
          variant: 'destructive',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                void handleSaveRef.current()
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
        return false
      } finally {
        setSaving(false)
      }
    },
    [produto, form, formNatureza, formSubNatureza, vigenciasDatas, toast, navigate],
  )

  handleSaveRef.current = handleSave

  // Botão Ficha Técnica: salva o registro (mesma rotina do Salvar) e só então navega para a ficha.
  // Reaproveita handleSave — sem duplicar payload/validação. Em erro/validação, não navega.
  const [fichaSaving, setFichaSaving] = useState(false)
  const handleSalvarEFichaTecnica = useCallback(async () => {
    if (saving || fichaSaving) return
    setFichaSaving(true)
    try {
      await handleSave('ficha')
    } finally {
      setFichaSaving(false)
    }
  }, [handleSave, saving, fichaSaving])

  const isAtivo = Boolean(form.ativo)

  /* ------------------------------ Render Branches ------------------------------ */

  if (loadError && !loading && !notFound && !produto) {
    return (
      <ErrorState
        title="Erro ao carregar produto. Tente novamente."
        description="Não foi possível carregar as informações do produto."
        actionLabel="Tentar novamente"
        onAction={() => void loadData()}
      />
    )
  }

  if (notFound && !loading) {
    return (
      <EmptyState
        title="Produto não encontrado"
        description="O produto solicitado não existe ou foi removido."
        actionLabel="Voltar para Produtos"
        onAction={goBack}
      />
    )
  }

  return (
    <div className="w-full space-y-6 pb-24 md:pb-12 animate-in fade-in duration-300">
      {/* Header Card com barra visual horizontal (padrão do editor de insumo) */}
      <div className="relative rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        <div
          className="h-1.5 w-full bg-primary transition-colors duration-300"
          aria-hidden="true"
        />

        <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-col gap-1.5 min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight text-foreground truncate">
                {loading ? <Skeleton className="h-8 w-64" /> : produto?.nome || 'Editor de Produto'}
              </h1>
              {/* Pill de status Ativa / Inativa */}
              {loading ? (
                <Skeleton className="h-6 w-16 rounded-full" />
              ) : (
                <span
                  role="status"
                  aria-label={isAtivo ? 'Produto ativo' : 'Produto inativo'}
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
            <p className="text-sm text-muted-foreground">Edição do cadastro do produto</p>
          </div>

          {/* Desktop Actions fixed to the right of header */}
          <div className="hidden sm:flex items-center gap-3 shrink-0">
            {produto && (produto.tipo === 'Producao' || produto.tipo === 'Composto') && (
              <Button
                type="button"
                variant="outline"
                aria-label="Abrir ficha técnica do produto"
                onClick={() => void handleSalvarEFichaTecnica()}
                disabled={loading || saving || fichaSaving}
                className="h-10 px-4 min-h-[44px] inline-flex items-center gap-2 focus-visible:ring-2 focus-visible:ring-primary"
              >
                {fichaSaving ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Salvando...
                  </span>
                ) : (
                  <>
                    <ClipboardList className="w-4 h-4" />
                    Ficha Técnica
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={loading || saving}
              className="h-10 px-4 min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void handleSave()}
              disabled={loading || saving}
              className="h-10 px-5 min-h-[44px] bg-primary text-primary-foreground font-medium shadow hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary"
            >
              {saving ? (
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Salvando...
                </span>
              ) : (
                'Salvar'
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Formulário ou Skeleton */}
      {loading || !produto ? (
        <FormSkeleton />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void handleSave()
          }}
          className={cn(
            'space-y-6 transition-opacity duration-300',
            saveSuccess ? 'opacity-40 pointer-events-none' : 'opacity-100',
          )}
        >
          {/* ABAS: Cadastro (o formulário de sempre) e Histórico de Preços.
              O histórico precisa ser ABA, não card: ele responde a mesma pergunta
              que o cadastro ("quais são os dados deste produto?"), numa revisão
              profunda. Como card, empurrava o formulário e aparecia antes de o
              usuário ter dito que queria ver preço. */}
          <Tabs value={abaAtiva} onValueChange={(v) => setAbaAtiva(v as 'cadastro' | 'precos')}>
            <TabsList className="mb-4 h-10 p-1 bg-muted/60 border border-border">
              <TabsTrigger value="cadastro" className="min-h-[32px] px-4 text-sm font-medium">
                Cadastro
              </TabsTrigger>
              <TabsTrigger value="precos" className="min-h-[32px] px-4 text-sm font-medium">
                Histórico de Preços
              </TabsTrigger>
            </TabsList>

            <TabsContent value="cadastro" className="mt-0">
              {/* Organização em 2 Colunas em telas grandes (lg+) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {/* ================== COLUNA ESQUERDA: Dados Principais e Classificação ================== */}
                <div className="space-y-6">
                  {/* Seção Dados Principais */}
                  <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
                      <h3 className="text-sm font-semibold text-foreground">Dados Principais</h3>

                      {/* Toggle Produto Ativo alinhado à direita na altura do título */}
                      <div className="inline-flex items-center gap-2.5">
                        <Switch
                          id="prod-ativo"
                          checked={form.ativo}
                          onCheckedChange={(checked) =>
                            setForm((prev) => ({ ...prev, ativo: checked }))
                          }
                          disabled={saving}
                          aria-label="Status ativo do produto"
                          className="focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1"
                        />
                        <Label
                          htmlFor="prod-ativo"
                          className="text-[13px] font-normal text-foreground cursor-pointer select-none leading-tight"
                        >
                          Produto Ativo
                        </Label>
                      </div>
                    </div>

                    <div className="grid grid-cols-12 gap-4 items-start">
                      {/* Conta Sintética (Somente Leitura) - 8 cols */}
                      <div className="col-span-12 sm:col-span-8 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-readonly-plano"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Conta Sintética (Plano de Contas)
                        </Label>
                        <input
                          id="prod-readonly-plano"
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={planoContaNome}
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground cursor-not-allowed focus:outline-none w-full"
                        />
                      </div>

                      {/* Código (Somente Leitura) - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-readonly-codigo"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Código (Somente Leitura)
                        </Label>
                        <input
                          id="prod-readonly-codigo"
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={`#${produto.codigo}`}
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground font-mono cursor-not-allowed focus:outline-none w-full"
                        />
                      </div>

                      {/* Nome do Produto - 12 cols
                          ESPELHO SOMENTE-LEITURA DO PLANO (Fábio, 09/12/2026).
                          Era digitável e sem amarra com o Plano: o produto e a conta
                          de mesmo código eram duas ilhas, e só coincidiam porque
                          alguém cadastrou igual. Renomear a conta deixava o produto
                          velho para sempre — 1 item já estava divergente (3004027).
                          Agora o nome é o NOME DA CONTA de mesmo código e só o Plano
                          muda. O campo continua na tela porque o operador precisa VER
                          o nome, mas não digita mais. */}
                      <div className="col-span-12 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-nome"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Nome do Produto
                        </Label>
                        <input
                          id="prod-nome"
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={form.nome}
                          title="Vem do Plano Gerencial de Contas. Altere na conta, não aqui."
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground cursor-not-allowed focus:outline-none w-full min-h-[44px]"
                        />
                      </div>

                      {/* Categoria - 6 cols
                          ESPELHO SOMENTE-LEITURA do Plano Gerencial (Fabio, 08/12/2026).
                          Era um combobox de TEXTO LIVRE que sugeria os nomes das contas
                          mas deixava digitar qualquer coisa — e 47 itens ficaram com
                          valor que nao existia no Plano, 20 deles "MPP EXPEDIENTE"
                          (guardanapo, copo, canudo chamados de materia-prima).
                          Agora o valor e o NOME DA CONTA de `plano_conta_pai` e so
                          o Plano muda. O campo continua na tela porque o operador
                          precisa VER a categoria, mas nao digita mais. */}
                      <div className="col-span-12 sm:col-span-6 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-readonly-categoria"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Categoria (Plano de Contas)
                        </Label>
                        <input
                          id="prod-readonly-categoria"
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={categoriaDoPlano}
                          title="Vem do Plano Gerencial de Contas. Altere na conta, nao aqui."
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground cursor-not-allowed focus:outline-none w-full"
                        />
                      </div>

                      {/* Tipo (Somente Leitura) - 6 cols */}
                      <div className="col-span-12 sm:col-span-6 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-readonly-tipo"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Tipo (Somente Leitura)
                        </Label>
                        <input
                          id="prod-readonly-tipo"
                          type="text"
                          readOnly
                          tabIndex={-1}
                          value={formatProdutoTipoDisplay(produto.tipo)}
                          className="h-10 rounded-md border border-input bg-background px-3 text-sm text-muted-foreground cursor-not-allowed focus:outline-none w-full"
                        />
                      </div>
                    </div>
                  </section>

                  {/* Seção Classificação (imediatamente abaixo de Dados Principais) */}
                  <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
                    <h3 className="text-sm font-semibold text-foreground border-b border-border pb-3">
                      Classificação
                    </h3>

                    <div className="grid grid-cols-12 gap-4 items-start">
                      {/* Origem - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-origem"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Origem
                        </Label>
                        <Select
                          value={form.origem}
                          onValueChange={(val: ProdutoOrigem) =>
                            setForm((prev) => ({ ...prev, origem: val }))
                          }
                          disabled={saving}
                        >
                          <SelectTrigger
                            id="prod-origem"
                            className="h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary focus:ring-offset-1 w-full transition-colors"
                          >
                            <SelectValue placeholder="Selecione a origem" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Interno">Interno</SelectItem>
                            <SelectItem value="Externo">Externo</SelectItem>
                            <SelectItem value="Transferencia">Transferência</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Natureza - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-natureza"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Natureza
                        </Label>
                        {naturezasLoading ? (
                          <Skeleton className="h-10 min-h-[44px] w-full rounded-md" />
                        ) : (
                          <Select
                            value={formNatureza || undefined}
                            onValueChange={(val) => {
                              setFormNatureza(val)
                              setFormSubNatureza('')
                            }}
                            disabled={saving}
                          >
                            <SelectTrigger
                              id="prod-natureza"
                              className="h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary focus:ring-offset-1 w-full transition-colors"
                            >
                              <SelectValue placeholder="Selecione a natureza" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {naturezas.map((n) => (
                                <SelectItem key={n.id} value={n.id}>
                                  {n.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      {/* Sub-natureza - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-sub-natureza"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Sub-natureza
                        </Label>
                        {naturezasLoading ? (
                          <Skeleton className="h-10 min-h-[44px] w-full rounded-md" />
                        ) : (
                          <Select
                            value={formSubNatureza || undefined}
                            onValueChange={(val) => setFormSubNatureza(val)}
                            disabled={saving || !formNatureza}
                          >
                            <SelectTrigger
                              id="prod-sub-natureza"
                              className={cn(
                                'h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary focus:ring-offset-1 w-full transition-colors',
                                !formNatureza &&
                                  'cursor-not-allowed bg-muted/50 text-muted-foreground border-input',
                              )}
                            >
                              <SelectValue placeholder="Selecione a sub-natureza" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {subNaturezaOptions.map((sn) => (
                                <SelectItem key={sn.id} value={sn.id}>
                                  {sn.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      {/* Unidade de Compra - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-unidade-compra"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Unidade de Compra
                          {produto.tipo === 'Revenda' && (
                            <span className="text-destructive font-medium ml-0.5">*</span>
                          )}
                        </Label>
                        {unidadesLoading ? (
                          <Skeleton className="h-10 min-h-[44px] w-full rounded-md" />
                        ) : unidadesError ? (
                          <div className="flex items-center justify-between gap-2 h-10 min-h-[44px] px-3 rounded-md border border-destructive/30 bg-destructive/5 text-xs text-destructive">
                            <span className="truncate">Não foi possível carregar as unidades</span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void loadUnidades()}
                              className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 shrink-0"
                            >
                              Tentar novamente
                            </Button>
                          </div>
                        ) : allUnits.length === 0 ? (
                          <div className="flex flex-col justify-center h-10 min-h-[44px] px-3 rounded-md border border-dashed border-border bg-muted/20 text-xs">
                            <span className="font-medium text-foreground leading-tight">
                              Nenhuma unidade cadastrada
                            </span>
                            <span className="text-[11px] text-muted-foreground/80 leading-tight">
                              Cadastre em Cadastros › Unidades
                            </span>
                          </div>
                        ) : (
                          <Select
                            value={form.unidade_compra || undefined}
                            onValueChange={(val) =>
                              setForm((prev) => ({ ...prev, unidade_compra: val }))
                            }
                            disabled={saving}
                          >
                            <SelectTrigger
                              id="prod-unidade-compra"
                              className="h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary focus:ring-offset-1 w-full transition-colors"
                            >
                              <SelectValue placeholder="Selecione a unidade" />
                            </SelectTrigger>
                            <SelectContent className="max-h-60">
                              {allUnits.map((u) => (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.sigla} — {u.nome}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      </div>

                      {/* Filial de Origem (filial_origem_id) - 4 cols */}
                      <div className="col-span-12 sm:col-span-4 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-filial-origem"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Filial de Origem
                          {form.origem === 'Transferencia' && (
                            <span className="text-destructive font-medium ml-0.5">*</span>
                          )}
                        </Label>
                        <Select
                          value={form.filial_origem_id || undefined}
                          onValueChange={(val) =>
                            setForm((prev) => ({ ...prev, filial_origem_id: val }))
                          }
                          disabled={saving || form.origem !== 'Transferencia'}
                        >
                          <SelectTrigger
                            id="prod-filial-origem"
                            className={cn(
                              'h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm text-foreground focus:ring-2 focus:ring-primary focus:ring-offset-1 w-full transition-colors',
                              form.origem !== 'Transferencia' &&
                                'cursor-not-allowed bg-muted/50 text-muted-foreground border-input',
                            )}
                          >
                            <SelectValue
                              placeholder={
                                form.origem === 'Transferencia'
                                  ? 'Selecione a filial'
                                  : 'Apenas em Transferência'
                              }
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {filiais
                              .filter((f) => !form.filiais.includes(f.id))
                              .map((f) => (
                                <SelectItem key={f.id} value={f.id}>
                                  {f.nome}
                                </SelectItem>
                              ))}
                          </SelectContent>
                        </Select>
                      </div>

                      {/* Fornecedor - 6 cols */}
                      <div className="col-span-12 sm:col-span-6 flex flex-col gap-1.5">
                        <Label
                          htmlFor="prod-fornecedor"
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Fornecedor
                          {produto.tipo === 'Revenda' && (
                            <span className="text-destructive font-medium ml-0.5">*</span>
                          )}
                        </Label>
                        <FornecedorCombobox
                          id="prod-fornecedor"
                          value={form.fornecedor || null}
                          onChange={(val) => setForm((prev) => ({ ...prev, fornecedor: val }))}
                          placeholder="Selecione o fornecedor"
                          disabled={saving}
                          required={produto.tipo === 'Revenda'}
                        />
                      </div>

                      {/* Filiais (Multiselect) - 6 cols */}
                      <div className="col-span-12 sm:col-span-6 flex flex-col gap-1.5">
                        <Label
                          tabIndex={-1}
                          aria-hidden={true}
                          className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                        >
                          Filiais <span className="text-destructive font-medium">*</span>
                        </Label>
                        <Popover>
                          <PopoverTrigger asChild>
                            <Button
                              type="button"
                              variant="outline"
                              aria-label="Filiais do produto"
                              disabled={saving}
                              className="h-10 min-h-[44px] rounded-md border border-input bg-background px-3 text-sm font-normal text-foreground focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 w-full justify-between transition-colors"
                            >
                              <span className="truncate">
                                {form.filiais.length === 0
                                  ? 'Selecione as filiais...'
                                  : form.filiais.length === 1
                                    ? filiais.find((f) => f.id === form.filiais[0])?.nome ||
                                      '1 filial'
                                    : `${form.filiais.length} filiais selecionadas`}
                              </span>
                              <ChevronDown className="w-4 h-4 opacity-50 shrink-0" />
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent
                            className="w-72 p-2 bg-popover border border-border rounded-lg shadow-lg z-[110]"
                            align="start"
                          >
                            <div className="max-h-56 overflow-y-auto space-y-1">
                              {filiais.length === 0 ? (
                                <p className="text-xs text-muted-foreground p-2">
                                  Nenhuma filial cadastrada.
                                </p>
                              ) : (
                                filiais.map((f) => {
                                  const checked = form.filiais.includes(f.id)
                                  return (
                                    <label
                                      key={f.id}
                                      className="flex items-center gap-2 px-2 py-2 rounded hover:bg-muted cursor-pointer min-h-[40px] text-xs text-foreground select-none"
                                    >
                                      <Checkbox
                                        checked={checked}
                                        aria-label={f.nome}
                                        onCheckedChange={() => {
                                          setForm((prev) => {
                                            const next = prev.filiais.includes(f.id)
                                              ? prev.filiais.filter((id) => id !== f.id)
                                              : [...prev.filiais, f.id]
                                            return {
                                              ...prev,
                                              filiais: next,
                                            }
                                          })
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
                    </div>
                  </section>
                </div>

                <div className="space-y-6">
                  {/* Seção Preços: mantida apenas quando produto.tipo === 'Revenda' (para exibir o Custo médio de compra).
                  Para os demais tipos (Produção/Outros), o Preço de Venda migrou para o cabeçalho de Venda por Canal
                  e o painel Preços fica vazio, sendo então ocultado. */}
                  {produto.tipo === 'Revenda' && (
                    <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
                      <h3 className="text-sm font-semibold text-foreground border-b border-border pb-3">
                        Preços
                      </h3>

                      <div className="grid grid-cols-12 gap-4 items-start">
                        {/* Custo de Compra (somente Revenda) - Display somente leitura */}
                        <div className="col-span-12 flex flex-col gap-1.5">
                          <Label
                            htmlFor="prod-custo-compra"
                            tabIndex={-1}
                            aria-hidden={true}
                            className="text-[13px] font-normal text-muted-foreground select-none pointer-events-none"
                          >
                            Custo médio (4 meses)
                          </Label>
                          <div className="relative">
                            <input
                              id="prod-custo-compra"
                              type="text"
                              readOnly
                              tabIndex={-1}
                              value={(() => {
                                const raw = produto.custo_compra
                                if (
                                  raw === null ||
                                  raw === undefined ||
                                  isNaN(Number(raw)) ||
                                  Number(raw) === 0
                                ) {
                                  return 'R$ 0,00'
                                }
                                return new Intl.NumberFormat('pt-BR', {
                                  style: 'currency',
                                  currency: 'BRL',
                                }).format(Number(raw))
                              })()}
                              className="h-10 rounded-md border border-input bg-muted/50 px-3 text-sm font-medium text-muted-foreground cursor-not-allowed focus:outline-none w-full min-h-[44px]"
                            />
                          </div>
                          <p className="text-xs text-muted-foreground/45 dark:text-muted-foreground/40">
                            Calculado automaticamente pelas compras vinculadas — média móvel de 4
                            meses
                          </p>
                        </div>
                      </div>
                    </section>
                  )}

                  {/* Seção Venda por Canal */}
                  <VendaPorCanalPanel
                    formVendaCanais={form.venda_canais || []}
                    canaisVenda={canaisVenda}
                    loading={canaisVendaLoading}
                    error={canaisVendaError}
                    disabled={saving}
                    precoVenda={form.preco_venda}
                    onPrecoVendaChange={handlePrecoVendaChange}
                    onUpdateCanal={handleUpdateCanalVenda}
                    datasVigencia={vigenciasDatas}
                    onDataVigenciaChange={(canalId, data) =>
                      setVigenciasDatas((prev) => ({ ...prev, [canalId]: data }))
                    }
                    custoFicha={custoFicha}
                    onRefetch={loadCanaisVenda}
                  />

                  {/* Seção Descrição */}
                  <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
                    <h3 className="text-sm font-semibold text-foreground border-b border-border pb-3">
                      Descrição
                    </h3>
                    <div className="grid grid-cols-12 gap-4 items-start">
                      <div className="col-span-12 flex flex-col gap-1.5">
                        <Textarea
                          id="prod-descricao"
                          rows={3}
                          placeholder="Informações adicionais do produto..."
                          value={form.descricao}
                          disabled={saving}
                          onChange={(e) =>
                            setForm((prev) => ({ ...prev, descricao: e.target.value }))
                          }
                          className="min-h-[88px] rounded-md border border-input bg-background p-3 text-sm text-foreground placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 transition-colors w-full resize-y"
                        />
                      </div>
                    </div>
                  </section>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="precos" className="mt-0">
              <section className="rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm">
                <HistoricoPrecosPanel
                  produto={produto}
                  onPrecoAlterado={(canalId, preco) => {
                    // O modal grava a VIGENCIA (produto_precos) e nao escreve em
                    // produtos.venda_canais — de proposito, porque foi essa
                    // escrita que destruiu o Alcachofra. Para o grid "Venda por
                    // Canal" nao ficar com o preco velho (e regrava-lo por cima
                    // no proximo Salvar), o formulario recebe o valor novo
                    // daquele canal. So o canal alterado e tocado.
                    handleUpdateCanalVenda(canalId, true, preco)
                  }}
                />
              </section>
            </TabsContent>
          </Tabs>

          {/* Botões Mobile (Sticky Footer) */}
          <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 bg-background/95 backdrop-blur border-t border-border p-3 px-4 flex items-center justify-end gap-2 shadow-lg">
            {produto && (produto.tipo === 'Producao' || produto.tipo === 'Composto') && (
              <Button
                type="button"
                variant="outline"
                aria-label="Abrir ficha técnica do produto"
                onClick={() => void handleSalvarEFichaTecnica()}
                disabled={loading || saving || fichaSaving}
                className="flex-1 h-11 min-h-[44px] inline-flex items-center justify-center gap-1.5 px-2 focus-visible:ring-2 focus-visible:ring-primary"
              >
                {fichaSaving ? (
                  <span className="flex items-center gap-2 justify-center">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span className="truncate">Salvando...</span>
                  </span>
                ) : (
                  <>
                    <ClipboardList className="w-4 h-4 shrink-0" />
                    <span className="truncate">Ficha Técnica</span>
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={handleCancel}
              disabled={loading || saving}
              className="flex-1 h-11 min-h-[44px]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={loading || saving}
              className="flex-1 h-11 min-h-[44px] bg-primary text-primary-foreground font-medium shadow hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-primary"
            >
              {saving ? (
                <span className="flex items-center gap-2 justify-center">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Salvando...
                </span>
              ) : (
                'Salvar'
              )}
            </Button>
          </div>
        </form>
      )}
    </div>
  )
}
