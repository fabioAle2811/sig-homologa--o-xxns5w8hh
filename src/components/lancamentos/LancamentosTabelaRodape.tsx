// LancamentosTabelaRodape — rodapé da grade (contagem, itens por página e paginação)
// (Onda 2d, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo código; estado e ações continuam na página.
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PAGE_SIZE_OPTIONS } from '@/components/lancamentos/formatacao'

export interface LancamentosTabelaRodapeProps {
  currentPage: number
  handlePageSizeChange: (newSizeStr: string) => void
  loading: boolean
  pageSize: number
  setCurrentPage: (page: number | ((prev: number) => number)) => void
  totalItems: number
  totalPages: number
}

export function LancamentosTabelaRodape({
  currentPage,
  handlePageSizeChange,
  loading,
  pageSize,
  setCurrentPage,
  totalItems,
  totalPages,
}: LancamentosTabelaRodapeProps) {
  return (
    <>
      {/* Footer da tabela */}
      <div className="flex flex-col sm:flex-row items-center justify-between p-4 border-t border-stone-200/80 gap-3 text-xs text-muted-foreground">
        <div className="flex items-center gap-3">
          <div>
            Mostrando{' '}
            <span className="font-medium text-stone-800">
              {totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1} –{' '}
              {Math.min(totalItems, currentPage * pageSize)}
            </span>{' '}
            de <span className="font-medium text-stone-800">{totalItems}</span> lançamentos
          </div>
          <div className="flex items-center gap-1.5 pl-2 border-l border-stone-200">
            <span className="text-xs text-muted-foreground hidden sm:inline">
              Lançamentos por página
            </span>
            <Select
              value={String(pageSize)}
              onValueChange={handlePageSizeChange}
              disabled={loading}
            >
              <SelectTrigger
                className="h-8 w-[72px] text-xs bg-white border-stone-200 text-stone-800"
                aria-label="Selecionar quantidade de lançamentos por página"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZE_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={String(opt)}>
                    {opt}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex items-center gap-1 sm:gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage(1)}
            disabled={currentPage <= 1 || loading}
            aria-label="Primeira página"
            title="Primeira página"
            className="h-8 px-2 gap-1 text-xs"
          >
            <ChevronsLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Primeira</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1 || loading}
            aria-label="Página anterior"
            title="Página anterior"
            className="h-8 px-2.5 gap-1 text-xs"
          >
            <ChevronLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Anterior</span>
          </Button>
          <span className="px-2 font-medium text-stone-700 whitespace-nowrap">
            {currentPage} de {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages || loading}
            aria-label="Próxima página"
            title="Próxima página"
            className="h-8 px-2.5 gap-1 text-xs"
          >
            <span className="hidden sm:inline">Próxima</span>
            <ChevronRight className="w-4 h-4" />
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setCurrentPage(totalPages)}
            disabled={currentPage >= totalPages || loading}
            aria-label="Última página"
            title="Última página"
            className="h-8 px-2 gap-1 text-xs"
          >
            <span className="hidden sm:inline">Última</span>
            <ChevronsRight className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </>
  )
}
