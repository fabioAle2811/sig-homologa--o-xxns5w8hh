// LancamentosTabelaCabecalho — cabeçalho da grade (seleção de todos, ordenação, ícones)
// (Onda 2d, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo código; estado e ações continuam na página.
import { Banknote, ChevronDown, ChevronUp, Package } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { StatusListagem } from '@/components/lancamentos/LancamentosCabecalho'

export interface LancamentosTabelaCabecalhoProps {
  handleSort: (field: string) => void
  handleToggleSelectAll: () => void
  isAllSelected: boolean
  isSomeSelected: boolean
  listingStatus: StatusListagem
  sortDir: 'asc' | 'desc'
  sortField: string
}

export function LancamentosTabelaCabecalho({
  handleSort,
  handleToggleSelectAll,
  isAllSelected,
  isSomeSelected,
  listingStatus,
  sortDir,
  sortField,
}: LancamentosTabelaCabecalhoProps) {
  return (
    <TableHeader className="bg-foreground">
      <TableRow className="h-8 border-0">
        <TableHead scope="col" className="w-[40px] py-1.5 px-1 text-center text-background">
          {/* O -m-3 antigo empurrava o checkbox para fora da celula e ele
                        sumia no fundo tinta. Borda clara para aparecer no header. */}
          <div className="flex items-center justify-center h-6">
            <Checkbox
              checked={isAllSelected ? true : isSomeSelected ? 'indeterminate' : false}
              onCheckedChange={handleToggleSelectAll}
              aria-label="Selecionar todos os lançamentos visíveis"
              className="border-background/70 bg-transparent data-[state=checked]:bg-background data-[state=checked]:border-background data-[state=checked]:text-foreground data-[state=indeterminate]:bg-background data-[state=indeterminate]:border-background data-[state=indeterminate]:text-foreground focus-visible:ring-background"
            />
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('filial')}
          className="w-[80px] min-w-[80px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Filial</span>
            {sortField === 'filial' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('data')}
          className="w-[70px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Data</span>
            {sortField === 'data' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          className="w-[50px] min-w-[50px] py-1.5 px-0.5 text-[10.5px] font-medium uppercase tracking-wide text-background select-none"
        >
          <div className="flex items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help inline-block underline decoration-dotted underline-offset-2">
                  Compet
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">Data Competência</p>
              </TooltipContent>
            </Tooltip>
          </div>
        </TableHead>
        <TableHead
          scope="col"
          className={cn(
            'w-[42px] min-w-[42px] py-1.5 px-0.5 text-[10.5px] font-medium uppercase tracking-wide text-background select-none',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="cursor-help inline-block underline decoration-dotted underline-offset-2">
                Parc
              </span>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-xs">Parcela ou Pagamento Recorrente</p>
            </TooltipContent>
          </Tooltip>
        </TableHead>
        <TableHead
          scope="col"
          className="w-[26px] min-w-[26px] py-1.5 px-0 text-center text-background select-none"
          aria-label="Indicador de estoque"
          title="Indicador de estoque"
        >
          <div className="flex items-center justify-center">
            <Package className="w-3.5 h-3.5 text-stone-400" aria-label="Indicador de estoque" />
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('conta.nome')}
          className="w-[130px] min-w-[130px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Item</span>
            {sortField === 'conta.nome' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('descricao')}
          className="w-[130px] min-w-[130px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Descrição</span>
            {sortField === 'descricao' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('vencimento')}
          className="w-[96px] min-w-[96px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Vcto</span>
            {sortField === 'vencimento' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('favorecido.nome')}
          className="w-[98px] min-w-[98px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center gap-1">
            <span>Favorecido</span>
            {sortField === 'favorecido.nome' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('conta_pagamento.nome')}
          className={cn(
            'w-[100px] min-w-[100px] py-1.5 px-1 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <div className="flex items-center gap-1">
            <span>Conta Pag.</span>
            {sortField === 'conta_pagamento.nome' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('transf_mogo')}
          className={cn(
            'w-[30px] min-w-[30px] max-w-[30px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <div className="flex items-center justify-center gap-1">
            <span title="Movimento Mogo / XML">Mov</span>
            {sortField === 'transf_mogo' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('valor')}
          className="w-[96px] text-right py-1.5 px-1.5 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center justify-end gap-1">
            <span>Valor</span>
            {sortField === 'valor' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('conciliado')}
          className={cn(
            'w-[40px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <div className="flex items-center justify-center gap-1">
            <span title="Conciliado">Conc</span>
            {sortField === 'conciliado' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('validado')}
          className="w-[52px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none"
        >
          <div className="flex items-center justify-center gap-1">
            <span title="Validar">Valid</span>
            {sortField === 'validado' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('data_liquidacao')}
          className={cn(
            'w-[44px] text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <div className="flex items-center justify-center gap-1">
            <span title="Pagamento">Pgt</span>
            {sortField === 'data_liquidacao' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
        <TableHead
          scope="col"
          onClick={() => handleSort('liquidado')}
          className={cn(
            'text-center py-1.5 px-0 text-[10.5px] font-medium uppercase tracking-wide text-background cursor-pointer select-none',
            listingStatus === 'pendentes' ? 'w-[96px] min-w-[96px]' : 'w-[40px] min-w-[40px]',
          )}
          title={listingStatus === 'pendentes' ? 'Ações' : 'Liquidar'}
        >
          <div className="flex items-center justify-center gap-1">
            {listingStatus === 'pendentes' ? (
              <span>Ações</span>
            ) : (
              <Banknote className="w-3.5 h-3.5" aria-label="Liquidar" />
            )}
            {sortField === 'liquidado' ? (
              sortDir === 'asc' ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#C2410C]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#C2410C]" />
              )
            ) : null}
          </div>
        </TableHead>
      </TableRow>
    </TableHeader>
  )
}
