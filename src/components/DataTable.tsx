/* DataTable — tabela genérica com ordenação, filtro e virtualização.
 *
 * Por que existe: as listagens do sistema (Kardex, conciliação, itens vendidos,
 * de-para) crescem sem parar e hoje usam <Table> simples, que renderiza todas as
 * linhas. Acima de alguns milhares de linhas a tela trava.
 *
 * Base: @tanstack/react-table 8.21 (ordenação/filtro) + @tanstack/react-virtual
 * 3.14 (só as linhas visíveis vão para o DOM).
 *
 * Visual: usa os primitivos de src/components/ui/table para herdar as classes
 * `.grafite-*` do tema. Sem CSS próprio.
 */
import React, { useRef } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ArrowUpDown, ChevronDown, ChevronUp } from 'lucide-react'

import { TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

/** Metadados por coluna: alinhamento do conteúdo. */
declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    align?: 'right' | 'center'
  }
}
export interface DataTableProps<TData> {
  /** Definição das colunas (API do TanStack Table). */
  columns: ColumnDef<TData, unknown>[]
  /** Linhas já carregadas. */
  data: TData[]
  /** Altura fixa da área de rolagem, em px. Necessária para virtualizar. */
  height?: number
  /** Altura estimada de cada linha, em px. Padrão 36. */
  rowHeight?: number
  /** Texto quando não há linhas. */
  emptyMessage?: string
  /** Classe extra aplicada ao container que rola. */
  className?: string
  /** Chave estável por linha; sem ela o React reaproveita errado ao ordenar. */
  getRowId?: (row: TData, index: number) => string
}

export function DataTable<TData>({
  columns,
  data,
  height = 560,
  rowHeight = 36,
  emptyMessage = 'Nenhum registro encontrado.',
  className,
  getRowId,
}: DataTableProps<TData>) {
  const [sorting, setSorting] = React.useState<SortingState>([])

  const table = useReactTable({
    data,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getRowId: getRowId ? (row, index) => getRowId(row, index) : undefined,
  })

  const { rows } = table.getRowModel()
  const scrollRef = useRef<HTMLDivElement>(null)

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 12,
  })

  const virtualRows = virtualizer.getVirtualItems()
  const paddingTop = virtualRows.length > 0 ? virtualRows[0].start : 0
  const paddingBottom =
    virtualRows.length > 0
      ? virtualizer.getTotalSize() - virtualRows[virtualRows.length - 1].end
      : 0

  if (data.length === 0) {
    return (
      <div className="rounded-md border">
        <div className="py-10 text-center text-sm text-muted-foreground">{emptyMessage}</div>
      </div>
    )
  }

  return (
    <div
      ref={scrollRef}
      className={cn('overflow-auto rounded-md border', className)}
      style={{ height }}
    >
      <table className="w-full caption-bottom text-sm">
        <TableHeader className="sticky top-0 z-10 bg-background">
          {table.getHeaderGroups().map((headerGroup) => (
            <TableRow key={headerGroup.id}>
              {headerGroup.headers.map((header) => {
                const canSort = header.column.getCanSort()
                const sorted = header.column.getIsSorted()
                const meta = header.column.columnDef.meta as
                  | { align?: 'right' | 'center' }
                  | undefined
                return (
                  <TableHead
                    key={header.id}
                    className={cn(
                      meta?.align === 'right' && 'text-right',
                      meta?.align === 'center' && 'text-center',
                    )}
                  >
                    {header.isPlaceholder ? null : canSort ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 whitespace-nowrap hover:opacity-80"
                        aria-label={`Ordenar por ${String(header.column.columnDef.header ?? header.id)}`}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        {sorted === 'asc' ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : sorted === 'desc' ? (
                          <ChevronDown className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-40" />
                        )}
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </TableHead>
                )
              })}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {paddingTop > 0 && (
            <tr>
              <td style={{ height: paddingTop }} colSpan={columns.length} />
            </tr>
          )}
          {virtualRows.map((virtualRow) => {
            const row = rows[virtualRow.index]
            return (
              <TableRow key={row.id} data-state={row.getIsSelected() && 'selected'}>
                {row.getVisibleCells().map((cell) => {
                  const meta = cell.column.columnDef.meta as
                    | { align?: 'right' | 'center' }
                    | undefined
                  return (
                    <TableCell
                      key={cell.id}
                      className={cn(
                        meta?.align === 'right' && 'text-right',
                        meta?.align === 'center' && 'text-center',
                      )}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  )
                })}
              </TableRow>
            )
          })}
          {paddingBottom > 0 && (
            <tr>
              <td style={{ height: paddingBottom }} colSpan={columns.length} />
            </tr>
          )}
        </TableBody>
      </table>
    </div>
  )
}
