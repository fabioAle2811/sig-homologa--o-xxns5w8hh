// useCarregarLote — prepara o modal de lançamento em lote ao abrir: lote novo, duplicação,
// série recorrente ou edição de um lote gravado (fetchEditLote remonta cabeçalho, itens,
// parcelas e vencimentos a partir dos registros). Onda 3c-2, 18/12/2026: extraído de
// src/components/LancamentoLote.tsx SEM mudança de comportamento — o corpo é o do useEffect
// original, com as MESMAS dependências; o estado continua no LancamentoLote e chega por parâmetro.
import type { ComboboxOption, GridLine, HeaderState, LancamentoLoteProps } from './tipos'
import type { NFeImportResult } from './useAplicarXml'
import {
  calculateValorKg,
  createEmptyGridLine,
  daysBetween,
  extractBarcodeFromDescricao,
  extractRelationId,
  formatCurrency,
  formatCurrencyBR,
  formatWeightBR,
  getFutureDateString,
  getInitialHeaderState,
  getTodayString,
  isDraftRecord,
  isoToBRDate,
  isoToBRDateShort,
} from './utilitarios'
import { ToastAction } from '@/components/ui/toast'
import { toast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import type { LancamentoFiliais } from '@/types/lancamentos'
import React from 'react'
import { useEffect } from 'react'

export interface UseCarregarLoteParams {
  autoImport: LancamentoLoteProps['autoImport']
  commitCreatedIdsRef: React.RefObject<string[]>
  contaHerdadaRef: React.RefObject<boolean>
  conversaoDaLinha: (line: GridLine) => {
    fator: number
    linhaEhConsumo: boolean
    converterCusto: boolean
  }
  currentLoteIdRef: React.RefObject<string>
  defaultDescricao: string
  defaultFavorecidoId: string
  defaultPlanoContaId: string
  defaultTipoLancamento: string
  defaultValor: number
  defaultVencimento: string
  draftOrigemImportacaoRef: React.RefObject<string>
  duplicateLoteId: string
  editFetchCancelledRef: React.RefObject<boolean>
  editLoteId: string
  editSeriesFrom: string
  editSeriesId: string
  existingRateioMasterRecordRef: React.RefObject<Record<string, unknown>>
  existingRecordIdsRef: React.RefObject<string[]>
  existingRecordsMapRef: React.RefObject<Map<string, { conta: string }>>
  existingRecorrenciaIdRef: React.RefObject<string>
  fullyLoadedIdRef: React.RefObject<string>
  importedEnvelopeRef: React.RefObject<NFeImportResult>
  inFlightIdRef: React.RefObject<string>
  loadOptions: (optionsConfig?: { forcePlanoContasRefresh?: boolean }) => Promise<{
    filiais: { id: string; nome: string; conta_padrao?: string; cor_identificacao?: string }[]
  }>
  loteNaturezaMistaRef: React.RefObject<boolean>
  mapaRegistrosAmbiguoRef: React.RefObject<boolean>
  onCloseRef: React.RefObject<() => void>
  open: boolean
  originalFavorecidoByRecordIdRef: React.RefObject<Map<string, string>>
  originalRecordsMapRef: React.RefObject<
    Map<
      string,
      {
        liquidado?: boolean
        data_liquidacao?: string
        conta_liquidacao?: string
        valor_liquidacao?: number
        tipo_origem?: string
        lote_id?: string
        is_rateio_master?: boolean
        valor?: number
        vencimento?: string
        data_competencia?: string
      }
    >
  >
  pdfFileInputRef: React.RefObject<HTMLInputElement>
  prevOpenRef: React.RefObject<boolean>
  printFileInputRef: React.RefObject<HTMLInputElement>
  seriesLineIdsMapRef: React.RefObject<Map<string, string>>
  setChaveAcessoLote: React.Dispatch<React.SetStateAction<string>>
  setDraftSummary: React.Dispatch<
    React.SetStateAction<{ documento: string; data: string; chave_acesso: string; valor: number }>
  >
  setEditableParcelas: React.Dispatch<
    React.SetStateAction<
      {
        id?: string
        numero: number
        vencimento: string
        data_competencia: string
        valor: number
        edited?: boolean
      }[]
    >
  >
  setExtraConferenteOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setExtraContaPagamentoOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setExtraFavorecidoOption: React.Dispatch<React.SetStateAction<ComboboxOption>>
  setExtraLineFavorecidoOptions: React.Dispatch<React.SetStateAction<Map<string, ComboboxOption>>>
  setFavorecidoMode: React.Dispatch<React.SetStateAction<'unico' | 'multiplos'>>
  setHasPreservedManualEdits: React.Dispatch<React.SetStateAction<boolean>>
  setHeader: React.Dispatch<React.SetStateAction<HeaderState>>
  setHeaderErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>
  setInformacoesComplementaresLote: React.Dispatch<React.SetStateAction<string>>
  setIsBottomFiscalExpanded: React.Dispatch<React.SetStateAction<boolean>>
  setIsDraftEdit: React.Dispatch<React.SetStateAction<boolean>>
  setIsLiquidado: React.Dispatch<React.SetStateAction<boolean>>
  setIsRateioParcelaEdit: React.Dispatch<React.SetStateAction<boolean>>
  setIsSeriesEmpty: React.Dispatch<React.SetStateAction<boolean>>
  setIsTopFiscalExpanded: React.Dispatch<React.SetStateAction<boolean>>
  setIsVctoLoteAuto: React.Dispatch<React.SetStateAction<boolean>>
  setLineErrors: React.Dispatch<React.SetStateAction<Record<string, Record<string, string>>>>
  setLines: React.Dispatch<React.SetStateAction<GridLine[]>>
  setLoadingEditData: React.Dispatch<React.SetStateAction<boolean>>
  setLoteRateado: React.Dispatch<React.SetStateAction<boolean>>
  setManuallyDatedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyEditedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyValuedParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setManuallyVctoParcelas: React.Dispatch<React.SetStateAction<Set<number>>>
  setPendingPdfDataUrl: React.Dispatch<React.SetStateAction<string>>
  setPendingXmlText: React.Dispatch<React.SetStateAction<string>>
  setPrintError: React.Dispatch<React.SetStateAction<string>>
  setPrintFile: React.Dispatch<React.SetStateAction<File>>
  setPrintPreview: React.Dispatch<React.SetStateAction<string>>
  setShowReplaceDialog: React.Dispatch<React.SetStateAction<boolean>>
  setXmlInformacoesComplementares: React.Dispatch<React.SetStateAction<string>>
  userEditedVctoLoteRef: React.RefObject<boolean>
  userInteractedFilialRef: React.RefObject<boolean>
  userInteractedTipoRef: React.RefObject<boolean>
  vctoGravadoRef: React.RefObject<{ tipo: string; conta: string; data: string }>
  xmlFileInputRef: React.RefObject<HTMLInputElement>
}

export function useCarregarLote({
  autoImport,
  commitCreatedIdsRef,
  contaHerdadaRef,
  conversaoDaLinha,
  currentLoteIdRef,
  defaultDescricao,
  defaultFavorecidoId,
  defaultPlanoContaId,
  defaultTipoLancamento,
  defaultValor,
  defaultVencimento,
  draftOrigemImportacaoRef,
  duplicateLoteId,
  editFetchCancelledRef,
  editLoteId,
  editSeriesFrom,
  editSeriesId,
  existingRateioMasterRecordRef,
  existingRecordIdsRef,
  existingRecordsMapRef,
  existingRecorrenciaIdRef,
  fullyLoadedIdRef,
  importedEnvelopeRef,
  inFlightIdRef,
  loadOptions,
  loteNaturezaMistaRef,
  mapaRegistrosAmbiguoRef,
  onCloseRef,
  open,
  originalFavorecidoByRecordIdRef,
  originalRecordsMapRef,
  pdfFileInputRef,
  prevOpenRef,
  printFileInputRef,
  seriesLineIdsMapRef,
  setChaveAcessoLote,
  setDraftSummary,
  setEditableParcelas,
  setExtraConferenteOption,
  setExtraContaPagamentoOption,
  setExtraFavorecidoOption,
  setExtraLineFavorecidoOptions,
  setFavorecidoMode,
  setHasPreservedManualEdits,
  setHeader,
  setHeaderErrors,
  setInformacoesComplementaresLote,
  setIsBottomFiscalExpanded,
  setIsDraftEdit,
  setIsLiquidado,
  setIsRateioParcelaEdit,
  setIsSeriesEmpty,
  setIsTopFiscalExpanded,
  setIsVctoLoteAuto,
  setLineErrors,
  setLines,
  setLoadingEditData,
  setLoteRateado,
  setManuallyDatedParcelas,
  setManuallyEditedParcelas,
  setManuallyValuedParcelas,
  setManuallyVctoParcelas,
  setPendingPdfDataUrl,
  setPendingXmlText,
  setPrintError,
  setPrintFile,
  setPrintPreview,
  setShowReplaceDialog,
  setXmlInformacoesComplementares,
  userEditedVctoLoteRef,
  userInteractedFilialRef,
  userInteractedTipoRef,
  vctoGravadoRef,
  xmlFileInputRef,
}: UseCarregarLoteParams) {
  useEffect(() => {
    const wasOpen = prevOpenRef.current
    prevOpenRef.current = open

    if (!open) {
      return
    }

    const isDuplicating = Boolean(duplicateLoteId)
    const isEditingSeries = Boolean(editSeriesId)
    const activeLoteId = duplicateLoteId || editLoteId

    // Ao abrir o modal ou re-executar effect aberto, dispara/reutiliza carga de opções
    let optionsPromise: Promise<{
      filiais: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }>
    }> | null = null

    // CHANGE 1: Only reset when transitioning from false -> true (opening the modal)
    if (!wasOpen) {
      editFetchCancelledRef.current = false
      userInteractedTipoRef.current = false
      userInteractedFilialRef.current = false
      contaHerdadaRef.current = false
      userEditedVctoLoteRef.current = false
      vctoGravadoRef.current = null
      setIsVctoLoteAuto(false)
      setIsSeriesEmpty(false)
      setIsLiquidado(false)
      setIsDraftEdit(false)
      setDraftSummary(null)
      draftOrigemImportacaoRef.current = null
      setIsRateioParcelaEdit(false)
      existingRecordIdsRef.current = []
      loteNaturezaMistaRef.current = false
      existingRecordsMapRef.current = new Map()
      originalRecordsMapRef.current = new Map()
      seriesLineIdsMapRef.current = new Map()
      originalFavorecidoByRecordIdRef.current = new Map()
      // BUG (Fábio, 23/11/2026) — "salvou" sem gravar nada.
      //
      // Este ref guarda os IDs criados para o retry idempotente do toast
      // "Tentar novamente". Ele NUNCA era zerado na abertura do modal, então
      // sobrava o conjunto da gravação ANTERIOR. Na gravação seguinte a guarda
      // `jaCriadosRef.length >= payloadsToCreate.length` dava verdadeiro, o laço
      // de criação era pulado INTEIRO (nenhum POST ao servidor) e o toast final
      // anunciava "Lote de N lançamentos criado com sucesso" contando os payloads.
      // Foi assim que 3 linhas do favorecido Anderson (R$ 40/152/10) sumiram duas
      // vezes. Cada abertura de modal começa uma tentativa nova.
      commitCreatedIdsRef.current = []
      // Guard 1: Reset tracking refs on modal open transition
      inFlightIdRef.current = null
      fullyLoadedIdRef.current = null
      // Ao abrir o modal (primeira carga da sessão de abertura), força recarga servidor-side
      // para garantir que contas recém-criadas apareçam imediatamente
      optionsPromise = loadOptions({ forcePlanoContasRefresh: true })
      setHeaderErrors({})
      setLineErrors({})
      setPrintFile(null)
      setPrintError(null)
      setPrintPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev)
        return null
      })
      if (printFileInputRef.current) {
        printFileInputRef.current.value = ''
      }
      setExtraFavorecidoOption(null)
      setExtraContaPagamentoOption(null)
      setExtraConferenteOption(null)
      setExtraLineFavorecidoOptions(new Map())

      // Reseta o header ao abrir o modal em qualquer modo (criação, duplicação, edição)
      // para evitar que valores residuais da sessão anterior do modal contaminem a nova abertura.
      const initialHeader = getInitialHeaderState(defaultVencimento)
      if (defaultTipoLancamento) {
        initialHeader.tipo = defaultTipoLancamento
      }
      if (defaultFavorecidoId) {
        initialHeader.favorecido = defaultFavorecidoId
      }
      setHeader(initialHeader)

      if (!activeLoteId && !isEditingSeries) {
        // Create mode puro (incluindo pré-preenchimento vindo de compromisso se houver)
        const initialLine = createEmptyGridLine()
        if (defaultPlanoContaId) {
          initialLine.conta = defaultPlanoContaId
        }
        if (defaultDescricao) {
          initialLine.descricao = defaultDescricao
        }
        if (typeof defaultValor === 'number' && defaultValor > 0) {
          initialLine.valor_total = formatCurrency(defaultValor)
          initialLine.valor_total_num = defaultValor
        }
        if (defaultVencimento) {
          initialLine.vencimento = defaultVencimento.slice(0, 10)
          initialLine.vencimento_display = isoToBRDate(defaultVencimento.slice(0, 10))
        }

        setLines([initialLine])
        setFavorecidoMode('unico')
        importedEnvelopeRef.current = null
        setPendingXmlText(null)
        setPendingPdfDataUrl(null)
        setShowReplaceDialog(false)
        setChaveAcessoLote(null)
        setInformacoesComplementaresLote(null)
        setXmlInformacoesComplementares('')
        setIsTopFiscalExpanded(false)
        setIsBottomFiscalExpanded(false)
        existingRecordIdsRef.current = []
        loteNaturezaMistaRef.current = false
        existingRecordsMapRef.current = new Map()
        originalRecordsMapRef.current = new Map()
        originalFavorecidoByRecordIdRef.current = new Map()
        existingRateioMasterRecordRef.current = null
        existingRecorrenciaIdRef.current = null
        currentLoteIdRef.current = crypto.randomUUID
          ? crypto.randomUUID()
          : String(Date.now() + Math.random())

        if (autoImport === 'xml') {
          setTimeout(() => {
            xmlFileInputRef.current?.click()
          }, 0)
        } else if (autoImport === 'pdf') {
          setTimeout(() => {
            pdfFileInputRef.current?.click()
          }, 0)
        }
        return
      }
    }

    if (!activeLoteId && !isEditingSeries) {
      return
    }

    if (!optionsPromise) {
      optionsPromise = loadOptions({ forcePlanoContasRefresh: false })
    }

    // Guard 1: Never trigger a new request if the same record was already loaded or is currently in flight
    const currentTargetId = String(activeLoteId || editSeriesId || '').trim()
    if (!isEditingSeries && currentTargetId) {
      if (
        fullyLoadedIdRef.current === currentTargetId ||
        inFlightIdRef.current === currentTargetId
      ) {
        return
      }
    }

    let isEffectActive = true
    setLoadingEditData(true)

    // FLUXO DE EDIÇÃO DE SÉRIE ("Sempre")
    if (isEditingSeries) {
      async function fetchSeriesRecords() {
        try {
          // Gate: aguarda o carregamento das filiais para eliminar a corrida de inicialização
          const { filiais: currentFiliaisList } = await optionsPromise
          const cleanSeriesId = String(editSeriesId || '').trim()
          if (!cleanSeriesId) {
            if (isEffectActive && !editFetchCancelledRef.current) {
              toast({
                variant: 'destructive',
                title: 'Erro ao carregar série',
                description: 'Identificador de série inválido.',
              })
              onCloseRef.current()
            }
            return
          }

          // Montar datetime da base: YYYY-MM-DD 00:00:00.000Z
          const rawRef = editSeriesFrom ? String(editSeriesFrom).trim().slice(0, 10) : ''
          const refDate =
            rawRef && /^\d{4}-\d{2}-\d{2}$/.test(rawRef)
              ? `${rawRef} 00:00:00.000Z`
              : `${getTodayString()} 00:00:00.000Z`

          const filter = `recorrencia_id = "${cleanSeriesId.replace(/"/g, '\\"')}" && vencimento >= "${refDate}"`

          const res = await pb.collection('lancamentos').getFullList({
            filter,
            sort: 'vencimento',
            requestKey: null,
          })

          const records = (Array.isArray(res) ? res : []) as unknown as Array<
            Record<string, unknown>
          >

          if (!isEffectActive || editFetchCancelledRef.current) return

          if (records.length === 0) {
            setIsSeriesEmpty(true)
            setLines([])
            existingRecordIdsRef.current = []
            loteNaturezaMistaRef.current = false
            existingRecordsMapRef.current = new Map()
            originalRecordsMapRef.current = new Map()
            seriesLineIdsMapRef.current = new Map()
            existingRateioMasterRecordRef.current = null
            existingRecorrenciaIdRef.current = null
            return
          }

          setIsSeriesEmpty(false)
          existingRecordIdsRef.current = records.map((r) => String(r.id))
          // FASE 1 (Fábio, 16/11/2026): mesma guarda de natureza no ramo da série.
          {
            const tiposSerie = new Set<string>()
            for (const r of records) {
              const t = String(r.tipo || r.natureza || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              if (t) tiposSerie.add(t)
            }
            loteNaturezaMistaRef.current = tiposSerie.size > 1
          }
          const seriesRecMap = new Map<string, { conta: string }>()
          for (const r of records) {
            seriesRecMap.set(String(r.id), { conta: extractRelationId(r.conta) })
          }
          existingRecordsMapRef.current = seriesRecMap
          const seriesOriginalsMap = new Map<
            string,
            {
              liquidado?: boolean
              data_liquidacao?: string | null
              conta_liquidacao?: string | null
              valor_liquidacao?: number | null
              tipo_origem?: string | null
              lote_id?: string | null
              valor?: number | null
              vencimento?: string | null
              data_competencia?: string | null
            }
          >()
          for (const r of records) {
            seriesOriginalsMap.set(String(r.id), {
              liquidado: Boolean(r.liquidado),
              data_liquidacao: r.data_liquidacao ? String(r.data_liquidacao) : null,
              conta_liquidacao: extractRelationId(r.conta_liquidacao) || null,
              valor_liquidacao: typeof r.valor_liquidacao === 'number' ? r.valor_liquidacao : null,
              tipo_origem: r.tipo_origem ? String(r.tipo_origem) : null,
              lote_id: r.lote_id ? String(r.lote_id).trim() : null,
              valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
              vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
              data_competencia: r.data_competencia ? String(r.data_competencia).slice(0, 10) : null,
            })
          }
          originalRecordsMapRef.current = seriesOriginalsMap
          originalFavorecidoByRecordIdRef.current = new Map()
          for (const r of records) {
            const favId = extractRelationId(r.favorecido) || ''
            originalFavorecidoByRecordIdRef.current.set(String(r.id), favId)
          }

          const first = records[0]

          // Filial
          const filialRaw = String(first.filial || '')
          const resolvedFilialRecord = currentFiliaisList.find(
            (f) =>
              f.id === filialRaw ||
              f.nome === filialRaw ||
              f.nome.toLowerCase().trim() === filialRaw.toLowerCase().trim(),
          )
          const filialIdVal: LancamentoFiliais | '' =
            (resolvedFilialRecord?.id as LancamentoFiliais) || ''

          // Tipo e Natureza
          const rawTipo = String(first.tipo || '')
          const rawTipoPgto = first.tipo_pgto ? String(first.tipo_pgto).trim() : ''
          let resolvedTipo = ''
          if (rawTipoPgto) {
            resolvedTipo = rawTipoPgto
          } else if (rawTipo) {
            const normRaw = rawTipo
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            if (normRaw.includes('credito')) {
              resolvedTipo = 'Credito'
            } else if (normRaw.includes('debito')) {
              resolvedTipo = 'Debito'
            } else {
              resolvedTipo = rawTipo
            }
          }

          const rawRecordNatureza = first.natureza ? String(first.natureza).trim() : ''
          const normRecNat = rawRecordNatureza
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          const resolvedNatureza: 'Debito' | 'Credito' =
            normRecNat === 'credito'
              ? 'Credito'
              : normRecNat === 'debito'
                ? 'Debito'
                : rawTipo
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .includes('credito')
                  ? 'Credito'
                  : 'Debito'

          // Favorecido
          const allFavorecidos = records.map((r) => extractRelationId(r.favorecido))
          const firstFavId = allFavorecidos[0] || ''
          const allShareFavorecido = allFavorecidos.every((fid) => fid === firstFavId)
          const headerFavId = allShareFavorecido ? firstFavId : ''
          setFavorecidoMode(allShareFavorecido ? 'unico' : 'multiplos')

          const cpId = extractRelationId(first.conta_pagamento)
          const confId = extractRelationId(first.conferente_id)
          const extractedBarcode = extractBarcodeFromDescricao(String(first.descricao || ''))
          const transfMogoRaw = String(first.transf_mogo || 'Pendente')
          const transfMogoVal: 'Pendente' | 'Confirmado' | 'Erro' =
            transfMogoRaw === 'Confirmado' || transfMogoRaw === 'Erro' ? transfMogoRaw : 'Pendente'

          // Injetar extra options se necessário
          if (headerFavId) {
            pb.collection('fornecedores')
              .getOne(headerFavId, { fields: 'id,nome,cnpj', requestKey: null })
              .then((favRecord) => {
                if (favRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const fNome = String(favRecord.nome || '').trim()
                  const fCnpj = String(favRecord.cnpj || '').trim()
                  if (fNome) {
                    setExtraFavorecidoOption({
                      value: favRecord.id,
                      label: fNome,
                      sublabel: fCnpj || undefined,
                      searchText: `${fNome} ${fCnpj}`.trim(),
                    })
                  }
                }
              })
              .catch((favErr) => {
                console.warn('[LancamentoLote] Favorecido série erro:', favErr)
              })
          }

          if (cpId) {
            pb.collection('contas_pagamento')
              .getOne(cpId, { fields: 'id,nome,tipo', requestKey: null })
              .then((cpRecord) => {
                if (cpRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const cpNome = String(cpRecord.nome || '').trim()
                  const cpTipo = String(cpRecord.tipo || '').trim()
                  if (cpNome) {
                    setExtraContaPagamentoOption({
                      value: cpRecord.id,
                      label: cpNome,
                      sublabel: cpTipo || undefined,
                      searchText: `${cpNome} ${cpTipo}`.trim(),
                    })
                  }
                }
              })
              .catch((cpErr) => {
                console.warn('[LancamentoLote] Conta pgto série erro:', cpErr)
              })
          }

          if (confId) {
            pb.collection('conferentes')
              .getOne(confId, { fields: 'id,nome', requestKey: null })
              .then((confRecord) => {
                if (confRecord && isEffectActive && !editFetchCancelledRef.current) {
                  const confNome = String(confRecord.nome || '').trim()
                  if (confNome) {
                    setExtraConferenteOption({
                      value: confRecord.id,
                      label: confNome,
                      searchText: confNome,
                    })
                  }
                }
              })
              .catch((confErr) => {
                console.warn('[LancamentoLote] Conferente série erro:', confErr)
              })
          }

          // TRAVA POR OCORRÊNCIA NA SÉRIE (Fábio, 19/12/2026). Antes, uma ocorrência paga
          // travava a série inteira. Agora cada ocorrência paga ou conciliada trava só a si
          // mesma (`parcelaLiquidada` na linha; o salvar não a reenvia). A série inteira só
          // trava quando todas as ocorrências carregadas estão pagas ou conciliadas.
          const ocorrenciaTravada = (r: { liquidado?: unknown; conciliado?: unknown }) =>
            Boolean(r.liquidado) || Boolean(r.conciliado)
          setIsLiquidado(
            records.length > 0 &&
              records.every(ocorrenciaTravada) &&
              records.some((r) => Boolean(r.liquidado)),
          )

          const validVencimentos = records
            .map((r) => (r.vencimento ? String(r.vencimento).slice(0, 10).trim() : ''))
            .filter((v) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v)))
            .sort()
          const earliestVenc = validVencimentos.length > 0 ? validVencimentos[0] : ''
          const earliestVencDisplay = earliestVenc ? isoToBRDate(earliestVenc) : ''

          setHeader((prev) => ({
            ...prev,
            favorecido: headerFavId,
            data: first.data ? String(first.data).slice(0, 10) : getTodayString(),
            documento: first.documento ? String(first.documento) : '',
            filial: filialIdVal,
            natureza: resolvedNatureza,
            tipo: resolvedTipo,
            conta_pagamento: cpId,
            recorrencia: 'Sempre',
            // Na série, o cabeçalho reflete o conjunto, não a ocorrência clicada (19/12/2026):
            // marcado só se todas estiverem conciliadas. Marcar à mão concilia as livres.
            conciliado: records.length > 0 && records.every((r) => Boolean(r.conciliado)),
            nf_assinada: Boolean(first.nf_assinada),
            conferente_id: confId,
            codigo_barras: extractedBarcode,
            transf_mogo: transfMogoVal,
            data_display: isoToBRDateShort(
              first.data ? String(first.data).slice(0, 10) : getTodayString(),
            ),
            vencimento_lote: earliestVenc || prev.vencimento_lote,
            vencimento_lote_display: earliestVencDisplay || prev.vencimento_lote_display,
          }))

          // Reconstruir linhas (uma por ocorrência da série) guardando o ID de cada uma
          const lineIdMap = new Map<string, string>()
          const reconstructedLines: GridLine[] = records.map((rec) => {
            const v = Number(rec.valor) || 0
            const roundedTotal = Math.round(v * 100) / 100
            const rawPeso = typeof rec.peso_total === 'number' ? rec.peso_total : 0
            const qtdNum = typeof rec.qtd === 'number' ? rec.qtd : null
            const calcKg = calculateValorKg(roundedTotal, rawPeso, qtdNum ?? 0)
            const vencIso = rec.vencimento ? String(rec.vencimento).slice(0, 10) : ''
            const lineFavId = extractRelationId(rec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''
            const lineKey = crypto.randomUUID
              ? crypto.randomUUID()
              : String(Date.now() + Math.random())

            lineIdMap.set(lineKey, String(rec.id))

            return {
              id: lineKey,
              conta: extractRelationId(rec.conta),
              favorecido: restoredFavorecido,
              qtd: typeof rec.qtd === 'number' ? String(rec.qtd) : '',
              unidade_medida: extractRelationId(rec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              // Razão GRAVADA (não a calculada): é a chave que distingue dois
              // itens de mesma descrição no mesmo lote.
              // (19/12/2026) Aqui não existe `baseRec` (é a série, um registro por
              // linha): a referência quebrava a abertura da série desde 15/12.
              valor_peso_kg_gravado:
                typeof rec.valor_peso_kg === 'number'
                  ? rec.valor_peso_kg
                  : Number(rec.valor_peso_kg) || undefined,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(rec.tipo_mov || 'Nao Gera XML'),
              destino: String(rec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(rec.descricao || ''),
              validado: isDraftRecord({
                origem_importacao: rec.origem_importacao as string | null,
                aguardando_aprovacao: rec.aguardando_aprovacao === true,
                validado: rec.validado === true,
              })
                ? false
                : typeof rec.validado === 'boolean'
                  ? rec.validado
                  : Boolean(rec.validado),
              ativo: rec.ativo !== false,
              origem_importacao: rec.origem_importacao as string | undefined,
              aguardando_aprovacao: rec.aguardando_aprovacao === true,
              // Ocorrência paga ou conciliada: trava só esta linha (19/12/2026).
              parcelaLiquidada: Boolean(rec.liquidado) || Boolean(rec.conciliado),
            }
          })

          seriesLineIdsMapRef.current = lineIdMap

          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines)
          }
        } catch (seriesErr) {
          if (isEffectActive && !editFetchCancelledRef.current) {
            console.error('[LancamentoLote] Erro ao carregar série:', seriesErr)
            toast({
              variant: 'destructive',
              title: 'Erro ao carregar série',
              description: 'Não foi possível carregar a série.',
              action: (
                <ToastAction altText="Tentar novamente" onClick={() => fetchSeriesRecords()}>
                  Tentar novamente
                </ToastAction>
              ),
            })
          }
        } finally {
          setLoadingEditData(false)
        }
      }

      fetchSeriesRecords()

      return () => {
        isEffectActive = false
      }
    }

    // Edit or Duplicate mode
    async function fetchEditLote() {
      // Gate: aguarda o carregamento das filiais para eliminar a corrida de inicialização
      const { filiais: currentFiliaisList } = await optionsPromise

      const cleanId = String(activeLoteId || '').trim()

      if (!cleanId) {
        if (isEffectActive && !editFetchCancelledRef.current) {
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar lote',
            description: 'Identificador de lote inválido.',
          })
          onCloseRef.current()
        }
        setLoadingEditData(false)
        return
      }

      // Guard 1: Mark request in flight
      inFlightIdRef.current = cleanId

      try {
        let records: Array<Record<string, unknown>> = []

        // Detecta se editLoteId é um UUID (padrão de lote_id) ou ID do PocketBase (15 caracteres alfanuméricos)
        const isUuidPattern =
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId)

        if (isUuidPattern) {
          // Se é UUID, NUNCA chamar getOne(uuid) para evitar 404
          try {
            const res = await pb.collection('lancamentos').getFullList({
              // FASE 1 (Fábio, 16/11/2026): o lote para EDIÇÃO só enxerga registros
              // ATIVOS. Antes vinha tudo — inclusive as versões inativadas pela
              // faxina — e cada inativo virava uma linha no grid. Efeito medido no
              // 057635: uma venda de R$ 29,40 abria como lote de R$ 88,20 (3 x 29,40).
              filter: `lote_id = "${cleanId.replace(/"/g, '\\"')}" && ativo = true`,
              sort: 'parcela_atual,conta',
              requestKey: null,
            })
            records = (Array.isArray(res) ? res : []) as unknown as Array<Record<string, unknown>>
          } catch (filterErr) {
            console.warn('[LancamentoLote] Falha ao buscar lançamentos por lote_id:', filterErr)
          }
        } else {
          // Se não é formato de UUID: tenta carregar primeiro como registro individual por ID (PocketBase 15 chars).
          let singleFound: Record<string, unknown> | null = null
          try {
            const single = await pb.collection('lancamentos').getOne(cleanId, { requestKey: null })
            if (single) {
              singleFound = single as unknown as Record<string, unknown>
            }
          } catch (getOneErr) {
            // cleanId pode não ser um ID válido de registro, cai no fallback de busca por lote_id
          }

          if (singleFound) {
            const isSingleDraft = isDraftRecord({
              origem_importacao: singleFound.origem_importacao as string | null,
              aguardando_aprovacao: singleFound.aguardando_aprovacao === true,
              validado: singleFound.validado === true,
            })
            const isSingleSempre =
              singleFound.recorrencia === 'Sempre' || Boolean(singleFound.recorrencia_id)
            const isAllocationParcel = Boolean(singleFound.origem_rateio)

            const singleLoteId = String(singleFound.lote_id || '').trim()

            // Guard 3: Regras de busca de irmãos:
            // 1) Se for parcela de rateio (origem_rateio preenchido), NUNCA buscar irmãos por lote_id.
            // 2) Se for série "Sempre", NUNCA buscar irmãos por lote_id.
            // 3) Se NÃO for parcela de rateio, buscar irmãos SOMENTE quando tiver lote_id não vazio,
            //    e NUNCA usar o ID do próprio registro como valor de filtro lote_id quando lote_id estiver vazio.
            if (isAllocationParcel || isSingleSempre) {
              records = [singleFound]
            } else if (isSingleDraft) {
              if (singleLoteId) {
                try {
                  const brotherRecords = await pb.collection('lancamentos').getFullList({
                    // FASE 1 (Fábio, 16/11/2026): só ATIVOS.
                    filter: `lote_id = "${singleLoteId.replace(/"/g, '\\"')}" && ativo = true`,
                    sort: 'parcela_atual,conta',
                    requestKey: null,
                  })
                  if (Array.isArray(brotherRecords) && brotherRecords.length > 0) {
                    records = brotherRecords as unknown as Array<Record<string, unknown>>
                  } else {
                    records = [singleFound]
                  }
                } catch {
                  records = [singleFound]
                }
              } else {
                records = [singleFound]
              }
            } else {
              if (singleLoteId) {
                try {
                  const brotherRecords = await pb.collection('lancamentos').getFullList({
                    // FASE 1 (Fábio, 16/11/2026): só ATIVOS.
                    filter: `lote_id = "${singleLoteId.replace(/"/g, '\\"')}" && ativo = true`,
                    sort: 'parcela_atual,conta',
                    requestKey: null,
                  })
                  if (Array.isArray(brotherRecords) && brotherRecords.length > 0) {
                    records = brotherRecords as unknown as Array<Record<string, unknown>>
                  } else {
                    records = [singleFound]
                  }
                } catch {
                  records = [singleFound]
                }
              } else {
                records = [singleFound]
              }
            }
          } else {
            // Se getOne falhou (ex: cleanId é um lote_id com prefixo não-UUID como "lote_123" ou "nfe_auto_..."),
            // busca registros por esse lote_id
            try {
              const res = await pb.collection('lancamentos').getFullList({
                // FASE 1 (Fábio, 16/11/2026): só ATIVOS — inativo não é irmão de lote.
                filter: `lote_id = "${cleanId.replace(/"/g, '\\"')}" && ativo = true`,
                sort: 'parcela_atual,conta',
                requestKey: null,
              })
              records = (Array.isArray(res) ? res : []) as unknown as Array<Record<string, unknown>>
            } catch (filterErr) {
              console.warn('[LancamentoLote] Falha ao buscar lançamentos por lote_id:', filterErr)
            }
          }
        }

        if (!isEffectActive || editFetchCancelledRef.current) return

        // STEP 1: Identificar e filtrar registro mestre de rateio (is_rateio_master === true)
        const masterRecord = records.find((r) => r.is_rateio_master === true) || null
        existingRateioMasterRecordRef.current = masterRecord
        // Marca a tela como somente-leitura quando o lote é rateado.
        setLoteRateado(Boolean(masterRecord))
        if (masterRecord) {
          existingRecorrenciaIdRef.current = masterRecord.recorrencia_id
            ? String(masterRecord.recorrencia_id).trim()
            : null
          records = records.filter((r) => r.is_rateio_master !== true)
        } else {
          existingRecorrenciaIdRef.current = records[0]?.recorrencia_id
            ? String(records[0].recorrencia_id).trim()
            : null
        }

        if (records.length === 0) {
          if (!editFetchCancelledRef.current) {
            toast({
              variant: 'destructive',
              title: isDuplicating ? 'Erro ao duplicar' : 'Erro ao carregar lote',
              description: isDuplicating
                ? 'Nenhum lançamento encontrado para duplicação.'
                : 'Nenhum lançamento encontrado para edição.',
            })
            onCloseRef.current()
          }
          // 13/11/2026 — este return saía SEM desligar o spinner: a tela ficava
          // eternamente em "Carregando dados para duplicação...". O caminho que
          // chega aqui é real: lançamento sem lote_id (lote_id vazio) é buscado
          // por `lote_id = <proprio id>`, que nunca casa e volta 0 registros.
          // O finally do fetch não cobre este return interno.
          setLoadingEditData(false)
          return
        }

        const first = records[0]

        // Detect Draft mode (aguardando_aprovacao === true OR origem_importacao === "importacao-automatica-nfe" sem validado)
        const recordIsDraft = isDraftRecord({
          records: records as Array<{
            origem_importacao?: string | null
            aguardando_aprovacao?: boolean | null
            validado?: boolean | null
          }>,
          origem_importacao: first.origem_importacao as string | null,
          aguardando_aprovacao: first.aguardando_aprovacao === true,
          validado: first.validado === true,
        })
        setIsDraftEdit(recordIsDraft)
        draftOrigemImportacaoRef.current =
          (first.origem_importacao as string | undefined) ||
          (recordIsDraft ? 'importacao-automatica-nfe' : null)

        if (recordIsDraft) {
          const totalDraftValue = records.reduce((acc, r) => acc + (Number(r.valor) || 0), 0)
          setDraftSummary({
            documento: String(first.documento || ''),
            data: first.data ? String(first.data).slice(0, 10) : '',
            chave_acesso: String(first.chave_acesso || ''),
            valor: totalDraftValue,
          })
        } else {
          setDraftSummary(null)
        }

        const isParcelaRateio =
          !isDuplicating &&
          records.length === 1 &&
          Boolean(first.origem_rateio) &&
          !first.is_rateio_master &&
          !masterRecord
        setIsRateioParcelaEdit(isParcelaRateio)
        if (isParcelaRateio && !editFetchCancelledRef.current) {
          toast({
            title: 'Este lançamento é uma parcela de rateio',
          })
        }

        // Store existing record IDs for replacement on save (only in edit mode)
        if (isDuplicating) {
          // Em modo duplicação: NUNCA preencher existingRecordIdsRef!
          // Isso garante que ao salvar NENHUM registro original seja apagado ou alterado,
          // tratando o salvamento como uma NOVA CRIAÇÃO.
          existingRecordIdsRef.current = []
          loteNaturezaMistaRef.current = false
          existingRecordsMapRef.current = new Map()
          originalRecordsMapRef.current = new Map()
          originalFavorecidoByRecordIdRef.current = new Map()
          existingRateioMasterRecordRef.current = null
          existingRecorrenciaIdRef.current = null
          currentLoteIdRef.current = crypto.randomUUID
            ? crypto.randomUUID()
            : String(Date.now() + Math.random())
          setIsLiquidado(false)
        } else {
          existingRecordIdsRef.current = records.map((r) => String(r.id))
          // FASE 1 (Fábio, 16/11/2026): detecta lote com naturezas OPOSTAS.
          // Crédito e débito no mesmo movimento conflitam com a Natureza do
          // lançamento (regra do Fábio) — o save é bloqueado por esta guarda.
          {
            const tiposDoLote = new Set<string>()
            for (const r of records) {
              const t = String(r.tipo || r.natureza || '')
                .trim()
                .toLowerCase()
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
              if (t) tiposDoLote.add(t)
            }
            loteNaturezaMistaRef.current = tiposDoLote.size > 1
          }
          const editOriginalsMap = new Map<
            string,
            {
              liquidado?: boolean
              data_liquidacao?: string | null
              conta_liquidacao?: string | null
              valor_liquidacao?: number | null
              tipo_origem?: string | null
              lote_id?: string | null
              is_rateio_master?: boolean
              valor?: number | null
              vencimento?: string | null
              data_competencia?: string | null
            }
          >()
          const editRecordsContaMap = new Map<
            string,
            { conta: string; itemIndex?: number; parcelaAtual?: number }
          >()
          for (const r of records) {
            const rId = String(r.id)
            editRecordsContaMap.set(rId, {
              conta: extractRelationId(r.conta),
              parcelaAtual: typeof r.parcela_atual === 'number' ? r.parcela_atual : undefined,
            })
            editOriginalsMap.set(rId, {
              liquidado: Boolean(r.liquidado),
              data_liquidacao: r.data_liquidacao ? String(r.data_liquidacao) : null,
              conta_liquidacao: extractRelationId(r.conta_liquidacao) || null,
              valor_liquidacao: typeof r.valor_liquidacao === 'number' ? r.valor_liquidacao : null,
              tipo_origem: r.tipo_origem ? String(r.tipo_origem) : null,
              lote_id: r.lote_id ? String(r.lote_id).trim() : null,
              is_rateio_master: Boolean(r.is_rateio_master),
              valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
              vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
              data_competencia: r.data_competencia ? String(r.data_competencia).slice(0, 10) : null,
            })
          }
          existingRecordsMapRef.current = editRecordsContaMap
          originalRecordsMapRef.current = editOriginalsMap
          // Favorecido gravado de cada registro original (preservação em lotes de vendas)
          originalFavorecidoByRecordIdRef.current = new Map()
          for (const r of records) {
            const favId = extractRelationId(r.favorecido) || ''
            originalFavorecidoByRecordIdRef.current.set(String(r.id), favId)
          }
          currentLoteIdRef.current = String(
            (masterRecord && masterRecord.lote_id) ||
              first.lote_id ||
              editLoteId ||
              (crypto.randomUUID ? crypto.randomUUID() : String(Date.now())),
          )
          const liquidadoDetected = records.some((r) => Boolean(r.liquidado))
          setIsLiquidado(liquidadoDetected)

          // HIDRATAÇÃO DAS PARCELAS NA EDIÇÃO (corrigido 14/11/2026).
          //
          // DEFEITO (o "cenário de horror" da NF 231140): aqui era
          // `records.map(...)` — UMA PARCELA POR REGISTRO DO LOTE. Numa NF-e,
          // o lote são os N ITENS da nota. Resultado: nota com 6 itens abria
          // com "PARCELAS (6)", uma por item, com o valor do item.
          // Pior: num lote de 2 itens (venda + desconto de funcionário) abria
          //  2 "parcelas" mesmo sem NENHUMA parcela de verdade.
          //
          // REGRA: parcela só existe se o lote REALMENTE for parcelado. O sinal
          // está em `parcela_atual > 0` — é o campo que os hooks gravam, e vale
          // 0 quando não há parcelamento. Com 0 em todos, o editor abre sem
          // parcela nenhuma e usa o vencimento do cabeçalho.
          const temParcelamentoReal = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )
          const hydratedParcelas =
            isParcelaRateio || !temParcelamentoReal
              ? []
              : records.map((r, idx) => ({
                  id: String(r.id),
                  numero:
                    typeof r.parcela_atual === 'number' && r.parcela_atual > 0
                      ? r.parcela_atual
                      : idx + 1,
                  vencimento: r.vencimento ? String(r.vencimento).slice(0, 10) : null,
                  data_competencia: r.data_competencia
                    ? String(r.data_competencia).slice(0, 10)
                    : first.data
                      ? String(first.data).slice(0, 10)
                      : null,
                  valor: typeof r.valor === 'number' ? r.valor : Number(r.valor) || 0,
                  edited: false,
                }))
          setEditableParcelas(hydratedParcelas)
          setManuallyEditedParcelas(new Set())
          setManuallyValuedParcelas(new Set())
          setManuallyDatedParcelas(new Set())
          setManuallyVctoParcelas(new Set())
          setHasPreservedManualEdits(false)
        }
        if (!editFetchCancelledRef.current) {
          setChaveAcessoLote(first.chave_acesso ? String(first.chave_acesso) : null)
        }

        // Reconstruct header from first record
        const filialRaw = String(first.filial || '')
        const resolvedFilialRecord = currentFiliaisList.find(
          (f) =>
            f.id === filialRaw ||
            f.nome === filialRaw ||
            f.nome.toLowerCase().trim() === filialRaw.toLowerCase().trim(),
        )
        const filialIdVal: LancamentoFiliais | '' =
          (resolvedFilialRecord?.id as LancamentoFiliais) || ''

        // Extrai código de barras se existir na descrição do primeiro registro
        const extractedBarcode = extractBarcodeFromDescricao(String(first.descricao || ''))

        const rawTipo = String(first.tipo || '')
        const rawTipoPgto = first.tipo_pgto ? String(first.tipo_pgto).trim() : ''

        // 2a. Resolução do Tipo / Forma de Pgto: se tipo_pgto está preenchido, usa ele diretamente.
        // Se estiver vazio (registros antigos), mapeia reversamente tipo bruto ("Credito" -> Credito/Crédito, "Debito" -> Debito/Débito)
        let resolvedTipo = ''
        if (rawTipoPgto) {
          resolvedTipo = rawTipoPgto
        } else if (rawTipo) {
          const normRaw = rawTipo
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
          if (normRaw.includes('credito')) {
            resolvedTipo = 'Credito'
          } else if (normRaw.includes('debito')) {
            resolvedTipo = 'Debito'
          } else {
            resolvedTipo = rawTipo
          }
        } else {
          resolvedTipo = ''
        }

        const recValRaw = String(
          (masterRecord && masterRecord.recorrencia) || first.recorrencia || 'Nao se repete',
        )
        let recorrenciaVal: 'Nao se repete' | 'Mais de uma vez' | 'Sempre' = isParcelaRateio
          ? 'Nao se repete'
          : recValRaw === 'Mais de uma vez' || recValRaw === 'Sempre'
            ? recValRaw
            : 'Nao se repete'

        let numParcelasStr = '2'
        let primeiroVencStr = getFutureDateString(30)
        let intervaloDiasStr = '30'

        // GUARDA DO PARCELAMENTO (Fábio, 16/11/2026 — 3ª vez que esse defeito
        // aparece: Ambev 231140, Eccopec 12661 e Pino 30447).
        //
        // ANTES: quando `num_parcelas < 2` o código caía no default `2` e a
        // tela passava a EXIBIR duas parcelas, fabricando a segunda
        // (90,10 virava 90,10 + 45,05, com "diferença" de 45,05 que não
        // existe). O XML da nota 30447 trazia UMA duplicata (nDup=001,
        // R$ 219,55) — nunca houve parcelamento.
        //
        // AGORA: menos de 2 parcelas é UMA parcela, ponto. O rótulo
        // `Mais de uma vez` com `num_parcelas <= 1` é contradição de dado e a
        // tela resolve para `Nao se repete` em vez de inventar parcelas.
        const numPRaw = typeof first.num_parcelas === 'number' ? first.num_parcelas : 0
        const realmenteParcelado = numPRaw >= 2 || records.length >= 2

        if (recorrenciaVal === 'Mais de uma vez' && !realmenteParcelado) {
          // Dado contraditório: normaliza a leitura para "não parcelado".
          recorrenciaVal = 'Nao se repete'
          numParcelasStr = '0'
        } else if (recorrenciaVal === 'Mais de uma vez') {
          const numP = numPRaw >= 2 ? numPRaw : records.length
          numParcelasStr = String(numP)

          if (first.vencimento) {
            primeiroVencStr = String(first.vencimento).slice(0, 10)
          } else if (first.data) {
            primeiroVencStr = String(first.data).slice(0, 10)
          }

          if (records.length >= 2 && records[0].vencimento && records[1].vencimento) {
            const diff = daysBetween(String(records[0].vencimento), String(records[1].vencimento))
            if (diff >= 28 && diff <= 31) {
              intervaloDiasStr = '30'
            } else if (diff > 0) {
              intervaloDiasStr = String(diff)
            }
          }
        }

        const transfMogoRaw = String(first.transf_mogo || 'Pendente')
        const transfMogoVal: 'Pendente' | 'Confirmado' | 'Erro' =
          transfMogoRaw === 'Confirmado' || transfMogoRaw === 'Erro' ? transfMogoRaw : 'Pendente'

        // CHANGE 1: Checar convergência de favorecido entre todos os registros do lote
        const allFavorecidos = records.map((r) => extractRelationId(r.favorecido))
        const firstFavId = allFavorecidos[0] || ''
        const allShareFavorecido = allFavorecidos.every((fid) => fid === firstFavId)
        const headerFavId = allShareFavorecido ? firstFavId : ''
        setFavorecidoMode(allShareFavorecido ? 'unico' : 'multiplos')

        const cpId = extractRelationId(first.conta_pagamento)
        const confId = extractRelationId(first.conferente_id)

        // 2b. Busca e injeção do Favorecido no combobox caso ele não esteja na lista carregada
        if (headerFavId) {
          pb.collection('fornecedores')
            .getOne(headerFavId, { fields: 'id,nome,cnpj', requestKey: null })
            .then((favRecord) => {
              if (favRecord && isEffectActive && !editFetchCancelledRef.current) {
                const fNome = String(favRecord.nome || '').trim()
                const fCnpj = String(favRecord.cnpj || '').trim()
                if (fNome) {
                  setExtraFavorecidoOption({
                    value: favRecord.id,
                    label: fNome,
                    sublabel: fCnpj || undefined,
                    searchText: `${fNome} ${fCnpj}`.trim(),
                  })
                }
              }
            })
            .catch((favErr) => {
              console.warn(
                '[LancamentoLote] Não foi possível carregar favorecido da edição por ID:',
                favErr,
              )
            })
        }

        // Busca e injeção de Conta de Pagamento se vinculada
        if (cpId) {
          pb.collection('contas_pagamento')
            .getOne(cpId, { fields: 'id,nome,tipo', requestKey: null })
            .then((cpRecord) => {
              if (cpRecord && isEffectActive && !editFetchCancelledRef.current) {
                const cpNome = String(cpRecord.nome || '').trim()
                const cpTipo = String(cpRecord.tipo || '').trim()
                if (cpNome) {
                  setExtraContaPagamentoOption({
                    value: cpRecord.id,
                    label: cpNome,
                    sublabel: cpTipo || undefined,
                    searchText: `${cpNome} ${cpTipo}`.trim(),
                  })
                }
              }
            })
            .catch((cpErr) => {
              console.warn(
                '[LancamentoLote] Não foi possível carregar conta de pagamento por ID:',
                cpErr,
              )
            })
        }

        // Busca e injeção de Conferente se vinculado
        if (confId) {
          pb.collection('conferentes')
            .getOne(confId, { fields: 'id,nome', requestKey: null })
            .then((confRecord) => {
              if (confRecord && isEffectActive && !editFetchCancelledRef.current) {
                const confNome = String(confRecord.nome || '').trim()
                if (confNome) {
                  setExtraConferenteOption({
                    value: confRecord.id,
                    label: confNome,
                    searchText: confNome,
                  })
                }
              }
            })
            .catch((confErr) => {
              console.warn('[LancamentoLote] Não foi possível carregar conferente por ID:', confErr)
            })
        }

        // CHANGE 2: Checar se a importação de XML aconteceu antes de sobrescrever header e lines
        if (!isEffectActive || editFetchCancelledRef.current) return

        const rawRecordNatureza = first.natureza ? String(first.natureza).trim() : ''
        const normRecNat = rawRecordNatureza
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
        const resolvedNatureza: 'Debito' | 'Credito' =
          normRecNat === 'credito'
            ? 'Credito'
            : normRecNat === 'debito'
              ? 'Debito'
              : rawTipo
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .includes('credito')
                ? 'Credito'
                : 'Debito'

        // Resolver Data Vcto (lote) a partir dos registros carregados: menor vencimento válido (ISO)
        const validVencimentos = records
          .map((r) => (r.vencimento ? String(r.vencimento).slice(0, 10).trim() : ''))
          .filter((v) => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v)))
          .sort()
        const earliestVenc = validVencimentos.length > 0 ? validVencimentos[0] : ''
        const earliestVencDisplay = earliestVenc ? isoToBRDate(earliestVenc) : ''

        const headerDataIso = masterRecord?.data
          ? String(masterRecord.data).slice(0, 10)
          : first.data
            ? String(first.data).slice(0, 10)
            : getTodayString()

        const headerVencIso = masterRecord?.vencimento
          ? String(masterRecord.vencimento).slice(0, 10)
          : earliestVenc

        // Retrato do que veio do banco: o cálculo automático do cartão não roda
        // enquanto forma, conta e data continuarem iguais (ver vctoGravadoRef).
        vctoGravadoRef.current = isDuplicating
          ? null
          : { tipo: String(resolvedTipo || ''), conta: String(cpId || ''), data: headerDataIso }
        // FORMA GRAVADA VALE AO REABRIR (Fábio, 16/12/2026). A forma padrão do cadastro
        // do favorecido chegava depois da carga e trocava a forma gravada (lote de
        // cartão do Sr Caixa reabria como Boleto). Forma que veio do registro conta
        // como escolhida: a padrão do favorecido só vale para lançamento novo.
        if (resolvedTipo) userInteractedTipoRef.current = true
        setHeader((prev) => ({
          ...prev,
          favorecido: headerFavId,
          data: headerDataIso,
          documento: first.documento ? String(first.documento) : '',
          filial: filialIdVal,
          natureza: resolvedNatureza,
          tipo: resolvedTipo,
          conta_pagamento: cpId,
          recorrencia: recorrenciaVal,
          num_parcelas: numParcelasStr,
          primeiro_vencimento: primeiroVencStr,
          intervalo_dias: intervaloDiasStr,
          conciliado: isDuplicating ? false : Boolean(first.conciliado),
          nf_assinada: Boolean(first.nf_assinada),
          conferente_id: confId,
          codigo_barras: extractedBarcode,
          transf_mogo: transfMogoVal,
          data_display: isoToBRDateShort(headerDataIso),
          vencimento_lote: headerVencIso || prev.vencimento_lote,
          vencimento_lote_display: headerVencIso
            ? isoToBRDate(headerVencIso)
            : earliestVencDisplay || prev.vencimento_lote_display,
        }))

        // Reconstruct grid lines
        // If "Mais de uma vez", group records by conta (Item) so total is sum of parcelas
        if (!isParcelaRateio && recorrenciaVal === 'Mais de uma vez') {
          // AGRUPAMENTO POR PARCELA (Fábio, 16/11/2026).
          //
          // ANTES agrupava por CONTA e somava todas as parcelas daquela conta:
          // um empréstimo de 48 parcelas x 2 itens (amortização + juros) virava
          // DUAS linhas — amortização R$ 196.265,76 e juros R$ 81.930,24 —
          // escondendo as 48 ocorrências e tornando impossível editar uma só.
          //
          // AGORA usa `parcela_atual`, que já casa os itens da mesma ocorrência:
          // a grade mostra uma linha por ITEM, com a parcela ao lado; o par
          // amortização+juros da parcela 7 fica identificado como parcela 7.
          // E a liquidação, que é por PARCELA, trava os dois juntos.
          // NÃO SOMAR ITENS DIFERENTES NA MESMA LINHA (Fábio, 08/12/2026 — NF 56318).
          //
          // A chave era (parcela + conta). Quando a nota traz VÁRIOS itens que caem
          // na MESMA conta — Casa Flora, 4 vinhos na Transitória a Pagar — os 4
          // colapsavam numa linha por parcela: a grade mostrava Qtd/Peso 2,260 e
          // R$ Unit 500,02 onde o real era 6 un e R$ 45,42, e o item não podia ser
          // editado sozinho.
          //
          // A identidade é (sku | produto | codigo_xml | descricao), nessa ordem, e
          // SÓ entra na chave quando a conta tem mais de uma identidade no lote.
          // Assim o lote legado cd23d290 — sku numa parcela e vazio na outra —
          // continua numa linha só (uma identidade na conta) e não fatia.
          // Conferido nos 67 lotes parcelados ativos: 2 contas separam, 0 casos de
          // identidade repetida na mesma parcela, 0 linhas sem identidade.
          const identidadeDoItem = (r: Record<string, unknown>): string => {
            const skuId = extractRelationId(r.sku)
            if (skuId) return `sku:${skuId}`
            const produtoId = extractRelationId(r.produto)
            if (produtoId) return `prod:${produtoId}`
            const codigoXml = String(r.codigo_xml || '').trim()
            if (codigoXml) return `cod:${codigoXml}`
            const desc = String(r.descricao || '')
              .trim()
              .toLowerCase()
            return desc ? `desc:${desc}` : ''
          }

          const identidadesPorConta = new Map<string, Set<string>>()
          for (const rec of records) {
            const contaDoRec = extractRelationId(rec.conta)
            const ident = identidadeDoItem(rec)
            if (!ident) continue
            if (!identidadesPorConta.has(contaDoRec))
              identidadesPorConta.set(contaDoRec, new Set<string>())
            identidadesPorConta.get(contaDoRec)!.add(ident)
          }

          // AGRUPAMENTO POR ITEM, NÃO POR (ITEM x PARCELA) — 3.1.A (Fábio, 09/12/2026).
          //
          // ANTES a chave era `p{parcela}|{conta}[|{identidade}]`: um lote de 4x
          // com 2 itens abria com 8 linhas, e o dono precisava ler a mesma
          // mercadoria 4 vezes. MEDIDO nos 71 lotes ativos: 806 linhas hoje,
          // 86 agrupando por item. O lote de 48x x 2 itens (Giro Sicredi) sai de
          // 96 linhas para 2.
          //
          // A PARCELA CONTINUA EXISTINDO — só sai da CHAVE. Ela é reconstruída em
          // `dataAgrupamento` (menor parcela do grupo) para a coluna "Parcela" e
          // para a trava por parcela paga, que continuam funcionando.
          //
          // `parcelasDoLote` diz se ESTE lote é parcelado: só então a parcela sai
          // da chave. Compra de 1x mantém o comportamento antigo.
          const parcelasDoLote = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )
          const groupMap = new Map<string, Record<string, unknown>[]>()
          const dataAgrupamento = new Map<string, { parcela: number | null; num: number | null }>()
          for (const rec of records) {
            const parcelaNum =
              typeof rec.parcela_atual === 'number' && rec.parcela_atual > 0
                ? rec.parcela_atual
                : null
            const contaDoRec = extractRelationId(rec.conta)
            const temVariosItens = (identidadesPorConta.get(contaDoRec)?.size || 0) > 1
            const ident = temVariosItens ? identidadeDoItem(rec) : ''
            // chave: conta (+ identidade do item quando a conta abriga mais de um
            // item). SEM a parcela — é isso que colapsa as N ocorrências numa
            // linha só. Sem parcela, cada registro é sua linha.
            const chave = parcelasDoLote
              ? `${contaDoRec}${ident ? `|${ident}` : ''}`
              : `solo|${String(rec.id)}`
            if (!groupMap.has(chave)) {
              groupMap.set(chave, [])
              dataAgrupamento.set(chave, {
                parcela: parcelaNum,
                num: typeof rec.num_parcelas === 'number' ? rec.num_parcelas : null,
              })
            } else if (parcelaNum !== null) {
              // Mantém a MENOR parcela do grupo: é a que a linha representa, e é
              // sobre ela que a trava de liquidação pergunta.
              const atual = dataAgrupamento.get(chave)?.parcela
              if (typeof atual !== 'number' || parcelaNum < atual) {
                const reg = dataAgrupamento.get(chave)!
                dataAgrupamento.set(chave, { ...reg, parcela: parcelaNum })
              }
            }
            groupMap.get(chave)!.push(rec)
          }

          const reconstructedLines: GridLine[] = []
          let ambiguoNoAgrupamento = false
          groupMap.forEach((groupRecords, cId) => {
            const baseRec = groupRecords[0]
            const sumValor = groupRecords.reduce((acc, r) => acc + (Number(r.valor) || 0), 0)
            const roundedTotal = Math.round(sumValor * 100) / 100

            const qtdNum = typeof baseRec.qtd === 'number' ? baseRec.qtd : null
            const rawPesoGravado = typeof baseRec.peso_total === 'number' ? baseRec.peso_total : 0

            // PESO POR PARCELA NA LEITURA (Fábio, 17/11/2026).
            //
            // Nos lançamentos ANTIGOS (`peso_por_parcela` diferente de true) cada
            // parcela carrega o `peso_total` INTEIRO da linha, enquanto o `valor`
            // já é o da parcela. Sem dividir na leitura a tela mostrava
            // Qtd/Peso = 1.000 ao lado de Valor = R$ 1.210 e calculava
            // $ Unit = R$ 1,21 — metade do custo real (R$ 2,42).
            //
            // A divisão é só para EXIBIÇÃO. Ao salvar, o payload grava a parte e
            // marca `peso_por_parcela = true` (ver `payloadsToCreate`).
            // PESO AO AGRUPAR POR ITEM (3.1.A).
            //
            // Aqui a linha passou a valer o ITEM (todas as parcelas juntas), não
            // uma ocorrência. O valor já é a soma do grupo (`roundedTotal`), então
            // o peso tem de ser o do item também.
            //
            // MEDIDO nos 87 grupos dos 71 lotes, comparando com o `valor_peso_kg`
            // gravado (a razão verdadeira do save):
            //   somar o peso das N parcelas ...... 11 de 87  <- peso_por_parcela=true
            //                                                  grava A PARTE em cada
            //                                                  uma, então somar dobra
            //   pegar o MAIOR peso do grupo ...... 73 de 87  <- é este
            // O regime legado (peso_por_parcela=false) repete o total em cada
            // parcela: o maior JÁ É o total do item.
            // No regime novo cada parcela carrega a parte, e somar é o certo —
            // por isso as duas regras convivem, decididas registro a registro.
            const pesosDoGrupo = groupRecords.map((r) =>
              typeof r.peso_total === 'number' ? r.peso_total : Number(r.peso_total) || 0,
            )
            const grupoTemParcela = groupRecords.some((r) => r.peso_por_parcela === true)
            const pesoDoGrupo = parcelasDoLote
              ? grupoTemParcela
                ? Math.round(pesosDoGrupo.reduce((a, b) => a + b, 0) * 100000) / 100000
                : Math.max(...pesosDoGrupo)
              : rawPesoGravado
            // (19/12/2026) Era `parcelasDoLote ? pesoDoGrupo : rawPeso` — lia a si mesma
            // e quebrava a abertura de lote com vários itens SEM parcelas desde 15/12.
            // Sem parcelas, `pesoDoGrupo` já é o peso gravado (rawPesoGravado).
            const rawPeso = pesoDoGrupo

            // Custo por unidade de CONSUMO: aplica o FCCE quando a linha está em
            // unidade diferente do consumo (ver `calculateValorKg`).
            const convRecon = conversaoDaLinha({
              conta: extractRelationId(baseRec.conta),
              unidade_medida: extractRelationId(baseRec.unidade_medida),
            } as GridLine)
            const calcKg = calculateValorKg(
              roundedTotal,
              rawPeso,
              qtdNum ?? 0,
              convRecon.fator,
              convRecon.linhaEhConsumo,
            )
            // VENCIMENTO AO AGRUPAR POR ITEM (3.1.A): `baseRec` é o primeiro
            // registro do grupo, que pode ser a parcela 7. A data da linha tem de
            // ser a da MENOR parcela do grupo (a mesma que a coluna Parcela mostra).
            const recMaisAntiga = parcelasDoLote
              ? groupRecords.reduce((a, b) => {
                  const pa =
                    typeof a.parcela_atual === 'number' && a.parcela_atual > 0
                      ? a.parcela_atual
                      : 9999
                  const pb =
                    typeof b.parcela_atual === 'number' && b.parcela_atual > 0
                      ? b.parcela_atual
                      : 9999
                  return pb < pa ? b : a
                }, baseRec)
              : baseRec
            const vencIso = recMaisAntiga.vencimento
              ? String(recMaisAntiga.vencimento).slice(0, 10)
              : ''
            const lineFavId = extractRelationId(baseRec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''

            reconstructedLines.push({
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              // `cId` é a CHAVE do Map (`p1|<conta>` ou `solo|<id>`), NÃO o id da
              // conta. Usá-la aqui fazia a linha nascer com um valor que não
              // existe no plano: o combo mostrava "Conta selecionada" e o aviso
              // "conta não vinculada ao favorecido" em todas as linhas
              // parceladas (Fábio, 16/11/2026). A conta vem do próprio registro.
              conta: extractRelationId(baseRec.conta),
              // CORREÇÃO 12/11/2026: preservar o item já gravado ao reabrir o registro.
              sku: extractRelationId(baseRec.sku) || undefined,
              produto: extractRelationId(baseRec.produto) || undefined,
              favorecido: restoredFavorecido,
              qtd: qtdNum !== null ? String(qtdNum) : '',
              unidade_medida: extractRelationId(baseRec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(baseRec.tipo_mov || 'Nao Gera XML'),
              destino: String(baseRec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(baseRec.descricao || ''),
              validado: isDuplicating
                ? false
                : isDraftRecord({
                      isDraftEdit: recordIsDraft,
                      records: groupRecords as Array<{
                        origem_importacao?: string | null
                        aguardando_aprovacao?: boolean | null
                      }>,
                      origem_importacao: baseRec.origem_importacao as string | null,
                      aguardando_aprovacao: baseRec.aguardando_aprovacao === true,
                    })
                  ? false
                  : typeof baseRec.validado === 'boolean'
                    ? baseRec.validado
                    : Boolean(baseRec.validado),
              ativo: baseRec.ativo !== false,
              origem_importacao: baseRec.origem_importacao as string | undefined,
              aguardando_aprovacao: baseRec.aguardando_aprovacao === true,
              // Índice de casamento da ocorrência + trava do par liquidado.
              parcelaAtual: dataAgrupamento.get(cId)?.parcela ?? null,
              numParcelas: dataAgrupamento.get(cId)?.num ?? null,
              registroId: String(baseRec.id || '') || null,
              registrosPorParcela: (() => {
                const mapa: Record<number, string> = {}
                for (const r of groupRecords) {
                  const p =
                    typeof r.parcela_atual === 'number' && r.parcela_atual > 0 ? r.parcela_atual : 1
                  if (mapa[p]) ambiguoNoAgrupamento = true
                  else mapa[p] = String(r.id)
                }
                return mapa
              })(),
              parcelaLiquidada: groupRecords.some((r) => Boolean(r.liquidado)),
            })
          })

          mapaRegistrosAmbiguoRef.current = ambiguoNoAgrupamento
          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines.length > 0 ? reconstructedLines : [createEmptyGridLine()])
          }
        } else {
          // "Nao se repete" or "Sempre": cada registro = uma linha.
          // Também cai aqui o "Mais de uma vez" quando o grid representa o lote
          // inteiro (ver o ramo de agrupamento por CONTA mais abaixo).
          const reconstructedLines: GridLine[] = records.map((rec) => {
            const v = Number(rec.valor) || 0
            const roundedTotal = Math.round(v * 100) / 100
            const rawPeso = typeof rec.peso_total === 'number' ? rec.peso_total : 0
            const qtdNum = typeof rec.qtd === 'number' ? rec.qtd : null
            const calcKg = calculateValorKg(roundedTotal, rawPeso, qtdNum ?? 0)
            // (Fábio, 15/12/2026) A LINHA NÃO HERDA A DATA DO REGISTRO.
            //
            // ANTES: sem `vencimento`, a linha nascia com `rec.data` — a
            // COMPETÊNCIA — e passava a carregar uma data que ninguém digitou no
            // campo Vcto. Como o save do rascunho dá precedência ao vencimento da
            // LINHA, esse valor fabricado vencia o Vcto do cabeçalho: a data que o
            // dono acabou de digitar era descartada e a antiga voltava na lista.
            // Vazio é vazio: sem vencimento no registro, a linha fica sem data.
            const vencIso = rec.vencimento ? String(rec.vencimento).slice(0, 10) : ''
            const lineFavId = extractRelationId(rec.favorecido)
            const restoredFavorecido =
              lineFavId && (!headerFavId || lineFavId !== headerFavId) ? lineFavId : ''

            return {
              id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()),
              conta: extractRelationId(rec.conta),
              // CORREÇÃO 12/11/2026: preservar o item já gravado ao reabrir o registro.
              // Sem isto, salvar de novo apagaria o vínculo que existia.
              sku: extractRelationId(rec.sku) || undefined,
              produto: extractRelationId(rec.produto) || undefined,
              favorecido: restoredFavorecido,
              qtd: typeof rec.qtd === 'number' ? String(rec.qtd) : '',
              unidade_medida: extractRelationId(rec.unidade_medida),
              peso_total: rawPeso > 0 ? formatWeightBR(rawPeso) : '',
              peso_total_num: rawPeso,
              valor_total: roundedTotal > 0 ? formatCurrencyBR(roundedTotal) : '',
              valor_total_num: roundedTotal,
              valor_peso_kg_num: calcKg,
              valor_peso_kg_gravado:
                typeof rec.valor_peso_kg === 'number'
                  ? rec.valor_peso_kg
                  : Number(rec.valor_peso_kg) || undefined,
              vencimento: vencIso,
              vencimento_display: isoToBRDate(vencIso),
              vencimento_auto: false,
              manualEdited: Boolean(vencIso),
              tipo_mov: String(rec.tipo_mov || 'Nao Gera XML'),
              destino: String(rec.destino || resolvedFilialRecord?.nome || ''),
              descricao: String(rec.descricao || ''),
              validado: isDuplicating
                ? false
                : isDraftRecord({
                      isDraftEdit: recordIsDraft,
                      origem_importacao: rec.origem_importacao as string | null,
                      aguardando_aprovacao: rec.aguardando_aprovacao === true,
                      validado: rec.validado === true,
                    })
                  ? false
                  : typeof rec.validado === 'boolean'
                    ? rec.validado
                    : Boolean(rec.validado),
              ativo: rec.ativo !== false,
              origem_importacao: rec.origem_importacao as string | undefined,
              aguardando_aprovacao: rec.aguardando_aprovacao === true,
              registrosPorParcela: {
                [typeof rec.parcela_atual === 'number' && rec.parcela_atual > 0
                  ? rec.parcela_atual
                  : 1]: String(rec.id),
              },
            }
          })
          // Lote parcelado aberto registro a registro: cada linha é UMA parcela, mas o
          // salvamento gera todas as parcelas por linha — a ligação não é 1:1. Caminho antigo.
          mapaRegistrosAmbiguoRef.current = records.some(
            (r) => typeof r.parcela_atual === 'number' && r.parcela_atual > 0,
          )

          // Preserva todas as linhas reconstruídas em edição de rascunho com múltiplos itens
          // Mostra todos os itens na grade sem colapsar para uma única linha
          if (!editFetchCancelledRef.current) {
            setLines(reconstructedLines.length > 0 ? reconstructedLines : [createEmptyGridLine()])
          }
        }

        // Sucesso completo: marca registro como totalmente carregado
        if (isEffectActive && !editFetchCancelledRef.current) {
          fullyLoadedIdRef.current = cleanId
        }
      } catch (err) {
        if (isEffectActive && !editFetchCancelledRef.current) {
          console.error('Erro ao buscar lote para edição/duplicação:', err)
          // Guard 2: Exibir toast com ação Recarregar pontual, sem retry automático
          toast({
            variant: 'destructive',
            title: 'Não foi possível carregar o lançamento',
            action: (
              <ToastAction
                altText="Recarregar"
                onClick={() => {
                  inFlightIdRef.current = null
                  fullyLoadedIdRef.current = null
                  setLoadingEditData(true)
                  fetchEditLote()
                }}
              >
                Recarregar
              </ToastAction>
            ),
          })
        }
      } finally {
        // Guard 1 & 2: Libera flag in-flight sempre e desliga loading incondicionalmente
        inFlightIdRef.current = null
        setLoadingEditData(false)
      }
    }

    fetchEditLote()

    return () => {
      isEffectActive = false
    }
  }, [
    open,
    editLoteId,
    duplicateLoteId,
    editSeriesId,
    editSeriesFrom,
    loadOptions,
    defaultTipoLancamento,
    defaultFavorecidoId,
    defaultPlanoContaId,
    defaultDescricao,
    defaultValor,
    defaultVencimento,
  ])
}
