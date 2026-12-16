// LancamentosCabecalho — título, abas de status e botões de ação da tela /lancamentos
// (Onda 2c, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam na página.
import type React from 'react'
import { Copy, FileText, Plus, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

export type StatusListagem = 'todos' | 'aprovados' | 'pendentes' | 'dre'

export interface LancamentosCabecalhoProps {
  listingStatus: StatusListagem
  setListingStatus: React.Dispatch<React.SetStateAction<StatusListagem>>
  setCurrentPage: (page: number | ((prev: number) => number)) => void
  pendingCount: number
  quantidadeSelecionada: number
  handleOpenImportXml: () => void
  handleOpenImportPdf: () => void
  handleDuplicateSelected: () => void
  handleOpenCreate: () => void
}

export function LancamentosCabecalho({
  listingStatus,
  setListingStatus,
  setCurrentPage,
  pendingCount,
  quantidadeSelecionada,
  handleOpenImportXml,
  handleOpenImportPdf,
  handleDuplicateSelected,
  handleOpenCreate,
}: LancamentosCabecalhoProps) {
  return (
    <>
      {/* A. HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-bold tracking-tight text-[#1C1917]">
            Lançamentos
          </h1>
          <p className="text-xs lg:text-sm text-muted-foreground">
            Gestão e controle de receitas, despesas e conciliação contábil.
          </p>
        </div>
      </div>

      {/* LINHA DE CONTROLES: ABAS À ESQUERDA + BOTÕES DE AÇÃO À DIREITA */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* GRUPO DE ABAS / PILLS: Todos, Aprovados, Pendente conferência, DRE de vendas */}
        <div className="flex items-center gap-1.5 p-1 bg-stone-100/90 rounded-xl border border-stone-200/80 w-fit">
          <button
            type="button"
            onClick={() => {
              setListingStatus('todos')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'todos'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'todos'}
          >
            Todos
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('aprovados')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'aprovados'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'aprovados'}
          >
            Aprovados
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('pendentes')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer inline-flex items-center gap-2 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'pendentes'
                ? 'bg-white text-amber-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'pendentes'}
          >
            <span>Pendente conferência</span>
            {pendingCount > 0 && (
              <Badge
                variant="secondary"
                className="bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] px-1.5 py-0 min-w-[20px] justify-center"
              >
                {pendingCount}
              </Badge>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setListingStatus('dre')
              setCurrentPage(1)
            }}
            className={cn(
              'min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[#C2410C]',
              listingStatus === 'dre'
                ? 'bg-white text-stone-900 shadow-xs'
                : 'text-stone-600 hover:text-stone-900 hover:bg-white/50',
            )}
            aria-pressed={listingStatus === 'dre'}
          >
            DRE de vendas
          </button>
        </div>

        {/* BOTÕES DE AÇÃO: Importar XML, Importar PDF, Duplicar, Novo Lançamento */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
          <Button
            type="button"
            onClick={handleOpenImportXml}
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-[#f6f1ea] hover:bg-[#ede5dc] text-[#1b0714] border border-[#b8aab4] shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#2e6073]"
            aria-label="Importar XML"
          >
            <Upload className="w-3.5 h-3.5 text-[#1b0714]" />
            Importar XML
          </Button>
          <Button
            type="button"
            onClick={handleOpenImportPdf}
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-[#f6f1ea] hover:bg-[#ede5dc] text-[#1b0714] border border-[#b8aab4] shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#2e6073]"
            aria-label="Importar PDF"
          >
            <FileText className="w-3.5 h-3.5 text-[#1b0714]" />
            Importar PDF
          </Button>
          <Button
            type="button"
            onClick={handleDuplicateSelected}
            disabled={quantidadeSelecionada !== 1}
            title={
              quantidadeSelecionada === 1
                ? 'Duplicar lançamento selecionado'
                : 'Selecione exatamente 1 lançamento para duplicar'
            }
            className="w-full sm:w-auto shrink-0 gap-2 min-h-[44px] bg-white hover:bg-stone-50 text-stone-700 border border-stone-300 disabled:opacity-50 disabled:pointer-events-none shadow-xs text-xs font-semibold focus-visible:ring-2 focus-visible:ring-stone-400"
            aria-label="Duplicar lançamento selecionado"
          >
            <Copy className="w-3.5 h-3.5 text-stone-600" />
            Duplicar
          </Button>
          <Button
            type="button"
            onClick={handleOpenCreate}
            aria-label="Novo Lançamento"
            title="Novo Lançamento"
            className="w-8 h-8 min-h-[32px] min-w-[32px] p-0 shrink-0 bg-foreground hover:bg-foreground/90 text-background"
          >
            <Plus className="w-4 h-4" strokeWidth={2.5} />
          </Button>
        </div>
      </div>
    </>
  )
}
