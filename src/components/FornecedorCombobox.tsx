import React, { useState, useEffect, useRef, useCallback, useId } from 'react'
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react'
import pb from '@/lib/pocketbase/client'
import { cn } from '@/lib/utils'

export interface FornecedorOption {
  id: string
  nome: string
  codigo_externo?: string
  cnpj?: string
}

export interface FornecedorComboboxProps {
  id?: string
  value?: string | null
  onChange: (id: string) => void
  placeholder?: string
  disabled?: boolean
  required?: boolean
  className?: string
  error?: boolean
  'aria-label'?: string
}

const PAGE_SIZE = 20

export function FornecedorCombobox({
  id,
  value,
  onChange,
  placeholder = 'Selecione ou busque o fornecedor...',
  disabled = false,
  required = false,
  className,
  error = false,
  'aria-label': ariaLabel = 'Fornecedor',
}: FornecedorComboboxProps) {
  const generatedId = useId()
  const inputId = id || generatedId
  const listboxId = `${inputId}-listbox`

  const [isOpen, setIsOpen] = useState<boolean>(false)
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [debouncedQuery, setDebouncedQuery] = useState<string>('')
  const [items, setItems] = useState<FornecedorOption[]>([])
  const [page, setPage] = useState<number>(1)
  const [hasMore, setHasMore] = useState<boolean>(false)
  const [loading, setLoading] = useState<boolean>(false)
  const [loadingMore, setLoadingMore] = useState<boolean>(false)
  const [selectedFornecedor, setSelectedFornecedor] = useState<FornecedorOption | null>(null)
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1)

  const containerRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listboxRef = useRef<HTMLDivElement | null>(null)

  // Debounce search query em 300ms
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery)
    }, 300)
    return () => clearTimeout(timer)
  }, [searchQuery])

  // Preservar o valor selecionado ao reabrir / carregar registro inicial
  useEffect(() => {
    let active = true

    if (!value) {
      setSelectedFornecedor(null)
      return
    }

    // Se já temos nos items carregados, reutilizar
    const match = items.find((it) => it.id === value)
    if (match) {
      setSelectedFornecedor(match)
      return
    }

    // Caso contrário, buscar pontualmente para exibir nome e código
    async function loadSelected() {
      try {
        const record = await pb.collection('fornecedores').getOne<FornecedorOption>(value!, {
          fields: 'id,nome,codigo_externo,cnpj',
          requestKey: null,
        })
        if (active && record) {
          setSelectedFornecedor(record)
        }
      } catch (err) {
        console.warn(
          '[FornecedorCombobox] Não foi possível carregar o fornecedor selecionado:',
          err,
        )
      }
    }

    loadSelected()
    return () => {
      active = false
    }
  }, [value, items])

  // Função para montar a query de filtro
  const buildFilter = useCallback((query: string) => {
    const trimmed = query.trim()
    const base = 'ativo = true'
    if (!trimmed) return base
    const escaped = trimmed.replace(/["\\]/g, '\\$&')
    return `${base} && (nome ~ "${escaped}" || codigo_externo ~ "${escaped}")`
  }, [])

  // Buscar primeira página ao abrir ou ao alterar o texto de busca (debounced)
  useEffect(() => {
    if (!isOpen) return

    let active = true
    setLoading(true)

    async function fetchFirstPage() {
      try {
        const filterStr = buildFilter(debouncedQuery)
        const res = await pb.collection('fornecedores').getList<FornecedorOption>(1, PAGE_SIZE, {
          filter: filterStr,
          sort: 'nome',
          fields: 'id,nome,codigo_externo,cnpj',
          requestKey: null,
        })

        if (!active) return

        let list = res.items || []
        // Se temos um fornecedor selecionado que não retornou na busca vazia, inclui no topo
        if (
          !debouncedQuery.trim() &&
          selectedFornecedor &&
          !list.some((it) => it.id === selectedFornecedor.id)
        ) {
          list = [selectedFornecedor, ...list]
        }

        setItems(list)
        setPage(1)
        setHasMore(res.page < res.totalPages)
        setHighlightedIndex(list.length > 0 ? 0 : -1)
      } catch (err) {
        if (active) {
          console.error('[FornecedorCombobox] Erro ao buscar fornecedores:', err)
          setItems([])
          setHasMore(false)
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    fetchFirstPage()

    return () => {
      active = false
    }
  }, [isOpen, debouncedQuery, buildFilter, selectedFornecedor])

  // Paginacao conforme o usuario rola a lista
  const handleLoadMore = useCallback(async () => {
    if (loading || loadingMore || !hasMore) return
    setLoadingMore(true)
    const nextPage = page + 1

    try {
      const filterStr = buildFilter(debouncedQuery)
      const res = await pb
        .collection('fornecedores')
        .getList<FornecedorOption>(nextPage, PAGE_SIZE, {
          filter: filterStr,
          sort: 'nome',
          fields: 'id,nome,codigo_externo,cnpj',
          requestKey: null,
        })

      setItems((prev) => {
        const existingIds = new Set(prev.map((i) => i.id))
        const newOnes = (res.items || []).filter((i) => !existingIds.has(i.id))
        return [...prev, ...newOnes]
      })
      setPage(nextPage)
      setHasMore(res.page < res.totalPages)
    } catch (err) {
      console.error('[FornecedorCombobox] Erro ao carregar mais fornecedores:', err)
      setHasMore(false)
    } finally {
      setLoadingMore(false)
    }
  }, [loading, loadingMore, hasMore, page, debouncedQuery, buildFilter])

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 48) {
      handleLoadMore()
    }
  }

  // Fechar dropdown ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [])

  // Scroll automatico do item em destaque
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listboxRef.current) return
    const activeEl = listboxRef.current.children[highlightedIndex] as HTMLElement | undefined
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest' })
    }
  }, [highlightedIndex, isOpen])

  const handleSelectOption = useCallback(
    (item: FornecedorOption) => {
      setSelectedFornecedor(item)
      onChange(item.id)
      setIsOpen(false)
      setSearchQuery('')
      inputRef.current?.focus()
    },
    [onChange],
  )

  const handleClear = useCallback(
    (e: React.MouseEvent) => {
      e.stopPropagation()
      setSelectedFornecedor(null)
      onChange('')
      setSearchQuery('')
      inputRef.current?.focus()
    },
    [onChange],
  )

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled) return

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        return
      }
      if (items.length === 0) return
      setHighlightedIndex((prev) => (prev + 1) % items.length)
      return
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!isOpen) {
        setIsOpen(true)
        return
      }
      if (items.length === 0) return
      setHighlightedIndex((prev) => (prev <= 0 ? items.length - 1 : prev - 1))
      return
    }

    if (e.key === 'Enter') {
      if (isOpen && highlightedIndex >= 0 && highlightedIndex < items.length) {
        e.preventDefault()
        const selected = items[highlightedIndex]
        if (selected) {
          handleSelectOption(selected)
        }
      } else if (!isOpen) {
        setIsOpen(true)
      }
      return
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault()
        e.stopPropagation()
        setIsOpen(false)
      }
      return
    }

    if (e.key === 'Tab') {
      setIsOpen(false)
    }
  }

  // Display value para o input
  const displayValue = isOpen
    ? searchQuery
    : selectedFornecedor
      ? selectedFornecedor.codigo_externo
        ? `${selectedFornecedor.nome} (Cód: ${selectedFornecedor.codigo_externo})`
        : selectedFornecedor.nome
      : ''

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
          aria-required={required}
          aria-activedescendant={
            isOpen && highlightedIndex >= 0 && items[highlightedIndex]
              ? `${inputId}-opt-${highlightedIndex}`
              : undefined
          }
          placeholder={selectedFornecedor && !isOpen ? '' : placeholder}
          value={displayValue}
          onChange={(e) => {
            if (!isOpen) setIsOpen(true)
            setSearchQuery(e.target.value)
          }}
          onFocus={() => {
            if (!disabled) {
              setIsOpen(true)
              if (selectedFornecedor && !searchQuery) {
                // Ao focar, inicia com texto vazio para facilitar busca
                setSearchQuery('')
              }
            }
          }}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          className={cn(
            'flex w-full min-h-[44px] h-11 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground',
            'focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
            'disabled:cursor-not-allowed disabled:opacity-50 pr-20 transition-colors',
            error && 'border-destructive focus-visible:ring-destructive',
            className,
          )}
        />

        {/* Indicadores à direita: Spinner | Limpar | Toggle */}
        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1 text-muted-foreground">
          {loading && (
            <Loader2
              className="w-4 h-4 animate-spin text-muted-foreground"
              aria-label="Buscando fornecedores"
            />
          )}

          {!disabled && selectedFornecedor && !loading && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Limpar fornecedor selecionado"
              onClick={handleClear}
              className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            tabIndex={-1}
            aria-label="Alternar lista de fornecedores"
            disabled={disabled}
            onClick={() => {
              if (!disabled) {
                setIsOpen((prev) => !prev)
                inputRef.current?.focus()
              }
            }}
            className="p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronDown
              className={cn('w-4 h-4 transition-transform duration-150', isOpen && 'rotate-180')}
            />
          </button>
        </div>
      </div>

      {/* DROPDOWN MENU */}
      {isOpen && !disabled && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 rounded-md border border-border bg-popover text-popover-foreground shadow-lg animate-in fade-in-50 zoom-in-95 duration-150 overflow-hidden">
          {/* Header de status se estiver digitando */}
          <div className="p-2 border-b border-border bg-muted/30 flex items-center gap-2 text-xs text-muted-foreground">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {searchQuery.trim()
                ? `Buscando por "${searchQuery.trim()}"`
                : 'Digite para pesquisar por nome ou código'}
            </span>
          </div>

          <div
            id={listboxId}
            ref={listboxRef}
            role="listbox"
            aria-label={ariaLabel}
            onScroll={handleScroll}
            className="max-h-64 overflow-y-auto p-1 text-sm focus:outline-hidden"
          >
            {loading && items.length === 0 ? (
              <div
                role="status"
                aria-live="polite"
                className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground"
              >
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>Buscando fornecedores...</span>
              </div>
            ) : items.length === 0 ? (
              <div
                role="status"
                aria-live="polite"
                className="py-6 px-3 text-xs text-muted-foreground text-center"
              >
                Nenhum fornecedor encontrado
              </div>
            ) : (
              <>
                {items.map((item, idx) => {
                  const isSelected = selectedFornecedor?.id === item.id
                  const isHighlighted = idx === highlightedIndex

                  return (
                    <div
                      key={item.id}
                      id={`${inputId}-opt-${idx}`}
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        handleSelectOption(item)
                      }}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={cn(
                        'relative flex items-center justify-between min-h-[44px] px-3 py-2 rounded-sm cursor-pointer select-none text-xs transition-colors',
                        isHighlighted ? 'bg-accent text-accent-foreground' : 'text-foreground',
                        isSelected && 'font-medium',
                      )}
                    >
                      <div className="flex flex-col min-w-0 pr-2">
                        <span className="text-sm font-medium text-foreground truncate">
                          {item.nome}
                        </span>
                        <span className="text-[11px] text-muted-foreground font-mono">
                          {item.codigo_externo ? `Cód: ${item.codigo_externo}` : 'Sem código'}
                          {item.cnpj ? ` • CNPJ: ${item.cnpj}` : ''}
                        </span>
                      </div>
                      {isSelected && (
                        <Check className="w-4 h-4 shrink-0 text-primary" aria-hidden="true" />
                      )}
                    </div>
                  )
                })}

                {loadingMore && (
                  <div className="flex items-center justify-center gap-2 py-3 text-xs text-muted-foreground">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    <span>Carregando mais fornecedores...</span>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default FornecedorCombobox
