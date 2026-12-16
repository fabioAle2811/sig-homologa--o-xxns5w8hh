// SimpleCombobox — campo de busca com lista suspensa usado em todo o lote
// (Onda 3a, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento; o LancamentoLote reexporta tudo, então quem importa de lá não muda.
import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import ReactDOM from 'react-dom'
import { Check, ChevronDown, Loader2, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { ComboboxOption } from './tipos'
import { filterAndRankOptions } from './utilitarios'

/**
 * Custom accessible Combobox component built with plain React + Tailwind.
 * Supports:
 * - Dropdown opens on focus, all options visible, first highlighted
 * - Real-time case-insensitive substring search (label & searchText)
 * - Arrow navigation with wrapping
 * - Enter selects highlighted, closes dropdown, triggers onAutoAdvance if provided
 * - Escape closes and restores previous selection
 * - Tab with dropdown open selects highlighted and advances naturally
 * - Blur selects if typed text matches an option exactly, else restores previous value (never clears)
 * - Mouse click selects and retains input focus without auto-advance
 * - Compact grid mode with upward/downward flip detection
 * - ARIA: role="combobox", aria-expanded, aria-activedescendant, aria-controls, listbox with role="listbox", role="option"
 */
export interface SimpleComboboxProps {
  id?: string
  value: string
  onChange: (val: string) => void
  options: ComboboxOption[]
  placeholder?: string
  loading?: boolean
  loadingMessage?: string
  emptyStateMessage?: string // used when options array is empty (e.g. Conta de Pgto without Forma)
  noResultsMessage?: string // used when filter produces zero matches
  errorMessage?: string
  disabled?: boolean
  compact?: boolean
  className?: string
  triggerClassName?: string
  hasError?: boolean
  ariaLabel?: string
  onAutoAdvance?: () => void
  onSearchChange?: (text: string) => void
  onResetSearch?: () => void
  searchDebounceMs?: number
  clearable?: boolean
  tabIndex?: number
  flipUp?: boolean
  gridColumnWidth?: boolean
  isGridLine?: boolean
  autoOpenOnFocus?: boolean
  onPendingTextChange?: (text: string) => void
}

export const SimpleCombobox = React.forwardRef<HTMLInputElement, SimpleComboboxProps>(
  function SimpleCombobox(
    {
      id,
      value,
      onChange,
      options,
      placeholder = 'Selecione...',
      loading = false,
      loadingMessage = 'Carregando...',
      emptyStateMessage = 'Nenhuma opção disponível',
      noResultsMessage = 'Nenhum resultado',
      errorMessage,
      disabled = false,
      compact = false,
      className,
      triggerClassName,
      hasError = false,
      ariaLabel,
      onAutoAdvance,
      onSearchChange,
      onResetSearch,
      searchDebounceMs = 300,
      clearable = false,
      tabIndex = 0,
      flipUp = false,
      gridColumnWidth = false,
      isGridLine = false,
      autoOpenOnFocus = true,
      onPendingTextChange,
    },
    ref,
  ) {
    const generatedId = useId()
    const inputId = id || generatedId
    const listboxId = `${inputId}-listbox`

    const internalInputRef = useRef<HTMLInputElement | null>(null)
    const listboxRef = useRef<HTMLUListElement | null>(null)
    const containerRef = useRef<HTMLDivElement | null>(null)
    const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    // Merge forwarded ref and internal ref
    const setInputRef = useCallback(
      (node: HTMLInputElement | null) => {
        internalInputRef.current = node
        if (typeof ref === 'function') {
          ref(node)
        } else if (ref) {
          ;(ref as React.MutableRefObject<HTMLInputElement | null>).current = node
        }
      },
      [ref],
    )

    const [isOpen, setIsOpen] = useState(false)
    const [inputValue, setInputValue] = useState('')
    const [isTyping, setIsTyping] = useState(false)
    const [hasInteracted, setHasInteracted] = useState(false)
    const [highlightedIndex, setHighlightedIndex] = useState(0)
    const [openUpward, setOpenUpward] = useState(flipUp)
    const [portalCoords, setPortalCoords] = useState<{
      top: number | null
      bottom: number | null
      left: number
      width: number
      maxHeight: number
      placement: 'down' | 'up'
    } | null>(null)
    const dropdownContainerRef = useRef<HTMLDivElement | null>(null)

    // Find current selected option
    const selectedOption = useMemo(() => {
      if (!value) return null
      return options.find((o) => o.value === value) || null
    }, [options, value])

    // Filter valid options defensively: drop entries without value or label
    const validOptions = useMemo(() => {
      if (!Array.isArray(options)) return []
      return options.filter((o) =>
        Boolean(
          o &&
          typeof o.value === 'string' &&
          o.value.trim() !== '' &&
          typeof o.label === 'string' &&
          o.label.trim() !== '',
        ),
      )
    }, [options])

    // Substring search filtering with relevance ranking:
    // Matches at word start first (tier 0), then substring elsewhere (tier 1). Ties preserve initial order.
    const filteredOptions = useMemo(() => {
      if (!isTyping || !inputValue.trim()) {
        return validOptions
      }
      return filterAndRankOptions(validOptions, inputValue)
    }, [validOptions, inputValue, isTyping])

    // Ref to hold onPendingTextChange callback
    const onPendingTextChangeRef = useRef(onPendingTextChange)
    useEffect(() => {
      onPendingTextChangeRef.current = onPendingTextChange
    }, [onPendingTextChange])

    // Ref to hold the latest onSearchChange callback without triggering re-runs
    const onSearchChangeRef = useRef(onSearchChange)
    useEffect(() => {
      onSearchChangeRef.current = onSearchChange
    }, [onSearchChange])

    // Update display when value changes externally and user is not typing
    useEffect(() => {
      if (!isTyping) {
        setInputValue(selectedOption ? selectedOption.label : '')
      }
    }, [value, selectedOption, isTyping])

    // Notify parent about pending typed text if callback provided
    useEffect(() => {
      if (onPendingTextChange) {
        onPendingTextChange(isTyping ? inputValue : '')
      }
    }, [inputValue, isTyping, onPendingTextChange])

    // Debounced search callback for server-side searches (e.g. Fornecedores)
    useEffect(() => {
      if (!onSearchChangeRef.current || !isTyping) return
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
      }
      searchTimerRef.current = setTimeout(() => {
        if (onSearchChangeRef.current) {
          onSearchChangeRef.current(inputValue)
        }
      }, searchDebounceMs)
      return () => {
        if (searchTimerRef.current) {
          clearTimeout(searchTimerRef.current)
          searchTimerRef.current = null
        }
      }
    }, [inputValue, isTyping, searchDebounceMs])

    // Ensure highlighted index stays within bounds when filtered options change
    useEffect(() => {
      if (filteredOptions.length === 0) {
        setHighlightedIndex(-1)
      } else {
        setHighlightedIndex(0)
      }
    }, [filteredOptions])

    // Ref to track if highlight was triggered by keyboard navigation vs mouse hover
    const highlightTriggerRef = useRef<'keyboard' | 'mouse' | 'other'>('other')

    // Scroll highlighted item into view inside listbox ONLY when highlight came from keyboard
    useEffect(() => {
      if (!isOpen || highlightedIndex < 0 || !listboxRef.current) return
      if (highlightTriggerRef.current === 'mouse') {
        // Reset trigger and skip scrolling: mouse hover should visually highlight but NOT scroll
        highlightTriggerRef.current = 'other'
        return
      }
      highlightTriggerRef.current = 'other'
      const activeElement = listboxRef.current.children[highlightedIndex] as HTMLElement | undefined
      if (activeElement && typeof activeElement.scrollIntoView === 'function') {
        activeElement.scrollIntoView({ block: 'nearest' })
      }
    }, [highlightedIndex, isOpen])

    // Update portal coordinates for positioning relative to trigger
    const updatePortalPosition = useCallback(() => {
      const inputEl = internalInputRef.current || containerRef.current
      if (!inputEl) return
      const rect = inputEl.getBoundingClientRect()
      const dropdownMaxHeight = 320
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      // Abre para cima só quando o espaço abaixo do campo é realmente insuficiente (<120px) e acima há mais espaço.
      const openAbove = flipUp || (spaceBelow < 120 && spaceAbove > spaceBelow)

      let computedWidth = rect.width
      if (isGridLine) {
        // Width calculation: Math.max(rect.width, 250) for Item, rect.width for others (Unid, Gera XML)
        // When placeholder is "Selecionar item..." or ariaLabel includes "Item", or minWidth is large
        const isItemColumn =
          rect.width >= 180 || (ariaLabel && ariaLabel.toLowerCase().includes('item'))
        computedWidth = isItemColumn ? Math.max(rect.width, 250) : rect.width
      }

      // Ancoragem: abaixo do input usa `top`; acima usa `bottom` (colado na borda superior do input),
      // assim a caixa cresce para cima a partir do campo, sem depender de uma altura presumida.
      const availableSpace = Math.max(120, (openAbove ? spaceAbove : spaceBelow) - 12)
      setPortalCoords({
        top: openAbove ? null : rect.bottom + 4,
        bottom: openAbove ? window.innerHeight - rect.top + 4 : null,
        left: rect.left,
        width: computedWidth,
        maxHeight: Math.min(dropdownMaxHeight, availableSpace),
        placement: openAbove ? 'up' : 'down',
      })
    }, [isGridLine, ariaLabel, flipUp])

    // Flip detection (downward vs upward) for non-portal fallback
    const checkDropdownFlip = useCallback(() => {
      if (flipUp) {
        setOpenUpward(true)
        return
      }
      if (!containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      const spaceBelow = window.innerHeight - rect.bottom
      const spaceAbove = rect.top
      const dropdownHeight = 320
      if (spaceBelow < dropdownHeight && spaceAbove > spaceBelow) {
        setOpenUpward(true)
      } else {
        setOpenUpward(false)
      }
    }, [flipUp])

    const openDropdown = useCallback(() => {
      if (disabled || errorMessage) return
      updatePortalPosition()
      if (!isGridLine) {
        checkDropdownFlip()
      }

      // Clear any pending debounce search timer so stale searches don't run
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
        searchTimerRef.current = null
      }

      // If server search was used, notify parent to reset search results to full list
      if (onResetSearch) {
        onResetSearch()
      }

      setIsOpen(true)
      setIsTyping(false)
      setHasInteracted(false)
      setInputValue(selectedOption ? selectedOption.label : '')

      // Highlight currently selected item if present, else 0
      const currIdx = selectedOption
        ? validOptions.findIndex((o) => o.value === selectedOption.value)
        : 0
      setHighlightedIndex(currIdx >= 0 ? currIdx : 0)
    }, [
      disabled,
      errorMessage,
      isGridLine,
      updatePortalPosition,
      checkDropdownFlip,
      selectedOption,
      validOptions,
      onResetSearch,
    ])
    const closeDropdown = useCallback(() => {
      if (searchTimerRef.current) {
        clearTimeout(searchTimerRef.current)
        searchTimerRef.current = null
      }
      setIsOpen(false)
      setIsTyping(false)
      setHasInteracted(false)
      setInputValue(selectedOption ? selectedOption.label : '')
      if (onPendingTextChangeRef.current) {
        onPendingTextChangeRef.current('')
      }
    }, [selectedOption])

    const selectOptionByIndex = useCallback(
      (idx: number, autoAdvance: boolean) => {
        const option = filteredOptions[idx]
        if (option) {
          onChange(option.value)
          setInputValue(option.label)
        }
        setIsOpen(false)
        setIsTyping(false)
        if (onPendingTextChangeRef.current) {
          onPendingTextChangeRef.current('')
        }
        if (autoAdvance && onAutoAdvance) {
          // Delay briefly to allow state updates to settle before focus moves
          setTimeout(() => {
            onAutoAdvance()
          }, 20)
        }
      },
      [filteredOptions, onChange, onAutoAdvance],
    )

    const handleFocus = useCallback(() => {
      if (!isOpen && autoOpenOnFocus) {
        openDropdown()
      }
      // Select all text on focus (both Tab and click) so typing immediately replaces/searches
      if (internalInputRef.current) {
        const inputEl = internalInputRef.current
        // Use requestAnimationFrame + immediate select to ensure reliable text selection
        inputEl.select()
        requestAnimationFrame(() => {
          if (inputEl === document.activeElement) {
            inputEl.select()
          }
        })
      }
    }, [isOpen, autoOpenOnFocus, openDropdown])

    const handleBlur = useCallback(
      (e: React.FocusEvent<HTMLInputElement>) => {
        // If relatedTarget is inside our own container, do not close yet (e.g. clicked an option or scrollbar)
        if (containerRef.current && containerRef.current.contains(e.relatedTarget as Node)) {
          return
        }

        // Blur behavior: if typed text matches an option exactly (case-insensitive), select it
        // Else restore previous value. NEVER clear the field on blur.
        if (isTyping) {
          const typed = inputValue.trim().toLowerCase()
          if (typed) {
            const exactMatch = validOptions.find(
              (o) =>
                o.label.trim().toLowerCase() === typed ||
                (o.searchText && o.searchText.trim().toLowerCase() === typed),
            )
            if (exactMatch) {
              onChange(exactMatch.value)
              setInputValue(exactMatch.label)
              setIsOpen(false)
              setIsTyping(false)
              if (onPendingTextChangeRef.current) {
                onPendingTextChangeRef.current('')
              }
              return
            }
          }
        }
        closeDropdown()
      },
      [isTyping, inputValue, validOptions, onChange, closeDropdown],
    )

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (disabled) return

        if (e.key === 'ArrowDown') {
          e.preventDefault()
          if (!isOpen) {
            highlightTriggerRef.current = 'keyboard'
            openDropdown()
            setHasInteracted(true)
            return
          }
          if (filteredOptions.length === 0) return
          setHasInteracted(true)
          highlightTriggerRef.current = 'keyboard'
          setHighlightedIndex((prev) => (prev + 1) % filteredOptions.length)
          return
        }

        if (e.key === 'ArrowUp') {
          e.preventDefault()
          if (!isOpen) {
            highlightTriggerRef.current = 'keyboard'
            openDropdown()
            setHasInteracted(true)
            return
          }
          if (filteredOptions.length === 0) return
          setHasInteracted(true)
          highlightTriggerRef.current = 'keyboard'
          setHighlightedIndex(
            (prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length,
          )
          return
        }

        if (e.key === 'Enter') {
          if (isOpen && highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
            e.preventDefault()
            selectOptionByIndex(highlightedIndex, true)
          } else if (!isOpen) {
            // Dropdown closed -> enter advances
            if (onAutoAdvance) {
              e.preventDefault()
              onAutoAdvance()
            }
          }
          return
        }

        if (e.key === 'Tab') {
          if (
            isOpen &&
            hasInteracted &&
            highlightedIndex >= 0 &&
            highlightedIndex < filteredOptions.length
          ) {
            // Tab with dropdown open AND user actively interacted (typed or arrow keys): select highlighted and naturally advance
            const option = filteredOptions[highlightedIndex]
            if (option) {
              onChange(option.value)
              setInputValue(option.label)
            }
            setIsOpen(false)
            setIsTyping(false)
            setHasInteracted(false)
            // Allow default tab behavior to advance focus
          } else {
            // Merely passing through or non-interacted Tab: close dropdown without changing value, let focus advance naturally
            closeDropdown()
          }
          return
        }

        if (e.key === 'Escape') {
          e.preventDefault()
          closeDropdown()
          return
        }
      },
      [
        disabled,
        isOpen,
        filteredOptions,
        highlightedIndex,
        openDropdown,
        selectOptionByIndex,
        onAutoAdvance,
        onChange,
        closeDropdown,
      ],
    )

    const handleInputChange = useCallback(
      (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value
        setInputValue(val)
        if (onPendingTextChangeRef.current) {
          onPendingTextChangeRef.current(val)
        }
        setIsTyping(true)
        setHasInteracted(true)
        if (!isOpen) {
          updatePortalPosition()
          if (!isGridLine) {
            checkDropdownFlip()
          }
          setIsOpen(true)
        }
      },
      [isOpen, isGridLine, updatePortalPosition, checkDropdownFlip],
    )

    const handleOptionMouseDown = useCallback(
      (idx: number, e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        // Mouse click/mousedown on option: select and KEEP focus in the field
        selectOptionByIndex(idx, false)
        if (internalInputRef.current) {
          internalInputRef.current.focus()
        }
      },
      [selectOptionByIndex],
    )

    const handleClear = useCallback(
      (e: React.MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        onChange('')
        setInputValue('')
        setIsTyping(false)
        if (internalInputRef.current) {
          internalInputRef.current.focus()
        }
        openDropdown()
      },
      [onChange, openDropdown],
    )

    // Close when clicking outside; reposition on scroll and resize
    useEffect(() => {
      if (!isOpen) return

      const handleClickOutside = (event: MouseEvent) => {
        const targetNode = event.target as Node
        if (containerRef.current && containerRef.current.contains(targetNode)) {
          return
        }
        if (listboxRef.current && listboxRef.current.contains(targetNode)) {
          return
        }
        if (dropdownContainerRef.current && dropdownContainerRef.current.contains(targetNode)) {
          return
        }
        // Check if click target is inside any option or dropdown element
        if (
          targetNode instanceof Element &&
          (targetNode.closest('[role="listbox"]') ||
            targetNode.closest('[role="option"]') ||
            targetNode.closest('[data-simple-combobox-dropdown]'))
        ) {
          return
        }
        closeDropdown()
      }

      const handleScrollOrResize = () => {
        updatePortalPosition()
      }

      document.addEventListener('mousedown', handleClickOutside)

      // Listener de scroll e resize: reposiciona dropdown em vez de fechar
      window.addEventListener('resize', handleScrollOrResize)
      let scrollContainer: HTMLElement | null = null
      if (containerRef.current) {
        scrollContainer = (containerRef.current.closest('.overflow-x-auto') ||
          containerRef.current.closest('.overflow-y-auto')) as HTMLElement | null
        if (scrollContainer) {
          scrollContainer.addEventListener('scroll', handleScrollOrResize, { passive: true })
        }
        window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true })
      }

      return () => {
        document.removeEventListener('mousedown', handleClickOutside)
        window.removeEventListener('resize', handleScrollOrResize)
        if (scrollContainer) {
          scrollContainer.removeEventListener('scroll', handleScrollOrResize)
        }
        window.removeEventListener('scroll', handleScrollOrResize, { capture: true })
      }
    }, [isOpen, closeDropdown, updatePortalPosition])

    // Error state fallback to plain text input
    if (errorMessage) {
      return (
        <div className={cn('relative w-full', className)}>
          <Input
            id={inputId}
            ref={setInputRef}
            type="text"
            readOnly
            value={errorMessage}
            disabled={disabled}
            className={cn(
              'min-h-[44px] text-xs bg-red-50 text-red-700 border-red-300',
              triggerClassName,
            )}
            aria-label={ariaLabel || 'Erro ao carregar'}
          />
        </div>
      )
    }

    const activeDescendantId =
      isOpen && highlightedIndex >= 0 ? `${inputId}-option-${highlightedIndex}` : undefined

    return (
      <div ref={containerRef} className={cn('relative w-full text-stone-900', className)}>
        {/* Combobox Input Trigger */}
        <div className="relative w-full flex items-center">
          {/* Leading color dot if selected and not typing */}
          {!isTyping && selectedOption?.color && (
            <span
              className="absolute left-3 w-2.5 h-2.5 rounded-full shrink-0 pointer-events-none z-10"
              style={{ backgroundColor: selectedOption.color }}
              aria-hidden="true"
            />
          )}

          <input
            id={inputId}
            ref={setInputRef}
            type="text"
            role="combobox"
            aria-expanded={isOpen}
            aria-haspopup="listbox"
            aria-controls={listboxId}
            aria-activedescendant={activeDescendantId}
            aria-autocomplete="list"
            aria-label={ariaLabel}
            tabIndex={tabIndex}
            disabled={disabled}
            placeholder={loading && !inputValue ? loadingMessage : placeholder}
            value={inputValue}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            onClick={(e) => {
              if (!isOpen) {
                openDropdown()
              }
              // If user clicked into already focused input without selection, don't clobber cursor unless whole text was clicked
            }}
            autoComplete="off"
            spellCheck={false}
            className={cn(
              'w-full bg-white text-xs border border-stone-200 rounded-md transition-colors placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
              'focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary',
              compact ? 'h-9 px-2' : 'min-h-[44px] px-3',
              !isTyping && selectedOption?.color ? 'pl-8' : '',
              clearable && value ? 'pr-12' : 'pr-8',
              hasError && 'border-red-500 focus:ring-red-400 focus:border-red-500',
              disabled && 'bg-stone-100 text-stone-400 cursor-not-allowed',
              triggerClassName,
            )}
          />

          {/* Action buttons (Clear and Dropdown arrow) */}
          <div className="absolute right-2 flex items-center gap-1 pointer-events-none text-stone-400">
            {clearable && !disabled && value && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Limpar campo"
                onClick={handleClear}
                className="pointer-events-auto p-1 hover:text-stone-700 rounded transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <ChevronDown
              className={cn(
                'w-4 h-4 transition-transform duration-150',
                isOpen && 'rotate-180 text-primary',
              )}
              aria-hidden="true"
            />
          </div>
        </div>

        {/* Dropdown Menu (Listbox) */}
        {isOpen &&
          !disabled &&
          (() => {
            const content = (
              <div
                ref={dropdownContainerRef}
                data-simple-combobox-dropdown="true"
                style={{
                  position: 'fixed',
                  top: portalCoords && portalCoords.top !== null ? portalCoords.top : 'auto',
                  bottom:
                    portalCoords && portalCoords.bottom !== null ? portalCoords.bottom : 'auto',
                  left: portalCoords ? portalCoords.left : 0,
                  width: portalCoords ? portalCoords.width : 'auto',
                  minWidth: portalCoords ? portalCoords.width : '100%',
                  zIndex: 9999,
                  backgroundColor: '#ffffff',
                  border: '1px solid #e7e5e4',
                  borderRadius: '0.375rem',
                  boxShadow:
                    '0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)',
                  maxHeight: portalCoords ? `${portalCoords.maxHeight}px` : '320px',
                  overflowY: 'auto',
                  pointerEvents: 'auto',
                }}
                className={cn(
                  'bg-white border border-stone-200 rounded-md shadow-md overflow-hidden',
                  isGridLine ? '' : gridColumnWidth ? 'w-full min-w-full' : 'w-full',
                )}
                onMouseDown={(e) => {
                  // Prevent input blur when clicking inside dropdown background or scrollbar
                  e.preventDefault()
                }}
              >
                {loading ? (
                  <div className="p-3 text-xs text-stone-500 text-center flex items-center justify-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    <span>{loadingMessage}</span>
                  </div>
                ) : validOptions.length === 0 ? (
                  <div className="p-3 text-xs text-stone-400 text-center italic">
                    {emptyStateMessage}
                  </div>
                ) : filteredOptions.length === 0 ? (
                  <div className="p-3 text-xs text-stone-400 text-center italic">
                    {noResultsMessage}
                  </div>
                ) : (
                  <ul
                    id={listboxId}
                    ref={listboxRef}
                    role="listbox"
                    tabIndex={-1}
                    className="py-1 text-xs focus:outline-none bg-white"
                  >
                    {filteredOptions.map((opt, idx) => {
                      const isHighlighted = idx === highlightedIndex
                      const isSelected = opt.value === value

                      return (
                        <li
                          key={`${opt.value}-${idx}`}
                          id={`${inputId}-option-${idx}`}
                          role="option"
                          aria-selected={isSelected}
                          onMouseDown={(e) => handleOptionMouseDown(idx, e)}
                          onClick={(e) => {
                            // Prevent unneeded click processing since onMouseDown already handled selection
                            e.preventDefault()
                            e.stopPropagation()
                          }}
                          onMouseEnter={() => {
                            highlightTriggerRef.current = 'mouse'
                            setHighlightedIndex(idx)
                          }}
                          className={cn(
                            'flex items-center justify-between px-3 py-2 cursor-pointer select-none transition-colors min-h-[38px]',
                            isHighlighted
                              ? 'bg-orange-50 text-orange-950 font-medium'
                              : 'text-stone-700 hover:bg-stone-50',
                            isSelected && !isHighlighted && 'bg-stone-50/70 font-semibold',
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0 pr-2">
                            {opt.color && (
                              <span
                                className="w-2.5 h-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: opt.color }}
                                aria-hidden="true"
                              />
                            )}
                            <div className="truncate">
                              <span className="truncate">{opt.label}</span>
                              {opt.sublabel && (
                                <span className="block text-[10px] text-stone-400 truncate font-normal">
                                  {opt.sublabel}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {opt.badge && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-stone-100 text-stone-600 font-normal">
                                {opt.badge}
                              </span>
                            )}
                            {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            )

            if (typeof document !== 'undefined') {
              return ReactDOM.createPortal(content, document.body)
            }
            return content
          })()}
      </div>
    )
  },
)
SimpleCombobox.displayName = 'SimpleCombobox'
