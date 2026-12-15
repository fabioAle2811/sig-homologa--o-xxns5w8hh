import React, { useState } from 'react'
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
import { AlertTriangle, Loader2 } from 'lucide-react'
import { formatCurrencyValue } from '@/lib/mascara-moeda'
import type { FechamentoEstoque } from '@/types/estoque'
import type { Filial } from '@/types/inventory'

interface CancelarFechamentoDialogProps {
  fechamento: FechamentoEstoque | null
  filiais: Filial[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirmCancelar: (id: string, motivo: string) => Promise<void>
}

export const CancelarFechamentoDialog: React.FC<CancelarFechamentoDialogProps> = ({
  fechamento,
  filiais,
  open,
  onOpenChange,
  onConfirmCancelar,
}) => {
  const [motivo, setMotivo] = useState('')
  const [loading, setLoading] = useState(false)

  if (!fechamento) return null

  const filialNome = (() => {
    const f = filiais.find((it) => it.id === fechamento.filial)
    return f ? f.nome_fantasia || f.nome : fechamento.filial || 'Sem filial'
  })()

  const formatRef = (refStr: string): string => {
    if (!refStr) return '—'
    const parts = refStr.split('-')
    if (parts.length === 2) {
      return `${parts[1]}/${parts[0]}`
    }
    return refStr
  }

  const handleConfirm = async () => {
    setLoading(true)
    try {
      await onConfirmCancelar(fechamento.id, motivo.trim())
      setMotivo('')
      onOpenChange(false)
    } finally {
      setLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !loading && onOpenChange(v)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="w-5 h-5" />
            <DialogTitle className="text-base font-bold">
              Cancelar Fechamento Consolidado
            </DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground pt-1">
            Esta ação marcará o fechamento como{' '}
            <strong className="text-foreground">Cancelado</strong>. O histórico e os itens
            congelados serão preservados para auditoria, mas o fechamento não será considerado em
            comparações ativas.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Resumo do Fechamento a ser cancelado */}
          <div className="p-3 rounded-lg bg-muted/40 border border-border text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Referência:</span>
              <span className="font-semibold text-foreground">
                {formatRef(fechamento.referencia)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Filial:</span>
              <span className="font-medium text-foreground">{filialNome}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Valor total:</span>
              <span className="font-mono font-medium text-foreground">
                {formatCurrencyValue(fechamento.valor_total, true) || 'R$ 0,00'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Itens congelados:</span>
              <span className="font-mono text-foreground">{fechamento.itens_total ?? 0}</span>
            </div>
          </div>

          {/* Campo opcional de motivo */}
          <div className="space-y-1.5">
            <Label htmlFor="motivo-cancelamento" className="text-xs font-medium">
              Motivo do cancelamento (opcional)
            </Label>
            <Textarea
              id="motivo-cancelamento"
              placeholder="Descreva o motivo pelo qual este fechamento está sendo cancelado..."
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              disabled={loading}
              rows={3}
              className="text-xs resize-none placeholder:text-muted-foreground/45"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={loading}
            className="min-h-[44px] sm:min-h-0"
          >
            Voltar
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={loading}
            className="min-h-[44px] sm:min-h-0"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Cancelando...
              </>
            ) : (
              'Confirmar cancelamento'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
