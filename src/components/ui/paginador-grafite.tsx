/* ============================================================
   PAGINADOR PADRAO DO SISTEMA — Grafite (20/11/2026)

   Pedido do Fabio: "nao estamos com o paginador padrao do sistema
   (primeira / anterior / ultima / proxima), igual ao que temos em
   Insumos". Antes desta peca cada tela desenhava o seu: o De-Para
   tinha so Anterior e Proxima, sem primeira, sem ultima e sem
   seletor de itens por pagina.

   A regra e: TODA tabela paginada usa ESTE componente. Tela nova
   nao escreve <Button> de paginacao na mao.

   Anatomia (da esquerda para a direita):
     "Mostrando 20 de 63 registro(s)"      Itens por pagina [20 v]
     | Primeira | < Anterior | Pagina 1 de 4 | Proxima > | Ultima |

   Detalhes que parecem detalhe e nao sao:
   - os 4 botoes tem aria-label e title (leitor de tela e hover);
   - primeira/ultima sao desabilitados junto com anterior/proxima
     nos extremos, entao o usuario ve que nao ha para onde ir;
   - o seletor de itens por pagina e OPCIONAL (onPerPageChange): a
     tela que pagina no servidor pode nao querer recarregar;
   - `loading` desabilita tudo durante a troca, senao da duplo
     clique e a pagina pula duas casas;
   - controles em 32px (h-8), a altura do padrao Grafite. O Insumos
     ainda esta com 44px — e divida declarada dele, nao referencia.
   ============================================================ */
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

/** Conjunto de opcoes do seletor de itens por pagina. A tela pode
 *  sobrescrever por `pageSizes`, mas o default e este. */
export const PAGE_SIZES_PADRAO = [20, 50, 100, 150]

export interface PaginadorGrafiteProps {
  /** Pagina atual (1-based). */
  page: number
  /** Total de paginas calculado pela tela/servidor. */
  totalPages: number
  /** Total de registros do recorte inteiro. */
  totalItems: number
  /** Quantos registros estao visiveis nesta pagina. */
  shown: number
  /** Tamanho da pagina atual. */
  perPage: number
  onPageChange: (page: number) => void
  /** Sem esta prop o seletor de itens por pagina nao aparece. */
  onPerPageChange?: (perPage: number) => void
  pageSizes?: number[]
  /** Rotulo do que esta sendo contado: "registro(s)", "insumos", "itens". */
  itemLabel?: string
  loading?: boolean
  /** Sufixo do id do seletor, para evitar id repetido com 2 tabelas na tela. */
  idSuffix?: string
}

export function PaginadorGrafite({
  page,
  totalPages,
  totalItems,
  shown,
  perPage,
  onPageChange,
  onPerPageChange,
  pageSizes = PAGE_SIZES_PADRAO,
  itemLabel = 'registro(s)',
  loading = false,
  idSuffix = 'tabela',
}: PaginadorGrafiteProps) {
  const ultimaPagina = Math.max(1, totalPages)
  const paginaAtual = Math.min(Math.max(1, page), ultimaPagina)
  const naPrimeira = paginaAtual <= 1
  const naUltima = paginaAtual >= ultimaPagina

  const botaoBase =
    'min-h-[32px] h-8 border-border bg-card text-xs text-foreground px-2.5 ' +
    'disabled:opacity-40 disabled:cursor-not-allowed ' +
    'focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2'
  const botaoQuadrado = `${botaoBase} min-w-[32px]`

  return (
    <div className="border-t border-border bg-card px-4 py-2.5 flex flex-col sm:flex-row items-center justify-between gap-3">
      <span className="text-xs text-muted-foreground">
        Mostrando <strong className="text-foreground">{shown}</strong> de{' '}
        <strong className="text-foreground">{totalItems}</strong> {itemLabel}
      </span>

      <div className="flex items-center gap-2 flex-wrap justify-center">
        {/* Itens por pagina */}
        {onPerPageChange && (
          <>
            <div className="flex items-center gap-2">
              <label
                htmlFor={`paginador-per-page-${idSuffix}`}
                className="text-xs text-muted-foreground hidden sm:inline"
              >
                Itens por página
              </label>
              <Select
                value={String(perPage)}
                onValueChange={(valor) => onPerPageChange(Number(valor))}
                disabled={loading}
              >
                <SelectTrigger
                  id={`paginador-per-page-${idSuffix}`}
                  aria-label="Itens por página"
                  className="h-8 min-h-[32px] w-[70px] text-xs border-border bg-card"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pageSizes.map((tamanho) => (
                    <SelectItem key={tamanho} value={String(tamanho)}>
                      {tamanho}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="h-5 w-px bg-border hidden sm:block" />
          </>
        )}

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={naPrimeira || loading}
          onClick={() => onPageChange(1)}
          aria-label="Primeira página"
          title="Primeira página"
          className={botaoQuadrado}
        >
          <ChevronsLeft className="w-4 h-4" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={naPrimeira || loading}
          onClick={() => onPageChange(paginaAtual - 1)}
          aria-label="Página anterior"
          title="Página anterior"
          className={botaoBase}
        >
          <ChevronLeft className="w-4 h-4 mr-1" /> Anterior
        </Button>

        <span className="text-xs font-mono text-muted-foreground px-2 whitespace-nowrap">
          Página {paginaAtual} de {ultimaPagina}
        </span>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={naUltima || loading}
          onClick={() => onPageChange(paginaAtual + 1)}
          aria-label="Próxima página"
          title="Próxima página"
          className={botaoBase}
        >
          Próxima <ChevronRight className="w-4 h-4 ml-1" />
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={naUltima || loading}
          onClick={() => onPageChange(ultimaPagina)}
          aria-label="Última página"
          title="Última página"
          className={botaoQuadrado}
        >
          <ChevronsRight className="w-4 h-4" />
        </Button>
      </div>
    </div>
  )
}

export default PaginadorGrafite
