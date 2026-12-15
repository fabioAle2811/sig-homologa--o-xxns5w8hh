import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import { useParams } from 'react-router-dom'
import {
  Check,
  Search,
  X,
  Plus,
  Loader2,
  AlertCircle,
  ChevronDown,
  ChevronUp,
  Edit2,
  Building2,
  Calendar,
  Lock,
  GripVertical,
} from 'lucide-react'
import { persistContagemItensReorder, reorderArrayWithinGroup } from '@/services/contagem-reorder'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { toast } from '@/hooks/use-toast'
import ErrorBoundary from '@/components/ErrorBoundary'
import { fetchPublicContagem, updatePublicContagemItem } from '@/services/contagens'
import type {
  PublicContagemData,
  PublicContagemItem,
  PublicContagemPayload,
} from '@/types/contagens'
import {
  normalizeContagemParciais,
  normalizePublicContagemItem,
  coerceNumberOrNull,
  coerceNumber,
} from '@/lib/contagem-normalizer'

const PRIMARY = 'hsl(152, 62%, 38%)'

function formatBRDate(dateStr?: string | null): string {
  if (!dateStr) return '-'
  try {
    const [y, m, d] = dateStr.slice(0, 10).split('-')
    if (y && m && d) return `${d}/${m}/${y}`
  } catch {
    /* intentionally ignored */
  }
  return dateStr
}

function formatNumber(num: number | null | undefined): string {
  if (num === null || num === undefined) return '-'
  return num.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
}

/* ============================ Item Row Component ============================ */

interface PublicItemRowProps {
  item: PublicContagemItem
  isEmAndamento: boolean
  onSaveItem: (
    item: PublicContagemItem,
    estoqueFisico: number | null,
    parciais: number[] | null,
    conferido: boolean,
  ) => Promise<void>
  // Drag and drop props
  isDraggable?: boolean
  isDragging?: boolean
  showDropTop?: boolean
  showDropBottom?: boolean
  onDragStart?: (e: React.DragEvent) => void
  onDragOver?: (e: React.DragEvent) => void
  onDragLeave?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  onDragEnd?: (e: React.DragEvent) => void
  onTouchStart?: (e: React.TouchEvent) => void
  onTouchMove?: (e: React.TouchEvent) => void
  onTouchEnd?: (e: React.TouchEvent) => void
}

function PublicItemRow({
  item,
  isEmAndamento,
  onSaveItem,
  isDraggable = false,
  isDragging = false,
  showDropTop = false,
  showDropBottom = false,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
}: PublicItemRowProps) {
  const isConferido = item.conferido

  const [mode, setMode] = useState<'acumular' | 'simples'>('simples')
  const [isEditing, setIsEditing] = useState(!isConferido)
  const [saving, setSaving] = useState(false)

  // Accumulator mode
  const [inputVal, setInputVal] = useState('')
  const [partials, setPartials] = useState<number[]>(() => {
    const norm = normalizeContagemParciais(item.contagem_parciais, item.estoque_fisico)
    return norm && norm.length > 0 ? norm : []
  })

  // Simple mode
  const [simpleInputVal, setSimpleInputVal] = useState<string>(() => {
    if (item.estoque_fisico !== null && item.estoque_fisico !== undefined) {
      return String(item.estoque_fisico)
    }
    return ''
  })

  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const norm = normalizeContagemParciais(item.contagem_parciais, item.estoque_fisico)
    setPartials(norm && norm.length > 0 ? norm : [])

    if (item.estoque_fisico !== null && item.estoque_fisico !== undefined) {
      setSimpleInputVal(String(item.estoque_fisico))
    } else {
      setSimpleInputVal('')
    }

    if (item.conferido) {
      setIsEditing(false)
    }
  }, [item.contagem_parciais, item.estoque_fisico, item.conferido])

  const currentTotal = useMemo(() => {
    if (mode === 'simples') {
      const parsed = parseFloat(simpleInputVal.replace(',', '.'))
      return isNaN(parsed) ? 0 : parsed
    }
    return partials.reduce((acc, n) => acc + (Number(n) || 0), 0)
  }, [mode, partials, simpleInputVal])

  const handleAddPartial = () => {
    const trimmed = inputVal.trim()
    if (!trimmed) return
    const num = parseFloat(trimmed.replace(',', '.'))
    if (isNaN(num) || num <= 0) return

    setPartials((prev) => [...prev, num])
    setInputVal('')
    inputRef.current?.focus()
  }

  const handleRemovePartial = (idxToRemove: number) => {
    setPartials((prev) => prev.filter((_, idx) => idx !== idxToRemove))
  }

  const handleClearPartials = () => {
    setPartials([])
    setInputVal('')
    setSimpleInputVal('')
  }

  const handleLancar = async () => {
    let finalFisico: number | null = null
    let finalParciais: number[] | null = null

    if (mode === 'acumular') {
      if (partials.length === 0) {
        const trimmed = inputVal.trim()
        if (trimmed) {
          const num = parseFloat(trimmed.replace(',', '.'))
          if (!isNaN(num) && num > 0) {
            finalParciais = [num]
            finalFisico = num
          }
        }
      } else {
        finalParciais = [...partials]
        finalFisico = partials.reduce((acc, n) => acc + (Number(n) || 0), 0)
      }
    } else {
      const trimmed = simpleInputVal.trim()
      if (trimmed !== '') {
        const parsed = parseFloat(trimmed.replace(',', '.'))
        if (!isNaN(parsed)) {
          finalFisico = parsed
          finalParciais = [parsed]
        }
      }
    }

    if (finalFisico === null) {
      finalFisico = 0
      finalParciais = [0]
    }

    setSaving(true)
    try {
      await onSaveItem(item, finalFisico, finalParciais, true)
      setIsEditing(false)
      setInputVal('')
    } catch (_) {
      // Notificado na chamada pai
    } finally {
      setSaving(false)
    }
  }

  const rowBorderLeft = item.conferido ? `3px solid ${PRIMARY}` : '3px solid transparent'

  // MODO SOMENTE LEITURA (Finalizada ou conferido colapsado)
  if (!isEmAndamento || (!isEditing && isConferido)) {
    return (
      <div
        data-item-id={item.id}
        className={`relative p-3.5 sm:p-4 rounded-xl border border-border bg-card shadow-xs space-y-2.5 transition-all ${
          isDragging
            ? 'opacity-40 scale-[0.99] border-dashed border-primary shadow-lg ring-2 ring-primary/20'
            : ''
        }`}
        style={{ borderLeft: rowBorderLeft }}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {showDropTop && (
          <div className="absolute -top-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
        )}
        {showDropBottom && (
          <div className="absolute -bottom-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            {isDraggable && (
              <div
                draggable
                onDragStart={onDragStart}
                onDragEnd={onDragEnd}
                onTouchStart={onTouchStart}
                onTouchMove={onTouchMove}
                onTouchEnd={onTouchEnd}
                title="Arrastar para reordenar"
                aria-label="Arrastar para reordenar"
                className="mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground p-1 -ml-1 rounded transition-colors touch-none select-none shrink-0"
              >
                <GripVertical className="w-4 h-4" />
              </div>
            )}
            <div className="space-y-0.5 min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm sm:text-base text-foreground break-words">
                  {item.item}
                </span>
                {item.codigo && (
                  <span className="font-mono text-xs text-muted-foreground">({item.codigo})</span>
                )}
              </div>
              <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
                {item.categoria && <span>{item.categoria}</span>}
                {item.categoria && item.unidade_medida && <span>•</span>}
                {item.unidade_medida && <span>Unid: {item.unidade_medida}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <span className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground block">
                Físico
              </span>
              <span className="text-base font-bold font-mono text-foreground tabular-nums">
                {formatNumber(item.estoque_fisico)}
              </span>
            </div>

            <div className="shrink-0">
              {isEmAndamento ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsEditing(true)}
                  className="h-8 px-2.5 text-xs text-muted-foreground hover:text-foreground gap-1 border border-border/60"
                >
                  <Edit2 className="w-3.5 h-3.5" /> Editar
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        <div>
          {(() => {
            const normParciais = normalizeContagemParciais(item.contagem_parciais)
            if (!normParciais || normParciais.length === 0) return null
            return (
              <div className="flex items-center gap-1.5 flex-wrap pt-1 border-t border-border/50">
                <span className="text-[11px] text-muted-foreground mr-1">Parciais:</span>
                {normParciais.map((val, idx) => (
                  <span
                    key={`readonly-partial-${idx}-${val}`}
                    className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-mono bg-muted/80 text-muted-foreground border border-border/60"
                  >
                    {formatNumber(val)}
                  </span>
                ))}
              </div>
            )
          })()}
        </div>
      </div>
    )
  }

  // MODO EDIÇÃO
  return (
    <div
      data-item-id={item.id}
      className={`relative p-3.5 sm:p-4 rounded-xl border border-border bg-card shadow-xs space-y-3.5 transition-all ${
        isDragging
          ? 'opacity-40 scale-[0.99] border-dashed border-primary shadow-lg ring-2 ring-primary/20'
          : ''
      }`}
      style={{ borderLeft: rowBorderLeft }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {showDropTop && (
        <div className="absolute -top-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
      )}
      {showDropBottom && (
        <div className="absolute -bottom-1 left-0 right-0 h-1 bg-primary rounded-full z-10 pointer-events-none shadow-sm" />
      )}

      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div className="flex items-start gap-2.5 min-w-0 flex-1">
          {isDraggable && (
            <div
              draggable
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
              title="Arrastar para reordenar"
              aria-label="Arrastar para reordenar"
              className="mt-0.5 cursor-grab active:cursor-grabbing text-muted-foreground/60 hover:text-foreground p-1 -ml-1 rounded transition-colors touch-none select-none shrink-0"
            >
              <GripVertical className="w-4 h-4" />
            </div>
          )}
          <div className="space-y-0.5 min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-foreground break-words">
                {item.item}
              </span>
              {item.codigo && (
                <span className="font-mono text-xs text-muted-foreground">({item.codigo})</span>
              )}
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-1.5 flex-wrap">
              {item.categoria && <span>{item.categoria}</span>}
              {item.categoria && item.unidade_medida && <span>•</span>}
              {item.unidade_medida && <span>Unid: {item.unidade_medida}</span>}
            </div>
          </div>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setMode(mode === 'acumular' ? 'simples' : 'acumular')}
          className="h-8 px-2 text-xs font-medium text-muted-foreground hover:text-foreground border border-border/70 rounded-md shrink-0"
        >
          Modo:{' '}
          <strong className="ml-1 text-foreground">
            {mode === 'acumular' ? 'Acumular' : 'Simples'}
          </strong>
        </Button>
      </div>

      {mode === 'acumular' ? (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex-1 min-w-[120px]">
              <Input
                ref={inputRef}
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                placeholder="0"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddPartial()
                  }
                }}
                className="h-11 min-h-[44px] text-base font-mono rounded-lg border-border bg-background"
              />
            </div>

            <Button
              type="button"
              onClick={handleAddPartial}
              disabled={!inputVal.trim() || parseFloat(inputVal.replace(',', '.')) <= 0}
              className="h-11 min-h-[44px] px-4 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-1.5 shrink-0"
            >
              <Plus className="w-4 h-4" /> Adicionar
            </Button>

            <div className="flex items-center justify-between sm:justify-center gap-2 px-3 py-2 bg-muted/50 rounded-lg border border-border/70 min-w-[120px]">
              <span className="text-xs font-semibold uppercase text-muted-foreground">Total:</span>
              <span className="text-lg font-bold font-mono text-foreground tabular-nums">
                {formatNumber(currentTotal)}
              </span>
            </div>

            <Button
              type="button"
              onClick={handleLancar}
              disabled={saving || (partials.length === 0 && !inputVal.trim())}
              className="relative h-11 min-h-[44px] px-5 rounded-lg bg-[hsl(152_62%_38%)] font-bold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs shrink-0 w-full sm:w-auto"
            >
              <span
                className={`inline-flex items-center gap-2 ${
                  saving ? 'opacity-0 pointer-events-none' : 'opacity-100'
                }`}
              >
                <Check className="w-4 h-4" />
                <span>Lançar</span>
              </span>
              <span
                aria-hidden={!saving}
                className={`absolute inset-0 inline-flex items-center justify-center gap-2 ${
                  saving ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Salvando...</span>
              </span>
            </Button>

            <div className="shrink-0">
              {partials.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleClearPartials}
                  className="h-11 min-h-[44px] px-3 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0"
                >
                  Limpar
                </Button>
              ) : null}
            </div>
          </div>

          <div>
            {partials.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                <span className="text-xs text-muted-foreground mr-1">
                  Parciais ({partials.length}):
                </span>
                {partials.map((val, idx) => (
                  <div
                    key={`partial-${idx}-${val}`}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full text-xs font-mono bg-muted text-foreground border border-border shadow-2xs"
                  >
                    <span>{formatNumber(val)}</span>
                    <button
                      type="button"
                      onClick={() => handleRemovePartial(idx)}
                      className="w-4 h-4 rounded-full flex items-center justify-center hover:bg-muted-foreground/20 text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="flex-1 min-w-[120px]">
            <Input
              ref={inputRef}
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              placeholder="0"
              value={simpleInputVal}
              onChange={(e) => setSimpleInputVal(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleLancar()
                }
              }}
              className="h-11 min-h-[44px] text-base font-mono rounded-lg border-border bg-background"
            />
          </div>

          <Button
            type="button"
            onClick={handleLancar}
            disabled={saving || simpleInputVal.trim() === ''}
            className="relative h-11 min-h-[44px] px-6 rounded-lg bg-[hsl(152_62%_38%)] font-bold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs shrink-0 w-full sm:w-auto"
          >
            <span
              className={`inline-flex items-center gap-2 ${
                saving ? 'opacity-0 pointer-events-none' : 'opacity-100'
              }`}
            >
              <Check className="w-4 h-4" />
              <span>Lançar</span>
            </span>
            <span
              aria-hidden={!saving}
              className={`absolute inset-0 inline-flex items-center justify-center gap-2 ${
                saving ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
            >
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Salvando...</span>
            </span>
          </Button>
        </div>
      )}
    </div>
  )
}

/* ============================ Main Public Page ============================ */

export default function ContagemPublica() {
  const { token } = useParams<{ token?: string }>()

  const [loading, setLoading] = useState(true)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [contagem, setContagem] = useState<PublicContagemData | null>(null)
  const [itens, setItens] = useState<PublicContagemItem[]>([])

  const [search, setSearch] = useState('')
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})

  // Drag and drop state
  const [draggingItemId, setDraggingItemId] = useState<string | null>(null)
  const [draggingGroupKey, setDraggingGroupKey] = useState<string | null>(null)
  const [dragOverTarget, setDragOverTarget] = useState<{
    id: string
    position: 'above' | 'below'
  } | null>(null)
  const [isReordering, setIsReordering] = useState(false)

  // Touch drag tracking for mobile
  const touchStateRef = useRef<{
    sourceId: string
    groupKey: string
    startY: number
  } | null>(null)

  // Load contagem data
  const loadData = useCallback(async () => {
    if (!token) {
      setErrorMsg('Link de contagem não informado.')
      setLoading(false)
      return
    }

    setLoading(true)
    setErrorMsg(null)
    try {
      const res: PublicContagemPayload = await fetchPublicContagem(token)
      const normalizedContagem: PublicContagemData = {
        ...res.contagem,
        total_itens: coerceNumber(res.contagem.total_itens, 0),
        itens_conferidos: coerceNumber(res.contagem.itens_conferidos, 0),
      }
      const normalizedItens = Array.isArray(res.itens)
        ? res.itens.map((it) => {
            try {
              return normalizePublicContagemItem(it)
            } catch {
              return it
            }
          })
        : []

      setContagem(normalizedContagem)
      setItens(normalizedItens)
    } catch (err: unknown) {
      const errCast = err as Error
      setErrorMsg(errCast.message || 'Link inválido ou expirado.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    loadData()
  }, [loadData])

  // Save Item
  const handleSaveItem = async (
    item: PublicContagemItem,
    estoqueFisico: number | null,
    parciais: number[] | null,
    conferido: boolean,
  ) => {
    if (!token) return

    try {
      const res = await updatePublicContagemItem({
        token,
        itemId: item.id,
        estoque_fisico: coerceNumberOrNull(estoqueFisico),
        contagem_parciais: normalizeContagemParciais(parciais, estoqueFisico),
        conferido,
      })

      setItens((prev) =>
        prev.map((it) => {
          if (it.id !== item.id) return it
          try {
            return normalizePublicContagemItem(res.item, it)
          } catch {
            return {
              ...it,
              ...res.item,
              estoque_fisico: coerceNumberOrNull(res.item.estoque_fisico ?? estoqueFisico),
              contagem_parciais: normalizeContagemParciais(
                res.item.contagem_parciais,
                res.item.estoque_fisico ?? estoqueFisico,
              ),
              conferido: res.item.conferido !== undefined ? Boolean(res.item.conferido) : conferido,
            }
          }
        }),
      )

      toast({
        title: 'Item lançado',
        description: `${item.item} foi registrado com sucesso.`,
      })
    } catch (err: unknown) {
      const errCast = err as Error
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar',
        description: errCast.message || 'Não foi possível salvar a contagem.',
      })
      throw err
    }
  }

  // Filtragem
  const filteredItens = useMemo(() => {
    const term = search.toLowerCase().trim()
    if (!term) return itens
    return itens.filter(
      (it) =>
        (it.item || '').toLowerCase().includes(term) ||
        (it.codigo || '').toLowerCase().includes(term) ||
        (it.categoria || '').toLowerCase().includes(term),
    )
  }, [itens, search])

  // Agrupamento por ambiente
  const groupedSections = useMemo(() => {
    const map = new Map<string, { nome: string; items: PublicContagemItem[] }>()
    const semAmbienteKey = '__SEM_AMBIENTE__'

    for (const it of filteredItens) {
      const ambId = it.ambienteId || null
      const ambNome = it.ambienteNome || (ambId ? 'Ambiente' : 'Sem ambiente')
      const key = ambId || semAmbienteKey

      if (!map.has(key)) {
        map.set(key, {
          nome: ambId ? ambNome : 'Sem ambiente',
          items: [],
        })
      }
      map.get(key)!.items.push(it)
    }

    const sections: { key: string; nome: string; items: PublicContagemItem[] }[] = []
    for (const [key, val] of map.entries()) {
      const sorted = val.items.slice().sort((a, b) => {
        const oa = a.ordem ?? 0
        const ob = b.ordem ?? 0
        if (oa !== ob) return oa - ob
        return (a.item || '').localeCompare(b.item || '', 'pt-BR')
      })
      sections.push({ key, nome: val.nome, items: sorted })
    }

    sections.sort((a, b) => {
      if (a.key === semAmbienteKey) return 1
      if (b.key === semAmbienteKey) return -1
      return a.nome.localeCompare(b.nome, 'pt-BR')
    })

    return sections
  }, [filteredItens])

  const toggleGroupCollapse = (key: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  /* ----- Drag and drop desktop handlers ----- */
  const handleItemDragStart = (e: React.DragEvent, itemId: string, groupKey: string) => {
    e.dataTransfer.setData('text/plain', itemId)
    e.dataTransfer.effectAllowed = 'move'
    setDraggingItemId(itemId)
    setDraggingGroupKey(groupKey)
  }

  const handleItemDragOver = (e: React.DragEvent, targetId: string, groupKey: string) => {
    if (!draggingItemId || draggingItemId === targetId) return
    if (draggingGroupKey !== groupKey) return

    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'

    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const offset = e.clientY - rect.top
    const position = offset < rect.height / 2 ? 'above' : 'below'
    if (!dragOverTarget || dragOverTarget.id !== targetId || dragOverTarget.position !== position) {
      setDragOverTarget({ id: targetId, position })
    }
  }

  const handleItemDragLeave = (e: React.DragEvent, targetId: string) => {
    const related = e.relatedTarget as Node | null
    if (related && (e.currentTarget as HTMLElement).contains(related)) return
    if (dragOverTarget?.id === targetId) {
      setDragOverTarget(null)
    }
  }

  const handleItemDragEnd = () => {
    setDraggingItemId(null)
    setDraggingGroupKey(null)
    setDragOverTarget(null)
  }

  const executeReorder = async (
    sourceId: string,
    targetId: string,
    groupKey: string,
    groupItems: PublicContagemItem[],
    dropPos: 'above' | 'below',
  ) => {
    // Mapear ordem anterior de cada item para otimizar detecção de mudanças
    const previousOrderMap = new Map<string, number | null | undefined>()
    for (const it of groupItems) {
      previousOrderMap.set(it.id, it.ordem)
    }

    const reorderedGroup = reorderArrayWithinGroup(groupItems, sourceId, targetId, dropPos)

    // Atualização otimista local
    const orderMap = new Map<string, number>()
    for (const it of reorderedGroup) {
      orderMap.set(it.id, it.ordem ?? 1)
    }

    setItens((prev) =>
      prev.map((it) => {
        if (orderMap.has(it.id)) {
          return { ...it, ordem: orderMap.get(it.id)! }
        }
        return it
      }),
    )

    setIsReordering(true)
    try {
      if (!contagem?.id) throw new Error('Contagem ID não encontrado')
      await persistContagemItensReorder({
        contagemId: contagem.id,
        templateId: contagem.templateId,
        orderedItens: reorderedGroup.map((it) => ({
          id: it.id,
          ordem: it.ordem ?? 1,
          skuId: it.skuId || it.sku,
          ambienteId: it.ambienteId,
          ordemAnterior: previousOrderMap.get(it.id),
        })),
      })
      toast({
        title: 'Ordem atualizada',
        description: 'A nova sequência foi salva com sucesso.',
      })
    } catch (err) {
      console.error(err)
      toast({
        variant: 'destructive',
        title: 'Erro ao salvar ordem',
        description: 'Não foi possível salvar a nova ordem dos itens.',
      })
      await loadData()
    } finally {
      setIsReordering(false)
    }
  }

  const handleItemDrop = async (
    e: React.DragEvent,
    targetItem: PublicContagemItem,
    groupKey: string,
    groupItems: PublicContagemItem[],
  ) => {
    e.preventDefault()
    const sourceId = draggingItemId || e.dataTransfer.getData('text/plain')
    const targetId = targetItem.id

    if (!sourceId || sourceId === targetId || draggingGroupKey !== groupKey) {
      handleItemDragEnd()
      return
    }

    const dropPos = dragOverTarget?.position ?? 'below'
    handleItemDragEnd()
    await executeReorder(sourceId, targetId, groupKey, groupItems, dropPos)
  }

  /* ----- Touch events for mobile drag reorder ----- */
  const handleTouchStart = (e: React.TouchEvent, itemId: string, groupKey: string) => {
    const touch = e.touches[0]
    if (!touch) return
    touchStateRef.current = {
      sourceId: itemId,
      groupKey,
      startY: touch.clientY,
    }
    setDraggingItemId(itemId)
    setDraggingGroupKey(groupKey)
  }

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!touchStateRef.current) return
    const touch = e.touches[0]
    if (!touch) return

    // Previne rolagem excessiva enquanto arrasta
    const element = document.elementFromPoint(touch.clientX, touch.clientY)
    const rowEl = element?.closest('[data-item-id]') as HTMLElement | null
    if (rowEl) {
      const targetId = rowEl.getAttribute('data-item-id')
      if (targetId && targetId !== touchStateRef.current.sourceId) {
        const rect = rowEl.getBoundingClientRect()
        const offset = touch.clientY - rect.top
        const position = offset < rect.height / 2 ? 'above' : 'below'
        setDragOverTarget({ id: targetId, position })
      }
    }
  }

  const handleTouchEnd = async (groupItems: PublicContagemItem[]) => {
    const state = touchStateRef.current
    const target = dragOverTarget
    touchStateRef.current = null
    handleItemDragEnd()

    if (!state || !target || state.sourceId === target.id) {
      return
    }

    await executeReorder(state.sourceId, target.id, state.groupKey, groupItems, target.position)
  }

  const itensConferidos = itens.filter((i) => i.conferido).length
  const totalItens = contagem?.total_itens ?? itens.length
  const percent = totalItens > 0 ? Math.round((itensConferidos / totalItens) * 100) : 0
  const isEmAndamento = contagem?.status === 'Em andamento'

  // TELA DE CARREGAMENTO
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-[hsl(152_62%_38%)] animate-spin mb-3" />
        <p className="text-sm font-medium text-muted-foreground">
          Carregando contagem de estoque...
        </p>
      </div>
    )
  }

  // TELA DE LINK INVÁLIDO OU EXPIRADO
  if (errorMsg || !contagem) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4">
        <Card className="max-w-md w-full border-border shadow-md">
          <CardContent className="pt-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold tracking-tight text-foreground">
                Link inválido ou expirado
              </h2>
              <p className="text-sm text-muted-foreground">
                {errorMsg ||
                  'Este link de contagem não está mais ativo ou não foi encontrado. Solicite um novo link ao gestor do sistema.'}
              </p>
            </div>
            <Button variant="outline" onClick={loadData} className="mt-2">
              Tentar novamente
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background flex flex-col pb-16">
      {/* Header Sticky Mobile-First */}
      <header className="sticky top-0 z-20 bg-background/95 backdrop-blur-sm border-b border-border shadow-xs">
        <div className="max-w-2xl mx-auto px-4 py-3.5 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-muted text-foreground text-xs font-semibold">
                  <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
                  {contagem.unidade}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                  {contagem.status}
                </span>
              </div>
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-foreground flex items-center gap-2">
                Contagem de Estoque
              </h1>
              <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                <span className="flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> {formatBRDate(contagem.data)}
                </span>
                {contagem.responsavel && <span>• {contagem.responsavel}</span>}
              </div>
            </div>

            <div className="text-right shrink-0">
              <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold block">
                Progresso
              </span>
              <span className="text-base sm:text-lg font-bold font-mono text-[hsl(152_62%_38%)] tabular-nums">
                {itensConferidos} / {totalItens}
              </span>
            </div>
          </div>

          {/* Barra de Progresso */}
          <div className="space-y-1">
            <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
              <div
                className="h-full bg-[hsl(152_62%_38%)] transition-all duration-300 rounded-full"
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="flex justify-between text-[11px] text-muted-foreground font-medium">
              <span>{percent}% conferido</span>
              <span>{Math.max(0, totalItens - itensConferidos)} pendentes</span>
            </div>
          </div>

          {/* Aviso se finalizada */}
          {!isEmAndamento && (
            <div className="flex items-center gap-2 p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-lg text-xs text-amber-600 dark:text-amber-400">
              <Lock className="w-4 h-4 shrink-0" />
              <span>Esta contagem já foi finalizada e está disponível apenas para consulta.</span>
            </div>
          )}

          {/* Barra de Busca rápida */}
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar insumo ou código..."
              className="h-10 pl-9 pr-8 text-sm bg-muted/40 rounded-lg border-border"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Conteúdo principal */}
      <main className="max-w-2xl w-full mx-auto px-4 py-4 space-y-4 flex-1">
        <ErrorBoundary
          fallbackTitle="Erro ao exibir itens da contagem."
          fallbackDescription="Ocorreu um erro ao renderizar os itens desta contagem. Use o botão abaixo para recarregar ou copie os detalhes técnicos para suporte."
        >
          {filteredItens.length === 0 ? (
            <div className="text-center py-12 bg-card rounded-xl border border-border p-6 space-y-2">
              <Search className="w-8 h-8 text-muted-foreground mx-auto" />
              <h3 className="font-semibold text-foreground">Nenhum item encontrado</h3>
              <p className="text-xs text-muted-foreground">
                Tente alterar a palavra-chave da busca.
              </p>
            </div>
          ) : (
            groupedSections.map((group) => {
              const isCollapsed = Boolean(collapsedGroups[group.key])
              const groupConferidos = group.items.filter((i) => i.conferido).length

              return (
                <div
                  key={group.key}
                  className="bg-card rounded-xl border border-border overflow-hidden shadow-xs"
                >
                  {/* Cabeçalho do Grupo de Ambiente */}
                  <button
                    type="button"
                    onClick={() => toggleGroupCollapse(group.key)}
                    className="w-full flex items-center justify-between px-4 py-3 bg-muted/30 hover:bg-muted/60 transition-colors border-b border-border text-left"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm sm:text-base text-foreground">
                        {group.nome}
                      </span>
                      <Badge variant="secondary" className="font-mono text-xs px-2 py-0.5">
                        {groupConferidos}/{group.items.length}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground">
                      {isCollapsed ? (
                        <ChevronDown className="w-5 h-5" />
                      ) : (
                        <ChevronUp className="w-5 h-5" />
                      )}
                    </div>
                  </button>

                  {/* Lista de itens do grupo */}
                  {!isCollapsed && (
                    <div className="p-3 sm:p-4 space-y-3">
                      {group.items.map((item) => {
                        const isItemDragging = draggingItemId === item.id
                        const isItemDragOver = dragOverTarget?.id === item.id
                        const canDrag = isEmAndamento

                        return (
                          <PublicItemRow
                            key={item.id}
                            item={item}
                            isEmAndamento={isEmAndamento}
                            onSaveItem={handleSaveItem}
                            isDraggable={canDrag}
                            isDragging={isItemDragging}
                            showDropTop={isItemDragOver && dragOverTarget?.position === 'above'}
                            showDropBottom={isItemDragOver && dragOverTarget?.position === 'below'}
                            onDragStart={(e) => handleItemDragStart(e, item.id, group.key)}
                            onDragOver={(e) => handleItemDragOver(e, item.id, group.key)}
                            onDragLeave={(e) => handleItemDragLeave(e, item.id)}
                            onDrop={(e) => handleItemDrop(e, item, group.key, group.items)}
                            onDragEnd={handleItemDragEnd}
                            onTouchStart={(e) => handleTouchStart(e, item.id, group.key)}
                            onTouchMove={handleTouchMove}
                            onTouchEnd={() => handleTouchEnd(group.items)}
                          />
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })
          )}
        </ErrorBoundary>
      </main>
    </div>
  )
}
