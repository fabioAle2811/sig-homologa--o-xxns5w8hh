import React, { useState, useMemo } from 'react'
import { X, ChevronDown, Loader2 } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/utils'

export type MultiSelectOption = string | { value: string; label: string }

export interface MultiSelectFilterProps {
  label: string
  options: MultiSelectOption[]
  value: string[]
  onChange: (value: string[]) => void
  placeholder?: string
  required?: boolean
  disabled?: boolean
  loading?: boolean
  className?: string
  'aria-label'?: string
}

function normalizeStr(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export function MultiSelectFilter({
  label,
  options = [],
  value = [],
  onChange,
  placeholder,
  required = false,
  disabled = false,
  loading = false,
  className,
  'aria-label': ariaLabel,
}: MultiSelectFilterProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const safePlaceholder = placeholder || `Todos(as)`

  const normalizedOptions = useMemo<{ value: string; label: string }[]>(() => {
    return options.map((opt) => (typeof opt === 'string' ? { value: opt, label: opt } : opt))
  }, [options])

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return normalizedOptions
    const q = normalizeStr(search.trim())
    return normalizedOptions.filter(
      (opt) => normalizeStr(opt.label).includes(q) || normalizeStr(opt.value).includes(q),
    )
  }, [normalizedOptions, search])

  const handleToggle = (opt: string) => {
    if (disabled) return
    const isSelected = value.includes(opt)
    if (isSelected) {
      if (required && value.length <= 1) {
        // Prevent clearing the last selected item when required
        return
      }
      onChange(value.filter((v) => v !== opt))
    } else {
      onChange([...value, opt])
    }
  }

  const handleRemove = (e: React.MouseEvent, opt: string) => {
    e.stopPropagation()
    if (disabled) return
    if (required && value.length <= 1) {
      return
    }
    onChange(value.filter((v) => v !== opt))
  }

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (disabled) return
    if (required) {
      // If required, clear action is not permitted or keeps the first item
      return
    }
    onChange([])
  }

  // Label display when collapsed or as summary
  const displayText = useMemo(() => {
    if (value.length === 0) {
      return safePlaceholder
    }
    if (value.length === 1) {
      const match = normalizedOptions.find((o) => o.value === value[0])
      return match ? match.label : value[0]
    }
    return `${value.length} selecionados`
  }, [value, safePlaceholder, normalizedOptions])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled || loading}
          aria-label={ariaLabel || label}
          aria-expanded={open}
          className={cn(
            'flex h-8 min-h-[44px] sm:min-h-[32px] w-full items-center justify-between rounded-md border border-input bg-background px-2.5 py-1 text-xs ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 text-left transition-colors',
            className,
          )}
        >
          <div className="flex items-center gap-1.5 overflow-hidden flex-1 min-w-0 mr-1">
            {loading ? (
              <span className="flex items-center gap-1.5 text-muted-foreground italic truncate">
                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                Carregando...
              </span>
            ) : value.length === 0 ? (
              <span className="text-muted-foreground truncate">{safePlaceholder}</span>
            ) : (
              <span className="truncate font-normal text-foreground">{displayText}</span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 text-muted-foreground">
            {!required && value.length > 0 && !disabled && !loading && (
              <span
                role="button"
                tabIndex={0}
                onClick={handleClear}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    e.stopPropagation()
                    onChange([])
                  }
                }}
                className="rounded-full p-0.5 hover:bg-muted hover:text-foreground cursor-pointer focus:outline-none"
                title="Limpar seleção"
                aria-label={`Limpar seleção de ${label}`}
              >
                <X className="h-3 w-3" />
              </span>
            )}
            <ChevronDown className="h-3.5 w-3.5 opacity-60" />
          </div>
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="start"
        className="w-[220px] p-2 shadow-lg border border-border rounded-lg bg-popover z-[100]"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {/* Selected tags */}
        {value.length > 0 && (
          <div className="mb-2 pb-2 border-b border-border/60">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Selecionados ({value.length})
              </span>
              {!required && (
                <button
                  type="button"
                  onClick={handleClear}
                  className="text-[10px] text-muted-foreground hover:text-destructive underline transition-colors"
                >
                  Limpar
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1 max-h-[80px] overflow-y-auto py-0.5">
              {value.map((item) => {
                const canRemove = !required || value.length > 1
                return (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1 rounded border border-border/80 bg-muted/60 px-1.5 py-0.5 text-[11px] text-foreground leading-none"
                  >
                    <span className="truncate max-w-[120px]">
                      {normalizedOptions.find((o) => o.value === item)?.label || item}
                    </span>
                    {canRemove && (
                      <button
                        type="button"
                        onClick={(e) => handleRemove(e, item)}
                        className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none"
                        aria-label={`Remover ${normalizedOptions.find((o) => o.value === item)?.label || item}`}
                      >
                        <X className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </span>
                )
              })}
            </div>
          </div>
        )}

        {/* Search input if more than 5 options */}
        {options.length > 5 && (
          <div className="mb-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar..."
              className="w-full rounded border border-border bg-background px-2 py-1 text-xs outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </div>
        )}

        {/* Options list */}
        <div className="max-h-[200px] overflow-y-auto space-y-1">
          {filteredOptions.length === 0 ? (
            <div className="px-2 py-3 text-xs text-muted-foreground text-center">
              Nenhuma opção encontrada
            </div>
          ) : (
            filteredOptions.map((opt) => {
              const isChecked = value.includes(opt.value)
              return (
                <div
                  key={opt.value}
                  onClick={() => handleToggle(opt.value)}
                  className={cn(
                    'flex items-center gap-2 px-2 py-1.5 rounded-md text-xs cursor-pointer select-none transition-colors',
                    isChecked
                      ? 'bg-primary/10 text-primary font-medium'
                      : 'hover:bg-muted text-foreground',
                  )}
                >
                  <Checkbox
                    checked={isChecked}
                    disabled={disabled || loading}
                    className="pointer-events-none"
                    aria-hidden="true"
                    onCheckedChange={() => handleToggle(opt.value)}
                  />
                  <span className="truncate text-foreground/90 flex-1">{opt.label}</span>
                </div>
              )
            })
          )}{' '}
        </div>
      </PopoverContent>
    </Popover>
  )
}
