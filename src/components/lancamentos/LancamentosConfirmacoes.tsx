// LancamentosConfirmacoes — diálogos de confirmação da tela /lancamentos (exclusão em massa, recorrência, divergência de conta, desconciliação, rejeição de NF)
// (Onda 2c, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam na página.
import type React from 'react'
import { AlertTriangle, Loader2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import type { Lancamento } from '@/types/lancamentos'

export interface LancamentosConfirmacaoExclusaoEmMassaProps {
  bulkDeleteConfirmOpen: boolean
  setBulkDeleteConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  bulkDeleting: boolean
  eligibleExcluirItems: Lancamento[]
  eligibleExcluirTotalValor: number
  handleExecuteBulkDelete: () => Promise<void>
  formatCurrency: (val: number) => string
}

export function LancamentosConfirmacaoExclusaoEmMassa({
  bulkDeleteConfirmOpen,
  setBulkDeleteConfirmOpen,
  bulkDeleting,
  eligibleExcluirItems,
  eligibleExcluirTotalValor,
  handleExecuteBulkDelete,
  formatCurrency,
}: LancamentosConfirmacaoExclusaoEmMassaProps) {
  return (
    <>
      {/* AlertDialog de Exclusão em Massa */}
      <AlertDialog
        open={bulkDeleteConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleting) setBulkDeleteConfirmOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir {eligibleExcluirItems.length} lançamento(s) permanentemente?
            </AlertDialogTitle>
            <AlertDialogDescription className="space-y-2">
              <span>
                Esta ação é definitiva e removerá os {eligibleExcluirItems.length} registro(s)
                elegíveis da coleção de lançamentos.
              </span>
              <span className="block font-medium text-stone-800">
                Somatório dos valores a excluir: {formatCurrency(eligibleExcluirTotalValor)}
              </span>
              <span className="block text-xs text-rose-600">
                Atenção: esta exclusão não poderá ser desfeita.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={bulkDeleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleExecuteBulkDelete}
              disabled={bulkDeleting || eligibleExcluirItems.length === 0}
              className="bg-rose-600 hover:bg-rose-700 text-white focus:ring-rose-600"
            >
              {bulkDeleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Excluindo…
                </>
              ) : (
                <>
                  <Trash2 className="w-4 h-4 mr-2" />
                  Sim, excluir {eligibleExcluirItems.length} lançamento(s)
                </>
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export interface LancamentosConfirmacaoPararRecorrenciaProps {
  stopRecorrenciaTarget: Lancamento | null
  setStopRecorrenciaTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  stoppingRecorrencia: boolean
  handleConfirmPararRecorrencia: () => Promise<void>
}

export function LancamentosConfirmacaoPararRecorrencia({
  stopRecorrenciaTarget,
  setStopRecorrenciaTarget,
  stoppingRecorrencia,
  handleConfirmPararRecorrencia,
}: LancamentosConfirmacaoPararRecorrenciaProps) {
  return (
    <>
      {/* Diálogo de confirmação para Parar recorrência */}
      <Dialog
        open={Boolean(stopRecorrenciaTarget)}
        onOpenChange={(open) => {
          if (!open && !stoppingRecorrencia) {
            setStopRecorrenciaTarget(null)
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Parar recorrência</DialogTitle>
            <DialogDescription className="text-stone-600 pt-2">
              Isso impede a geração de novas ocorrências desta série. O histórico já gerado será
              mantido. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={stoppingRecorrencia}
              onClick={() => setStopRecorrenciaTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={stoppingRecorrencia}
              onClick={() => {
                void handleConfirmPararRecorrencia()
              }}
              className="gap-2"
            >
              {stoppingRecorrencia && <Loader2 className="w-4 h-4 animate-spin" />}
              Parar recorrência
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export interface LancamentosConfirmacaoRetomarSerieProps {
  retomarRecorrenciaTarget: Lancamento | null
  setRetomarRecorrenciaTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  retomandoRecorrencia: boolean
  handleConfirmRetomarRecorrencia: () => Promise<void>
}

export function LancamentosConfirmacaoRetomarSerie({
  retomarRecorrenciaTarget,
  setRetomarRecorrenciaTarget,
  retomandoRecorrencia,
  handleConfirmRetomarRecorrencia,
}: LancamentosConfirmacaoRetomarSerieProps) {
  return (
    <>
      {/* Diálogo de confirmação para Retomar série (Fábio 08/11) */}
      <Dialog
        open={Boolean(retomarRecorrenciaTarget)}
        onOpenChange={(open) => {
          if (!open && !retomandoRecorrencia) {
            setRetomarRecorrenciaTarget(null)
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Retomar série</DialogTitle>
            <DialogDescription className="text-stone-600 pt-2">
              A série volta a gerar ocorrências no próximo ciclo do motor (03h). O histórico
              permanece intacto. Deseja continuar?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0 pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={retomandoRecorrencia}
              onClick={() => setRetomarRecorrenciaTarget(null)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              disabled={retomandoRecorrencia}
              onClick={() => {
                void handleConfirmRetomarRecorrencia()
              }}
              className="gap-2"
            >
              {retomandoRecorrencia && <Loader2 className="w-4 h-4 animate-spin" />}
              Retomar série
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export interface LancamentosAlertaDivergenciaContaProps {
  divergenceAlertOpen: boolean
  setDivergenceAlertOpen: React.Dispatch<React.SetStateAction<boolean>>
  liquidandoLancamento: boolean
  executeLiquidar: () => Promise<void>
}

export function LancamentosAlertaDivergenciaConta({
  divergenceAlertOpen,
  setDivergenceAlertOpen,
  liquidandoLancamento,
  executeLiquidar,
}: LancamentosAlertaDivergenciaContaProps) {
  return (
    <>
      {/* Alerta de Divergência de Conta */}
      <AlertDialog
        open={divergenceAlertOpen}
        onOpenChange={(open) => {
          if (!open && !liquidandoLancamento) {
            setDivergenceAlertOpen(false)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Atenção
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              Deseja liquidar em conta diferente do Lançamento? Todos os títulos assumirão a mesma
              conta e data de liquidação.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={liquidandoLancamento}
              onClick={() => {
                setDivergenceAlertOpen(false)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={liquidandoLancamento}
              onClick={() => {
                setDivergenceAlertOpen(false)
                void executeLiquidar()
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-[#C2410C] hover:bg-[#9A3412] text-white"
            >
              Liquidar e alterar conta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export interface LancamentosConfirmacaoDesconciliacaoProps {
  desconciliarConfirmOpen: boolean
  setDesconciliarConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  desconciliarTarget: Lancamento | null
  setDesconciliarTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  desconciliandoId: string | null
  handleDesconciliarLancamento: (item: Lancamento) => Promise<void>
}

export function LancamentosConfirmacaoDesconciliacao({
  desconciliarConfirmOpen,
  setDesconciliarConfirmOpen,
  desconciliarTarget,
  setDesconciliarTarget,
  desconciliandoId,
  handleDesconciliarLancamento,
}: LancamentosConfirmacaoDesconciliacaoProps) {
  return (
    <>
      {/* CONFIRMAÇÃO DE DESCONCILIAÇÃO (CONCILIAÇÃO ÓRFÃ) */}
      <AlertDialog
        open={desconciliarConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !desconciliandoId) {
            setDesconciliarConfirmOpen(false)
            setDesconciliarTarget(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500" />
              Desconciliar lançamento
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              O vínculo de conciliação será removido e o lançamento voltará para a fila de
              conferência. Nenhum outro campo será alterado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={Boolean(desconciliandoId)}
              onClick={() => {
                setDesconciliarConfirmOpen(false)
                setDesconciliarTarget(null)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={Boolean(desconciliandoId) || !desconciliarTarget}
              onClick={async () => {
                if (!desconciliarTarget) return
                const target = desconciliarTarget
                await handleDesconciliarLancamento(target)
                setDesconciliarConfirmOpen(false)
                setDesconciliarTarget(null)
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-amber-600 hover:bg-amber-700 text-white"
            >
              {desconciliandoId ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  <span>Desconciliando...</span>
                </>
              ) : (
                'Confirmar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

export interface LancamentosConfirmacaoRejeicaoProps {
  rejectConfirmOpen: boolean
  setRejectConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  rejectTarget: Lancamento | null
  setRejectTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  rejecting: boolean
  handleConfirmRejeitar: () => Promise<void>
}

export function LancamentosConfirmacaoRejeicao({
  rejectConfirmOpen,
  setRejectConfirmOpen,
  rejectTarget,
  setRejectTarget,
  rejecting,
  handleConfirmRejeitar,
}: LancamentosConfirmacaoRejeicaoProps) {
  return (
    <>
      {/* CONFIRMAÇÃO DE REJEIÇÃO DE NOTA FISCAL RASCUNHO */}
      <AlertDialog
        open={rejectConfirmOpen}
        onOpenChange={(open) => {
          if (!open && !rejecting) {
            setRejectConfirmOpen(false)
            setRejectTarget(null)
          }
        }}
      >
        <AlertDialogContent className="max-w-md w-full p-6 text-stone-900">
          <AlertDialogHeader className="space-y-2">
            <AlertDialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-600" />
              Rejeitar Lançamento
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-stone-600">
              Deseja rejeitar este lançamento? A nota será removida.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-0 pt-4">
            <AlertDialogCancel
              disabled={rejecting}
              onClick={() => {
                setRejectConfirmOpen(false)
                setRejectTarget(null)
              }}
              className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
            >
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={rejecting || !rejectTarget}
              onClick={() => {
                void handleConfirmRejeitar()
              }}
              className="h-11 min-h-[44px] px-5 font-semibold bg-rose-600 hover:bg-rose-700 text-white"
            >
              {rejecting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin mr-1.5" />
                  <span>Removendo...</span>
                </>
              ) : (
                'Rejeitar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
