// LoteCabecalho — cabeçalho do lote (filial, natureza, favorecido, competência, forma, conta, vencimento, recorrência e campos de parcelas)
// (Onda 3b, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam no LancamentoLote.
import { SimpleCombobox } from './SimpleCombobox'
import type { ComboboxOption, HeaderState } from './tipos'
import {
  brToIsoDate,
  formatBRDateMask,
  isoToBRDateShort,
  resolveContaPadraoParaForma,
  resolveNextContaOnFilialChange,
} from './utilitarios'
import { RecorrenciaSelect } from '@/components/RecorrenciaSelect'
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { FormaPgto } from '@/types/cadastros'
import type { LancamentoFiliais } from '@/types/lancamentos'
import { Info, Pencil, Plus } from 'lucide-react'
import React from 'react'
import ReactDOM from 'react-dom'

export interface LoteCabecalhoProps {
  advanceFromHeader: (
    currentField:
      | 'filial'
      | 'quando'
      | 'forma'
      | 'conta'
      | 'dataVcto'
      | 'favorecido'
      | 'conferente',
  ) => void
  combinedFavorecidosOptions: ComboboxOption[]
  contaHerdadaRef: React.RefObject<boolean>
  contaPagamentoMismatch: boolean
  contaPgtoRef: React.RefObject<HTMLInputElement>
  contaSemRecorrencia: boolean
  dataVctoLoteRef: React.RefObject<HTMLInputElement>
  expressionErrors: Record<string, boolean>
  extraContaPagamentoOption: ComboboxOption
  favorecidoRef: React.RefObject<HTMLInputElement>
  fetchFavorecidoFormaPgto: (
    favorecidoId: string,
    target: 'header' | { lineId: string },
  ) => Promise<string>
  filiaisComboboxOptions: ComboboxOption[]
  filteredContasPagamentoOptions: ComboboxOption[]
  formaPgtoRef: React.RefObject<HTMLInputElement>
  formasPgto: FormaPgto[]
  formasPgtoComboboxOptions: ComboboxOption[]
  formasPgtoError: boolean
  getHeaderVctoPlaceholder: () => 'Não se aplica' | 'dd/mm/aaaa'
  handleFavorecidoResetSearch: () => void
  handleFavorecidoSearch: (searchTerm: string) => Promise<void>
  handleOpenFavorecidoCreate: (target: string) => void
  handleOpenFavorecidoEdit: (target: string, favorecidoId?: string) => Promise<void>
  header: HeaderState
  headerErrors: Record<string, string>
  isLockedByStatus: boolean
  isSaving: boolean
  isVctoLoteAuto: boolean
  isVendasLote: boolean
  loadingContasPagamento: boolean
  loadingFavorecidos: boolean
  loadingFiliais: boolean
  loadingFormasPgto: boolean
  parcelasCamposHost: HTMLDivElement
  pendingFavorecidoTextRef: React.RefObject<{ header: string; lines: Map<string, string> }>
  quandoDataRef: React.RefObject<HTMLInputElement>
  rateioAtivo: boolean
  rawContasPagamento: {
    id: string
    nome: string
    tipo: string
    dia_vencimento?: number
    dia_fechamento?: number
    filiais?: string[]
  }[]
  rawFiliais: { id: string; nome: string; conta_padrao?: string; cor_identificacao?: string }[]
  reancorarGradePeloVcto: (iso: string) => void
  setExtraContaPagamentoOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setHeader: React.Dispatch<React.SetStateAction<HeaderState>>
  setHeaderErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>
  setIsVctoLoteAuto: React.Dispatch<React.SetStateAction<boolean>>
  triggerExpressionError: (key: string) => void
  userEditedVctoLoteRef: React.RefObject<boolean>
  userInteractedFilialRef: React.RefObject<boolean>
  userInteractedTipoRef: React.RefObject<boolean>
}

export function LoteCabecalho({
  advanceFromHeader,
  combinedFavorecidosOptions,
  contaHerdadaRef,
  contaPagamentoMismatch,
  contaPgtoRef,
  contaSemRecorrencia,
  dataVctoLoteRef,
  expressionErrors,
  extraContaPagamentoOption,
  favorecidoRef,
  fetchFavorecidoFormaPgto,
  filiaisComboboxOptions,
  filteredContasPagamentoOptions,
  formaPgtoRef,
  formasPgto,
  formasPgtoComboboxOptions,
  formasPgtoError,
  getHeaderVctoPlaceholder,
  handleFavorecidoResetSearch,
  handleFavorecidoSearch,
  handleOpenFavorecidoCreate,
  handleOpenFavorecidoEdit,
  header,
  headerErrors,
  isLockedByStatus,
  isSaving,
  isVctoLoteAuto,
  isVendasLote,
  loadingContasPagamento,
  loadingFavorecidos,
  loadingFiliais,
  loadingFormasPgto,
  parcelasCamposHost,
  pendingFavorecidoTextRef,
  quandoDataRef,
  rateioAtivo,
  rawContasPagamento,
  rawFiliais,
  reancorarGradePeloVcto,
  setExtraContaPagamentoOption,
  setHeader,
  setHeaderErrors,
  setIsVctoLoteAuto,
  triggerExpressionError,
  userEditedVctoLoteRef,
  userInteractedFilialRef,
  userInteractedTipoRef,
}: LoteCabecalhoProps) {
  return (
    <>
      {/* Block 1: Primary fields */}
      <div className="bg-stone-50/70 border border-stone-200 rounded-xl p-4 space-y-4">
        {/* Grid de 8 campos primários. No desktop (lg), usa proporções exatas atendendo à especificação:
                      Filial: 1.4fr | Natureza: 0.9fr | Favorecido: 3.08fr | Competência: 1.04fr |
                      Forma Pgto: 1.53fr | Conta Pgto: 1.65fr | Vcto: 1.04fr | Recorrência: 1.2fr. Soma = 11.84fr
                      exatos, ocupação contínua de 100% sem vãos nem espaço morto.
                      (Passo 2, 04/11: Recorrência promovida à 1ª linha como 8ª coluna.) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 lg:grid-cols-[1.4fr_0.9fr_3.08fr_1.04fr_1.53fr_1.65fr_1.04fr_1.2fr] gap-3 items-start">
          {/* 1. Filial */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center">
              <Label htmlFor="header-filial" className="text-xs font-semibold text-stone-700">
                Filial <span className="text-red-500">*</span>
              </Label>
            </div>
            <SimpleCombobox
              id="header-filial"
              value={header.filial}
              onChange={(val) => {
                userInteractedFilialRef.current = true
                const newFilial = val as LancamentoFiliais
                setHeader((prev) => {
                  const nextConta = resolveNextContaOnFilialChange(
                    prev.conta_pagamento,
                    newFilial,
                    rawFiliais,
                    rawContasPagamento,
                    prev.tipo,
                    formasPgto,
                    formasPgtoError,
                  )
                  // HERANÇA: a conta que vem da troca de filial NÃO é escolha manual.
                  // Se a conta continua a mesma, preserva a marca anterior (ela pode
                  // ter sido herdada da conta padrão); se mudou, passa a ser herdada.
                  contaHerdadaRef.current =
                    nextConta === prev.conta_pagamento
                      ? contaHerdadaRef.current && Boolean(nextConta)
                      : Boolean(nextConta)
                  return {
                    ...prev,
                    filial: newFilial,
                    conta_pagamento: nextConta,
                  }
                })

                // Limpa extraContaPagamentoOption ao trocar de filial se a conta não pertencer à nova filial
                if (extraContaPagamentoOption) {
                  const cleanFilialVal = (newFilial || '').trim()
                  let targetFilialId: string | undefined
                  if (cleanFilialVal && Array.isArray(rawFiliais) && rawFiliais.length > 0) {
                    const targetFilial = rawFiliais.find(
                      (f) => f.id === cleanFilialVal || f.nome === cleanFilialVal,
                    )
                    targetFilialId = targetFilial?.id ?? cleanFilialVal
                  }
                  const extraBelongs = Boolean(
                    targetFilialId &&
                    Array.isArray(rawContasPagamento) &&
                    rawContasPagamento.some(
                      (c) =>
                        c.id === extraContaPagamentoOption.value &&
                        Array.isArray(c.filiais) &&
                        c.filiais.includes(targetFilialId!),
                    ),
                  )
                  if (!extraBelongs) {
                    setExtraContaPagamentoOption(null)
                  }
                }

                setHeaderErrors((prev) => {
                  const copy = { ...prev }
                  delete copy.filial
                  return copy
                })
              }}
              options={filiaisComboboxOptions}
              placeholder={
                loadingFiliais
                  ? 'Carregando...'
                  : filiaisComboboxOptions.length === 0
                    ? 'Nenhuma filial encontrada'
                    : 'Selecione a filial'
              }
              loading={loadingFiliais}
              disabled={
                isSaving ||
                loadingFiliais ||
                filiaisComboboxOptions.length === 0 ||
                isLockedByStatus
              }
              hasError={Boolean(headerErrors.filial)}
              ariaLabel="Filial"
              onAutoAdvance={() => advanceFromHeader('filial')}
            />
            {headerErrors.filial && (
              <p className="text-[11px] text-red-600 font-medium">{headerErrors.filial}</p>
            )}
          </div>

          {/* 2. Natureza (CHANGE 3) */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center">
              <Label htmlFor="header-natureza" className="text-xs font-semibold text-stone-700">
                Natureza <span className="text-red-500">*</span>
              </Label>
            </div>
            <Select
              value={header.natureza}
              onValueChange={(val: 'Debito' | 'Credito') =>
                setHeader((prev) => ({ ...prev, natureza: val }))
              }
              disabled={isSaving || isLockedByStatus}
            >
              <SelectTrigger
                id="header-natureza"
                disabled={isSaving || isLockedByStatus}
                className="min-h-[44px] text-xs bg-white border-stone-200"
                aria-label="Natureza do Lançamento"
              >
                <SelectValue placeholder="Selecione..." />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Debito" className="text-xs font-medium text-rose-700">
                  Débito
                </SelectItem>
                <SelectItem value="Credito" className="text-xs font-medium text-emerald-700">
                  Crédito
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* 3. Favorecido */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center justify-between gap-1">
              <Label
                htmlFor="header-favorecido"
                className="text-xs font-semibold text-stone-700 truncate leading-none"
              >
                Favorecido{!isVendasLote && <span className="text-red-500"> *</span>}
              </Label>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0">
                <SimpleCombobox
                  id="header-favorecido"
                  ref={favorecidoRef}
                  value={header.favorecido}
                  onPendingTextChange={(text) => {
                    pendingFavorecidoTextRef.current.header = text
                  }}
                  onChange={(val) => {
                    setHeader((prev) => ({ ...prev, favorecido: val }))
                    setHeaderErrors((prev) => {
                      const copy = { ...prev }
                      delete copy.favorecido
                      return copy
                    })
                    if (val) {
                      fetchFavorecidoFormaPgto(val, 'header')
                    }
                  }}
                  options={combinedFavorecidosOptions}
                  placeholder="Selecione..."
                  loading={loadingFavorecidos}
                  loadingMessage="Buscando..."
                  emptyStateMessage="Nenhum favorecido cadastrado"
                  noResultsMessage="Nenhum favorecido encontrado"
                  searchDebounceMs={300}
                  onSearchChange={handleFavorecidoSearch}
                  onResetSearch={handleFavorecidoResetSearch}
                  disabled={isSaving || isLockedByStatus}
                  hasError={Boolean(headerErrors.favorecido)}
                  ariaLabel="Favorecido ou Fornecedor"
                  onAutoAdvance={() => advanceFromHeader('favorecido')}
                />
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <span
                    tabIndex={
                      isLockedByStatus ||
                      (!header.favorecido && !pendingFavorecidoTextRef.current.header)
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
                        handleOpenFavorecidoEdit('header', header.favorecido)
                      }}
                      disabled={
                        isSaving ||
                        (!header.favorecido && !pendingFavorecidoTextRef.current.header) ||
                        isLockedByStatus
                      }
                      aria-label="Editar favorecido"
                      className="min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Pencil className="w-4 h-4" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">Editar favorecido</TooltipContent>
              </Tooltip>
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
                        handleOpenFavorecidoCreate('header')
                      }}
                      disabled={isSaving || isLockedByStatus}
                      aria-label="Adicionar favorecido"
                      className="min-h-[44px] min-w-[44px] h-11 w-11 shrink-0 p-0 text-stone-600 hover:text-stone-900 focus-visible:ring-2 focus-visible:ring-stone-400 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-4 h-4 text-primary" />
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top">Adicionar favorecido</TooltipContent>
              </Tooltip>
            </div>
            {headerErrors.favorecido && (
              <p className="text-[11px] text-red-600 font-medium">{headerErrors.favorecido}</p>
            )}
          </div>

          {/* 4. Quando (Data) - Data Competência */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center">
              <Label
                htmlFor="header-data"
                className="text-xs font-semibold text-stone-700 whitespace-nowrap"
              >
                Competência <span className="text-red-500">*</span>
              </Label>
            </div>
            <Input
              id="header-data"
              ref={quandoDataRef}
              type="text"
              inputMode="numeric"
              placeholder="DD/MM/AAAA"
              value={header.data_display}
              onChange={(e) => {
                const masked = formatBRDateMask(e.target.value)
                const iso = brToIsoDate(masked)
                setHeader((prev) => ({
                  ...prev,
                  data_display: masked,
                  data: iso || '',
                }))
                setHeaderErrors((prev) => {
                  const copy = { ...prev }
                  delete copy.data
                  return copy
                })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  advanceFromHeader('quando')
                }
              }}
              onBlur={() => {
                const val = header.data_display.trim()
                if (!val) {
                  setHeader((prev) => ({
                    ...prev,
                    data: '',
                    data_display: '',
                  }))
                  return
                }
                const iso = brToIsoDate(val)
                if (!iso) {
                  triggerExpressionError('header_data')
                  setHeader((prev) => ({
                    ...prev,
                    data_display: isoToBRDateShort(prev.data),
                  }))
                } else {
                  setHeader((prev) => ({
                    ...prev,
                    data: iso,
                    data_display: isoToBRDateShort(iso),
                  }))
                  setHeaderErrors((prev) => {
                    const copy = { ...prev }
                    delete copy.data
                    return copy
                  })
                }
              }}
              disabled={isSaving}
              className={cn(
                'min-h-[44px] text-xs bg-white text-left font-mono transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                expressionErrors['header_data'] &&
                  'border-red-500 ring-2 ring-red-400 animate-shake',
              )}
              aria-label="Data Competência"
            />
            {headerErrors.data && (
              <p className="text-[11px] text-red-600 font-medium">{headerErrors.data}</p>
            )}
          </div>

          {/* 5. Forma de Pgto */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center">
              <Label htmlFor="header-forma-pgto" className="text-xs font-semibold text-stone-700">
                Forma Pgto <span className="text-red-500">*</span>
              </Label>
            </div>
            <SimpleCombobox
              id="header-forma-pgto"
              ref={formaPgtoRef}
              value={header.tipo}
              onChange={(val) => {
                userInteractedTipoRef.current = true
                setHeader((prev) => {
                  // HERANÇA DA CONTA PADRÃO AO ESCOLHER A FORMA (Fábio, 07/12/2026)
                  // Só recalcula quando a conta está vazia ou foi herdada por mim.
                  // Conta escolhida à mão é preservada.
                  const contaAtual = (prev.conta_pagamento || '').trim()
                  const podeHerar = !contaAtual || contaHerdadaRef.current
                  const proximaConta = podeHerar
                    ? resolveContaPadraoParaForma(
                        prev.filial,
                        val,
                        rawFiliais,
                        rawContasPagamento,
                        formasPgto,
                        formasPgtoError,
                      )
                    : prev.conta_pagamento
                  contaHerdadaRef.current = podeHerar && Boolean(proximaConta)
                  return { ...prev, tipo: val, conta_pagamento: proximaConta }
                })
                setHeaderErrors((prev) => {
                  const copy = { ...prev }
                  delete copy.tipo
                  return copy
                })
              }}
              options={formasPgtoComboboxOptions}
              placeholder={
                loadingFormasPgto
                  ? 'Carregando...'
                  : formasPgtoComboboxOptions.length === 0
                    ? 'Nenhuma forma encontrada'
                    : 'Selecione a forma...'
              }
              loading={loadingFormasPgto}
              loadingMessage="Carregando..."
              emptyStateMessage="Nenhuma forma cadastrada"
              errorMessage={
                formasPgtoError ? 'Não foi possível carregar as formas de pagamento' : undefined
              }
              disabled={isSaving || isLockedByStatus}
              hasError={Boolean(headerErrors.tipo)}
              ariaLabel="Forma de Pagamento"
              onAutoAdvance={() => advanceFromHeader('forma')}
            />
            {headerErrors.tipo && (
              <p className="text-[11px] text-red-600 font-medium">{headerErrors.tipo}</p>
            )}
          </div>

          {/* 6. Conta de Pgto */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center">
              <Label htmlFor="header-cp" className="text-xs font-semibold text-stone-700">
                Conta Pgto
              </Label>
            </div>
            <SimpleCombobox
              id="header-cp"
              ref={contaPgtoRef}
              value={header.conta_pagamento}
              onChange={(val) => {
                // Escolha manual zera a herança: a conta é do Fábio, não minha
                contaHerdadaRef.current = false
                setHeader((prev) => ({ ...prev, conta_pagamento: val }))
              }}
              options={filteredContasPagamentoOptions}
              placeholder="Selecione..."
              loading={loadingContasPagamento}
              emptyStateMessage={
                !header.tipo
                  ? 'Selecione uma forma de pagamento primeiro'
                  : header.filial
                    ? 'Nenhuma conta de pagamento para esta filial'
                    : 'Nenhuma conta compatível com esta forma'
              }
              disabled={isSaving || (isLockedByStatus && !isVendasLote)}
              ariaLabel="Conta de Pagamento"
              triggerClassName={cn(
                contaPagamentoMismatch &&
                  'border-amber-500 focus:border-amber-600 focus:ring-amber-400 ring-1 ring-amber-400/40 bg-amber-50/20',
                isLockedByStatus &&
                  !isVendasLote &&
                  'disabled:cursor-not-allowed disabled:opacity-60',
              )}
              onAutoAdvance={() => advanceFromHeader('conta')}
            />
          </div>

          {/* 7. Data Vcto (lote) - EDIT B, C, D - Date input untouched */}
          <div className="space-y-1 sm:col-span-1 md:col-span-1 lg:col-span-1 min-w-0">
            <div className="h-6 flex items-center gap-1">
              <Label
                htmlFor="header-vcto-lote"
                className="text-xs font-semibold text-stone-700 truncate"
              >
                Vcto
              </Label>
              {isVctoLoteAuto && (
                <span
                  className="inline-flex items-center justify-center px-1 py-0.5 rounded text-[9px] font-semibold bg-sky-100 text-sky-800 border border-sky-300 select-none"
                  aria-label="Data calculada automaticamente"
                >
                  auto
                </span>
              )}
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span
                      className="cursor-help text-stone-400 hover:text-stone-600 inline-flex items-center"
                      tabIndex={-1}
                    >
                      <Info className="w-3 h-3" />
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-[220px] text-xs">
                    Data de vencimento do lote. Para cartão de crédito, é calculada automaticamente
                    com base no vencimento e fechamento do cartão.
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </div>
            <Input
              id="header-vcto-lote"
              ref={dataVctoLoteRef}
              type="text"
              inputMode="numeric"
              placeholder={getHeaderVctoPlaceholder()}
              value={header.vencimento_lote_display}
              onChange={(e) => {
                userEditedVctoLoteRef.current = true
                setIsVctoLoteAuto(false)
                const masked = formatBRDateMask(e.target.value)
                const iso = brToIsoDate(masked)
                setHeader((prev) => ({
                  ...prev,
                  vencimento_lote_display: masked,
                  vencimento_lote: iso || '',
                  ...(iso ? { primeiro_vencimento: iso } : {}),
                }))
                if (iso) reancorarGradePeloVcto(iso)
                setHeaderErrors((prev) => {
                  const copy = { ...prev }
                  delete copy.vencimento_lote
                  if (iso) {
                    delete copy.primeiro_vencimento
                  }
                  return copy
                })
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  advanceFromHeader('dataVcto')
                }
              }}
              onBlur={() => {
                const val = header.vencimento_lote_display.trim()
                if (!val) {
                  setHeader((prev) => ({
                    ...prev,
                    vencimento_lote: '',
                    vencimento_lote_display: '',
                  }))
                  return
                }
                const iso = brToIsoDate(val)
                if (!iso) {
                  triggerExpressionError('header_vcto_lote')
                  setHeader((prev) => ({
                    ...prev,
                    vencimento_lote_display: isoToBRDateShort(prev.vencimento_lote),
                  }))
                } else {
                  setHeader((prev) => ({
                    ...prev,
                    vencimento: iso,
                    vencimento_lote: iso,
                    vencimento_lote_display: isoToBRDateShort(iso),
                    primeiro_vencimento: iso,
                  }))
                  setHeaderErrors((prev) => {
                    const copy = { ...prev }
                    delete copy.vencimento_lote
                    delete copy.primeiro_vencimento
                    return copy
                  })
                }
              }}
              disabled={isSaving || (isLockedByStatus && !isVendasLote)}
              className={cn(
                'min-h-[44px] text-xs bg-white text-left font-mono transition-all duration-150 placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                (expressionErrors['header_vcto_lote'] || headerErrors.vencimento_lote) &&
                  'border-red-500 ring-2 ring-red-400 animate-shake',
                isLockedByStatus &&
                  !isVendasLote &&
                  'disabled:cursor-not-allowed disabled:opacity-60',
              )}
              aria-label="Data de vencimento do lote"
            />
            {headerErrors.vencimento_lote && (
              <p className="text-[11px] text-red-600 font-medium">{headerErrors.vencimento_lote}</p>
            )}
          </div>

          {/* 8. Recorrência */}
          <RecorrenciaSelect
            value={header.recorrencia}
            onChange={(val) =>
              setHeader((prev) => ({
                ...prev,
                recorrencia: (val || 'Nao se repete') as
                  | 'Nao se repete'
                  | 'Mais de uma vez'
                  | 'Sempre',
              }))
            }
            habilitaRecorrencia={!contaSemRecorrencia && !rateioAtivo}
            disabled={isSaving || isLockedByStatus || rateioAtivo}
          />
          {/* BLOQUEIO RATEIO x PARCELAMENTO (Fábio, 14/11/2026).
                        A rota de rateio NAO conhece parcelamento: recebe
                        `parcelas` que na verdade sao as FILIAIS ({filial,
                        percentual}) e nao tem num_parcelas/parcela_atual/
                        recorrencia. Com rateio ativo, o numero de parcelas era
                        descartado em silencio (1 item, 12 parcelas, 50/50 ->
                        2 lancamentos de uma vez so). Bloqueado ate que o
                        parcelamento-por-filial exista no motor. */}
          {rateioAtivo && (
            <p className="text-[11px] text-amber-700 font-medium bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-snug">
              Rateio ativo: o parcelamento fica bloqueado. O rateio grava um lançamento por filial,
              sem parcelas. Para parcelar, registre sem rateio (ou um lançamento por filial).
            </p>
          )}
        </div>

        {/* Row 2: Conditional — ONLY visible when Quando = "Mais de uma vez".
                      13/11/2026: o card dos 3 campos passa a ser renderizado no espaço
                      vazio da lateral. Sem hospedeiro, cai aqui mesmo. */}
        {header.recorrencia === 'Mais de uma vez' &&
          (() => {
            const parcelasCamposCard = (
              <div className="p-2 bg-white border border-stone-200/80 rounded-lg grid grid-cols-1 sm:grid-cols-2 gap-2 animate-in fade-in duration-150">
                <div className="space-y-1">
                  <Label
                    htmlFor="header-parcelas"
                    className="text-xs font-semibold text-orange-900"
                  >
                    Nº parcelas <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="header-parcelas"
                    type="number"
                    min={2}
                    max={60}
                    value={header.num_parcelas}
                    onChange={(e) => {
                      setHeader((prev) => ({ ...prev, num_parcelas: e.target.value }))
                      setHeaderErrors((prev) => {
                        const copy = { ...prev }
                        delete copy.num_parcelas
                        return copy
                      })
                    }}
                    disabled={isSaving || isLockedByStatus}
                    className={cn(
                      'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                      isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                    aria-label="Número de parcelas"
                  />
                  {headerErrors.num_parcelas && (
                    <p className="text-[11px] text-red-600 font-medium">
                      {headerErrors.num_parcelas}
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <Label htmlFor="header-venc" className="text-xs font-semibold text-orange-900">
                    1º vencimento <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="header-venc"
                    type="text"
                    inputMode="numeric"
                    placeholder="DD/MM/AA"
                    value={
                      isoToBRDateShort(header.primeiro_vencimento) || header.primeiro_vencimento
                    }
                    onChange={(e) => {
                      const masked = formatBRDateMask(e.target.value)
                      const iso = brToIsoDate(masked)
                      // 16/12/2026: o 1º vencimento era ignorado — a cascata parte do
                      // Vcto do cabeçalho, e só o Vcto espelhava no 1º vencimento. Os
                      // dois são a mesma data: agora o espelho vale nos dois sentidos.
                      if (iso) {
                        userEditedVctoLoteRef.current = true
                        setIsVctoLoteAuto(false)
                        reancorarGradePeloVcto(iso)
                      }
                      setHeader((prev) => ({
                        ...prev,
                        primeiro_vencimento: iso || masked,
                        ...(iso
                          ? {
                              vencimento: iso,
                              vencimento_lote: iso,
                              vencimento_lote_display: isoToBRDateShort(iso),
                            }
                          : {}),
                      }))
                      setHeaderErrors((prev) => {
                        const copy = { ...prev }
                        delete copy.primeiro_vencimento
                        return copy
                      })
                    }}
                    onBlur={() => {
                      const val = (header.primeiro_vencimento || '').trim()
                      if (!val) return
                      const iso =
                        brToIsoDate(val) || (val.match(/^\d{4}-\d{2}-\d{2}$/) ? val : null)
                      if (iso) {
                        setHeader((prev) => ({ ...prev, primeiro_vencimento: iso }))
                      }
                    }}
                    disabled={isSaving || isLockedByStatus}
                    className={cn(
                      'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                      isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                    aria-label="Data do primeiro vencimento"
                  />
                  {headerErrors.primeiro_vencimento && (
                    <p className="text-[11px] text-red-600 font-medium">
                      {headerErrors.primeiro_vencimento}
                    </p>
                  )}
                </div>

                <div className="space-y-1 col-span-1 sm:col-span-2">
                  <Label
                    htmlFor="header-intervalo"
                    className="text-xs font-semibold text-orange-900"
                  >
                    Intervalo (dias) <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="header-intervalo"
                    type="number"
                    min={1}
                    value={header.intervalo_dias}
                    onChange={(e) => {
                      setHeader((prev) => ({ ...prev, intervalo_dias: e.target.value }))
                      setHeaderErrors((prev) => {
                        const copy = { ...prev }
                        delete copy.intervalo_dias
                        return copy
                      })
                    }}
                    disabled={isSaving || isLockedByStatus}
                    className={cn(
                      'min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
                      isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
                    )}
                    aria-label="Intervalo em dias entre parcelas"
                  />
                  {headerErrors.intervalo_dias && (
                    <p className="text-[11px] text-red-600 font-medium">
                      {headerErrors.intervalo_dias}
                    </p>
                  )}
                </div>
              </div>
            )
            return parcelasCamposHost
              ? ReactDOM.createPortal(parcelasCamposCard, parcelasCamposHost)
              : parcelasCamposCard
          })()}
      </div>
    </>
  )
}
