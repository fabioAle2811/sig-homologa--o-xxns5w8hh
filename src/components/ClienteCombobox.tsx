import React, { useState, useMemo, useCallback } from 'react'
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
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { normalizarNomeCliente } from '@/services/clientesAlias'

export interface ClienteComboboxOption {
  id: string
  nome: string
  origem_crm?: string
  observacao?: string
  cnpj?: string
  sublabel?: string
  ativo?: boolean
}

export interface ClienteComboboxProps {
  id?: string
  value: string
  onChange: (id: string) => void
  options: ClienteComboboxOption[]
  loading?: boolean
  disabled?: boolean
  placeholder?: string
  ariaLabel: string
  className?: string
  emptyMessage?: string
  /** Callback opcional quando o usuário digita na busca (para busca dinâmica remota se necessário) */
  onSearchChange?: (searchTerm: string) => void
}

/**
 * Normaliza um texto para busca:
 * Converte para minúsculas, remove acentos (NFKD) e pontuações irrelevantes.
 */
function normalizeSearch(text: string): string {
  return (text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

export const ClienteCombobox: React.FC<ClienteComboboxProps> = ({
  id,
  value,
  onChange,
  options = [],
  loading = false,
  disabled = false,
  placeholder = 'Selecione um cliente...',
  ariaLabel,
  className,
  emptyMessage = 'Nenhum cliente encontrado.',
  onSearchChange,
}) => {
  const [open, setOpen] = useState(false)
  const [searchVal, setSearchVal] = useState('')

  const selectedOption = useMemo(() => options.find((opt) => opt.id === value), [options, value])

  const handleSearchChange = useCallback(
    (val: string) => {
      setSearchVal(val)
      if (onSearchChange) {
        onSearchChange(val)
      }
    },
    [onSearchChange],
  )

  // Filtragem local inteligente:
  // - Case e acento-insensíveis (usando normalização do sistema)
  // - Permite múltiplos tokens digitados (ex: "luiz henrique" encontra "Luiz Henrique Gonçalves da Silva")
  const filteredOptions = useMemo(() => {
    const rawSearch = searchVal.trim()
    if (!rawSearch) {
      return options
    }

    const searchTokens = normalizeSearch(rawSearch).split(/\s+/).filter(Boolean)
    const normSys = normalizarNomeCliente(rawSearch)

    return options.filter((opt) => {
      const nomeNorm = normalizeSearch(opt.nome)
      const nomeSys = normalizarNomeCliente(opt.nome)
      const crmNorm = normalizeSearch(opt.origem_crm || '')
      const obsNorm = normalizeSearch(opt.observacao || '')
      const cnpjTextField = (opt.cnpj || '').replace(/\D/g, '')

      // Match se todos os tokens digitados estiverem contidos no nome ou metadados
      const matchesTokens = searchTokens.every(
        (t) =>
          nomeNorm.includes(t) ||
          nomeSys.includes(t) ||
          crmNorm.includes(t) ||
          obsNorm.includes(t) ||
          cnpjTextField.includes(t),
      )

      return matchesTokens || nomeSys.includes(normSys)
    })
  }, [options, searchVal])

  const handleSelect = (optId: string) => {
    onChange(optId)
    setOpen(false)
    setSearchVal('')
  }

  return (
    <div className="relative w-full">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-label={ariaLabel}
            disabled={disabled || loading}
            className={cn(
              'w-full justify-between min-h-[40px] px-3 font-normal text-left truncate focus-visible:ring-2 focus-visible:ring-offset-2 bg-background border-input',
              !selectedOption && 'text-muted-foreground',
              className,
            )}
          >
            {loading ? (
              <span className="flex items-center gap-2 text-muted-foreground truncate text-sm">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                <span>Carregando clientes...</span>
              </span>
            ) : selectedOption ? (
              <span className="truncate text-foreground text-sm flex items-center gap-2">
                <span className="truncate font-medium">{selectedOption.nome}</span>
                {selectedOption.origem_crm && (
                  <Badge
                    variant="outline"
                    className="shrink-0 text-[10px] font-normal px-1.5 py-0 border-[#2e6073]/30 text-[#2e6073] bg-[#2e6073]/5"
                  >
                    {selectedOption.origem_crm}
                  </Badge>
                )}
                {selectedOption.ativo === false && (
                  <span className="shrink-0 text-xs text-muted-foreground italic">(inativo)</span>
                )}
              </span>
            ) : (
              <span className="text-muted-foreground text-sm truncate">{placeholder}</span>
            )}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side="bottom"
          align="start"
          sideOffset={4}
          className="z-50 w-[var(--radix-popover-trigger-width)] min-w-[320px] sm:min-w-[420px] p-0 shadow-lg border border-border bg-popover text-popover-foreground rounded-lg overflow-hidden"
        >
          {/* shouldFilter={false} pois já fazemos o filtro inteligente acima com múltiplos tokens e normalização de acentos */}
          <Command shouldFilter={false}>
            <CommandInput
              placeholder="Digite o nome para filtrar em tempo real..."
              className="h-10 text-sm"
              value={searchVal}
              onValueChange={handleSearchChange}
              autoFocus
            />
            <CommandList className="max-h-64 overflow-y-auto p-1">
              {loading ? (
                <div className="py-6 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[#2e6073]" /> Carregando opções...
                </div>
              ) : filteredOptions.length === 0 ? (
                <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">
                  {emptyMessage}
                </CommandEmpty>
              ) : (
                <CommandGroup>
                  {filteredOptions.map((opt) => {
                    const isSelected = value === opt.id
                    return (
                      <CommandItem
                        key={opt.id}
                        value={opt.id}
                        onSelect={() => handleSelect(opt.id)}
                        className={cn(
                          'flex items-center justify-between py-2 px-2.5 rounded-sm cursor-pointer text-xs transition-colors',
                          isSelected ? 'bg-accent/80 font-medium' : 'hover:bg-muted',
                        )}
                      >
                        <div className="flex flex-col min-w-0 pr-2">
                          <div className="flex items-center gap-2 truncate">
                            <span className="truncate text-foreground font-medium text-xs">
                              {opt.nome}
                            </span>
                            {opt.origem_crm && (
                              <Badge
                                variant="outline"
                                className="text-[10px] shrink-0 font-normal px-1 py-0 border-[#2e6073]/30 text-[#2e6073] bg-[#2e6073]/5"
                              >
                                {opt.origem_crm}
                              </Badge>
                            )}
                            {opt.ativo === false && (
                              <span className="text-[10px] text-muted-foreground italic shrink-0">
                                (inativo)
                              </span>
                            )}
                          </div>
                          {(opt.observacao || opt.sublabel || opt.cnpj) && (
                            <span className="text-[11px] text-muted-foreground truncate mt-0.5">
                              {opt.observacao || opt.sublabel}
                              {opt.cnpj ? ` • CNPJ: ${opt.cnpj}` : ''}
                            </span>
                          )}
                        </div>
                        <Check
                          className={cn(
                            'h-4 w-4 shrink-0 text-primary transition-opacity',
                            isSelected ? 'opacity-100' : 'opacity-0',
                          )}
                        />
                      </CommandItem>
                    )
                  })}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  )
}

export default ClienteCombobox
