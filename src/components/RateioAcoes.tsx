import React, { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ToastAction } from '@/components/ui/toast'
import { useToast } from '@/hooks/use-toast'
import {
  excluirLancamentoRateioCompleto,
  isLancamentoRateioParcela,
} from '@/services/lancamentosRateio'
import type { Lancamento } from '@/services/lancamentos'
import { Loader2, MoreVertical, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'

// Export do alias solicitado no contexto da task: excluirLancamentoRateio
export const excluirLancamentoRateio = excluirLancamentoRateioCompleto

export type RateioLancamentoItem =
  | Lancamento
  | {
      id?: string
      origem_rateio?: string | null
      is_rateio_master?: boolean | null
      [key: string]: unknown
    }

export interface RateioBadgeProps {
  lancamento?: RateioLancamentoItem | null
  registro?: RateioLancamentoItem | null
  className?: string
}

/**
 * Export 1: RateioBadge
 * Renderiza um badge discreto com o texto "Rateio" quando o registro tem origem_rateio preenchido e is_rateio_master false.
 * Não renderiza nada caso contrário.
 */
export function RateioBadge({ lancamento, registro, className }: RateioBadgeProps) {
  const item = registro ?? lancamento
  if (!item || typeof item !== 'object') {
    return null
  }

  const rawOrigem =
    'origem_rateio' in item ? (item as { origem_rateio?: unknown }).origem_rateio : null
  const safeOrigem = typeof rawOrigem === 'string' ? rawOrigem.trim() : ''
  if (!safeOrigem) {
    return null
  }

  if (
    !isLancamentoRateioParcela({
      is_rateio_master: Boolean((item as { is_rateio_master?: boolean }).is_rateio_master),
      origem_rateio: safeOrigem,
    })
  ) {
    return null
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        'text-[10px] font-medium border-stone-300 bg-stone-100 text-stone-700 py-0 px-1.5 shrink-0',
        className,
      )}
    >
      Rateio
    </Badge>
  )
}

export interface ExcluirRateioActionProps {
  lancamento?: RateioLancamentoItem | null
  registro?: RateioLancamentoItem | null
  onDeleted?: () => void
  className?: string
}

/**
 * Export 2: ExcluirRateioAction
 * Renderiza um item de ação rotulado "Excluir rateio completo" de modo a funcionar tanto
 * no menu de ações do desktop quanto no do mobile. Não renderiza nada quando o registro não é parcela.
 * Renderiza como DropdownMenu independente com trigger MoreVertical caso não esteja dentro de outro menu,
 * garantindo integração transparente em qualquer layout.
 */
export function ExcluirRateioAction({
  lancamento,
  registro,
  onDeleted,
  className,
}: ExcluirRateioActionProps) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const { toast } = useToast()

  const item = registro ?? lancamento
  if (!item || typeof item !== 'object') {
    return null
  }

  const rawOrigem =
    'origem_rateio' in item ? (item as { origem_rateio?: unknown }).origem_rateio : null
  const safeOrigem = typeof rawOrigem === 'string' ? rawOrigem.trim() : ''
  if (!safeOrigem) {
    return null
  }

  if (
    !isLancamentoRateioParcela({
      is_rateio_master: Boolean((item as { is_rateio_master?: boolean }).is_rateio_master),
      origem_rateio: safeOrigem,
    })
  ) {
    return null
  }

  const handleExcluir = async () => {
    const mestreId = safeOrigem
    if (!mestreId) return

    setLoading(true)
    try {
      await excluirLancamentoRateio(mestreId)
      setOpen(false)
      toast({
        title: 'Rateio excluído',
        description: 'O rateio completo e todas as suas parcelas foram excluídos com sucesso.',
      })
      onDeleted?.()
    } catch (error) {
      console.error('Erro ao excluir rateio completo:', error)
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir rateio',
        description: 'Não foi possível excluir o rateio completo.',
        action: (
          <ToastAction altText="Tentar novamente" onClick={handleExcluir}>
            Tentar novamente
          </ToastAction>
        ),
      })
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(
              'h-7 w-7 text-stone-500 hover:text-stone-800 hover:bg-stone-100',
              className,
            )}
            title="Ações do rateio"
            aria-label="Ações do rateio"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault()
              setOpen(true)
            }}
            disabled={loading}
            className="text-rose-600 focus:text-rose-700 focus:bg-rose-50 cursor-pointer text-xs font-medium"
          >
            <Trash2 className="mr-2 h-3.5 w-3.5 text-rose-600" />
            <span>Excluir rateio completo</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open} onOpenChange={(val) => !loading && setOpen(val)}>
        <DialogContent onClick={(e) => e.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Excluir rateio completo</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir o rateio completo e todas as suas parcelas? Esta ação
              não pode ser desfeita.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              disabled={loading}
              onClick={() => setOpen(false)}
            >
              Cancelar
            </Button>
            <Button type="button" variant="destructive" disabled={loading} onClick={handleExcluir}>
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Excluindo...
                </>
              ) : (
                'Excluir'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
