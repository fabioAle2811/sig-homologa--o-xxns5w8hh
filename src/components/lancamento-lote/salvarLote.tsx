// salvarLote — gravação do lançamento em lote: handleSave (valida, monta os payloads e
// decide o caminho: criação, edição, rateio, série) e commitPayloads (grava em sequência com
// rollback e trata os registros antigos na edição). Onda 3c-3, 18/12/2026: extraído de
// src/components/LancamentoLote.tsx SEM mudança de comportamento — os corpos são os originais;
// continuam funções comuns recriadas a cada renderização, agora dentro de montarSalvarLote.
import type { ComboboxOption, GridLine, HeaderState } from './tipos'
import { type NFeImportResult, TAX_GUIDE_FAVORECIDO_MAP } from './useAplicarXml'
import {
  applyBarcodeToDescricao,
  calculateValorKg,
  extractRelationId,
  isDraftRecord,
  isoToBRDate,
  parseWeightBR,
  montarTabelaItensParcelas,
  alteracoesLiberadasEmPago,
  CAMPOS_LIBERADOS_EM_PAGO,
} from './utilitarios'
import { ToastAction } from '@/components/ui/toast'
import { toast } from '@/hooks/use-toast'
import { calculateInstallmentCascade } from '@/lib/cartao-vencimento'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import { conferirPayloadsContraGrade, mensagemDivergenciaParcelas } from '@/lib/parcelamento-guard'
import pb from '@/lib/pocketbase/client'
import {
  type PossibleDuplicateMatch,
  type PossibleDuplicatePayload,
  findPossibleDuplicates,
  invalidateSummaryCache,
  salvarLoteAtomico,
} from '@/services/lancamentos'
import {
  type FilialRateio,
  criarLancamentoRateio,
  validarPercentuaisRateio as validarSomaPercentuais,
} from '@/services/lancamentosRateio'
import type {
  LancamentoCreate,
  LancamentoFiliais,
  LancamentoUpdate,
  TipoLancamento,
} from '@/types/lancamentos'
import React from 'react'
import type { Lancamento } from '@/types/lancamentos'

export interface SalvarLoteParams {
  batchTotal: number
  chaveAcessoLote: string
  combinedFavorecidosOptions: ComboboxOption[]
  commitCreatedIdsRef: React.RefObject<string[]>
  createLancamentoMutateAsync: (data: LancamentoCreate) => Promise<Lancamento>
  currentLoteIdRef: React.RefObject<string>
  dataVctoLoteRef: React.RefObject<HTMLInputElement>
  deleteLancamentoMutateAsync: (id: string) => Promise<void>
  draftOrigemImportacaoRef: React.RefObject<string>
  duplicateLoteId: string
  editSeriesId: string
  editableParcelas: {
    id?: string
    numero: number
    vencimento: string
    data_competencia: string
    valor: number
    edited?: boolean
  }[]
  existingRateioMasterRecordRef: React.RefObject<Record<string, unknown>>
  existingRecordIdsRef: React.RefObject<string[]>
  existingRecordsMapRef: React.RefObject<Map<string, { conta: string }>>
  existingRecorrenciaIdRef: React.RefObject<string>
  favorecidoMode: 'unico' | 'multiplos'
  focusField: (el: HTMLElement) => boolean
  header: HeaderState
  importedEnvelopeRef: React.RefObject<NFeImportResult>
  isCreationFlow: boolean
  isDraftEdit: boolean
  isLockedRateio: boolean
  isRateioParcelaEdit: boolean
  isVendasLote: boolean
  knownFavorecidosRef: React.RefObject<Map<string, ComboboxOption>>
  lines: GridLine[]
  loteNaturezaMistaRef: React.RefObject<boolean>
  manuallyEditedParcelas: Set<number>
  mapaRegistrosAmbiguoRef: React.RefObject<boolean>
  onClose: () => void
  onSavedCompromisso: () => void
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
  pendingPayloadsToSaveRef: React.RefObject<LancamentoCreate[]>
  planoContasOptions: ComboboxOption[]
  printFile: File
  rateioAtivo: boolean
  rateioPercentuais: Record<string, number>
  rawContasPagamento: {
    id: string
    nome: string
    tipo: string
    dia_vencimento?: number
    dia_fechamento?: number
    filiais?: string[]
  }[]
  rawFiliais: { id: string; nome: string; conta_padrao?: string; cor_identificacao?: string }[]
  resolveFilialIdFromLabel: (label: string) => string
  seriesLineIdsMapRef: React.RefObject<Map<string, string>>
  setDuplicateMatches: React.Dispatch<React.SetStateAction<PossibleDuplicateMatch[]>>
  setDuplicateTotalCount: React.Dispatch<React.SetStateAction<number>>
  setHeaderErrors: React.Dispatch<React.SetStateAction<Record<string, string>>>
  setIsSaving: React.Dispatch<React.SetStateAction<boolean>>
  setLineErrors: React.Dispatch<React.SetStateAction<Record<string, Record<string, string>>>>
  setNfeShockMatch: React.Dispatch<
    React.SetStateAction<{
      documento: string
      favorecidoNome: string
      valor: number
      parcela: string
      data: string
    }>
  >
  setRateioAtivo: React.Dispatch<React.SetStateAction<boolean>>
  setRateioPercentuais: React.Dispatch<React.SetStateAction<Record<string, number>>>
  setShowDuplicatesDialog: React.Dispatch<React.SetStateAction<boolean>>
  setShowNfeShockDialog: React.Dispatch<React.SetStateAction<boolean>>
  unidadesMedidaOptions: ComboboxOption[]
  updateLancamentoMutate: (id: string, data: Partial<LancamentoCreate>) => Promise<Lancamento>
  userEditedVctoLoteRef: React.RefObject<boolean>
}

export function montarSalvarLote({
  batchTotal,
  chaveAcessoLote,
  combinedFavorecidosOptions,
  commitCreatedIdsRef,
  createLancamentoMutateAsync,
  currentLoteIdRef,
  dataVctoLoteRef,
  deleteLancamentoMutateAsync,
  draftOrigemImportacaoRef,
  duplicateLoteId,
  editSeriesId,
  editableParcelas,
  existingRateioMasterRecordRef,
  existingRecordIdsRef,
  existingRecordsMapRef,
  existingRecorrenciaIdRef,
  favorecidoMode,
  focusField,
  header,
  importedEnvelopeRef,
  isCreationFlow,
  isDraftEdit,
  isLockedRateio,
  isRateioParcelaEdit,
  isVendasLote,
  knownFavorecidosRef,
  lines,
  loteNaturezaMistaRef,
  manuallyEditedParcelas,
  mapaRegistrosAmbiguoRef,
  onClose,
  onSavedCompromisso,
  originalFavorecidoByRecordIdRef,
  originalRecordsMapRef,
  pendingPayloadsToSaveRef,
  planoContasOptions,
  printFile,
  rateioAtivo,
  rateioPercentuais,
  rawContasPagamento,
  rawFiliais,
  resolveFilialIdFromLabel,
  seriesLineIdsMapRef,
  setDuplicateMatches,
  setDuplicateTotalCount,
  setHeaderErrors,
  setIsSaving,
  setLineErrors,
  setNfeShockMatch,
  setRateioAtivo,
  setRateioPercentuais,
  setShowDuplicatesDialog,
  setShowNfeShockDialog,
  unidadesMedidaOptions,
  updateLancamentoMutate,
  userEditedVctoLoteRef,
}: SalvarLoteParams) {
  const handleSave = async () => {
    // FASE 1 (Fábio, 16/11/2026) — a "bizarrice do print 2" não pode acontecer jamais.
    // Um lote que mistura CRÉDITO e DÉBITO não pode ser salvo: o form abriria um
    // cabeçalho de Natureza com itens da outra, e o save recriaria tudo com
    // `lote_id = null`, apagando os originais e triplicando a receita.
    if (loteNaturezaMistaRef.current) {
      toast({
        variant: 'destructive',
        title: 'Lote com naturezas opostas (Crédito e Débito)',
        description:
          'Este lote reúne um crédito e um débito no mesmo movimento, o que conflita com a Natureza do lançamento. A edição em lote está bloqueada para não corromper os registros. Corrija o lote antes de salvar.',
      })
      return
    }
    // Ramo de Rateio ANTES do fluxo tradicional de criação (apenas em modo de criação!)
    if (isCreationFlow && rateioAtivo) {
      // TRAVA (Fábio, 14/11/2026): rateio + parcelamento não se combinam.
      // A rota /backend/v1/lancamentos/rateio não tem num_parcelas,
      // parcela_atual nem recorrencia — o rateio grava UM lançamento por
      // FILIAL, sem parcelas. Sem esta trava, o número de parcelas era
      // descartado em silêncio (1 item, 12x, 50/50 -> 2 lançamentos de uma vez).
      if (header.recorrencia === 'Mais de uma vez') {
        toast({
          variant: 'destructive',
          title: 'Rateio com parcelamento não é permitido',
          description:
            'O rateio grava um lançamento por filial, sem parcelas. Desative o rateio para parcelar, ou desative o parcelamento para ratear.',
        })
        return
      }
      const contaRateio = lines[0]?.conta || ''
      // Envia apenas filiais com percentual positivo (> 0), eliminando filiais com 0%
      const parcelasRateioList = Object.entries(rateioPercentuais)
        .map(([filial, percentual]) => ({
          filial: filial as FilialRateio,
          percentual: Number(percentual) || 0,
        }))
        .filter((item) => item.percentual > 0)

      const erroValidacao = validarSomaPercentuais(parcelasRateioList)
      if (erroValidacao) {
        toast({
          variant: 'destructive',
          title: 'Percentual inválido',
          description: 'A soma dos percentuais deve ser exatamente 100',
        })
        return
      }

      if (parcelasRateioList.length < 2) {
        toast({
          variant: 'destructive',
          title: 'Rateio inválido',
          description: 'O rateio deve conter no mínimo duas filiais com percentual maior que zero.',
        })
        return
      }

      const isTransferenciaPgtoRateio =
        String(header.tipo || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
      if (header.conta_pagamento && !isTransferenciaPgtoRateio) {
        const contaRateioPgto = rawContasPagamento.find((c) => c.id === header.conta_pagamento)

        // PASSO 4: Separar as duas causas de falha na checagem da conta de pagamento:
        // Causa 1: rótulo do rateio não resolve para nenhuma filial
        const rotulosSemFilial: string[] = []
        // Causa 2: rótulo resolve mas a conta não inclui a filial
        const filiaisIncompativeisConta: string[] = []

        for (const p of parcelasRateioList) {
          const filialId = resolveFilialIdFromLabel(p.filial)
          if (!filialId) {
            rotulosSemFilial.push(p.filial)
          } else {
            const ok =
              contaRateioPgto &&
              Array.isArray(contaRateioPgto.filiais) &&
              contaRateioPgto.filiais.includes(filialId)
            if (!ok) {
              filiaisIncompativeisConta.push(p.filial)
            }
          }
        }

        if (rotulosSemFilial.length > 0) {
          const rotulosStr = rotulosSemFilial.join(', ')
          const msgNaoMapeado =
            rotulosSemFilial.length === 1
              ? `O rótulo do rateio ${rotulosStr} não está vinculado a nenhuma filial e precisa ser mapeado.`
              : `Os rótulos do rateio ${rotulosStr} não estão vinculados a nenhuma filial e precisam ser mapeados.`
          toast({
            variant: 'destructive',
            title: msgNaoMapeado,
          })
          setIsSaving(false)
          return
        }

        if (filiaisIncompativeisConta.length > 0) {
          const nomeConta = contaRateioPgto?.nome ? ` ${contaRateioPgto.nome}` : ''
          toast({
            variant: 'destructive',
            title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filiaisIncompativeisConta.join(', ')}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
          })
          setIsSaving(false)
          return
        }
      }

      const hErrsRateio: Record<string, string> = {}
      const firstLineFav = (lines[0]?.favorecido || '').trim()
      const resolvedFavRateio = firstLineFav || (header.favorecido || '').trim()
      if (!resolvedFavRateio) {
        hErrsRateio.favorecido = 'Favorecido é obrigatório'
      }
      if (!header.data.trim()) {
        hErrsRateio.data = 'Data é obrigatória'
      }
      if (!header.tipo.trim()) {
        hErrsRateio.tipo = 'Tipo é obrigatório'
      }
      if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
        hErrsRateio.vencimento_lote = 'Data de vencimento é obrigatória'
      }
      if (!contaRateio.trim()) {
        hErrsRateio.conta = 'Selecione o Item'
      }

      if (Object.keys(hErrsRateio).length > 0) {
        setHeaderErrors((prev) => ({ ...prev, ...hErrsRateio }))
        if (hErrsRateio.vencimento_lote) {
          toast({
            variant: 'destructive',
            title: 'Data de vencimento é obrigatória',
          })
          focusField(dataVctoLoteRef.current)
        } else {
          toast({
            variant: 'destructive',
            title: 'Campos inválidos',
            description: 'Por favor, corrija os erros destacados antes de salvar.',
          })
        }
        return
      }

      const qtdStrRateio = String(lines[0]?.qtd ?? '').trim()
      const qtdNumRateio = qtdStrRateio !== '' ? parseFloat(qtdStrRateio.replace(',', '.')) : null
      const rawPesoRateio = lines[0]?.peso_total_num || 0
      const pesoTotalRateio =
        rawPesoRateio > 0
          ? rawPesoRateio
          : lines[0]?.peso_total && lines[0].peso_total.trim() !== ''
            ? (parseWeightBR(lines[0].peso_total) ??
              parseFloat(lines[0].peso_total.replace(',', '.')))
            : null

      const lineTotalNumRateio = Number(batchTotal) || lines[0]?.valor_total_num || 0
      const calculatedKgRateio = calculateValorKg(
        lineTotalNumRateio,
        pesoTotalRateio ?? 0,
        qtdNumRateio !== null && !isNaN(qtdNumRateio) ? qtdNumRateio : 0,
      )

      setIsSaving(true)
      try {
        let hasUnresolvedDestinoWarning = false
        const responseRateio = await criarLancamentoRateio(
          {
            conta: contaRateio,
            valorTotal: Number(batchTotal) || 0,
            data: header.data || '',
            descricao: lines[0]?.descricao || '',
            natureza: header.natureza,
            favorecido: resolvedFavRateio,
            formaPgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            vencimento:
              header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : undefined,
            documento: header.documento.trim() ? header.documento.trim() : undefined,
            unidadeMedida: lines[0]?.unidade_medida?.trim()
              ? lines[0].unidade_medida.trim()
              : undefined,
            qtd: qtdNumRateio !== null && !isNaN(qtdNumRateio) ? qtdNumRateio : null,
            pesoTotal: pesoTotalRateio !== null && !isNaN(pesoTotalRateio) ? pesoTotalRateio : null,
            valorUnit: calculatedKgRateio > 0 ? calculatedKgRateio : null,
            valorPesoKg: calculatedKgRateio > 0 ? calculatedKgRateio : null,
            contaPagamento: header.conta_pagamento?.trim()
              ? header.conta_pagamento.trim()
              : undefined,
            observacao: undefined,
            parcelas: parcelasRateioList,
          },
          () => {
            hasUnresolvedDestinoWarning = true
          },
        )

        if (hasUnresolvedDestinoWarning) {
          toast({
            variant: 'destructive',
            title: 'Atenção na resolução de filial',
            description:
              'Filial não resolvida para o destino selecionado — o registro precisará de revisão.',
          })
        }

        const count = responseRateio.parcelas?.length ?? parcelasRateioList.length

        toast({
          title: 'Sucesso',
          description: `Lançamento rateado criado em ${count} filiais`,
        })

        // Limpar o formulário e fechar o modal exatamente como o caminho de sucesso atual
        setRateioAtivo(false)
        setRateioPercentuais({})
        onClose()
        return
      } catch (rateioErr: any) {
        console.error('[LancamentoLote] Erro ao criar rateio:', rateioErr)
        const errMsg =
          rateioErr?.response?.message ||
          rateioErr?.data?.message ||
          rateioErr?.message ||
          'Não foi possível salvar o lançamento rateado.'
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar rateio',
          description: errMsg,
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => void handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
        return
      } finally {
        setIsSaving(false)
      }
    }

    // TRAVA DO RATEIO (Fábio, 16/11/2026): lote rateado não se edita.
    // Sem esta trava, o `handleSave` comum recria os filhos sem
    // `origem_rateio` e o mestre fica com o total — o valor dobra.
    if (isLockedRateio) {
      toast({
        variant: 'destructive',
        title: 'Lançamento rateado não pode ser editado',
        description:
          'Este é um rateio entre filiais. Para alterar, exclua o lançamento e crie o rateio novamente.',
      })
      return
    }

    // 1. Validation
    const hErrs: Record<string, string> = {}
    const hasLineWithoutFavorecido = lines.some((l) => !(l.favorecido && l.favorecido.trim()))
    // Lotes de vendas (liq-recebiveis-/dre-vendas-/ifood-/banco-vendas-) não exigem Favorecido
    if (!isVendasLote && hasLineWithoutFavorecido && !header.favorecido.trim()) {
      hErrs.favorecido = 'Favorecido é obrigatório'
    }
    if (!header.data.trim()) {
      hErrs.data = 'Data é obrigatória'
    }
    if (!header.filial.trim()) {
      hErrs.filial = 'Selecione a filial'
    }
    if (!header.tipo.trim()) {
      hErrs.tipo = 'Tipo é obrigatório'
    }
    if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
      hErrs.vencimento_lote = 'Data de vencimento é obrigatória'
    }

    if (header.recorrencia === 'Mais de uma vez') {
      const p = parseInt(header.num_parcelas, 10)
      if (isNaN(p) || p < 2 || p > 60) {
        hErrs.num_parcelas = 'Informe de 2 a 60 parcelas'
      }
      if (!header.primeiro_vencimento.trim()) {
        hErrs.primeiro_vencimento = '1º vencimento é obrigatório'
      }
      const inter = parseInt(header.intervalo_dias, 10)
      if (isNaN(inter) || inter < 1) {
        hErrs.intervalo_dias = 'Mínimo de 1 dia'
      }
    }

    const lErrs: Record<string, Record<string, string>> = {}
    let hasLineError = false

    lines.forEach((line) => {
      const errs: Record<string, string> = {}
      if (!line.conta.trim()) {
        errs.conta = 'Selecione o Item'
        hasLineError = true
      }
      if (!line.valor_total_num || line.valor_total_num <= 0) {
        errs.valor_total = 'Informe o $ Total pago'
        hasLineError = true
      }
      if (Object.keys(errs).length > 0) {
        lErrs[line.id] = errs
      }
    })

    setHeaderErrors(hErrs)
    setLineErrors(lErrs)

    if (Object.keys(hErrs).length > 0 || hasLineError) {
      if (hErrs.vencimento_lote) {
        toast({
          variant: 'destructive',
          title: 'Data de vencimento é obrigatória',
        })
        focusField(dataVctoLoteRef.current)
      } else {
        toast({
          variant: 'destructive',
          title: 'Campos inválidos',
          description: 'Por favor, corrija os erros destacados antes de salvar.',
        })
      }
      return
    }

    setIsSaving(true)

    const isLoteDraft = isDraftRecord({
      isDraftEdit,
      draftOrigemImportacao: draftOrigemImportacaoRef.current,
      origem_importacao:
        (lines[0]?.origem_importacao as string | undefined) || draftOrigemImportacaoRef.current,
      aguardando_aprovacao: lines.some((l) => l.aguardando_aprovacao === true),
      lines,
    })

    // FLUXO DE EDIÇÃO DE SÉRIE ("Sempre"): Atualizar sequencialmente cada registro carregado
    if (editSeriesId) {
      try {
        const selectedFilialRaw = String(header.filial || '').trim()
        // Filial sempre pelo id do cadastro (Hades 14/12/2026): sem filial resolvida, recusa.
        // Nunca cair numa filial padrão nem deduzir por trecho de nome.
        const resolvedFilialIdSeries = resolveFilialIdFromLabel(selectedFilialRaw)
        if (!resolvedFilialIdSeries) {
          toast({
            variant: 'destructive',
            title: 'Escolha a filial do lançamento antes de salvar.',
          })
          setIsSaving(false)
          return
        }
        // `destino` é um select legado (Santo Disco | Spazio | BSide); fora desses, fica vazio.
        const normalizedFilial: LancamentoFiliais | '' = selectedFilialRaw.includes('Spazio')
          ? 'Spazio'
          : selectedFilialRaw.includes('BSide')
            ? 'BSide'
            : selectedFilialRaw.includes('Santo Disco')
              ? 'Santo Disco'
              : ''

        const isTransferenciaPgtoSeries =
          String(header.tipo || '')
            .trim()
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
        const contaSeriesPgto = header.conta_pagamento
          ? rawContasPagamento.find((c) => c.id === header.conta_pagamento)
          : null

        // PASSO 5: Validação da conta e filial com separação das duas causas
        if (header.conta_pagamento && !isTransferenciaPgtoSeries) {
          if (!resolvedFilialIdSeries) {
            const rotuloIdentificado = selectedFilialRaw || normalizedFilial
            toast({
              variant: 'destructive',
              title: `O rótulo do rateio ${rotuloIdentificado} não está vinculado a nenhuma filial e precisa ser mapeado.`,
            })
            setIsSaving(false)
            return
          }

          const contaIncompativel = !(
            contaSeriesPgto &&
            Array.isArray(contaSeriesPgto.filiais) &&
            contaSeriesPgto.filiais.includes(resolvedFilialIdSeries)
          )
          if (contaIncompativel) {
            const nomeConta = contaSeriesPgto?.nome ? ` ${contaSeriesPgto.nome}` : ''
            const filialNome =
              rawFiliais.find((f) => f.id === resolvedFilialIdSeries)?.nome ||
              selectedFilialRaw ||
              'selecionada'
            toast({
              variant: 'destructive',
              title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filialNome}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
            })
            setIsSaving(false)
            return
          }
        }

        if (!resolvedFilialIdSeries) {
          toast({
            variant: 'destructive',
            title:
              'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
          })
          setIsSaving(false)
          return
        }

        const validUnidadeMedidaIds = new Set(
          unidadesMedidaOptions.map((u) => u.value).filter(Boolean),
        )

        const savedNatureza: 'Debito' | 'Credito' =
          header.natureza === 'Credito' ? 'Credito' : 'Debito'
        const mappedTipo: TipoLancamento = savedNatureza

        // OCORRÊNCIA PAGA OU CONCILIADA NÃO SE REENVIA (Fábio, 19/12/2026) — mesma regra do
        // lote (gravação atômica). Antes, salvar a série regravava TODAS as ocorrências com o
        // cabeçalho: forma, conta de pagamento, favorecido, filial e até `conciliado` (vindo
        // da ocorrência clicada) — conciliava as futuras ou desconciliava as pagas.
        // Quem decide o que está pago é o banco, agora, não o estado da abertura.
        const idsDaSerie = lines
          .map((l) => seriesLineIdsMapRef.current.get(l.id))
          .filter((id): id is string => Boolean(id))
        const travadasSerie = new Map<string, Record<string, unknown>>()
        if (idsDaSerie.length > 0) {
          const filtroSerie = idsDaSerie.map((id) => `id = "${id.replace(/"/g, '')}"`).join(' || ')
          const atuaisSerie = await pb.collection('lancamentos').getFullList({
            filter: filtroSerie,
            fields: 'id,liquidado,conciliado,descricao,conta,vencimento',
            requestKey: null,
          })
          for (const r of atuaisSerie) {
            if (r.liquidado === true || r.conciliado === true) {
              travadasSerie.set(String(r.id), r as unknown as Record<string, unknown>)
            }
          }
        }
        // Na ocorrência paga valem só os campos liberados que são DA LINHA (19/12/2026):
        // Histórico e Conta (e Vencimento no lote de vendas). Nº NF, NF Assinada, Conferente
        // e Competência na série vêm do cabeçalho, carregado da ocorrência clicada; gravá-los
        // nas pagas copiaria o valor de uma ocorrência para as outras.
        const camposLiberadosSerie = isVendasLote
          ? ['descricao', 'conta', 'vencimento']
          : ['descricao', 'conta']
        let mantidasSerie = 0
        let ajustadasSerie = 0

        for (const line of lines) {
          const targetRecordId = seriesLineIdsMapRef.current.get(line.id)
          if (!targetRecordId) {
            console.warn('[LancamentoLote] Registro da série não encontrado para a linha:', line.id)
            continue
          }
          const atualTravada = travadasSerie.get(targetRecordId)

          const desc = line.descricao.trim()
          const finalDesc = applyBarcodeToDescricao(desc, header.codigo_barras)

          const qtdStr = String(line.qtd ?? '').trim()
          const qtdNum = qtdStr !== '' ? parseFloat(qtdStr.replace(',', '.')) : null
          const pesoTotalNum =
            line.peso_total_num > 0
              ? line.peso_total_num
              : line.peso_total.trim() !== ''
                ? (parseWeightBR(line.peso_total) ?? parseFloat(line.peso_total.replace(',', '.')))
                : null

          const lineTotalNum = line.valor_total_num || 0
          const calculatedKg = calculateValorKg(
            lineTotalNum,
            pesoTotalNum ?? 0,
            qtdNum !== null && !isNaN(qtdNum) ? qtdNum : 0,
          )
          const valorUnitNum = calculatedKg > 0 ? calculatedKg : null
          const valorPesoKgNum = calculatedKg > 0 ? calculatedKg : null

          const rawLineUnidade = line.unidade_medida.trim()
          const resolvedUnidadeMedida =
            rawLineUnidade && validUnidadeMedidaIds.has(rawLineUnidade) ? rawLineUnidade : null

          const lineFavorecidoTrimmed = (line.favorecido || '').trim()
          const resolvedFavorecido = isVendasLote
            ? originalFavorecidoByRecordIdRef.current.get(targetRecordId) || null
            : lineFavorecidoTrimmed
              ? lineFavorecidoTrimmed
              : header.favorecido.trim()
                ? header.favorecido.trim()
                : null

          // Vencimento individual da ocorrência da série (ou do header se preenchido)
          const lineVenc =
            line.vencimento && line.vencimento.trim() !== ''
              ? line.vencimento.slice(0, 10)
              : header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : null

          const isImportacaoNfeDraft = isLoteDraft

          const resolvedValidado = isImportacaoNfeDraft ? false : (line.validado ?? false)

          // Regra 3: Edição de série do "Sempre": data_competencia = Data do Cabeçalho; nunca vencimento
          const seriesHeaderData =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const resolvedSeriesCompetencia = seriesHeaderData || null

          const updatePayload: Partial<LancamentoUpdate> = {
            conta: line.conta,
            data: header.data,
            descricao: finalDesc,
            documento: header.documento.trim() ? header.documento.trim() : undefined,
            filial: resolvedFilialIdSeries,
            tipo: mappedTipo,
            natureza: savedNatureza,
            tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            favorecido: resolvedFavorecido,
            conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
            unidade_medida: resolvedUnidadeMedida,
            qtd: qtdNum !== null && !isNaN(qtdNum) ? qtdNum : null,
            peso_total: pesoTotalNum !== null && !isNaN(pesoTotalNum) ? pesoTotalNum : null,
            valor: lineTotalNum,
            valor_unit: valorUnitNum,
            valor_peso_kg: valorPesoKgNum,
            vencimento: lineVenc,
            data_competencia: resolvedSeriesCompetencia,
            destino: normalizedFilial,
            tipo_mov: line.tipo_mov.trim() ? line.tipo_mov.trim() : 'Nao Gera XML',
            aponta_folha: line.aponta_folha === true,
            // Só chega aqui ocorrência livre; o cabeçalho vem marcado só se todas estavam
            // conciliadas (19/12/2026), então desmarcado não altera nada.
            conciliado: header.conciliado,
            nf_assinada: header.nf_assinada,
            conferente_id:
              header.nf_assinada && header.conferente_id.trim()
                ? header.conferente_id.trim()
                : null,
            transf_mogo: header.transf_mogo,
            ativo: line.ativo !== false,
            validado: resolvedValidado,
            editado: true,
            ...(isImportacaoNfeDraft
              ? {
                  aguardando_aprovacao: true,
                  origem_importacao:
                    line.origem_importacao ||
                    draftOrigemImportacaoRef.current ||
                    'importacao-automatica-nfe',
                  validado: false,
                }
              : {}),
          }

          if (atualTravada) {
            const liberadas = alteracoesLiberadasEmPago(
              updatePayload as Record<string, unknown>,
              atualTravada,
              camposLiberadosSerie,
            )
            if (!liberadas) {
              mantidasSerie++
              continue
            }
            ajustadasSerie++
            await updateLancamentoMutate(targetRecordId, {
              ...liberadas,
              editado: true,
            } as LancamentoUpdate)
            continue
          }

          await updateLancamentoMutate(targetRecordId, updatePayload as LancamentoUpdate)
        }

        const avisosSerie = [
          ajustadasSerie > 0
            ? `${ajustadasSerie} ${ajustadasSerie === 1 ? 'ocorrência paga ou conciliada teve' : 'ocorrências pagas ou conciliadas tiveram'} só Histórico e Conta gravados.`
            : '',
          mantidasSerie > 0
            ? `${mantidasSerie} ${mantidasSerie === 1 ? 'ocorrência paga ou conciliada foi mantida' : 'ocorrências pagas ou conciliadas foram mantidas'} sem alteração.`
            : '',
        ].filter(Boolean)

        toast({
          title: 'Série atualizada',
          description:
            avisosSerie.length > 0
              ? `Série atualizada. ${avisosSerie.join(' ')}`
              : 'Série atualizada com sucesso',
        })

        onClose()
        return
      } catch (seriesSaveErr) {
        console.error('[LancamentoLote] Erro ao salvar série:', seriesSaveErr)
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar série',
          description: 'Não foi possível salvar a série',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
        return
      } finally {
        setIsSaving(false)
      }
    }

    try {
      const isMultiFavorecido =
        isCreationFlow &&
        (favorecidoMode === 'multiplos' ||
          (lines.length > 1 &&
            new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size > 1))

      const existingRecId = existingRateioMasterRecordRef.current?.recorrencia_id
        ? String(existingRateioMasterRecordRef.current.recorrencia_id).trim()
        : existingRecorrenciaIdRef.current || null

      const sharedRecorrenciaId =
        header.recorrencia !== 'Nao se repete'
          ? existingRateioMasterRecordRef.current && existingRecId
            ? existingRecId
            : existingRecordIdsRef.current.length > 0 && !duplicateLoteId && existingRecId
              ? existingRecId
              : crypto.randomUUID
                ? crypto.randomUUID()
                : String(Date.now() + Math.random())
          : null

      const loteId =
        existingRateioMasterRecordRef.current && currentLoteIdRef.current
          ? currentLoteIdRef.current
          : currentLoteIdRef.current ||
            (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))

      // Filial sempre pelo id do cadastro (Hades 14/12/2026): sem filial resolvida, recusa.
      // Nunca cair numa filial padrão nem deduzir por trecho de nome.
      const selectedFilialRaw = String(header.filial || '').trim()
      const resolvedFilialId = resolveFilialIdFromLabel(selectedFilialRaw)
      if (!resolvedFilialId) {
        toast({
          variant: 'destructive',
          title: 'Escolha a filial do lançamento antes de salvar.',
        })
        setIsSaving(false)
        return
      }
      // `destino` é um select legado (Santo Disco | Spazio | BSide); fora desses, fica vazio.
      const normalizedFilial: LancamentoFiliais | '' = selectedFilialRaw.includes('Spazio')
        ? 'Spazio'
        : selectedFilialRaw.includes('BSide')
          ? 'BSide'
          : selectedFilialRaw.includes('Santo Disco')
            ? 'Santo Disco'
            : ''

      const isTransferenciaPgto =
        String(header.tipo || '')
          .trim()
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') === 'transferencia'
      const contaPgtoTradicional = header.conta_pagamento
        ? rawContasPagamento.find((c) => c.id === header.conta_pagamento)
        : null

      // PASSO 5: Validação da conta e filial no fluxo tradicional com separação das duas causas
      if (header.conta_pagamento && !isTransferenciaPgto) {
        if (!resolvedFilialId) {
          const rotuloIdentificado = selectedFilialRaw || normalizedFilial
          toast({
            variant: 'destructive',
            title: `O rótulo do rateio ${rotuloIdentificado} não está vinculado a nenhuma filial e precisa ser mapeado.`,
          })
          setIsSaving(false)
          return
        }

        const bloqueioContaFilial = !(
          contaPgtoTradicional &&
          Array.isArray(contaPgtoTradicional.filiais) &&
          contaPgtoTradicional.filiais.includes(resolvedFilialId)
        )
        if (bloqueioContaFilial) {
          const nomeConta = contaPgtoTradicional?.nome ? ` ${contaPgtoTradicional.nome}` : ''
          const filialNome =
            rawFiliais.find((f) => f.id === resolvedFilialId)?.nome ||
            selectedFilialRaw ||
            'selecionada'
          toast({
            variant: 'destructive',
            title: `A conta de pagamento${nomeConta} não pertence às filiais: ${filialNome}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`,
          })
          setIsSaving(false)
          return
        }
      }

      if (!resolvedFilialId) {
        toast({
          variant: 'destructive',
          title:
            'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
        })
        setIsSaving(false)
        return
      }

      // Conjunto de IDs válidos de unidades de medida para validação da relação
      const validUnidadeMedidaIds = new Set(
        unidadesMedidaOptions.map((u) => u.value).filter(Boolean),
      )

      // Prepare payloads
      const isSingleRecordEditContext =
        Boolean(isRateioParcelaEdit) ||
        (existingRecordIdsRef.current.length === 1 &&
          lines.length === 1 &&
          !editSeriesId &&
          !duplicateLoteId)

      const payloadsToCreate: LancamentoCreate[] = []

      // PARCELAS DO LOTE COM VÁRIOS ITENS (Fábio, 18/12/2026): a parte de cada item
      // em cada parcela sai de UMA tabela que fecha nas duas somas — total do item
      // e total da parcela (boleto). Antes, arredondar item a item desfazia o valor
      // digitado (NF 161241: 335,71 x 3 gravava 335,72 / 335,72 / 335,69).
      const parcelasDoGridPorNumero = (() => {
        const porNumero = new Map<number, number>()
        editableParcelas.forEach((p) => {
          const n = Number(p.numero)
          if (!n) return
          porNumero.set(
            n,
            Math.round(((porNumero.get(n) || 0) + (Number(p.valor) || 0)) * 100) / 100,
          )
        })
        return Array.from(porNumero.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([numero, valor]) => ({ numero, valor }))
      })()
      const tabelaItensParcelas =
        lines.length > 1 &&
        header.recorrencia === 'Mais de uma vez' &&
        parcelasDoGridPorNumero.length > 0
          ? montarTabelaItensParcelas(
              lines.map((l) => l.valor_total_num || 0),
              parcelasDoGridPorNumero.map((g) => g.valor),
            )
          : null

      for (const line of lines) {
        // Histórico é texto livre: nunca auto-preencher com o nome do item nem fallback automático
        const desc = line.descricao.trim()
        const finalDesc = applyBarcodeToDescricao(desc, header.codigo_barras)

        const qtdStr = String(line.qtd ?? '').trim()
        const qtdNum = qtdStr !== '' ? parseFloat(qtdStr.replace(',', '.')) : null
        const pesoTotalNum =
          line.peso_total_num > 0
            ? line.peso_total_num
            : line.peso_total.trim() !== ''
              ? (parseWeightBR(line.peso_total) ?? parseFloat(line.peso_total.replace(',', '.')))
              : null

        const lineTotalNum = line.valor_total_num || 0
        const calculatedKg = calculateValorKg(
          lineTotalNum,
          pesoTotalNum ?? 0,
          qtdNum !== null && !isNaN(qtdNum) ? qtdNum : 0,
        )
        const valorUnitNum = calculatedKg > 0 ? calculatedKg : null
        const valorPesoKgNum = calculatedKg > 0 ? calculatedKg : null

        // Natureza explícita desacoplada da forma de pagamento (CHANGE 2)
        const savedNatureza: 'Debito' | 'Credito' =
          header.natureza === 'Credito' ? 'Credito' : 'Debito'
        const mappedTipo: TipoLancamento = savedNatureza

        // EDIT E: on lote save, ALL lancamento records get header Data Vcto in their vencimento field:
        // empty header -> vencimento: null on all records; filled header -> same ISO string (yyyy-mm-dd) on all records
        const resolvedVencimento: string | null =
          header.vencimento_lote && header.vencimento_lote.trim() !== ''
            ? header.vencimento_lote.slice(0, 10)
            : null

        const rawLineUnidade = line.unidade_medida.trim()
        const resolvedUnidadeMedida =
          rawLineUnidade && validUnidadeMedidaIds.has(rawLineUnidade) ? rawLineUnidade : null

        const lineFavorecidoTrimmed = (line.favorecido || '').trim()
        // Lotes de vendas: NUNCA sobrescrever o Favorecido já gravado — preserva o valor original do registro
        const originalFavorecido = isVendasLote
          ? originalFavorecidoByRecordIdRef.current.get(line.id) ||
            (seriesLineIdsMapRef.current.get(line.id)
              ? originalFavorecidoByRecordIdRef.current.get(
                  seriesLineIdsMapRef.current.get(line.id)!,
                )
              : '') ||
            (lineFavorecidoTrimmed ? lineFavorecidoTrimmed : '')
          : null
        const resolvedFavorecido = isVendasLote
          ? originalFavorecido || null
          : lineFavorecidoTrimmed
            ? lineFavorecidoTrimmed
            : header.favorecido.trim()
              ? header.favorecido.trim()
              : null

        const isImportacaoNfeDraft = isLoteDraft

        const resolvedValidado = isImportacaoNfeDraft
          ? false
          : duplicateLoteId
            ? false
            : (line.validado ?? false)
        // Preservação do estado de liquidação ao editar lançamento existente liquidado
        const isEditingLote = existingRecordIdsRef.current.length > 0 && !duplicateLoteId
        let originalLiquidationData: {
          liquidado?: boolean
          data_liquidacao?: string | null
          conta_liquidacao?: string | null
          valor_liquidacao?: number | null
          tipo_origem?: string | null
        } | null = null

        if (isEditingLote) {
          // Se houver registro original mapeado, verifica se estava liquidado
          for (const orig of originalRecordsMapRef.current.values()) {
            if (orig.liquidado) {
              originalLiquidationData = orig
              break
            }
          }
        }

        const basePayload = {
          // Etiqueta da linha de origem (15/12/2026): liga o registro ao seu par linha ×
          // parcela na gravação atômica. Não vai ao banco — a whitelist do serviço descarta.
          __linhaId: line.id,
          conta: line.conta,
          // CORREÇÃO 12/11/2026: o vínculo do item ia faltando no payload.
          // A conta sozinha não diz ao motor de estoque QUAL insumo/produto baixar —
          // sem sku/produto o lançamento nasce órfão (caso NF 19652). Vai só quando
          // existe, para não gravar string vazia por cima de um valor já correto.
          ...(line.sku ? { sku: line.sku } : {}),
          ...(line.produto ? { produto: line.produto } : {}),
          data: header.data,
          descricao: finalDesc,
          documento: header.documento.trim() ? header.documento.trim() : undefined,
          filial: resolvedFilialId,
          tipo: mappedTipo,
          natureza: savedNatureza,
          tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
          favorecido: resolvedFavorecido,
          conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
          unidade_medida: resolvedUnidadeMedida,
          qtd: qtdNum !== null && !isNaN(qtdNum) ? qtdNum : null,
          peso_total: pesoTotalNum !== null && !isNaN(pesoTotalNum) ? pesoTotalNum : null,
          valor_unit: valorUnitNum,
          valor_peso_kg: valorPesoKgNum,
          destino: normalizedFilial,
          tipo_mov: line.tipo_mov.trim() ? line.tipo_mov.trim() : 'Nao Gera XML',
          conciliado: duplicateLoteId ? false : header.conciliado,
          nf_assinada: header.nf_assinada,
          conferente_id:
            header.nf_assinada && header.conferente_id.trim() ? header.conferente_id.trim() : null,
          transf_mogo: header.transf_mogo,
          lote_id:
            existingRateioMasterRecordRef.current && currentLoteIdRef.current
              ? currentLoteIdRef.current
              : isMultiFavorecido || header.recorrencia === 'Mais de uma vez'
                ? loteId
                : isSingleRecordEditContext
                  ? (originalRecordsMapRef.current.get(existingRecordIdsRef.current[0])?.lote_id ??
                    null)
                  : // PRESERVA O LOTE NA EDIÇÃO (Fábio, 21/11/2026).
                    //
                    // DEFEITO QUE ISTO FECHA: no ramo multi-linha + "Nao se
                    // repete" o campo caía em `null`, embora `currentLoteIdRef`
                    // estivesse carregado desde a abertura do modal. A linha
                    // editada nascia órfã de lote — e nenhuma limpeza por
                    // `lote_id` alcançava o conjunto novo (foi o que deixou 9
                    // linhas com `lote_id=""` em 3 notas: 242926, 30750 e
                    // 330011, todas passando pelo editor).
                    //
                    // A linha nova SUBSTITUI a antiga; o lote é a identidade do
                    // conjunto e sobrevive à edição.
                    existingRecordIdsRef.current.length > 0 && currentLoteIdRef.current
                    ? currentLoteIdRef.current
                    : null,
          is_rateio_master: false,
          chave_acesso: chaveAcessoLote || null,
          ativo: line.ativo !== false,
          validado: resolvedValidado,
          ...(printFile ? { print: printFile } : {}),
          ...(isImportacaoNfeDraft
            ? {
                aguardando_aprovacao: true,
                origem_importacao:
                  line.origem_importacao ||
                  draftOrigemImportacaoRef.current ||
                  'importacao-automatica-nfe',
                validado: false,
              }
            : {}),
          ...(originalLiquidationData && originalLiquidationData.liquidado
            ? {
                liquidado: true,
                data_liquidacao: originalLiquidationData.data_liquidacao,
                conta_liquidacao: originalLiquidationData.conta_liquidacao,
                valor_liquidacao: originalLiquidationData.valor_liquidacao,
                tipo_origem: originalLiquidationData.tipo_origem,
              }
            : {}),
        }

        if (
          (header.parcelas_xml && header.parcelas_xml.length > 0) ||
          header.recorrencia === 'Mais de uma vez'
        ) {
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

          if (lines.length <= 1 && manuallyEditedParcelas.size > 0 && editableParcelas.length > 0) {
            const totalP = editableParcelas.length
            for (let idx = 0; idx < totalP; idx++) {
              const ep = editableParcelas[idx]
              const typedComp =
                ep.data_competencia && ep.data_competencia.trim() !== ''
                  ? ep.data_competencia.slice(0, 10)
                  : null
              const compValue = typedComp ?? headerDataClean
              // PESO DIVIDIDO POR PARCELA (Fábio, 16/11/2026 — opção b).
              // Cada parcela grava a SUA parte; o hook não divide mais
              // (campo `peso_por_parcela = true` controla isso).
              payloadsToCreate.push({
                ...basePayload,
                peso_total:
                  pesoTotalNum !== null && !isNaN(pesoTotalNum) && totalP > 0
                    ? Math.round((pesoTotalNum / totalP) * 100000) / 100000
                    : basePayload.peso_total,
                valor: ep.valor,
                vencimento: ep.vencimento,
                data_competencia: compValue,
                validado: isImportacaoNfeDraft ? false : basePayload.validado,
                recorrencia: 'Mais de uma vez',
                num_parcelas: totalP,
                parcela_atual: ep.numero || idx + 1,
                peso_por_parcela: true,
              })
            }
          } else {
            const computedParcelas = calculateInstallmentCascade(
              {
                recorrencia: header.recorrencia,
                num_parcelas: header.num_parcelas,
                primeiro_vencimento: header.primeiro_vencimento,
                intervalo_dias: header.intervalo_dias,
                parcelas_xml: header.parcelas_xml,
                tipo: header.tipo,
                conta_pagamento: header.conta_pagamento,
                rawContasPagamento,
              },
              line,
              resolvedVencimento,
            )

            // SOMA DO LOTE POR PARCELA (Fábio, 09/12/2026).
            //
            // O grid de parcelas é do LOTE: a parcela 1 vale a soma dos itens
            // daquela ocorrência (no lote de 2 itens x 4x, R$ 97,39 = 16,35 +
            // 81,04). O `calculateInstallmentCascade` distribui o total de UMA
            // linha, então usá-lo direto aqui gravava a PARCELA no lugar da
            // LINHA — e o save sobrescrevia o valor digitado.
            //
            // A distribuição parte do valor da parcela no grid e devolve a
            // parte deste item: a quantidade de parcelas é a mesma, então
            //   parte = total_da_linha x (valor_da_parcela / soma_das_parcelas)
            // O RESÍDUO FICA NA ÚLTIMA PARCELA do item (total - soma das
            // anteriores), que é a mesma regra que o `calculateInstallmentCascade`
            // já usa e que gerou os valores gravados hoje. Medido nos 71 lotes:
            // com arredondamento simples, 6 linhas divergiam por centavos
            // (R$ 3.583,41 x 3.583,37); com o resíduo, 811 de 811 batem exato.
            // 16/12/2026 — em edição a grade traz UMA entrada por registro (item x
            // parcela). O `find` pegava a parte de UM item como se fosse a parcela do
            // lote, e a proporção saía errada (lote BRF 16944148: 13,61 + 30,25 na
            // parcela 1 em vez de 141,36). A parcela do lote é a SOMA das entradas do
            // mesmo número; datas vêm da primeira.
            const parcelaDoGridDoItem = (numero: number, indice: number) => {
              const doNumero = editableParcelas.filter(
                (p) => p.numero !== undefined && Number(p.numero) === Number(numero),
              )
              if (doNumero.length === 0) return editableParcelas[indice]
              if (doNumero.length === 1) return doNumero[0]
              const soma = doNumero.reduce((acc, p) => acc + (Number(p.valor) || 0), 0)
              return { ...doNumero[0], valor: Math.round(soma * 100) / 100 }
            }

            let somaDoGridNoLote = 0
            editableParcelas.forEach((p) => {
              somaDoGridNoLote += Number(p.valor) || 0
            })
            // Só usa a proporção quando o grid fecha com o total do lote (dentro
            // da tolerância da trava de 100%). Se não fecha, o save está barrado
            // de qualquer forma; aqui cai na cascata pura para nunca gravar
            // valor sem lastro.
            const proporcaoDoGrid =
              somaDoGridNoLote > 0 &&
              Math.abs(Math.round((somaDoGridNoLote - batchTotal) * 100) / 100) <=
                Math.max(0.01, editableParcelas.length * 0.01)

            // Soma acumulada das parcelas DESTE item, para o resíduo da última.
            let acumuladoDoItem = 0

            for (let idx = 0; idx < computedParcelas.length; idx++) {
              const parcela = computedParcelas[idx]
              const gridItem = parcelaDoGridDoItem(parcela.parcela_atual, idx)
              const gridComp =
                gridItem?.data_competencia && gridItem.data_competencia.trim() !== ''
                  ? gridItem.data_competencia.slice(0, 10)
                  : null
              const compValue = gridComp ?? headerDataClean
              // VENCIMENTO DIGITADO NO GRID (Fábio, 09/12/2026): antes o grid só
              // era lido para competência e o vencimento vinha sempre da cascata,
              // então mudar a data da parcela não tinha efeito nenhum.
              const gridVenc =
                gridItem?.vencimento && gridItem.vencimento.trim() !== ''
                  ? gridItem.vencimento.slice(0, 10)
                  : null
              const ehUltimaDoItem = idx === computedParcelas.length - 1
              let valorDoItem: number
              const linhaDaTabela = tabelaItensParcelas?.[lines.indexOf(line)]
              const colunaDaTabela = parcelasDoGridPorNumero.findIndex(
                (g) => g.numero === Number(parcela.parcela_atual),
              )
              if (
                proporcaoDoGrid &&
                linhaDaTabela &&
                colunaDaTabela >= 0 &&
                parcelasDoGridPorNumero.length === computedParcelas.length
              ) {
                valorDoItem = linhaDaTabela[colunaDaTabela]
              } else if (!proporcaoDoGrid || somaDoGridNoLote <= 0 || lineTotalNum <= 0) {
                valorDoItem = parcela.valor
              } else if (ehUltimaDoItem) {
                // O resíduo fecha o item ao centavo, do jeito que está gravado hoje.
                valorDoItem = Math.round((lineTotalNum - acumuladoDoItem) * 100) / 100
              } else {
                const doGrid = Number(gridItem?.valor) || 0
                valorDoItem = Math.round(lineTotalNum * (doGrid / somaDoGridNoLote) * 100) / 100
                acumuladoDoItem = Math.round((acumuladoDoItem + valorDoItem) * 100) / 100
              }
              // PESO DIVIDIDO POR PARCELA (Fábio, 16/11/2026 — opção b).
              const nParc = Number(parcela.num_parcelas) || 0
              payloadsToCreate.push({
                ...basePayload,
                peso_total:
                  pesoTotalNum !== null && !isNaN(pesoTotalNum) && nParc > 0
                    ? Math.round((pesoTotalNum / nParc) * 100000) / 100000
                    : basePayload.peso_total,
                valor: valorDoItem,
                // (Fábio, 15/12/2026) MESMO DEFEITO DO RAMO SIMPLES: o cabeçalho nunca
                // era lido aqui. `gridVenc` sai de `editableParcelas`, alimentado
                // com o vencimento do BANCO — editar o Vcto do lote não descia para
                // nenhuma parcela. Agora o valor digitado à mão no cabeçalho manda.
                // (Fábio, 16/12/2026) A GRADE MANDA. A regra de 15/12 copiava o Vcto
                // do cabeçalho para TODAS as parcelas de todos os itens (lote de cartão
                // gravado 3x em 15/02/27). Agora mudar o Vcto refaz a grade na hora
                // (reancorarGradePeloVcto) e aqui se grava o que a grade mostra.
                vencimento: gridVenc ?? parcela.vencimento,
                data_competencia: compValue,
                validado: isImportacaoNfeDraft ? false : basePayload.validado,
                recorrencia: 'Mais de uma vez',
                num_parcelas: parcela.num_parcelas,
                parcela_atual: parcela.parcela_atual,
                peso_por_parcela: true,
              })
            }
          }
        } else if (header.recorrencia === 'Sempre') {
          // Regra 2: Caminho "Sempre" (recorrência): gravar data_competencia = Data do Cabeçalho; nunca vencimento
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const resolvedSempreCompetencia = headerDataClean || null

          payloadsToCreate.push({
            ...basePayload,
            valor: lineTotalNum,
            vencimento: resolvedVencimento,
            data_competencia: resolvedSempreCompetencia,
            validado: isImportacaoNfeDraft ? false : basePayload.validado,
            recorrencia: 'Sempre',
            recorrencia_id: sharedRecorrenciaId,
            num_parcelas: null,
            parcela_atual: null,
          })
        } else {
          // 'Nao se repete'
          // Regra 1: Caminho "Não se repete" (lançamento único): gravar data_competencia = Data do Cabeçalho
          const isCreditoForma = String(header.tipo || '')
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .includes('credito')

          // (Fábio, 15/12/2026) O QUE O DONO DIGITOU NO CABEÇALHO VENCE.
          //
          // DEFEITO: em rascunho (`isDraftEdit`) a linha vencia o cabeçalho e o
          // Vcto digitado era descartado no save — a data antiga voltava para a
          // lista. A exceção existe para proteger lotes com vencimentos DIFERENTES
          // por item, mas ela não perguntava se o cabeçalho foi editado à mão: um
          // valor fabricado na linha (que a linha agora não fabrica mais) mandava
          // no lugar da intenção explícita do dono.
          // `userEditedVctoLoteRef` já existia para isso e nunca era lido aqui.
          const headerVctoDigitadoAMao = userEditedVctoLoteRef.current

          const effectiveVencimento =
            headerVctoDigitadoAMao && resolvedVencimento
              ? resolvedVencimento
              : isCreditoForma && resolvedVencimento
                ? resolvedVencimento
                : isDraftEdit && line.vencimento && line.vencimento.trim() !== ''
                  ? line.vencimento.slice(0, 10)
                  : resolvedVencimento

          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

          payloadsToCreate.push({
            ...basePayload,
            valor: lineTotalNum,
            vencimento: effectiveVencimento,
            data_competencia: headerDataClean,
            validado: isImportacaoNfeDraft ? false : basePayload.validado,
            recorrencia: header.recorrencia,
            recorrencia_id: sharedRecorrenciaId,
            num_parcelas: null,
            parcela_atual: null,
          })
        }
      }

      // Verificação de choque de NF com rascunho automático ativo (apenas no fluxo de criação)
      if (isCreationFlow) {
        const rawDoc = String(header.documento || '').replace(/\D/g, '')
        const normalizedDoc = rawDoc.replace(/^0+/, '')
        const effectiveFavorecido = (header.favorecido || lines[0]?.favorecido || '').trim()

        if (normalizedDoc && effectiveFavorecido) {
          try {
            const shockFilter = `documento = "${normalizedDoc}" && favorecido = "${effectiveFavorecido}" && (aguardando_aprovacao = true || origem_importacao ~ "automatica") && ativo = true`
            const shockResults = await pb.collection('lancamentos').getList(1, 1, {
              filter: shockFilter,
              sort: '-created',
              requestKey: null,
            })

            if (shockResults && shockResults.items.length > 0) {
              const matchedRec = shockResults.items[0]
              const matchedFavNome =
                combinedFavorecidosOptions.find((o) => o?.value === effectiveFavorecido)?.label ||
                header.favorecido ||
                'Favorecido'
              const numP = matchedRec.num_parcelas || 1
              const pAtual = matchedRec.parcela_atual || 1
              const parcelaStr = numP > 1 ? `${pAtual}/${numP}` : 'Única'
              const dataIso = matchedRec.data ? String(matchedRec.data).slice(0, 10) : ''
              const dataFmt = isoToBRDate(dataIso) || dataIso || '-'

              setNfeShockMatch({
                documento: normalizedDoc,
                favorecidoNome: matchedFavNome,
                valor: Number(matchedRec.valor) || 0,
                parcela: parcelaStr,
                data: dataFmt,
              })
              pendingPayloadsToSaveRef.current = payloadsToCreate
              setShowNfeShockDialog(true)
              setIsSaving(false)
              return
            }
          } catch (errShock) {
            console.error('[LancamentoLote] Erro ao checar rascunho automático de NF:', errShock)
          }
        }
      }

      // Verificação de possíveis duplicatas antes de criar qualquer registro
      // Agrupa chaves únicas para evitar consultas repetidas redundantes
      const exclusions = existingRecordIdsRef.current
      const queryKeyMap = new Map<string, PossibleDuplicatePayload>()

      for (const payload of payloadsToCreate) {
        const chave = payload.chave_acesso ? String(payload.chave_acesso).trim() : null
        const doc = payload.documento ? String(payload.documento).trim() : null
        const dt = payload.data ? String(payload.data).trim() : null

        if (chave) {
          const key = `chave:${chave}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, { chave_acesso: chave })
          }
        } else if (doc) {
          const fav = payload.favorecido ? String(payload.favorecido).trim() : null
          const fil = payload.filial ? String(payload.filial).trim() : null
          const val = typeof payload.valor === 'number' ? payload.valor : 0
          const key = `doc:${doc}|fil:${fil}|val:${val}|fav:${fav}|data:${dt}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, {
              documento: doc,
              filial: fil,
              valor: val,
              favorecido: fav,
              data: dt,
            })
          }
        } else if (payload.favorecido && payload.vencimento) {
          const fav = String(payload.favorecido).trim()
          const venc = String(payload.vencimento).trim()
          const fil = payload.filial ? String(payload.filial).trim() : null
          const val = typeof payload.valor === 'number' ? payload.valor : 0
          const key = `manual|fav:${fav}|venc:${venc}|fil:${fil}|val:${val}|data:${dt}`
          if (!queryKeyMap.has(key)) {
            queryKeyMap.set(key, {
              filial: fil,
              valor: val,
              favorecido: fav,
              vencimento: venc,
              data: dt,
            })
          }
        }
      }

      const allMatchesMap = new Map<string, PossibleDuplicateMatch>()

      if (queryKeyMap.size > 0) {
        try {
          for (const item of queryKeyMap.values()) {
            const matches = await findPossibleDuplicates(item, exclusions, 10)
            for (const match of matches) {
              allMatchesMap.set(match.id, match)
            }
          }
        } catch (dupCheckErr) {
          console.error('[LancamentoLote] Erro ao verificar duplicidades:', dupCheckErr)
          toast({
            variant: 'destructive',
            title: 'Erro ao verificar duplicidades',
            description: 'Não foi possível verificar possíveis duplicidades. Tente novamente.',
          })
          setIsSaving(false)
          return
        }
      }
      if (allMatchesMap.size > 0) {
        // Encontrou possíveis duplicatas: NÃO cria nada, abre o modal de ALERTA
        const matchesList = Array.from(allMatchesMap.values())
        setDuplicateMatches(matchesList.slice(0, 3))
        setDuplicateTotalCount(matchesList.length)
        pendingPayloadsToSaveRef.current = payloadsToCreate
        setShowDuplicatesDialog(true)
        setIsSaving(false)
        return
      }

      // Nenhuma duplicata encontrada: prossegue com a gravação imediatamente
      await commitPayloads(payloadsToCreate)
    } catch (err) {
      console.error('Erro ao processar lote de lançamentos:', err)
      const isEditing = existingRecordIdsRef.current.length > 0

      // Oriented message for totalizadora / 9999 validation error
      const rawErrMsg =
        (err &&
        typeof err === 'object' &&
        'message' in err &&
        typeof (err as any).message === 'string'
          ? (err as any).message
          : '') +
        ' ' +
        (err && typeof err === 'object' && (err as any).response?.data
          ? JSON.stringify((err as any).response.data)
          : '')
      const isTotalizadora =
        /totalizadora/i.test(rawErrMsg) ||
        /subcontas ativas/i.test(rawErrMsg) ||
        /9999/i.test(rawErrMsg)

      if (isTotalizadora) {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description:
            'Conta totalizadora não pode receber valores. Selecione uma conta analítica.',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description: obterMensagemErroUnificada(
            err,
            isEditing
              ? 'Erro ao salvar lançamento: os dados originais foram preservados.'
              : 'Erro ao salvar lançamento. Verifique os dados e tente novamente.',
          ),
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSave()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      }
      setIsSaving(false)
    }
  }

  // Executa a criação sequencial com rollback e exclusão de registros antigos em edição
  const commitPayloads = async (payloadsToCreate: LancamentoCreate[]) => {
    setIsSaving(true)

    // GUARD DE PARCELAMENTO — "a soma das parcelas tem de fechar o total".
    //
    // (Fábio, 12/12/2026, depois da pesquisa de mercado: SAP, Omie, Bling,
    // GranMoney, Suporte Leilões e IzzyWay separam a entrada de estoque da
    // agenda de pagamento e todos validam a soma antes de gravar.)
    //
    // POR QUE AQUI: `commitPayloads` é o ponto único por onde passam TODOS os
    // caminhos do save (registro único, lote por ID e recriação), e o payload já
    // está montado — é a última barreira antes de tocar a base.
    //
    // O QUE PEGA: o lote 345bc21a de 12/12/2026 gravou 4 parcelas de R$ 7,37
    // para uma compra de R$ 117,90 (R$ 29,49 no total: 75% evaporou) porque a
    // cascata recebeu o valor de UMA parcela e o dividiu de novo. Nenhum alerta
    // apareceu. Com esta conferência o save é barrado e o usuário vê os números.
    const divergenciasParcelas = conferirPayloadsContraGrade(
      payloadsToCreate.map((p) => ({ conta: p.conta, valor: p.valor })),
      lines.map((l) => ({
        conta: l.conta,
        valorTotal: l.valor_total_num,
        descricao: l.descricao,
      })),
    )
    if (divergenciasParcelas.length > 0) {
      setIsSaving(false)
      toast({
        variant: 'destructive',
        title: 'As parcelas não fecham o total da compra',
        description: mensagemDivergenciaParcelas(divergenciasParcelas),
      })
      return
    }

    // RETRY IDEMPOTENTE (Fábio, 21/11/2026).
    //
    // O botão "Tentar novamente" do toast de falha de exclusão chama
    // `commitPayloads(payloadsToCreate)` DE NOVO com a MESMA lista. Sem guarda,
    // a segunda passada recria todos os registros antes de tentar apagar — o
    // que, com a correção do `isLoteDraftCommit` acima, transformaria uma falha
    // de exclusão em duplicata.
    //
    // Aqui guardamos os IDs que já foram criados com sucesso nesta tentativa e
    // reaproveitamos no retry: a mesma chamada não cria duas vezes.
    const jaCriadosRef = commitCreatedIdsRef.current
    const retryDaMesmaLista = jaCriadosRef.length > 0
    if (!retryDaMesmaLista) {
      // tentativa nova (não é repetição): zera o registro de criação
      commitCreatedIdsRef.current = []
    }
    // PROBE 13/11/2026 — vai para o SERVIDOR (console.log do browser não aparece
    // no log do Skip). Remover depois de provar.
    const isEditing = existingRecordIdsRef.current.length > 0
    const isLoteDraftCommit = isDraftRecord({
      isDraftEdit,
      draftOrigemImportacao: draftOrigemImportacaoRef.current,
      origem_importacao:
        (lines[0]?.origem_importacao as string | undefined) || draftOrigemImportacaoRef.current,
      aguardando_aprovacao: lines.some((l) => l.aguardando_aprovacao === true),
      lines,
    })
    // CORREÇÃO 12/11/2026 — parcelamento em edição de registro único.
    //
    // ANTES: bastava 1 registro + 1 linha + 1 payload para cair no ramo
    // "edição in-place" (updateLancamentoMutate = UM PATCH). A condição nunca
    // olhava o parcelamento, então pedir 3 parcelas num rascunho de 1 linha
    // fazia 1 UPDATE e nenhuma parcela era criada — "não gerou as 3 parcelas".
    //
    // AGORA: se o usuário aumentou o parcelamento (mais de uma parcela editada
    // ou num_parcelas > 1 no cabeçalho), o ramo in-place é DESCARTADO e o fluxo
    // cai no CREATE + DELETE dos antigos, que é o único caminho capaz de gerar
    // N registros. Edição simples (1 parcela) continua com PATCH único, que é o
    // comportamento correto e preserva o ID original.
    const parcelamentoAlterado =
      editableParcelas.length > 1 ||
      (() => {
        const n = Number(header.num_parcelas)
        return Number.isFinite(n) && n > 1
      })()

    const isSingleRecordEdit =
      !parcelamentoAlterado &&
      (Boolean(isRateioParcelaEdit) ||
        (existingRecordIdsRef.current.length === 1 &&
          lines.length === 1 &&
          payloadsToCreate.length === 1 &&
          !editSeriesId &&
          !duplicateLoteId))
    let createdIds: string[] = []
    // REUSO DO RETRY ALINHADO POR ÍNDICE (corrigido 23/11/2026).
    // `commitCreatedIdsRef` guarda o que ESTA tentativa criou. Quando há mestre de
    // rateio, ele entra primeiro no array — por isso o deslocamento: sem ele, o
    // índice 0 do retry apontaria para o mestre e o payload 0 nunca seria criado.
    const offsetDoRef = retryDaMesmaLista && jaCriadosRef.length > payloadsToCreate.length ? 1 : 0

    // GRAVAÇÃO ATÔMICA DO LOTE (decisão do dono 15/12/2026 — v1: lote comum e NF).
    // Uma única requisição de batch: atualiza NO LUGAR cada registro que a linha × parcela
    // substitui (o id não muda mais a cada edição), cria o que é novo e exclui o que saiu.
    // Ou grava tudo, ou nada; e passa pelas mesmas validações da API. Fora do escopo v1
    // (série "Sempre", rateio, multi-favorecido, duplicação, lote de vendas, ligação
    // ambígua, repetição de tentativa) segue o caminho antigo, abaixo, sem mudança.
    const usarGravacaoAtomica =
      // teto do batch no servidor (settings.batch.maxRequests = 300, com folga)
      payloadsToCreate.length + existingRecordIdsRef.current.length <= 280 &&
      !retryDaMesmaLista &&
      !editSeriesId &&
      !duplicateLoteId &&
      header.recorrencia !== 'Sempre' &&
      !isRateioParcelaEdit &&
      !existingRateioMasterRecordRef.current?.id &&
      !isVendasLote &&
      favorecidoMode !== 'multiplos' &&
      new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size <= 1 &&
      (!isEditing ||
        (!mapaRegistrosAmbiguoRef.current &&
          lines.every((l) => !l.registroId || Boolean(l.registrosPorParcela))))
    let gravouAtomico = false
    let alteradosAtomico = 0

    try {
      if (usarGravacaoAtomica) {
        const originais = existingRecordIdsRef.current.slice()
        // Estado ATUAL dos originais (não o da abertura): pago ou conciliado fica travado.
        const travados = new Map<string, Record<string, unknown>>()
        if (originais.length > 0) {
          const filtro = originais.map((id) => `id = "${id.replace(/"/g, '')}"`).join(' || ')
          const atuais = await pb.collection('lancamentos').getFullList({
            filter: filtro,
            fields:
              'id,liquidado,conciliado,descricao,conta,documento,nf_assinada,conferente_id,data_competencia',
            requestKey: null,
          })
          for (const r of atuais) {
            if (r.liquidado === true || r.conciliado === true) {
              travados.set(String(r.id), r as unknown as Record<string, unknown>)
            }
          }
        }
        const marcas = {
          ...(isLoteDraftCommit && isEditing ? { conferido: true } : {}),
          ...(isLoteDraftCommit ? { validado: false } : {}),
        }
        const usados = new Set<string>()
        const atualizar: Array<{ id: string; dados: LancamentoUpdate }> = []
        const criar: LancamentoCreate[] = []
        for (const payload of payloadsToCreate) {
          const linhaId = String((payload as unknown as { __linhaId?: string }).__linhaId || '')
          const linha = lines.find((l) => l.id === linhaId)
          const chaveParcela =
            typeof payload.parcela_atual === 'number' && payload.parcela_atual > 0
              ? payload.parcela_atual
              : 1
          const idOrigem = linha?.registrosPorParcela?.[chaveParcela] || ''
          // A baixa NÃO vem da tela (16/12/2026): a montagem copia os dados de pagamento
          // de QUALQUER parcela paga do lote para TODAS as parcelas da linha. Quem decide
          // se uma parcela está paga é o banco, agora (`travados`). A parcela paga não é
          // reenviada; as demais vão sem campo de baixa nenhum.
          const {
            liquidado: _liq,
            data_liquidacao: _dl,
            conta_liquidacao: _cl,
            valor_liquidacao: _vl,
            tipo_origem: _to,
            ...semBaixa
          } = payload as LancamentoCreate & Record<string, unknown>
          if (idOrigem && originais.includes(idOrigem) && !usados.has(idOrigem)) {
            usados.add(idOrigem)
            const atualTravado = travados.get(idOrigem)
            if (atualTravado) {
              // Pago/conciliado: só os campos liberados que mudaram (19/12/2026); sem
              // mudança, o registro não entra no batch.
              const liberadas = alteracoesLiberadasEmPago(
                semBaixa as Record<string, unknown>,
                atualTravado,
                CAMPOS_LIBERADOS_EM_PAGO,
              )
              if (liberadas) {
                atualizar.push({
                  id: idOrigem,
                  dados: { ...liberadas, editado: true } as LancamentoUpdate,
                })
              }
              continue
            }
            atualizar.push({
              id: idOrigem,
              dados: { ...(semBaixa as LancamentoUpdate), ...marcas },
            })
          } else {
            criar.push({ ...(semBaixa as LancamentoCreate), ...marcas })
          }
        }
        const sobras = originais.filter((id) => !usados.has(id))
        if (sobras.some((id) => travados.has(id))) {
          toast({
            variant: 'destructive',
            title: 'Parcela paga ou conciliada não pode sair do lote',
            description:
              'O salvamento tiraria do lote um registro pago ou conciliado. Desconcilie e reabra o pagamento antes.',
          })
          setIsSaving(false)
          return
        }
        const resultado = await salvarLoteAtomico({ atualizar, criar, excluir: sobras })
        createdIds = resultado.criados
        alteradosAtomico = resultado.atualizados.length
        gravouAtomico = true
        console.log(
          `[LancamentoLote] gravação atômica: ${resultado.atualizados.length} atualizados, ${resultado.criados.length} criados, ${resultado.excluidos.length} excluídos`,
        )
      } else if (isSingleRecordEdit) {
        // Atualização in-place com updateLancamentoMutate para edição de registro único
        // Preserva o ID PocketBase original e evita delete+recreate que herda contaminação
        const targetId = existingRecordIdsRef.current[0]
        const rawPayload = payloadsToCreate[0] as LancamentoUpdate
        // Em lotes de vendas, omite o campo favorecido no update in-place para preservar o valor gravado
        if (isVendasLote) {
          delete rawPayload.favorecido
        }
        // Garantir que lote_id original seja preservado no update in-place se não estiver em "Mais de uma vez"
        const originalLoteId = originalRecordsMapRef.current.get(targetId)?.lote_id || null
        const singlePayload: LancamentoUpdate = {
          ...rawPayload,
          ...(header.recorrencia !== 'Mais de uma vez' && originalLoteId
            ? { lote_id: originalLoteId }
            : {}),
          editado: true,
        }
        await updateLancamentoMutate(targetId, singlePayload)
      } else if (
        isEditing &&
        !duplicateLoteId &&
        header.recorrencia === 'Mais de uma vez' &&
        editableParcelas.length > 0 &&
        // 13/11/2026 — BUG: este ramo só ATUALIZA parcelas que já existem no banco
        // (`if (!parcela.id) continue`). Quando o usuário AUMENTA o número de
        // parcelas em edição, as novas nascem sem `id` e eram silenciosamente
        // puladas: nenhum registro criado, tela fechava com toast de "sucesso".
        // Medido no caso NF 34496: 3 parcelas no grid, 3 payloads, mas só 1 com id
        // → as outras 2 desapareciam.
        // Correção: se NEM TODAS as parcelas têm id, este ramo não serve — cai no
        // commit completo abaixo, que cria as que faltam e remove as antigas.
        editableParcelas.every((p) => Boolean(p.id))
      ) {
        // Edição de lote com parcelas identificadas por ID:
        // Atualiza in-place apenas as parcelas efetivamente editadas pelo usuário ou com divergência de valor/datas
        const editedIndices = manuallyEditedParcelas
        for (let idx = 0; idx < editableParcelas.length; idx++) {
          const parcela = editableParcelas[idx]
          if (!parcela.id) continue

          const matchingPayload =
            payloadsToCreate.find(
              (p) =>
                p.parcela_atual !== undefined &&
                p.parcela_atual !== null &&
                Number(p.parcela_atual) === Number(parcela.numero),
            ) ?? payloadsToCreate[idx]

          const targetValor =
            matchingPayload?.valor !== undefined && matchingPayload?.valor !== null
              ? Number(matchingPayload.valor)
              : Number(parcela.valor)

          const vencClean = parcela.vencimento ? parcela.vencimento.slice(0, 10) : null
          const headerDataClean =
            header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
          const typedComp =
            parcela.data_competencia !== undefined &&
            parcela.data_competencia !== null &&
            parcela.data_competencia.trim() !== ''
              ? parcela.data_competencia.slice(0, 10)
              : null
          const compClean = typedComp ?? headerDataClean

          const originalRecord = originalRecordsMapRef.current.get(parcela.id)
          const isDivergentFromOriginal = originalRecord
            ? (originalRecord.valor !== undefined &&
                originalRecord.valor !== null &&
                Math.abs(Number(originalRecord.valor) - targetValor) > 0.001) ||
              (parcela.vencimento !== undefined &&
                (originalRecord.vencimento ?? null) !== vencClean) ||
              (originalRecord.data_competencia ?? null) !== compClean
            : false

          if (!editedIndices.has(idx) && !parcela.edited && !isDivergentFromOriginal) continue

          const patchPayload: Record<string, any> = { editado: true }
          patchPayload.valor = targetValor
          if (parcela.vencimento !== undefined) {
            patchPayload.vencimento = vencClean
          }
          patchPayload.data_competencia = compClean

          await pb.collection('lancamentos').update(parcela.id, patchPayload, { requestKey: null })
          // Cache do resumo precisa ser limpo: a parcela teve valor/data alteradas, os totais devem bater com a lista.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
        }
      } else {
        // 1. Em edição ou criação: CRIAR primeiro todos os registros novos
        // Se isEditing for verdadeiro (edição multi-linha / recriação), marca editado: true
        const isMultiFavorecidoCommit =
          isCreationFlow &&
          !isEditing &&
          (favorecidoMode === 'multiplos' ||
            (lines.length > 1 &&
              new Set(lines.map((l) => (l.favorecido || '').trim()).filter(Boolean)).size > 1))

        let masterRecordId: string | null = null

        // Em fluxo de edição de lote que já possui registro mestre, atualiza os campos editáveis no mestre
        if (isEditing && !duplicateLoteId && existingRateioMasterRecordRef.current?.id) {
          try {
            const masterId = String(existingRateioMasterRecordRef.current.id)
            const masterPatch: Record<string, any> = {
              editado: true,
            }
            if (header.vencimento_lote !== undefined) {
              masterPatch.vencimento =
                header.vencimento_lote && header.vencimento_lote.trim() !== ''
                  ? header.vencimento_lote.slice(0, 10)
                  : null
            }
            if (header.data) {
              masterPatch.data = header.data.slice(0, 10)
              masterPatch.data_competencia = header.data.slice(0, 10)
            }
            if (header.recorrencia) {
              masterPatch.recorrencia = header.recorrencia
            }
            const totalMulti = lines.reduce((acc, l) => acc + (l.valor_total_num || 0), 0)
            masterPatch.valor = Number(batchTotal) || totalMulti

            await pb.collection('lancamentos').update(masterId, masterPatch, { requestKey: null })
            // Cache do resumo precisa ser limpo: o mestre teve valor/data alteradas, os totais devem bater com a lista.
            try {
              invalidateSummaryCache()
            } catch {
              /* invalidação do resumo não pode quebrar a escrita */
            }
          } catch (mPatchErr) {
            console.warn(
              '[LancamentoLote] Falha ao atualizar campos do mestre de rateio:',
              mPatchErr,
            )
          }
        }

        if (isMultiFavorecidoCommit && payloadsToCreate.length > 0) {
          const selectedFilialRaw = String(header.filial || '').trim()
          let normFilial: LancamentoFiliais = 'Santo Disco'
          if (selectedFilialRaw.includes('Spazio')) {
            normFilial = 'Spazio'
          } else if (selectedFilialRaw.includes('BSide')) {
            normFilial = 'BSide'
          } else {
            normFilial = 'Santo Disco'
          }
          const savedNat: 'Debito' | 'Credito' =
            header.natureza === 'Credito' ? 'Credito' : 'Debito'
          const mapTipo: TipoLancamento = savedNat
          const totalMulti = lines.reduce((acc, l) => acc + (l.valor_total_num || 0), 0)
          const effectiveLote =
            payloadsToCreate[0]?.lote_id ||
            currentLoteIdRef.current ||
            (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()))
          const effectiveRecId =
            payloadsToCreate[0]?.recorrencia_id ||
            (header.recorrencia !== 'Nao se repete'
              ? crypto.randomUUID
                ? crypto.randomUUID()
                : String(Date.now() + Math.random())
              : null)

          const resolvedMasterFilialId =
            resolveFilialIdFromLabel(selectedFilialRaw) ||
            resolveFilialIdFromLabel(normFilial) ||
            ''

          if (!resolvedMasterFilialId) {
            toast({
              variant: 'destructive',
              title:
                'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
            })
            setIsSaving(false)
            return
          }

          const masterPayload: LancamentoCreate = {
            conta: lines[0]?.conta || '',
            data: header.data,
            data_competencia:
              header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null,
            vencimento:
              header.vencimento_lote && header.vencimento_lote.trim() !== ''
                ? header.vencimento_lote.slice(0, 10)
                : null,
            descricao:
              lines[0]?.descricao?.trim() || header.documento.trim() || 'Rateio multi-favorecido',
            filial: resolvedMasterFilialId,
            tipo: mapTipo,
            natureza: savedNat,
            tipo_pgto: header.tipo.trim() ? header.tipo.trim() : undefined,
            favorecido: header.favorecido.trim()
              ? header.favorecido.trim()
              : lines[0]?.favorecido?.trim() || null,
            conta_pagamento: header.conta_pagamento.trim() ? header.conta_pagamento.trim() : null,
            valor: Number(batchTotal) || totalMulti,
            destino: normFilial,
            tipo_mov: 'Nao Gera XML',
            conciliado: header.conciliado,
            nf_assinada: header.nf_assinada,
            conferente_id:
              header.nf_assinada && header.conferente_id.trim()
                ? header.conferente_id.trim()
                : null,
            transf_mogo: header.transf_mogo,
            lote_id: effectiveLote,
            is_rateio_master: true,
            origem_rateio: null,
            recorrencia: header.recorrencia,
            recorrencia_id: effectiveRecId,
            ativo: true,
            validado: false,
          }

          const createdMaster = await createLancamentoMutateAsync(masterPayload)
          if (createdMaster?.id) {
            masterRecordId = String(createdMaster.id)
            createdIds.push(masterRecordId)
            try {
              await pb
                .collection('lancamentos')
                .update(masterRecordId, { origem_rateio: masterRecordId }, { requestKey: null })
            } catch (mUpdateErr) {
              console.warn(
                '[LancamentoLote] Falha ao atualizar origem_rateio no mestre:',
                mUpdateErr,
              )
            }
          }
        }

        const effectiveOrigemRateio =
          masterRecordId ||
          (existingRateioMasterRecordRef.current?.id
            ? String(existingRateioMasterRecordRef.current.id)
            : null)

        for (let pIndex = 0; pIndex < payloadsToCreate.length; pIndex++) {
          const payload = payloadsToCreate[pIndex]
          try {
            // RETRY IDEMPOTENTE (corrigido 23/11/2026): reaproveita pelo ÍNDICE,
            // apenas o que ESTA tentativa já criou. A guarda anterior comparava
            // `jaCriadosRef.length >= payloadsToCreate.length` no topo do laço e
            // pulava TODAS as criações quando sobrava ID de uma gravação anterior:
            // o lote era anunciado como criado sem um único POST.
            const indiceNoRef = pIndex + offsetDoRef
            if (retryDaMesmaLista && indiceNoRef < jaCriadosRef.length) {
              createdIds.push(jaCriadosRef[indiceNoRef])
              continue
            }
            const finalPayload: LancamentoCreate = {
              ...payload,
              ...(effectiveOrigemRateio ? { origem_rateio: effectiveOrigemRateio } : {}),
              // CONFERIDO (Fábio, 14/12/2026) — a marca que alimenta o badge azul.
              //
              // Este laço APAGA os registros antigos e CRIA novos (o form de lote
              // reescreve tudo). Marcar `editado` neles seria mentir: ninguém editou
              // aquele registro, ele acabou de nascer. Era o que o ramo antigo fazia
              // (`isEditing ? { editado: true }`) e é a origem dos lançamentos que
              // travavam a re-consolidação do dia.
              //
              // `conferido` diz a verdade que o dono precisa ver: "veio de um rascunho
              // que eu abri, conferi e salvei". `editado` continua significando só
              // "alguém alterou ESTE registro depois de criado" (lancamentos_editado_guard).
              ...(isLoteDraftCommit && isEditing ? { conferido: true } : {}),
              ...(isLoteDraftCommit ? { validado: false } : {}),
            }
            // RETRY IDEMPOTENTE: se esta chamada é uma repetição do mesmo
            // conjunto (botão "Tentar novamente" após falha de exclusão), os
            // registros já foram criados na 1ª passada. Reaproveita em vez de
            // criar de novo — senão a nota dobra.
            const created = await createLancamentoMutateAsync(finalPayload)
            if (created?.id) {
              createdIds.push(String(created.id))
              commitCreatedIdsRef.current = createdIds.slice()
            }
          } catch (createErr) {
            // Se falhou e estávamos em modo de edição, os dados originais foram preservados
            // Aborta deleções imediatamente e limpa apenas os novos registros parciais
            if (createdIds.length > 0) {
              for (const createdId of createdIds) {
                try {
                  await deleteLancamentoMutateAsync(createdId)
                } catch (_) {
                  // Silencioso na limpeza de rollback parcial
                }
              }
            }
            throw createErr
          }
        }

        // 2. Se for EDIÇÃO e TODAS as criações tiveram sucesso: APAGAR os registros antigos DEPOIS
        if (isEditing) {
          let deleteFailed = false
          // Coleta o conjunto de contas efetivamente submetidas no grid para deleção cirúrgica
          const submittedContas = new Set<string>()
          for (const p of payloadsToCreate) {
            const c = extractRelationId(p.conta)
            if (c) submittedContas.add(c)
          }

          // Se o mapeamento de contas não estiver carregado (ou incompleto), busca contas pendentes
          // para garantir que registros irmãos cujo item não está no grid NUNCA sejam deletados.
          const missingContaIds = existingRecordIdsRef.current.filter(
            (oldId) => !existingRecordsMapRef.current.has(oldId),
          )
          if (missingContaIds.length > 0) {
            await Promise.all(
              missingContaIds.map(async (oldId) => {
                try {
                  // `valor` entrou junto com `conta` (Fábio, 14/12/2026): o
                  // rascunho reclassifica o item e TROCA a conta, então a conta
                  // não identifica o antigo. O que identifica é (valor, conta) —
                  // valor sozinho colide (57,48 aparece 2x nesta nota).
                  const rec = await pb.collection('lancamentos').getOne(oldId, {
                    fields: 'id,conta,valor',
                    requestKey: null,
                  })
                  if (rec) {
                    existingRecordsMapRef.current.set(oldId, {
                      conta: extractRelationId(rec.conta),
                      valor: Number(rec.valor) || 0,
                    })
                  }
                } catch (fetchErr) {
                  console.warn(
                    `[LancamentoLote] Falha ao buscar conta do registro ${oldId}:`,
                    fetchErr,
                  )
                }
              }),
            )
          }

          // Filtra estritamente: deleta apenas oldId cuja conta ESTÁ presente no grid submetido.
          // Exclui categoricamente o registro mestre de rateio (is_rateio_master === true).
          // Se a conta não está no grid (item colapsado ou não enviado), o registro original é preservado.
          const idsToDelete = existingRecordIdsRef.current.filter((oldId) => {
            // Lote PARCELADO? A grade agrupa N ocorrências numa linha (ver
            // `groupMap`, chave `conta|identidade`, sem parcela). Só nesse caso
            // a conta precisa continuar na decisão: ela é a ponte entre a linha
            // e os N registros. Compra de 1x (o caso da NF 146527) mostra todas
            // as linhas e não agrupa nada.
            const loteTemParcelas = existingRecordIdsRef.current.some((id) => {
              const r = originalRecordsMapRef.current.get(id)
              return typeof r?.parcela_atual === 'number' && Number(r?.parcela_atual) > 0
            })
            // RASCUNHO DE NF-e = SUBSTITUIÇÃO INTEGRAL DO CONJUNTO (Fábio, 21/11/2026).
            //
            // DEFEITO QUE ISTO FECHA — NF 242926: o operador reclassificou um
            // rascunho de 6 linhas e CONSOLIDOU em 5. O bloco abaixo comparava a
            // conta ANTIGA (Transitória 99991010, igual em todas as linhas do
            // rascunho) com as contas NOVAS (já classificadas, todas diferentes).
            // Nenhuma casava, e o fallback `payloadsToCreate.length >=
            // existingRecordIdsRef.length` dava `5 >= 6` = falso — ou seja, a
            // heurística "grid parcial, não apague nada" abortava a exclusão.
            // Resultado: 5 linhas novas E 6 antigas ativas, a nota contada duas
            // vezes (R$ 735,86 em vez de R$ 367,93).
            //
            // POR QUE AQUI É SEGURO APAGAR TUDO DO LOTE:
            //  1. `existingRecordIdsRef` é preenchido SÓ com os registros do lote
            //     em edição (busca por `lote_id` + `ativo=true` na abertura).
            //  2. O modal do rascunho carrega TODAS as linhas da nota e não tem
            //     item colapsável — o grid É o lote inteiro.
            //  3. A edição de rascunho reclassifica por definição: a conta antiga
            //     nunca sobrevive, então comparar conta não identifica nada.
            //  4. Mestre de rateio e registros de rateio continuam protegidos
            //     pelos dois `return false` acima.
            //
            // O recorte `isLoteDraftCommit` é OBRIGATÓRIO: sem ele, um lote COMUM
            // com item colapsado perderia registro — que é justamente o risco que
            // o fallback por contagem tentava evitar.
            // SUBSTITUIÇÃO PAR A PAR NO RASCUNHO (Fábio, 14/12/2026).
            //
            // ANTES: `if (isLoteDraftCommit) return true` — em rascunho, inativava
            // TODO registro antigo, inclusive o que o usuário acabou de EXCLUIR.
            // Efeito medido na NF 146527: ele excluiu 1 item, salvou, o toast
            // disse "20 registros", e o item continuou na tela — porque o antigo
            // dele não foi inativado. Cada nova tentativa empilhava 20 inativos.
            //
            // AGORA: inativa só o antigo que TEM SUCESSOR entre os payloads
            // criados. O excluído não tem sucessor, então ele sai da tela.
            //
            // Identidade do sucessor: (valor, conta). O rascunho reclassifica o
            // item, logo a CONTA muda e não serve sozinha; e o valor sozinho
            // colide (dois itens de R$ 57,48 nesta mesma nota). O par casa.
            // (O ramo do rascunho que comparava (valor|conta) saiu: era a mesma
            //  armadilha da conta invertida. O fallback por contagem também saiu.
            //  Vale a regra única abaixo.)
            if (
              existingRateioMasterRecordRef.current &&
              String(existingRateioMasterRecordRef.current.id) === oldId
            ) {
              return false
            }
            const orig = originalRecordsMapRef.current.get(oldId)
            if (orig && (orig as any).is_rateio_master) return false
            const mapped = existingRecordsMapRef.current.get(oldId)

            // EXCLUSÃO DE ITEM — A REGRA CORRIGIDA (Fábio, 14/12/2026).
            //
            // O que estava aqui comparava a CONTA e caía num fallback por
            // contagem. Os dois erram exatamente no caso de EXCLUSÃO: o item que
            // o usuário apagou não tem conta no grid, então caía no fallback
            // `payloadsToCreate.length >= existingRecordIdsRef.length`, que com
            // 21 antigos e 20 novos dá FALSE — e o registro EXCLUÍDO era o único
            // preservado. Provado nos dados reais da NF 146527: inativados 20,
            // preservados 1 = exatamente o item que ele tentou excluir 3 vezes.
            //
            // A conta nunca foi a identidade certa: ela muda no de-para e, quando
            // o item é excluído, desaparece do grid. Como chave, ela faz o
            // excluído escapar por definição.
            if (!loteTemParcelas) {
              // Grade mostra TODAS as linhas: o conjunto do lote é o conjunto do
              // grid. Quem está no grid virou payload novo; quem não está foi
              // excluído. Nos dois casos o antigo sai. Só o rateio fica de fora.
              return true
            }
            //
            // Aqui era `return submittedContas.has(mapped.conta)`: só apagava o
            // registro antigo se a CONTA dele estivesse no grid. Mas a conta muda
            // justamente quando o usuário corrige o de-para do item: o rascunho
            // nasce na 99991010 (Transitória a Pagar) e a linha editada vai para
            // a conta real (ex.: 3003410 Guaraná 2L). Nenhuma conta casa -> nada
            // é apagado -> o lote fica com o DOBRO (6 rascunhos + 6 novos) e os
            // antigos aparecem como "Pendente conferência" na tela de Lançamentos.
            //
            // A conta não identifica o registro; o ID identifica. Na edição, todo
            // registro em `existingRecordIdsRef` pertence ao lote que está sendo
            // substituído — é exatamente o conjunto que os novos payloads
            // substituem. Mantém-se a cirurgia só para o que NÃO veio do lote:
            // mestre de rateio e registros de rateio ficam de fora (acima).
            //
            // A guarda de LOTE continua: este bloco só roda em `isEditing`, e
            // `existingRecordIdsRef` é preenchido com os registros carregados
            // pelo lote em edição — nunca com registros de outro lançamento.
            // LOTE PARCELADO — aqui a conta ainda é a ponte entre a linha da grade
            // (que agrupa N parcelas) e os N registros. Mas o desfecho é o mesmo:
            //   - conta no grid  -> substituído pelo payload novo -> sai
            //   - conta fora     -> item excluído da grade        -> sai
            // O fallback por contagem saiu de vez: era ele que preservava o item
            // excluído (21 antigos, 20 novos -> false -> o excluído sobrevivia).
            return true
          })

          // INATIVAR, NÃO APAGAR (Fábio, 09/12/2026).
          //
          // A regra da casa é clara: nunca deletar — inativar com trilha. Este
          // laço fazia `deleteLancamentoMutateAsync` (hard delete) em TODO
          // registro antigo do lote, sem deixar rastro nem possibilidade de
          // conferência. Agora é `ativo = false` com a observação dizendo o
          // motivo e a data, que é o mesmo padrão de SKU/produto/conta.
          //
          // O que muda na prática: a linha some da tela (os filtros usam
          // `ativo = true`) e o histórico fica na base para auditoria.
          //
          // A limpeza de rollback (create que falhou no meio) continua com
          // delete de verdade: ali o registro nasceu nesta gravação e nunca
          // existiu para o usuário — inativar deixaria lixo invisível.
          for (const oldId of idsToDelete) {
            try {
              await pb.collection('lancamentos').update(
                oldId,
                {
                  // SEM `editado` (Fábio, 14/12/2026). A marca dizia "passou por
                  // aqui", mas o efeito era outro: `editado` é o que BLOQUEIA o
                  // próximo save de reescrever o registro. Resultado medido: o
                  // usuário salvava, não mudava nada, tentava de novo — e cada
                  // tentativa empilhava mais 20 inativos na nota.
                  // A trilha real é `ativo=false` + o `updated` do PocketBase.
                  ativo: false,
                },
                { requestKey: null },
              )
            } catch (delErr) {
              deleteFailed = true
              console.warn(`Erro ao inativar registro anterior ${oldId}:`, delErr)
            }
          }
          if (idsToDelete.length > 0) {
            try {
              invalidateSummaryCache()
            } catch {
              /* invalidação do resumo não pode quebrar a escrita */
            }
          }

          if (deleteFailed) {
            toast({
              variant: 'destructive',
              title: 'Erro ao excluir lançamentos antigos',
              description:
                'Os novos lançamentos foram criados, mas não foi possível remover os registros anteriores. Tente novamente.',
              action: (
                <ToastAction
                  altText="Tentar novamente"
                  onClick={() => commitPayloads(payloadsToCreate)}
                >
                  Tentar novamente
                </ToastAction>
              ),
            })
            setIsSaving(false)
            return
          }
        }
      }

      // HONESTIDADE DO SUCESSO (Fábio, 23/11/2026): o toast conta o que foi
      // GRAVADO, nunca o que foi montado. Antes ele usava `payloadsToCreate.length`,
      // então um save que não gravou nada ainda anunciava "lote criado".
      const registrosGravados = gravouAtomico
        ? createdIds.length + alteradosAtomico
        : isSingleRecordEdit
          ? existingRecordIdsRef.current.length
          : createdIds.length
      // O recorte `!isEditing` é obrigatório: na edição por PARCELA o save faz
      // PATCH in-place e não cria registro nenhum, então `createdIds` fica vazio
      // por desenho. Sem este recorte a guarda acusaria "Nada foi gravado" num
      // save que funcionou. Ela existe para pegar a CRIAÇÃO que pula tudo.
      if (!isEditing && !isSingleRecordEdit && registrosGravados === 0) {
        toast({
          variant: 'destructive',
          title: 'Nada foi gravado',
          description:
            'O formulário não enviou nenhum registro ao servidor. Nada foi criado — revise as linhas e salve novamente.',
        })
        setIsSaving(false)
        return
      }
      toast({
        title: isDraftEdit ? 'Alterações salvas' : 'Lançamento salvo com sucesso',
        description: isDraftEdit
          ? 'Lançamento atualizado com sucesso e mantido na fila de conferência.'
          : isEditing
            ? `Lançamento atualizado com sucesso (${registrosGravados} registros).`
            : `Lote de ${registrosGravados} lançamentos criado com sucesso.`,
      })

      if (onSavedCompromisso) {
        try {
          onSavedCompromisso()
        } catch {
          /* intentionally ignored */
        }
      }

      // Item 2: Upsert idempotente em favorecidos_aprendidos quando importedEnvelopeRef.current existe e é guia
      try {
        const env = importedEnvelopeRef.current
        const rawTipo = String(env?.tipoDocumento || '')
          .toLowerCase()
          .trim()
        const isTaxGuide =
          Boolean(TAX_GUIDE_FAVORECIDO_MAP[rawTipo]) ||
          ['das', 'darf', 'dare', 'inss', 'iss'].includes(rawTipo)

        if (env && (isTaxGuide || rawTipo)) {
          // Determinar favorecido e favorecido_id salvos
          const effectiveFavId = (header.favorecido || lines[0]?.fornecedor_id || '').trim()
          let effectiveFavNome = ''

          if (effectiveFavId) {
            const opt =
              combinedFavorecidosOptions.find((o) => o?.value === effectiveFavId) ||
              knownFavorecidosRef.current.get(effectiveFavId)
            if (opt?.label) {
              effectiveFavNome = opt.label
            } else {
              try {
                const rec = await pb
                  .collection('fornecedores')
                  .getOne(effectiveFavId, { requestKey: null })
                effectiveFavNome = rec.nome || rec.razao_social || effectiveFavId
              } catch (_) {
                effectiveFavNome = effectiveFavId
              }
            }
          }

          // Resolver filial destinatária caso tipo seja iss
          let filialClean = ''
          if (rawTipo === 'iss') {
            const filialNome = String(header.filial || '')
              .trim()
              .toLowerCase()
            const foundFilial = (
              rawFiliais as Array<{ id: string; nome: string; cnpj?: string }>
            ).find(
              (f) =>
                String(f.nome || '')
                  .trim()
                  .toLowerCase() === filialNome ||
                String(f.id || '') === String(header.filial || ''),
            )
            filialClean =
              (foundFilial?.cnpj || env.destinatario_cnpj || '').replace(/\D/g, '') ||
              foundFilial?.id ||
              ''
          }

          const emitClean = (env.emitente_cnpj || '').replace(/\D/g, '')
          const chaveOrigem =
            rawTipo === 'iss'
              ? filialClean || emitClean || env.destinatario_cnpj || ''
              : emitClean || env.chave_acesso || env.numero_nf || ''

          // Capturar conta_id, conta_nome e unidade_medida da primeira linha (item/unidade aprendidos por tipo de guia)
          const firstLine = lines[0]
          const effectiveContaId = (firstLine?.conta || '').trim()
          let effectiveContaNome = ''
          if (effectiveContaId) {
            const opt = planoContasOptions.find((o) => o?.value === effectiveContaId)
            effectiveContaNome = opt?.label || ''
          }
          const effectiveUnidade = (firstLine?.unidade_medida || '').trim()

          if (effectiveFavId && chaveOrigem && rawTipo) {
            const filterQuery = `tipo_documento = "${rawTipo}" && chave_origem = "${chaveOrigem}"`
            const existingList = await pb.collection('favorecidos_aprendidos').getList(1, 1, {
              filter: filterQuery,
              requestKey: null,
            })

            const itemData: Record<string, any> = {}
            if (effectiveContaId) {
              itemData.conta_id = effectiveContaId
            }
            if (effectiveContaNome) {
              itemData.conta_nome = effectiveContaNome
            }
            if (effectiveUnidade) {
              itemData.unidade_medida = effectiveUnidade
            }

            if (existingList.items.length > 0) {
              const existingRecord = existingList.items[0]
              const currentCount = Number(existingRecord.uso_count) || 1
              await pb.collection('favorecidos_aprendidos').update(
                existingRecord.id,
                {
                  favorecido_id: effectiveFavId,
                  favorecido: effectiveFavNome || effectiveFavId,
                  uso_count: currentCount + 1,
                  ...itemData,
                },
                { requestKey: null },
              )
            } else {
              await pb.collection('favorecidos_aprendidos').create(
                {
                  tipo_documento: rawTipo,
                  chave_origem: chaveOrigem,
                  favorecido: effectiveFavNome || effectiveFavId,
                  favorecido_id: effectiveFavId,
                  uso_count: 1,
                  ...itemData,
                },
                { requestKey: null },
              )
            }
          }
        }
      } catch (learnedErr) {
        console.warn(
          '[LancamentoLote] Falha ao gravar favorecidos_aprendidos (fail silent):',
          learnedErr,
        )
      }

      // Camada 2: Registrar exemplo validado silenciosamente se o lote veio de importação com hash_documento
      const importedEnvelope = importedEnvelopeRef.current
      if (importedEnvelope && importedEnvelope.hash_documento) {
        try {
          // Atualiza o envelope com as edições confirmadas pelo usuário
          const validatedEnvelope = {
            ...importedEnvelope,
            numero_nf: header.documento || importedEnvelope.numero_nf,
            data_emissao: header.data || importedEnvelope.data_emissao,
            vencimento: header.vencimento_lote || importedEnvelope.vencimento,
            codigo_barras: header.codigo_barras || importedEnvelope.codigo_barras,
          }
          pb.send('/backend/v1/import/nfe-pdf/exemplo', {
            method: 'POST',
            body: {
              hash_documento: importedEnvelope.hash_documento,
              tipo_documento: importedEnvelope.tipoDocumento || 'outro',
              chave_emitente: importedEnvelope.emitente_cnpj || '',
              envelope: validatedEnvelope,
            },
          }).catch((exErr) => {
            console.debug('[LancamentoLote] Registro silencioso de exemplo validado:', exErr)
          })
        } catch (silentErr) {
          console.debug('[LancamentoLote] Falha silenciosa ao registrar exemplo:', silentErr)
        }
      }

      onClose()
    } catch (err) {
      console.error('Erro ao salvar lote de lançamentos:', err)

      // Oriented message for totalizadora / 9999 validation error
      const rawErrMsg =
        (err &&
        typeof err === 'object' &&
        'message' in err &&
        typeof (err as any).message === 'string'
          ? (err as any).message
          : '') +
        ' ' +
        (err && typeof err === 'object' && (err as any).response?.data
          ? JSON.stringify((err as any).response.data)
          : '')
      const isTotalizadora =
        /totalizadora/i.test(rawErrMsg) ||
        /subcontas ativas/i.test(rawErrMsg) ||
        /9999/i.test(rawErrMsg)

      if (isTotalizadora) {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description:
            'Conta totalizadora não pode receber valores. Selecione uma conta analítica.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => commitPayloads(payloadsToCreate)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar lançamento',
          description: obterMensagemErroUnificada(
            err,
            isEditing
              ? 'Erro ao salvar lançamento: os dados originais foram preservados.'
              : 'Erro ao salvar lançamento. Verifique os dados e tente novamente.',
          ),
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => commitPayloads(payloadsToCreate)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      }
    } finally {
      setIsSaving(false)
    }
  }

  return { handleSave, commitPayloads }
}
