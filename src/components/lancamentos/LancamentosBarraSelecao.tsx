// LancamentosBarraSelecao — barra fixa de ações em lote da tela /lancamentos
// (Onda 2b, 16/12/2026). Extraída de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; estado, elegibilidade e handlers continuam na página.
// A página só renderiza este componente quando há seleção (selectedIds.size > 0).
import type React from 'react'
import {
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Package,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { Lancamento } from '@/types/lancamentos'

export interface LancamentosBarraSelecaoProps {
  approvingBatch: boolean
  bulkDeleting: boolean
  bulkLiquidarTooltipText: string
  bulkMogoProcessing: boolean
  bulkValidating: boolean
  eligibleExcluirItems: Lancamento[]
  eligibleLiquidarItems: Lancamento[]
  exportandoMogo: boolean
  formatCurrency: (val: number) => string
  handleBarExcluirClick: () => void
  handleBarLiquidarClick: () => void
  handleBulkMarcarMogo: () => Promise<void>
  handleBulkReverterPendente: () => Promise<void>
  handleBulkValidar: (overrideIds?: string[]) => Promise<void>
  handleClearSelection: () => void
  handleDuplicateSelected: () => void
  handleExportarMogo: () => Promise<void>
  hasEligibleExcluir: boolean
  hasEligibleExportarMogo: boolean
  hasEligibleMarcarMogo: boolean
  hasEligibleReverterPendente: boolean
  hasEligibleValidar: boolean
  ineligibleExcluirCount: number
  isBulkLiquidarDisabled: boolean
  lancamentos: Lancamento[]
  liquidandoLancamento: boolean
  listingStatus: 'todos' | 'aprovados' | 'pendentes' | 'dre'
  selectedIds: Set<string>
  selectedItemsData: { list: Lancamento[]; count: number; totalValor: number }
  setRejectConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  setRejectTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
}

export function LancamentosBarraSelecao({
  approvingBatch,
  bulkDeleting,
  bulkLiquidarTooltipText,
  bulkMogoProcessing,
  bulkValidating,
  eligibleExcluirItems,
  eligibleLiquidarItems,
  exportandoMogo,
  formatCurrency,
  handleBarExcluirClick,
  handleBarLiquidarClick,
  handleBulkMarcarMogo,
  handleBulkReverterPendente,
  handleBulkValidar,
  handleClearSelection,
  handleDuplicateSelected,
  handleExportarMogo,
  hasEligibleExcluir,
  hasEligibleExportarMogo,
  hasEligibleMarcarMogo,
  hasEligibleReverterPendente,
  hasEligibleValidar,
  ineligibleExcluirCount,
  isBulkLiquidarDisabled,
  lancamentos,
  liquidandoLancamento,
  listingStatus,
  selectedIds,
  selectedItemsData,
  setRejectConfirmOpen,
  setRejectTarget,
}: LancamentosBarraSelecaoProps) {
  return (
    <div
      role="region"
      aria-label="Ações contextuais para lançamentos selecionados"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 max-w-[calc(100vw-2rem)] w-auto max-w-[96vw] lg:max-w-[1400px] bg-stone-900/95 backdrop-blur-md text-white px-3.5 sm:px-4 py-2.5 rounded-2xl shadow-2xl border border-stone-800 animate-in fade-in slide-in-from-bottom-4 duration-200"
    >
      <div className="flex flex-wrap lg:flex-nowrap items-center gap-3 sm:gap-3.5">
        {/* Bloco Contador + Total */}
        <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
          <span className="inline-flex items-center justify-center bg-[#C2410C] text-white text-xs font-bold px-2 py-0.5 rounded-full shrink-0">
            {selectedItemsData.count}
          </span>
          <div className="text-xs sm:text-sm whitespace-nowrap">
            <span className="font-semibold text-stone-100">
              {selectedItemsData.count === 1
                ? '1 selecionado'
                : `${selectedItemsData.count} selecionados`}
            </span>
            <span className="mx-2 text-stone-500">•</span>
            <span className="text-stone-300">
              Total:{' '}
              <strong className="text-white font-semibold">
                {formatCurrency(selectedItemsData.totalValor)}
              </strong>
            </span>
          </div>
        </div>

        {/* Grupo de Ações: Limpar PRIMEIRO à esquerda, ações intermediárias, e Excluir isolado à direita */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-1.5 sm:gap-2 ml-auto">
          {/* 1. Limpar - primeira ação no lado esquerdo */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleClearSelection}
            disabled={
              bulkDeleting ||
              bulkMogoProcessing ||
              exportandoMogo ||
              bulkValidating ||
              approvingBatch
            }
            aria-label="Limpar seleção de lançamentos"
            className="h-11 min-h-[44px] px-3 bg-stone-800/80 hover:bg-stone-700 border-stone-700 text-stone-200 hover:text-white text-xs gap-1.5 shrink-0 font-medium focus-visible:ring-stone-400"
          >
            <X className="w-3.5 h-3.5 text-stone-400" />
            <span>Limpar</span>
          </Button>

          {/* Quando na aba Pendente conferência: ações de Validar Selecionados e Rejeitar Selecionados */}
          {listingStatus === 'pendentes' ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={approvingBatch || selectedIds.size === 0}
                onClick={() => void handleBulkValidar()}
                className="h-11 min-h-[44px] px-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shrink-0 focus-visible:ring-emerald-500 shadow-sm"
              >
                {bulkValidating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Enviar selecionados ({selectedIds.size})</span>
              </Button>

              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={approvingBatch || bulkValidating || selectedIds.size === 0}
                onClick={() => {
                  // Se tem 1, abre o target; se tem múltiplos, usa o primeiro como target ou abre confirmação
                  const firstId = Array.from(selectedIds)[0]
                  const matchItem = lancamentos.find((l) => l.id === firstId)
                  if (matchItem) {
                    setRejectTarget(matchItem)
                    setRejectConfirmOpen(true)
                  }
                }}
                className="h-11 min-h-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs gap-1.5 shrink-0 focus-visible:ring-rose-500 shadow-sm"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Rejeitar</span>
              </Button>
            </>
          ) : (
            <>
              {/* Duplicar (quando apenas 1 selecionado) */}
              {selectedItemsData.count === 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleDuplicateSelected}
                  disabled={bulkDeleting || bulkMogoProcessing || exportandoMogo || bulkValidating}
                  aria-label="Duplicar lançamento selecionado"
                  className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium shrink-0 focus-visible:ring-stone-400"
                >
                  <Copy className="w-3.5 h-3.5 text-orange-400" />
                  <span>Duplicar</span>
                </Button>
              )}

              {/* 2. Exportar Mogo */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleExportarMogo}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        !hasEligibleExportarMogo
                      }
                      aria-label="Exportar lançamentos selecionados para o Mogo"
                      title={
                        !hasEligibleExportarMogo
                          ? 'Nenhum selecionado é Gera XML pendente para exportar'
                          : undefined
                      }
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                    >
                      {exportandoMogo ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Package className="w-3.5 h-3.5 text-orange-400" />
                      )}
                      <span>Exportar Mogo</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {!hasEligibleExportarMogo && (
                  <TooltipContent>
                    <p className="text-xs">Nenhum selecionado é Gera XML pendente para exportar</p>
                  </TooltipContent>
                )}
              </Tooltip>

              {/* 3. Marcar p/ Mogo */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleBulkMarcarMogo}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        !hasEligibleMarcarMogo
                      }
                      aria-label="Marcar selecionados para exportação Mogo"
                      title={
                        !hasEligibleMarcarMogo
                          ? 'Nenhum selecionado é Gera XML pendente'
                          : undefined
                      }
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                    >
                      {bulkMogoProcessing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Package className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      <span>Marcar p/ Mogo</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {!hasEligibleMarcarMogo && (
                  <TooltipContent>
                    <p className="text-xs">Nenhum selecionado é Gera XML pendente</p>
                  </TooltipContent>
                )}
              </Tooltip>

              {/* 4. Reverter p/ Pendente */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleBulkReverterPendente}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        !hasEligibleReverterPendente
                      }
                      aria-label="Reverter status Mogo dos selecionados para Pendente"
                      title={
                        !hasEligibleReverterPendente
                          ? 'Nenhum selecionado está elegível para reverter'
                          : undefined
                      }
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                    >
                      {bulkMogoProcessing ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      <span>Reverter p/ Pendente</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {!hasEligibleReverterPendente && (
                  <TooltipContent>
                    <p className="text-xs">Nenhum selecionado está elegível para reverter</p>
                  </TooltipContent>
                )}
              </Tooltip>

              {/* 5. Liquidar */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0" tabIndex={0}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleBarLiquidarClick}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        liquidandoLancamento ||
                        isBulkLiquidarDisabled
                      }
                      aria-label={
                        !isBulkLiquidarDisabled
                          ? `Liquidar ${eligibleLiquidarItems.length} lançamentos elegíveis`
                          : bulkLiquidarTooltipText || 'Liquidar lançamentos selecionados'
                      }
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                    >
                      {liquidandoLancamento ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Liquidando...</span>
                        </>
                      ) : (
                        <>
                          <Banknote className="w-3.5 h-3.5 text-[#FB923C]" />
                          <span>Liquidar</span>
                        </>
                      )}
                    </Button>
                  </span>
                </TooltipTrigger>
                {isBulkLiquidarDisabled && (
                  <TooltipContent>
                    <p className="text-xs">
                      {bulkLiquidarTooltipText ||
                        'Nenhum lançamento selecionado está apto para liquidação (precisam estar validados e não liquidados)'}
                    </p>
                  </TooltipContent>
                )}
              </Tooltip>
              {/* 6. Enviar selecionados */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleBulkValidar()}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        liquidandoLancamento ||
                        listingStatus === 'aprovados' ||
                        !hasEligibleValidar
                      }
                      aria-label={
                        listingStatus === 'aprovados'
                          ? 'Ação indisponível na aba Aprovados (itens já validados)'
                          : hasEligibleValidar
                            ? `Enviar lançamentos selecionados`
                            : 'Enviar selecionados (todos já validados)'
                      }
                      title={
                        listingStatus === 'aprovados'
                          ? 'Ação indisponível na aba Aprovados (todos os itens já estão aprovados)'
                          : !hasEligibleValidar
                            ? 'Todos os lançamentos selecionados já estão validados'
                            : 'Enviar lançamentos selecionados para Lançamentos'
                      }
                      className="h-11 min-h-[44px] px-3 bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700 hover:text-white text-xs gap-1.5 font-medium disabled:opacity-50 disabled:pointer-events-none shrink-0 focus-visible:ring-stone-400"
                    >
                      {bulkValidating ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Enviando...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 fill-emerald-950/40" />
                          <span>Enviar selecionados</span>
                        </>
                      )}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">
                    {listingStatus === 'aprovados'
                      ? 'Ação indisponível na aba Aprovados (todos os itens já estão aprovados)'
                      : !hasEligibleValidar
                        ? 'Todos os lançamentos selecionados já estão validados'
                        : 'Enviar lançamentos selecionados para Lançamentos'}
                  </p>
                </TooltipContent>
              </Tooltip>

              {/* Divisor vertical explícito para isolar a zona destrutiva */}
              <div className="h-6 w-px bg-stone-700/80 mx-1 shrink-0" aria-hidden="true" />

              {/* 7. Excluir selecionados (ISOLADO À DIREITA) */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex shrink-0">
                    <Button
                      type="button"
                      variant="destructive"
                      size="sm"
                      onClick={handleBarExcluirClick}
                      disabled={
                        bulkDeleting ||
                        bulkMogoProcessing ||
                        exportandoMogo ||
                        bulkValidating ||
                        liquidandoLancamento ||
                        !hasEligibleExcluir
                      }
                      aria-label={
                        hasEligibleExcluir
                          ? `Excluir ${eligibleExcluirItems.length} lançamento(s) selecionado(s) permanentemente`
                          : ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                            ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                            : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'
                      }
                      title={
                        !hasEligibleExcluir
                          ? ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                            ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                            : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'
                          : undefined
                      }
                      className="h-11 min-h-[44px] px-3.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs gap-1.5 focus-visible:ring-rose-500 shadow-sm shrink-0 disabled:opacity-50 disabled:pointer-events-none"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Excluir selecionados</span>
                    </Button>
                  </span>
                </TooltipTrigger>
                {!hasEligibleExcluir && (
                  <TooltipContent>
                    <p className="text-xs">
                      {ineligibleExcluirCount > 0 && eligibleExcluirItems.length > 0
                        ? 'Exclusão indisponível: há títulos liquidados na seleção (reabra-os antes de excluir)'
                        : 'Nenhum lançamento selecionado pode ser excluído (títulos liquidados precisam ser reabertos antes)'}
                    </p>
                  </TooltipContent>
                )}
              </Tooltip>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
