// LancamentosEstados — estados de carregamento, erro e lista vazia da tela /lancamentos
// (Onda 2c, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam na página.
import { AlertCircle, FileText, FilterX, Inbox, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import type { StatusListagem } from '@/components/lancamentos/LancamentosCabecalho'

export interface LancamentosEstadosProps {
  loading: boolean
  error: string | null
  /** true quando a consulta terminou e não trouxe lançamentos */
  vazio: boolean
  listingStatus: StatusListagem
  hasActiveFilters: boolean
  handleClearFilters: () => void
  handleOpenCreate: () => void
  refetch: () => Promise<void> | void
}

export function LancamentosEstados({
  loading,
  error,
  vazio,
  listingStatus,
  hasActiveFilters,
  handleClearFilters,
  handleOpenCreate,
  refetch,
}: LancamentosEstadosProps) {
  return (
    <>
      {/* F. ESTADOS UX & TABELA */}

      {/* 1. LOADING: Skeleton na tabela/cards */}
      {loading && (
        <div className="bg-white rounded-xl border border-stone-200/80 shadow-xs p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="flex items-center justify-between py-3 border-b border-stone-100 last:border-0"
            >
              <div className="space-y-1.5 w-1/3">
                <Skeleton className="h-4 w-3/4" />
                <Skeleton className="h-3 w-1/2" />
              </div>
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-5 w-20" />
            </div>
          ))}
        </div>
      )}

      {/* 2. ERROR */}
      {!loading && error && (
        <div className="rounded-xl border border-red-200 bg-red-50/50 p-8 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-red-500 mx-auto" />
          <div className="space-y-1">
            <h3 className="font-semibold text-stone-900 text-lg">
              Nao foi possivel carregar os lancamentos
            </h3>
            <p className="text-sm text-stone-600 max-w-md mx-auto">{error}</p>
          </div>
          <Button
            variant="outline"
            onClick={() => refetch()}
            className="gap-2 min-h-[42px] border-stone-300"
          >
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      )}

      {/* 3. EMPTY STATE */}
      {!loading && !error && vazio && (
        <div className="rounded-xl border border-dashed border-stone-300 bg-stone-50/60 p-12 text-center space-y-4">
          {listingStatus === 'pendentes' ? (
            <>
              <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto border border-amber-200">
                <Inbox className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-semibold text-stone-900 text-lg">
                  Nenhuma nota pendente de conferência
                </h3>
                <p className="text-sm text-muted-foreground">
                  Todas as notas fiscais importadas já foram conferidas e aprovadas, ou nenhuma nota
                  foi importada ainda.
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="w-14 h-14 rounded-full bg-stone-100 text-[#C2410C] flex items-center justify-center mx-auto">
                <FileText className="w-7 h-7" />
              </div>
              <div className="space-y-1 max-w-md mx-auto">
                <h3 className="font-semibold text-stone-900 text-lg">
                  {hasActiveFilters
                    ? 'Nenhum lançamento encontrado para os filtros aplicados'
                    : 'Nenhum lançamento encontrado'}
                </h3>
                <p className="text-sm text-muted-foreground">
                  {hasActiveFilters
                    ? 'Tente ajustar os filtros ou redefinir a busca para visualizar os registros.'
                    : 'Crie seu primeiro lançamento financeiro'}
                </p>
              </div>
              {hasActiveFilters ? (
                <Button
                  variant="outline"
                  onClick={handleClearFilters}
                  className="gap-2 min-h-[44px]"
                >
                  <FilterX className="w-4 h-4" />
                  Limpar filtros
                </Button>
              ) : (
                <Button
                  onClick={handleOpenCreate}
                  className="gap-2 min-h-[44px] bg-[#2e6073] hover:bg-[#24505f] text-[#f6f1ea]"
                >
                  <Plus className="w-4 h-4" />
                  Novo Lançamento
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}
