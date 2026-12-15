import React, { useState } from 'react'
import { useCaixa } from '@/hooks/use-caixa'
import CaixaHeader from '@/components/caixa/CaixaHeader'
import CaixaSummaryCards from '@/components/caixa/CaixaSummaryCards'
import MovimentacoesList from '@/components/caixa/MovimentacoesList'
import AberturaCaixaModal from '@/components/caixa/AberturaCaixaModal'
import MovimentacaoModal from '@/components/caixa/MovimentacaoModal'
import VendasDinheiroModal from '@/components/caixa/VendasDinheiroModal'
import FechamentoCaixaModal from '@/components/caixa/FechamentoCaixaModal'
import ConferenciaFechamento from '@/components/caixa/ConferenciaFechamento'
import CaixaEmptyState from '@/components/caixa/CaixaEmptyState'
import CaixaSkeleton from '@/components/caixa/CaixaSkeleton'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { AlertCircle, RefreshCw } from 'lucide-react'
import type { MovimentacaoCaixa } from '@/types/caixa'

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)

export const CaixaPage: React.FC = () => {
  const {
    state,
    filiais,
    filialSelecionada,
    filialSelecionadaNome,
    setFilialSelecionada,
    sessaoAberta,
    sessaoExibida,
    sessoes,
    somenteLeitura,
    selecionarSessao,
    movimentacoes,
    resumo,
    vendasDinheiro,
    isLoadingAction,
    error,
    carregarSessao,
    abrirCaixa,
    lancarMovimentacao,
    editarMovimentacao,
    excluirMovimentacao,
    fecharCaixa,
  } = useCaixa()

  const [modalAberturaOpen, setModalAberturaOpen] = useState<boolean>(false)
  const [modalMovimentacaoOpen, setModalMovimentacaoOpen] = useState<boolean>(false)
  const [modalFechamentoOpen, setModalFechamentoOpen] = useState<boolean>(false)
  const [modalVendasOpen, setModalVendasOpen] = useState<boolean>(false)
  const [editando, setEditando] = useState<MovimentacaoCaixa | null>(null)
  const [excluindo, setExcluindo] = useState<MovimentacaoCaixa | null>(null)

  if (state === 'loading') {
    return (
      <div className="space-y-6">
        <CaixaSkeleton />
      </div>
    )
  }

  if (error && !sessaoExibida) {
    return (
      <div className="min-h-[50vh] flex flex-col items-center justify-center p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[#6a1228]">Erro ao carregar módulo Caixa</h2>
          <p className="text-sm text-[#2e6073] max-w-md">
            Não foi possível comunicar com o servidor. Verifique sua conexão e tente novamente.
          </p>
        </div>
        <Button
          onClick={() => carregarSessao()}
          className="bg-primary hover:bg-[#731e34] text-primary-foreground gap-2 font-medium"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Tentar Novamente</span>
        </Button>
      </div>
    )
  }

  const isAberto = sessaoExibida?.status === 'aberto'
  const dataCaixaSessao = sessaoAberta ? String(sessaoAberta.data).split(/[T ]/)[0] : undefined

  const abrirNova = () => {
    setEditando(null)
    setModalMovimentacaoOpen(true)
  }

  const abrirEdicao = (mov: MovimentacaoCaixa) => {
    if (somenteLeitura) return
    setEditando(mov)
    setModalMovimentacaoOpen(true)
  }

  const handleFecharModal = (open: boolean) => {
    setModalMovimentacaoOpen(open)
    if (!open) setEditando(null)
  }

  const confirmarExclusao = async () => {
    if (!excluindo) return
    const ok = await excluirMovimentacao(excluindo.id)
    if (ok) setExcluindo(null)
  }

  return (
    <div className="space-y-6 transition-opacity duration-300 ease-in opacity-100">
      <CaixaHeader
        filialSelecionada={filialSelecionada}
        filiais={filiais}
        onSelectFilial={setFilialSelecionada}
        sessao={sessaoExibida}
        caixaAberto={sessaoAberta}
        sessoes={sessoes}
        sessaoEscolhidaId={sessaoExibida?.id || null}
        onSelectSessao={selecionarSessao}
        onRefresh={carregarSessao}
        onOpenNovaMovimentacao={abrirNova}
        onOpenFecharCaixa={() => setModalFechamentoOpen(true)}
        onOpenAbrirCaixa={() => setModalAberturaOpen(true)}
      />

      {sessaoExibida ? (
        <>
          <CaixaSummaryCards resumo={resumo} onOpenVendas={() => setModalVendasOpen(true)} />

          {/* Conferência de fechamento: só faz sentido em caixa fechado. */}
          {somenteLeitura && <ConferenciaFechamento resumo={resumo} />}

          <div className="space-y-3 pt-2">
            <div>
              <h2 className="text-lg font-bold text-[#6a1228]">
                {somenteLeitura ? 'Movimentações da sessão' : 'Movimentações do Dia'}
              </h2>
              <p className="text-xs text-[#2e6073]">
                {somenteLeitura
                  ? 'Sessão fechada: consulta somente leitura. Para alterar, abra o caixa do dia.'
                  : 'Clique em um lançamento para editar. Caixa aberto permite editar e excluir.'}
              </p>
            </div>

            <MovimentacoesList
              movimentacoes={movimentacoes}
              isAberto={isAberto}
              onEditar={somenteLeitura ? undefined : abrirEdicao}
              onExcluir={somenteLeitura ? undefined : (mov) => setExcluindo(mov)}
            />
          </div>
        </>
      ) : (
        <CaixaEmptyState
          filial={filialSelecionadaNome || filialSelecionada}
          onAbrirCaixa={() => setModalAberturaOpen(true)}
        />
      )}

      <AberturaCaixaModal
        open={modalAberturaOpen}
        onOpenChange={setModalAberturaOpen}
        filialPadrao={filialSelecionada}
        onSubmit={abrirCaixa}
        isLoading={isLoadingAction}
      />

      <MovimentacaoModal
        open={modalMovimentacaoOpen}
        onOpenChange={handleFecharModal}
        onSubmit={editando ? (dados) => editarMovimentacao(editando.id, dados) : lancarMovimentacao}
        isLoading={isLoadingAction}
        dataCaixa={dataCaixaSessao}
        movimentacao={editando}
      />

      <VendasDinheiroModal
        open={modalVendasOpen}
        onOpenChange={setModalVendasOpen}
        vendas={vendasDinheiro}
      />

      <FechamentoCaixaModal
        open={modalFechamentoOpen}
        onOpenChange={setModalFechamentoOpen}
        saldoEsperado={resumo.saldoEsperado}
        onSubmit={fecharCaixa}
        isLoading={isLoadingAction}
      />

      <AlertDialog open={Boolean(excluindo)} onOpenChange={(v) => !v && setExcluindo(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir este lançamento?</AlertDialogTitle>
            <AlertDialogDescription>
              {excluindo && (
                <>
                  <span className="block font-medium text-foreground mb-1">
                    {excluindo.descricao}
                  </span>
                  <span className="block mb-2">
                    Valor: <strong>{formatCurrency(excluindo.valor)}</strong>
                    {excluindo.expand?.fornecedor?.nome
                      ? ` · ${excluindo.expand.fornecedor.nome}`
                      : ''}
                  </span>
                  A exclusão recalcula o saldo do caixa. Esta ação não pode ser desfeita.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isLoadingAction}>Cancelar</AlertDialogCancel>
            <Button
              type="button"
              disabled={isLoadingAction}
              onClick={() => void confirmarExclusao()}
              className="bg-rose-600 hover:bg-rose-700 text-white"
            >
              {isLoadingAction ? 'Excluindo...' : 'Excluir'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
export default CaixaPage
