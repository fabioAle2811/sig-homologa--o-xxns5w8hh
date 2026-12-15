import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Package,
  Plus,
  Search,
  MoreVertical,
  Edit,
  ClipboardList,
  History,
  Trash2,
  AlertCircle,
  RefreshCw,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FilterX,
  X,
  Check,
  ChevronsUpDown,
  ChevronDown,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { useProdutos } from '@/hooks/use-produtos'
import { fetchNaturezas } from '@/services/naturezas'
import { fetchSubNaturezas } from '@/services/sub-naturezas'
import { fetchPlanoContasNivel3ByNatureza } from '@/services/plano-contas'
import { fichaTecnicaService } from '@/services/ficha-tecnica'
import { calcularCustoTotalFicha, calcularCmvTeorico } from '@/lib/ficha-tecnica-custo'
import type { ProdutoInsumo } from '@/types/ficha-tecnica'
import type { PlanoContasItem } from '@/types/plano-contas'
import type { Produto, ProdutoTipo, ProdutoUpdateInput } from '@/types/produtos'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Label } from '@/components/ui/label'
import { ToastAction } from '@/components/ui/toast'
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ProdutosPrecosTab } from '@/components/produtos/ProdutosPrecosTab'
import { HistoricoPrecosPanel } from '@/components/produtos/HistoricoPrecosPanel'
import { AuditoriaPrecosSection } from '@/components/produtos/AuditoriaPrecosSection'
import { fetchCanaisVendaAtivos } from '@/services/cadastrosGerais'
import type { CadastroGeralItem } from '@/types/cadastrosGerais'
import { cn } from '@/lib/utils'

interface CategoriaComboboxProps {
  value: string
  onChange: (value: string) => void
  options: string[]
  disabled?: boolean
  placeholder?: string
  id?: string
}

function CategoriaCombobox({
  value,
  onChange,
  options,
  disabled = false,
  placeholder = 'Selecione ou digite uma categoria...',
  id,
}: CategoriaComboboxProps) {
  const [open, setOpen] = useState(false)
  const [searchValue, setSearchValue] = useState('')

  // Combina opções vindas de plano_contas_itens N3 com o valor atual (se existir e não estiver na lista)
  const allOptions = useMemo(() => {
    const list = [...options]
    if (
      value &&
      value.trim() &&
      !list.some((opt) => opt.toLowerCase() === value.trim().toLowerCase())
    ) {
      list.unshift(value.trim())
    }
    return list
  }, [options, value])

  const normalizedSearch = searchValue.trim().toLowerCase()
  const exactMatchExists = allOptions.some((opt) => opt.toLowerCase() === normalizedSearch)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-label={placeholder || 'Selecionar categoria'}
          disabled={disabled}
          className={cn(
            'produtos-input-field min-h-[44px] flex items-center justify-between text-left cursor-pointer select-none focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md',
            !value && 'text-muted-foreground',
            disabled && 'opacity-50 cursor-not-allowed',
          )}
        >
          <span className="truncate">{value || placeholder}</span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[320px] sm:w-[360px] p-0 shadow-lg border border-border bg-popover z-[100]"
        align="start"
      >
        <Command>
          <CommandInput
            placeholder="Buscar ou digitar categoria..."
            value={searchValue}
            onValueChange={setSearchValue}
            className="h-10 text-sm"
          />
          <CommandList className="max-h-60 overflow-y-auto">
            <CommandEmpty className="p-3 text-xs text-muted-foreground text-center">
              {searchValue.trim() ? (
                <div>
                  <p>Nenhuma categoria pré-definida.</p>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(searchValue.trim())
                      setOpen(false)
                      setSearchValue('')
                    }}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold rounded-md bg-primary text-primary-foreground hover:opacity-90 transition-opacity"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Usar "{searchValue.trim()}"
                  </button>
                </div>
              ) : (
                'Nenhuma categoria disponível.'
              )}
            </CommandEmpty>

            <CommandGroup heading="Sugestões do Plano de Contas">
              {allOptions.map((opt) => {
                const isSelected = (value || '').toLowerCase() === opt.toLowerCase()
                return (
                  <CommandItem
                    key={opt}
                    value={opt}
                    onSelect={() => {
                      onChange(opt)
                      setOpen(false)
                      setSearchValue('')
                    }}
                    className="flex items-center justify-between text-sm py-2 px-3 cursor-pointer"
                  >
                    <span className="truncate">{opt}</span>
                    {isSelected && <Check className="ml-2 h-4 w-4 text-primary shrink-0" />}
                  </CommandItem>
                )
              })}
            </CommandGroup>

            {searchValue.trim() && !exactMatchExists && (
              <div className="p-2 border-t border-border/40">
                <button
                  type="button"
                  onClick={() => {
                    onChange(searchValue.trim())
                    setOpen(false)
                    setSearchValue('')
                  }}
                  className="w-full text-left px-2.5 py-1.5 text-xs rounded-md bg-muted/40 hover:bg-muted text-foreground font-medium flex items-center gap-1.5 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5 text-primary shrink-0" />
                  <span>
                    Usar categoria personalizada: <strong>"{searchValue.trim()}"</strong>
                  </span>
                </button>
              </div>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

const PAGE_SIZES = [50, 100, 150]

function formatCurrency(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return 'R$ 0,00'
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function formatCustoFT(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value)) return '—'
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}

function formatPercentCMV(value: number | null | undefined): string {
  if (value === null || value === undefined || isNaN(value) || !isFinite(value)) return '—'
  return (
    new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(value) + '%'
  )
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

function getTipoBadge(tipo: ProdutoTipo) {
  switch (tipo) {
    case 'Producao':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-2.5 py-[3px] bg-[#DCFCE7] text-[#166534] border border-[#BBF7D0] dark:bg-[rgba(22,101,52,0.2)] dark:text-[#86EFAC] dark:border-[rgba(187,247,208,0.3)]">
          Produção
        </span>
      )
    case 'Revenda':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-2.5 py-[3px] bg-[#DBEAFE] text-[#1E40AF] border border-[#BFDBFE] dark:bg-[rgba(30,64,175,0.2)] dark:text-[#93C5FD] dark:border-[rgba(191,219,254,0.3)]">
          Revenda
        </span>
      )
    case 'Composto':
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-2.5 py-[3px] bg-[#F3E8FF] text-[#6B21A8] border border-[#E9D5FF] dark:bg-[rgba(107,33,168,0.2)] dark:text-[#C4B5FD] dark:border-[rgba(233,213,255,0.3)]">
          Composto
        </span>
      )
    default:
      return (
        <span className="inline-flex items-center justify-center min-w-[70px] rounded-full text-[0.6875rem] font-semibold px-2.5 py-[3px] bg-muted text-muted-foreground border border-border">
          {tipo || '—'}
        </span>
      )
  }
}

interface ProdutoRowProps {
  produto: Produto
  custoFT?: number | null
  cmvTeorico?: number | null
  canManage: boolean
  isAdmin: boolean
  isNew: boolean
  isDeleting: boolean
  filialNome: string
  filiaisNomes?: string[]
  isSelected?: boolean
  onSelect?: (produtoId: string) => void
  onOpenEditPanel: (produto: Produto) => void
  onVerFichaTecnica: (produtoId: string) => void
  onOpenDeactivateDialog: (produto: Produto) => void
  /** Abre o histórico de preços do produto, sem sair da grade. */
  onVerHistoricoPrecos: (produto: Produto) => void
}

function renderFiliaisBadges(filiaisNomes?: string[], fallbackNome?: string) {
  const names =
    filiaisNomes && filiaisNomes.length > 0
      ? filiaisNomes
      : fallbackNome && fallbackNome !== '—'
        ? [fallbackNome]
        : []

  if (names.length === 0) {
    return <span className="text-muted-foreground">—</span>
  }

  if (names.length === 1) {
    return <span className="text-[0.8125rem] text-muted-foreground truncate">{names[0]}</span>
  }

  return (
    <div className="flex flex-wrap items-center gap-1 max-w-[180px]">
      <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[0.6875rem] font-medium bg-muted text-foreground border border-border">
        {names[0]}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[0.6875rem] font-semibold bg-primary/10 text-primary border border-primary/20 cursor-help">
            +{names.length - 1}
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="text-xs">
          {names.join(', ')}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

const ProdutoTableRow = React.memo(function ProdutoTableRow({
  produto,
  custoFT,
  cmvTeorico,
  canManage,
  isAdmin,
  isNew,
  isDeleting,
  filialNome,
  filiaisNomes,
  isSelected = false,
  onSelect,
  onOpenEditPanel,
  onVerFichaTecnica,
  onOpenDeactivateDialog,
  onVerHistoricoPrecos,
}: ProdutoRowProps) {
  const isProducaoOuComposto = produto.tipo === 'Producao' || produto.tipo === 'Composto'

  return (
    <tr
      data-state={isSelected ? 'selected' : undefined}
      aria-selected={isSelected ? true : undefined}
      tabIndex={0}
      onClick={() => {
        onSelect?.(produto.id)
        if (canManage) onOpenEditPanel(produto)
      }}
      onFocus={() => {
        onSelect?.(produto.id)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect?.(produto.id)
          if (canManage) onOpenEditPanel(produto)
        }
      }}
      className={cn(
        'h-[38px] border-b border-[#eceef1] transition-colors duration-150 ease-out select-none cursor-pointer',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset',
        isSelected ? 'bg-[#eef3ff]' : 'hover:bg-[#eef3ff]',
        isNew && 'produtos-row-new',
        isDeleting && 'produtos-row-deleting',
      )}
    >
      {/* Célula Código */}
      <td className="w-[80px] px-3 font-mono text-xs font-medium text-muted-foreground tabular-nums align-middle relative">
        <span
          className={cn(
            'absolute left-0 top-0 bottom-0 w-[3px] bg-primary transition-opacity duration-150 ease-out pointer-events-none',
            isSelected ? 'opacity-100' : 'opacity-0',
          )}
          aria-hidden="true"
        />
        {produto.codigo != null ? produto.codigo : '—'}
      </td>

      {/* Célula Nome */}
      <td className="min-w-[200px] px-3 py-1 align-middle">
        <div className="flex flex-col justify-center">
          <span className="text-xs font-semibold text-foreground leading-tight">
            {produto.nome || 'Sem nome'}
          </span>
          {produto.descricao ? (
            <span className="text-[10.5px] text-muted-foreground truncate max-w-[320px] leading-tight">
              {produto.descricao}
            </span>
          ) : null}
        </div>
      </td>

      {/* Célula Tipo */}
      <td className="w-[120px] px-4 align-middle">{getTipoBadge(produto.tipo)}</td>

      {/* Célula Filial */}
      <td className="w-[160px] px-3 text-xs text-muted-foreground align-middle">
        {renderFiliaisBadges(filiaisNomes, filialNome)}
      </td>

      {/* Célula Categoria */}
      <td className="w-[140px] px-3 text-xs text-muted-foreground align-middle truncate max-w-[140px]">
        {produto.categoria || <span className="text-muted-foreground">—</span>}
      </td>

      {/* Célula Preço Venda */}
      <td className="w-[120px] px-3 text-xs font-semibold text-foreground tabular-nums text-right align-middle">
        {formatCurrency(produto.preco_venda)}
      </td>

      {/* Célula Custo FT */}
      <td className="w-[120px] px-3 text-xs font-semibold tabular-nums text-right align-middle">
        {custoFT !== null && custoFT !== undefined ? (
          <span className="text-foreground">{formatCustoFT(custoFT)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>

      {/* Célula CMV Teórico */}
      <td className="w-[120px] px-3 text-xs font-semibold tabular-nums text-right align-middle">
        {cmvTeorico !== null && cmvTeorico !== undefined ? (
          <span className="text-foreground">{formatPercentCMV(cmvTeorico)}</span>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>

      {/* Célula Ações: centralizada, largura flexível com atalho de Ficha Técnica */}
      <td
        className="w-[96px] min-w-[96px] px-2 text-center align-middle"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-center gap-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onVerHistoricoPrecos(produto)}
                aria-label={`Ver Histórico de Preços de ${produto.nome}`}
                className="w-7 h-7 min-w-[28px] min-h-[28px] bg-transparent hover:bg-[#eef3ff] inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
              >
                <History className="w-4 h-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent>Histórico de Preços</TooltipContent>
          </Tooltip>

          {isProducaoOuComposto && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onVerFichaTecnica(produto.id)}
                  aria-label={`Ver Ficha Técnica de ${produto.nome}`}
                  className="w-7 h-7 min-w-[28px] min-h-[28px] bg-transparent hover:bg-[#eef3ff] inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                >
                  <ClipboardList className="w-4 h-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>Ver Ficha Técnica</TooltipContent>
            </Tooltip>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenDeactivateDialog(produto)}
              disabled={isDeleting}
              aria-label="Desativar"
              className="w-7 h-7 min-w-[28px] min-h-[28px] bg-transparent hover:bg-destructive/10 inline-flex items-center justify-center text-destructive hover:text-destructive transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isDeleting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Trash2 className="w-4 h-4" />
              )}
            </button>
          )}
        </div>
      </td>
    </tr>
  )
})

const ProdutoMobileCard = React.memo(function ProdutoMobileCard({
  produto,
  custoFT,
  cmvTeorico,
  canManage,
  isAdmin,
  isNew,
  isDeleting,
  filialNome,
  filiaisNomes,
  isSelected = false,
  onSelect,
  onOpenEditPanel,
  onVerFichaTecnica,
  onOpenDeactivateDialog,
  onVerHistoricoPrecos,
}: ProdutoRowProps) {
  const isProducaoOuComposto = produto.tipo === 'Producao' || produto.tipo === 'Composto'

  return (
    <div
      data-state={isSelected ? 'selected' : undefined}
      aria-selected={isSelected ? true : undefined}
      tabIndex={0}
      onClick={() => {
        onSelect?.(produto.id)
        if (canManage) onOpenEditPanel(produto)
      }}
      onFocus={() => {
        onSelect?.(produto.id)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect?.(produto.id)
          if (canManage) onOpenEditPanel(produto)
        }
      }}
      className={cn(
        'relative overflow-hidden border rounded-lg p-4 mb-3 cursor-pointer flex flex-col gap-2 transition-colors duration-150 ease-out select-none',
        'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        isSelected
          ? 'bg-[var(--table-row-selected-bg)] hover:bg-[var(--table-row-selected-hover-bg)] border-primary/30'
          : 'bg-card border-border hover:bg-muted/40',
        isNew && 'produtos-row-new',
        isDeleting && 'produtos-row-deleting',
      )}
    >
      {/* Indicador discreto de seleção (~3px vertical bar na borda esquerda) */}
      <span
        className={cn(
          'absolute left-0 top-0 bottom-0 w-[3px] bg-primary transition-opacity duration-150 ease-out pointer-events-none',
          isSelected ? 'opacity-100' : 'opacity-0',
        )}
        aria-hidden="true"
      />
      {/* Nome do produto no topo */}
      <h4 className="text-base font-medium text-foreground leading-snug">
        {produto.nome || 'Sem nome'}
      </h4>

      {/* Linha com badge de Tipo e indicador de status */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {getTipoBadge(produto.tipo)}
          <span className="text-xs text-muted-foreground font-mono">
            #{produto.codigo != null ? produto.codigo : '—'}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-block w-2 h-2 rounded-full shrink-0 ${
              produto.ativo !== false ? 'bg-green-500' : 'bg-gray-400'
            }`}
          />
          <span className="text-xs text-muted-foreground select-none">
            {produto.ativo !== false ? 'Ativo' : 'Inativo'}
          </span>
        </div>
      </div>

      {/* Grid grid-cols-2 gap-2 mostrando preço de venda, categoria, custo FT, CMV Teórico e filiais */}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <div className="space-y-0.5">
          <span className="text-xs text-muted-foreground">Preço de Venda</span>
          <div className="text-sm font-medium font-mono text-foreground">
            {formatCurrency(produto.preco_venda)}
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="text-xs text-muted-foreground">Categoria</span>
          <div className="text-sm font-medium text-foreground truncate">
            {produto.categoria || '—'}
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="text-xs text-muted-foreground">Custo FT</span>
          <div className="text-sm font-medium font-mono text-foreground">
            {custoFT !== null && custoFT !== undefined ? formatCustoFT(custoFT) : '—'}
          </div>
        </div>
        <div className="space-y-0.5">
          <span className="text-xs text-muted-foreground">CMV Teórico</span>
          <div className="text-sm font-medium font-mono text-foreground">
            {cmvTeorico !== null && cmvTeorico !== undefined ? formatPercentCMV(cmvTeorico) : '—'}
          </div>
        </div>
        <div className="space-y-0.5 col-span-2">
          <span className="text-xs text-muted-foreground">Filial / Filiais</span>
          <div className="pt-0.5">{renderFiliaisBadges(filiaisNomes, filialNome)}</div>
        </div>
      </div>

      {/* Ações do card: no rodapé "Editar" à esquerda, atalho Ficha Técnica e botão Desativar à direita */}
      <div className="flex items-center justify-between pt-2 border-t border-border/50 mt-1">
        {canManage ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onOpenEditPanel(produto)
            }}
            aria-label={`Editar ${produto.nome}`}
            className="text-primary font-medium text-[0.8125rem] hover:underline p-0 bg-transparent min-h-[44px] inline-flex items-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
          >
            Editar
          </button>
        ) : (
          <span />
        )}

        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          {isProducaoOuComposto && (
            <button
              type="button"
              onClick={() => onVerFichaTecnica(produto.id)}
              aria-label={`Ver Ficha Técnica de ${produto.nome}`}
              className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-[8px] bg-transparent hover:bg-accent inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              <ClipboardList className="w-4 h-4" />
            </button>
          )}

          {isAdmin && (
            <button
              type="button"
              onClick={() => onOpenDeactivateDialog(produto)}
              disabled={isDeleting}
              aria-label={`Desativar ${produto.nome}`}
              className="min-h-[44px] px-3 rounded-[8px] border border-destructive/30 text-destructive bg-transparent hover:bg-destructive/10 inline-flex items-center justify-center gap-1.5 text-[0.8125rem] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>Desativando...</span>
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 shrink-0" />
                  <span>Desativar</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
})

export default function Produtos() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const currentTab =
    tabParam === 'precos' ? 'precos' : tabParam === 'auditoria' ? 'auditoria' : 'produtos'

  const handleTabChange = useCallback(
    (val: string) => {
      const nextParams = new URLSearchParams(searchParams)
      if (val === 'precos') {
        nextParams.set('tab', 'precos')
      } else if (val === 'auditoria') {
        nextParams.set('tab', 'auditoria')
      } else {
        nextParams.delete('tab')
      }
      setSearchParams(nextParams, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const { user } = useAuth()
  const { toast } = useToast()

  const userRole = (user?.role as string) || ''
  const isAdmin = userRole === 'Admin'
  const isGestor = userRole === 'Gestor'
  const canManage = isAdmin || isGestor

  const {
    produtos: _allProdutos,
    filteredProdutos,
    paginatedProdutos,
    filiais,
    planoContasNivel3,
    fornecedores,
    distinctCategorias,
    categoriaOptions,
    isLoading,
    isFetchingPage,
    isError,
    errorMessage,
    search,
    setSearch,
    selectedFilial,
    setSelectedFilial,
    selectedTipo,
    setSelectedTipo,
    selectedCategoria,
    setSelectedCategoria,
    selectedGrupo,
    setSelectedGrupo,
    selectedStatus,
    setSelectedStatus,
    resetFilters,
    currentPage,
    setCurrentPage,
    perPage,
    setPerPage,
    totalPages,
    totalItems,
    totalGlobalItems,
    refresh,
    updateProduto,
    desativarProduto,
  } = useProdutos({ enabled: currentTab === 'produtos' || currentTab === 'precos' })

  // Linha/card selecionado na lista de Produtos
  const [selectedProdutoId, setSelectedProdutoId] = useState<string | null>(null)

  // Canais ativos de venda (compartilhados entre Preços e Auditoria)
  const [canais, setCanais] = useState<CadastroGeralItem[]>([])
  const [canaisLoading, setCanaisLoading] = useState<boolean>(true)

  useEffect(() => {
    let active = true
    setCanaisLoading(true)
    fetchCanaisVendaAtivos()
      .then((activeCanais) => {
        if (active) {
          setCanais(activeCanais)
        }
      })
      .catch((err) => {
        console.error('[Produtos] Erro ao carregar canais de venda:', err)
      })
      .finally(() => {
        if (active) {
          setCanaisLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [])

  const safePage = Math.min(currentPage, totalPages || 1)

  // Filtros de taxonomia (Natureza e Sub-natureza)
  const [selectedNatureza, setSelectedNatureza] = useState<string>('all')
  const [selectedSubNatureza, setSelectedSubNatureza] = useState<string>('all')
  const [naturezaOptions, setNaturezaOptions] = useState<Array<{ label: string; id: string }>>([])
  const [subNaturezaOptions, setSubNaturezaOptions] = useState<
    Array<{ label: string; id: string }>
  >([])
  const [rawSubNaturezas, setRawSubNaturezas] = useState<
    Array<{ id: string; nome: string; natureza_id?: string; natureza?: unknown }>
  >([])

  useEffect(() => {
    let active = true
    Promise.all([fetchNaturezas(), fetchSubNaturezas()])
      .then(([naturezas, subNaturezas]) => {
        if (!active) return
        setNaturezaOptions(
          naturezas.map((n) => ({
            label: n.nome,
            id: n.id,
          })),
        )
        setRawSubNaturezas(
          subNaturezas as unknown as Array<{
            id: string
            nome: string
            natureza_id?: string
            natureza?: unknown
          }>,
        )
        setSubNaturezaOptions(
          subNaturezas.map((sn) => ({
            label: sn.nome,
            id: sn.id,
          })),
        )
      })
      .catch((err) => {
        console.error('[Produtos] Erro ao carregar naturezas e sub-naturezas:', err)
        if (active) {
          toast({
            title: 'Erro',
            description: 'Nao foi possivel carregar as opcoes de filtro',
            variant: 'destructive',
          })
        }
      })

    return () => {
      active = false
    }
  }, [toast])

  // Sub-naturezas derivadas pelo filtro de natureza selecionado
  const derivedSubNaturezaOptions = useMemo(() => {
    if (selectedNatureza === 'all') {
      return subNaturezaOptions
    }
    return rawSubNaturezas
      .filter((sn) => {
        const natField = sn.natureza_id ?? (sn as any).natureza
        if (!natField) return false
        if (typeof natField === 'string') {
          return natField === selectedNatureza
        }
        if (typeof natField === 'object' && natField !== null && 'id' in natField) {
          return (natField as { id: string }).id === selectedNatureza
        }
        return false
      })
      .map((sn) => ({
        label: sn.nome,
        id: sn.id,
      }))
  }, [selectedNatureza, subNaturezaOptions, rawSubNaturezas])

  const handleNaturezaChange = useCallback((val: string) => {
    setSelectedNatureza(val)
    setSelectedSubNatureza('all')
  }, [])

  // Plano de Contas Nível 3 filtrado por natureza "Custo Variavel"
  const [planoContasNivel3CustoVariavel, setPlanoContasNivel3CustoVariavel] = useState<
    PlanoContasItem[]
  >([])

  useEffect(() => {
    let active = true
    fetchPlanoContasNivel3ByNatureza('Custo Variavel')
      .then((items) => {
        if (active) {
          setPlanoContasNivel3CustoVariavel(items)
        }
      })
      .catch((err) => {
        console.error('[Produtos] Erro ao carregar plano de contas nível 3 por natureza:', err)
      })

    return () => {
      active = false
    }
  }, [])

  // Track deleting ID for animations
  const [deletingId, setDeletingId] = useState<string | null>(null)

  // Estados de modais e painéis
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)

  const [produtoToDeactivate, setProdutoToDeactivate] = useState<Produto | null>(null)

  /** Produto cujo Histórico de Preços está aberto dentro da grade. */
  const [produtoHistorico, setProdutoHistorico] = useState<Produto | null>(null)
  const [isSubmittingDeactivate, setIsSubmittingDeactivate] = useState(false)

  // Navegar para página de Edição
  const handleOpenEditPanel = useCallback(
    (produto: Produto) => {
      if (!canManage || !produto?.id) return
      navigate(`/produtos/${produto.id}/editar`)
    },
    [canManage, navigate],
  )

  /** Abre o Histórico de Preços sem sair da grade (pedido do Fábio, 06/12/2026). */
  const handleVerHistoricoPrecos = useCallback((produto: Produto) => {
    setProdutoHistorico(produto)
  }, [])

  // Desativar Produto
  const handleOpenDeactivateDialog = useCallback(
    (produto: Produto) => {
      if (!isAdmin) return
      setProdutoToDeactivate(produto)
      setIsDeleteDialogOpen(true)
    },
    [isAdmin],
  )

  const handleConfirmDeactivate = useCallback(async () => {
    if (!produtoToDeactivate) return
    const idToDeact = produtoToDeactivate.id
    setIsSubmittingDeactivate(true)
    try {
      setDeletingId(idToDeact)
      // Wait for 300ms collapse animation before calling backend
      await new Promise((resolve) => setTimeout(resolve, 300))
      await desativarProduto(idToDeact)
      toast({
        title: 'Produto desativado com sucesso',
        description: `O produto "${produtoToDeactivate.nome}" foi desativado.`,
      })
      setIsDeleteDialogOpen(false)
      setProdutoToDeactivate(null)
      setDeletingId(null)
    } catch (err: any) {
      console.error('Erro ao desativar produto:', err)
      setDeletingId(null)
      toast({
        title: 'Não foi possível desativar o produto',
        variant: 'destructive',
        action: (
          <ToastAction altText="Tentar novamente" onClick={handleConfirmDeactivate}>
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setIsSubmittingDeactivate(false)
    }
  }, [produtoToDeactivate, desativarProduto, toast])

  // Ver Ficha Técnica
  const handleVerFichaTecnica = useCallback(
    (produtoId: string) => {
      navigate(`/produtos/${produtoId}/ficha-tecnica`)
    },
    [navigate],
  )

  // Helpers para obter nomes expandidos de forma segura
  const getFilialNome = useCallback(
    (prod: Produto | null | undefined) => {
      if (!prod) return '—'
      if (prod.expand?.filial_id?.nome) return prod.expand.filial_id.nome
      if (Array.isArray(filiais)) {
        const match = filiais.find((f) => f && f.id === prod.filial_id)
        if (match?.nome) return match.nome
      }
      return '—'
    },
    [filiais],
  )

  const getFiliaisNomes = useCallback(
    (prod: Produto | null | undefined): string[] => {
      if (!prod) return []
      // 1. Tenta pegar de expand.filiais
      if (Array.isArray(prod.expand?.filiais) && prod.expand.filiais.length > 0) {
        return prod.expand.filiais.map((f) => f.nome).filter(Boolean)
      }
      // 2. Tenta mapear os IDs em prod.filiais
      if (Array.isArray(prod.filiais) && prod.filiais.length > 0) {
        const nomes = prod.filiais
          .map((id) => filiais.find((f) => f && f.id === id)?.nome)
          .filter((n): n is string => Boolean(n))
        if (nomes.length > 0) return nomes
      }
      // 3. Fallback para filial_id única
      const single = getFilialNome(prod)
      return single && single !== '—' ? [single] : []
    },
    [filiais, getFilialNome],
  )

  const getPlanoContaNome = useCallback(
    (prod: Produto | null | undefined) => {
      if (!prod) return '—'
      if (prod.expand?.plano_conta_pai) {
        const code = prod.expand.plano_conta_pai.codigo ?? ''
        const name = prod.expand.plano_conta_pai.nome ?? ''
        return code && name ? `${code} — ${name}` : name || (code ? String(code) : '—')
      }
      if (Array.isArray(planoContasNivel3CustoVariavel)) {
        const matchFiltered = planoContasNivel3CustoVariavel.find(
          (p) => p && p.id === prod.plano_conta_pai,
        )
        if (matchFiltered) return `${matchFiltered.codigo} — ${matchFiltered.nome}`
      }
      if (Array.isArray(planoContasNivel3)) {
        const match = planoContasNivel3.find((p) => p && p.id === prod.plano_conta_pai)
        if (match) return `${match.codigo} — ${match.nome}`
      }
      return '—'
    },
    [planoContasNivel3CustoVariavel, planoContasNivel3],
  )

  const filtersActive =
    Boolean(search.trim()) ||
    selectedFilial !== 'Todas' ||
    selectedTipo !== 'Todos' ||
    selectedCategoria !== 'Todas' ||
    selectedGrupo !== 'Todos' ||
    selectedStatus !== 'Ativos' ||
    selectedNatureza !== 'all' ||
    selectedSubNatureza !== 'all'

  const hasFiltersApplied = filtersActive

  const handleClearFilters = useCallback(() => {
    resetFilters()
    setSelectedNatureza('all')
    setSelectedSubNatureza('all')
  }, [resetFilters])

  // Filtragem client-side por taxonomia (Natureza e Sub-natureza)
  const taxonomiaFilteredProdutos = useMemo(() => {
    const baseList = paginatedProdutos || []
    return baseList.filter((produto) => {
      if (!produto) return false

      if (selectedNatureza !== 'all') {
        const nat = produto.natureza ?? produto.expand?.natureza
        let natId = ''
        if (typeof nat === 'string') {
          natId = nat
        } else if (typeof nat === 'object' && nat !== null && 'id' in nat) {
          natId = (nat as { id: string }).id
        }
        if (natId !== selectedNatureza) {
          return false
        }
      }

      if (selectedSubNatureza !== 'all') {
        const subNat = produto.sub_natureza ?? produto.expand?.sub_natureza
        let subNatId = ''
        if (typeof subNat === 'string') {
          subNatId = subNat
        } else if (typeof subNat === 'object' && subNat !== null && 'id' in subNat) {
          subNatId = (subNat as { id: string }).id
        }
        if (subNatId !== selectedSubNatureza) {
          return false
        }
      }

      return true
    })
  }, [paginatedProdutos, selectedNatureza, selectedSubNatureza])

  // Estado e efeito para carregar insumos de ficha técnica dos produtos visíveis em lote
  // incluindo resolução recursiva de sub-receitas de produtos preparados
  const [fichasInsumosMap, setFichasInsumosMap] = useState<Record<string, ProdutoInsumo[]>>({})

  // IDs dos produtos visíveis na página atual
  const visibleProdutoIds = useMemo(() => {
    if (!Array.isArray(taxonomiaFilteredProdutos)) return []
    return taxonomiaFilteredProdutos.map((p) => p?.id).filter((id): id is string => Boolean(id))
  }, [taxonomiaFilteredProdutos])

  const visibleProdutoIdsKey = useMemo(() => {
    return visibleProdutoIds.slice().sort().join(',')
  }, [visibleProdutoIds])

  useEffect(() => {
    if (!visibleProdutoIdsKey) {
      setFichasInsumosMap({})
      return
    }

    let active = true
    const ids = visibleProdutoIdsKey.split(',')

    // Carrega em cascata: primeiro os insumos dos produtos visíveis, e recursivamente
    // os insumos de quaisquer produtos componentes (Preparados) referenciados até profundidade 5
    const carregarFichasCompletas = async () => {
      const map: Record<string, ProdutoInsumo[]> = {}
      let pendingIds = new Set<string>(ids)
      const fetchedIds = new Set<string>()
      let depth = 0

      while (pendingIds.size > 0 && depth < 5) {
        depth++
        const toFetch = Array.from(pendingIds).filter((id) => !fetchedIds.has(id))
        if (toFetch.length === 0) break

        for (const id of toFetch) {
          fetchedIds.add(id)
        }

        const items = await fichaTecnicaService.listByProdutoIds(toFetch)
        if (!active) return

        const nextPending = new Set<string>()
        for (const item of items) {
          if (!item.produto_id) continue
          if (!map[item.produto_id]) {
            map[item.produto_id] = []
          }
          map[item.produto_id].push(item)

          // Se for componente do tipo 'produto', precisa carregar a sub-receita se ainda não tiver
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

      if (active) {
        setFichasInsumosMap(map)
      }
    }

    carregarFichasCompletas().catch((err) => {
      console.error('[Produtos] Erro ao carregar fichas técnicas dos produtos visíveis:', err)
    })

    return () => {
      active = false
    }
  }, [visibleProdutoIdsKey])

  // Mapas de Custo FT e CMV Teórico por produtoId alinhados 100% à Ficha Técnica interna
  const custosFichaMap = useMemo(() => {
    const custoMap: Record<string, number | null> = {}
    const cmvMap: Record<string, number | null> = {}

    for (const produto of taxonomiaFilteredProdutos) {
      if (!produto || !produto.id) continue
      const insumos = fichasInsumosMap[produto.id]

      if (!insumos || insumos.length === 0) {
        custoMap[produto.id] = null
        cmvMap[produto.id] = null
        continue
      }

      // Usa a mesma função compartilhada da Ficha Técnica interna:
      // - para SKU: calcularCustoLiquido(custo, fator_correcao ?? 0)
      // - para Preparado: resolução recursiva da sub-receita dos componentes filhos (não preco_venda)
      const totalCusto = calcularCustoTotalFicha(
        insumos,
        fichasInsumosMap,
        undefined,
        taxonomiaFilteredProdutos,
      )

      custoMap[produto.id] = totalCusto
      cmvMap[produto.id] = calcularCmvTeorico(totalCusto, produto.preco_venda)
    }

    return { custoMap, cmvMap }
  }, [taxonomiaFilteredProdutos, fichasInsumosMap])

  return (
    <main className="grafite-flat space-y-6 pb-12 animate-in fade-in duration-300">
      {/* Scoped CSS for products animations, scrollbar and conditional transitions */}
      <style>{`
        .produtos-scrollbar {
          max-height: calc(100vh - 220px);
          overflow-y: auto;
          scrollbar-width: thin;
          scrollbar-color: hsl(var(--border)) transparent;
        }
        .produtos-scrollbar::-webkit-scrollbar {
          width: 8px;
        }
        .produtos-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .produtos-scrollbar::-webkit-scrollbar-thumb {
          background-color: hsl(var(--border));
          border-radius: 4px;
        }
        .produtos-scrollbar::-webkit-scrollbar-thumb:hover {
          background-color: hsl(var(--muted-foreground) / 0.5);
        }

        /* Grafite: 32px de altura e canto reto, igual ao componente base */
        .produtos-input-field {
          height: 32px;
          min-height: 32px;
          border-radius: 0;
          border: 1px solid hsl(var(--border));
          background: hsl(var(--card));
          font-size: 12px;
          padding: 0 10px;
          color: hsl(var(--foreground));
          transition: border-color 150ms ease, box-shadow 150ms ease;
          outline: none;
          width: 100%;
        }
        .produtos-input-field:focus-visible {
          outline: 2px solid hsl(var(--ring)) !important;
          outline-offset: 2px !important;
          border-radius: 0 !important;
        }
        .produtos-input-field:focus {
          border-color: hsl(var(--primary));
          box-shadow: 0 0 0 3px hsla(var(--primary) / 0.15);
        }
        .produtos-input-field::placeholder {
          color: hsl(var(--muted-foreground));
        }

        /* Grafite: 32px de altura e canto reto, igual ao componente base */
        .produtos-select-trigger {
          height: 32px !important;
          min-height: 32px !important;
          border-radius: 0 !important;
          border: 1px solid hsl(var(--border)) !important;
          background: hsl(var(--card)) !important;
          font-size: 12px !important;
          padding: 0 10px !important;
          color: hsl(var(--foreground)) !important;
          min-width: 140px;
          transition: border-color 150ms ease, box-shadow 150ms ease;
          outline: none !important;
        }
        .produtos-select-trigger:focus-visible {
          outline: 2px solid hsl(var(--ring)) !important;
          outline-offset: 2px !important;
          border-radius: 0 !important;
        }
        .produtos-select-trigger:focus,
        .produtos-select-trigger[data-state='open'] {
          border-color: hsl(var(--primary)) !important;
          box-shadow: 0 0 0 3px hsla(var(--primary) / 0.15) !important;
        }

        .produtos-readonly-field {
          background-color: hsla(var(--muted) / 0.2) !important;
          color: hsl(var(--muted-foreground)) !important;
          cursor: default !important;
          border: 1px dashed hsl(var(--border)) !important;
          box-shadow: none !important;
          outline: none !important;
        }

        @keyframes produtos-new-row-flash {
          0% {
            background-color: hsla(var(--primary) / 0.15);
          }
          100% {
            background-color: transparent;
          }
        }
        .produtos-row-new {
          animation: produtos-new-row-flash 800ms ease-out forwards;
        }

        @keyframes produtos-row-collapse {
          0% {
            opacity: 1;
            transform: scaleY(1);
            max-height: 56px;
          }
          100% {
            opacity: 0;
            transform: scaleY(0);
            max-height: 0px;
            padding-top: 0 !important;
            padding-bottom: 0 !important;
            margin: 0 !important;
            border-bottom: 0 !important;
          }
        }
        .produtos-row-deleting {
          animation: produtos-row-collapse 300ms ease-in forwards !important;
          overflow: hidden;
        }

        @keyframes produtos-cond-in {
          0% {
            opacity: 0;
            transform: translateY(-8px);
          }
          100% {
            opacity: 1;
            transform: translateY(0);
          }
        }
        .produtos-cond-appear {
          animation: produtos-cond-in 200ms ease-out forwards;
        }

        @keyframes produtos-pulse-skeleton {
          0% {
            opacity: 0.5;
          }
          100% {
            opacity: 1;
          }
        }
        .produtos-skeleton-pulse {
          animation: produtos-pulse-skeleton 1.5s ease-in-out infinite alternate;
        }

        @keyframes produtos-dropdown-in {
          0% {
            opacity: 0;
            transform: scale(0.95) translateY(-4px);
          }
          100% {
            opacity: 1;
            transform: scale(1) translateY(0);
          }
        }
        .produtos-dropdown-anim {
          animation: produtos-dropdown-in 150ms ease-out forwards !important;
          transform-origin: top right;
        }
      `}</style>

      {/* Header da Página */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">Produtos</h1>
            <Badge
              variant="secondary"
              className="bg-secondary text-secondary-foreground border border-border font-mono tabular-nums"
            >
              {isLoading ? '…' : `${totalItems} produtos`}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Cadastro de produtos de venda — Produção, Revenda e Compostos
          </p>
        </div>
        {canManage && (
          <div className="flex flex-row items-center justify-end gap-2">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  onClick={() => navigate('/plano-contas?modo=novo&nivel=4')}
                  disabled={isLoading}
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
        )}
      </header>

      {/* ABAS DA PÁGINA (Produtos / Preços) */}
      <Tabs value={currentTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="mb-4 h-9 p-0.5 bg-muted border border-border rounded-sm">
          <TabsTrigger
            value="produtos"
            className="h-7 px-3 text-xs font-medium rounded-sm data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none"
          >
            Produtos
          </TabsTrigger>
          <TabsTrigger
            value="precos"
            className="h-7 px-3 text-xs font-medium rounded-sm data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none"
          >
            Preços
          </TabsTrigger>
          <TabsTrigger
            value="auditoria"
            className="h-7 px-3 text-xs font-medium rounded-sm data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-none"
          >
            Auditoria
          </TabsTrigger>
        </TabsList>

        <TabsContent value="produtos" className="mt-0 focus-visible:outline-none space-y-6">
          <div className="bg-card border-b border-border sticky top-16 z-[5] p-3 space-y-2.5 rounded-sm border border-border">
            {isLoading ? (
              /* Toolbar Skeleton */
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 xl:grid-cols-[minmax(153px,1.08fr)_minmax(97px,0.75fr)_minmax(94px,0.63fr)_minmax(89px,0.595fr)_minmax(85px,0.54fr)_minmax(130px,1fr)_minmax(105px,0.75fr)] gap-2.5 items-end">
                <div className="space-y-1">
                  <div className="h-3 w-12 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-10 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-8 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-14 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-16 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-14 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
                <div className="space-y-1">
                  <div className="h-3 w-12 bg-muted/20 rounded produtos-skeleton-pulse" />
                  <div className="h-8 bg-muted/20 rounded-sm produtos-skeleton-pulse" />
                </div>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-7 xl:grid-cols-[minmax(153px,1.08fr)_minmax(97px,0.75fr)_minmax(94px,0.63fr)_minmax(89px,0.595fr)_minmax(85px,0.54fr)_minmax(130px,1fr)_minmax(105px,0.75fr)] gap-2.5 items-end">
                  {/* Buscar */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-search-produtos"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Buscar
                    </Label>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="toolbar-search-produtos"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar por código ou nome..."
                        disabled={isLoading}
                        aria-label="Buscar produto por código ou nome"
                        className="h-8 pl-8 pr-10 text-xs rounded-sm border-border bg-card placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      />
                      {search && (
                        <button
                          type="button"
                          onClick={() => setSearch('')}
                          aria-label="Limpar busca"
                          className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Filial */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-filial"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Filial
                    </Label>
                    <Select
                      value={selectedFilial}
                      onValueChange={setSelectedFilial}
                      disabled={isLoading}
                    >
                      <SelectTrigger
                        id="toolbar-filter-filial"
                        aria-label="Filtrar por filial"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Todas as Filiais" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todas">Todas as Filiais</SelectItem>
                        {Array.isArray(filiais) &&
                          filiais.map((filial) => (
                            <SelectItem key={filial.id} value={filial.id}>
                              {filial.nome}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Tipo */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-tipo"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Tipo
                    </Label>
                    <Select
                      value={selectedTipo}
                      onValueChange={(val) => setSelectedTipo(val as ProdutoTipo | 'Todos')}
                      disabled={isLoading}
                    >
                      <SelectTrigger
                        id="toolbar-filter-tipo"
                        aria-label="Filtrar por tipo"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Todos os Tipos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todos">Todos os Tipos</SelectItem>
                        <SelectItem value="Producao">Produção</SelectItem>
                        <SelectItem value="Revenda">Revenda</SelectItem>
                        <SelectItem value="Composto">Composto</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Natureza */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-natureza"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Natureza
                    </Label>
                    <Select
                      value={selectedNatureza}
                      onValueChange={handleNaturezaChange}
                      disabled={isLoading}
                    >
                      <SelectTrigger
                        id="toolbar-filter-natureza"
                        aria-label="Natureza"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Todos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos</SelectItem>
                        {naturezaOptions.map((opt) => (
                          <SelectItem key={opt.id} value={opt.id}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Sub-natureza */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-subnatureza"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Sub-natureza
                    </Label>
                    <Select
                      value={selectedSubNatureza}
                      onValueChange={setSelectedSubNatureza}
                      disabled={isLoading || selectedNatureza === 'all'}
                    >
                      <SelectTrigger
                        id="toolbar-filter-subnatureza"
                        aria-label="Sub-natureza"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Todas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todas</SelectItem>
                        {derivedSubNaturezaOptions.map((opt) => (
                          <SelectItem key={opt.id} value={opt.id}>
                            {opt.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Categoria */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-categoria"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Categoria
                    </Label>
                    <Select
                      value={selectedCategoria}
                      onValueChange={setSelectedCategoria}
                      disabled={isLoading}
                    >
                      <SelectTrigger
                        id="toolbar-filter-categoria"
                        aria-label="Filtrar por categoria"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Todas as Categorias" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todas">Todas as Categorias</SelectItem>
                        {Array.isArray(distinctCategorias) &&
                          distinctCategorias.map((cat) => (
                            <SelectItem key={cat} value={cat}>
                              {cat}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Ativos/Inativos */}
                  <div className="space-y-1">
                    <Label
                      htmlFor="toolbar-filter-status"
                      className="text-[11px] text-muted-foreground font-medium"
                    >
                      Status
                    </Label>
                    <Select
                      value={selectedStatus}
                      onValueChange={(val) =>
                        setSelectedStatus(val as 'Todos' | 'Ativos' | 'Inativos')
                      }
                      disabled={isLoading}
                    >
                      <SelectTrigger
                        id="toolbar-filter-status"
                        aria-label="Filtrar por status ativo ou inativo"
                        className="h-8 w-full rounded-sm border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <SelectValue placeholder="Ativos" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Todos">Todos</SelectItem>
                        <SelectItem value="Ativos">Ativos</SelectItem>
                        <SelectItem value="Inativos">Inativos</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Linha de ações inferior: Limpar filtros */}
                {filtersActive && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-border/60">
                    <div className="flex items-center gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={handleClearFilters}
                            className="h-7 w-7 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                            aria-label="Limpar filtros"
                          >
                            <FilterX className="w-4 h-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">Limpar filtros</p>
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* ÁREA DE CONTEÚDO */}
          {isLoading ? (
            /* LOADING SKELETON: 5 linhas imitando layout. Altura 56px. Células com barras skeleton --muted a 20%, border-radius 4px. Pulse opacity 0.5->1 1.5s infinite */
            <div className="hidden md:block bg-card rounded-sm border border-border m-0 sm:m-5 overflow-hidden">
              <div className="bg-muted/15 p-[12px_16px] border-b border-border text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] flex items-center">
                <span className="w-[80px]">Código</span>
                <span className="flex-1 min-w-[200px]">Nome</span>
                <span className="w-[120px]">Tipo</span>
                <span className="w-[160px]">Filial</span>
                <span className="w-[140px]">Categoria</span>
                <span className="w-[120px] text-right">Preço Venda</span>
                <span className="w-[56px] text-center">Ações</span>
              </div>
              <div className="divide-y divide-border/50">
                {[1, 2, 3, 4, 5].map((row) => (
                  <div
                    key={row}
                    className="h-8 px-4 flex items-center bg-card produtos-skeleton-pulse"
                  >
                    <div className="w-[80px]">
                      <div className="h-4 w-[60px] bg-muted/20 rounded-[4px]" />
                    </div>
                    <div className="flex-1 min-w-[200px]">
                      <div className="h-4 w-[180px] bg-muted/20 rounded-[4px]" />
                    </div>
                    <div className="w-[120px]">
                      <div className="h-5 w-[70px] bg-muted/20 rounded-full" />
                    </div>
                    <div className="w-[140px]">
                      <div className="h-4 w-[100px] bg-muted/20 rounded-[4px]" />
                    </div>
                    <div className="w-[140px]">
                      <div className="h-4 w-[80px] bg-muted/20 rounded-[4px]" />
                    </div>
                    <div className="w-[120px] flex justify-end">
                      <div className="h-4 w-[70px] bg-muted/20 rounded-[4px]" />
                    </div>
                    <div className="w-[56px] flex justify-center">
                      <div className="h-8 w-8 bg-muted/20 rounded-[6px]" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : isError ? (
            /* ERROR STATE */
            <div className="bg-card rounded-sm border border-border p-12 text-center m-0 sm:m-5">
              <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto mb-4">
                <AlertCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-semibold text-foreground mb-1">
                Não foi possível carregar os produtos
              </h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
                {errorMessage ||
                  'Ocorreu um erro ao buscar os produtos no banco de dados. Tente novamente.'}
              </p>
              <button
                type="button"
                onClick={refresh}
                aria-label="Tentar novamente"
                className="h-8 px-3 rounded-sm border border-border bg-transparent text-foreground hover:bg-accent font-medium text-xs inline-flex items-center gap-2 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
              >
                <RefreshCw className="w-4 h-4" />
                Tentar novamente
              </button>
            </div>
          ) : taxonomiaFilteredProdutos.length === 0 ? (
            /* EMPTY STATE:
           Ícone package 48px, cor --muted-foreground a 50%.
           Título: font-size 1.125rem, font-weight 600, cor --foreground, margin-top 16px.
           Descrição: font-size 0.875rem, cor --muted-foreground, margin-top 8px, max-width 340px, text-align center.
           Botão: igual ao "Novo Produto" da toolbar, margin-top 24px.
           Se filtros ativos sem resultados: título "Nenhum produto encontrado", descrição "Tente ajustar os filtros para ver mais resultados.", botão "Limpar filtros" altura 40px, padding 0 16px, border 1px solid --border, background transparent, cor --foreground, border-radius 8px, font-weight 500.
        */
            <div className="bg-card rounded-sm border border-border p-12 flex flex-col items-center justify-center text-center m-0 sm:m-5">
              <Package className="w-12 h-12 text-muted-foreground/50" />
              {hasFiltersApplied ? (
                <>
                  <h3 className="text-[1.125rem] font-semibold text-foreground mt-4">
                    Nenhum produto encontrado
                  </h3>
                  <p className="text-[0.875rem] text-muted-foreground mt-2 max-w-[340px] text-center">
                    Tente ajustar os filtros para ver mais resultados.
                  </p>
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    aria-label="Limpar filtros aplicados"
                    className="mt-6 h-8 px-3 border border-border bg-transparent text-foreground rounded-sm font-medium text-xs hover:bg-accent transition-colors inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                  >
                    <FilterX className="w-4 h-4" />
                    Limpar filtros
                  </button>
                </>
              ) : (
                <>
                  <h3 className="text-[1.125rem] font-semibold text-foreground mt-4">
                    Nenhum produto cadastrado
                  </h3>
                  <p className="text-[0.875rem] text-muted-foreground mt-2 max-w-[340px] text-center">
                    Cadastre seu primeiro produto para começar a gerenciar vendas e custos.
                  </p>
                  {canManage && (
                    <div className="mt-6 flex flex-col items-center gap-2">
                      <Button
                        type="button"
                        onClick={() => navigate('/plano-contas?modo=novo&nivel=4')}
                        aria-label="Novo item"
                        className="h-8 px-3 rounded-sm bg-foreground text-background font-medium text-xs inline-flex items-center gap-2 hover:bg-foreground/90 transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                      >
                        <Plus className="w-[18px] h-[18px]" />
                        Novo item
                      </Button>
                      <p className="text-xs text-muted-foreground/45 max-w-[340px] text-center">
                        Novos itens são criados no Plano de Contas e aparecem aqui automaticamente.
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            /* PRODUTOS LIST: Desktop Table / Mobile Cards */
            <div className="space-y-4">
              {/* TABELA DE PRODUTOS (desktop, md+):
              - Container: background --card, border-radius 12px, border 1px solid --border, margin 20px, overflow hidden, scrollbar custom max-height calc(100vh - 220px).
              - Header da tabela: background --muted a 15% de opacidade, font-size 0.75rem, font-weight 600, cor --muted-foreground, text-transform uppercase, letter-spacing 0.05em, padding 12px 16px, border-bottom 1px solid --border.
              - Linhas: altura 56px, padding 0 16px, border-bottom 1px solid --border a 50% de opacidade. Hover: background --accent. Transition background-color 150ms ease-out.
              - Larguras de coluna: Código 80px, Nome flex (min 200px), Tipo 120px, Filial 140px, Categoria 140px, Preço Venda 120px, Ações 56px.
              - Célula Código: font-weight 500, font-size 0.875rem, cor --foreground, font-variant-numeric tabular-nums.
              - Célula Nome: font-weight 600, font-size 0.875rem, cor --foreground. Se houver descricao, exibir texto pequeno muted abaixo: font-size 0.75rem, cor --muted-foreground, max 1 linha com ellipsis.
              - Célula Filial: font-size 0.8125rem, cor --muted-foreground.
              - Célula Categoria: font-size 0.8125rem, cor --muted-foreground. Se vazia, traço muted.
              - Célula Preço Venda: font-weight 600, font-size 0.9375rem, cor --foreground, font-variant-numeric tabular-nums. Formato: prefixo R$, 2 casas decimais, vírgula como separador decimal (pt-BR).
              - Célula Ações: centralizada, 56px de largura.
          */}
              <div className="hidden md:block bg-card rounded-sm border border-border overflow-hidden relative">
                <div
                  className={cn(
                    'produtos-scrollbar transition-opacity duration-150',
                    isFetchingPage && 'opacity-60 pointer-events-none',
                  )}
                >
                  <table className="grafite-table w-full text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-foreground">
                      <tr className="border-b border-border">
                        <th
                          scope="col"
                          className="w-[80px] min-w-[80px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] border-b border-border"
                        >
                          Código
                        </th>
                        <th
                          scope="col"
                          className="min-w-[200px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] border-b border-border"
                        >
                          Nome
                        </th>
                        <th
                          scope="col"
                          className="w-[120px] min-w-[120px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] border-b border-border"
                        >
                          Tipo
                        </th>
                        <th
                          scope="col"
                          className="w-[140px] min-w-[140px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] border-b border-border"
                        >
                          Filial
                        </th>
                        <th
                          scope="col"
                          className="w-[140px] min-w-[140px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] border-b border-border"
                        >
                          Categoria
                        </th>
                        <th
                          scope="col"
                          className="w-[120px] min-w-[120px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] text-right border-b border-border"
                        >
                          Preço Venda
                        </th>
                        <th
                          scope="col"
                          className="w-[120px] min-w-[120px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] text-right border-b border-border"
                        >
                          Custo FT
                        </th>
                        <th
                          scope="col"
                          className="w-[120px] min-w-[120px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] text-right border-b border-border"
                        >
                          CMV Teórico
                        </th>
                        <th
                          scope="col"
                          className="w-[56px] min-w-[56px] p-[12px_16px] text-[0.75rem] font-semibold text-muted-foreground uppercase tracking-[0.05em] text-center border-b border-border"
                        >
                          Ações
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {Array.isArray(taxonomiaFilteredProdutos) &&
                        taxonomiaFilteredProdutos
                          .filter((p) => Boolean(p && p.id))
                          .map((produto) => (
                            <ProdutoTableRow
                              key={produto.id}
                              produto={produto}
                              custoFT={custosFichaMap.custoMap[produto.id]}
                              cmvTeorico={custosFichaMap.cmvMap[produto.id]}
                              canManage={canManage}
                              isAdmin={isAdmin}
                              isNew={false}
                              isDeleting={produto.id === deletingId}
                              filialNome={getFilialNome(produto)}
                              filiaisNomes={getFiliaisNomes(produto)}
                              isSelected={selectedProdutoId === produto.id}
                              onSelect={setSelectedProdutoId}
                              onOpenEditPanel={handleOpenEditPanel}
                              onVerFichaTecnica={handleVerFichaTecnica}
                              onOpenDeactivateDialog={handleOpenDeactivateDialog}
                              onVerHistoricoPrecos={handleVerHistoricoPrecos}
                            />
                          ))}
                    </tbody>
                  </table>
                </div>

                {/* PAGINAÇÃO DESKTOP */}
                <nav
                  aria-label="Paginação da lista de produtos"
                  className="p-[8px_16px] border-t border-[#eceef1] flex flex-wrap items-center justify-between gap-3 bg-card text-xs text-muted-foreground rounded-b-none"
                >
                  <div className="flex items-center gap-2">
                    <span>
                      Exibindo{' '}
                      <strong className="font-semibold text-foreground">
                        {taxonomiaFilteredProdutos.length}
                      </strong>{' '}
                      de <strong className="font-semibold text-foreground">{totalItems}</strong>{' '}
                      produtos
                      {totalGlobalItems > 0 && totalGlobalItems !== totalItems && (
                        <span> (de {totalGlobalItems} no total)</span>
                      )}
                    </span>
                    {isFetchingPage && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="flex items-center gap-2">
                      <span>Itens por página</span>
                      <Select
                        value={String(perPage)}
                        onValueChange={(val) => setPerPage(Number(val))}
                      >
                        <SelectTrigger className="h-8 w-[72px] text-[0.8125rem]">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PAGE_SIZES.map((sz) => (
                            <SelectItem key={sz} value={String(sz)} className="text-xs">
                              {sz}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="h-4 w-px bg-border" />

                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(1)}
                        disabled={safePage <= 1 || isFetchingPage}
                        aria-label="Primeira página"
                      >
                        <ChevronsLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-xs gap-1"
                        onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                        disabled={safePage <= 1 || isFetchingPage}
                        aria-label="Página anterior"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                        Anterior
                      </Button>
                      <span className="px-2 text-xs font-medium text-foreground tabular-nums">
                        Página {safePage} de {totalPages || 1}
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 px-2.5 text-xs gap-1"
                        onClick={() => setCurrentPage(Math.min(totalPages || 1, safePage + 1))}
                        disabled={safePage >= (totalPages || 1) || isFetchingPage}
                        aria-label="Próxima página"
                      >
                        Próxima
                        <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(totalPages || 1)}
                        disabled={safePage >= (totalPages || 1) || isFetchingPage}
                        aria-label="Última página"
                      >
                        <ChevronsRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </nav>
              </div>

              {/* CARDS DE PRODUTO (mobile, abaixo de md):
              - Cada card: background --card, border-radius 10px, border 1px solid --border, padding 16px, margin 8px 16px. Flex column, gap 8px.
              - Linha do topo do card: Código (font-weight 500, font-size 0.8125rem, cor --muted-foreground) à esquerda, badge de Tipo à direita.
              - Título do card: Nome, font-weight 600, font-size 1rem, cor --foreground.
              - Linha de info: Filial e Categoria lado a lado, font-size 0.8125rem, cor --muted-foreground, separados por um ponto.
              - Preço: font-weight 700, font-size 1.125rem, cor --foreground, alinhado à direita.
              - Ações do card: linha com dois botões no rodapé: "Editar" (botão de texto, cor --primary, font-size 0.8125rem) e o menu de três pontos à direita.
              - O card inteiro é tocável para editar, exceto a área do menu de ações.
          */}
              <div className="md:hidden space-y-2">
                <div
                  className={cn(
                    'space-y-2 transition-opacity duration-150',
                    isFetchingPage && 'opacity-60 pointer-events-none',
                  )}
                >
                  {Array.isArray(taxonomiaFilteredProdutos) &&
                    taxonomiaFilteredProdutos
                      .filter((p) => Boolean(p && p.id))
                      .map((produto) => (
                        <ProdutoMobileCard
                          key={produto.id}
                          produto={produto}
                          custoFT={custosFichaMap.custoMap[produto.id]}
                          cmvTeorico={custosFichaMap.cmvMap[produto.id]}
                          canManage={canManage}
                          isAdmin={isAdmin}
                          isNew={false}
                          isDeleting={produto.id === deletingId}
                          filialNome={getFilialNome(produto)}
                          filiaisNomes={getFiliaisNomes(produto)}
                          isSelected={selectedProdutoId === produto.id}
                          onSelect={setSelectedProdutoId}
                          onOpenEditPanel={handleOpenEditPanel}
                          onVerFichaTecnica={handleVerFichaTecnica}
                          onOpenDeactivateDialog={handleOpenDeactivateDialog}
                          onVerHistoricoPrecos={handleVerHistoricoPrecos}
                        />
                      ))}
                </div>

                {/* Paginação Mobile */}
                <nav
                  aria-label="Paginação da lista de produtos móvel"
                  className="m-[8px_16px] p-4 bg-card rounded-[10px] border border-border flex flex-col gap-3"
                >
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>
                      Exibindo{' '}
                      <strong className="font-semibold text-foreground">
                        {taxonomiaFilteredProdutos.length}
                      </strong>{' '}
                      de <strong className="font-semibold text-foreground">{totalItems}</strong>{' '}
                      produtos
                      {totalGlobalItems > 0 && totalGlobalItems !== totalItems && (
                        <span> (de {totalGlobalItems} no total)</span>
                      )}
                    </span>
                    {isFetchingPage && (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-muted-foreground" />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/50">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <span>Itens</span>
                      <Select
                        value={String(perPage)}
                        onValueChange={(val) => setPerPage(Number(val))}
                      >
                        <SelectTrigger className="h-8 w-[64px] text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PAGE_SIZES.map((sz) => (
                            <SelectItem key={sz} value={String(sz)} className="text-xs">
                              {sz}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="flex items-center gap-1">
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(1)}
                        disabled={safePage <= 1 || isFetchingPage}
                        aria-label="Primeira página"
                      >
                        <ChevronsLeft className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                        disabled={safePage <= 1 || isFetchingPage}
                        aria-label="Página anterior"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </Button>

                      <span className="text-xs font-medium text-foreground tabular-nums px-1.5">
                        {safePage}/{totalPages || 1}
                      </span>

                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(Math.min(totalPages || 1, safePage + 1))}
                        disabled={safePage >= (totalPages || 1) || isFetchingPage}
                        aria-label="Próxima página"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-8 w-8"
                        onClick={() => setCurrentPage(totalPages || 1)}
                        disabled={safePage >= (totalPages || 1) || isFetchingPage}
                        aria-label="Última página"
                      >
                        <ChevronsRight className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </nav>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="precos" className="mt-0 focus-visible:outline-none">
          <ProdutosPrecosTab
            filiais={filiais}
            distinctCategorias={distinctCategorias}
            canManage={canManage}
            onClearExternalFilters={handleClearFilters}
            canais={canais}
            canaisLoading={canaisLoading}
          />
        </TabsContent>

        <TabsContent value="auditoria" className="mt-0 focus-visible:outline-none">
          <AuditoriaPrecosSection canais={canais} filial={selectedFilial} />
        </TabsContent>
      </Tabs>

      {/* DIÁLOGO DE CONFIRMAÇÃO DE DESATIVAÇÃO */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent className="bg-card border border-border rounded-[12px] shadow-lg max-w-[480px]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[1.125rem] font-bold text-foreground">
              Desativar produto
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[0.875rem] text-muted-foreground">
              Tem certeza que deseja desativar o produto{' '}
              <strong className="text-foreground">{produtoToDeactivate?.nome}</strong>? O produto
              será ocultado mas os dados serão preservados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-3">
            <AlertDialogCancel
              disabled={isSubmittingDeactivate}
              aria-label="Cancelar desativação"
              className="min-h-[44px] h-11 px-4 rounded-[8px] border border-border text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeactivate}
              disabled={isSubmittingDeactivate}
              aria-label="Confirmar desativação do produto"
              className="min-h-[44px] h-11 px-4 rounded-[8px] bg-red-600 hover:bg-red-700 text-white font-medium inline-flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              {isSubmittingDeactivate ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Desativando...
                </>
              ) : (
                'Sim, desativar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Histórico de Preços aberto direto na grade (pedido do Fábio, 06/12/2026) */}
      <Dialog
        open={!!produtoHistorico}
        onOpenChange={(open) => {
          if (!open) setProdutoHistorico(null)
        }}
      >
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Histórico de Preços</DialogTitle>
            <DialogDescription>
              {produtoHistorico?.nome || ''} — toda alteração de preço registrada, por canal, com o
              IPCA de cada intervalo.
            </DialogDescription>
          </DialogHeader>
          {produtoHistorico && <HistoricoPrecosPanel produto={produtoHistorico} />}
        </DialogContent>
      </Dialog>
    </main>
  )
}
