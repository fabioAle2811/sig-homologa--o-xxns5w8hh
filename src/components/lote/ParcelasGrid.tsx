import React, { useState, useRef, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import {
  formatCurrency,
  formatCurrencyBR,
  formatIsoToDateShort,
  maskDateShort,
  parseCurrencyBR,
  parseDateShort,
} from '@/components/LancamentoLote'
import { recalculateFollowingInstallments } from '@/lib/cartao-vencimento'

export interface EditableParcela {
  id?: string
  numero: number
  vencimento: string | null
  data_competencia: string | null
  valor: number
  edited?: boolean
}

export interface ParcelasGridProps {
  editableParcelas: EditableParcela[]
  setEditableParcelas?: React.Dispatch<React.SetStateAction<EditableParcela[]>>
  manuallyEditedParcelas?: Set<number>
  setManuallyEditedParcelas?: React.Dispatch<React.SetStateAction<Set<number>>>
  manuallyValuedParcelas?: Set<number>
  setManuallyValuedParcelas?: React.Dispatch<React.SetStateAction<Set<number>>>
  manuallyDatedParcelas?: Set<number>
  setManuallyDatedParcelas?: React.Dispatch<React.SetStateAction<Set<number>>>
  manuallyVctoParcelas?: Set<number>
  setManuallyVctoParcelas?: React.Dispatch<React.SetStateAction<Set<number>>>
  hasPreservedManualEdits?: boolean
  hasPendingRecalculate?: boolean
  handleRecalculateCascade?: () => void
  onRecalcular?: () => void
  isMultiLineInstallments: boolean
  batchTotal: number
  headerRecorrencia?: string
  headerIntervaloDias?: number | string
  onParcelaChange?: (idx: number, patch: Partial<EditableParcela>) => void
  onValorChange?: (idx: number, valor: number) => void
  onCompetenciaChange?: (idx: number, parsedIso: string | null) => void
  onVencimentoChange?: (idx: number, parsedIso: string | null) => void
}

/**
 * Grade de parcelas da entrada em lote.
 * Suporta edição de vencimento, competência e valor por parcela.
 * Protege células digitadas contra sobrescrita automática.
 */
export function ParcelasGrid({
  editableParcelas,
  setEditableParcelas,
  manuallyEditedParcelas = new Set(),
  setManuallyEditedParcelas,
  manuallyValuedParcelas = new Set(),
  setManuallyValuedParcelas,
  manuallyDatedParcelas = new Set(),
  setManuallyDatedParcelas,
  manuallyVctoParcelas = new Set(),
  setManuallyVctoParcelas,
  hasPreservedManualEdits = false,
  hasPendingRecalculate = false,
  handleRecalculateCascade,
  onRecalcular,
  isMultiLineInstallments,
  batchTotal,
  headerRecorrencia,
  headerIntervaloDias,
  onParcelaChange,
  onValorChange,
  onCompetenciaChange,
  onVencimentoChange,
}: ParcelasGridProps) {
  // Rascunho local de texto digitado nos campos de data das parcelas (dd/mm/aa)
  const [parcelaDateDrafts, setParcelaDateDrafts] = useState<Record<string, string>>({})
  // Rascunho local de texto digitado nos campos de valor das parcelas (máscara de moeda R$ X.XXX,XX)
  const [parcelaValueDrafts, setParcelaValueDrafts] = useState<Record<number, string>>({})

  const recalcularAction = onRecalcular || handleRecalculateCascade

  // Fábio 31/10 — SELF-HEALING das edições manuais (sniper fix, sem tocar no LancamentoLote):
  // O pai regenera as parcelas da simulação (recálculo automático / mudança de header) e
  // sobrescrevia (1) o VALOR digitado pelo usuário (edição "desfeita" na hora) e (2) a
  // COMPETÊNCIA digitada (zerada no Recalcular). O Grid agora guarda o que o usuário digitou
  // e REAFIRMA contra qualquer regeneração do pai. Guard anti-loop: só reafirma se divergiu.
  const lastTypedValuesRef = useRef<Map<number, number>>(new Map())
  const lastTypedCompetencesRef = useRef<Map<number, string>>(new Map())

  useEffect((): void => {
    // Valores digitados que o pai sobrescreveu → reafirma
    for (const [idx, typed] of lastTypedValuesRef.current) {
      const atual = editableParcelas[idx]
      if (!atual || Math.abs((Number(atual.valor) || 0) - typed) < 0.005) continue
      if (onValorChange) {
        onValorChange(idx, typed)
      } else if (onParcelaChange) {
        onParcelaChange(idx, { valor: typed, edited: true })
      } else if (setEditableParcelas) {
        setEditableParcelas((prev) => {
          const next = [...prev]
          if (next[idx]) next[idx] = { ...next[idx], valor: typed, edited: true }
          return next
        })
      }
    }
    // Competências digitadas que o pai sobrescreveu → reafirma
    for (const [idx, typedIso] of lastTypedCompetencesRef.current) {
      const atual = editableParcelas[idx]
      const atualIso = atual?.data_competencia ? String(atual.data_competencia).slice(0, 10) : null
      if (!atual || atualIso === typedIso) continue
      if (onCompetenciaChange) {
        onCompetenciaChange(idx, typedIso)
      } else if (onParcelaChange) {
        onParcelaChange(idx, { data_competencia: typedIso, edited: true })
      } else if (setEditableParcelas) {
        setEditableParcelas((prev) => {
          const next = [...prev]
          if (next[idx]) next[idx] = { ...next[idx], data_competencia: typedIso, edited: true }
          return next
        })
      }
    }
  }, [editableParcelas, onValorChange, onParcelaChange, onCompetenciaChange, setEditableParcelas])

  // Nota de preservação: visível apenas quando há ao menos uma edição manual preservada
  const hasManualEditsActive =
    hasPreservedManualEdits ||
    manuallyValuedParcelas.size > 0 ||
    manuallyDatedParcelas.size > 0 ||
    manuallyVctoParcelas.size > 0

  return (
    <div className="bg-white border border-stone-200/80 rounded-lg overflow-hidden flex flex-col">
      <div className="px-2.5 py-1.5 bg-stone-100/70 border-b border-stone-200/70 flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600">
            {isMultiLineInstallments
              ? `Parcelas do lote — total do lote (${editableParcelas.length})`
              : `Parcelas (${editableParcelas.length})`}
          </span>
          {hasManualEditsActive && (
            <span className="text-[10px] text-muted-foreground/45 dark:text-muted-foreground/40 font-normal">
              Valores editados preservados
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <span tabIndex={isMultiLineInstallments ? 0 : undefined} className="inline-flex">
                  <Button
                    type="button"
                    variant={hasPendingRecalculate ? 'default' : 'ghost'}
                    size="sm"
                    onClick={() => {
                      if (recalcularAction) {
                        setParcelaDateDrafts({})
                        setParcelaValueDrafts({})
                        recalcularAction()
                      }
                    }}
                    disabled={isMultiLineInstallments}
                    className={cn(
                      'h-6 px-2 text-[10px] transition-colors',
                      isMultiLineInstallments
                        ? 'opacity-50 cursor-not-allowed text-stone-400 hover:bg-transparent'
                        : hasPendingRecalculate
                          ? 'bg-[#2e6073] hover:bg-[#254f5f] text-[#f6f1ea] font-semibold shadow-xs'
                          : 'text-stone-600 hover:text-stone-900 hover:bg-stone-200/60',
                    )}
                    title={
                      isMultiLineInstallments
                        ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                        : hasPendingRecalculate
                          ? 'Há alterações manuais de parcelas pendentes de recálculo'
                          : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'
                    }
                    aria-label={
                      isMultiLineInstallments
                        ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                        : hasPendingRecalculate
                          ? 'Recalcular parcelas (há alterações manuais não recalculadas)'
                          : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'
                    }
                  >
                    Recalcular
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs max-w-xs">
                {isMultiLineInstallments
                  ? 'Recalcular parcelas está disponível apenas para lotes com um único item'
                  : hasPendingRecalculate
                    ? 'Há alterações manuais de parcelas pendentes de recálculo'
                    : 'Recalcular parcelas a partir do cabeçalho mantendo edições manuais'}
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
          {headerRecorrencia === 'Mais de uma vez' && (
            <span className="text-[10px] text-stone-500 font-medium">
              {headerIntervaloDias ? `${headerIntervaloDias}d` : '30d'} intervalo
            </span>
          )}
        </div>
      </div>

      {isMultiLineInstallments && (
        <div
          role="alert"
          aria-live="polite"
          className="px-2.5 py-2 bg-amber-50/90 border-b border-amber-200/80 text-amber-900 text-[11px] leading-tight flex items-start gap-1.5"
        >
          <span className="font-semibold shrink-0">Aviso:</span>
          <span>
            Com mais de um item, as parcelas exibidas referem-se ao total do lote. Na gravação, cada
            item recebe sua própria série de parcelas calculada a partir do seu próprio total.
          </span>
        </div>
      )}

      {editableParcelas.length === 0 ? (
        <div className="py-8 px-4 text-center">
          <p className="text-xs text-stone-500 font-medium">
            Nenhum valor informado para simulação
          </p>
          <p className="text-[11px] text-stone-400 mt-1">
            Preencha o valor dos itens e o parcelamento para visualizar a cascata.
          </p>
        </div>
      ) : (
        <>
          <div className="max-h-[220px] overflow-y-auto">
            <Table className="text-xs table-fixed w-full">
              <TableHeader>
                <TableRow className="border-b border-stone-100 hover:bg-transparent">
                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[45px]">
                    Parc.
                  </TableHead>
                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[80px]">
                    Vencimento
                  </TableHead>
                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 w-[80px]">
                    Competência
                  </TableHead>
                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 text-right w-[86px]">
                    Valor (R$)
                  </TableHead>
                  <TableHead className="h-7 px-1 text-[10px] font-bold text-stone-600 text-right w-[50px]">
                    Pct (%)
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(() => {
                  const sumParcelas = editableParcelas.reduce((acc, p) => acc + (p.valor || 0), 0)
                  return editableParcelas.map((parcela, idx) => {
                    const pct = sumParcelas > 0 ? (parcela.valor / sumParcelas) * 100 : 0
                    const draftVencKey = `${idx}-vencimento`
                    const draftCompKey = `${idx}-competencia`
                    const displayVenc =
                      parcelaDateDrafts[draftVencKey] !== undefined
                        ? parcelaDateDrafts[draftVencKey]
                        : formatIsoToDateShort(parcela.vencimento)
                    const displayComp =
                      parcelaDateDrafts[draftCompKey] !== undefined
                        ? parcelaDateDrafts[draftCompKey]
                        : formatIsoToDateShort(parcela.data_competencia)

                    return (
                      <TableRow
                        key={`editable-p-${parcela.numero}-${idx}`}
                        className="border-b border-stone-100/70 last:border-b-0 hover:bg-stone-50/60"
                      >
                        <TableCell className="py-1 px-1 font-mono text-[11px] text-stone-600 whitespace-nowrap">
                          {parcela.numero}/{editableParcelas.length}
                        </TableCell>
                        <TableCell className="py-1 px-1">
                          <Input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            placeholder="dd/mm/aa"
                            value={displayVenc}
                            readOnly={isMultiLineInstallments}
                            onChange={(e) => {
                              if (isMultiLineInstallments) return
                              const masked = maskDateShort(e.target.value)
                              setParcelaDateDrafts((prev) => ({
                                ...prev,
                                [draftVencKey]: masked,
                              }))
                              const parsedIso = parseDateShort(masked)
                              const currentIso = parcela.vencimento
                                ? parcela.vencimento.slice(0, 10)
                                : null
                              if (parsedIso && parsedIso !== currentIso) {
                                if (onVencimentoChange) {
                                  onVencimentoChange(idx, parsedIso)
                                } else if (setEditableParcelas) {
                                  setEditableParcelas((prev) => {
                                    const recalculated = recalculateFollowingInstallments(
                                      prev,
                                      idx,
                                      parsedIso,
                                      headerIntervaloDias ?? '30',
                                    )
                                    // Passo 5: proteger vencimentos já digitados manualmente em parcelas seguintes
                                    return recalculated.map((p, pIdx) => {
                                      if (
                                        pIdx > idx &&
                                        manuallyVctoParcelas.has(pIdx) &&
                                        prev[pIdx]?.vencimento
                                      ) {
                                        return {
                                          ...p,
                                          vencimento: prev[pIdx].vencimento,
                                        }
                                      }
                                      return p
                                    })
                                  })
                                }
                                setManuallyEditedParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                setManuallyVctoParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                              }
                            }}
                            onBlur={() => {
                              if (isMultiLineInstallments) return
                              const draft = parcelaDateDrafts[draftVencKey]
                              if (draft !== undefined) {
                                const parsedIso = parseDateShort(draft)
                                if (parsedIso) {
                                  const currentIso = parcela.vencimento
                                    ? parcela.vencimento.slice(0, 10)
                                    : null
                                  if (parsedIso !== currentIso) {
                                    if (onVencimentoChange) {
                                      onVencimentoChange(idx, parsedIso)
                                    } else if (setEditableParcelas) {
                                      setEditableParcelas((prev) => {
                                        const recalculated = recalculateFollowingInstallments(
                                          prev,
                                          idx,
                                          parsedIso,
                                          headerIntervaloDias ?? '30',
                                        )
                                        return recalculated.map((p, pIdx) => {
                                          if (
                                            pIdx > idx &&
                                            manuallyVctoParcelas.has(pIdx) &&
                                            prev[pIdx]?.vencimento
                                          ) {
                                            return {
                                              ...p,
                                              vencimento: prev[pIdx].vencimento,
                                            }
                                          }
                                          return p
                                        })
                                      })
                                    }
                                    setManuallyEditedParcelas?.((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                    setManuallyVctoParcelas?.((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                  }
                                }
                                setParcelaDateDrafts((prev) => {
                                  const next = { ...prev }
                                  delete next[draftVencKey]
                                  return next
                                })
                              }
                            }}
                            className={cn(
                              'h-7 text-[11px] font-mono px-1 py-0.5 w-full border-stone-200 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                              isMultiLineInstallments
                                ? 'bg-stone-100/70 text-stone-600 cursor-default select-none focus-visible:ring-0'
                                : 'bg-white',
                            )}
                            aria-label={`Vencimento parcela ${parcela.numero}`}
                          />
                        </TableCell>
                        <TableCell className="py-1 px-1">
                          <Input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            placeholder="dd/mm/aa"
                            value={displayComp}
                            readOnly={isMultiLineInstallments}
                            onChange={(e) => {
                              if (isMultiLineInstallments) return
                              const masked = maskDateShort(e.target.value)
                              setParcelaDateDrafts((prev) => ({
                                ...prev,
                                [draftCompKey]: masked,
                              }))
                              const parsedIso = parseDateShort(masked)
                              const currentIso = parcela.data_competencia
                                ? parcela.data_competencia.slice(0, 10)
                                : null
                              if (parsedIso && parsedIso !== currentIso) {
                                lastTypedCompetencesRef.current.set(idx, parsedIso)
                                if (onCompetenciaChange) {
                                  onCompetenciaChange(idx, parsedIso)
                                } else if (onParcelaChange) {
                                  onParcelaChange(idx, {
                                    data_competencia: parsedIso,
                                    edited: true,
                                  })
                                } else if (setEditableParcelas) {
                                  setEditableParcelas((prev) => {
                                    const next = [...prev]
                                    if (next[idx]) {
                                      next[idx] = {
                                        ...next[idx],
                                        data_competencia: parsedIso,
                                        edited: true,
                                      }
                                    }
                                    return next
                                  })
                                }
                                setManuallyEditedParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                setManuallyDatedParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                              }
                            }}
                            onBlur={() => {
                              if (isMultiLineInstallments) return
                              const draft = parcelaDateDrafts[draftCompKey]
                              if (draft !== undefined) {
                                const parsedIso = parseDateShort(draft)
                                if (parsedIso) {
                                  const currentIso = parcela.data_competencia
                                    ? parcela.data_competencia.slice(0, 10)
                                    : null
                                  if (parsedIso !== currentIso) {
                                    if (onCompetenciaChange) {
                                      onCompetenciaChange(idx, parsedIso)
                                    } else if (onParcelaChange) {
                                      onParcelaChange(idx, {
                                        data_competencia: parsedIso,
                                        edited: true,
                                      })
                                    } else if (setEditableParcelas) {
                                      setEditableParcelas((prev) => {
                                        const next = [...prev]
                                        if (next[idx]) {
                                          next[idx] = {
                                            ...next[idx],
                                            data_competencia: parsedIso,
                                            edited: true,
                                          }
                                        }
                                        return next
                                      })
                                    }
                                    setManuallyEditedParcelas?.((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                    setManuallyDatedParcelas?.((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                  }
                                }
                                setParcelaDateDrafts((prev) => {
                                  const next = { ...prev }
                                  delete next[draftCompKey]
                                  return next
                                })
                              }
                            }}
                            className={cn(
                              'h-7 text-[11px] font-mono px-1 py-0.5 w-full border-stone-200 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                              isMultiLineInstallments
                                ? 'bg-stone-100/70 text-stone-600 cursor-default select-none focus-visible:ring-0'
                                : 'bg-white',
                            )}
                            aria-label={`Competência parcela ${parcela.numero}`}
                          />
                        </TableCell>
                        <TableCell className="py-1 px-1 text-right w-[86px]">
                          <Input
                            type="text"
                            inputMode="decimal"
                            placeholder="0,00"
                            readOnly={isMultiLineInstallments}
                            value={(() => {
                              if (parcelaValueDrafts[idx] !== undefined) {
                                return parcelaValueDrafts[idx]
                              }
                              if (parcela.valor !== undefined && parcela.valor !== null) {
                                return formatCurrencyBR(parcela.valor)
                              }
                              return ''
                            })()}
                            onFocus={() => {
                              if (isMultiLineInstallments) return
                              if (parcelaValueDrafts[idx] === undefined) {
                                const initial =
                                  parcela.valor !== undefined && parcela.valor !== null
                                    ? formatCurrencyBR(parcela.valor)
                                    : ''
                                setParcelaValueDrafts((prev) => ({
                                  ...prev,
                                  [idx]: initial,
                                }))
                              }
                            }}
                            onChange={(e) => {
                              if (isMultiLineInstallments) return
                              const digitsOnly = e.target.value.replace(/\D/g, '')
                              if (!digitsOnly) {
                                setParcelaValueDrafts((prev) => ({
                                  ...prev,
                                  [idx]: '',
                                }))
                                lastTypedValuesRef.current.set(idx, 0)
                                if (onValorChange) {
                                  onValorChange(idx, 0)
                                } else if (onParcelaChange) {
                                  onParcelaChange(idx, { valor: 0, edited: true })
                                } else if (setEditableParcelas) {
                                  setEditableParcelas((prev) => {
                                    const next = [...prev]
                                    if (next[idx]) {
                                      next[idx] = {
                                        ...next[idx],
                                        valor: 0,
                                        edited: true,
                                      }
                                    }
                                    return next
                                  })
                                }
                                setManuallyEditedParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                setManuallyValuedParcelas?.((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                return
                              }

                              const cents = parseInt(digitsOnly, 10)
                              const numericVal = cents / 100
                              const masked = formatCurrencyBR(numericVal)
                              const parsed = parseCurrencyBR(masked) ?? numericVal
                              lastTypedValuesRef.current.set(idx, parsed)

                              setParcelaValueDrafts((prev) => ({
                                ...prev,
                                [idx]: masked,
                              }))
                              if (onValorChange) {
                                onValorChange(idx, parsed)
                              } else if (onParcelaChange) {
                                onParcelaChange(idx, { valor: parsed, edited: true })
                              } else if (setEditableParcelas) {
                                setEditableParcelas((prev) => {
                                  const next = [...prev]
                                  if (next[idx]) {
                                    next[idx] = {
                                      ...next[idx],
                                      valor: parsed,
                                      edited: true,
                                    }
                                  }
                                  return next
                                })
                              }
                              setManuallyEditedParcelas?.((prev) => {
                                const next = new Set(prev)
                                next.add(idx)
                                return next
                              })
                              setManuallyValuedParcelas?.((prev) => {
                                const next = new Set(prev)
                                next.add(idx)
                                return next
                              })
                            }}
                            onBlur={() => {
                              if (isMultiLineInstallments) return
                              setParcelaValueDrafts((prev) => {
                                const next = { ...prev }
                                delete next[idx]
                                return next
                              })
                            }}
                            className={cn(
                              'h-7 text-[11px] font-mono font-semibold text-right px-1.5 py-0.5 w-full border-stone-200 text-stone-900 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                              isMultiLineInstallments
                                ? 'bg-stone-100/70 text-stone-600 cursor-default select-none focus-visible:ring-0'
                                : 'bg-white',
                            )}
                            aria-label={`Valor parcela ${parcela.numero}`}
                          />
                        </TableCell>
                        <TableCell className="py-1 px-1 font-mono text-[10px] text-stone-500 text-right whitespace-nowrap">
                          {pct.toFixed(1)}%
                        </TableCell>
                      </TableRow>
                    )
                  })
                })()}
              </TableBody>
            </Table>
          </div>

          {/* Footer: Total and Diferença */}
          {(() => {
            const sumCascade = editableParcelas.reduce((acc, p) => acc + (p.valor || 0), 0)
            const roundedSum = Math.round(sumCascade * 100) / 100
            const roundedBatch = Math.round(batchTotal * 100) / 100
            const diff = Math.round((roundedSum - roundedBatch) * 100) / 100
            const isMatch = Math.abs(diff) < 0.005

            return (
              <div className="bg-stone-50 border-t border-stone-200/80 px-2.5 py-2 space-y-1 text-xs">
                <div className="flex justify-between items-baseline">
                  <span className="text-[11px] font-bold text-stone-700">Total:</span>
                  <span className="font-mono font-bold text-stone-900">
                    {formatCurrency(roundedSum)}
                  </span>
                </div>
                <div className="flex justify-between items-baseline">
                  <span className="text-[11px] font-medium text-stone-500">Diferença:</span>
                  <span
                    className={cn(
                      'font-mono text-[11px] font-bold',
                      isMatch ? 'text-emerald-700' : 'text-amber-700',
                    )}
                  >
                    {isMatch ? 'R$ 0,00' : formatCurrency(diff)}
                  </span>
                </div>
              </div>
            )
          })()}
        </>
      )}
    </div>
  )
}

export default ParcelasGrid
