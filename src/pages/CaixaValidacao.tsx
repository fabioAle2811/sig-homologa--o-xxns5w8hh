import React, { useState } from 'react'
import { useValidacaoCaixa } from '@/hooks/use-validacao-caixa'
import { ValidacaoHeader } from '@/components/caixa-validacao/ValidacaoHeader'
import { ValidacaoFiltrosBar } from '@/components/caixa-validacao/ValidacaoFiltrosBar'
import { ValidacaoLista } from '@/components/caixa-validacao/ValidacaoLista'
import { ValidacaoSkeleton } from '@/components/caixa-validacao/ValidacaoSkeleton'
import { ValidacaoEmptyState } from '@/components/caixa-validacao/ValidacaoEmptyState'
import { AcessoNegadoState } from '@/components/caixa-validacao/AcessoNegadoState'
import { AprovarModal } from '@/components/caixa-validacao/AprovarModal'
import { RejeitarModal } from '@/components/caixa-validacao/RejeitarModal'
import { toast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import type { MovimentacaoCaixa } from '@/types/caixa'

export default function CaixaValidacao() {
  const {
    status,
    filiais,
    filteredMovimentacoes,
    totalPendentes,
    hasAccess,
    filtros,
    setFiltros,
    refetch,
    aprovar,
    rejeitar,
    actionLoadingId,
  } = useValidacaoCaixa()

  const [modalAprovarOpen, setModalAprovarOpen] = useState(false)
  const [modalRejeitarOpen, setModalRejeitarOpen] = useState(false)
  const [selectedMov, setSelectedMov] = useState<MovimentacaoCaixa | null>(null)

  // Guard de Acesso: apenas admin, financeiro ou gerente_filial
  if (!hasAccess) {
    return <AcessoNegadoState />
  }

  const handleOpenAprovar = (mov: MovimentacaoCaixa) => {
    setSelectedMov(mov)
    setModalAprovarOpen(true)
  }

  const handleOpenRejeitar = (mov: MovimentacaoCaixa) => {
    setSelectedMov(mov)
    setModalRejeitarOpen(true)
  }

  const handleConfirmAprovar = async (mov: MovimentacaoCaixa) => {
    try {
      await aprovar(mov)
      toast({
        title: 'Movimentação aprovada e lançada no financeiro',
      })
    } catch {
      toast({
        title: 'Não foi possível lançar a movimentação no financeiro',
        variant: 'destructive',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => handleConfirmAprovar(mov)}>
            Tentar novamente
          </ToastAction>
        ),
      })
      throw new Error('Falha ao aprovar')
    }
  }

  const handleConfirmRejeitar = async (id: string, motivo: string) => {
    try {
      await rejeitar(id, motivo)
      toast({
        title: 'Movimentação rejeitada',
      })
    } catch {
      toast({
        title: 'Não foi possível rejeitar a movimentação',
        variant: 'destructive',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => handleConfirmRejeitar(id, motivo)}>
            Tentar novamente
          </ToastAction>
        ),
      })
      throw new Error('Falha ao rejeitar')
    }
  }

  const isLoading = status === 'loading'
  const isError = status === 'error'
  const isEmpty =
    status === 'ready' &&
    (filteredMovimentacoes.length === 0 ||
      (totalPendentes === 0 && filteredMovimentacoes.every((m) => m.status !== 'pendente')))

  return (
    <div className="space-y-6 pb-12 transition-opacity duration-200">
      <ValidacaoHeader totalPendentes={totalPendentes} />

      <ValidacaoFiltrosBar
        filtros={filtros}
        setFiltros={setFiltros}
        filiais={filiais}
        disabled={isLoading}
      />

      {isLoading && <ValidacaoSkeleton />}

      {isError && (
        <div className="bg-white rounded-xl border border-[#FECACA] p-8 text-center max-w-lg mx-auto shadow-2xs space-y-3">
          <p className="text-sm font-semibold text-[#DC2626]">
            Não foi possível carregar as movimentações do caixa.
          </p>
          <button
            type="button"
            onClick={refetch}
            className="text-xs font-medium text-primary hover:underline focus-visible:outline-hidden"
          >
            Tentar novamente
          </button>
        </div>
      )}

      {!isLoading && !isError && isEmpty && <ValidacaoEmptyState />}

      {!isLoading && !isError && !isEmpty && (
        <ValidacaoLista
          movimentacoes={filteredMovimentacoes}
          onAprovarClick={handleOpenAprovar}
          onRejeitarClick={handleOpenRejeitar}
          actionLoadingId={actionLoadingId}
        />
      )}

      <AprovarModal
        movimentacao={selectedMov}
        open={modalAprovarOpen}
        onOpenChange={setModalAprovarOpen}
        onConfirm={handleConfirmAprovar}
      />

      <RejeitarModal
        movimentacao={selectedMov}
        open={modalRejeitarOpen}
        onOpenChange={setModalRejeitarOpen}
        onConfirm={handleConfirmRejeitar}
      />
    </div>
  )
}
