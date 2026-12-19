// LoteGradeItens — grade de itens do lote (linhas, ações por linha e rodapé com o total)
// (Onda 3b, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam no LancamentoLote.
import { SimpleCombobox } from './SimpleCombobox'
import type { ComboboxOption, GridLine, HeaderState } from './tipos'
import { extractRelationId, formatCurrency, getFormattedValorKg } from './utilitarios'
import { CustoMedioCell } from '@/components/lote/CustoMedioCell'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { AlertTriangle, Copy, Loader2, Lock, Pencil, Plus, Trash2, UserCheck } from 'lucide-react'
import React from 'react'

type TipoMovValor = 'Gera XML' | 'Nao Gera XML'

export interface LoteGradeItensProps {
  PARCELAS_POR_PAGINA: 24
  advanceGridField: (
    lineId: string,
    field:
      | 'favorecido'
      | 'qtd'
      | 'valor_total'
      | 'tipo_mov'
      | 'aponta_folha'
      | 'descricao'
      | 'item'
      | 'secao'
      | 'unid'
      | 'peso'
      | 'remove',
  ) => void
  batchTotal: number
  combinedLineFavorecidosOptions: ComboboxOption[]
  contaApuraCustoMedio: (contaId: string) => boolean
  destinoApontamento: string
  divergenciaValor: boolean
  draftSummary: { documento: string; data: string; chave_acesso: string; valor: number }
  evaluatePeso: (lineId: string) => void
  evaluateValorTotal: (lineId: string) => void
  expressionErrors: Record<string, boolean>
  favorecidoMode: 'unico' | 'multiplos'
  favorecidoTemPerfilApontamento: boolean
  fetchFavorecidoFormaPgto: (
    favorecidoId: string,
    target: 'header' | { lineId: string },
  ) => Promise<string>
  getLinePlanoContasConfig: (
    lineFavorecidoId: string,
    selectedContaId: string,
    isLearnedAccount?: boolean,
  ) => { options: ComboboxOption[]; emptyMessage: string; isFilteredOut: boolean }
  handleAddLine: () => void
  handleDuplicateLine: (sourceLineId: string) => void
  handleFavorecidoResetSearch: () => void
  handleFavorecidoSearch: (searchTerm: string) => Promise<void>
  handleLineKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
    isLastCol: boolean,
  ) => void
  handleOpenFavorecidoCreate: (target: string) => void
  handleOpenFavorecidoEdit: (target: string, favorecidoId?: string) => Promise<void>
  handlePesoBlur: (lineId: string) => void
  handlePesoKeyDown: (e: React.KeyboardEvent<HTMLInputElement>, lineId: string, idx: number) => void
  handleRemoveLine: (lineId: string) => void
  handleValorTotalBlur: (lineId: string) => void
  handleValorTotalKeyDown: (
    e: React.KeyboardEvent<HTMLInputElement>,
    lineId: string,
    idx: number,
  ) => void
  header: HeaderState
  isLockedByStatus: boolean
  isSaving: boolean
  itemDaConta: (contaId: string) => { id: string; tipo: '' | 'sku' | 'produto' }
  lineErrors: Record<string, Record<string, string>>
  lines: GridLine[]
  linesVisiveis: GridLine[]
  linhaTravadaPorParcela: (line: GridLine) => boolean
  loadingFavorecidos: boolean
  loadingPlanoContas: boolean
  loadingUnidadesMedida: boolean
  paginaParcelas: number
  parcelasDisponiveis: number[]
  parseXmlFlag: (raw: unknown) => boolean
  pendingFavorecidoTextRef: React.RefObject<{ header: string; lines: Map<string, string> }>
  planoContasMap: Map<
    string,
    {
      nome: string
      codigo: number
      unidade_padrao?: string
      unidade_padrao_sigla?: string
      unidade_padrao_nome?: string
      secao?: string
      origem_tipo?: string
      origem_id?: string
      habilita_recorrencia: boolean
      habilita_lancamentos?: boolean
      apura_custo_medio?: boolean
      comportamento_item?: string
    }
  >
  precisaPaginacao: boolean
  setGridRef: (key: string, el: HTMLElement) => void
  setPaginaParcelas: React.Dispatch<React.SetStateAction<number>>
  skuEspelhoRef: React.RefObject<
    Map<string, { fator_conversao_compra: number; unidade_consumo: string }>
  >
  totalPaginasParcelas: number
  unidadesMedidaOptions: ComboboxOption[]
  updateLineField: (lineId: string, field: keyof GridLine, val: string | number | boolean) => void
}

export function LoteGradeItens({
  PARCELAS_POR_PAGINA,
  advanceGridField,
  batchTotal,
  combinedLineFavorecidosOptions,
  contaApuraCustoMedio,
  destinoApontamento,
  divergenciaValor,
  draftSummary,
  evaluatePeso,
  evaluateValorTotal,
  expressionErrors,
  favorecidoMode,
  favorecidoTemPerfilApontamento,
  fetchFavorecidoFormaPgto,
  getLinePlanoContasConfig,
  handleAddLine,
  handleDuplicateLine,
  handleFavorecidoResetSearch,
  handleFavorecidoSearch,
  handleLineKeyDown,
  handleOpenFavorecidoCreate,
  handleOpenFavorecidoEdit,
  handlePesoBlur,
  handlePesoKeyDown,
  handleRemoveLine,
  handleValorTotalBlur,
  handleValorTotalKeyDown,
  header,
  isLockedByStatus,
  isSaving,
  itemDaConta,
  lineErrors,
  lines,
  linesVisiveis,
  linhaTravadaPorParcela,
  loadingFavorecidos,
  loadingPlanoContas,
  loadingUnidadesMedida,
  paginaParcelas,
  parcelasDisponiveis,
  parseXmlFlag,
  pendingFavorecidoTextRef,
  planoContasMap,
  precisaPaginacao,
  setGridRef,
  setPaginaParcelas,
  skuEspelhoRef,
  totalPaginasParcelas,
  unidadesMedidaOptions,
  updateLineField,
}: LoteGradeItensProps) {
  return (
    <>
      {/* ===================== GRID SECTION ===================== */}
      <div className="space-y-3 relative">
        {isSaving && (
          <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] z-10 flex items-center justify-center rounded-lg">
            <div className="flex items-center gap-2 bg-white px-4 py-2 rounded-lg shadow border border-stone-200 text-stone-700 text-sm font-medium">
              <Loader2 className="w-5 h-5 animate-spin text-primary" />
              <span>Salvando lançamentos...</span>
            </div>
          </div>
        )}

        <div className="border border-stone-200 rounded-lg overflow-x-auto shadow-xs max-h-[76vh]">
          <TooltipProvider>
            <Table className="w-full min-w-[940px] text-xs">
              {precisaPaginacao && (
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 bg-stone-50 border-b border-stone-200 text-[11px]">
                  <span className="text-stone-600">
                    {parcelasDisponiveis.length} parcelas · página {paginaParcelas} de{' '}
                    {totalPaginasParcelas} ·{' '}
                    <span className="font-mono">
                      {parcelasDisponiveis[(paginaParcelas - 1) * PARCELAS_POR_PAGINA] ?? ''}–
                      {parcelasDisponiveis[
                        Math.min(
                          paginaParcelas * PARCELAS_POR_PAGINA - 1,
                          parcelasDisponiveis.length - 1,
                        )
                      ] ?? ''}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => setPaginaParcelas((p) => Math.max(1, p - 1))}
                      disabled={paginaParcelas <= 1}
                    >
                      Anterior
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[11px]"
                      onClick={() =>
                        setPaginaParcelas((p) => Math.min(totalPaginasParcelas, p + 1))
                      }
                      disabled={paginaParcelas >= totalPaginasParcelas}
                    >
                      Próxima
                    </Button>
                  </div>
                </div>
              )}
              <TableHeader className="bg-stone-100/75 sticky top-0 z-20 shadow-xs">
                <TableRow>
                  {/* 1. Item: w-[280px] min-w-[240px] */}
                  <TableHead
                    scope="col"
                    className="w-[280px] min-w-[240px] px-2 py-1.5 font-semibold text-stone-800"
                  >
                    Item <span className="text-red-500">*</span>
                  </TableHead>
                  {/* Favorecido por linha (opcional quando Múltiplos) */}
                  {favorecidoMode === 'multiplos' && (
                    <TableHead
                      scope="col"
                      className="min-w-[240px] px-2 py-1.5 font-semibold text-stone-800"
                    >
                      Favorecido
                    </TableHead>
                  )}
                  {/* 2. Secao: largura fixa ~w-[170px] min-w-[160px] */}
                  <TableHead
                    scope="col"
                    className="w-[170px] min-w-[160px] px-2 py-1.5 font-semibold text-stone-800"
                  >
                    Secao
                  </TableHead>
                  {/* 3. Unid: min-width 80px */}
                  <TableHead
                    scope="col"
                    className="w-[90px] min-w-[80px] px-2 py-1.5 font-semibold text-stone-800"
                  >
                    Unid
                  </TableHead>
                  {/* Parcela: identifica a ocorrência e casa os itens. */}
                  <TableHead
                    scope="col"
                    className="w-[62px] min-w-[62px] px-1 py-1.5 font-semibold text-stone-800 text-center"
                  >
                    Parc.
                  </TableHead>
                  {/* 4. Qtd: OCULTA (Fábio, 14/11/2026) — sempre 1, sem função
                              no lançamento manual. A coluna segue no <colgroup> para não
                              desalinhar a grade; só o cabeçalho e a célula somem. */}
                  {/* 5. Qtd/Peso: min-width 110px — a GRANDEZA da linha
                              (Kg, Unid, Cx, L…). Vem do XML na importação e é livre
                              na edição manual. É o divisor do $ Unit. */}
                  <TableHead
                    scope="col"
                    className="w-[110px] min-w-[110px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                          Qtd/Peso
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        Quantidade na grandeza da linha (Kg, Unid, Cx, L). Vem do XML na importação
                        de NF-e e é livre na edição manual.
                      </TooltipContent>
                    </Tooltip>
                  </TableHead>
                  {/* 6. $ Total (input): largura fixa ~135px */}
                  <TableHead
                    scope="col"
                    className="w-[135px] min-w-[135px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                  >
                    Valor <span className="text-red-500">*</span>
                  </TableHead>
                  {/* 7. $/Kg (calculated): largura fixa ~117px */}
                  <TableHead
                    scope="col"
                    className="w-[117px] min-w-[117px] px-2 py-1.5 font-semibold text-stone-800 text-right"
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                          $ Unit.
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        Valor unitário — $ Total dividido pela Qtd/Peso da linha
                      </TooltipContent>
                    </Tooltip>
                  </TableHead>
                  {/* 8. Custo Médio (indicador, 13/11/2026): referência do item
                              ou do mês da conta. Não é input — só sinaliza quando o
                              valor digitado sai da régua adaptativa. */}
                  <TableHead
                    scope="col"
                    className="w-[92px] min-w-[92px] px-1 py-1.5 font-semibold text-stone-800 text-right"
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="cursor-help underline decoration-dotted decoration-stone-400 underline-offset-2 whitespace-nowrap">
                          Custo Médio
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs">
                        Referência do item (R$/kg, compras dos últimos 4 meses) ou da conta (R$/mês,
                        mediana de 6 meses). Aparece só em conta com &quot;Apura custo médio&quot;
                        ligado no Plano de Contas.
                      </TooltipContent>
                    </Tooltip>
                  </TableHead>
                  {/* 9. Histórico / Descricao: largura base ~286px min-w-[180px], flexível sem teto (+30px herdados da coluna Gera XML removida) */}
                  <TableHead
                    scope="col"
                    className="w-[256px] min-w-[180px] px-2 py-1.5 font-semibold text-stone-800"
                  >
                    Descrição
                  </TableHead>
                  {/* 10. Ações (Duplicar, Gera XML, Remover): min 192px */}
                  <TableHead
                    scope="col"
                    className="w-[192px] min-w-[192px] px-1 py-1.5 text-center font-semibold text-stone-800"
                  >
                    <span className="sr-only">Ações</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {linesVisiveis.map((line, idx) => {
                  const errs = lineErrors[line.id] || {}
                  // ITEM EFETIVO DA LINHA (10/12/2026).
                  //
                  // A conta pode apontar para o insumo/produto e a linha
                  // estar sem `sku`/`produto` gravado — foi o que aconteceu
                  // com as 2 linhas deste lote. Sem o item o motor de custo
                  // crava "sem item" e o estoque fica sem o que baixar.
                  // Aqui o item é derivado da CONTA (fonte da verdade do
                  // Tronco), sem gravar nada de volta no estado da linha.
                  const itemEfetivo = line.sku
                    ? { id: line.sku, tipo: 'sku' as const }
                    : line.produto
                      ? { id: line.produto, tipo: 'produto' as const }
                      : itemDaConta(line.conta)
                  const contaEfetiva = line.conta
                  const selectedItemInfo = line.conta ? planoContasMap.get(line.conta) : null
                  const secaoNome = selectedItemInfo?.secao || ''
                  const linePlanoConfig = getLinePlanoContasConfig(
                    line.favorecido,
                    line.conta,
                    Boolean(line.conta_aprendida),
                  )

                  return (
                    <TableRow key={line.id} className="hover:bg-stone-50/50">
                      {/* 1. Item */}
                      <TableCell
                        style={{ position: 'relative', overflow: 'visible' }}
                        className="align-top px-2 py-1.5 w-[280px] min-w-[240px]"
                      >
                        <SimpleCombobox
                          ref={(el) => setGridRef(`${line.id}_item`, el)}
                          value={line.conta}
                          onChange={(val) => updateLineField(line.id, 'conta', val)}
                          options={linePlanoConfig.options}
                          placeholder="Selecionar item..."
                          loading={loadingPlanoContas}
                          loadingMessage="Buscando itens..."
                          emptyStateMessage={linePlanoConfig.emptyMessage}
                          noResultsMessage="Nenhuma conta encontrada"
                          disabled={isSaving}
                          compact={true}
                          hasError={Boolean(errs.conta)}
                          ariaLabel={`Item da linha ${idx + 1}`}
                          onAutoAdvance={() => advanceGridField(line.id, 'item')}
                          gridColumnWidth={true}
                          isGridLine={true}
                        />
                        {linePlanoConfig.isFilteredOut && (
                          <p className="text-[10px] text-amber-700 mt-1 font-medium bg-amber-50 px-1 py-0.5 rounded border border-amber-200">
                            Aviso: conta não vinculada ao favorecido selecionado
                          </p>
                        )}
                        {errs.conta && (
                          <p className="text-[10px] text-red-600 mt-1 font-medium">{errs.conta}</p>
                        )}
                      </TableCell>

                      {/* Favorecido por linha (opcional quando Múltiplos) */}
                      {favorecidoMode === 'multiplos' && (
                        <TableCell
                          style={{ position: 'relative', overflow: 'visible' }}
                          className="align-top px-2 py-1.5 min-w-[240px]"
                        >
                          <div className="flex items-center gap-1">
                            <div className="flex-1 min-w-0">
                              <SimpleCombobox
                                ref={(el) => setGridRef(`${line.id}_favorecido`, el)}
                                value={line.favorecido || ''}
                                onPendingTextChange={(text) => {
                                  if (text) {
                                    pendingFavorecidoTextRef.current.lines.set(line.id, text)
                                  } else {
                                    pendingFavorecidoTextRef.current.lines.delete(line.id)
                                  }
                                }}
                                onChange={(val) => {
                                  updateLineField(line.id, 'favorecido', val)
                                  if (val) {
                                    fetchFavorecidoFormaPgto(val, { lineId: line.id })
                                  }
                                }}
                                options={combinedLineFavorecidosOptions}
                                placeholder="Favorecido (opcional)"
                                loading={loadingFavorecidos}
                                loadingMessage="Buscando..."
                                emptyStateMessage="Nenhum favorecido cadastrado"
                                noResultsMessage="Nenhum favorecido encontrado"
                                searchDebounceMs={300}
                                onSearchChange={handleFavorecidoSearch}
                                onResetSearch={handleFavorecidoResetSearch}
                                disabled={
                                  isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                }
                                compact={true}
                                clearable={true}
                                ariaLabel={`Favorecido da linha ${idx + 1}`}
                                onAutoAdvance={() => advanceGridField(line.id, 'favorecido')}
                                gridColumnWidth={true}
                                isGridLine={true}
                                autoOpenOnFocus={false}
                              />
                            </div>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    onMouseDown={(e) => {
                                      e.preventDefault()
                                    }}
                                    onClick={() => {
                                      handleOpenFavorecidoCreate(line.id)
                                    }}
                                    disabled={
                                      isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                    }
                                    aria-label="Adicionar favorecido"
                                    className="min-h-[44px] min-w-[44px] h-9 w-9 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Plus className="w-3.5 h-3.5 text-primary" />
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">Adicionar favorecido</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  tabIndex={
                                    isLockedByStatus ||
                                    (!line.favorecido &&
                                      !pendingFavorecidoTextRef.current.lines.get(line.id))
                                      ? -1
                                      : undefined
                                  }
                                >
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="icon"
                                    onMouseDown={(e) => {
                                      e.preventDefault()
                                    }}
                                    onClick={() => {
                                      handleOpenFavorecidoEdit(line.id, line.favorecido || '')
                                    }}
                                    disabled={
                                      isSaving ||
                                      (!line.favorecido &&
                                        !pendingFavorecidoTextRef.current.lines.get(line.id)) ||
                                      isLockedByStatus ||
                                      linhaTravadaPorParcela(line)
                                    }
                                    aria-label="Editar favorecido"
                                    className="min-h-[44px] min-w-[44px] h-9 w-9 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </Button>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top">Editar favorecido</TooltipContent>
                            </Tooltip>
                          </div>
                        </TableCell>
                      )}

                      {/* 2. Secao (Read-only parent level name): largura fixa ~w-[170px] min-w-[160px] */}
                      <TableCell className="align-middle px-2 py-1.5 w-[170px] min-w-[160px]">
                        {loadingPlanoContas ? (
                          <Skeleton className="h-6 w-full rounded bg-stone-200" />
                        ) : secaoNome ? (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div className="w-[154px] truncate text-xs text-stone-700 font-medium cursor-default">
                                {secaoNome}
                              </div>
                            </TooltipTrigger>
                            <TooltipContent side="top">
                              <p className="text-xs">{secaoNome}</p>
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          <span className="text-stone-400 font-mono text-xs select-none">—</span>
                        )}
                      </TableCell>

                      {/* 3. Unid: min-w 80px */}
                      <TableCell
                        style={{ position: 'relative', overflow: 'visible' }}
                        className="align-top px-2 py-1.5 w-[90px] min-w-[80px]"
                      >
                        <SimpleCombobox
                          ref={(el) => setGridRef(`${line.id}_unid`, el)}
                          value={line.unidade_medida}
                          onChange={(val) => updateLineField(line.id, 'unidade_medida', val)}
                          options={unidadesMedidaOptions}
                          placeholder="Unid"
                          loading={loadingUnidadesMedida}
                          loadingMessage="..."
                          emptyStateMessage="Nenhuma unid"
                          noResultsMessage="Não encontrada"
                          disabled={isSaving || isLockedByStatus || linhaTravadaPorParcela(line)}
                          compact={true}
                          ariaLabel="Unidade de Medida"
                          onAutoAdvance={() => advanceGridField(line.id, 'unid')}
                          gridColumnWidth={true}
                          isGridLine={true}
                        />
                      </TableCell>

                      {/* 3.5 Parcela: mostra o índice da ocorrência e,
                                  quando liquidada, marca o par inteiro. */}
                      <TableCell className="align-top px-1 py-1.5 text-center w-[62px] min-w-[62px]">
                        {typeof line.parcelaAtual === 'number' && line.parcelaAtual > 0 ? (
                          <div className="flex flex-col items-center justify-center h-9">
                            <span
                              className={cn(
                                'text-[11px] font-mono font-semibold leading-none',
                                line.parcelaLiquidada ? 'text-emerald-700' : 'text-stone-600',
                              )}
                              title={
                                line.parcelaLiquidada
                                  ? 'Parcela liquidada — travada'
                                  : 'Parcela em aberto'
                              }
                            >
                              {line.parcelaAtual}
                              {line.numParcelas ? `/${line.numParcelas}` : ''}
                            </span>
                            {line.parcelaLiquidada && (
                              <Lock className="w-2.5 h-2.5 text-emerald-700 mt-0.5" />
                            )}
                          </div>
                        ) : (
                          <span className="text-stone-300 text-xs">—</span>
                        )}
                      </TableCell>

                      {/* 4. Qtd: OCULTA (Fábio, 14/11/2026).
                                  Sempre 1 — não tem função no lançamento manual e o
                                  digitador podia pôr "12" sem querer, mudando o custo
                                  médio do item. Mantida no DOM (hidden) para preservar
                                  o alinhamento das colunas e a ordem de tabulação. */}
                      <TableCell className="hidden align-top px-2 py-1.5 text-right w-[55px] min-w-[55px]">
                        <Input
                          ref={(el) => setGridRef(`${line.id}_qtd`, el)}
                          type="text"
                          inputMode="decimal"
                          placeholder="1"
                          value={line.qtd}
                          onChange={(e) => {
                            // Qtd é sempre 1 (Fábio, 14/11/2026). O campo
                            // está oculto; nenhuma digitação pode alterá-lo.
                            void e
                            updateLineField(line.id, 'qtd', '1')
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              advanceGridField(line.id, 'qtd')
                            } else {
                              handleLineKeyDown(e, idx, false)
                            }
                          }}
                          disabled={isSaving || isLockedByStatus || linhaTravadaPorParcela(line)}
                          className={cn(
                            'text-right h-9 text-xs font-mono w-full px-2 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                            isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                          )}
                          aria-label="Quantidade"
                        />
                      </TableCell>

                      {/* 5. Peso: min-w 110px */}
                      <TableCell className="align-top px-2 py-1.5 text-right w-[110px] min-w-[110px]">
                        <Input
                          ref={(el) => setGridRef(`${line.id}_peso`, el)}
                          type="text"
                          inputMode="decimal"
                          placeholder="0,000"
                          value={line.peso_total}
                          onChange={(e) => {
                            if (linhaTravadaPorParcela(line)) return
                            updateLineField(line.id, 'peso_total', e.target.value)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              evaluatePeso(line.id)
                              advanceGridField(line.id, 'peso')
                            } else {
                              handlePesoKeyDown(e, line.id, idx)
                            }
                          }}
                          onBlur={() => handlePesoBlur(line.id)}
                          disabled={isSaving || isLockedByStatus || linhaTravadaPorParcela(line)}
                          className={cn(
                            'text-right h-9 text-xs font-mono w-full px-2 transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                            expressionErrors[`${line.id}_peso`] &&
                              'border-red-500 ring-2 ring-red-400 animate-shake',
                            isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                          )}
                          title="Quantidade que entra no estoque, na unidade da coluna Unid. O FC Compras não converte nada — informe exatamente o número que deve ser estocado."
                          aria-label="Quantidade digitada — entra no estoque exatamente como informada"
                        />
                        {/* ESPELHO (Fábio, 15/11/2026) — mostra o equivalente na
                                    unidade de CONSUMO do item. Serve para o usuário que tem o
                                    hábito antigo (digitava em kg) perceber na hora quando o
                                    número está na grandeza errada, sem precisar de treinamento.
                                    Só aparece quando a unidade da linha difere da de consumo. */}
                        {(() => {
                          // O FCCE e a unidade de consumo vivem no SKU, não
                          // na conta. O map do plano só tem origem_id.
                          const contaItem = planoContasMap.get(line.conta) as
                            | { origem_id?: string | null; origem_tipo?: string }
                            | undefined
                          const skuInfo =
                            contaItem?.origem_id && String(contaItem.origem_tipo || '') === 'insumo'
                              ? skuEspelhoRef.current.get(String(contaItem.origem_id))
                              : undefined
                          const fcce =
                            typeof skuInfo?.fator_conversao_compra === 'number' &&
                            skuInfo.fator_conversao_compra > 0
                              ? skuInfo.fator_conversao_compra
                              : 0
                          // OPÇÃO A (Fábio, 15/11/2026): o Qtd/Peso é SEMPRE
                          // em unidades de compra. O FCCE é aplicado sempre e
                          // o espelho mostra o peso real. Não existe mais
                          // "converter só quando a unidade difere" — a coluna
                          // Unid deixou de ser a grandeza do número.
                          // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                          //
                          // Abaixo do Qtd/Peso mostra o CONTEÚDO CRU do campo
                          // `fator_conversao_compra` — sem conversão, sem
                          // cálculo, sem multiplicar nada. É só o número que
                          // está no cadastro do insumo, para o usuário saber
                          // que existe um fator de referência.
                          //
                          // Antes aqui havia "= 25,000 KG" (peso x fator), que
                          // sugeria conversão e assustava.
                          // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                          // Mostra o CONTEÚDO CRU do campo — sem conversão,
                          // sem cálculo, sem multiplicar nada.
                          const fcCru =
                            typeof skuInfo?.fator_conversao_compra === 'number'
                              ? skuInfo.fator_conversao_compra
                              : null
                          const mostrarLegendaFc = fcCru !== null && fcCru !== 0 && fcCru !== 1
                          void skuInfo
                          // E4: mostra o FC Compras CRU quando ele existe e não
                          // é 0 nem 1. Nada é multiplicado.
                          // E4 (Fábio, 17/11/2026): LEGENDA DO FC COMPRAS.
                          //
                          // Abaixo do Qtd/Peso mostra o CONTEÚDO CRU do campo
                          // `fator_conversao_compra` do cadastro do insumo —
                          // sem conversão, sem cálculo, sem multiplicar nada.
                          //
                          // Antes aqui havia "= 25,000 KG" (peso × fator), que
                          // sugeria que o sistema converteria.
                          if (!fcce || fcce === 1) return null
                          return (
                            <p className="text-[10px] text-muted-foreground font-medium text-right mt-0.5 whitespace-nowrap">
                              FC {fcce}
                            </p>
                          )
                        })()}
                      </TableCell>

                      {/* 6. $ Total (input): largura fixa ~135px */}
                      <TableCell className="align-top px-2 py-1.5 text-right w-[135px] min-w-[135px]">
                        <Input
                          ref={(el) => setGridRef(`${line.id}_valor_total`, el)}
                          type="text"
                          inputMode="decimal"
                          placeholder="R$ 0,00"
                          value={line.valor_total}
                          onChange={(e) => {
                            if (linhaTravadaPorParcela(line)) return
                            updateLineField(line.id, 'valor_total', e.target.value)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              evaluateValorTotal(line.id)
                              advanceGridField(line.id, 'valor_total')
                            } else {
                              handleValorTotalKeyDown(e, line.id, idx)
                            }
                          }}
                          onBlur={() => handleValorTotalBlur(line.id)}
                          disabled={isSaving || isLockedByStatus || linhaTravadaPorParcela(line)}
                          className={cn(
                            'text-right h-9 text-xs font-mono w-full px-2 transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                            errs.valor_total && 'border-red-500 focus:ring-red-400',
                            expressionErrors[`${line.id}_valor_total`] &&
                              'border-red-500 ring-2 ring-red-400 animate-shake',
                            isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                          )}
                          aria-label="Valor total pago em reais"
                        />
                        {errs.valor_total && (
                          <p className="text-[10px] text-red-600 font-medium whitespace-normal text-right mt-1">
                            {errs.valor_total}
                          </p>
                        )}
                      </TableCell>

                      {/* 7. $/Kg (calculated): largura fixa ~117px */}
                      <TableCell className="align-top px-2 py-1.5 text-right font-mono font-medium w-[117px] min-w-[117px]">
                        <div
                          tabIndex={-1}
                          className="h-9 flex items-center justify-end pr-1 outline-none whitespace-nowrap"
                          aria-label="Valor unitário calculado"
                        >
                          {(() => {
                            // E3 (Fábio, 17/11/2026): o FCCE NÃO entra
                            // no $ Unit. Antes a quantidade era
                            // multiplicada pelo fator e 5 Bag-In-Box a
                            // R$ 89,00 mostravam R$ 3,56 (89÷25) em vez
                            // de R$ 17,80 (89÷5).
                            // (histórico: "$ UNIT PELA QUANTIDADE
                            //  CONVERTIDA — opção A, 15/11/2026")
                            // O Qtd/Peso está em UNIDADES; o preço por
                            // unidade de consumo é
                            //   valor ÷ (qtd × FCCE)
                            // Ex.: 1,99 ÷ (1 × 0,04) = R$ 49,75/kg.
                            // Sem FCCE (ou FCCE = 1), é valor ÷ qtd —
                            // o comportamento antigo.
                            const infoSku = planoContasMap.get(line.conta) as
                              | { origem_id?: string | null; origem_tipo?: string }
                              | undefined
                            const sk = infoSku?.origem_id
                              ? skuEspelhoRef.current.get(String(infoSku.origem_id))
                              : undefined
                            const f =
                              typeof sk?.fator_conversao_compra === 'number' &&
                              sk.fator_conversao_compra > 0
                                ? sk.fator_conversao_compra
                                : 1
                            // E3 (Fábio, 17/11/2026): FCCE fora do $ Unit.
                            // Antes a quantidade era multiplicada pelo
                            // fator e 5 Bag-In-Box a R$ 89,00 davam
                            // R$ 3,56 (89÷25) em vez de R$ 17,80 (89÷5).
                            void f
                            const qtdUn =
                              typeof line.peso_total_num === 'number' ? line.peso_total_num : 0
                            const formatted = getFormattedValorKg(
                              line.valor_total_num,
                              qtdUn,
                              line.qtd,
                            )
                            if (formatted !== '—') {
                              return (
                                <span className="text-stone-900 font-semibold whitespace-nowrap">
                                  {formatted}
                                </span>
                              )
                            }
                            return <span className="text-stone-400 whitespace-nowrap">—</span>
                          })()}
                        </div>
                      </TableCell>

                      {/* 8. Custo Médio (indicador): só lê o que o servidor calculou.
                                  Habilitado quando a conta marcada tem apura_custo_medio. */}
                      <TableCell className="align-top px-1 py-1.5 text-right w-[92px] min-w-[92px]">
                        <div className="h-9 flex items-center justify-end">
                          <CustoMedioCell
                            contaId={line.conta || ''}
                            filialId={extractRelationId(header.filial) || header.filial || ''}
                            valorLinha={Number(line.valor_total_num || 0)}
                            valorPesoKg={Number(line.valor_peso_kg_num || 0)}
                            itemId={itemEfetivo.id}
                            itemTipo={itemEfetivo.tipo}
                            comportamento={
                              planoContasMap.get(contaEfetiva)?.comportamento_item || null
                            }
                            habilitado={Boolean(contaEfetiva && contaApuraCustoMedio(contaEfetiva))}
                          />
                        </div>
                      </TableCell>

                      {/* 9. Histórico / Descrição: base ~286px, min 180px, flexível sem teto (+30px herdados da coluna Gera XML removida) */}
                      <TableCell className="align-top px-2 py-1.5 w-[256px] min-w-[180px]">
                        <Input
                          ref={(el) => setGridRef(`${line.id}_descricao`, el)}
                          type="text"
                          maxLength={200}
                          placeholder="Opcional (padrão: item)"
                          value={line.descricao}
                          onChange={(e) => updateLineField(line.id, 'descricao', e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault()
                              if (idx === lines.length - 1) {
                                handleAddLine()
                              } else {
                                advanceGridField(line.id, 'descricao')
                              }
                            } else {
                              handleLineKeyDown(e, idx, true)
                            }
                          }}
                          disabled={isSaving}
                          className="h-9 text-xs w-full truncate placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                          aria-label={`Histórico linha ${idx + 1}`}
                        />
                      </TableCell>

                      {/* 10. Actions (Duplicar, Gera XML, Remover) */}
                      <TableCell className="align-top px-1 py-1.5 text-center w-[192px] min-w-[192px]">
                        <div className="flex items-center justify-center gap-0.5">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDuplicateLine(line.id)}
                                  disabled={isSaving || isLockedByStatus}
                                  aria-label="Duplicar linha"
                                  className="text-stone-400 hover:text-stone-700 h-9 w-8 p-0 inline-flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Copy className="w-4 h-4" />
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top">Duplicar</TooltipContent>
                          </Tooltip>
                          {/* Gera XML (tipo_mov) — toggle de dois estados no grupo de ações */}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span
                                tabIndex={isLockedByStatus ? -1 : undefined}
                                className="inline-flex items-center justify-center h-9 px-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                              >
                                <Checkbox
                                  ref={(el) =>
                                    setGridRef(
                                      `${line.id}_tipo_mov`,
                                      el as unknown as HTMLElement | null,
                                    )
                                  }
                                  id={`gera-xml-${line.id}`}
                                  checked={parseXmlFlag(line.tipo_mov)}
                                  onCheckedChange={(checked: boolean | 'indeterminate') => {
                                    const ligado = checked === true
                                    const proximo: TipoMovValor = ligado
                                      ? 'Gera XML'
                                      : 'Nao Gera XML'
                                    updateLineField(line.id, 'tipo_mov', proximo)
                                    advanceGridField(line.id, 'tipo_mov')
                                  }}
                                  disabled={
                                    isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                  }
                                  className="h-5 w-5"
                                  aria-label={`Selecione para emitir XML — linha ${idx + 1}`}
                                />
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top" className="text-xs">
                              Selecione para emitir XML
                            </TooltipContent>
                          </Tooltip>

                          {/* APONTAMENTO DE RH / FREELANCER (Fábio, 07/12/2026)
                                      Mesmo padrão e mesma linha do "Emitir XML": um
                                      seletor por OCORRÊNCIA, com tooltip, e que só
                                      aparece quando o favorecido tem perfil.
                                      A flag é ADITIVA: continua no financeiro.
                                      O destino vem do perfil, nunca da mão. */}
                          {favorecidoTemPerfilApontamento && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span
                                  tabIndex={isLockedByStatus ? -1 : undefined}
                                  className="inline-flex items-center justify-center h-9 px-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                                >
                                  <span
                                    tabIndex={isLockedByStatus ? -1 : undefined}
                                    className="inline-flex items-center gap-0.5 rounded-md px-1"
                                  >
                                    <UserCheck
                                      className="w-3 h-3 text-amber-600"
                                      aria-hidden="true"
                                    />
                                    <Checkbox
                                      id={`aponta-folha-${line.id}`}
                                      checked={line.aponta_folha === true}
                                      onCheckedChange={(checked) =>
                                        updateLineField(line.id, 'aponta_folha', checked === true)
                                      }
                                      disabled={
                                        isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                      }
                                      className="h-5 w-5 rounded-full border-amber-500 data-[state=checked]:bg-amber-500 data-[state=checked]:border-amber-500 data-[state=checked]:text-white shadow-sm"
                                      aria-label={`Marcar apontamento nesta ocorrência — linha ${idx + 1}`}
                                    />
                                  </span>
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top" className="text-xs max-w-[240px]">
                                {destinoApontamento === 'funcionario'
                                  ? 'Lançar em Apontamentos de RH (Funcionário)'
                                  : 'Lançar em Apuração Freelancer'}
                                <span className="block text-[10px] text-muted-foreground">
                                  Continua no financeiro. A ocorrência passa a constar no livro.
                                </span>
                              </TooltipContent>
                            </Tooltip>
                          )}
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span tabIndex={isLockedByStatus ? -1 : undefined}>
                                <Button
                                  ref={(el) => setGridRef(`${line.id}_remove`, el)}
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleRemoveLine(line.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      advanceGridField(line.id, 'remove')
                                    }
                                  }}
                                  disabled={
                                    isSaving || isLockedByStatus || linhaTravadaPorParcela(line)
                                  }
                                  aria-label="Remover item"
                                  className="text-stone-400 hover:text-red-600 h-9 w-8 p-0 inline-flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </span>
                            </TooltipTrigger>
                            <TooltipContent side="top">Remover linha</TooltipContent>
                          </Tooltip>
                        </div>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </TooltipProvider>
        </div>

        {/* Grid Footer */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={handleAddLine}
            disabled={isSaving || isLockedByStatus}
            aria-label="Adicionar linha"
            className="gap-2 min-h-[44px] text-xs font-medium w-full sm:w-auto disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-4 h-4 text-primary" />
            Adicionar linha
          </Button>

          <div className="flex items-center gap-3 bg-stone-50 border border-stone-200 px-4 py-2 rounded-lg w-full sm:w-auto justify-between sm:justify-end">
            <span className="text-xs font-semibold text-stone-600 uppercase tracking-wider">
              Total do Lote:
            </span>
            {divergenciaValor ? (
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold font-mono text-red-600">
                  {formatCurrency(batchTotal)}
                </span>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex cursor-help">
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="text-xs">
                      {`Divergência de ${formatCurrency(
                        Math.round(Math.abs((draftSummary?.valor ?? 0) - batchTotal) * 100) / 100,
                      )} — valor esperado do XML: ${formatCurrency(draftSummary?.valor ?? 0)}`}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            ) : (
              <span className="text-base font-bold font-mono text-stone-900">
                {formatCurrency(batchTotal)}
              </span>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
