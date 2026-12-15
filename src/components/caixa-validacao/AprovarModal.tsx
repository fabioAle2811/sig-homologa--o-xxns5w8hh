import React, { useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type { MovimentacaoCaixa } from '@/types/caixa'
import { getTipoLancamentoFromMovimentacao } from '@/services/caixaValidacaoService'

interface AprovarModalProps {
  movimentacao: MovimentacaoCaixa | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (mov: MovimentacaoCaixa) => Promise<void>
}

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val)
}

const formatDate = (dateStr: string): string => {
  if (!dateStr) return '-'
  const [year, month, day] = dateStr.slice(0, 10).split('-')
  if (!year || !month || !day) return dateStr
  return `${day}/${month}/${year}`
}

export const AprovarModal: React.FC<AprovarModalProps> = ({
  movimentacao,
  open,
  onOpenChange,
  onConfirm,
}) => {
  const [submitting, setSubmitting] = useState(false)

  if (!movimentacao) return null

  const tipoLancamento = getTipoLancamentoFromMovimentacao(movimentacao.tipo)

  // Resolve o nome da filial a partir do registro expandido
  const caixaObj = movimentacao.expand?.caixa as
    | {
        filial?: string | { id: string; nome: string }
        expand?: { filial?: { id: string; nome: string } }
      }
    | undefined

  const filial =
    caixaObj?.expand?.filial?.nome ||
    (typeof caixaObj?.filial === 'object' && caixaObj.filial?.nome) ||
    (typeof caixaObj?.filial === 'string' ? caixaObj.filial : '') ||
    'Santo Disco'

  const contaNome = movimentacao.expand?.plano_conta?.nome || 'Não informado'
  const favorecidoNome = movimentacao.expand?.fornecedor?.nome
  const contaPagamentoNome = movimentacao.expand?.conta_pagamento?.nome

  const handleConfirm = async () => {
    setSubmitting(true)
    try {
      await onConfirm(movimentacao)
      onOpenChange(false)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(val) => !submitting && onOpenChange(val)}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold text-[#6a1228]">
            Aprovar e lançar no financeiro
          </DialogTitle>
          <DialogDescription className="text-xs text-[#2e6073]">
            Confira a prévia do lançamento financeiro que será criado automaticamente a partir desta
            movimentação.
          </DialogDescription>
        </DialogHeader>

        <div className="py-3 space-y-3">
          <div className="bg-[#f6f1ea] border border-[#a7c5c9] rounded-lg p-3.5 space-y-2.5 text-xs">
            <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
              <span className="text-[#2e6073] font-medium">Data:</span>
              <span className="font-semibold text-[#6a1228]">{formatDate(movimentacao.data)}</span>
            </div>

            <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
              <span className="text-[#2e6073] font-medium">Tipo:</span>
              <Badge
                variant="outline"
                className={
                  tipoLancamento === 'Credito'
                    ? 'bg-[#ECFDF5] text-[#059669] border-[#A7F3D0]'
                    : 'bg-[#FEF2F2] text-[#DC2626] border-[#FECACA]'
                }
              >
                {tipoLancamento === 'Credito' ? 'Crédito' : 'Débito'}
              </Badge>
            </div>

            <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
              <span className="text-[#2e6073] font-medium">Valor:</span>
              <span className="text-sm font-bold text-[#6a1228]">
                {formatCurrency(movimentacao.valor)}
              </span>
            </div>

            <div className="flex flex-col gap-1 pb-2 border-b border-[#a7c5c9]">
              <span className="text-[#2e6073] font-medium">Descrição:</span>
              <span className="font-medium text-[#6a1228] break-words">
                {movimentacao.descricao}
              </span>
            </div>

            <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
              <span className="text-[#2e6073] font-medium">Conta (Plano de Contas):</span>
              <span className="font-semibold text-[#6a1228] text-right truncate max-w-[240px]">
                {contaNome}
              </span>
            </div>

            {favorecidoNome && (
              <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
                <span className="text-[#2e6073] font-medium">Favorecido:</span>
                <span className="font-medium text-[#6a1228] text-right truncate max-w-[240px]">
                  {favorecidoNome}
                </span>
              </div>
            )}

            {contaPagamentoNome && (
              <div className="flex justify-between items-center pb-2 border-b border-[#a7c5c9]">
                <span className="text-[#2e6073] font-medium">Conta de Pagamento:</span>
                <span className="font-medium text-[#6a1228] text-right truncate max-w-[240px]">
                  {contaPagamentoNome}
                </span>
              </div>
            )}

            <div className="flex justify-between items-center">
              <span className="text-[#2e6073] font-medium">Filial:</span>
              <span className="font-semibold text-[#6a1228]">{filial}</span>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="min-h-[44px]"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={submitting}
            className="bg-[#059669] hover:bg-[#047857] text-white min-h-[44px]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Lançando...
              </>
            ) : (
              <>
                <Check className="w-4 h-4 mr-1.5" />
                Aprovar e lançar
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
