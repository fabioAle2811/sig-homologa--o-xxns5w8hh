import React, { useState, useRef, useMemo } from 'react'
import { X, Check } from 'lucide-react'
import { Popover, PopoverContent, PopoverAnchor } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

export interface PlanoContaOption {
  value: string
  label: string
  category: string
}

export const PLANOS_CONTAS_OPTIONS: PlanoContaOption[] = [
  { value: '13º Salário (A Pagar)', label: '13º Salário', category: '(A Pagar)' },
  { value: 'Adicional Noturno (A Pagar)', label: 'Adicional Noturno', category: '(A Pagar)' },
  {
    value: 'Adicional Periculosidade (A Pagar)',
    label: 'Adicional Periculosidade',
    category: '(A Pagar)',
  },
  { value: 'Agência (A Pagar)', label: 'Agência', category: '(A Pagar)' },
  { value: 'Água (A Pagar)', label: 'Água', category: '(A Pagar)' },
  {
    value: 'Ajustes a Crédito de Cartão (A Receber)',
    label: 'Ajustes a Crédito de Cartão',
    category: '(A Receber)',
  },
  {
    value: 'Ajustes a Débito de Cartão (A Pagar)',
    label: 'Ajustes a Débito de Cartão',
    category: '(A Pagar)',
  },
  { value: 'Pró-labore', label: 'Pró-labore', category: '(A Pagar)' },
  { value: 'Salários', label: 'Salários', category: '(A Pagar)' },
  {
    value: 'Vale Refeição / V. Alimentação',
    label: 'Vale Refeição / V. Alimentação',
    category: '(A Pagar)',
  },
  { value: 'Expediente', label: 'Expediente', category: '(A Pagar)' },
  { value: 'Limpeza', label: 'Limpeza', category: '(A Pagar)' },
  { value: 'Utilidades', label: 'Utilidades', category: '(A Pagar)' },
  {
    value: 'Contábil/Antivírus/Dropbox/Outras Licenças',
    label: 'Contábil/Antivírus/Dropbox/Outras Licenças',
    category: '(A Pagar)',
  },
  { value: 'Imobilizado', label: 'Imobilizado', category: '(A Pagar)' },
  { value: 'Sócios', label: 'Sócios', category: '(A Pagar)' },
  { value: 'Bebidas', label: 'Bebidas', category: '(A Pagar)' },
  { value: 'Insumos', label: 'Insumos', category: '(A Pagar)' },
  { value: 'Matéria Prima', label: 'Matéria Prima', category: '(A Pagar)' },
  { value: 'Transitória a Pagar', label: 'Transitória a Pagar', category: '(A Pagar)' },
]

function normalizeStr(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

/** Helper to get display label and category for any value string */
export function getPlanoContaDetails(val: string): { label: string; category?: string } {
  const match = PLANOS_CONTAS_OPTIONS.find(
    (o) =>
      o.value === val ||
      o.label === val ||
      normalizeStr(o.value) === normalizeStr(val) ||
      normalizeStr(o.label) === normalizeStr(val),
  )
  if (match) {
    return { label: match.label, category: match.category }
  }
  return { label: val }
}

interface PlanoContasMultiSelectProps {
  value: string[]
  onChange: (value: string[]) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}

export function PlanoContasMultiSelect({
  value = [],
  onChange,
  disabled = false,
  placeholder = 'Selecione ou busque um plano de contas...',
  className,
}: PlanoContasMultiSelectProps) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  // Filter out already selected options, then filter based on search query
  const availableOptions = useMemo(() => {
    return PLANOS_CONTAS_OPTIONS.filter((opt) => {
      const isSelected = value.some((v) => {
        const details = getPlanoContaDetails(v)
        return (
          v === opt.value ||
          v === opt.label ||
          normalizeStr(v) === normalizeStr(opt.value) ||
          normalizeStr(v) === normalizeStr(opt.label) ||
          details.label === opt.label ||
          normalizeStr(details.label) === normalizeStr(opt.label)
        )
      })
      return !isSelected
    })
  }, [value])

  const filteredOptions = useMemo(() => {
    if (!search.trim()) return availableOptions
    const q = normalizeStr(search.trim())
    return availableOptions.filter(
      (opt) =>
        normalizeStr(opt.label).includes(q) ||
        normalizeStr(opt.value).includes(q) ||
        normalizeStr(opt.category).includes(q),
    )
  }, [search, availableOptions])

  const handleSelect = (optionValue: string) => {
    if (disabled) return
    const details = getPlanoContaDetails(optionValue)
    // Check if already selected (by value or label match)
    const exists = value.some(
      (v) =>
        v === optionValue || v === details.label || getPlanoContaDetails(v).label === details.label,
    )

    if (exists) {
      onChange(
        value.filter(
          (v) =>
            v !== optionValue &&
            v !== details.label &&
            getPlanoContaDetails(v).label !== details.label,
        ),
      )
    } else {
      onChange([...value, optionValue])
    }
    setSearch('')
    inputRef.current?.focus()
  }

  const handleRemove = (e: React.MouseEvent, itemToRemove: string) => {
    e.stopPropagation()
    if (disabled) return
    const details = getPlanoContaDetails(itemToRemove)
    onChange(
      value.filter(
        (v) =>
          v !== itemToRemove &&
          v !== details.label &&
          getPlanoContaDetails(v).label !== details.label,
      ),
    )
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !search && value.length > 0) {
      onChange(value.slice(0, -1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (search.trim()) {
        const exactMatch = filteredOptions.find(
          (o) =>
            normalizeStr(o.label) === normalizeStr(search.trim()) ||
            normalizeStr(o.value) === normalizeStr(search.trim()),
        )
        if (exactMatch) {
          handleSelect(exactMatch.value)
        } else {
          // Custom value entered
          const customVal = search.trim()
          if (!value.includes(customVal)) {
            onChange([...value, customVal])
          }
        }
        setSearch('')
      }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div
          onClick={() => {
            if (!disabled) {
              setOpen(true)
              inputRef.current?.focus()
            }
          }}
          className={cn(
            'min-h-[42px] w-full rounded-lg border border-border bg-card p-2 text-sm transition-colors cursor-text',
            'focus-within:border-[hsl(152_62%_38%)] focus-within:ring-2 focus-within:ring-[hsl(152_62%_38%_/_0.15)]',
            disabled && 'opacity-50 cursor-not-allowed bg-muted/30',
            className,
          )}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {value.map((item) => {
              const details = getPlanoContaDetails(item)
              return (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded border border-border/80 bg-[hsl(0_0%_92%)] dark:bg-secondary/80 px-2 py-1 text-[0.8rem] font-normal text-foreground leading-none transition-colors"
                >
                  <span>{details.label}</span>
                  {!disabled && (
                    <button
                      type="button"
                      onClick={(e) => handleRemove(e, item)}
                      className="ml-0.5 rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground focus:outline-none"
                    >
                      <X className="h-3 w-3" />
                      <span className="sr-only">Remover {details.label}</span>
                    </button>
                  )}
                </span>
              )
            })}

            <input
              ref={inputRef}
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                if (!open) setOpen(true)
              }}
              onFocus={() => setOpen(true)}
              onKeyDown={handleKeyDown}
              placeholder={value.length === 0 ? placeholder : ''}
              disabled={disabled}
              className="flex-1 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground min-w-[120px]"
            />
          </div>
        </div>
      </PopoverAnchor>

      <PopoverContent
        align="start"
        className="w-[var(--radix-popover-trigger-width)] p-0 shadow-lg border border-border rounded-lg bg-popover z-[100]"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div className="max-h-[240px] overflow-y-auto py-1 divide-y divide-border/20">
          {filteredOptions.length === 0 ? (
            <div className="px-3 py-2.5 text-xs text-muted-foreground text-center">
              Nenhum plano de contas encontrado.
              {search.trim() && (
                <p className="mt-1 font-medium text-foreground">
                  Pressione Enter para adicionar "{search.trim()}"
                </p>
              )}
            </div>
          ) : (
            filteredOptions.map((opt) => {
              return (
                <div
                  key={opt.value}
                  onClick={() => handleSelect(opt.value)}
                  className="flex items-center justify-between px-3 py-2 text-sm cursor-pointer transition-colors hover:bg-accent/40"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate text-foreground/90">{opt.label}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-muted-foreground italic font-normal">
                      {opt.category}
                    </span>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
