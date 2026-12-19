// LancamentosLinha — uma linha da grade de lançamentos (todas as colunas, edição de vencimento, ações)
// (Onda 2d, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo código; estado e ações continuam na página.
import React from 'react'
import type { RecordModel } from 'pocketbase'
import {
  Banknote,
  Check,
  CheckCircle2,
  Circle,
  Loader2,
  Package,
  Repeat,
  RotateCcw,
  Trash2,
  Unlink,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TableCell, TableRow } from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { RateioBadge, ExcluirRateioAction } from '@/components/RateioAcoes'
import type { ComboboxOption } from '@/components/LancamentoLote'
import type { StatusListagem } from '@/components/lancamentos/LancamentosCabecalho'
import {
  formatCurrency,
  formatDate,
  formatDateShortYear,
  getLoteColor,
  safeNormalizeDateString,
} from '@/components/lancamentos/formatacao'
import type { useToast } from '@/hooks/use-toast'
import { deveExibirBadgeDataAtipica, avaliarDataAtipica } from '@/lib/data-atipica'
import { cn } from '@/lib/utils'
import type { Lancamento, LancamentoCreate } from '@/types/lancamentos'

/** Tudo que a linha usa da página: estado, mapas e ações. Montado uma vez por render. */
export interface LancamentosLinhaContexto {
  approvingIds: Set<string>
  contasComportamentoMap: Record<
    string,
    { controla_estoque: boolean; comportamento_item: string; origem_id: string }
  >
  contasControlaEstoqueMap: Record<string, boolean>
  desconciliandoId: string | null
  editingVctoId: string | null
  editingVctoValue: string
  filiaisMap: Record<string, string>
  getLastLevelAccount: (caminhoOuNome: unknown) => string
  handleCancelEditVcto: () => void
  handleOpenEdit: (item: Lancamento) => void
  handleOpenEditOcorrencia: (item: Lancamento) => void
  handleOpenEditSerie: (item: Lancamento) => void
  handleOpenLiquidarModal: (item: Lancamento) => void
  handleReabrirLancamento: (item: Lancamento) => Promise<void>
  handleReativarLancamento: (item: Lancamento) => Promise<void>
  handleSaveVcto: (item: Lancamento, overrideValue?: string) => Promise<void>
  handleStartEditVcto: (item: Lancamento) => void
  handleToggleSelectOne: (id: string) => void
  handleToggleValidado: (item: Lancamento) => Promise<void>
  listingStatus: StatusListagem
  rawContasPagamento: ComboboxOption[]
  reabrindoId: string | null
  reativandoIds: Set<string>
  recurrencePopoverId: string | null
  refetch: () => Promise<void>
  refreshPendingCount: () => Promise<void>
  savingVctoId: string | null
  selectedIds: Set<string>
  setApprovingIds: React.Dispatch<React.SetStateAction<Set<string>>>
  setDesconciliarConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  setDesconciliarTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  setEditingVctoValue: React.Dispatch<React.SetStateAction<string>>
  setRecurrencePopoverId: React.Dispatch<React.SetStateAction<string | null>>
  setRejectConfirmOpen: React.Dispatch<React.SetStateAction<boolean>>
  setRejectTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  setRetomarRecorrenciaTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  setStopRecorrenciaTarget: React.Dispatch<React.SetStateAction<Lancamento | null>>
  toast: ReturnType<typeof useToast>['toast']
  truncateText: (text: unknown, max: number) => string
  updateLancamentoLocally: (id: string, partial: Partial<Lancamento>) => void
  updateLancamentoMutate: (id: string, data: Partial<LancamentoCreate>) => Promise<Lancamento>
  user: RecordModel | null
}

export function LancamentosLinha({
  item,
  ctx,
}: {
  item: Lancamento
  ctx: LancamentosLinhaContexto
}) {
  const {
    approvingIds,
    contasComportamentoMap,
    contasControlaEstoqueMap,
    desconciliandoId,
    editingVctoId,
    editingVctoValue,
    filiaisMap,
    getLastLevelAccount,
    handleCancelEditVcto,
    handleOpenEdit,
    handleOpenEditOcorrencia,
    handleOpenEditSerie,
    handleOpenLiquidarModal,
    handleReabrirLancamento,
    handleReativarLancamento,
    handleSaveVcto,
    handleStartEditVcto,
    handleToggleSelectOne,
    handleToggleValidado,
    listingStatus,
    rawContasPagamento,
    reabrindoId,
    reativandoIds,
    recurrencePopoverId,
    refetch,
    refreshPendingCount,
    savingVctoId,
    selectedIds,
    setApprovingIds,
    setDesconciliarConfirmOpen,
    setDesconciliarTarget,
    setEditingVctoValue,
    setRecurrencePopoverId,
    setRejectConfirmOpen,
    setRejectTarget,
    setRetomarRecorrenciaTarget,
    setStopRecorrenciaTarget,
    toast,
    truncateText,
    updateLancamentoLocally,
    updateLancamentoMutate,
    user,
  } = ctx
  if (!item || typeof item !== 'object') return null
  const safeId = item.id ? String(item.id) : ''
  if (!safeId) return null

  try {
    const safeExpand =
      item && typeof (item as any).expand === 'object' && (item as any).expand !== null
        ? (item as any).expand
        : {}
    const caminhoCompleto = String(
      item?.conta_caminho ||
        item?.conta_nome ||
        (safeExpand?.conta && typeof safeExpand.conta === 'object' && 'nome' in safeExpand.conta
          ? safeExpand.conta.nome
          : '') ||
        (safeExpand?.plano_contas &&
        typeof safeExpand.plano_contas === 'object' &&
        'nome' in safeExpand.plano_contas
          ? safeExpand.plano_contas.nome
          : '') ||
        '—',
    )
    // Mostrar apenas o último nível do Plano de Contas
    const lastLevelItem = getLastLevelAccount(caminhoCompleto) || 'Item não identificado'
    const displayItem = truncateText(lastLevelItem, 35)

    // DESTAQUE: compra numa conta que controla estoque, com quantidade,
    // sem item em lugar nenhum. Nenhuma coluna nova — so a linha em vermelho.
    const comportamentoDaConta = String(
      contasComportamentoMap[String(item?.conta || '')]?.comportamento_item || '',
    )
    const contaControlaEstoque =
      Boolean(contasComportamentoMap[String(item?.conta || '')]?.controla_estoque) ||
      contasControlaEstoqueMap[String(item?.conta || '')] === true ||
      comportamentoDaConta === 'insumo_estoque'
    const semItemNoLancamento =
      !String(item?.sku || '').trim() && !String(item?.produto || '').trim()
    const semItemNaConta = !String(
      safeExpand?.conta?.origem_id ||
        contasComportamentoMap[String(item?.conta || '')]?.origem_id ||
        '',
    ).trim()
    const temQuantidade = Number(item?.qtd || 0) > 0
    const itemSemVinculo =
      contaControlaEstoque && temQuantidade && semItemNoLancamento && semItemNaConta

    const safeDescricao = item?.descricao != null ? String(item.descricao) : ''
    const displayDesc = truncateText(safeDescricao, 25)

    const rawNatureza = typeof item?.natureza === 'string' ? item.natureza.trim() : ''
    const normNatureza =
      typeof rawNatureza.toLowerCase === 'function'
        ? rawNatureza
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
        : ''
    const rawTipo = typeof item?.tipo === 'string' ? item.tipo : ''
    const rawTipoLower = typeof rawTipo.toLowerCase === 'function' ? rawTipo.toLowerCase() : ''
    const isCredito =
      normNatureza === 'credito'
        ? true
        : normNatureza === 'debito'
          ? false
          : rawTipoLower.includes('credito') || rawTipoLower.includes('crédito')

    // Extração defensiva de favorecido
    let favorecidoRawNome = ''
    if (typeof item?.favorecido_nome === 'string' && item.favorecido_nome.trim()) {
      favorecidoRawNome = item.favorecido_nome.trim()
    } else if (
      safeExpand?.favorecido &&
      typeof safeExpand?.favorecido === 'object' &&
      'nome' in safeExpand.favorecido &&
      safeExpand.favorecido.nome
    ) {
      favorecidoRawNome = String(safeExpand.favorecido.nome || '').trim()
    } else if (
      safeExpand?.fornecedor &&
      typeof safeExpand?.fornecedor === 'object' &&
      'nome' in safeExpand.fornecedor &&
      safeExpand.fornecedor.nome
    ) {
      favorecidoRawNome = String(safeExpand.fornecedor.nome || '').trim()
    } else if (
      typeof item.favorecido === 'object' &&
      item.favorecido !== null &&
      'nome' in (item.favorecido as Record<string, unknown>)
    ) {
      favorecidoRawNome = String((item.favorecido as { nome?: unknown })?.nome || '').trim()
    } else if (typeof item.favorecido === 'string' && item.favorecido.trim()) {
      favorecidoRawNome = item.favorecido.trim()
    }
    const displayFavorecido = favorecidoRawNome ? truncateText(favorecidoRawNome, 38) : '—'

    // Extração defensiva de conta de pagamento original
    let contaPagRawNome = ''
    if (typeof item.conta_pagamento_nome === 'string' && item.conta_pagamento_nome.trim()) {
      contaPagRawNome = item.conta_pagamento_nome.trim()
    } else if (
      safeExpand?.conta_pagamento &&
      typeof safeExpand?.conta_pagamento === 'object' &&
      'nome' in safeExpand.conta_pagamento
    ) {
      contaPagRawNome = String(safeExpand?.conta_pagamento?.nome || '').trim()
    } else if (
      typeof item.conta_pagamento === 'object' &&
      item.conta_pagamento !== null &&
      'nome' in (item.conta_pagamento as Record<string, unknown>)
    ) {
      contaPagRawNome = String((item.conta_pagamento as { nome?: unknown })?.nome || '').trim()
    } else if (typeof item.conta_pagamento === 'string' && item.conta_pagamento.trim()) {
      contaPagRawNome = item.conta_pagamento.trim()
    }

    // Extração defensiva de conta de liquidação
    let contaLiqRawNome = ''
    if (typeof item.conta_liquidacao_nome === 'string' && item.conta_liquidacao_nome.trim()) {
      contaLiqRawNome = item.conta_liquidacao_nome.trim()
    } else if (
      safeExpand?.conta_liquidacao &&
      typeof safeExpand?.conta_liquidacao === 'object' &&
      'nome' in safeExpand.conta_liquidacao
    ) {
      contaLiqRawNome = String(safeExpand?.conta_liquidacao?.nome || '').trim()
    } else if (
      typeof item.conta_liquidacao === 'object' &&
      item.conta_liquidacao !== null &&
      'nome' in (item.conta_liquidacao as Record<string, unknown>)
    ) {
      contaLiqRawNome = String((item.conta_liquidacao as { nome?: unknown })?.nome || '').trim()
    }

    // Se não tiver nome resolvido ainda mas tem ID em conta_liquidacao, busca nas opções
    const rawContaLiqId =
      typeof item.conta_liquidacao === 'string' && item.conta_liquidacao.trim()
        ? item.conta_liquidacao.trim()
        : item.conta_liquidacao &&
            typeof item.conta_liquidacao === 'object' &&
            'id' in (item.conta_liquidacao as Record<string, unknown>)
          ? String((item.conta_liquidacao as { id?: string }).id || '').trim()
          : ''

    if (!contaLiqRawNome && rawContaLiqId) {
      const matchedConta = rawContasPagamento.find((c) => c.value === rawContaLiqId)
      if (matchedConta?.label) {
        contaLiqRawNome = matchedConta.label.trim()
      }
    }

    const hasContaLiquidacao = Boolean(contaLiqRawNome || rawContaLiqId)
    const isLiquidadoRow = Boolean(item?.liquidado)

    // Resolução dos IDs para comparação confiável
    const rawContaPagId =
      typeof item.conta_pagamento === 'string' && item.conta_pagamento.trim()
        ? item.conta_pagamento.trim()
        : item.conta_pagamento &&
            typeof item.conta_pagamento === 'object' &&
            'id' in (item.conta_pagamento as Record<string, unknown>)
          ? String((item.conta_pagamento as { id?: string }).id || '').trim()
          : ''

    // Quando liquidado e possui conta de liquidação, exibe a conta de liquidação
    const showLiquidationAccount = isLiquidadoRow && hasContaLiquidacao
    const finalContaPagNome = showLiquidationAccount
      ? contaLiqRawNome || contaPagRawNome
      : contaPagRawNome

    // O marcador aparece quando a conta exibida é a de liquidação e difere da original
    const isContaDiferente =
      showLiquidationAccount &&
      (rawContaLiqId && rawContaPagId
        ? rawContaLiqId !== rawContaPagId
        : Boolean(contaLiqRawNome && contaPagRawNome && contaLiqRawNome !== contaPagRawNome))

    const displayContaPag = finalContaPagNome ? truncateText(finalContaPagNome, 35) : '—'

    const rawFilial = item.filial ? String(item.filial) : ''
    const safeFilial = rawFilial ? filiaisMap[rawFilial] || rawFilial : '—'
    const safeDocumento = item.documento ? String(item.documento) : ''
    const rawVal = typeof item.valor === 'number' ? item.valor : Number(item.valor || 0)
    const safeValor = !isNaN(rawVal) ? rawVal : 0
    const isConciliado = Boolean(item?.conciliado)
    const isValidado = item?.validado === true
    const isLiquidado = Boolean(item?.liquidado)
    // TRAVA DE PAGAMENTO CONDICIONAL (Fábio, 09/12/2026): numa compra
    // parcelada o boleto vence antes de a mercadoria chegar. Sem esta
    // isenção o ícone de liquidar ficaria desabilitado na linha, mesmo
    // com a regra do handleOpenLiquidarModal já liberada.
    const isParceladoLiquidar = typeof item?.num_parcelas === 'number' && item.num_parcelas > 1
    const validacaoLiberadaLiquidar = isValidado || isParceladoLiquidar
    // Conciliação órfã: marcado conciliado sem movimento vinculado
    const isConciliacaoOrfa =
      isConciliado &&
      !(typeof item?.conciliado_mov_id === 'string' && item.conciliado_mov_id.trim() !== '')
    const rawTipoMov = typeof item?.tipo_mov === 'string' ? item.tipo_mov : ''
    const isXml = rawTipoMov.trim() === 'Gera XML'
    const safeTransfMogo =
      typeof item.transf_mogo === 'string' ? item.transf_mogo.trim() : 'Pendente'
    const safeItemData = safeNormalizeDateString(item.data)

    const loteColor = getLoteColor(item.lote_id)
    const hasLote = Boolean(loteColor)

    const isRecorrenteLote = item.recorrencia === 'Mais de uma vez' && Boolean(item.lote_id)
    const parcelaAtual =
      typeof item.parcela_atual === 'number' && !isNaN(item.parcela_atual) ? item.parcela_atual : 0
    const numParcelas =
      typeof item.num_parcelas === 'number' && !isNaN(item.num_parcelas) ? item.num_parcelas : 0
    const showParcelaBadge = isRecorrenteLote && parcelaAtual > 0 && numParcelas > 0

    const rowStyle: React.CSSProperties = {}
    if (selectedIds.has(safeId)) {
      // Se selecionado, mantém o background de seleção destacado
    } else if (hasLote && loteColor) {
      rowStyle.backgroundColor = loteColor.bgTint
    } else if (isRecorrenteLote) {
      rowStyle.backgroundColor = 'rgba(254, 243, 199, 0.25)'
    }

    if (hasLote && loteColor) {
      rowStyle.boxShadow = `inset 0 0 0 1px ${loteColor.borderColor}`
    } else if (itemSemVinculo) {
      // DESTAQUE DE ITEM SEM VINCULO: so a barra a esquerda + o fundo
      // levemente rosado. Nao altera altura, padding nem alinhamento
      // (a altura vem do h-10 da TableRow).
      rowStyle.boxShadow = 'inset 3px 0 0 0 #B3261E'
      if (!selectedIds.has(safeId)) {
        rowStyle.backgroundColor = '#FDF3F2'
      }
    }

    return (
      <TableRow
        key={safeId}
        style={rowStyle}
        className={cn(
          'h-10 transition-colors border-b border-stone-100',
          !hasLote && 'hover:bg-stone-50/70',
          selectedIds.has(safeId) && 'bg-orange-50/40',
          itemSemVinculo && 'hover:bg-[#FBE9E7]',
        )}
      >
        <TableCell className="w-[44px] py-1.5 px-3 text-center">
          <div className="flex items-center justify-center min-w-[44px] min-h-[44px] -m-3">
            <Checkbox
              checked={selectedIds.has(safeId)}
              onCheckedChange={() => handleToggleSelectOne(safeId)}
              aria-label={`Selecionar lançamento ${safeDescricao || displayItem || safeId}`}
              className="data-[state=checked]:bg-[#C2410C] data-[state=checked]:border-[#C2410C] focus-visible:ring-[#C2410C]"
            />
          </div>
        </TableCell>
        <TableCell className="py-1.5 px-3 whitespace-nowrap">
          <Badge
            variant="secondary"
            className="text-[10px] font-normal py-0 px-1.5 bg-stone-100 text-stone-700 hover:bg-stone-100"
          >
            {safeFilial}
          </Badge>
        </TableCell>
        <TableCell className="font-medium text-stone-700 text-xs whitespace-nowrap py-1.5 px-3">
          {safeItemData ? formatDateShortYear(safeItemData) : '—'}
        </TableCell>
        <TableCell className="font-medium text-stone-700 text-xs whitespace-nowrap py-1.5 px-1.5">
          {item.data_competencia && safeNormalizeDateString(item.data_competencia)
            ? formatDateShortYear(item.data_competencia)
            : ''}
        </TableCell>
        <TableCell
          className={cn(
            'w-[48px] min-w-[48px] py-1.5 px-1',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          {showParcelaBadge || item.recorrencia === 'Sempre' ? (
            <div className="w-[44px] inline-flex items-center gap-1">
              {showParcelaBadge && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-medium border-amber-300 bg-amber-100/70 text-amber-800 py-0 px-1 shrink-0"
                >
                  {parcelaAtual}/{numParcelas}
                </Badge>
              )}
              {item.recorrencia === 'Sempre' &&
                (user?.role === 'Admin' ? (
                  <Popover
                    open={recurrencePopoverId === safeId}
                    onOpenChange={(open) => setRecurrencePopoverId(open ? safeId : null)}
                  >
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            aria-label="Recorrente"
                            onClick={(e) => {
                              // (19/12/2026) Sem preventDefault: o Radix ignora clique
                              // cancelado e o menu (Editar série / ocorrência) nunca abria.
                              // stopPropagation basta para não abrir a edição da linha.
                              e.stopPropagation()
                            }}
                            className={cn(
                              'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1 rounded-full border transition-colors cursor-pointer select-none',
                              'focus:outline-hidden focus:ring-2 focus:ring-stone-400 focus:ring-offset-1',
                              item.ativo !== false
                                ? 'bg-amber-100/70 border-amber-300 text-amber-800 hover:bg-amber-200/80 hover:border-amber-400'
                                : 'bg-stone-100 border-stone-300 text-stone-600 hover:bg-stone-200/80 hover:border-stone-400',
                            )}
                          >
                            <Repeat className="w-3 h-3 pointer-events-none" />
                            <span className="pointer-events-none">R</span>
                          </button>
                        </PopoverTrigger>
                      </TooltipTrigger>
                      <TooltipContent>
                        <p className="text-xs">
                          {item.ativo !== false ? 'Lançamento recorrente' : 'Recorrência parada'}
                        </p>
                      </TooltipContent>
                    </Tooltip>
                    <PopoverContent
                      align="start"
                      side="bottom"
                      sideOffset={4}
                      onClick={(e) => e.stopPropagation()}
                      className="w-48 p-1 shadow-md border border-stone-200 bg-white text-stone-900 rounded-md"
                    >
                      <div className="flex flex-col py-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setRecurrencePopoverId(null)
                            handleOpenEditOcorrencia(item)
                          }}
                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                        >
                          Editar ocorrência
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setRecurrencePopoverId(null)
                            handleOpenEditSerie(item)
                          }}
                          className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-stone-100 text-stone-800 transition-colors cursor-pointer"
                        >
                          Editar série
                        </button>
                        {item.ativo !== false && !item.encerrada_em && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setRecurrencePopoverId(null)
                              setStopRecorrenciaTarget(item)
                            }}
                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-rose-50 text-rose-600 hover:text-rose-700 transition-colors cursor-pointer"
                          >
                            Parar recorrência
                          </button>
                        )}
                        {item.encerrada_em && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              setRecurrencePopoverId(null)
                              setRetomarRecorrenciaTarget(item)
                            }}
                            className="w-full text-left text-xs px-2.5 py-1.5 rounded-sm hover:bg-emerald-50 text-emerald-700 hover:text-emerald-800 transition-colors cursor-pointer"
                          >
                            Retomar série
                          </button>
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                ) : (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Badge
                        variant="outline"
                        aria-label="Recorrente"
                        className={cn(
                          'text-[10px] font-medium py-0 px-1.5 shrink-0 inline-flex items-center gap-1',
                          item.ativo !== false
                            ? 'bg-amber-100/70 border-amber-300 text-amber-800'
                            : 'bg-stone-100 border-stone-300 text-stone-600',
                        )}
                      >
                        <Repeat className="w-3 h-3" />
                        <span>R</span>
                      </Badge>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p className="text-xs">
                        {item.ativo !== false ? 'Lançamento recorrente' : 'Recorrência parada'}
                      </p>
                    </TooltipContent>
                  </Tooltip>
                ))}
            </div>
          ) : null}
        </TableCell>
        {/* Coluna dedicada para Indicador de Estoque */}
        <TableCell className="w-[28px] min-w-[28px] py-1.5 px-0 text-center">
          <div className="flex items-center justify-center w-full">
            {item.sku ||
            item.produto ||
            Boolean(item.conta && contasControlaEstoqueMap[item.conta]) ? (
              <span
                className="inline-flex items-center justify-center shrink-0 text-emerald-600/70"
                title="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
                aria-label="Vínculo de estoque ativo. Este lançamento alimenta custo médio móvel e inventário."
              >
                <Package className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
            ) : null}
          </div>
        </TableCell>
        {/* Coluna "Item" com largura expandida e início alinhado */}
        <TableCell className="text-xs text-stone-800 py-1.5 px-3 min-w-[180px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            {Boolean(item.aguardando_aprovacao) && !item.editado && (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
              >
                Pendente conferência
              </Badge>
            )}
            {/* BADGE "CONFERIDO" (Fábio, 14/12/2026).
                                O texto continua "Editado" porque é o que o dono lê e
                                reconhece, mas a fonte MUDOU: antes lia `editado`, que
                                passou a significar só "registro alterado depois de
                                criado" (hook). Num rascunho, salvar APAGA e RECRIA —
                                então `editado` era sempre falso ali e o badge nunca
                                aparecia. `conferido` é a marca verdadeira: "este veio
                                de um rascunho que eu abri, conferi e salvei". */}
            {listingStatus === 'pendentes' && Boolean(item.conferido) && (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold border-blue-300 bg-blue-50 text-blue-800 py-0 px-1.5 shrink-0"
              >
                Editado
              </Badge>
            )}
            {deveExibirBadgeDataAtipica(item.data, item) && (
              <Badge
                variant="outline"
                className="text-[10px] font-semibold border-amber-300 bg-amber-50 text-amber-800 py-0 px-1.5 shrink-0"
                title="Data com mais de 6 meses de distância de hoje"
                aria-label="Data atípica (mais de 6 meses de distância de hoje)"
              >
                Data atípica
              </Badge>
            )}
            <button
              type="button"
              onClick={() => {
                handleOpenEdit(item)
              }}
              title={`Caminho completo: ${caminhoCompleto}${item.conta_codigo != null ? ` (${item.conta_codigo})` : ''}\nClique para editar`}
              className={cn(
                'text-left font-medium hover:text-[#C2410C] hover:underline focus:outline-hidden focus:text-[#C2410C] transition-colors truncate block max-w-[280px]',
                itemSemVinculo ? 'text-[#B3261E] font-semibold' : 'text-stone-900',
              )}
            >
              {itemSemVinculo && (
                <span aria-hidden="true" className="mr-1">
                  ▲
                </span>
              )}
              {displayItem}
            </button>
          </div>
        </TableCell>
        <TableCell
          className="text-xs text-stone-700 py-1.5 px-3 w-[90px] max-w-[120px]"
          title={safeDescricao || undefined}
        >
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="truncate block max-w-[110px]">{displayDesc || '—'}</span>
            {item.ativo === false && (
              <Badge
                variant="outline"
                className="text-[10px] font-medium py-0 px-1.5 bg-stone-100/80 border-stone-300 text-stone-500 shrink-0"
              >
                Inativo
              </Badge>
            )}
            <RateioBadge lancamento={item} />
          </div>
          {safeDocumento && (
            <span className="block text-[10px] text-stone-400 truncate">NF: {safeDocumento}</span>
          )}
        </TableCell>
        <TableCell
          className={cn(
            /* 130px, nao 72px (Fabio, 21/11). A celula media 72px
                               mas o input de edicao declarava `w-[128px]`: ele
                               TRANSBORDAVA 76px para a direita e, como as celulas
                               sao pintadas na ordem do DOM, a coluna FAVORECIDO
                               (a seguinte) pintava POR CIMA. Resultado medido: o
                               elemento no ponto do icone do calendario era o SPAN
                               da coluna vizinha, nao o input — o clique caia fora,
                               o `onBlur` disparava e o editor fechava antes do
                               seletor abrir. Só dava para digitar. Largura da
                               celula agora comporta o input inteiro. */
            'text-xs text-stone-700 whitespace-nowrap py-1 px-1 w-[96px] min-w-[96px]',
            editingVctoId !== safeId &&
              savingVctoId !== safeId &&
              'cursor-pointer hover:bg-stone-100/70 rounded-xs transition-colors',
          )}
          onClick={() => {
            if (editingVctoId !== safeId && savingVctoId !== safeId) {
              handleStartEditVcto(item)
            }
          }}
          title={
            editingVctoId === safeId || savingVctoId === safeId
              ? undefined
              : 'Clique para editar o vencimento'
          }
        >
          {savingVctoId === safeId ? (
            <div className="flex items-center gap-1.5 text-muted-foreground py-0.5">
              <Loader2 className="w-3 h-3 animate-spin text-[#C2410C]" />
              <span className="text-[11px]">Salvando...</span>
            </div>
          ) : editingVctoId === safeId ? (
            <div onClick={(e) => e.stopPropagation()} className="flex items-center">
              {/* CALENDARIO PRECISA ABRIR (Fabio, 21/11).
                                  Antes so dava para DIGITAR: o input declarava
                                  `w-[128px]` dentro de uma celula de 72px e o
                                  excedente ficava coberto pela coluna FAVORECIDO
                                  (pintada depois no DOM). O icone nativo do
                                  calendario caia FORA da area clicavel: o clique
                                  acertava o SPAN da coluna vizinha, o `onBlur`
                                  disparava e o editor fechava antes do seletor
                                  abrir. A tabela tambem declara 1250px numa area
                                  de 1038 (table-fixed comprime), entao largura em
                                  px nunca e garantida. Fix:
                                  · `w-full` — o input obedece a celula, nunca
                                    transborda para a coluna vizinha;
                                  · `onClick` chama `showPicker()` — o seletor abre
                                    por gesto do usuario, nao depende de acertar
                                    o icone de 16px;
                                  · `onBlur` so SALVA se o valor mudou, e o
                                    `showPicker` roda antes, entao abrir o
                                    calendario nao fecha o editor. */}
              <Input
                type="date"
                autoFocus
                value={editingVctoValue}
                onChange={(e) => setEditingVctoValue(e.target.value)}
                onClick={(e) => {
                  const el = e.currentTarget
                  if (typeof el.showPicker === 'function') {
                    try {
                      el.showPicker()
                    } catch (_) {
                      /* navegador sem suporte: o campo continua
                                         digitavel, so nao abre o calendario */
                    }
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleSaveVcto(item, editingVctoValue)
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    handleCancelEditVcto()
                  }
                }}
                onBlur={() => {
                  if (editingVctoValue !== safeNormalizeDateString(item.vencimento)) {
                    void handleSaveVcto(item, editingVctoValue)
                  } else {
                    handleCancelEditVcto()
                  }
                }}
                className="h-7 text-[11px] w-full min-w-0 px-0.5 py-0 bg-card border-border tabular-nums"
                aria-label="Editar data de vencimento"
              />
            </div>
          ) : safeNormalizeDateString(item.vencimento) ? (
            formatDateShortYear(item.vencimento)
          ) : (
            '—'
          )}
        </TableCell>
        <TableCell
          className="text-xs text-stone-700 py-1.5 px-3 w-[130px] min-w-[130px]"
          title={favorecidoRawNome || undefined}
        >
          <span className="truncate block max-w-[125px]">{displayFavorecido}</span>
        </TableCell>
        <TableCell
          className={cn(
            'text-xs text-stone-700 py-1.5 px-1 w-[124px] max-w-[124px]',
            listingStatus === 'pendentes' && 'hidden',
          )}
          title={
            isContaDiferente
              ? `${finalContaPagNome} (Liquidado em conta diferente: original ${contaPagRawNome || 'não informada'})`
              : finalContaPagNome || undefined
          }
        >
          <div className="flex items-center gap-1 max-w-[132px]">
            <span className="truncate block max-w-[118px]">{displayContaPag}</span>
            {isContaDiferente && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    className="inline-flex items-center justify-center shrink-0 cursor-help"
                    title="Liquidado em conta diferente"
                    aria-label="Liquidado em conta diferente"
                  >
                    <span
                      className="w-2 h-2 rounded-full bg-amber-500 ring-2 ring-amber-100"
                      aria-hidden="true"
                    />
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Liquidado em conta diferente</p>
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </TableCell>
        <TableCell
          className={cn(
            'py-1.5 px-0 whitespace-nowrap w-[34px]',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          <div className="flex items-center justify-center gap-0 w-[32px] mx-auto">
            {/* Slot Esquerdo: XML fixo à esquerda */}
            <div className="w-[20px] flex items-center justify-center shrink-0">
              {isXml ? (
                <Badge className="text-[9px] font-semibold bg-blue-100 text-blue-700 border-blue-200 hover:bg-blue-100 px-1 py-0">
                  XML
                </Badge>
              ) : null}
            </div>
            {/* Slot Direito: Mogo fixo à direita */}
            <div className="w-[20px] flex items-center justify-center shrink-0">
              {safeTransfMogo === 'Confirmado' ? (
                <Badge className="text-[9px] font-semibold bg-emerald-100 text-emerald-700 border-emerald-200 hover:bg-emerald-100 px-1 py-0">
                  Mogo
                </Badge>
              ) : safeTransfMogo === 'Erro' ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Badge className="text-[9px] font-semibold bg-rose-100 text-rose-700 border-rose-200 hover:bg-rose-100 px-1 py-0 cursor-help">
                      Erro
                    </Badge>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs break-words whitespace-pre-wrap">
                    <p className="text-xs">
                      {item.mogo_erro_motivo && item.mogo_erro_motivo.trim()
                        ? item.mogo_erro_motivo.trim()
                        : 'Falha na exportação para o Mogo'}
                    </p>
                  </TooltipContent>
                </Tooltip>
              ) : null}
            </div>
          </div>
        </TableCell>
        <TableCell
          className={cn(
            'text-right font-semibold text-xs whitespace-nowrap py-1.5 px-3',
            isCredito ? 'text-emerald-600' : 'text-rose-600',
          )}
        >
          {isCredito ? '+' : '-'} {formatCurrency(safeValor)}
        </TableCell>
        <TableCell
          className={cn('text-center py-1.5 px-1', listingStatus === 'pendentes' && 'hidden')}
        >
          <div
            className={cn(
              'inline-flex items-center justify-center h-7 w-7 select-none',
              isConciliado && 'opacity-60 cursor-not-allowed',
            )}
            title={isConciliado ? 'Conciliado' : 'Não conciliado'}
            aria-label={isConciliado ? 'Conciliado' : 'Não conciliado'}
          >
            {isConciliado ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
            ) : (
              <Circle className="w-4 h-4 text-stone-400" />
            )}
          </div>
        </TableCell>
        <TableCell className="text-center py-1.5 px-1">
          {(() => {
            const isBloqueadoDesvalidar =
              Boolean(item?.liquidado) ||
              Boolean(item?.conciliado) ||
              (typeof item?.conciliado_mov_id === 'string' && item.conciliado_mov_id.trim() !== '')

            if (isValidado && isBloqueadoDesvalidar) {
              return (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-block" tabIndex={0}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled
                        className="h-7 w-7 opacity-60 cursor-not-allowed pointer-events-none"
                        aria-label="Reabra a liquidação antes de desvalidar"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="text-xs">Reabra a liquidação antes de desvalidar</p>
                  </TooltipContent>
                </Tooltip>
              )
            }

            return (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => handleToggleValidado(item)}
                className="h-7 w-7 hover:bg-stone-100"
                title={
                  isValidado
                    ? 'Validado (clique para reabrir)'
                    : 'Pendente de validação (clique para validar)'
                }
                aria-label={isValidado ? 'Validado' : 'Pendente de validação'}
              >
                {isValidado ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 fill-emerald-50" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-500 fill-rose-50" />
                )}
              </Button>
            )
          })()}
        </TableCell>
        {/* Coluna Pgto (data de quitação/liquidação) */}
        <TableCell
          className={cn(
            'text-center py-1.5 px-2 text-xs text-stone-700 whitespace-nowrap',
            listingStatus === 'pendentes' && 'hidden',
          )}
        >
          {isLiquidado && safeNormalizeDateString(item.data_liquidacao)
            ? formatDateShortYear(item.data_liquidacao)
            : '—'}
        </TableCell>
        {/* Coluna Ações: 96px na edição de rascunho (dois botões + gaps),
                            40px nas demais abas. A largura menor cortava Editar/Enviar. */}
        <TableCell
          className={cn(
            'text-center py-1.5 px-0',
            listingStatus === 'pendentes' ? 'w-[96px] min-w-[96px]' : 'w-[52px]',
          )}
        >
          <div className="flex items-center justify-center gap-1">
            {item.ativo === false && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={reativandoIds.has(safeId)}
                    onClick={() => handleReativarLancamento(item)}
                    className="h-7 px-2 text-xs font-medium gap-1 border-stone-300 text-stone-700 bg-stone-50 hover:bg-stone-100 hover:text-stone-900"
                    aria-label="Reativar lançamento"
                  >
                    {reativandoIds.has(safeId) ? (
                      <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-stone-600" />
                    ) : (
                      <RotateCcw className="w-3.5 h-3.5 shrink-0 text-stone-600" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Registro inativo — clique para reativar</p>
                </TooltipContent>
              </Tooltip>
            )}
            {listingStatus === 'pendentes' || Boolean(item.aguardando_aprovacao) ? (
              <div className="flex items-center justify-center gap-1">
                {/* O acesso à edição é pelo clique na linha (Fábio, 08/12):
                                    o botão Editar é redundante na aba Pendente conferência. */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={approvingIds.has(safeId)}
                  onClick={async () => {
                    setApprovingIds((prev) => new Set(prev).add(safeId))
                    try {
                      // Passo 6: se data for atípica (>180 dias), emitir toast consultivo não-bloqueante
                      const atipicaRes = avaliarDataAtipica(item.data)
                      if (atipicaRes.isAtipica) {
                        toast({
                          title: 'Data parece atípica',
                          description: `A data deste lançamento (${atipicaRes.dataBr || item.data}) está a mais de 6 meses de hoje. Confirme se é intencional.`,
                        })
                      }

                      const updatedRecord = await updateLancamentoMutate(safeId, {
                        aguardando_aprovacao: false,
                        editado: false,
                      })
                      if (updatedRecord && typeof updatedRecord === 'object') {
                        updateLancamentoLocally(safeId, updatedRecord)
                      } else {
                        updateLancamentoLocally(safeId, {
                          aguardando_aprovacao: false,
                          editado: false,
                        })
                      }
                      toast({
                        title: 'Enviado para Lançamentos',
                      })
                      refetch()
                      refreshPendingCount()
                    } catch (err: any) {
                      toast({
                        variant: 'destructive',
                        title: 'Não foi possível enviar o lançamento',
                        description: 'Por favor, tente novamente.',
                      })
                    } finally {
                      setApprovingIds((prev) => {
                        const next = new Set(prev)
                        next.delete(safeId)
                        return next
                      })
                    }
                  }}
                  className="h-7 w-7 p-0 border-emerald-300 text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100"
                  title="Enviar lançamento"
                  aria-label="Enviar lançamento"
                >
                  {approvingIds.has(safeId) ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    setRejectTarget(item)
                    setRejectConfirmOpen(true)
                  }}
                  className="h-7 w-7 text-rose-600 hover:text-rose-700 hover:bg-rose-50"
                  title="Rejeitar e remover nota fiscal"
                  aria-label="Rejeitar nota fiscal"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </Button>
              </div>
            ) : isLiquidado ? (
              isConciliado ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-block" tabIndex={0}>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled
                        className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                        aria-label="Desconcilie o lançamento antes de reabrir a liquidação"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p className="text-xs">
                      Desconcilie o lançamento antes de reabrir a liquidação
                    </p>
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={reabrindoId === safeId}
                  onClick={() => handleReabrirLancamento(item)}
                  className="h-7 w-7 p-0 border-emerald-300 text-emerald-700 bg-emerald-50/60 hover:bg-emerald-100/80 hover:text-emerald-800"
                  title={`Liquidado${safeNormalizeDateString(item?.data_liquidacao) ? ` em ${formatDate(item?.data_liquidacao)}` : ''} (clique para reabrir)`}
                  aria-label="Reabrir liquidação"
                >
                  {reabrindoId === safeId ? (
                    <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                  ) : (
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  )}
                </Button>
              )
            ) : item.ativo === false ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-block" tabIndex={0}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                      aria-label="Lançamento inativo — reative antes de liquidar"
                    >
                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Lançamento inativo — reative antes de liquidar</p>
                </TooltipContent>
              </Tooltip>
            ) : isConciliado && isConciliacaoOrfa ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={desconciliandoId === safeId}
                onClick={() => {
                  setDesconciliarTarget(item)
                  setDesconciliarConfirmOpen(true)
                }}
                className="h-7 w-7 p-0 border-amber-300 text-amber-700 bg-amber-50/70 hover:bg-amber-100"
                title="Conciliação sem movimento vinculado (clique para desconciliar)"
                aria-label="Desconciliar lançamento"
              >
                {desconciliandoId === safeId ? (
                  <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
                ) : (
                  <Unlink className="w-3.5 h-3.5 shrink-0" />
                )}
              </Button>
            ) : isConciliado ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-block" tabIndex={0}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                      aria-label="Desconcilie o lançamento antes de liquidar"
                    >
                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Desconcilie o lançamento antes de liquidar</p>
                </TooltipContent>
              </Tooltip>
            ) : !validacaoLiberadaLiquidar ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-block" tabIndex={0}>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled
                      className="h-7 w-7 p-0 border-stone-200 text-stone-400 bg-stone-100/60 opacity-60 cursor-not-allowed pointer-events-none"
                      aria-label="Valide o lançamento antes de liquidar"
                    >
                      <Banknote className="w-3.5 h-3.5 shrink-0 text-stone-400" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="text-xs">Valide o lançamento antes de liquidar</p>
                </TooltipContent>
              </Tooltip>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => handleOpenLiquidarModal(item)}
                className="h-7 w-7 p-0 text-stone-700 hover:text-stone-900 border-stone-200 bg-stone-50/60 hover:bg-stone-100"
                title="Não liquidado (clique para liquidar)"
                aria-label="Liquidar lançamento"
              >
                <Banknote className="w-3.5 h-3.5 shrink-0 text-[#C2410C]" />
              </Button>
            )}
            <ExcluirRateioAction lancamento={item} onDeleted={refetch} />
          </div>
        </TableCell>
      </TableRow>
    )
  } catch (rowErr) {
    console.error('Erro defensivo ao renderizar linha de lançamento:', rowErr, item)
    return null
  }
}
