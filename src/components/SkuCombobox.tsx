import React, { useState, useMemo } from 'react'
import { Check, ChevronsUpDown, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { cn } from '@/lib/utils'
import type { SkuOptionItem } from '@/services/vinculacaoInsumos'

interface SkuComboboxProps {
  skus: SkuOptionItem[]
  value?: string
  onChange: (itemId: string) => void
  disabled?: boolean
  placeholder?: string
  className?: string
}

export const SkuCombobox: React.FC<SkuComboboxProps> = ({
  skus,
  value,
  onChange,
  disabled = false,
  placeholder = 'Selecionar item...',
  className,
}) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const selectedSku = useMemo(() => {
    return skus.find((s) => s.id === value)
  }, [skus, value])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return skus.slice(0, 50)
    return skus
      .filter((s) => {
        const itemMatch = s.item.toLowerCase().includes(q)
        const codMatch = String(s.codigo).toLowerCase().includes(q)
        const grupoMatch = s.grupo.toLowerCase().includes(q)
        return itemMatch || codMatch || grupoMatch
      })
      .slice(0, 50)
  }, [skus, query])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          disabled={disabled}
          className={cn(
            'w-full justify-between text-left font-normal h-9 text-xs',
            !selectedSku && 'text-muted-foreground',
            className,
          )}
        >
          <span className="truncate flex items-center gap-1.5">
            {selectedSku ? (
              <span className="truncate flex items-center gap-1.5">
                <span className="font-medium text-foreground">{selectedSku.item}</span>
                <span
                  className={cn(
                    'text-[10px] px-1.5 py-0.2 rounded font-semibold shrink-0 uppercase tracking-wide',
                    selectedSku.tipo === 'produto'
                      ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                      : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
                  )}
                >
                  {selectedSku.tipo === 'produto' ? 'Revenda' : 'Insumo'}
                </span>
                <span className="text-muted-foreground ml-0.5">
                  — {selectedSku.codigo} · {selectedSku.grupo || 'Sem grupo'}
                </span>
              </span>
            ) : (
              placeholder
            )}
          </span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-[380px] p-0 z-50 shadow-lg border bg-popover text-popover-foreground"
      >
        <Command shouldFilter={false}>
          <div className="flex items-center border-b px-2.5">
            <Search className="mr-2 h-3.5 w-3.5 shrink-0 opacity-50" />
            <CommandInput
              placeholder="Buscar por item, código ou grupo..."
              value={query}
              onValueChange={setQuery}
              className="h-9 text-xs"
            />
          </div>
          <CommandList className="max-h-[260px] overflow-y-auto">
            {filtered.length === 0 ? (
              <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                Nenhum item encontrado.
              </CommandEmpty>
            ) : (
              <CommandGroup>
                {filtered.map((sku) => {
                  const isSelected = sku.id === value
                  const isRevenda = sku.tipo === 'produto'
                  return (
                    <CommandItem
                      key={sku.id}
                      value={`${sku.item} ${sku.codigo} ${sku.grupo} ${isRevenda ? 'Revenda' : 'Insumo'}`}
                      onSelect={() => {
                        onChange(sku.id)
                        setOpen(false)
                        setQuery('')
                      }}
                      className="flex items-center justify-between text-xs py-2 px-2.5 cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <Check
                          className={cn(
                            'h-3.5 w-3.5 shrink-0 text-primary',
                            isSelected ? 'opacity-100' : 'opacity-0',
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-foreground truncate">{sku.item}</span>
                            <span
                              className={cn(
                                'text-[10px] px-1.5 py-0.2 rounded font-semibold shrink-0 uppercase tracking-wide',
                                isRevenda
                                  ? 'bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800',
                              )}
                            >
                              {isRevenda ? 'Revenda' : 'Insumo'}
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground block truncate">
                            código {sku.codigo} · {sku.grupo || 'Sem grupo'}
                          </span>
                        </div>
                      </div>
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
}
