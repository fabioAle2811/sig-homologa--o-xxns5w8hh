// LoteDialogos — diálogos de confirmação e alerta (substituir lote, NF, duplicidade)
// (Onda 3b, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam no LancamentoLote.
import { formatCurrency, isoToBRDate } from './utilitarios'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import type { PossibleDuplicateMatch } from '@/services/lancamentos'
import type { Favorecido, FavorecidoCreateInput } from '@/types/favorecidos'
import type { LancamentoCreate } from '@/types/lancamentos'
import type { TipoFavorecido } from '@/types/tiposFavorecido'
import React from 'react'
import { FavorecidoDialog } from './FavorecidoDialogSobDemanda'

export interface LoteDialogosProps {
  commitPayloads: (payloadsToCreate: LancamentoCreate[]) => Promise<void>
  duplicateMatches: PossibleDuplicateMatch[]
  duplicateTotalCount: number
  executePdfImport: (pdfDataUrl: string) => Promise<void>
  executeXmlImport: (xmlContent: string) => Promise<void>
  favorecidoDialogOpen: boolean
  favorecidoEditingRecord: Favorecido
  favorecidoIsLoadingRecord: boolean
  favorecidoIsSubmitting: boolean
  handleSaveFavorecido: (formData: FavorecidoCreateInput) => Promise<void>
  nfeShockMatch: {
    documento: string
    favorecidoNome: string
    valor: number
    parcela: string
    data: string
  }
  pdfFileInputRef: React.RefObject<HTMLInputElement>
  pendingPayloadsToSaveRef: React.RefObject<LancamentoCreate[]>
  pendingPdfDataUrl: string
  pendingReplaceType: 'xml' | 'pdf'
  pendingXmlText: string
  setDuplicateMatches: React.Dispatch<React.SetStateAction<PossibleDuplicateMatch[]>>
  setDuplicateTotalCount: React.Dispatch<React.SetStateAction<number>>
  setFavorecidoDialogOpen: React.Dispatch<React.SetStateAction<boolean>>
  setNfeShockMatch: React.Dispatch<
    React.SetStateAction<{
      documento: string
      favorecidoNome: string
      valor: number
      parcela: string
      data: string
    }>
  >
  setPendingPdfDataUrl: React.Dispatch<React.SetStateAction<string>>
  setPendingXmlText: React.Dispatch<React.SetStateAction<string>>
  setShowDuplicatesDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowNfeShockDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowReplaceDialog: React.Dispatch<React.SetStateAction<boolean>>
  showDuplicatesDialog: boolean
  showNfeShockDialog: boolean
  showReplaceDialog: boolean
  tiposFavorecidoList: TipoFavorecido[]
  tiposFavorecidoMap: Map<string, TipoFavorecido>
  xmlFileInputRef: React.RefObject<HTMLInputElement>
}

export function LoteDialogos({
  commitPayloads,
  duplicateMatches,
  duplicateTotalCount,
  executePdfImport,
  executeXmlImport,
  favorecidoDialogOpen,
  favorecidoEditingRecord,
  favorecidoIsLoadingRecord,
  favorecidoIsSubmitting,
  handleSaveFavorecido,
  nfeShockMatch,
  pdfFileInputRef,
  pendingPayloadsToSaveRef,
  pendingPdfDataUrl,
  pendingReplaceType,
  pendingXmlText,
  setDuplicateMatches,
  setDuplicateTotalCount,
  setFavorecidoDialogOpen,
  setNfeShockMatch,
  setPendingPdfDataUrl,
  setPendingXmlText,
  setShowDuplicatesDialog,
  setShowNfeShockDialog,
  setShowReplaceDialog,
  showDuplicatesDialog,
  showNfeShockDialog,
  showReplaceDialog,
  tiposFavorecidoList,
  tiposFavorecidoMap,
  xmlFileInputRef,
}: LoteDialogosProps) {
  return (
    <>
      {/* Diálogo de confirmação para substituição do lote atual por dados do XML ou PDF */}
      <AlertDialog open={showReplaceDialog} onOpenChange={setShowReplaceDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Substituir lote atual?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingReplaceType === 'pdf'
                ? 'O lote atual será substituído pelos dados do PDF. Deseja continuar?'
                : 'O lote atual será substituído pelos dados do XML. Deseja continuar?'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                setPendingXmlText(null)
                setPendingPdfDataUrl(null)
                setShowReplaceDialog(false)
                if (xmlFileInputRef.current) {
                  xmlFileInputRef.current.value = ''
                }
                if (pdfFileInputRef.current) {
                  pdfFileInputRef.current.value = ''
                }
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (pendingReplaceType === 'pdf') {
                  const dataToImport = pendingPdfDataUrl
                  setPendingPdfDataUrl(null)
                  setShowReplaceDialog(false)
                  if (dataToImport) {
                    await executePdfImport(dataToImport)
                  }
                } else {
                  const textToImport = pendingXmlText
                  setPendingXmlText(null)
                  setShowReplaceDialog(false)
                  if (textToImport) {
                    await executeXmlImport(textToImport)
                  }
                }
              }}
            >
              Sim, substituir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Diálogo inline de Favorecido */}
      <FavorecidoDialog
        open={favorecidoDialogOpen}
        onOpenChange={setFavorecidoDialogOpen}
        favorecido={favorecidoEditingRecord}
        activeTipos={tiposFavorecidoList}
        tiposMap={tiposFavorecidoMap}
        onSubmit={handleSaveFavorecido}
        submitting={favorecidoIsSubmitting || favorecidoIsLoadingRecord}
      />

      {/* Diálogo de confirmação para choque de NF com rascunho automático ativo */}
      <AlertDialog
        open={showNfeShockDialog}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setShowNfeShockDialog(false)
            setNfeShockMatch(null)
            pendingPayloadsToSaveRef.current = null
          }
        }}
      >
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-amber-600 font-bold tracking-wide">
              Possível duplicata de NF
            </AlertDialogTitle>
            <AlertDialogDescription className="text-stone-700 text-sm space-y-3">
              {nfeShockMatch && (
                <div className="bg-amber-50/70 border border-amber-200/80 rounded-lg p-3 text-xs space-y-1.5 text-stone-800">
                  <div>
                    <span className="font-semibold text-stone-900">Nota Fiscal:</span>{' '}
                    {nfeShockMatch.documento}
                  </div>
                  <div>
                    <span className="font-semibold text-stone-900">Favorecido:</span>{' '}
                    {nfeShockMatch.favorecidoNome}
                  </div>
                  <div>
                    <span className="font-semibold text-stone-900">Valor:</span>{' '}
                    {formatCurrency(nfeShockMatch.valor)}
                  </div>
                  <div>
                    <span className="font-semibold text-stone-900">Parcela:</span>{' '}
                    {nfeShockMatch.parcela}
                  </div>
                  <div>
                    <span className="font-semibold text-stone-900">Data:</span> {nfeShockMatch.data}
                  </div>
                </div>
              )}
              <p>
                Já existe um rascunho automático ativo desta nota. Salvar novamente pode criar
                duplicata na DRE.
              </p>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel
              autoFocus
              onClick={() => {
                setShowNfeShockDialog(false)
                setNfeShockMatch(null)
                pendingPayloadsToSaveRef.current = null
              }}
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-primary hover:bg-[#731e34] text-primary-foreground"
              onClick={async () => {
                const payloads = pendingPayloadsToSaveRef.current
                setShowNfeShockDialog(false)
                setNfeShockMatch(null)
                pendingPayloadsToSaveRef.current = null
                if (payloads && payloads.length > 0) {
                  await commitPayloads(payloads)
                }
              }}
            >
              Salvar mesmo assim
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Diálogo de ALERTA no estilo F360 para possível duplicidade */}
      <AlertDialog
        open={showDuplicatesDialog}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            // Fechar via escape ou clique fora aborta o salvamento sem gravar nada
            setShowDuplicatesDialog(false)
            setDuplicateMatches([])
            setDuplicateTotalCount(0)
            pendingPayloadsToSaveRef.current = null
          }
        }}
      >
        <AlertDialogContent className="max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-amber-600 font-bold tracking-wide">
              ALERTA
            </AlertDialogTitle>
            <AlertDialogDescription className="text-stone-700 text-sm space-y-3">
              <p>
                Foi encontrado um possível lançamento duplicado (mesmo documento, valor, filial e
                favorecido). Deseja continuar mesmo assim?
              </p>
              {duplicateMatches.length > 0 && (
                <div className="bg-stone-50 border border-stone-200 rounded-lg p-3 space-y-2 text-xs">
                  <div className="font-semibold text-stone-800">
                    Lançamento(s) similar(es) encontrado(s):
                  </div>
                  <ul className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {duplicateMatches.map((m) => {
                      const dateFormatted = isoToBRDate(m.data) || m.data || '-'
                      const favDisplay = m.favorecidoNome || 'Favorecido não informado'
                      const docDisplay = m.documento ? `Doc: ${m.documento}` : 'Sem documento'
                      const valDisplay = formatCurrency(m.valor)
                      return (
                        <li
                          key={m.id}
                          className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 border-b border-stone-200/70 pb-1.5 last:border-b-0 last:pb-0 text-stone-700"
                        >
                          <div className="min-w-0 flex-1 break-words">
                            <span className="font-medium text-stone-900">{dateFormatted}</span>
                            {' — '}
                            <span>{favDisplay}</span>
                            {m.filial ? ` (${m.filial})` : ''}
                            {' · '}
                            <span className="text-stone-500 font-mono break-all">{docDisplay}</span>
                          </div>
                          <span className="font-semibold text-stone-900 shrink-0 sm:pt-0.5">
                            {valDisplay}
                          </span>
                        </li>
                      )
                    })}
                  </ul>
                  {duplicateTotalCount > duplicateMatches.length && (
                    <p className="text-[11px] text-stone-500 italic pt-1">
                      e {duplicateTotalCount - duplicateMatches.length} outro(s) lançamento(s)
                      similar(es)
                    </p>
                  )}
                </div>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel
              onClick={() => {
                setShowDuplicatesDialog(false)
                setDuplicateMatches([])
                setDuplicateTotalCount(0)
                pendingPayloadsToSaveRef.current = null
              }}
            >
              Não
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-primary hover:bg-[#731e34] text-primary-foreground"
              onClick={async () => {
                const payloads = pendingPayloadsToSaveRef.current
                setShowDuplicatesDialog(false)
                setDuplicateMatches([])
                setDuplicateTotalCount(0)
                pendingPayloadsToSaveRef.current = null
                if (payloads && payloads.length > 0) {
                  await commitPayloads(payloads)
                }
              }}
            >
              Sim, continuar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
