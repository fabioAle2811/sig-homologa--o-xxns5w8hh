import React, { useState } from 'react'
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface EntityComboboxOption {
  id: string
  label: string
  sublabel?: string
  searchText: string
  icon?: React.ReactNode
  sigla?: string
  nome?: string
  [key: string]: unknown
}

export interface EntityComboboxProps {
  options: EntityComboboxOption[]
  value: string
  onChange: (id: string) => void
  placeholder: string
  loading: boolean
  disabled: boolean
  ariaLabel: string
  /** Debounce de busca em milissegundos (padrão 0 quando não fornecido ou busca cliente; mínimo 300ms se ativado) */
  searchDebounceMs?: number
  /** Callback chamado quando o termo de busca debounced muda (para busca server-side) */
  onSearchChange?: (searchTerm: string) => void
  /** Mensagem customizada quando a lista está vazia */
  emptyMessage?: string
  /** Texto exibido durante busca/carregamento no placeholder ou estado de loading */
  loadingText?: string
  /** Classes CSS customizadas para o botão do trigger */
  triggerClassName?: string
  /** Atributo aria-live para acessibilidade */
  ariaLive?: 'off' | 'polite' | 'assertive'
  /** Opção extra injetada (ex: registro selecionado buscado por ID) caso não esteja nas options atuais */
  extraOption?: EntityComboboxOption | null
  /** Expand string opcional para consultas PocketBase (retrocompatível) */
  expand?: string
  /** Função customizada de filtro de itens (value = CommandItem value, search = termo digitado) */
  filter?: (value: string, search: string) => number
  /** Campo para exibição do valor selecionado no trigger */
  displayField?: string
  /** Campo para tooltip (atributo title) no valor selecionado (opcional, padrão undefined) */
  tooltipField?: string
}

export function EntityCombobox({
  options = [],
  value,
  onChange,
  placeholder,
  loading,
  disabled,
  ariaLabel,
  searchDebounceMs,
  onSearchChange,
  emptyMessage = 'Nenhum resultado encontrado.',
  loadingText = 'Carregando...',
  triggerClassName,
  ariaLive,
  extraOption,
  expand: _expand,
  filter,
  displayField,
  tooltipField,
}: EntityComboboxProps) {
  const [open, setOpen] = useState(false)
  const [searchVal, setSearchVal] = useState('')
  const [debouncedSearchVal, setDebouncedSearchVal] = useState('')

  const safeOptions = Array.isArray(options) ? [...options] : []
  if (extraOption && extraOption.id && !safeOptions.some((opt) => opt?.id === extraOption.id)) {
    safeOptions.unshift(extraOption)
  }
  const selectedOption = safeOptions.find((opt) => opt && opt.id === value)

  // Helpers para resolução de texto exibido e tooltip
  const getSelectedDisplayText = (opt: EntityComboboxOption): string => {
    if (displayField) {
      if (
        displayField in opt &&
        opt[displayField] !== undefined &&
        opt[displayField] !== null &&
        opt[displayField] !== ''
      ) {
        return String(opt[displayField])
      }
      if (displayField === 'sigla' && typeof opt.sigla === 'string' && opt.sigla) {
        return opt.sigla
      }
      if (displayField === 'nome' && typeof opt.nome === 'string' && opt.nome) {
        return opt.nome
      }
    }
    return opt.label || (typeof opt.nome === 'string' && opt.nome ? opt.nome : opt.id)
  }

  const getSelectedTooltipText = (opt: EntityComboboxOption): string | undefined => {
    if (tooltipField) {
      if (
        tooltipField in opt &&
        opt[tooltipField] !== undefined &&
        opt[tooltipField] !== null &&
        opt[tooltipField] !== ''
      ) {
        return String(opt[tooltipField])
      }
      if (tooltipField === 'nome' && typeof opt.nome === 'string' && opt.nome) {
        return opt.nome
      }
      if (tooltipField === 'sigla' && typeof opt.sigla === 'string' && opt.sigla) {
        return opt.sigla
      }
    }
    return undefined
  }

  const getOptionDropdownLabel = (opt: EntityComboboxOption): string => {
    // Quando displayField for "sigla" ou houver sigla e nome disponíveis
    const sigla = typeof opt.sigla === 'string' && opt.sigla ? opt.sigla : ''
    const nome = typeof opt.nome === 'string' && opt.nome ? opt.nome : ''
    if (sigla && nome) {
      return `${sigla} — ${nome}`
    }
    if (sigla) return sigla
    if (nome) return nome
    return opt.label || opt.id
  }

  // Debounce handler (300ms se searchDebounceMs > 0)
  React.useEffect(() => {
    const delay = searchDebounceMs && searchDebounceMs > 0 ? Math.max(300, searchDebounceMs) : 0
    if (delay === 0) {
      setDebouncedSearchVal(searchVal)
      if (onSearchChange) onSearchChange(searchVal)
      return
    }
    const timer = setTimeout(() => {
      setDebouncedSearchVal(searchVal)
      if (onSearchChange) onSearchChange(searchVal)
    }, delay)
    return () => clearTimeout(timer)
  }, [searchVal, searchDebounceMs, onSearchChange])

  // Resetar searchVal ao fechar
  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setSearchVal('')
      setDebouncedSearchVal('')
    }
  }

  // Filtragem de opções para busca no cliente (quando searchDebounceMs é usado sem onSearchChange)
  const isCustomClientDebounce =
    !onSearchChange && Boolean(searchDebounceMs && searchDebounceMs > 0)
  const displayOptions = React.useMemo(() => {
    if (!isCustomClientDebounce || !debouncedSearchVal.trim()) {
      return safeOptions
    }
    const searchTerms = debouncedSearchVal
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/\s+/)
      .filter(Boolean)

    return safeOptions.filter((opt) => {
      if (!opt) return false
      const labelNorm = (opt.label || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const searchNorm = (opt.searchText || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const subNorm = (opt.sublabel || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

      return searchTerms.every(
        (term) => labelNorm.includes(term) || searchNorm.includes(term) || subNorm.includes(term),
      )
    })
  }, [safeOptions, isCustomClientDebounce, debouncedSearchVal])

  return (
    <div className="relative w-full" aria-live={ariaLive}>
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel}
            disabled={disabled || loading}
            className={cn(
              'w-full justify-between min-h-[44px] font-normal text-left truncate focus-visible:ring-2 focus-visible:ring-offset-2',
              !selectedOption && 'text-muted-foreground',
              triggerClassName,
            )}
          >
            {loading ? (
              <span className="flex items-center gap-2 text-muted-foreground truncate">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>{loadingText}</span>
              </span>
            ) : (
              <span className="truncate text-stone-900 flex items-center">
                {selectedOption ? (
                  <>
                    {selectedOption.icon}
                    <span className="truncate" title={getSelectedTooltipText(selectedOption)}>
                      {getSelectedDisplayText(selectedOption)}
                    </span>
                  </>
                ) : (
                  placeholder
                )}
              </span>
            )}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={4}
          className="z-50 w-[var(--radix-popover-trigger-width)] min-w-[280px] max-h-[250px] p-0 shadow-lg border bg-popover text-popover-foreground overflow-hidden"
        >
          <Command shouldFilter={!onSearchChange && !isCustomClientDebounce} filter={filter}>
            <CommandInput
              placeholder="Buscar..."
              className="h-9"
              value={searchVal}
              onValueChange={setSearchVal}
            />
            <CommandList className="max-h-[200px] overflow-y-auto">
              {loading ? (
                <div className="py-6 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" /> {loadingText}
                </div>
              ) : (
                <>
                  {displayOptions.length === 0 ? (
                    <CommandEmpty>{emptyMessage}</CommandEmpty>
                  ) : (
                    <CommandGroup>
                      {displayOptions.map((opt) => {
                        if (!opt || !opt.id) return null
                        const isSelected = value === opt.id
                        return (
                          <CommandItem
                            key={opt.id}
                            value={opt.searchText || opt.label || opt.id}
                            onSelect={() => {
                              onChange(opt.id)
                              setOpen(false)
                            }}
                            className="group flex items-start gap-2 py-2 cursor-pointer"
                          >
                            <Check
                              className={cn(
                                'h-4 w-4 mt-0.5 shrink-0 text-primary group-data-[selected=true]:text-white',
                                isSelected ? 'opacity-100' : 'opacity-0',
                              )}
                            />
                            <div className="flex flex-col text-xs overflow-hidden">
                              <span className="font-semibold text-foreground group-data-[selected=true]:text-white truncate flex items-center">
                                {opt.icon}
                                <span className="truncate">{getOptionDropdownLabel(opt)}</span>
                              </span>
                              {opt.sublabel &&
                                !((opt.sigla && opt.nome) || displayField === 'sigla') && (
                                  <span className="text-muted-foreground group-data-[selected=true]:text-white/85 text-[11px] leading-relaxed truncate">
                                    {opt.sublabel}
                                  </span>
                                )}
                            </div>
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
    </div>
  )
}
