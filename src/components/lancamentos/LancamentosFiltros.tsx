// LancamentosFiltros — barra de filtros da tela /lancamentos (Onda 2b, 16/12/2026).
//
// Extraída de src/pages/Lancamentos.tsx SEM mudança de comportamento: o JSX é o mesmo, e
// todo estado continua morando na página (aqui só chegam valores e setters). Objetivo da
// onda: tirar a página do limite de leitura do Skip (256KB) em partes testáveis na tela.
import type React from 'react'
import { FilterX, Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SimpleCombobox } from '@/components/LancamentoLote'
import type { ComboboxOption } from '@/components/LancamentoLote'

type Setter<T> = React.Dispatch<React.SetStateAction<T>>
export type FiltroLiquidado = 'Todos' | 'Liquidados' | 'Pendentes' | 'A Vencer D30' | 'Vencidos D30'
export type FiltroValidado = 'Todos' | 'Pendentes' | 'Validados'

export interface LancamentosFiltrosProps {
  buscaInput: string
  conciliadoFilter: string
  contaPagamentoComboboxOptions: ComboboxOption[]
  contaPagamentoFilter: string
  dataAte: string
  dataDe: string
  dataPgtoAte: string
  dataPgtoDe: string
  favorecidoFilter: string
  favorecidoOptions: ComboboxOption[]
  filiaisList: Array<{ id: string; nome: string; rotuloCurto: string }>
  filiaisMap: Record<string, string>
  filialFilter: string
  handleClearFilters: () => void
  handleFavorecidoChange: (val: string) => void
  handleFavorecidoResetSearch: () => void
  handleFavorecidoSearch: (searchTerm: string) => Promise<void>
  hasActiveFilters: boolean
  itemFilter: string
  itemPlanoContasOptions: ComboboxOption[]
  liquidadoFilter: FiltroLiquidado
  loadingFavorecidos: boolean
  loadingFiliais: boolean
  loadingFiltros: boolean
  loadingItensPlanoContas: boolean
  mostrarInativos: boolean
  parceladoFilter: 'Todos' | 'Sim' | 'Nao'
  rateioFilter: 'Todos' | 'Rateio' | 'Nao rateio'
  recorrenteFilter: 'Todos' | 'Sim' | 'Nao'
  refreshing: boolean
  setBarraFiltrosEl: (el: HTMLDivElement | null) => void
  setBuscaInput: Setter<string>
  setConciliadoFilter: Setter<string>
  setContaPagamentoFilter: Setter<string>
  setDataAte: Setter<string>
  setDataDe: Setter<string>
  setDataPgtoAte: Setter<string>
  setDataPgtoDe: Setter<string>
  setFilialFilter: Setter<string>
  setItemFilter: Setter<string>
  setLiquidadoFilter: Setter<FiltroLiquidado>
  setMostrarInativos: Setter<boolean>
  setParceladoFilter: Setter<'Todos' | 'Sim' | 'Nao'>
  setRateioFilter: Setter<'Todos' | 'Rateio' | 'Nao rateio'>
  setRecorrenteFilter: Setter<'Todos' | 'Sim' | 'Nao'>
  setTipoFilter: Setter<string>
  setTipoMovFilter: Setter<string>
  setTransfMogoFilter: Setter<string>
  setValidadoFilter: Setter<FiltroValidado>
  setVencimentoAte: Setter<string>
  setVencimentoDe: Setter<string>
  tipoFilter: string
  tipoMovFilter: string
  transfMogoFilter: string
  validadoFilter: FiltroValidado
  vencimentoAte: string
  vencimentoDe: string
}

export function LancamentosFiltros({
  buscaInput,
  conciliadoFilter,
  contaPagamentoComboboxOptions,
  contaPagamentoFilter,
  dataAte,
  dataDe,
  dataPgtoAte,
  dataPgtoDe,
  favorecidoFilter,
  favorecidoOptions,
  filiaisList,
  filiaisMap,
  filialFilter,
  handleClearFilters,
  handleFavorecidoChange,
  handleFavorecidoResetSearch,
  handleFavorecidoSearch,
  hasActiveFilters,
  itemFilter,
  itemPlanoContasOptions,
  liquidadoFilter,
  loadingFavorecidos,
  loadingFiliais,
  loadingFiltros,
  loadingItensPlanoContas,
  mostrarInativos,
  parceladoFilter,
  rateioFilter,
  recorrenteFilter,
  refreshing,
  setBarraFiltrosEl,
  setBuscaInput,
  setConciliadoFilter,
  setContaPagamentoFilter,
  setDataAte,
  setDataDe,
  setDataPgtoAte,
  setDataPgtoDe,
  setFilialFilter,
  setItemFilter,
  setLiquidadoFilter,
  setMostrarInativos,
  setParceladoFilter,
  setRateioFilter,
  setRecorrenteFilter,
  setTipoFilter,
  setTipoMovFilter,
  setTransfMogoFilter,
  setValidadoFilter,
  setVencimentoAte,
  setVencimentoDe,
  tipoFilter,
  tipoMovFilter,
  transfMogoFilter,
  validadoFilter,
  vencimentoAte,
  vencimentoDe,
}: LancamentosFiltrosProps) {
  return (
    <div
      ref={setBarraFiltrosEl}
      className="sticky top-14 lg:top-2 z-20 bg-card p-3 rounded-sm border border-[#eceef1]  space-y-2.5"
    >
      {refreshing && (
        <div className="flex items-center gap-2 text-xs text-[#C2410C] font-medium bg-orange-50/70 border border-orange-200/60 rounded-md px-2.5 py-1 animate-in fade-in duration-150">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Atualizando lançamentos...</span>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[repeat(24,minmax(0,1fr))] gap-2.5 items-end">
        {/* 1. Filial: Santo Disco, Spazio, BSide */}
        <div className="lg:col-span-4 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Filial</Label>
          <Select value={filialFilter} onValueChange={setFilialFilter} disabled={loadingFiliais}>
            <SelectTrigger
              className="h-8 text-xs disabled:opacity-60"
              aria-label="Filtrar por filial"
            >
              <SelectValue placeholder="Todas">
                {loadingFiliais
                  ? 'Carregando filiais...'
                  : filialFilter === 'Todas'
                    ? 'Todas'
                    : filiaisMap[filialFilter] || filialFilter}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todas">Todas</SelectItem>
              {filiaisList.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.rotuloCurto}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* 2. Competência: De e Até */}
        <div className="lg:col-span-4 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Competência</Label>
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              id="filter-de"
              type="date"
              title="Competência De"
              placeholder="De"
              value={dataDe}
              onChange={(e) => setDataDe(e.target.value)}
              className="h-8 text-xs px-1.5"
              aria-label="Competência De"
            />
            <Input
              id="filter-ate"
              type="date"
              title="Competência Até"
              placeholder="Até"
              value={dataAte}
              onChange={(e) => setDataAte(e.target.value)}
              className="h-8 text-xs px-1.5"
              aria-label="Competência Até"
            />
          </div>
        </div>

        {/* 3. Vencimento: De e Até */}
        <div className="lg:col-span-4 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Vencimento</Label>
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              id="filter-vencimento-de"
              type="date"
              title="Vencimento De"
              placeholder="De"
              value={vencimentoDe}
              onChange={(e) => setVencimentoDe(e.target.value)}
              className="h-8 text-xs px-1.5"
              aria-label="Vencimento De"
            />
            <Input
              id="filter-vencimento-ate"
              type="date"
              title="Vencimento Até"
              placeholder="Até"
              value={vencimentoAte}
              onChange={(e) => setVencimentoAte(e.target.value)}
              className="h-8 text-xs px-1.5"
              aria-label="Vencimento Até"
            />
          </div>
        </div>

        {/* 4. Data Pgto: De e Até */}
        <div className="lg:col-span-4 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Data Pgto</Label>
          <div className="grid grid-cols-2 gap-1.5">
            <Input
              id="filter-pgto-de"
              type="date"
              title="Data Pgto De"
              placeholder="De"
              value={dataPgtoDe}
              onChange={(e) => setDataPgtoDe(e.target.value)}
              className="h-8 text-xs px-2"
              aria-label="Data Pgto De"
            />
            <Input
              id="filter-pgto-ate"
              type="date"
              title="Data Pgto Até"
              placeholder="Até"
              value={dataPgtoAte}
              onChange={(e) => setDataPgtoAte(e.target.value)}
              className="h-8 text-xs px-2"
              aria-label="Data Pgto Até"
            />
          </div>
        </div>

        {/* 5. Tipo: Todos, Credito, Debito */}
        <div className="lg:col-span-2 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Tipo</Label>
          <Select value={tipoFilter} onValueChange={setTipoFilter}>
            <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por tipo">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Credito">Crédito</SelectItem>
              <SelectItem value="Debito">Débito</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 6. Conciliado: Todos, Conciliados, Nao Conciliados */}
        <div className="lg:col-span-2 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Conciliado</Label>
          <Select value={conciliadoFilter} onValueChange={setConciliadoFilter}>
            <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por conciliação">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Conciliados">Conciliados</SelectItem>
              <SelectItem value="Nao Conciliados">Não Conciliados</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 7. Liquidado: Todos, Liquidados, Pendentes */}
        <div className="lg:col-span-2 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium">Liquidado</Label>
          <Select
            value={liquidadoFilter}
            onValueChange={(
              val: 'Todos' | 'Liquidados' | 'Pendentes' | 'A Vencer D30' | 'Vencidos D30',
            ) => setLiquidadoFilter(val)}
          >
            <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por status de liquidação">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Liquidados">Liquidados</SelectItem>
              <SelectItem value="Pendentes">Pendentes</SelectItem>
              <SelectItem value="A Vencer D30">A Vencer D30</SelectItem>
              <SelectItem value="Vencidos D30">Vencidos D30</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 8. Validação: Todos, Validados, Pendentes + toggle Inativos (Houston 08/11) */}
        <div className="lg:col-span-2 space-y-1">
          <Label className="text-[11px] text-muted-foreground font-medium flex items-center justify-between">
            Validar
            <label
              className="flex items-center gap-1.5 cursor-pointer select-none"
              title="Mostrar lançamentos inativados (duplicados de faxina, histórico morto)"
            >
              <input
                type="checkbox"
                checked={mostrarInativos}
                onChange={(e) => setMostrarInativos(e.target.checked)}
                className="h-3 w-3 accent-stone-700"
              />
              <span className="text-[10px] text-muted-foreground">Inativos</span>
            </label>
          </Label>
          <Select
            value={validadoFilter}
            onValueChange={(val: 'Todos' | 'Validados' | 'Pendentes') => setValidadoFilter(val)}
          >
            <SelectTrigger className="h-8 text-xs" aria-label="Filtrar por status de validação">
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Validados">Validados</SelectItem>
              <SelectItem value="Pendentes">Pendentes</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Linha 2 de Filtros: Favorecido, Item, Conta Pagamento, Tipo Mov., Transf. Mogo, Pagamentos Recorrentes, Parcelados, Buscar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[repeat(24,minmax(0,1fr))] gap-2.5 pt-2 border-t border-stone-100 items-end">
        {/* 1. Favorecido (SimpleCombobox com busca no servidor) */}
        <div className="lg:col-span-4 space-y-1">
          <Label
            htmlFor="filter-favorecido"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Favorecido
          </Label>
          <SimpleCombobox
            id="filter-favorecido"
            value={favorecidoFilter}
            onChange={handleFavorecidoChange}
            options={favorecidoOptions}
            placeholder="Todos os favorecidos"
            loading={loadingFavorecidos || loadingFiltros}
            loadingMessage="Buscando favorecidos..."
            emptyStateMessage="Nenhum favorecido disponível"
            noResultsMessage="Nenhum favorecido encontrado"
            compact
            clearable
            ariaLabel="Filtrar por favorecido"
            onSearchChange={handleFavorecidoSearch}
            onResetSearch={handleFavorecidoResetSearch}
            searchDebounceMs={300}
            triggerClassName="h-8 text-xs min-h-[32px]"
          />
        </div>

        {/* 2. Item (SimpleCombobox buscando contas ativas analíticas) */}
        <div className="lg:col-span-4 space-y-1">
          <Label
            htmlFor="filter-item-plano-contas"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Item (Plano de Contas)
          </Label>
          <SimpleCombobox
            id="filter-item-plano-contas"
            value={itemFilter}
            onChange={setItemFilter}
            options={itemPlanoContasOptions}
            placeholder="Todos os itens"
            loading={loadingItensPlanoContas}
            loadingMessage="Carregando itens..."
            emptyStateMessage="Nenhum item disponível"
            noResultsMessage="Nenhum item encontrado"
            compact
            clearable
            ariaLabel="Filtrar por item do plano de contas"
            triggerClassName="h-8 text-xs min-h-[32px]"
          />
        </div>

        {/* 3. Conta Pagamento (SimpleCombobox com busca local) */}
        <div className="lg:col-span-3 space-y-1">
          <Label
            htmlFor="filter-conta-pagamento"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Conta Pagamento
          </Label>
          <SimpleCombobox
            id="filter-conta-pagamento"
            value={contaPagamentoFilter}
            onChange={setContaPagamentoFilter}
            options={contaPagamentoComboboxOptions}
            placeholder="Todas as contas"
            loading={loadingFiltros}
            loadingMessage="Carregando contas..."
            emptyStateMessage="Nenhuma conta de pagamento"
            noResultsMessage="Nenhuma conta encontrada"
            compact
            clearable
            ariaLabel="Filtrar por conta de pagamento"
            triggerClassName="h-8 text-xs min-h-[32px]"
          />
        </div>

        {/* 4. Tipo Mov. */}
        <div className="lg:col-span-2 space-y-1">
          <Label
            htmlFor="filter-tipo-mov"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Tipo Mov.
          </Label>
          <Select
            value={tipoMovFilter || 'todos'}
            onValueChange={(val) => setTipoMovFilter(val === 'todos' ? '' : val)}
          >
            <SelectTrigger
              id="filter-tipo-mov"
              className="h-8 text-xs"
              aria-label="Filtrar por tipo de movimento"
            >
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos</SelectItem>
              <SelectItem value="Gera XML">Gera XML</SelectItem>
              <SelectItem value="Nao Gera XML">Não Gera XML</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 5. Transf. Mogo */}
        <div className="lg:col-span-2 space-y-1">
          <Label
            htmlFor="filter-transf-mogo"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Transf. Mogo
          </Label>
          <Select value={transfMogoFilter} onValueChange={setTransfMogoFilter}>
            <SelectTrigger
              id="filter-transf-mogo"
              className="h-8 text-xs"
              aria-label="Filtrar por Transf. Mogo"
            >
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Pendente">Pendente</SelectItem>
              <SelectItem value="Confirmado">Confirmado</SelectItem>
              <SelectItem value="Erro">Erro</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 6. Pagamentos Recorrentes (Dropdown: Todos, Sim, Não) */}
        <div className="lg:col-span-2 space-y-1">
          <Label
            htmlFor="filter-recorrente"
            className="text-[11px] text-muted-foreground font-medium whitespace-nowrap truncate"
            title="Pagamentos Recorrentes"
          >
            Recorrentes
          </Label>
          <Select
            value={recorrenteFilter}
            onValueChange={(val: 'Todos' | 'Sim' | 'Nao') => setRecorrenteFilter(val)}
          >
            <SelectTrigger
              id="filter-recorrente"
              className="h-8 text-xs"
              aria-label="Filtrar por pagamentos recorrentes"
            >
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Sim">Sim</SelectItem>
              <SelectItem value="Nao">Não</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 7. Parcelados (Dropdown: Todos, Sim, Não) */}
        <div className="lg:col-span-2 space-y-1">
          <Label
            htmlFor="filter-parcelado"
            className="text-[11px] text-muted-foreground font-medium"
          >
            Parcelados
          </Label>
          <Select
            value={parceladoFilter}
            onValueChange={(val: 'Todos' | 'Sim' | 'Nao') => setParceladoFilter(val)}
          >
            <SelectTrigger
              id="filter-parcelado"
              className="h-8 text-xs"
              aria-label="Filtrar por parcelados"
            >
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Sim">Sim</SelectItem>
              <SelectItem value="Nao">Não</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 8. Rateio (Dropdown: Todos, Rateio, Não rateio) */}
        <div className="lg:col-span-2 space-y-1">
          <Label htmlFor="filter-rateio" className="text-[11px] text-muted-foreground font-medium">
            Rateio
          </Label>
          <Select
            value={rateioFilter}
            onValueChange={(val: 'Todos' | 'Rateio' | 'Nao rateio') => setRateioFilter(val)}
          >
            <SelectTrigger
              id="filter-rateio"
              className="h-8 text-xs"
              aria-label="Filtrar por rateio"
            >
              <SelectValue placeholder="Todos" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="Todos">Todos</SelectItem>
              <SelectItem value="Rateio">Rateio</SelectItem>
              <SelectItem value="Nao rateio">Não rateio</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* 9. Campo de Busca Compacto e Limpar Filtros */}
        <div className="lg:col-span-3 flex items-end gap-2">
          <div className="flex-1 min-w-0 max-w-full lg:max-w-[176px] space-y-1">
            <Label htmlFor="search-input" className="text-[11px] text-muted-foreground font-medium">
              Buscar
            </Label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="search-input"
                type="text"
                placeholder="Descrição, documento..."
                value={buscaInput}
                onChange={(e) => setBuscaInput(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
          </div>

          {hasActiveFilters && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={handleClearFilters}
                  className="h-8 w-8 text-stone-600 hover:text-stone-900 shrink-0 self-end"
                  aria-label="Limpar filtros"
                >
                  <FilterX className="w-4 h-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>
                <p className="text-xs">Limpar filtros</p>
              </TooltipContent>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  )
}
