// LoteGradeParcelas — grade de parcelas do lote (cascata, edição de valor/vencimento/competência,
// total e diferença), renderizada no hospedeiro da coluna esquerda via portal.
// (Onda 3b-2, 17/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: o corpo é o da IIFE original; estado e ações continuam no LancamentoLote.
import type { HeaderState } from './tipos'
import {
  formatCurrency,
  formatCurrencyBR,
  formatIsoToDateShort,
  maskDateShort,
  parseCurrencyBR,
  parseDateShort,
} from './utilitarios'
import { ParcelasEditor } from '@/components/lote/ParcelasEditor'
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
import { recalculateFollowingInstallments } from '@/lib/cartao-vencimento'
import { cn } from '@/lib/utils'
import React from 'react'
import ReactDOM from 'react-dom'

export interface LoteGradeParcelasProps {
  batchTotal: number
  editableParcelas: {
    id?: string
    numero: number
    vencimento: string
    data_competencia: string
    valor: number
    edited?: boolean
  }[]
  handleRecalculateCascade: () => void
  hasPendingRecalculate: boolean
  hasPreservedManualEdits: boolean
  header: HeaderState
  isMultiLineInstallments: boolean
  loadingEditData: boolean
  parcelaDateDrafts: Record<string, string>
  parcelaValueDrafts: Record<number, string>
  parcelasHost: HTMLDivElement
  parcelasHostEdicao: HTMLDivElement
  setEditableParcelas: React.Dispatch<
    React.SetStateAction<
      {
        id?: string
        numero: number
        vencimento: string
        data_competencia: string
        valor: number
        edited?: boolean
      }[]
    >
  >
  setManuallyDatedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyEditedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyValuedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyVctoParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setParcelaDateDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>
  setParcelaValueDrafts: React.Dispatch<React.SetStateAction<Record<number, string>>>
  useEditorV2: boolean
}

export function LoteGradeParcelas({
  batchTotal,
  editableParcelas,
  handleRecalculateCascade,
  hasPendingRecalculate,
  hasPreservedManualEdits,
  header,
  isMultiLineInstallments,
  loadingEditData,
  parcelaDateDrafts,
  parcelaValueDrafts,
  parcelasHost,
  parcelasHostEdicao,
  setEditableParcelas,
  setManuallyDatedParcelas,
  setManuallyEditedParcelas,
  setManuallyValuedParcelas,
  setManuallyVctoParcelas,
  setParcelaDateDrafts,
  setParcelaValueDrafts,
  useEditorV2,
}: LoteGradeParcelasProps) {
  const numParcelasInput =
    header.recorrencia === 'Mais de uma vez' ? parseInt(header.num_parcelas, 10) : 1
  const hasMultipleParcelasIndicated =
    (!isNaN(numParcelasInput) && numParcelasInput > 1) ||
    Boolean(header.parcelas_xml && header.parcelas_xml.length > 1)
  const shouldShowParcelasCard =
    !loadingEditData &&
    (editableParcelas.length > 1 ||
      hasMultipleParcelasIndicated ||
      (useEditorV2 && editableParcelas.length > 0))

  if (!shouldShowParcelasCard) return null

  // Quantas PARCELAS existem de fato (o total de linhas do grid
  // inclui uma por ITEM de cada parcela — ver o agrupamento abaixo).
  const novoTotalParcelas = (() => {
    const s = new Set<number>()
    editableParcelas.forEach((p, i) => s.add(Number(p.numero) || i + 1))
    return s.size || editableParcelas.length
  })()
  const parcelasCard = (
    <div className="bg-white border border-stone-200/80 rounded-lg overflow-hidden flex flex-col">
      <div className="px-2.5 py-1.5 bg-stone-100/70 border-b border-stone-200/70 flex items-center justify-between">
        <div className="flex items-baseline gap-2">
          <span className="text-[10px] font-bold uppercase tracking-wider text-stone-600">
            {isMultiLineInstallments
              ? `Parcelas do lote — total do lote (${novoTotalParcelas})`
              : `Parcelas (${novoTotalParcelas})`}
          </span>
          {hasPreservedManualEdits && (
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
                    onClick={handleRecalculateCascade}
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
          {header.recorrencia === 'Mais de uma vez' && (
            <span className="text-[10px] text-stone-500 font-medium">
              {header.intervalo_dias ? `${header.intervalo_dias}d` : '30d'} intervalo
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
            Com mais de um item, as parcelas exibidas são o TOTAL do lote. Você pode editar valor,
            vencimento e competência de qualquer parcela; cada item recebe a sua parte na proporção.
            A soma tem de fechar com o total do lote para o botão Salvar liberar.
          </span>
        </div>
      )}

      {useEditorV2 ? (
        <div className="p-2 space-y-2">
          <div className="text-[11px] font-medium text-muted-foreground/60">
            Editor de parcelas (beta)
          </div>
          <ParcelasEditor
            parcelas={editableParcelas.map((p, idx) => ({
              index: idx,
              dueDate: p.vencimento ? p.vencimento.slice(0, 10) : '',
              competenceDate: p.data_competencia ? p.data_competencia.slice(0, 10) : '',
              value: p.valor,
            }))}
            totalLote={batchTotal}
            onValueChange={(index, val) => {
              const digitsOnly = val.replace(/\D/g, '')
              const numericVal = digitsOnly ? parseInt(digitsOnly, 10) / 100 : 0
              setEditableParcelas((prev) => {
                const next = [...prev]
                if (next[index]) {
                  next[index] = {
                    ...next[index],
                    valor: numericVal,
                    edited: true,
                  }
                }
                return next
              })
              setManuallyEditedParcelas((prev) => {
                const next = new Set(prev)
                next.add(index)
                return next
              })
            }}
            onCompetenceDateChange={(index, val) => {
              setEditableParcelas((prev) => {
                const next = [...prev]
                if (next[index]) {
                  next[index] = {
                    ...next[index],
                    data_competencia: val || null,
                    edited: true,
                  }
                }
                return next
              })
              setManuallyEditedParcelas((prev) => {
                const next = new Set(prev)
                next.add(index)
                return next
              })
            }}
            onDueDateChange={(index, val) => {
              setEditableParcelas((prev) => {
                const next = [...prev]
                if (next[index]) {
                  next[index] = {
                    ...next[index],
                    vencimento: val || null,
                    edited: true,
                  }
                }
                return next
              })
              setManuallyEditedParcelas((prev) => {
                const next = new Set(prev)
                next.add(index)
                return next
              })
            }}
          />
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
                  // UMA LINHA POR PARCELA (10/12/2026).
                  //
                  // DEFEITO MEDIDO no lote do Gimba (2 itens x 3 parcelas
                  // = 6 registros): a grade abria com SEIS linhas e o
                  // cabeçalho dizia "1/6, 1/6, 2/6, 2/6..." — duas por
                  // parcela, cada uma com o valor de UM item. O rodapé
                  // fechava (R$ 403,79) mas o operador lia 6 parcelas.
                  //
                  // A hidratação continua com um item por REGISTRO (é o
                  // que o save precisa para gravar cada item na sua
                  // parcela). Aqui, só a EXIBIÇÃO agrupa por `numero`:
                  // uma linha por parcela, com a soma dos itens.
                  const gruposPorNumero = new Map<
                    number,
                    { numero: number; indices: number[]; valor: number }
                  >()
                  editableParcelas.forEach((p, i) => {
                    const num = Number(p.numero) || i + 1
                    const g = gruposPorNumero.get(num)
                    if (g) {
                      g.indices.push(i)
                      g.valor = Math.round((g.valor + (p.valor || 0)) * 100) / 100
                    } else {
                      gruposPorNumero.set(num, {
                        numero: num,
                        indices: [i],
                        valor: p.valor || 0,
                      })
                    }
                  })
                  const grupos = Array.from(gruposPorNumero.values()).sort(
                    (a, b) => a.numero - b.numero,
                  )
                  const totalParcelasGrupo = grupos.length
                  const sumParcelas = grupos.reduce((acc, g) => acc + g.valor, 0)
                  void editableParcelas
                  return grupos.map((grupo) => {
                    const idx = grupo.indices[0]
                    const parcela = {
                      ...editableParcelas[idx],
                      valor: grupo.valor,
                    }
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
                          {parcela.numero}/{totalParcelasGrupo}
                        </TableCell>
                        <TableCell className="py-1 px-1">
                          <Input
                            type="text"
                            inputMode="numeric"
                            maxLength={8}
                            placeholder="dd/mm/aa"
                            value={displayVenc}
                            onChange={(e) => {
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
                                setEditableParcelas((prev) =>
                                  recalculateFollowingInstallments(
                                    prev,
                                    idx,
                                    parsedIso,
                                    header.intervalo_dias,
                                  ),
                                )
                                setManuallyEditedParcelas((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                // FIX 11/11/2026: marca o vencimento como DIGITADO
                                // (âncora). Sem isso, o efeito de sincronização e
                                // o Recalcular tratavam a data como descartável.
                                setManuallyVctoParcelas((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                              }
                            }}
                            onBlur={() => {
                              const draft = parcelaDateDrafts[draftVencKey]
                              if (draft !== undefined) {
                                const parsedIso = parseDateShort(draft)
                                if (parsedIso) {
                                  const currentIso = parcela.vencimento
                                    ? parcela.vencimento.slice(0, 10)
                                    : null
                                  if (parsedIso !== currentIso) {
                                    setEditableParcelas((prev) =>
                                      recalculateFollowingInstallments(
                                        prev,
                                        idx,
                                        parsedIso,
                                        header.intervalo_dias,
                                      ),
                                    )
                                    setManuallyEditedParcelas((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                    setManuallyVctoParcelas((prev) => {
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
                              'bg-white',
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
                            onChange={(e) => {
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
                                setManuallyEditedParcelas((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                setManuallyDatedParcelas((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                              }
                            }}
                            onBlur={() => {
                              const draft = parcelaDateDrafts[draftCompKey]
                              if (draft !== undefined) {
                                const parsedIso = parseDateShort(draft)
                                if (parsedIso) {
                                  const currentIso = parcela.data_competencia
                                    ? parcela.data_competencia.slice(0, 10)
                                    : null
                                  if (parsedIso !== currentIso) {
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
                                    setManuallyEditedParcelas((prev) => {
                                      const next = new Set(prev)
                                      next.add(idx)
                                      return next
                                    })
                                    setManuallyDatedParcelas((prev) => {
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
                              'bg-white',
                            )}
                            aria-label={`Competência parcela ${parcela.numero}`}
                          />
                        </TableCell>
                        <TableCell className="py-1 px-1 text-right w-[86px]">
                          <Input
                            type="text"
                            inputMode="decimal"
                            placeholder="0,00"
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
                              const digitsOnly = e.target.value.replace(/\D/g, '')
                              if (!digitsOnly) {
                                setParcelaValueDrafts((prev) => ({
                                  ...prev,
                                  [idx]: '',
                                }))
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
                                setManuallyEditedParcelas((prev) => {
                                  const next = new Set(prev)
                                  next.add(idx)
                                  return next
                                })
                                setManuallyValuedParcelas((prev) => {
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

                              setParcelaValueDrafts((prev) => ({
                                ...prev,
                                [idx]: masked,
                              }))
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
                              setManuallyEditedParcelas((prev) => {
                                const next = new Set(prev)
                                next.add(idx)
                                return next
                              })
                              setManuallyValuedParcelas((prev) => {
                                const next = new Set(prev)
                                next.add(idx)
                                return next
                              })
                            }}
                            onBlur={() => {
                              setParcelaValueDrafts((prev) => {
                                const next = { ...prev }
                                delete next[idx]
                                return next
                              })
                            }}
                            className={cn(
                              'h-7 text-[11px] font-mono font-semibold text-right px-1.5 py-0.5 w-full border-stone-200 text-stone-900 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                              'bg-white',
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

  // Renderiza no hospedeiro da coluna esquerda quando ele existir;
  // sem hospedeiro (painel isolado), mantém no próprio painel.
  // Na EDIÇÃO, o host próprio tem prioridade: o host da criação
  // continua montado (bloco de rateio) e disputava o mesmo slot,
  // fazendo o portal cair num <div> de 5px que ninguém vê.
  const hostDoCard = parcelasHostEdicao || parcelasHost
  return hostDoCard ? ReactDOM.createPortal(parcelasCard, hostDoCard) : parcelasCard
}
