import React, { useState } from 'react'
import { X, Loader2, AlertCircle } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { MovimentacaoCaixa } from '@/types/caixa'

interface RejeitarModalProps {
  movimentacao: MovimentacaoCaixa | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (id: string, motivo: string) => Promise<void>
}

export const RejeitarModal: React.FC<RejeitarModalProps> = ({
  movimentacao,
  open,
  onOpenChange,
  onConfirm,
}) => {
  const [motivo, setMotivo] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleOpenChange = (val: boolean) => {
    if (submitting) return
    if (!val) {
      setMotivo('')
    }
    onOpenChange(val)
  }

  const handleConfirm = async () => {
    if (!movimentacao || !motivo.trim()) return
    setSubmitting(true)
    try {
      await onConfirm(movimentacao.id, motivo.trim())
      setMotivo('')
      onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  const isMotivoEmpty = !motivo.trim()

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#6a1228] flex items-center gap-2">
            <AlertCircle className="w-5 h-5 text-[#DC2626]" />
            Rejeitar movimentação
          </DialogTitle>
          <DialogDescription className="text-xs text-[#2e6073]">
            Informe o motivo da rejeição desta movimentação. Esta justificativa ficará registrada no
            sistema.
          </DialogDescription>
        </DialogHeader>

        <div className="py-2 space-y-3">
          {movimentacao && (
            <div className="bg-[#f6f1ea] border border-[#a7c5c9] rounded-lg p-3 text-xs text-[#6a1228] space-y-1">
              <div>
                <span className="font-semibold text-[#6a1228]">Movimentação:</span>{' '}
                {movimentacao.descricao}
              </div>
              <div>
                <span className="font-semibold text-[#6a1228]">Valor:</span>{' '}
                {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
                  movimentacao.valor,
                )}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="motivo-rejeicao" className="text-xs font-semibold text-[#6a1228]">
              Motivo da rejeição <span className="text-[#DC2626]">*</span>
            </Label>
            <Textarea
              id="motivo-rejeicao"
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex: Documento fiscal ausente, valor em desacordo com a nota..."
              rows={4}
              className="text-sm bg-white resize-none"
              disabled={submitting}
              autoFocus
            />
            {isMotivoEmpty && (
              <p className="text-[11px] text-[#2e6073]">
                O motivo é obrigatório para confirmar a rejeição.
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => handleOpenChange(false)}
            disabled={submitting}
            className="min-h-[44px]"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={submitting || isMotivoEmpty}
            className="bg-[#DC2626] hover:bg-[#B91C1C] text-white min-h-[44px]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Rejeitando...
              </>
            ) : (
              <>
                <X className="w-4 h-4 mr-1.5" />
                Rejeitar
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
