import React, { useState, useRef, useEffect, useId, useMemo, useCallback } from 'react'
import { Loader2, ChevronDown, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ModalComboboxOption {
  id: string
  nome: string
  ativo?: boolean
}

export interface ModalComboboxProps {
  id?: string
  value: string
  onChange: (val: string) => void
  options: ModalComboboxOption[]
  loading?: boolean
  disabled?: boolean
  placeholder?: string
  ariaLabel: string
  className?: string
  /**
   * Mensagem quando a lista de opções cadastradas estiver vazia.
   * Default: "Nenhuma opção cadastrada em /cadastros"
   */
  emptyCadastrosMessage?: string
}

export function ModalCombobox({
  id,
  value,
  onChange,
  options,
  loading = false,
  disabled = false,
  placeholder = 'Selecione ou digite...',
  ariaLabel,
  className,
  emptyCadastrosMessage = 'Nenhuma opção cadastrada em /cadastros',
}: ModalComboboxProps) {
  const generatedId = useId()
  const inputId = id || generatedId
  const listboxId = `${inputId}-listbox`

  const [isOpen, setIsOpen] = useState(false)
  const [highlightedIndex, setHighlightedIndex] = useState(-1)
  const [searchQuery, setSearchQuery] = useState('')
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listboxRef = useRef<HTMLUListElement | null>(null)

  // Lista base incluindo a opção atual como inativa se ela não estiver presente na lista de opções
  const baseOptions = useMemo(() => {
    const trimmedVal = (value || '').trim()
    if (!trimmedVal) return options
    const exists = options.some((opt) => opt.nome.trim().toLowerCase() === trimmedVal.toLowerCase())
    if (exists) return options
    return [
      ...options,
      {
        id: `inativo-${trimmedVal}`,
        nome: trimmedVal,
        ativo: false,
      },
    ]
  }, [options, value])

  // Filtragem local conforme digitação (searchQuery separada do valor do campo)
  const filteredOptions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    if (!query) {
      return baseOptions
    }
    return baseOptions.filter((opt) => opt.nome.toLowerCase().includes(query))
  }, [baseOptions, searchQuery])

  // Ajustar highlight quando as opções filtradas mudam
  useEffect(() => {
    if (filteredOptions.length === 0) {
      setHighlightedIndex(-1)
    } else {
      // Tentar marcar a opção que tem match exato com value
      const matchIdx = filteredOptions.findIndex(
        (o) => o.nome.trim().toLowerCase() === (value || '').trim().toLowerCase(),
      )
      setHighlightedIndex(matchIdx >= 0 ? matchIdx : 0)
    }
  }, [filteredOptions, value])

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
        setSearchQuery('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  // Scroll automático do item em foco no dropdown
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listboxRef.current) return
    const activeEl = listboxRef.current.children[highlightedIndex] as HTMLElement | undefined
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIndex, isOpen])

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setSearchQuery(val)
    onChange(val)
    if (!isOpen) {
      setIsOpen(true)
    }
  }

  const handleInputFocus = () => {
    if (!disabled && !loading) {
      setSearchQuery('')
      setIsOpen(true)
    }
  }

  const handleSelectOption = useCallback(
    (optNome: string) => {
      onChange(optNome)
      setSearchQuery('')
      setIsOpen(false)
      inputRef.current?.focus()
    },
    [onChange],
  )

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || loading) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        return
      }
      if (filteredOptions.length === 0) return
      setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length)
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        return
      }
      if (filteredOptions.length === 0) return
      setHighlightedIndex((prev) => (prev <= 0 ? filteredOptions.length - 1 : prev - 1))
      return
    }

    if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        e.preventDefault()
        const selected = filteredOptions[highlightedIndex]
        if (selected) {
          handleSelectOption(selected.nome)
        }
      }
      return
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault()
        e.stopPropagation()
        setIsOpen(false)
        setSearchQuery('')
      }
      return
    }

    if (e.key === 'Tab') {
      setIsOpen(false)
      setSearchQuery('')
    }
  }

  const handleToggleDropdown = () => {
    if (!disabled && !loading) {
      setIsOpen((prev) => {
        const next = !prev
        if (next) {
          setSearchQuery('')
        }
        return next
      })
      inputRef.current?.focus()
    }
  }

  const isGloballyEmpty = baseOptions.length === 0

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative">
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-autocomplete="list"
          aria-controls={listboxId}
          aria-label={ariaLabel}
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 && filteredOptions[highlightedIndex]
              ? `${inputId}-opt-${highlightedIndex}`
              : undefined
          }
          placeholder={placeholder}
          value={value}
          onChange={handleInputChange}
          onFocus={handleInputFocus}
          onKeyDown={handleKeyDown}
          disabled={disabled || loading}
          className={cn(
            'flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 pr-9 min-h-[44px] sm:min-h-[38px] transition-colors',
            className,
          )}
        />
        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-muted-foreground">
          {loading ? (
            <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
          ) : (
            <button
              type="button"
              tabIndex={-1}
              aria-label={`Abrir opções de ${ariaLabel}`}
              className="pointer-events-auto p-1 text-muted-foreground hover:text-foreground focus:outline-hidden"
              onClick={handleToggleDropdown}
            >
              <ChevronDown
                className={cn('w-4 h-4 transition-transform duration-150', isOpen && 'rotate-180')}
              />
            </button>
          )}
        </div>
      </div>

      {isOpen && !disabled && !loading && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-md border border-border bg-popover text-popover-foreground shadow-md animate-in fade-in-50 zoom-in-95 duration-150">
          <ul
            id={listboxId}
            ref={listboxRef}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-56 overflow-y-auto p-1 text-sm focus:outline-hidden"
          >
            {isGloballyEmpty ? (
              <li
                role="status"
                aria-live="polite"
                className="py-3 px-3 text-xs text-muted-foreground text-center"
              >
                {emptyCadastrosMessage}
              </li>
            ) : filteredOptions.length === 0 ? (
              <li
                role="status"
                aria-live="polite"
                className="py-3 px-3 text-xs text-muted-foreground text-center"
              >
                Nenhuma opção encontrada para &ldquo;{searchQuery || value}&rdquo;. Você pode manter
                o texto digitado.
              </li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected =
                  opt.nome.trim().toLowerCase() === (value || '').trim().toLowerCase()
                const isHighlighted = idx === highlightedIndex
                return (
                  <li
                    key={opt.id || `${opt.nome}-${idx}`}
                    id={`${inputId}-opt-${idx}`}
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      // Impede perda de foco imediata do input antes da seleção
                      e.preventDefault()
                      handleSelectOption(opt.nome)
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={cn(
                      'relative flex items-center justify-between min-h-[38px] sm:min-h-[34px] px-2.5 py-1.5 rounded-sm cursor-pointer select-none text-xs transition-colors',
                      isHighlighted ? 'bg-accent text-accent-foreground' : 'text-foreground',
                      isSelected && 'font-medium',
                    )}
                  >
                    <span className="truncate pr-2">
                      {opt.nome}
                      {opt.ativo === false && (
                        <span className="ml-1.5 text-[11px] text-muted-foreground font-normal">
                          (inativo)
                        </span>
                      )}
                    </span>
                    {isSelected && (
                      <Check className="w-3.5 h-3.5 shrink-0 text-primary" aria-hidden="true" />
                    )}
                  </li>
                )
              })
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
