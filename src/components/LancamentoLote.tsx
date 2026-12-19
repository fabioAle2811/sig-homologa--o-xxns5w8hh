import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import ReactDOM from 'react-dom'
import { aplicarAncorasDeVencimento } from '@/lib/parcelas-vencimento'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'

import { Collapsible, CollapsibleTrigger, CollapsibleContent } from '@/components/ui/collapsible'
import { RateioBloco } from './RateioBloco'
import { FILIAIS_RATEIO_MAPEAMENTO, type FilialRateio } from '@/services/lancamentosRateio'
import pb from '@/lib/pocketbase/client'
import { toast } from '@/hooks/use-toast'
import {
  useCreateLancamento,
  useUpdateLancamento,
  useDeleteLancamento,
} from '@/hooks/use-lancamentos'
import { type PossibleDuplicateMatch } from '@/services/lancamentos'
import useRealtime from '@/hooks/use-realtime'
import { fetchFormasPgto } from '@/services/formas-pgto'
import type { FormaPgto } from '@/types/cadastros'
import type { RecordModel } from 'pocketbase'
import { ChevronDown, X } from 'lucide-react'

import {
  invalidateModalPlanoContasCache,
  subscribeModalPlanoContasInvalidation,
} from '@/lib/cache-invalidations'
export { invalidateModalPlanoContasCache }

// Cache em memória compartilhado do plano de contas para o modal de lançamentos (TTL reduzido para 60s)
let modalPlanoContasCache: { items: RecordModel[]; timestamp: number } | null = null
const MODAL_PLANO_CACHE_TTL = 60 * 1000 // 60 segundos

// Inscreve a limpeza do cache local no centralizador de invalidações
subscribeModalPlanoContasInvalidation(() => {
  modalPlanoContasCache = null
})

// Invalidações de cache por favorecido vivem em módulo folha (quebra o ciclo
// de importação LancamentoLote ↔ pages/Favorecidos). Re-exports de compatibilidade.
export {
  invalidateFavorecidoFormaCache,
  invalidateFavorecidoFilialCache,
} from '@/lib/favorecido-cache'
import {
  invalidateFavorecidoFilialCache,
  setGlobalFavorecidoFormaCache,
  clearGlobalFavorecidoFormaCacheIfCurrent,
  type FavorecidoFormaCacheEntry,
} from '@/lib/favorecido-cache'

async function getCachedPlanoContasModal(forceRefresh = false): Promise<RecordModel[]> {
  const now = Date.now()

  // Se não foi forçado e o cache existe e ainda não venceu o TTL, verifica se houve alguma atualização recente no plano de contas
  if (
    !forceRefresh &&
    modalPlanoContasCache &&
    now - modalPlanoContasCache.timestamp < MODAL_PLANO_CACHE_TTL &&
    modalPlanoContasCache.items.length > 0
  ) {
    let isStale = false
    try {
      const recentList = await pb.collection('plano_contas_itens').getList<RecordModel>(1, 1, {
        sort: '-updated',
        fields: 'id,updated',
        requestKey: null,
      })
      if (recentList.items.length > 0 && recentList.items[0].updated) {
        const lastUpdatedMs = new Date(recentList.items[0].updated).getTime()
        if (!isNaN(lastUpdatedMs) && lastUpdatedMs > modalPlanoContasCache.timestamp) {
          isStale = true
        }
      }
    } catch (checkErr) {
      // Se falhar a verificação de frescura, degrada silenciosamente para o cache em memória existente
      console.warn(
        '[LancamentoLote] Falha ao verificar frescura do cache do plano de contas:',
        checkErr,
      )
    }

    if (!isStale) {
      return modalPlanoContasCache.items
    }
  }

  let records: RecordModel[] = []
  try {
    // 13/11/2026 — `expand` REMOVIDO. Media 160-470ms por chamada contra 80-90ms
    // sem ele, e NADA que ele trazia era usado:
    //   · conta_pai.nome → já resolvido por `recordsById` no legend abaixo
    //   · unidade_padrao → `unidade_padrao_sigla`/`_nome` são GRAVADOS no mapa e
    //                      nunca LIDOS (medido no bundle: 1 ocorrência cada,
    //                      ambas no próprio map.set)
    records = await pb.collection('plano_contas_itens').getFullList<RecordModel>({
      filter: 'ativo = true',
      sort: 'codigo',
      requestKey: null,
    })
  } catch (semExpandErr) {
    console.warn('[LancamentoLote] Erro ao buscar itens do plano de contas:', semExpandErr)
    records = []
  }
  modalPlanoContasCache = { items: records, timestamp: now }
  return records
}
import { FILIAIS, type LancamentoCreate } from '@/types/lancamentos'
import { Loader2, Upload, Copy, FileText, Lock, AlertTriangle } from 'lucide-react'
export { FavorecidoDialog } from './lancamento-lote/FavorecidoDialogSobDemanda'
import { favorecidosService } from '@/services/favorecidos'
import * as tiposFavorecidoService from '@/services/tiposFavorecido'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { obterMensagemErroUnificada } from '@/lib/erro-utils'
import { avaliarDataAtipica } from '@/lib/data-atipica'
import {
  addMonthsClamped,
  calculateCreditCardVencimento,
  calculateCreditCardParcelaVencimento,
  recalculateFollowingInstallments,
  calculateInstallmentCascade,
  type RawContaPagamentoItem,
  type InstallmentCascadeParams,
  type InstallmentLineInput,
  type ComputedParcela,
} from '@/lib/cartao-vencimento'
export {
  addMonthsClamped,
  calculateCreditCardVencimento,
  calculateCreditCardParcelaVencimento,
  recalculateFollowingInstallments,
  calculateInstallmentCascade,
  type RawContaPagamentoItem,
  type InstallmentCascadeParams,
  type InstallmentLineInput,
  type ComputedParcela,
}
import type { Favorecido, FavorecidoCreateInput } from '@/types/favorecidos'
import type { TipoFavorecido } from '@/types/tiposFavorecido'
import { ToastAction } from '@/components/ui/toast'
import { cn } from '@/lib/utils'

// Onda 3a (16/12/2026): tipos, funções puras e SimpleCombobox moram em ./lancamento-lote/.
// Os reexports mantêm a API deste módulo para quem já importava daqui.
export * from './lancamento-lote/tipos'
export * from './lancamento-lote/utilitarios'
export * from './lancamento-lote/SimpleCombobox'
import { useAplicarXml, type NFeImportResult } from './lancamento-lote/useAplicarXml'
import { useCarregarLote } from './lancamento-lote/useCarregarLote'
import { montarSalvarLote } from './lancamento-lote/salvarLote'
import { LoteCabecalho } from './lancamento-lote/LoteCabecalho'
import { LoteGradeItens } from './lancamento-lote/LoteGradeItens'
import { LoteGradeParcelas } from './lancamento-lote/LoteGradeParcelas'
import { LoteResumoLateral } from './lancamento-lote/LoteResumoLateral'
import { LoteConferencia } from './lancamento-lote/LoteConferencia'
import { LoteDialogos } from './lancamento-lote/LoteDialogos'
import type {
  ComboboxOption,
  GridLine,
  HeaderState,
  LancamentoLoteProps,
} from './lancamento-lote/tipos'
import {
  calculateValorKg,
  createEmptyGridLine,
  extractRelationId,
  filterContasPagamento,
  opcoesContasLancaveis,
  vencimentosDaGradePeloVcto,
  formatCurrency,
  formatCurrencyBR,
  formatWeight,
  formatWeightBR,
  getInitialHeaderState,
  normalizeSearchText,
  parseCurrencyBR,
  parseExpression,
  parseWeightBR,
  resolveContaPadraoParaForma,
} from './lancamento-lote/utilitarios'
import { SimpleCombobox } from './lancamento-lote/SimpleCombobox'

// NF "JÁ IMPORTADA" NA IMPORTAÇÃO DE XML/PDF (Fábio, 18/12/2026).
// Antes: a busca pela chave de acesso contava também lançamentos INATIVOS (estornados,
// limpeza de teste) e, ao achar, mostrava um aviso discreto que sumia sozinho — a tela
// voltava vazia e parecia que nada tinha acontecido (teste da 3c-3, NF 30447). A
// checagem do salvar (findPossibleDuplicates) já ignorava inativos; agora as duas
// seguem a mesma regra, e o aviso fica na tela, dizendo qual lançamento já existe.
async function buscarLancamentoAtivoDaChave(chave: string): Promise<{
  documento?: string
  valor?: number
  vencimento?: string
  registros?: number
} | null> {
  if (!chave) return null
  try {
    // Uma NF vira vários registros (item x parcela): o total que o operador reconhece
    // é a SOMA de todos os ativos da chave, não o valor do primeiro (teste 18/12:
    // NF 867520 mostrava R$ 8,19 de um item em vez de R$ 642,27 da nota).
    const res = await pb.collection('lancamentos').getList(1, 500, {
      filter: `chave_acesso = "${chave.replace(/"/g, '\\"')}" && ativo = true`,
      fields: 'documento,valor,vencimento',
      sort: 'vencimento',
      requestKey: null,
    })
    if (!res.items.length) return null
    const regs = res.items as unknown as {
      documento?: string
      valor?: number
      vencimento?: string
    }[]
    const total = Math.round(regs.reduce((a, r) => a + (Number(r.valor) || 0), 0) * 100) / 100
    return {
      documento: regs[0].documento,
      valor: total,
      vencimento: regs[0].vencimento,
      registros: res.totalItems,
    }
  } catch (_) {
    // Checagem é auxiliar: se falhar, não bloqueia a importação.
    return null
  }
}

function avisarNfJaLancada(
  reg: { documento?: string; valor?: number; vencimento?: string; registros?: number },
  importarMesmoAssim: () => void,
) {
  const venc = reg.vencimento
    ? String(reg.vencimento).slice(0, 10).split('-').reverse().join('/')
    : ''
  const partes = [
    reg.documento ? `NF ${reg.documento}` : '',
    typeof reg.valor === 'number' ? `total ${formatCurrencyBR(reg.valor)}` : '',
    venc ? `1º vencimento ${venc}` : '',
  ].filter(Boolean)
  toast({
    variant: 'destructive',
    duration: 60000,
    title: 'Esta NF-e já está lançada',
    description: `Já existe lançamento ativo com esta chave de acesso${partes.length ? ` (${partes.join(' · ')})` : ''}. Nada foi preenchido.`,
    action: (
      <ToastAction altText="Importar mesmo assim" onClick={importarMesmoAssim}>
        Importar mesmo assim
      </ToastAction>
    ),
  })
}

export function LancamentoLote({
  open,
  onClose,
  editLoteId,
  duplicateLoteId,
  editSeriesId,
  editSeriesFrom,
  autoImport,
  defaultTipoLancamento,
  defaultFavorecidoId,
  defaultPlanoContaId,
  defaultDescricao,
  defaultValor,
  defaultVencimento,
  compromissoId,
  onSavedCompromisso,
}: LancamentoLoteProps) {
  const [searchParams] = useSearchParams()
  const useEditorV2 = searchParams.get('parcelas') === 'v2'

  const [header, setHeader] = useState<HeaderState>(() => getInitialHeaderState(defaultVencimento))
  const [lines, setLines] = useState<GridLine[]>([createEmptyGridLine()])
  const [favorecidoMode, setFavorecidoMode] = useState<'unico' | 'multiplos'>('unico')
  const [headerErrors, setHeaderErrors] = useState<Record<string, string>>({})
  const [lineErrors, setLineErrors] = useState<Record<string, Record<string, string>>>({})
  const [informacoesAdicionaisOpen, setInformacoesAdicionaisOpen] = useState<boolean>(false)

  // Rateio controlado
  const [rateioAtivo, setRateioAtivo] = useState<boolean>(false)

  // ESPELHO do Qtd/Peso (Fábio, 15/11/2026) — cache de SKUs com o FCCE e a
  // unidade de consumo, para a grade mostrar `120 Unid = 5,400 Kg` ao lado do
  // campo. A conta do plano só guarda origem_id; esses dois campos vivem no SKU.
  const skuEspelhoRef = useRef<
    Map<string, { fator_conversao_compra: number | null; unidade_consumo: string | null }>
  >(new Map())

  useEffect(() => {
    if (!open) return
    let vivo = true
    void (async () => {
      try {
        const lista = await pb.collection('skus').getFullList({
          filter: 'ativo = true',
          fields: 'id,fator_conversao_compra,unidade_consumo',
          requestKey: null,
        })
        if (!vivo) return
        const m = new Map<
          string,
          { fator_conversao_compra: number | null; unidade_consumo: string | null }
        >()
        for (const s of lista) {
          m.set(String(s.id), {
            fator_conversao_compra:
              typeof s.fator_conversao_compra === 'number' ? s.fator_conversao_compra : null,
            unidade_consumo: s.unidade_consumo ? String(s.unidade_consumo) : null,
          })
        }
        skuEspelhoRef.current = m
      } catch (err) {
        console.warn('[LancamentoLote] espelho: falha ao carregar SKUs:', err)
      }
    })()
    return () => {
      vivo = false
    }
  }, [open])
  const [rateioPercentuais, setRateioPercentuais] = useState<Record<string, number>>({})
  const [isRateioParcelaEdit, setIsRateioParcelaEdit] = useState<boolean>(false)
  // Hospedeiro do quadro de parcelas na coluna da esquerda, ao lado do rateio.
  // O bloco continua declarado no painel, mas é renderizado neste nó via portal.
  const [parcelasHost, setParcelasHost] = useState<HTMLDivElement | null>(null)
  // Host da grade de parcelas NA EDIÇÃO (10/12/2026).
  // Na criação o card vai para `parcelasHost` (dentro do bloco de rateio).
  // Na edição esse bloco não existe, então o host precisa de um ref próprio:
  // usar o MESMO setter nos dois lugares fazia o React alternar entre dois
  // elementos (um de 5px e outro com o card) e a grade nunca aparecia.
  const [parcelasHostEdicao, setParcelasHostEdicao] = useState<HTMLDivElement | null>(null)
  // 13/11/2026 — dois blocos que empurravam a grade saem da coluna esquerda e passam
  // a viver no espaço morto abaixo de "Resumo do Lançamento" (277 x 329px).
  // Nada do cabeçalho muda: os 8 campos seguem em uma linha, com as larguras originais.
  const [conferenciaHost, setConferenciaHost] = useState<HTMLDivElement | null>(null)
  const [parcelasCamposHost, setParcelasCamposHost] = useState<HTMLDivElement | null>(null)

  // LOTE RATEADO É SOMENTE LEITURA (Fábio, 16/11/2026).
  //
  // Um lote rateado é um MESTRE com o valor total + FILHOS com as partes por
  // filial. Editar pela tela comum apaga e recria os filhos SEM
  // `origem_rateio`, e o mestre continua ativo com o total — o valor DOBRA.
  // Provado: rateio de R$ 100 terminou com R$ 200 ativos.
  //
  // Rateio é decisão de ORIGEM: para alterar, exclua e refaça.
  const [loteRateado, setLoteRateado] = useState(false)

  // Estado para indicar feedback visual de erro na expressão (shake/borda vermelha por 300ms)
  // Chave: `${lineId}_peso` ou `${lineId}_valor_total`
  const [expressionErrors, setExpressionErrors] = useState<Record<string, boolean>>({})

  const triggerExpressionError = useCallback((key: string) => {
    setExpressionErrors((prev) => ({ ...prev, [key]: true }))
    setTimeout(() => {
      setExpressionErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
    }, 300)
  }, [])

  // Options states
  const [formasPgto, setFormasPgto] = useState<FormaPgto[]>([])
  const [loadingFormasPgto, setLoadingFormasPgto] = useState<boolean>(false)
  const [formasPgtoError, setFormasPgtoError] = useState<boolean>(false)

  const [favorecidosOptions, setFavorecidosOptions] = useState<ComboboxOption[]>([])
  const defaultFavorecidosOptionsRef = useRef<ComboboxOption[]>([])
  const [loadingFavorecidos, setLoadingFavorecidos] = useState<boolean>(false)
  const [favorecidosTotalCount, setFavorecidosTotalCount] = useState<number>(0)
  const [extraFavorecidoOption, setExtraFavorecidoOption] = useState<ComboboxOption | null>(null)
  const [extraLineFavorecidoOptions, setExtraLineFavorecidoOptions] = useState<
    Map<string, ComboboxOption>
  >(new Map())
  const knownFavorecidosRef = useRef<Map<string, ComboboxOption>>(new Map())
  const fetchingFavorecidoIdsRef = useRef<Set<string>>(new Set())

  // Favorecido inline dialog state
  const [favorecidoDialogOpen, setFavorecidoDialogOpen] = useState<boolean>(false)
  const [favorecidoDialogMode, setFavorecidoDialogMode] = useState<'create' | 'edit'>('create')
  const [favorecidoEditingRecord, setFavorecidoEditingRecord] = useState<Favorecido | null>(null)
  const [favorecidoDialogTargetField, setFavorecidoDialogTargetField] = useState<'header' | string>(
    'header',
  )
  const [favorecidoIsSubmitting, setFavorecidoIsSubmitting] = useState<boolean>(false)
  const [favorecidoIsLoadingRecord, setFavorecidoIsLoadingRecord] = useState<boolean>(false)
  const [tiposFavorecidoList, setTiposFavorecidoList] = useState<TipoFavorecido[]>([])
  const tiposFavorecidoMap = useMemo(() => {
    const map = new Map<string, TipoFavorecido>()
    for (const t of tiposFavorecidoList) {
      if (t && t.id) {
        map.set(t.id, t)
      }
    }
    return map
  }, [tiposFavorecidoList])

  const [rawContasPagamento, setRawContasPagamento] = useState<
    Array<{
      id: string
      nome: string
      tipo: string
      dia_vencimento?: number
      dia_fechamento?: number
      filiais?: string[]
    }>
  >([])
  const [loadingContasPagamento, setLoadingContasPagamento] = useState<boolean>(false)
  const [extraContaPagamentoOption, setExtraContaPagamentoOption] = useState<ComboboxOption | null>(
    null,
  )

  const [conferentesOptions, setConferentesOptions] = useState<ComboboxOption[]>([])
  const [loadingConferentes, setLoadingConferentes] = useState<boolean>(false)
  const [extraConferenteOption, setExtraConferenteOption] = useState<ComboboxOption | null>(null)

  const [filiaisOptions, setFiliaisOptions] = useState<string[]>([...FILIAIS])
  const [rawFiliais, setRawFiliais] = useState<
    Array<{
      id: string
      nome: string
      conta_padrao?: string
      cor_identificacao?: string
    }>
  >([])
  const [loadingFiliais, setLoadingFiliais] = useState<boolean>(false)

  const resolveFilialIdFromLabel = useCallback(
    (label: string | null | undefined): string | null => {
      if (!label) return null
      const trimmed = label.trim()
      if (!trimmed) return null

      // PASSO 2: ANTES de qualquer comparação de nome, consultar o novo mapeamento rótulo->nome oficial.
      // Quando o rótulo está mapeado, resolver o id buscando o NOME OFICIAL exato na coleção de filiais.
      // PASSO 3: O resolver NUNCA resolve por correspondência parcial ou por prefixo de nome.
      // Se o nome oficial mapeado não existir na coleção, retornar null (vazio) em vez de adivinhar filial parecida.
      const nomeOficialMapeado = FILIAIS_RATEIO_MAPEAMENTO[trimmed as FilialRateio]
      if (nomeOficialMapeado) {
        const hitOficial = rawFiliais.find((f) => f.nome === nomeOficialMapeado)
        return hitOficial?.id ?? null
      }

      // Fallback atual quando o rótulo não estiver no mapeamento:
      // id cru, nome exato, nome case/trim-insensitive, nome normalizado
      const norm = (s: string) =>
        s
          .toLowerCase()
          .trim()
          .replace(/[^a-z0-9]+/g, '-')
      const target = norm(trimmed)
      const hit = rawFiliais.find(
        (f) =>
          f.id === trimmed ||
          f.nome === trimmed ||
          f.nome.toLowerCase().trim() === trimmed.toLowerCase() ||
          norm(f.nome) === target,
      )
      return hit?.id ?? null
    },
    [rawFiliais],
  )

  const [unidadesMedidaOptions, setUnidadesMedidaOptions] = useState<ComboboxOption[]>([])
  const [loadingUnidadesMedida, setLoadingUnidadesMedida] = useState<boolean>(false)

  const [planoContasOptions, setPlanoContasOptions] = useState<ComboboxOption[]>([])
  const [loadingPlanoContas, setLoadingPlanoContas] = useState<boolean>(false)
  const [planoContasMap, setPlanoContasMap] = useState<
    Map<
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
        habilita_lancamentos?: boolean | null
        apura_custo_medio?: boolean
        comportamento_item?: string | null
      }
    >
  >(new Map())

  // Cache favorecidoId -> ids de planos_contas
  // Estrutura do Map: favorecidoId => { status: 'loading' | 'loaded' | 'error', ids: string[] }
  const [favorecidoPlanosCache, setFavorecidoPlanosCache] = useState<
    Map<string, { status: 'loading' | 'loaded' | 'error'; ids: string[] }>
  >(new Map())
  const favorecidoPlanosCacheRef = useRef<
    Map<string, { status: 'loading' | 'loaded' | 'error'; ids: string[] }>
  >(new Map())
  useEffect(() => {
    favorecidoPlanosCacheRef.current = favorecidoPlanosCache
  }, [favorecidoPlanosCache])

  // Cache favorecidoId -> forma padrão (meio_pagamento_padrao)
  const favorecidoFormaCache = useRef<Map<string, FavorecidoFormaCacheEntry>>(new Map())

  useEffect(() => {
    setGlobalFavorecidoFormaCache(favorecidoFormaCache.current)
    return () => {
      clearGlobalFavorecidoFormaCacheIfCurrent(favorecidoFormaCache.current)
    }
  }, [])

  const invalidateLocalFavorecidoFormaCache = useCallback((favorecidoId?: string) => {
    if (favorecidoId) {
      favorecidoFormaCache.current.delete(favorecidoId)
    } else {
      favorecidoFormaCache.current.clear()
    }
  }, [])

  const formasPgtoRef = useRef<FormaPgto[]>([])
  useEffect(() => {
    formasPgtoRef.current = formasPgto
  }, [formasPgto])

  const fetchFavorecidoFormaPgto = useCallback(
    async (favorecidoId: string, target: 'header' | { lineId: string }): Promise<string | null> => {
      const id = (favorecidoId || '').trim()
      if (!id) return null

      // Se o usuário já interagiu manualmente com o campo Forma de Pgto, NÃO sobrescrever
      if (target === 'header' && userInteractedTipoRef.current) {
        return null
      }

      const cached = favorecidoFormaCache.current.get(id)
      if (cached && cached.status === 'loaded') {
        if (cached.formaNome) {
          if (target === 'header' && !userInteractedTipoRef.current) {
            setHeader((prev) => ({ ...prev, tipo: cached.formaNome! }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.tipo
              return copy
            })
          }
        }
        return cached.formaNome
      }

      favorecidoFormaCache.current.set(id, {
        formaPgtoId: cached?.formaPgtoId ?? null,
        formaNome: cached?.formaNome ?? null,
        status: 'loading',
      })

      try {
        const rec = await pb.collection('fornecedores').getOne(id, {
          fields: 'id,meio_pagamento_padrao',
          requestKey: null,
        })
        const meioPagamentoPadrao = rec?.meio_pagamento_padrao
          ? extractRelationId(rec.meio_pagamento_padrao)
          : null

        let resolvedNome: string | null = null
        if (meioPagamentoPadrao) {
          let list = formasPgtoRef.current
          if (!list || list.length === 0) {
            try {
              const fetched = await fetchFormasPgto()
              if (Array.isArray(fetched)) {
                list = fetched.filter((f) => f.ativo !== false)
                formasPgtoRef.current = list
              }
            } catch {
              // fallback
            }
          }
          const match = list.find((f) => f.id === meioPagamentoPadrao)
          if (match && match.nome) {
            resolvedNome = match.nome
          }
        }

        favorecidoFormaCache.current.set(id, {
          formaPgtoId: meioPagamentoPadrao,
          formaNome: resolvedNome,
          status: 'loaded',
        })

        if (resolvedNome) {
          if (target === 'header' && !userInteractedTipoRef.current) {
            setHeader((prev) => ({ ...prev, tipo: resolvedNome! }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.tipo
              return copy
            })
          }
        }

        return resolvedNome
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao buscar forma padrão do favorecido:', id, err)
        favorecidoFormaCache.current.set(id, {
          formaPgtoId: cached?.formaPgtoId ?? null,
          formaNome: cached?.formaNome ?? null,
          status: 'error',
        })
        toast({
          variant: 'destructive',
          title: 'Não foi possível carregar as formas de pagamento',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => fetchFavorecidoFormaPgto(id, target)}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
        return null
      }
    },
    [],
  )

  const fetchFavorecidoPlanosContas = useCallback(async (favorecidoId: string) => {
    const id = (favorecidoId || '').trim()
    if (!id) return

    setFavorecidoPlanosCache((prev) => {
      const existing = prev.get(id)
      const next = new Map(prev)
      next.set(id, {
        status: 'loading',
        ids: existing?.ids ?? [],
      })
      return next
    })

    try {
      const rec = await pb.collection('fornecedores').getOne(id, {
        fields: 'id,planos_contas',
        requestKey: null,
      })
      const planosContas = Array.isArray(rec.planos_contas) ? rec.planos_contas : []
      setFavorecidoPlanosCache((prev) => {
        const next = new Map(prev)
        next.set(id, {
          status: 'loaded',
          ids: planosContas,
        })
        return next
      })
    } catch (err) {
      console.warn('[LancamentoLote] Erro ao buscar planos_contas do favorecido:', id, err)
      setFavorecidoPlanosCache((prev) => {
        const existing = prev.get(id)
        const next = new Map(prev)
        next.set(id, {
          status: 'error',
          ids: existing?.ids ?? [],
        })
        return next
      })
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar as contas do favorecido',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => fetchFavorecidoPlanosContas(id)}>
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [])

  // Realtime subscription na coleção plano_contas_itens: qualquer evento de create/update/delete invalida/zera o cache imediatamente
  useRealtime(
    'plano_contas_itens',
    useCallback(() => {
      invalidateModalPlanoContasCache()
      if (open) {
        // Se o modal estiver aberto no momento, recarrega as opções de contas na hora
        loadOptions()
      }
    }, [open]),
  )

  // Loading states
  const [loadingEditData, setLoadingEditData] = useState<boolean>(false)
  const [isSaving, setIsSaving] = useState<boolean>(false)
  const [isVctoLoteAuto, setIsVctoLoteAuto] = useState<boolean>(false)
  const [isSeriesEmpty, setIsSeriesEmpty] = useState<boolean>(false)
  const [isLiquidado, setIsLiquidado] = useState<boolean>(false)

  // Draft state (aguardando_aprovacao = true / origem_importacao = "importacao-automatica-nfe")
  const [isDraftEdit, setIsDraftEdit] = useState<boolean>(false)
  const [draftSummary, setDraftSummary] = useState<{
    documento: string
    data: string
    chave_acesso: string
    valor: number
  } | null>(null)
  const draftOrigemImportacaoRef = useRef<string | null>(null)

  // Track existing IDs for edit mode replacement
  const existingRecordIdsRef = useRef<string[]>([])
  // FASE 1 (Fábio, 16/11/2026) — GUARDA DO LOTE SUJO.
  // Guarda se o lote em edição trouxe registros com naturezas OPOSTAS (crédito +
  // débito) ou mais de um registro para o mesmo fato. O Fábio proibiu: "as duas
  // ocorrências não podem estar juntas em um movimento — um é Crédito e outro é
  // Débito, e quando agrupadas conflitam com a Natureza do lançamento".
  // Com o filtro `ativo = true` na carga, a faxina resolve o caso dos inativos;
  // esta guarda cobre o que sobra: lote legítimo-mas-misto (ex.: venda + desconto
  // de funcionário empilhados antes do fix de 14/11).
  const loteNaturezaMistaRef = useRef<boolean>(false)
  // Mapeia os registros originais carregados para edição (id -> { conta }) para preservação cirúrgica no delete
  const existingRecordsMapRef = useRef<Map<string, { conta: string }>>(new Map())
  // RETRY IDEMPOTENTE (Fábio, 21/11/2026) — IDs criados na tentativa corrente.
  // O toast de falha de exclusão oferece "Tentar novamente", que chama
  // `commitPayloads` outra vez com a MESMA lista. Sem esta guarda, a segunda
  // passada recriaria os registros e a nota dobraria de novo. Zerado a cada
  // nova tentativa que NÃO seja repetição da mesma lista.
  const commitCreatedIdsRef = useRef<string[]>([])
  // Armazena o estado de liquidação original e lote_id dos registros carregados para edição
  const originalRecordsMapRef = useRef<
    Map<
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
    >
  >(new Map())
  // Armazena registro mestre de rateio pré-existente (se houver) para preservação de vínculos na edição
  const existingRateioMasterRecordRef = useRef<Record<string, unknown> | null>(null)
  // GRAVAÇÃO ATÔMICA (15/12/2026): true quando a abertura não consegue ligar cada par
  // linha × parcela a UM registro (dois registros na mesma posição, ou lote parcelado aberto
  // registro a registro). Aí o salvamento segue pelo caminho antigo.
  const mapaRegistrosAmbiguoRef = useRef(false)
  const existingRecorrenciaIdRef = useRef<string | null>(null)
  // Armazena IDs originais de cada linha para o modo de série (update sequencial por id)
  const seriesLineIdsMapRef = useRef<Map<string, string>>(new Map())
  // Favorecido gravado de cada registro original carregado (id do registro original -> favorecido do registro)
  const originalFavorecidoByRecordIdRef = useRef<Map<string, string>>(new Map())
  const currentLoteIdRef = useRef<string>('')
  const userInteractedTipoRef = useRef<boolean>(false)
  const userInteractedFilialRef = useRef<boolean>(false)
  // Marca se a conta de pagamento atual foi posta AUTOMATICAMENTE por mim (herança
  // da conta padrão). Só nesse caso a troca de forma pode substituí-la: conta
  // escolhida à mão pelo Fábio nunca é sobrescrita.
  const contaHerdadaRef = useRef<boolean>(false)

  // Tracking refs for auto-advance order
  const filialRef = useRef<HTMLButtonElement | null>(null)
  const quandoDataRef = useRef<HTMLInputElement | null>(null)
  const formaPgtoRef = useRef<HTMLInputElement | null>(null)
  const contaPgtoRef = useRef<HTMLInputElement | null>(null)
  const dataVctoLoteRef = useRef<HTMLInputElement | null>(null)
  const favorecidoRef = useRef<HTMLInputElement | null>(null)
  const conferenteRef = useRef<HTMLInputElement | null>(null)

  // XML & PDF Import states & refs
  const [chaveAcessoLote, setChaveAcessoLote] = useState<string | null>(null)
  const [informacoesComplementaresLote, setInformacoesComplementaresLote] = useState<string | null>(
    null,
  )
  const [isTopFiscalExpanded, setIsTopFiscalExpanded] = useState<boolean>(false)
  const [isBottomFiscalExpanded, setIsBottomFiscalExpanded] = useState<boolean>(false)
  const importedEnvelopeRef = useRef<NFeImportResult | null>(null)
  const [isImportingXml, setIsImportingXml] = useState<boolean>(false)
  const [isImportingPdf, setIsImportingPdf] = useState<boolean>(false)
  const [showReplaceDialog, setShowReplaceDialog] = useState<boolean>(false)
  const [pendingXmlText, setPendingXmlText] = useState<string | null>(null)
  const [pendingPdfDataUrl, setPendingPdfDataUrl] = useState<string | null>(null)
  const [pendingReplaceType, setPendingReplaceType] = useState<'xml' | 'pdf'>('xml')

  // Print upload states
  const [printFile, setPrintFile] = useState<File | null>(null)
  const [printPreview, setPrintPreview] = useState<string | null>(null)
  const [printError, setPrintError] = useState<string | null>(null)
  const printFileInputRef = useRef<HTMLInputElement | null>(null)

  // Possible duplicates modal states
  const [showDuplicatesDialog, setShowDuplicatesDialog] = useState<boolean>(false)
  const [duplicateMatches, setDuplicateMatches] = useState<PossibleDuplicateMatch[]>([])
  const [duplicateTotalCount, setDuplicateTotalCount] = useState<number>(0)
  const pendingPayloadsToSaveRef = useRef<LancamentoCreate[] | null>(null)

  // Duplicate NF Shock Warning states (aviso de choque de NF com rascunho automático ativo)
  const [showNfeShockDialog, setShowNfeShockDialog] = useState<boolean>(false)
  const [nfeShockMatch, setNfeShockMatch] = useState<{
    documento: string
    favorecidoNome: string
    valor: number
    parcela: string
    data: string
  } | null>(null)
  const pendingFavorecidoTextRef = useRef<{ header: string; lines: Map<string, string> }>({
    header: '',
    lines: new Map(),
  })
  const xmlFileInputRef = useRef<HTMLInputElement | null>(null)
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null)
  const dialogScrollContainerRef = useRef<HTMLDivElement | null>(null)
  // Guard refs for modal open transitions and edit fetch cancellation
  const prevOpenRef = useRef<boolean>(false)
  const editFetchCancelledRef = useRef<boolean>(false)
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  // Guard 1: Separação em-voo vs totalmente concluído
  const inFlightIdRef = useRef<string | null>(null)
  const fullyLoadedIdRef = useRef<string | null>(null)

  // Grid line elements refs: map of key `${lineId}_${field}` to element
  const gridLineRefs = useRef<Map<string, HTMLElement>>(new Map())
  const setGridRef = useCallback((key: string, el: HTMLElement | null) => {
    if (el) {
      gridLineRefs.current.set(key, el)
    } else {
      gridLineRefs.current.delete(key)
    }
  }, [])

  // Print upload helpers & validation
  const validateAndSetPrintFile = useCallback((file: File) => {
    setPrintError(null)
    const allowedTypes = ['image/png', 'image/jpeg', 'image/webp']
    if (!allowedTypes.includes(file.type)) {
      setPrintError('Formato inválido. Use PNG, JPEG ou WebP')
      return
    }
    const maxSizeBytes = 5 * 1024 * 1024 // 5 MiB
    if (file.size > maxSizeBytes) {
      setPrintError('Arquivo muito grande. Máximo 5 MiB')
      return
    }
    setPrintFile((prev) => {
      return file
    })
    setPrintPreview((prev) => {
      if (prev) {
        URL.revokeObjectURL(prev)
      }
      return URL.createObjectURL(file)
    })
  }, [])

  const handleRemovePrint = useCallback(() => {
    if (printPreview) {
      URL.revokeObjectURL(printPreview)
    }
    setPrintFile(null)
    setPrintPreview(null)
    setPrintError(null)
    if (printFileInputRef.current) {
      printFileInputRef.current.value = ''
    }
  }, [printPreview])

  const handlePrintPaste = useCallback(
    (e: React.ClipboardEvent<HTMLDivElement>) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            e.preventDefault()
            validateAndSetPrintFile(file)
            break
          }
        }
      }
    },
    [validateAndSetPrintFile],
  )

  const handlePrintDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      e.stopPropagation()
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        validateAndSetPrintFile(files[0])
      }
    },
    [validateAndSetPrintFile],
  )

  const handlePrintDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }, [])

  // Auto-advance helper: header -> Header sequence -> first grid line Item
  // Grid line sequence: item -> secao (read-only skip) -> unid -> qtd -> peso -> valor_total -> valor_kg (read-only skip) -> descricao -> tipo_mov (toggle no grupo de ações) -> remove -> next line item
  const focusField = useCallback((el: HTMLElement | null | undefined): boolean => {
    if (el) {
      el.focus()
      return true
    }
    return false
  }, [])

  const advanceFromHeader = useCallback(
    (
      currentField:
        | 'filial'
        | 'quando'
        | 'forma'
        | 'conta'
        | 'dataVcto'
        | 'favorecido'
        | 'conferente',
    ) => {
      switch (currentField) {
        case 'filial':
          focusField(quandoDataRef.current)
          break
        case 'quando':
          focusField(formaPgtoRef.current)
          break
        case 'forma':
          focusField(contaPgtoRef.current)
          break
        case 'conta':
          focusField(dataVctoLoteRef.current)
          break
        case 'dataVcto':
          focusField(favorecidoRef.current)
          break
        case 'favorecido':
          focusField(conferenteRef.current)
          break
        case 'conferente': {
          const firstLine = lines[0]
          if (firstLine) {
            focusField(gridLineRefs.current.get(`${firstLine.id}_item`))
          }
          break
        }
      }
    },
    [focusField, lines, favorecidoMode],
  )

  const advanceGridField = useCallback(
    (
      lineId: string,
      field:
        | 'item'
        | 'favorecido'
        | 'secao'
        | 'unid'
        | 'qtd'
        | 'peso'
        | 'valor_total'
        | 'tipo_mov'
        | 'aponta_folha'
        | 'descricao'
        | 'remove',
    ) => {
      const lineIdx = lines.findIndex((l) => l.id === lineId)
      if (lineIdx === -1) return
      if (field === 'tipo_mov') {
        // tipo_mov virou toggle no grupo de ações, depois do campo de Descrição:
        // Tab/Enter a partir da descrição segue para o toggle e depois para remover
        if (focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))) {
          return
        }
        focusField(gridLineRefs.current.get(`${lineId}_remove`))
        return
      }

      switch (field) {
        case 'item':
          // item -> favorecido (se multiplos) ou unid (se unico)
          if (favorecidoMode === 'multiplos') {
            focusField(gridLineRefs.current.get(`${lineId}_favorecido`))
          } else {
            focusField(gridLineRefs.current.get(`${lineId}_unid`))
          }
          break
        case 'favorecido':
          // favorecido -> unid (secao is read-only)
          focusField(gridLineRefs.current.get(`${lineId}_unid`))
          break
        case 'unid':
          // unid -> qtd
          focusField(gridLineRefs.current.get(`${lineId}_qtd`))
          break
        case 'qtd':
          // qtd -> peso
          focusField(gridLineRefs.current.get(`${lineId}_peso`))
          break
        case 'peso':
          // peso -> valor_total
          focusField(gridLineRefs.current.get(`${lineId}_valor_total`))
          break
        case 'valor_total':
          // valor_total -> tipo_mov (toggle no grupo de ações, após a descrição)
          focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))
          break
        case 'descricao':
          // descricao -> tipo_mov (toggle no grupo de ações)
          focusField(gridLineRefs.current.get(`${lineId}_tipo_mov`))
          break
        case 'remove': {
          // remove -> next line's item or stays if last line
          if (lineIdx < lines.length - 1) {
            const nextLine = lines[lineIdx + 1]
            focusField(gridLineRefs.current.get(`${nextLine.id}_item`))
          }
          break
        }
      }
    },
    [focusField, lines],
  )

  // Blindagem de edição para lançamentos liquidados/conciliados
  const isEditingExisting = Boolean(editLoteId && !duplicateLoteId) || Boolean(editSeriesId)
  const isSingleItemEdit =
    Boolean(isRateioParcelaEdit) ||
    Boolean(
      editLoteId &&
      !duplicateLoteId &&
      !editSeriesId &&
      lines.length === 1 &&
      existingRecordIdsRef.current.length === 1,
    )
  // Lote rateado: trava a edição inteira (ver comentário do estado acima).
  const isLockedRateio = loteRateado

  const isLockedByStatus = isEditingExisting && (isLiquidado || header.conciliado || isLockedRateio)

  // TRAVA POR PARCELA (Fábio, 16/11/2026).
  //
  // A liquidação é POR PARCELA, não por linha: amortização e juros da parcela
  // 31 liquidam juntos (medido: 0 parcelas mistas em 13 lotes). Desliquidar
  // exige Desconciliação/Desliquidação — que são proteções externas. Aqui a
  // edição respeita o mesmo: linha de parcela liquidada não se altera nem se
  // exclui. Sem isso, o usuário apagaria metade de uma parcela paga.
  const linhaTravadaPorParcela = (line: GridLine) => Boolean(line.parcelaLiquidada)

  // IDENTIDADE DA LINHA DO GRID (Fábio, 09/12/2026).
  //
  // Mesma régua hierárquica da leitura do lote, para que a lixeira ache todas
  // as parcelas do item: sku -> produto -> codigo_xml -> descricao + valor.
  // O `valor` é o discriminador que separa os dois itens do mesmo lote com a
  // MESMA descrição (Giro Sicredi: amortização de R$ 4.088,87 e juros de
  // R$ 1.706,88). Sem ele, excluir um apagaria os dois.
  const identidadeDaLinhaDoGrid = (line: GridLine): string => {
    const sku = typeof line.sku === 'string' ? line.sku.trim() : ''
    if (sku) return `sku:${sku}`
    const produto = typeof line.produto === 'string' ? line.produto.trim() : ''
    if (produto) return `prod:${produto}`
    const codigoXml = typeof line.codigo_xml === 'string' ? line.codigo_xml.trim() : ''
    if (codigoXml) return `cod:${codigoXml}`
    const desc = (line.descricao || '').trim().toLowerCase()
    // O discriminador é `valor_peso_kg` gravado, NÃO o valor da linha: a última
    // parcela arredonda (R$ 3.583,37 contra 3.583,33) e o valor FATIAVA o item
    // em dois — medido, com valor só 50 de 71 lotes separavam certo; com a
    // razão gravada, 68 de 71. Sem ela (linha nova, sem base), cai no valor.
    const vpkg =
      typeof line.valor_peso_kg_gravado === 'number'
        ? Math.round(line.valor_peso_kg_gravado * 100) / 100
        : null
    const valor = vpkg !== null ? vpkg : Math.round((Number(line.valor_total_num) || 0) * 100) / 100
    if (!desc && !valor) return ''
    return `dv:${desc}|${valor}`
  }

  /**
   * Dados de conversão de uma linha: FCCE do item e se a unidade declarada na
   * linha já é a de consumo. (Fábio, 16/11/2026)
   *
   * É o que permite o custo sair por unidade de CONSUMO sem quebrar os casos em
   * que a linha já está em consumo (Embalagem 1500ml lançada em Unid com
   * FCCE 100 — converter de novo multiplicaria por 100).
   */
  const itemDaConta = (contaId: string): { id: string; tipo: 'sku' | 'produto' | '' } => {
    if (!contaId) return { id: '', tipo: '' }
    const info = planoContasMap.get(contaId) as
      | { origem_id?: string | null; origem_tipo?: string }
      | undefined
    const id = String(info?.origem_id || '').trim()
    const tipoBruto = String(info?.origem_tipo || '').trim()
    if (!id) return { id: '', tipo: '' }
    if (tipoBruto === 'insumo') return { id, tipo: 'sku' }
    if (tipoBruto === 'produto') return { id, tipo: 'produto' }
    return { id: '', tipo: '' }
  }

  const conversaoDaLinha = (line: GridLine) => {
    const info = planoContasMap.get(line.conta) as
      | { origem_id?: string | null; origem_tipo?: string }
      | undefined
    const sk =
      info?.origem_id && String(info.origem_tipo || '') === 'insumo'
        ? skuEspelhoRef.current.get(String(info.origem_id))
        : undefined
    const unidConsumo = String(sk?.unidade_consumo || '')
      .trim()
      .toLowerCase()
    const unidLinhaId = String(line.unidade_medida || '').trim()
    const siglaLinha = (unidadesMedidaOptions.find((u) => u.value === unidLinhaId)?.label || '')
      .trim()
      .toLowerCase()
    // ETAPA 2 (Fábio, 17/11/2026): o FCCE NÃO entra no custo.
    //
    // O fator continua sendo lido e usado para CONVERTER QUANTIDADE (Etapa 3
    // desliga isso também), mas o custo por unidade passa a ser sempre
    // `valor ÷ peso_total`, sem multiplicar por fator nenhum.
    //
    // Motivo: o FCCE participava de DUAS contas (quantidade e custo) e isso
    // gerou todas as distorções de 15–17/11 — Pote PVC a R$ 90,10/un quando o
    // certo era R$ 0,63; Kardex com R$ 12.974,40 em vez de R$ 90,72.
    return {
      fator: typeof sk?.fator_conversao_compra === 'number' ? sk.fator_conversao_compra : 1,
      linhaEhConsumo: Boolean(unidConsumo) && Boolean(siglaLinha) && siglaLinha === unidConsumo,
      // Custo nunca converte: ver `calculateValorKg`.
      converterCusto: false,
    }
  }

  // PAGINAÇÃO DA GRADE (Fábio, 16/11/2026).
  // Um empréstimo de 48 parcelas x 2 itens gera 96 linhas — a grade fica
  // inavegável. Acima de 24 parcelas, mostra uma faixa de ocorrências no topo
  // e renderiza só a página escolhida. Linhas novas (sem parcela) ficam sempre
  // visíveis, para o usuário não "perder" o que acabou de adicionar.
  const PARCELAS_POR_PAGINA = 24
  const [paginaParcelas, setPaginaParcelas] = useState(1)

  const parcelasDisponiveis = useMemo(() => {
    const set = new Set<number>()
    for (const l of lines) {
      if (typeof l.parcelaAtual === 'number' && l.parcelaAtual > 0) set.add(l.parcelaAtual)
    }
    return Array.from(set).sort((a, b) => a - b)
  }, [lines])

  const totalPaginasParcelas = Math.max(
    1,
    Math.ceil(parcelasDisponiveis.length / PARCELAS_POR_PAGINA),
  )

  const precisaPaginacao = parcelasDisponiveis.length > PARCELAS_POR_PAGINA

  // Linhas que pertencem à página atual (ou que não têm parcela).
  const linesVisiveis = useMemo(() => {
    if (!precisaPaginacao) return lines
    const inicio = (paginaParcelas - 1) * PARCELAS_POR_PAGINA
    const faixa = new Set(parcelasDisponiveis.slice(inicio, inicio + PARCELAS_POR_PAGINA))
    return lines.filter(
      (l) => typeof l.parcelaAtual !== 'number' || l.parcelaAtual <= 0 || faixa.has(l.parcelaAtual),
    )
  }, [lines, precisaPaginacao, paginaParcelas, parcelasDisponiveis])
  const isVendasLote = (() => {
    const rawLoteId = String(currentLoteIdRef.current || editLoteId || '').trim()
    if (!rawLoteId) return false
    return (
      rawLoteId.startsWith('liq-recebiveis-') ||
      rawLoteId.startsWith('dre-vendas-') ||
      rawLoteId.startsWith('ifood-') ||
      rawLoteId.startsWith('banco-vendas-')
    )
  })()

  // Combined options for Formas de Pagamento combobox
  const formasPgtoComboboxOptions = useMemo<ComboboxOption[]>(() => {
    if (formasPgtoError && !loadingFormasPgto) {
      return []
    }
    const safeFormas = Array.isArray(formasPgto) ? formasPgto : []
    return safeFormas
      .filter((f) => typeof f?.nome === 'string' && f.nome.trim() !== '')
      .map((f) => ({
        value: f.nome.trim(),
        label: f.nome.trim(),
        color: f.cor ? f.cor.trim() : undefined,
        searchText: f.nome.trim(),
      }))
  }, [formasPgto, formasPgtoError, loadingFormasPgto])

  // Gera XML (tipo_mov): os dois únicos valores armazenados pelo toggle —
  // mesmos valores já usados pelo select anterior, sem mudar a representação

  // Gera XML (tipo_mov): mapeamento dos valores legados para o estado do toggle
  // — qualquer valor que representava gerar XML => ligado; 'Nao Gera XML' (mostrado
  // como "Não Gera") e qualquer outro valor legado => desligado. Não altera o
  // campo armazenado nem sua representação.
  const parseXmlFlag = useCallback((raw: unknown): boolean => {
    const valor = typeof raw === 'string' ? raw.trim() : ''
    return valor === 'Gera XML'
  }, [])

  // Filiais Combobox Options
  const filiaisComboboxOptions = useMemo<ComboboxOption[]>(() => {
    const records = Array.isArray(rawFiliais) ? rawFiliais : []
    if (records.length > 0) {
      return records
        .filter(
          (f) =>
            f &&
            typeof f.id === 'string' &&
            f.id.trim() !== '' &&
            typeof f.nome === 'string' &&
            f.nome.trim() !== '',
        )
        .map((f) => ({
          value: f.id.trim(),
          label: f.nome.trim(),
          searchText: f.nome.trim(),
        }))
    }
    const list = Array.isArray(filiaisOptions) ? filiaisOptions : []
    return list
      .filter((f) => typeof f === 'string' && f.trim() !== '')
      .map((f) => ({
        value: f.trim(),
        label: f.trim(),
        searchText: f.trim(),
      }))
  }, [rawFiliais, filiaisOptions])

  // Hooks
  const { mutateAsync: createLancamentoMutateAsync } = useCreateLancamento()
  const { mutateAsync: deleteLancamentoMutateAsync } = useDeleteLancamento()
  const { mutate: updateLancamentoMutate } = useUpdateLancamento()

  // DESTINO do apontamento, derivado do PERFIL do favorecido (Fábio, 07/12).
  // Não é escolha manual: o hook do backend regrava no save. Aqui é só uma
  // prévia para a tela — e o backend é a autoridade final.
  const [apontaFolhaDestino, setApontaFolhaDestino] = useState<string>('')
  /** O seletor por ocorrência só existe quando o favorecido tem perfil. */
  const favorecidoTemPerfilApontamento = apontaFolhaDestino !== ''
  const destinoApontamento = apontaFolhaDestino
  useEffect(() => {
    let cancelado = false
    const fid = String(header.favorecido || '').trim()
    if (!fid) {
      setApontaFolhaDestino('')
      return
    }
    pb.collection('fornecedores')
      .getOne(fid, { fields: 'id,isFuncionario,perfis_display', requestKey: null })
      .then((f) => {
        if (cancelado) return
        const isFunc = f.isFuncionario === true
        const isFree = String(f.perfis_display || '').indexOf('Freelancer') !== -1
        setApontaFolhaDestino(!isFunc && !isFree ? '' : isFunc ? 'funcionario' : 'freelancer')
      })
      .catch(() => {
        if (!cancelado) setApontaFolhaDestino('')
      })
    return () => {
      cancelado = true
    }
  }, [header.favorecido])

  // Load select options
  const loadOptions = useCallback(
    async (optionsConfig?: {
      forcePlanoContasRefresh?: boolean
    }): Promise<{
      filiais: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }>
    }> => {
      // Filiais
      setLoadingFiliais(true)
      let loadedFiliaisList: Array<{
        id: string
        nome: string
        conta_padrao?: string
        cor_identificacao?: string
      }> = []
      const filiaisPromise = pb
        .collection('filiais')
        .getFullList({ filter: 'ativa != false', sort: 'nome', requestKey: null })
        .then((records) => {
          const rawList = Array.isArray(records) ? records : []
          if (rawList.length > 0) {
            const filiaisData = rawList.map((r) => ({
              id: r.id,
              nome: String(r.nome || '').trim(),
              conta_padrao: extractRelationId(r.conta_padrao) || undefined,
              cor_identificacao:
                typeof r.cor_identificacao === 'string' ? r.cor_identificacao : undefined,
            }))
            setRawFiliais(filiaisData)
            const names = filiaisData.map((r) => r.nome).filter(Boolean)
            setFiliaisOptions(names.length > 0 ? names : [...FILIAIS])
            loadedFiliaisList = filiaisData
            return filiaisData
          } else {
            setRawFiliais([])
            setFiliaisOptions([])
            return []
          }
        })
        .catch((err) => {
          console.warn('Erro ao carregar filiais:', err)
          // Fallback to FILIAIS constant
          setFiliaisOptions([...FILIAIS])
          return []
        })
        .finally(() => setLoadingFiliais(false))

      // 0. Formas de Pagamento
      setLoadingFormasPgto(true)
      setFormasPgtoError(false)
      fetchFormasPgto()
        .then((records) => {
          const rawList = Array.isArray(records) ? records : []
          const activeList = rawList
            .filter((f) => f.ativo !== false)
            .sort((a, b) => {
              const ordemA = typeof a.ordem === 'number' ? a.ordem : 0
              const ordemB = typeof b.ordem === 'number' ? b.ordem : 0
              if (ordemA !== ordemB) {
                return ordemA - ordemB
              }
              return String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')
            })
          setFormasPgto(activeList)

          // Se houver favorecido no header e forma padrão ainda não resolvida, tenta pré-preencher
          setHeader((prev) => {
            if (!userInteractedTipoRef.current && prev.favorecido) {
              const cached = favorecidoFormaCache.current.get(prev.favorecido)
              if (cached?.formaPgtoId) {
                const matched = activeList.find((f) => f.id === cached.formaPgtoId)
                if (matched && matched.nome) {
                  cached.formaNome = matched.nome
                  return { ...prev, tipo: matched.nome }
                }
              }
            }
            if (!userInteractedTipoRef.current && !prev.tipo && activeList.length > 0) {
              return { ...prev, tipo: activeList[0].nome }
            }
            return prev
          })
        })
        .catch((err) => {
          console.warn('Erro ao carregar formas de pagamento:', err)
          setFormasPgtoError(true)
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar formas de pagamento',
            description: 'Não foi possível carregar as formas de pagamento.',
            action: (
              <ToastAction altText="Tentar novamente" onClick={() => loadOptions()}>
                Tentar novamente
              </ToastAction>
            ),
          })
        })
        .finally(() => setLoadingFormasPgto(false))

      // 1. Fornecedores (CHANGE 1: fields nome,cnpj, limit 50, server-side search if > 50)
      setLoadingFavorecidos(true)
      pb.collection('fornecedores')
        .getList(1, 50, {
          filter: 'ativo = true',
          sort: 'nome',
          fields: 'id,nome,cnpj',
          requestKey: null,
        })
        .then((res) => {
          setFavorecidosTotalCount(res.totalItems || 0)
          const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              const cnpj = String(r?.cnpj || '').trim()
              return {
                value: r.id,
                label: nome,
                sublabel: cnpj || undefined,
                searchText: `${nome} ${cnpj}`.trim(),
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          defaultFavorecidosOptionsRef.current = opts
          setFavorecidosOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar favorecidos:', err)
          toast({
            variant: 'destructive',
            title: 'Erro',
            description: 'Erro ao carregar favorecidos',
          })
        })
        .finally(() => setLoadingFavorecidos(false))

      // Carregar tipos de favorecido para o FavorecidoDialog
      tiposFavorecidoService
        .list()
        .then((tipos) => {
          setTiposFavorecidoList(Array.isArray(tipos) ? tipos : [])
        })
        .catch((err) => {
          console.warn('Erro ao carregar tipos de favorecido:', err)
        })

      // 2. Contas de pagamento
      setLoadingContasPagamento(true)
      pb.collection('contas_pagamento')
        .getFullList({ filter: 'ativo = true', sort: 'nome', requestKey: null })
        .then((records) => {
          const items = (Array.isArray(records) ? records : []).map((r) => {
            const rawFiliaisField = r?.filiais
            const filiaisIds: string[] = Array.isArray(rawFiliaisField)
              ? rawFiliaisField.map((f: unknown) => extractRelationId(f)).filter(Boolean)
              : rawFiliaisField
                ? [extractRelationId(rawFiliaisField)].filter(Boolean)
                : []
            return {
              id: r.id,
              nome: String(r?.nome || '').trim(),
              tipo: String(r?.tipo || '').trim(),
              dia_vencimento:
                typeof r?.dia_vencimento === 'number'
                  ? r.dia_vencimento
                  : Number(r?.dia_vencimento || 0),
              dia_fechamento:
                typeof r?.dia_fechamento === 'number'
                  ? r.dia_fechamento
                  : Number(r?.dia_fechamento || 0),
              filiais: filiaisIds,
            }
          })
          setRawContasPagamento(items)
        })
        .catch((err) => {
          console.warn('Erro ao carregar contas de pagamento:', err)
        })
        .finally(() => setLoadingContasPagamento(false))

      // 3. Conferentes
      setLoadingConferentes(true)
      pb.collection('conferentes')
        .getFullList({
          filter: 'ativo != false && habilitado != false',
          sort: 'nome',
          requestKey: null,
        })
        .then((records) => {
          const opts: ComboboxOption[] = (Array.isArray(records) ? records : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              return {
                value: r.id,
                label: nome,
                searchText: nome,
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          setConferentesOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar conferentes:', err)
        })
        .finally(() => setLoadingConferentes(false))

      // 4. Unidades de medida (exibir apenas sigla em uma linha)
      setLoadingUnidadesMedida(true)
      pb.collection('unidades_medida')
        .getFullList({ filter: 'ativo != false', sort: 'sigla,nome', requestKey: null })
        .then((records) => {
          const opts: ComboboxOption[] = (Array.isArray(records) ? records : [])
            .map((r) => {
              const nome = String(r?.nome || '').trim()
              const sigla = String(r?.sigla || '').trim()
              const displayLabel = sigla || nome
              return {
                value: r.id,
                label: displayLabel,
                searchText: `${sigla} ${nome}`.trim(),
              }
            })
            .filter((o) => Boolean(o.value && o.label))
          setUnidadesMedidaOptions(opts)
        })
        .catch((err) => {
          console.warn('Erro ao carregar unidades de medida:', err)
          toast({
            variant: 'destructive',
            title: 'Erro',
            description: 'Erro ao carregar unidades de medida',
          })
        })
        .finally(() => setLoadingUnidadesMedida(false))

      // 5. Plano de Contas Itens (com cache em memória para abertura rápida do modal)
      setLoadingPlanoContas(true)
      try {
        const records = await getCachedPlanoContasModal(
          optionsConfig?.forcePlanoContasRefresh ?? false,
        )

        // Index records by ID for fast parent lookup
        const recordsById = new Map<string, RecordModel>()
        for (const rec of records) {
          recordsById.set(rec.id, rec)
        }

        const map = new Map<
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
            habilita_lancamentos?: boolean | null
            apura_custo_medio?: boolean
            comportamento_item?: string | null
          }
        >()
        // Preenche o map com TODOS os registros para resolver seções, nomes e metadados
        records.forEach((record) => {
          const itemNome = String(record.nome || '').trim()
          const itemCodigo =
            typeof record.codigo === 'number' ? record.codigo : Number(record.codigo || 0)

          const recWithExpand = record as {
            unidade_padrao?: unknown
            conta_pai?: unknown
            origem_tipo?: unknown
            origem_id?: unknown
            expand?: {
              unidade_padrao?: { id?: string; sigla?: string; nome?: string } | RecordModel
              conta_pai?: { id?: string; nome?: string } | RecordModel
            }
          }
          const expandObj = recWithExpand.expand

          const directUnid = recWithExpand.unidade_padrao
          const expandedUnid = expandObj?.unidade_padrao

          let unidPadraoObj: { id?: string; sigla?: string; nome?: string } | null = null
          if (
            expandedUnid &&
            typeof expandedUnid === 'object' &&
            'id' in expandedUnid &&
            (expandedUnid as { id?: string }).id
          ) {
            unidPadraoObj = expandedUnid as { id?: string; sigla?: string; nome?: string }
          } else if (
            directUnid &&
            typeof directUnid === 'object' &&
            'id' in (directUnid as { id?: unknown }) &&
            (directUnid as { id?: string }).id
          ) {
            unidPadraoObj = directUnid as { id?: string; sigla?: string; nome?: string }
          }

          const unidPadraoId =
            unidPadraoObj?.id || extractRelationId(expandedUnid) || extractRelationId(directUnid)
          const unidPadraoSigla =
            unidPadraoObj && typeof unidPadraoObj.sigla === 'string'
              ? unidPadraoObj.sigla
              : undefined
          const unidPadraoNome =
            unidPadraoObj && typeof unidPadraoObj.nome === 'string' ? unidPadraoObj.nome : undefined

          const directContaPai = recWithExpand.conta_pai
          const expandedContaPai = expandObj?.conta_pai

          let parentNome = ''
          if (
            expandedContaPai &&
            typeof expandedContaPai === 'object' &&
            'nome' in expandedContaPai &&
            typeof (expandedContaPai as { nome?: unknown }).nome === 'string'
          ) {
            parentNome = String((expandedContaPai as { nome: string }).nome || '').trim()
          } else if (
            directContaPai &&
            typeof directContaPai === 'object' &&
            'nome' in (directContaPai as { nome?: unknown }) &&
            typeof (directContaPai as { nome?: unknown }).nome === 'string'
          ) {
            parentNome = String((directContaPai as { nome: string }).nome || '').trim()
          }

          if (!parentNome && record.conta_pai) {
            const parentId = extractRelationId(record.conta_pai)
            if (parentId && recordsById.has(parentId)) {
              parentNome = String(recordsById.get(parentId)?.nome || '').trim()
            }
          }

          const origemTipoVal =
            typeof record.origem_tipo === 'string' && record.origem_tipo.trim()
              ? record.origem_tipo.trim()
              : undefined
          const origemIdVal =
            typeof record.origem_id === 'string' && record.origem_id.trim()
              ? record.origem_id.trim()
              : undefined

          map.set(record.id, {
            nome: itemNome,
            codigo: itemCodigo,
            unidade_padrao: unidPadraoId,
            unidade_padrao_sigla: unidPadraoSigla || undefined,
            unidade_padrao_nome: unidPadraoNome || undefined,
            secao: parentNome || undefined,
            origem_tipo: origemTipoVal,
            origem_id: origemIdVal,
            habilita_recorrencia: Boolean(record.habilita_recorrencia),
            habilita_lancamentos: record.habilita_lancamentos,
            apura_custo_medio: record.apura_custo_medio === true,
            comportamento_item: record.comportamento_item
              ? String(record.comportamento_item)
              : null,
          })
        })

        // REGRA (critério único, 16/12/2026 — ver contaAceitaLancamento em
        // lancamento-lote/utilitarios.ts): ativa, sem filhos ativos (não totalizadora)
        // e habilita_lancamentos !== false. O filtro de Item da tela de Lançamentos usa a mesma.
        const opts: ComboboxOption[] = opcoesContasLancaveis(records)
        setPlanoContasOptions(opts)
        setPlanoContasMap(map)
      } catch (err) {
        console.warn('Erro ao carregar plano de contas:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao carregar contas',
          description: 'Não foi possível carregar as contas do plano de contas.',
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => loadOptions()}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setLoadingPlanoContas(false)
      }

      const filiaisResult = await filiaisPromise
      return { filiais: filiaisResult || loadedFiliaisList }
    },
    [],
  )

  // Fallback: preserva a conta de um lançamento em edição que saiu da lista filtrada (habilita_lancamentos)
  useEffect(() => {
    if (!open) return
    const missingIds = new Set<string>()
    for (const line of lines) {
      const contaId = (line.conta || '').trim()
      if (contaId && !planoContasOptions.some((o) => o.value === contaId)) {
        missingIds.add(contaId)
      }
    }
    if (missingIds.size === 0) return
    let cancelled = false
    const fetchMissing = async () => {
      for (const contaId of missingIds) {
        try {
          const rec = (await pb
            .collection('plano_contas_itens')
            .getOne(contaId, { requestKey: null })) as unknown as Record<string, unknown>
          if (cancelled) return
          const itemNome = String(rec.nome || '').trim()
          if (!itemNome) continue
          const itemCodigo = typeof rec.codigo === 'number' ? rec.codigo : Number(rec.codigo || 0)
          setPlanoContasOptions((prev) => {
            if (prev.some((o) => o.value === contaId)) return prev
            const next = [
              ...prev,
              {
                value: contaId,
                label: itemNome,
                sublabel: itemNome,
                searchText: `${itemCodigo} ${itemNome}`.trim(),
                badge: itemCodigo > 0 ? String(itemCodigo) : undefined,
              },
            ]
            next.sort((a, b) =>
              (a.sublabel || a.label).localeCompare(b.sublabel || b.label, 'pt-BR'),
            )
            return next
          })
          setPlanoContasMap((prev) => {
            if (prev.has(contaId)) return prev
            const next = new Map(prev)
            next.set(contaId, {
              nome: itemNome,
              codigo: itemCodigo,
              habilita_recorrencia: Boolean(rec.habilita_recorrencia),
              habilita_lancamentos: (rec as { habilita_lancamentos?: boolean | null })
                .habilita_lancamentos,
            })
            return next
          })
        } catch {
          // Falha silenciosa: mantém a seleção e o comportamento atuais, sem aviso ao usuário
        }
      }
    }
    fetchMissing()
    return () => {
      cancelled = true
    }
  }, [open, lines, planoContasOptions])

  // Carregar planos_contas do favorecido quando o favorecido do header ou de alguma linha mudar
  useEffect(() => {
    if (!open) return
    const idsToFetch = new Set<string>()

    if (favorecidoMode === 'unico') {
      const hFav = (header.favorecido || '').trim()
      if (hFav) idsToFetch.add(hFav)
    } else {
      for (const line of lines) {
        const lFav = (line.favorecido || '').trim()
        if (lFav) idsToFetch.add(lFav)
      }
    }

    for (const id of idsToFetch) {
      const entry = favorecidoPlanosCacheRef.current.get(id)
      if (!entry) {
        fetchFavorecidoPlanosContas(id)
      }
    }

    // Prefetch forma padrão para favorecido único quando configurado
    if (favorecidoMode === 'unico') {
      const hFav = (header.favorecido || '').trim()
      if (hFav) {
        fetchFavorecidoFormaPgto(hFav, 'header')
      }
    }
  }, [
    open,
    favorecidoMode,
    header.favorecido,
    lines,
    fetchFavorecidoPlanosContas,
    fetchFavorecidoFormaPgto,
  ])

  // Initialize data when dialog opens
  // Declarações abaixo subiram para cá na Onda 3c-2 (antes vinham depois da carga do lote);
  // são passadas ao useCarregarLote. Valores iniciais fixos: mudar a posição não muda nada.
  const [xmlInformacoesComplementares, setXmlInformacoesComplementares] = useState<string>('')
  // Ref tracking if the user has manually edited the header Data Vcto (lote) field
  const userEditedVctoLoteRef = useRef<boolean>(false)
  // VENCIMENTO GRAVADO VALE AO REABRIR (Fábio, 16/12/2026).
  // DEFEITO: em edição de lote de cartão, o cálculo automático da fatura rodava na
  // abertura e trocava o vencimento gravado (15/02 virava 15/01 + cascata), e salvar
  // sem mexer em nada gravava as datas recalculadas. Agora a abertura guarda forma,
  // conta e data do registro; enquanto o operador não mudar nenhuma das três (nem o
  // Vcto), nada é recalculado — nem o Vcto, nem a grade pela regra do cartão.
  const vctoGravadoRef = useRef<{ tipo: string; conta: string; data: string } | null>(null)
  // Editable parcelas state for manual overrides in live summary panel table
  const [editableParcelas, setEditableParcelas] = useState<
    Array<{
      id?: string
      numero: number
      vencimento: string | null
      data_competencia: string | null
      valor: number
      edited?: boolean
    }>
  >([])
  const [manuallyEditedParcelas, setManuallyEditedParcelas] = useState<Set<number>>(new Set())
  const [manuallyValuedParcelas, setManuallyValuedParcelas] = useState<Set<number>>(new Set())
  const [manuallyDatedParcelas, setManuallyDatedParcelas] = useState<Set<number>>(new Set())
  // FIX 11/11/2026: parcelas com VENCIMENTO digitado por humano. Antes esse conjunto
  // não existia no pai — digitar vencimento só marcava manuallyEditedParcelas, e o
  // Recalcular/espelhamento não tinham como saber que a data era digitada.
  const [manuallyVctoParcelas, setManuallyVctoParcelas] = useState<Set<number>>(new Set())
  const [hasPreservedManualEdits, setHasPreservedManualEdits] = useState(false)

  useCarregarLote({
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
  })

  // CHANGE 1: Debounced server-side search for Favorecido
  const handleFavorecidoSearch = useCallback(async (searchTerm: string) => {
    const term = searchTerm.trim()
    // If empty search term, restore default first page of favorecidos
    if (!term) {
      if (defaultFavorecidosOptionsRef.current.length > 0) {
        setFavorecidosOptions(defaultFavorecidosOptionsRef.current)
      }
      return
    }

    setLoadingFavorecidos(true)
    try {
      const escaped = term.replace(/"/g, '\\"')
      const filter = `ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`

      const res = await pb.collection('fornecedores').getList(1, 50, {
        filter,
        sort: 'nome',
        fields: 'id,nome,cnpj',
        requestKey: null,
      })

      const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
        .map((r) => {
          const nome = String(r?.nome || '').trim()
          const cnpj = String(r?.cnpj || '').trim()
          return {
            value: r.id,
            label: nome,
            sublabel: cnpj || undefined,
            searchText: `${nome} ${cnpj}`.trim(),
          }
        })
        .filter((o) => Boolean(o.value && o.label))

      setFavorecidosOptions(opts)
    } catch (err) {
      // Don't toast if request was aborted or component unmounted
      console.warn('Erro ao buscar favorecidos:', err)
    } finally {
      setLoadingFavorecidos(false)
    }
  }, [])

  const handleFavorecidoResetSearch = useCallback(() => {
    if (defaultFavorecidosOptionsRef.current.length > 0) {
      setFavorecidosOptions(defaultFavorecidosOptionsRef.current)
    }
  }, [])

  const [pendingFavorecidoAction, setPendingFavorecidoAction] = useState<{
    type: 'create' | 'edit'
    target: 'header' | string
    favorecidoId?: string
  } | null>(null)

  const resolveAndCommitFavorecido = useCallback(
    async (
      target: 'header' | string,
    ): Promise<{
      id: string | null
      hadPendingText: boolean
      resolved: boolean
    }> => {
      const isHeader = !target || target === 'header'
      const currentVigente = isHeader
        ? header.favorecido || null
        : lines.find((l) => l.id === target)?.favorecido || null

      const pendingText = isHeader
        ? (pendingFavorecidoTextRef.current.header || '').trim()
        : (pendingFavorecidoTextRef.current.lines.get(target) || '').trim()

      if (!pendingText) {
        return {
          id: currentVigente,
          hadPendingText: false,
          resolved: true,
        }
      }

      const lower = pendingText.toLowerCase()
      const normPending = normalizeSearchText(pendingText)

      // Monta pool local com deduplicação: favorecidosOptions + knownFavorecidosRef
      const poolMap = new Map<string, ComboboxOption>()
      if (Array.isArray(favorecidosOptions)) {
        for (const opt of favorecidosOptions) {
          if (opt?.value) poolMap.set(opt.value, opt)
        }
      }
      if (knownFavorecidosRef.current) {
        for (const [id, opt] of knownFavorecidosRef.current.entries()) {
          if (id && opt && !poolMap.has(id)) poolMap.set(id, opt)
        }
      }
      const localPool = Array.from(poolMap.values())

      const applyMatch = (opt: ComboboxOption) => {
        if (isHeader) {
          setExtraFavorecidoOption(opt)
          setHeader((prev) => ({ ...prev, favorecido: opt.value }))
          setHeaderErrors((prev) => {
            const copy = { ...prev }
            delete copy.favorecido
            return copy
          })
          fetchFavorecidoFormaPgto(opt.value, 'header')
          pendingFavorecidoTextRef.current.header = ''
        } else {
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(opt.value, opt)
            return next
          })
          setLines((prev) =>
            prev.map((l) => (l.id === target ? { ...l, favorecido: opt.value } : l)),
          )
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        knownFavorecidosRef.current.set(opt.value, opt)
      }

      // 1. Local exact match (case-insensitive e acento-insensível)
      const exactLocal = localPool.find((o) => {
        const l = (o.label || '').trim().toLowerCase()
        const st = (o.searchText || '').trim().toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l === lower ||
          st === lower ||
          (normPending && (normL === normPending || normSt === normPending))
        )
      })
      if (exactLocal) {
        applyMatch(exactLocal)
        return { id: exactLocal.value, hadPendingText: true, resolved: true }
      }

      // 2. Local unique partial match
      const partialLocal = localPool.filter((o) => {
        const l = (o.label || '').toLowerCase()
        const st = (o.searchText || '').toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l.includes(lower) ||
          st.includes(lower) ||
          (normPending && (normL.includes(normPending) || normSt.includes(normPending)))
        )
      })
      if (partialLocal.length === 1) {
        applyMatch(partialLocal[0])
        return { id: partialLocal[0].value, hadPendingText: true, resolved: true }
      }

      // 3. Fallback: busca robusta no servidor (coleção 'fornecedores'/'favorecidos')
      try {
        const escaped = pendingText.replace(/"/g, '\\"')
        const filter = `ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`
        const res = await pb.collection('fornecedores').getList(1, 20, {
          filter,
          sort: 'nome',
          fields: 'id,nome,cnpj',
          requestKey: null,
        })
        const items = Array.isArray(res.items) ? res.items : []

        if (items.length > 0) {
          const serverOpts: ComboboxOption[] = items.map((r) => {
            const nome = String(r?.nome || '').trim()
            const cnpj = String(r?.cnpj || '').trim()
            return {
              value: r.id,
              label: nome,
              sublabel: cnpj || undefined,
              searchText: `${nome} ${cnpj}`.trim(),
            }
          })

          // 3a. Exact match no servidor
          const exactServer = serverOpts.find((o) => {
            const l = o.label.trim().toLowerCase()
            const st = o.searchText ? o.searchText.trim().toLowerCase() : ''
            const normL = normalizeSearchText(o.label)
            return l === lower || st === lower || normL === normPending
          })
          if (exactServer) {
            applyMatch(exactServer)
            return { id: exactServer.value, hadPendingText: true, resolved: true }
          }

          // 3b. Match único no servidor
          if (serverOpts.length === 1) {
            applyMatch(serverOpts[0])
            return { id: serverOpts[0].value, hadPendingText: true, resolved: true }
          }
        }
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao buscar favorecido pendente no servidor:', err)
      }

      // Não resolveu nem local nem no servidor
      return {
        id: currentVigente,
        hadPendingText: true,
        resolved: false,
      }
    },
    [favorecidosOptions, fetchFavorecidoFormaPgto, header.favorecido, lines],
  )

  const commitPendingFavorecidoSelection = useCallback(
    (target?: 'header' | string): string | null => {
      const isHeader = !target || target === 'header'
      const currentVigente = isHeader
        ? header.favorecido || null
        : lines.find((l) => l.id === target)?.favorecido || null

      const pendingText = isHeader
        ? (pendingFavorecidoTextRef.current.header || '').trim()
        : (pendingFavorecidoTextRef.current.lines.get(target) || '').trim()

      if (!pendingText) return currentVigente

      const lower = pendingText.toLowerCase()
      const normPending = normalizeSearchText(pendingText)

      const poolMap = new Map<string, ComboboxOption>()
      if (Array.isArray(favorecidosOptions)) {
        for (const opt of favorecidosOptions) {
          if (opt?.value) poolMap.set(opt.value, opt)
        }
      }
      if (knownFavorecidosRef.current) {
        for (const [id, opt] of knownFavorecidosRef.current.entries()) {
          if (id && opt && !poolMap.has(id)) poolMap.set(id, opt)
        }
      }
      const localPool = Array.from(poolMap.values())

      const applyMatch = (opt: ComboboxOption) => {
        if (isHeader) {
          setExtraFavorecidoOption(opt)
          setHeader((prev) => ({ ...prev, favorecido: opt.value }))
          setHeaderErrors((prev) => {
            const copy = { ...prev }
            delete copy.favorecido
            return copy
          })
          fetchFavorecidoFormaPgto(opt.value, 'header')
          pendingFavorecidoTextRef.current.header = ''
        } else {
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(opt.value, opt)
            return next
          })
          setLines((prev) =>
            prev.map((l) => (l.id === target ? { ...l, favorecido: opt.value } : l)),
          )
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        knownFavorecidosRef.current.set(opt.value, opt)
      }

      // 1. Exact match local
      const exactMatch = localPool.find((o) => {
        const l = (o.label || '').trim().toLowerCase()
        const st = (o.searchText || '').trim().toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l === lower ||
          st === lower ||
          (normPending && (normL === normPending || normSt === normPending))
        )
      })
      if (exactMatch) {
        applyMatch(exactMatch)
        return exactMatch.value
      }

      // 2. Unique partial match local
      const partialMatches = localPool.filter((o) => {
        const l = (o.label || '').toLowerCase()
        const st = (o.searchText || '').toLowerCase()
        const normL = normalizeSearchText(o.label || '')
        const normSt = o.searchText ? normalizeSearchText(o.searchText) : ''
        return (
          l.includes(lower) ||
          st.includes(lower) ||
          (normPending && (normL.includes(normPending) || normSt.includes(normPending)))
        )
      })
      if (partialMatches.length === 1) {
        const match = partialMatches[0]
        applyMatch(match)
        return match.value
      }

      return currentVigente
    },
    [favorecidosOptions, fetchFavorecidoFormaPgto, header.favorecido, lines],
  )

  // Handlers para o diálogo inline de Favorecido
  const handleOpenFavorecidoCreate = useCallback(
    (target: 'header' | string) => {
      const resolvedFavId = commitPendingFavorecidoSelection(target)
      setPendingFavorecidoAction({
        type: 'create',
        target,
        favorecidoId: resolvedFavId ?? undefined,
      })
    },
    [commitPendingFavorecidoSelection],
  )

  const handleOpenFavorecidoEdit = useCallback(
    async (target: 'header' | string, favorecidoId?: string) => {
      const res = await resolveAndCommitFavorecido(target)

      // Se havia texto digitado e ele NÃO pôde ser resolvido nem local nem no servidor:
      // NUNCA abrir o diálogo com o favorecido antigo (stale).
      // Limpa o texto pendente, exibe toast e aborta.
      if (res.hadPendingText && !res.resolved) {
        if (!target || target === 'header') {
          pendingFavorecidoTextRef.current.header = ''
        } else {
          pendingFavorecidoTextRef.current.lines.delete(target)
        }
        toast({
          variant: 'destructive',
          title: 'Favorecido não identificado',
          description:
            'Não foi possível identificar o favorecido digitado. Selecione uma opção da lista ou cadastre um novo.',
        })
        return
      }

      const currentFavId = res.id || favorecidoId
      if (currentFavId) {
        setPendingFavorecidoAction({ type: 'edit', target, favorecidoId: currentFavId })
      }
    },
    [resolveAndCommitFavorecido],
  )

  // Consome a ação pendente de criação ou edição de Favorecido e abre o diálogo inline
  useEffect(() => {
    if (!pendingFavorecidoAction) return

    const action = pendingFavorecidoAction

    if (action.type === 'create') {
      setFavorecidoDialogMode('create')
      setFavorecidoEditingRecord(null)
      setFavorecidoDialogTargetField(action.target)
      setFavorecidoDialogOpen(true)
      setPendingFavorecidoAction(null)
      return
    }

    if (action.type === 'edit') {
      const idToLoad = action.favorecidoId
      if (!idToLoad) {
        setPendingFavorecidoAction(null)
        return
      }

      setFavorecidoDialogMode('edit')
      setFavorecidoDialogTargetField(action.target)
      setFavorecidoIsLoadingRecord(true)

      let isCancelled = false
      favorecidosService
        .getById(idToLoad)
        .then((record) => {
          if (isCancelled) return
          setFavorecidoEditingRecord(record)
          setFavorecidoDialogOpen(true)
          setPendingFavorecidoAction(null)
        })
        .catch((err) => {
          if (isCancelled) return
          console.warn('[LancamentoLote] Erro ao carregar favorecido para edição:', err)
          const rawMsg = getErrorMessage(err)
          const isGeneric =
            !rawMsg ||
            rawMsg === 'An unexpected error occurred.' ||
            rawMsg.toLowerCase().includes('failed to fetch')
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar favorecido',
            description: !isGeneric
              ? rawMsg
              : 'Não foi possível carregar os dados do favorecido. Tente novamente.',
          })
          setPendingFavorecidoAction(null)
        })
        .finally(() => {
          if (!isCancelled) {
            setFavorecidoIsLoadingRecord(false)
          }
        })

      return () => {
        isCancelled = true
      }
    }
  }, [pendingFavorecidoAction])

  const handleSaveFavorecido = useCallback(
    async (formData: FavorecidoCreateInput) => {
      setFavorecidoIsSubmitting(true)
      try {
        if (favorecidoDialogMode === 'create') {
          const created = await favorecidosService.create(formData)
          const newOpt: ComboboxOption = {
            value: created.id,
            label: created.nome,
            sublabel: created.cnpj || undefined,
            searchText: `${created.nome} ${created.cnpj || ''}`.trim(),
          }
          knownFavorecidosRef.current.set(created.id, newOpt)

          if (favorecidoDialogTargetField === 'header') {
            setExtraFavorecidoOption(newOpt)
            setHeader((prev) => ({ ...prev, favorecido: created.id }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.favorecido
              return copy
            })
          } else {
            // Linha específica no grid (favorecidoDialogTargetField é line.id)
            setExtraLineFavorecidoOptions((prev) => {
              const next = new Map(prev)
              next.set(created.id, newOpt)
              return next
            })
            updateLineField(favorecidoDialogTargetField, 'favorecido', created.id)
          }

          // Invalidar e refazer o fetch de planos_contas e forma padrão do favorecido recém-criado
          setFavorecidoPlanosCache((prev) => {
            const next = new Map(prev)
            next.delete(created.id)
            return next
          })
          fetchFavorecidoPlanosContas(created.id)
          invalidateLocalFavorecidoFormaCache(created.id)
          invalidateFavorecidoFilialCache(created.id)
          if (favorecidoDialogTargetField === 'header') {
            fetchFavorecidoFormaPgto(created.id, 'header')
          }

          toast({
            title: 'Sucesso',
            description: 'Favorecido criado com sucesso',
          })
          setFavorecidoDialogOpen(false)
        } else {
          // Edit mode
          if (!favorecidoEditingRecord) return
          const updated = await favorecidosService.update(favorecidoEditingRecord.id, formData)
          const updatedOpt: ComboboxOption = {
            value: updated.id,
            label: updated.nome,
            sublabel: updated.cnpj || undefined,
            searchText: `${updated.nome} ${updated.cnpj || ''}`.trim(),
          }
          knownFavorecidosRef.current.set(updated.id, updatedOpt)

          if (favorecidoDialogTargetField === 'header') {
            setExtraFavorecidoOption(updatedOpt)
            setHeader((prev) => ({ ...prev, favorecido: updated.id }))
            setHeaderErrors((prev) => {
              const copy = { ...prev }
              delete copy.favorecido
              return copy
            })
          } else {
            // Linha específica no grid (favorecidoDialogTargetField é line.id)
            setExtraLineFavorecidoOptions((prev) => {
              const next = new Map(prev)
              next.set(updated.id, updatedOpt)
              return next
            })
            updateLineField(favorecidoDialogTargetField, 'favorecido', updated.id)
          }

          // Se o header estiver apontando para este favorecido (mesmo se o alvo foi uma linha), atualiza a opção extra
          setExtraFavorecidoOption((prev) => {
            if (favorecidoDialogTargetField === 'header' || prev?.value === updated.id) {
              return updatedOpt
            }
            return prev
          })

          // Atualizar opções das linhas se presente
          setExtraLineFavorecidoOptions((prev) => {
            const next = new Map(prev)
            next.set(updated.id, updatedOpt)
            return next
          })

          // Também atualizar na lista corrente de favorecidosOptions se estiver presente
          setFavorecidosOptions((prev) =>
            prev.map((opt) => (opt.value === updated.id ? updatedOpt : opt)),
          )

          // Invalidar e refazer o fetch de planos_contas e forma padrão do favorecido atualizado
          setFavorecidoPlanosCache((prev) => {
            const next = new Map(prev)
            next.delete(updated.id)
            return next
          })
          fetchFavorecidoPlanosContas(updated.id)
          invalidateLocalFavorecidoFormaCache(updated.id)
          invalidateFavorecidoFilialCache(updated.id)
          if (favorecidoDialogTargetField === 'header' || header.favorecido === updated.id) {
            fetchFavorecidoFormaPgto(updated.id, 'header')
          }

          toast({
            title: 'Sucesso',
            description: 'Favorecido atualizado com sucesso',
          })
          setFavorecidoDialogOpen(false)
        }
      } catch (err) {
        console.warn('[LancamentoLote] Erro ao salvar favorecido:', err)
        toast({
          variant: 'destructive',
          title: 'Erro ao salvar favorecido',
          description: obterMensagemErroUnificada(
            err,
            'Não foi possível salvar o favorecido. Tente novamente.',
          ),
          action: (
            <ToastAction altText="Tentar novamente" onClick={() => handleSaveFavorecido(formData)}>
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setFavorecidoIsSubmitting(false)
      }
    },
    [favorecidoDialogMode, favorecidoEditingRecord, favorecidoDialogTargetField],
  )

  // Recorrência bloqueada e conta sem recorrência derivadas
  const recorrenciaBloqueada = useMemo<boolean>(() => {
    if (header.recorrencia !== 'Sempre') return false
    return lines.some((line) => {
      const contaId = (line.conta || '').trim()
      if (!contaId) return false
      const contaInfo = planoContasMap.get(contaId)
      return !contaInfo || !contaInfo.habilita_recorrencia
    })
  }, [header.recorrencia, lines, planoContasMap])

  const contaSemRecorrencia = useMemo<boolean>(() => {
    const firstNonEmptyLine = lines.find((line) => Boolean((line.conta || '').trim()))
    if (!firstNonEmptyLine) return false
    const contaId = (firstNonEmptyLine.conta || '').trim()
    const contaInfo = planoContasMap.get(contaId)
    return !contaInfo || !contaInfo.habilita_recorrencia
  }, [lines, planoContasMap])

  // CHANGE 4: Link Forma de Pgto to Conta de Pgto e Filial selecionada
  // Ao selecionar uma Filial no cabeçalho, filtra as contas de pagamento autorizadas para aquela filial.
  // Em cima disso, filtra pelas contas compatíveis com a Forma de Pgto selecionada (contas_compativeis).
  // Se nenhuma filial estiver selecionada, mantém o filtro apenas por forma de pagamento.
  const { filteredContasPagamentoOptions, contaPagamentoMismatch } = useMemo(() => {
    const { filteredContas, selectedFilialId, allowedContaIds } = filterContasPagamento(
      rawContasPagamento,
      header.filial,
      rawFiliais,
      header.tipo,
      formasPgto,
      formasPgtoError,
    )

    const opts: ComboboxOption[] = filteredContas
      .filter((r) => r && r.id)
      .map((r) => ({
        value: String(r.id),
        label: String(r.nome || '').trim(),
        sublabel: r.tipo ? String(r.tipo).trim() : undefined,
        searchText: `${r.nome || ''} ${r.tipo || ''}`.trim(),
      }))
      .filter((o) => Boolean(o.value && o.label))

    // Se houver extraContaPagamentoOption, só inclui se pertencer à filial selecionada (ou se nenhuma filial selecionada)
    // e se for exatamente a conta atualmente selecionada no cabeçalho
    if (
      extraContaPagamentoOption &&
      !opts.some((o) => o.value === extraContaPagamentoOption.value)
    ) {
      const isCurrentlySelected = header.conta_pagamento === extraContaPagamentoOption.value
      const extraBelongsToFilial =
        !selectedFilialId ||
        (Array.isArray(rawContasPagamento) &&
          rawContasPagamento.some(
            (c) =>
              c.id === extraContaPagamentoOption.value &&
              Array.isArray(c.filiais) &&
              c.filiais.includes(selectedFilialId),
          ))

      if (isCurrentlySelected && extraBelongsToFilial) {
        opts.unshift(extraContaPagamentoOption)
      }
    }

    // Check mismatch: if conta_pagamento is selected, check if it's allowed by filial and forma
    let mismatch = false
    if (header.conta_pagamento) {
      const contaBelongsToFilial =
        !selectedFilialId ||
        (Array.isArray(rawContasPagamento) &&
          rawContasPagamento.some(
            (c) =>
              c.id === header.conta_pagamento &&
              Array.isArray(c.filiais) &&
              c.filiais.includes(selectedFilialId!),
          ))
      const contaCompatibleWithForma =
        !allowedContaIds || allowedContaIds.includes(header.conta_pagamento)
      if (!contaBelongsToFilial || !contaCompatibleWithForma) {
        mismatch = true
      }
    }

    return {
      filteredContasPagamentoOptions: opts,
      contaPagamentoMismatch: mismatch,
    }
  }, [
    header.filial,
    header.tipo,
    header.conta_pagamento,
    formasPgto,
    formasPgtoError,
    rawContasPagamento,
    rawFiliais,
    extraContaPagamentoOption,
  ])

  // Tipos da importação de XML e TAX_GUIDE_FAVORECIDO_MAP: lancamento-lote/useAplicarXml.ts (Onda 3c-1)

  // Helper para verificar se o lote já tem dados preenchidos
  const isLoteFilled = useCallback((): boolean => {
    if (header.favorecido.trim()) return true
    if (header.documento.trim()) return true
    if (header.vencimento_lote.trim()) return true
    if (header.conferente_id.trim()) return true
    if (lines.length > 1) return true
    if (lines.length === 1) {
      const l = lines[0]
      if (l.conta.trim()) return true
      if (l.valor_total_num > 0) return true
      if (l.peso_total_num > 0) return true
      if (l.descricao.trim()) return true
    }
    return false
  }, [header, lines])

  // Processamento e aplicação dos dados do XML no Lote
  const applyXmlData = useAplicarXml({
    dialogScrollContainerRef,
    editFetchCancelledRef,
    formasPgto,
    formasPgtoError,
    header,
    importedEnvelopeRef,
    planoContasMap,
    planoContasOptions,
    rawContasPagamento,
    rawFiliais,
    setChaveAcessoLote,
    setExtraContaPagamentoOption,
    setExtraFavorecidoOption,
    setHeader,
    setInformacoesComplementaresLote,
    setIsBottomFiscalExpanded,
    setIsTopFiscalExpanded,
    setLines,
    setXmlInformacoesComplementares,
    unidadesMedidaOptions,
    userInteractedFilialRef,
  })

  // Enviar XML para backend e verificar duplicidade de chave de acesso
  const executeXmlImport = useCallback(
    async (xmlContent: string) => {
      setIsImportingXml(true)
      try {
        const parsed = await pb.send<NFeImportResult>('/backend/v1/import/nfe', {
          method: 'POST',
          body: { xml: xmlContent },
        })

        console.log('[xml-import] parsed response:', JSON.stringify(parsed, null, 2))

        if (!parsed || !parsed.chave_acesso) {
          throw new Error('Retorno inválido')
        }

        // NF já lançada? Só conta lançamento ATIVO (ver buscarLancamentoAtivoDaChave).
        const jaLancada = await buscarLancamentoAtivoDaChave(parsed.chave_acesso)
        if (jaLancada) {
          avisarNfJaLancada(jaLancada, () => applyXmlData(parsed))
          return
        }

        await applyXmlData(parsed)
      } catch (err) {
        console.error('[LancamentoLote] Erro ao importar XML:', err)
        toast({
          variant: 'destructive',
          title: 'Não foi possível ler o XML',
          description: 'Não foi possível processar o arquivo XML.',
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                executeXmlImport(xmlContent)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsImportingXml(false)
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
      }
    },
    [applyXmlData],
  )

  // Enviar PDF para backend (assíncrono com polling de job) e verificar duplicidade de chave de acesso
  const executePdfImport = useCallback(
    async (pdfDataUrl: string) => {
      setIsImportingPdf(true)
      try {
        // 1. Enviar PDF para criar o job assíncrono
        const jobResponse = await pb.send<{ jobId: string; status: string }>(
          '/backend/v1/import/nfe-pdf',
          {
            method: 'POST',
            body: { pdfBase64: pdfDataUrl },
          },
        )

        const jobId = jobResponse?.jobId
        if (!jobId) {
          throw new Error('Não foi possível iniciar o processamento do PDF.')
        }

        // Tentar disparar processamento imediato em background (best-effort)
        pb.send('/backend/v1/import/nfe-pdf/process', {
          method: 'POST',
          body: { jobId },
        }).catch((e) => {
          console.debug('[LancamentoLote] Disparo de processamento imediato:', e)
        })

        // 2. Acompanhar o job até done ou error por polling (a cada ~2s, teto de 3 minutos)
        const MAX_POLL_TIME_MS = 3 * 60 * 1000 // 3 minutos
        const POLL_INTERVAL_MS = 2000
        const startTime = Date.now()

        let parsed: NFeImportResult | null = null

        while (Date.now() - startTime < MAX_POLL_TIME_MS) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS))

          try {
            const jobRec = await pb.collection('pdf_import_jobs').getOne(jobId, {
              requestKey: null,
            })

            const jobStatus = String(jobRec.status || '')
              .trim()
              .toLowerCase()

            if (jobStatus === 'done') {
              parsed = jobRec.result as NFeImportResult
              break
            }

            if (jobStatus === 'error') {
              const erroMsg =
                String(jobRec.erro || '').trim() ||
                'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
              throw new Error(erroMsg)
            }
          } catch (pollErr: any) {
            // Se foi lançado com mensagem de erro do job, propaga
            if (pollErr?.message && !pollErr.message.includes('autocancelled')) {
              // Checa se o erro vem da API PB (ex: 404) ou do job
              if (pollErr.status !== 404 && pollErr.status !== 0) {
                throw pollErr
              }
            }
          }
        }

        if (!parsed) {
          throw new Error(
            'O processamento do PDF excedeu o tempo limite. Tente novamente mais tarde.',
          )
        }

        // Estado EMPTY: quando não há itens
        if (!Array.isArray(parsed.itens) || parsed.itens.length === 0) {
          toast({
            variant: 'destructive',
            title: 'Documento sem itens',
            description:
              'Nenhum item foi encontrado no documento. Por favor, selecione uma DANFE ou fatura válida.',
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => {
                  pdfFileInputRef.current?.click()
                }}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
          return
        }

        // NF já lançada? Só conta lançamento ATIVO (ver buscarLancamentoAtivoDaChave).
        if (parsed.chave_acesso) {
          const jaLancada = await buscarLancamentoAtivoDaChave(parsed.chave_acesso)
          if (jaLancada) {
            avisarNfJaLancada(jaLancada, () => applyXmlData(parsed!))
            return
          }
        }

        await applyXmlData(parsed)
      } catch (err: any) {
        console.error('[LancamentoLote] Erro ao importar PDF:', err)
        const userMsg =
          err?.message && typeof err.message === 'string' && !err.message.includes('object')
            ? err.message
            : 'Não foi possível ler o PDF. Verifique se o arquivo é uma DANFE válida.'
        toast({
          variant: 'destructive',
          title: 'Erro ao importar PDF',
          description: userMsg,
          action: (
            <ToastAction
              altText="Tentar novamente"
              onClick={() => {
                executePdfImport(pdfDataUrl)
              }}
            >
              Tentar novamente
            </ToastAction>
          ),
        })
      } finally {
        setIsImportingPdf(false)
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
      }
    },
    [applyXmlData],
  )

  // Manipulador de upload de arquivo PDF ou Imagem (PNG/JPG)
  const handlePdfFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg']
      const fileNameLower = file.name.toLowerCase()
      const isPdfExt = fileNameLower.endsWith('.pdf')
      const isPngExt = fileNameLower.endsWith('.png')
      const isJpgExt = fileNameLower.endsWith('.jpg') || fileNameLower.endsWith('.jpeg')

      const isPdf = file.type === 'application/pdf' || isPdfExt
      const isImage =
        file.type === 'image/png' || file.type === 'image/jpeg' || isPngExt || isJpgExt

      if (
        (!file.type && !isPdfExt && !isPngExt && !isJpgExt) ||
        (file.type && !allowedMimes.includes(file.type) && !isPdfExt && !isPngExt && !isJpgExt)
      ) {
        toast({
          variant: 'destructive',
          title: 'Arquivo inválido',
          description: 'Nao foi possivel ler o arquivo. Use PDF, PNG ou JPG.',
        })
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
        return
      }

      // Validação de tamanho: PDF até 5 MiB; imagens até 5 MiB em disco
      const MAX_SIZE_BYTES = 5 * 1024 * 1024
      if (file.size > MAX_SIZE_BYTES) {
        toast({
          variant: 'destructive',
          title: 'Arquivo muito grande',
          description: 'O arquivo excede o limite permitido de 5 MB. Selecione um arquivo menor.',
        })
        if (pdfFileInputRef.current) {
          pdfFileInputRef.current.value = ''
        }
        return
      }

      const processDataUrl = async (dataUrl: string) => {
        if (!dataUrl) {
          toast({
            variant: 'destructive',
            title: 'Arquivo vazio',
            description: 'O arquivo selecionado está vazio.',
          })
          return
        }

        if (isLoteFilled()) {
          setPendingPdfDataUrl(dataUrl)
          setPendingReplaceType('pdf')
          setShowReplaceDialog(true)
        } else {
          await executePdfImport(dataUrl)
        }
      }

      if (isImage) {
        // Redimensionar imagens para largura máxima 1400 pixels e re-encodar como JPEG qualidade 0.8
        const img = new Image()
        const objectUrl = URL.createObjectURL(file)
        img.onload = () => {
          URL.revokeObjectURL(objectUrl)
          const MAX_WIDTH = 1400
          let targetWidth = img.width
          let targetHeight = img.height

          if (targetWidth > MAX_WIDTH) {
            targetHeight = Math.round((targetHeight * MAX_WIDTH) / targetWidth)
            targetWidth = MAX_WIDTH
          }

          const canvas = document.createElement('canvas')
          canvas.width = targetWidth
          canvas.height = targetHeight
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            // Fallback se não conseguir canvas 2d
            const reader = new FileReader()
            reader.onload = (ev) => processDataUrl(String(ev.target?.result || ''))
            reader.readAsDataURL(file)
            return
          }

          ctx.drawImage(img, 0, 0, targetWidth, targetHeight)
          const resizedDataUrl = canvas.toDataURL('image/jpeg', 0.8)
          processDataUrl(resizedDataUrl)
        }
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl)
          toast({
            variant: 'destructive',
            title: 'Erro de leitura',
            description: 'Não foi possível ler a imagem selecionada.',
          })
          if (pdfFileInputRef.current) {
            pdfFileInputRef.current.value = ''
          }
        }
        img.src = objectUrl
      } else {
        // PDF: enviar como está
        const reader = new FileReader()
        reader.onload = async (event) => {
          const dataUrl = String(event.target?.result || '')
          await processDataUrl(dataUrl)
        }

        reader.onerror = () => {
          toast({
            variant: 'destructive',
            title: 'Erro de leitura',
            description: 'Não foi possível ler o arquivo selecionado.',
          })
          if (pdfFileInputRef.current) {
            pdfFileInputRef.current.value = ''
          }
        }

        reader.readAsDataURL(file)
      }
    },
    [executePdfImport, isLoteFilled],
  )

  // Manipulador de upload de arquivo XML
  const handleXmlFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      if (!file) return

      if (!file.name.toLowerCase().endsWith('.xml')) {
        toast({
          variant: 'destructive',
          title: 'Arquivo inválido',
          description: 'Selecione um arquivo XML',
        })
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
        return
      }

      const reader = new FileReader()
      reader.onload = async (event) => {
        const text = String(event.target?.result || '')
        if (!text) {
          toast({
            variant: 'destructive',
            title: 'Arquivo vazio',
            description: 'O arquivo XML selecionado está vazio.',
          })
          return
        }

        if (isLoteFilled()) {
          setPendingXmlText(text)
          setPendingReplaceType('xml')
          setShowReplaceDialog(true)
        } else {
          await executeXmlImport(text)
        }
      }

      reader.onerror = () => {
        toast({
          variant: 'destructive',
          title: 'Erro de leitura',
          description: 'Não foi possível ler o arquivo selecionado.',
        })
        if (xmlFileInputRef.current) {
          xmlFileInputRef.current.value = ''
        }
      }

      reader.readAsText(file)
    },
    [executeXmlImport, isLoteFilled],
  )

  // Combined options including extra injected options (from edit mode)
  const combinedFavorecidosOptions = useMemo(() => {
    const list = Array.isArray(favorecidosOptions) ? favorecidosOptions : []
    if (!extraFavorecidoOption || !extraFavorecidoOption.value) return list
    if (list.some((o) => o?.value === extraFavorecidoOption.value)) return list
    return [extraFavorecidoOption, ...list]
  }, [favorecidosOptions, extraFavorecidoOption])

  // Combined options for per-line Favorecido combobox including extra options for all selected line favorecidos
  const combinedLineFavorecidosOptions = useMemo(() => {
    const list = Array.isArray(combinedFavorecidosOptions) ? [...combinedFavorecidosOptions] : []
    const lineFavIds = new Set<string>()
    for (const l of lines) {
      const fav = (l.favorecido || '').trim()
      if (fav) {
        lineFavIds.add(fav)
      }
    }

    const extrasToInject: ComboboxOption[] = []
    for (const favId of lineFavIds) {
      if (!list.some((o) => o?.value === favId)) {
        const extraOpt =
          extraLineFavorecidoOptions.get(favId) || knownFavorecidosRef.current.get(favId)
        if (extraOpt && extraOpt.value) {
          extrasToInject.push(extraOpt)
        }
      }
    }

    if (extrasToInject.length > 0) {
      return [...extrasToInject, ...list]
    }
    return list
  }, [combinedFavorecidosOptions, lines, extraLineFavorecidoOptions])

  // Cache known favorecidos whenever favorecidosOptions or extraFavorecidoOption changes
  useEffect(() => {
    if (Array.isArray(favorecidosOptions)) {
      favorecidosOptions.forEach((opt) => {
        if (opt?.value) {
          knownFavorecidosRef.current.set(opt.value, opt)
        }
      })
    }
  }, [favorecidosOptions])

  useEffect(() => {
    if (extraFavorecidoOption?.value) {
      knownFavorecidosRef.current.set(extraFavorecidoOption.value, extraFavorecidoOption)
    }
  }, [extraFavorecidoOption])

  // Ensure extra options are available for any favorecido currently selected in grid lines
  useEffect(() => {
    const missingIds: string[] = []
    const newOptionsToSet: Array<[string, ComboboxOption]> = []

    for (const line of lines) {
      const favId = (line.favorecido || '').trim()
      if (!favId) continue

      const known = knownFavorecidosRef.current.get(favId)
      if (known) {
        if (!extraLineFavorecidoOptions.has(favId)) {
          newOptionsToSet.push([favId, known])
        }
      } else {
        if (!fetchingFavorecidoIdsRef.current.has(favId)) {
          missingIds.push(favId)
        }
      }
    }

    if (newOptionsToSet.length > 0) {
      setExtraLineFavorecidoOptions((prev) => {
        const next = new Map(prev)
        for (const [id, opt] of newOptionsToSet) {
          next.set(id, opt)
        }
        return next
      })
    }

    for (const favId of missingIds) {
      fetchingFavorecidoIdsRef.current.add(favId)
      pb.collection('fornecedores')
        .getOne(favId, { fields: 'id,nome,cnpj', requestKey: null })
        .then((favRecord) => {
          if (favRecord) {
            const fNome = String(favRecord.nome || '').trim()
            const fCnpj = String(favRecord.cnpj || '').trim()
            if (fNome) {
              const opt: ComboboxOption = {
                value: favRecord.id,
                label: fNome,
                sublabel: fCnpj || undefined,
                searchText: `${fNome} ${fCnpj}`.trim(),
              }
              knownFavorecidosRef.current.set(favRecord.id, opt)
              setExtraLineFavorecidoOptions((prev) => {
                const next = new Map(prev)
                next.set(favRecord.id, opt)
                return next
              })
            }
          }
        })
        .catch((err) => {
          console.warn(
            '[LancamentoLote] Não foi possível carregar favorecido da linha por ID:',
            err,
          )
        })
        .finally(() => {
          fetchingFavorecidoIdsRef.current.delete(favId)
        })
    }
  }, [lines, extraLineFavorecidoOptions])

  const combinedConferentesOptions = useMemo(() => {
    const list = Array.isArray(conferentesOptions) ? conferentesOptions : []
    if (!extraConferenteOption || !extraConferenteOption.value) return list
    if (list.some((o) => o?.value === extraConferenteOption.value)) return list
    return [extraConferenteOption, ...list]
  }, [conferentesOptions, extraConferenteOption])

  // EDIT C & D: Auto-calculate header Data Vcto (lote) for credit card purchases
  useEffect(() => {
    // Triggers: Forma change to "Credito", Conta change to Cartao Credito, header "Quando" (or data) change
    const retrato = vctoGravadoRef.current
    if (retrato) {
      const mesmaBase =
        retrato.tipo === String(header.tipo || '') &&
        retrato.conta === String(header.conta_pagamento || '') &&
        retrato.data === String(header.data || '').slice(0, 10)
      if (mesmaBase) {
        setIsVctoLoteAuto(false)
        return
      }
      vctoGravadoRef.current = null
    }
    const tipoNome = String(header.tipo || '').trim()
    const tipoNomeNorm = String(header.tipo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    const isCredito = tipoNomeNorm.includes('credito')

    const matchedConta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
    const isCartaoCredito = matchedConta?.tipo === 'Cartao Credito'

    const hasNumericDiaVencimento =
      typeof matchedConta?.dia_vencimento === 'number' &&
      !isNaN(matchedConta.dia_vencimento) &&
      matchedConta.dia_vencimento > 0

    const matchedForma = formasPgto.find(
      (f) =>
        f.nome.toLowerCase() === tipoNome.toLowerCase() ||
        f.nome
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '') ===
          tipoNome
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, ''),
    )

    const effectiveDiasFechamento =
      typeof matchedConta?.dia_fechamento === 'number' && !isNaN(matchedConta.dia_fechamento)
        ? matchedConta.dia_fechamento
        : typeof matchedForma?.dias_fechamento === 'number' && !isNaN(matchedForma.dias_fechamento)
          ? matchedForma.dias_fechamento
          : null

    const hasNumericDiasFechamento = effectiveDiasFechamento !== null

    const hasQuandoDate = Boolean(header.data && String(header.data).trim())
    const userNotManuallyEdited = !userEditedVctoLoteRef.current

    if (isCredito && isCartaoCredito) {
      if (!hasNumericDiaVencimento || !hasNumericDiasFechamento) {
        toast({
          variant: 'destructive',
          title: 'Configuração de cartão incompleta',
          description:
            'A conta do cartão selecionada precisa dos dias de vencimento e fechamento configurados.',
        })
        setIsVctoLoteAuto(false)
        return
      }

      if (hasQuandoDate && userNotManuallyEdited) {
        try {
          const calculated = calculateCreditCardVencimento(
            header.data,
            matchedConta!.dia_vencimento!,
            effectiveDiasFechamento!,
          )
          if (calculated) {
            setHeader((prev) => ({
              ...prev,
              vencimento_lote: calculated.iso,
              vencimento_lote_display: calculated.display,
            }))
            setIsVctoLoteAuto(true)
            return
          }
        } catch (errRecalc) {
          console.error('[LancamentoLote] Erro ao calcular vencimento do cartão:', errRecalc)
          toast({
            variant: 'destructive',
            title: 'Erro ao calcular vencimento',
            description: 'Não foi possível calcular o vencimento do cartão. Tente novamente.',
          })
        }
      }
    }

    // Non-credit or criteria not met: if it was auto-calculated, clear auto badge
    setIsVctoLoteAuto(false)
  }, [
    header.tipo,
    header.conta_pagamento,
    header.data,
    header.recorrencia,
    rawContasPagamento,
    formasPgto,
  ])

  const getHeaderVctoPlaceholder = () => {
    const tipoNome = (header.tipo || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
    if (
      tipoNome === 'pix' ||
      tipoNome === 'dinheiro' ||
      tipoNome.includes('debito') ||
      tipoNome.includes('transferencia')
    ) {
      return 'Não se aplica'
    }
    // Boleto, Conta Fiado, Credito, etc.
    return 'dd/mm/aaaa'
  }
  const updateLineField = (
    lineId: string,
    field: keyof GridLine,
    val: string | number | boolean,
  ) => {
    if (field === 'favorecido' && typeof val === 'string' && val.trim()) {
      const opt =
        combinedLineFavorecidosOptions.find((o) => o?.value === val) ||
        favorecidosOptions.find((o) => o?.value === val) ||
        (extraFavorecidoOption?.value === val ? extraFavorecidoOption : null) ||
        knownFavorecidosRef.current.get(val)
      if (opt) {
        knownFavorecidosRef.current.set(val, opt)
        setExtraLineFavorecidoOptions((prev) => {
          if (prev.has(val)) return prev
          const next = new Map(prev)
          next.set(val, opt)
          return next
        })
      }
    }

    setLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line
        const updated = { ...line, [field]: val }

        if (field === 'valor_total') {
          if (typeof val === 'number') {
            updated.valor_total_num = val
            updated.valor_total = formatCurrencyBR(val)
          } else {
            const parsed = parseCurrencyBR(String(val))
            updated.valor_total_num = parsed ?? 0
          }
        }

        if (field === 'peso_total') {
          if (typeof val === 'number') {
            updated.peso_total_num = val
            updated.peso_total = formatWeightBR(val)
          } else {
            const parsed = parseWeightBR(String(val))
            updated.peso_total_num = parsed ?? 0
          }
        }

        // Recalculate $/Kg if qtd, peso_total, peso_total_num, valor_total or valor_total_num changed
        if (
          field === 'qtd' ||
          field === 'peso_total' ||
          field === 'peso_total_num' ||
          field === 'valor_total' ||
          field === 'valor_total_num'
        ) {
          // Custo por unidade de CONSUMO: aplica o FCCE quando a linha está em
          // unidade diferente do consumo (ver `calculateValorKg`).
          const convLinha = conversaoDaLinha(updated as GridLine)
          updated.valor_peso_kg_num = calculateValorKg(
            updated.valor_total_num,
            updated.peso_total_num,
            updated.qtd,
            convLinha.fator,
            convLinha.linhaEhConsumo,
          )
        }

        // Auto-preenchimento da Unid a partir de unidade_padrao
        if (field === 'conta' && typeof val === 'string') {
          const itemInfo = planoContasMap.get(val)
          if (itemInfo?.unidade_padrao) {
            updated.unidade_medida = itemInfo.unidade_padrao
          } else {
            updated.unidade_medida = ''
          }
        }

        return updated
      }),
    )

    // Clear inline error if field fixed
    setLineErrors((prev) => {
      if (!prev[lineId]) return prev
      const lineErrs = { ...prev[lineId] }
      delete lineErrs[field as string]
      if (field === 'valor_total' || field === 'valor_total_num') {
        delete lineErrs.valor_total
      }
      return { ...prev, [lineId]: lineErrs }
    })

    // Seleção manual de conta: buscar SKU vinculado e preencher Unid e Qtd, com fallback
    if (field === 'conta' && typeof val === 'string' && val.trim()) {
      const selectedContaId = val.trim()
      const currentTargetLine = lines.find((l) => l.id === lineId)
      const fornecedorId = currentTargetLine?.fornecedor_id || header.favorecido
      const codigoXml = currentTargetLine?.codigo_xml
      const descricaoXml = currentTargetLine?.descricao_xml
      const contaInfo = planoContasMap.get(selectedContaId)

      ;(async () => {
        try {
          let matchedSku: Record<string, unknown> | undefined

          // 1. Quando a conta tem origem_tipo = "insumo", resolver o SKU diretamente pelo id = origem_id SEM filtro de fornecedor
          if (contaInfo?.origem_tipo === 'insumo' && contaInfo.origem_id) {
            try {
              const skuRecord = await pb.collection('skus').getOne(contaInfo.origem_id, {
                requestKey: null,
              })
              if (skuRecord) {
                matchedSku = skuRecord as unknown as Record<string, unknown>
              }
            } catch (skuDirectErr) {
              console.warn('[LancamentoLote] Insumo por origem_id não encontrado:', skuDirectErr)
            }
          }

          // Fallback: se não for origem_tipo "insumo" ou se não encontrou o SKU por origem_id, manter busca por plano_conta_pai
          if (!matchedSku) {
            const contaNomeClean = (contaInfo?.nome || '')
              .replace(/\s*\((Insumo|Produto)\)$/i, '')
              .trim()
              .toLowerCase()

            if (fornecedorId) {
              const skusWithSupplier = await pb.collection('skus').getFullList({
                filter: `plano_conta_pai = "${selectedContaId}" && fornecedor ~ "${fornecedorId}"`,
                requestKey: null,
              })
              if (skusWithSupplier.length > 0) {
                // Preferir o sku cujo item seja igual ao nome da conta, antes do primeiro da lista
                const contaNomeSemAcento = contaNomeClean
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                const nameMatch = skusWithSupplier.find((s) => {
                  const sNome = String(s.item || s.nome || '')
                    .trim()
                    .toLowerCase()
                  const sNomeSemAcento = sNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                  return sNome === contaNomeClean || sNomeSemAcento === contaNomeSemAcento
                })
                matchedSku = (nameMatch || skusWithSupplier[0]) as unknown as
                  | Record<string, unknown>
                  | undefined
              }
            }

            if (!matchedSku) {
              const skusAny = await pb.collection('skus').getFullList({
                filter: `plano_conta_pai = "${selectedContaId}"`,
                requestKey: null,
              })
              if (skusAny.length > 0) {
                // Preferir o sku cujo item seja igual ao nome da conta, antes do primeiro da lista
                const contaNomeSemAcento = contaNomeClean
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '')
                const nameMatch = skusAny.find((s) => {
                  const sNome = String(s.item || s.nome || '')
                    .trim()
                    .toLowerCase()
                  const sNomeSemAcento = sNome.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                  return sNome === contaNomeClean || sNomeSemAcento === contaNomeSemAcento
                })
                matchedSku = (nameMatch || skusAny[0]) as unknown as
                  | Record<string, unknown>
                  | undefined
              }
            }
          }

          // Se encontrou SKU vinculado, pré-preencher Unid e Qtd a partir dele
          if (matchedSku) {
            setLines((prev) =>
              prev.map((line) => {
                if (line.id !== lineId) return line
                // Se o usuário já tiver mudado a conta neste meio tempo, não sobrescreve
                if (line.conta !== selectedContaId) return line

                // a. Preencher Unid com o id do registro em unidadesMedidaOptions cuja sigla corresponda à unidade de estoque (unidade_contagem) do SKU
                let resolvedUnidId = line.unidade_medida
                const rawUnidadeEstoque = matchedSku?.unidade_contagem || matchedSku?.unidade_compra
                const unidadeEstoque = rawUnidadeEstoque ? String(rawUnidadeEstoque).trim() : ''

                if (unidadeEstoque) {
                  const uNorm = unidadeEstoque
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .trim()

                  const foundUnid = unidadesMedidaOptions.find((u) => {
                    const labelNorm = (u.label || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    const sublabelNorm = (u.sublabel || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '')
                      .trim()
                    const firstSubPart = sublabelNorm.split('—')[0]?.trim() || ''

                    return (
                      labelNorm === uNorm || firstSubPart === uNorm || u.value === unidadeEstoque
                    )
                  })

                  if (foundUnid) {
                    resolvedUnidId = foundUnid.value
                  }
                  // Se não encontrou em unidadesMedidaOptions, mantém a Unid atual (já preenchida pelo fallback síncrono de unidade_padrao)
                }

                // b. ESCALA PELO FCCE -> peso_total, NÃO por `qtd`
                // (Fábio, 14/11/2026). `qtd` foi fixado em 1 e oculto na v0.0.1907;
                // enquanto o fator era escrito em `qtd`, ele não chegava ao estoque.
                // A grandeza canônica do sistema é `peso_total` (o "Qtd/Peso").
                const rawFcc = matchedSku?.fator_conversao_compra
                const fatorFcce =
                  typeof rawFcc === 'number' && !isNaN(rawFcc) && rawFcc > 0 ? rawFcc : 1

                // Se o usuário já digitou uma grandeza nesta linha, o valor DELE manda
                // (mesma regra do de-para: o digitado prevalece). Só escala o vazio.
                const pesoAtualNum =
                  typeof line.peso_total_num === 'number' && line.peso_total_num > 0
                    ? line.peso_total_num
                    : 0
                const novoPesoNum = pesoAtualNum > 0 ? pesoAtualNum : fatorFcce
                const novoPesoStr = pesoAtualNum > 0 ? line.peso_total : formatWeightBR(novoPesoNum)

                // c. Recalcular o valor por unidade sobre a grandeza nova
                const newValorKg = calculateValorKg(line.valor_total_num, novoPesoNum, 1)

                // d. CORREÇÃO 12/11/2026: gravar o vínculo do item na linha.
                // Antes o SKU era usado só para derivar Unidade/Qtd e era descartado,
                // então o lançamento saía com conta correta e sku vazio — o estoque
                // não tinha o que baixar. Agora o id fica na linha e vai no payload.
                const matchedId = matchedSku ? String(matchedSku.id || '').trim() : ''
                const matchedEhProduto =
                  contaInfo?.origem_tipo === 'produto' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_venda' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_preparado' ||
                  String(contaInfo?.comportamento_item || '') === 'produto_revenda'

                return {
                  ...line,
                  unidade_medida: resolvedUnidId,
                  qtd: '1',
                  peso_total: novoPesoStr,
                  peso_total_num: novoPesoNum,
                  valor_peso_kg_num: newValorKg,
                  sku: matchedId && !matchedEhProduto ? matchedId : line.sku,
                  produto: matchedId && matchedEhProduto ? matchedId : line.produto,
                }
              }),
            )
          }

          // APRENDIZADO DO DE-PARA (Fábio, 14/11/2026) — o digitado vence.
          if (matchedSku && matchedSku.id && fornecedorId && (codigoXml || descricaoXml)) {
            let fator = 1
            if (
              typeof matchedSku?.fator_conversao_compra === 'number' &&
              (matchedSku.fator_conversao_compra as number) > 0
            ) {
              fator = matchedSku.fator_conversao_compra as number
            }
            try {
              const linhaAtual = lines.find((l) => l.id === currentTargetLine?.id)
              const qtdDigitada = Number(linhaAtual?.peso_total_num) || 0
              // FIX v0.0.1958: itensList não existia neste escopo — os itens do XML
              // importado vivem no envelope guardado em importedEnvelopeRef.
              const qtdXmlOriginal =
                Number(
                  importedEnvelopeRef.current?.itens?.find((it) => it.codigo_produto === codigoXml)
                    ?.quantidade,
                ) || 0
              if (qtdDigitada > 0 && qtdXmlOriginal > 0) {
                const razao = qtdDigitada / qtdXmlOriginal
                if (razao > 0 && Math.abs(razao - fator) > 0.0001) {
                  fator = Math.round(razao * 10000) / 10000
                }
              }
            } catch (errAprende) {
              console.warn('[depara] falha ao calcular fator aprendido:', errAprende)
            }
            try {
              await pb.send('/backend/v1/depara/save', {
                method: 'POST',
                body: {
                  fornecedorId,
                  codigo_xml: codigoXml || '',
                  descricao_xml: descricaoXml || '',
                  skuId: matchedSku.id,
                  conta_id: selectedContaId,
                  conta: selectedContaId,
                  unidade_xml: currentTargetLine?.unidade_xml || undefined,
                  fator_conversao: fator,
                  confianca: 'manual',
                },
              })
            } catch (errSave) {
              console.warn('[depara] Falha ao salvar aprendizado de-para:', errSave)
            }
          }
        } catch (skuLookupErr) {
          console.warn('[LancamentoLote] Erro ao buscar SKU vinculado à conta:', skuLookupErr)
          toast({
            variant: 'destructive',
            title: 'Erro ao carregar dados do insumo',
            description: 'Não foi possível carregar as informações do insumo. Tente novamente.',
            action: (
              <ToastAction
                altText="Tentar novamente"
                onClick={() => updateLineField(lineId, 'conta', selectedContaId)}
              >
                Tentar novamente
              </ToastAction>
            ),
          })
        }
      })()
    }
  }

  // CHANGE 2 & 6: Avaliar expressão ou número simples no campo Peso
  const evaluatePeso = useCallback(
    (lineId: string) => {
      setLines((prev) =>
        prev.map((line) => {
          if (line.id !== lineId) return line
          const raw = String(line.peso_total || '').trim()
          if (!raw) {
            return {
              ...line,
              peso_total: '',
              peso_total_num: 0,
              valor_peso_kg_num: calculateValorKg(line.valor_total_num, 0, line.qtd),
            }
          }

          // Se contém operador (*, /, +, -, x, X)
          const hasOp = /[*xX/+-]/.test(raw)
          if (hasOp) {
            const evaluated = parseExpression(raw)
            if (evaluated !== null && !isNaN(evaluated) && evaluated >= 0) {
              const formatted = formatWeight(evaluated)
              const updated = {
                ...line,
                peso_total: formatted,
                peso_total_num: evaluated,
              }
              updated.valor_peso_kg_num = calculateValorKg(
                line.valor_total_num,
                evaluated,
                line.qtd,
              )
              return updated
            } else {
              // Inválido: feedback visual vermelho por 300ms e restaura valor anterior
              triggerExpressionError(`${lineId}_peso`)
              const fallbackStr = line.peso_total_num > 0 ? formatWeight(line.peso_total_num) : ''
              return {
                ...line,
                peso_total: fallbackStr,
              }
            }
          } else {
            // Plain number (sem operador): normalizar e formatar com formatWeight
            const parsed = parseWeightBR(raw)
            if (parsed !== null && !isNaN(parsed) && parsed >= 0) {
              const formatted = formatWeight(parsed)
              const updated = {
                ...line,
                peso_total: formatted,
                peso_total_num: parsed,
              }
              updated.valor_peso_kg_num = calculateValorKg(line.valor_total_num, parsed, line.qtd)
              return updated
            } else if (line.peso_total_num > 0) {
              return {
                ...line,
                peso_total: formatWeight(line.peso_total_num),
              }
            } else {
              return {
                ...line,
                peso_total: '',
                peso_total_num: 0,
                valor_peso_kg_num: calculateValorKg(line.valor_total_num, 0, line.qtd),
              }
            }
          }
        }),
      )
    },
    [triggerExpressionError],
  )

  // CHANGE 3 & 6: Avaliar expressão ou número simples no campo $ Total
  const evaluateValorTotal = useCallback(
    (lineId: string) => {
      setLines((prev) =>
        prev.map((line) => {
          if (line.id !== lineId) return line
          const raw = String(line.valor_total || '').trim()
          if (!raw) {
            return {
              ...line,
              valor_total: '',
              valor_total_num: 0,
              valor_peso_kg_num: 0,
            }
          }

          // Se contém operador (*, /, +, -, x, X)
          const hasOp = /[*xX/+-]/.test(raw)
          if (hasOp) {
            const evaluated = parseExpression(raw)
            if (evaluated !== null && !isNaN(evaluated) && evaluated >= 0) {
              const formatted = formatCurrency(evaluated)
              const updated = {
                ...line,
                valor_total: formatted,
                valor_total_num: evaluated,
              }
              updated.valor_peso_kg_num = calculateValorKg(evaluated, line.peso_total_num, line.qtd)
              return updated
            } else {
              // Inválido: feedback visual vermelho por 300ms e restaura valor anterior
              triggerExpressionError(`${lineId}_valor_total`)
              const fallbackStr =
                line.valor_total_num > 0 ? formatCurrency(line.valor_total_num) : ''
              return {
                ...line,
                valor_total: fallbackStr,
              }
            }
          } else {
            // Plain number (com ou sem vírgula decimal): normalizar e formatar com formatCurrency
            const parsed = parseCurrencyBR(raw)
            if (parsed !== null && !isNaN(parsed) && parsed >= 0) {
              const formatted = formatCurrency(parsed)
              const updated = {
                ...line,
                valor_total: formatted,
                valor_total_num: parsed,
              }
              updated.valor_peso_kg_num = calculateValorKg(parsed, line.peso_total_num, line.qtd)
              return updated
            } else if (line.valor_total_num > 0) {
              return {
                ...line,
                valor_total: formatCurrency(line.valor_total_num),
              }
            } else {
              return {
                ...line,
                valor_total: '',
                valor_total_num: 0,
                valor_peso_kg_num: 0,
              }
            }
          }
        }),
      )
    },
    [triggerExpressionError],
  )

  // CHANGE 2 & 6: Handler de teclado e input para campo Peso
  // Substitui a máscara direita->esquerda por plain number / expressão, avaliando em Enter, Tab ou Blur
  const handlePesoKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    lineId: string,
    idx: number,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      evaluatePeso(lineId)
      handleLineKeyDown(e, idx, false)
      return
    }

    if (e.key === 'Tab') {
      evaluatePeso(lineId)
      return
    }
  }

  const handlePesoBlur = (lineId: string) => {
    evaluatePeso(lineId)
  }

  // CHANGE 3 & 6: Handler de teclado e input para campo $ Total
  // Substitui a máscara de moeda direita->esquerda por plain number / expressão, avaliando em Enter, Tab ou Blur
  const handleValorTotalKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    lineId: string,
    idx: number,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      evaluateValorTotal(lineId)
      handleLineKeyDown(e, idx, false)
      return
    }

    if (e.key === 'Tab') {
      evaluateValorTotal(lineId)
      return
    }
  }

  const handleValorTotalBlur = (lineId: string) => {
    evaluateValorTotal(lineId)
  }

  // Add line
  const handleAddLine = () => {
    setLines((prev) => [...prev, createEmptyGridLine()])
  }

  // Duplicate line
  const handleDuplicateLine = (sourceLineId: string) => {
    const sourceIdx = lines.findIndex((l) => l.id === sourceLineId)
    if (sourceIdx === -1) return
    const source = lines[sourceIdx]

    const newLineId = crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())
    const newLine: GridLine = {
      id: newLineId,
      conta: source.conta,
      favorecido: source.favorecido || '',
      unidade_medida: source.unidade_medida,
      qtd: source.qtd,
      peso_total: source.peso_total,
      peso_total_num: source.peso_total_num,
      valor_total: source.valor_total,
      valor_total_num: source.valor_total_num,
      valor_peso_kg_num: source.valor_peso_kg_num,
      tipo_mov: source.tipo_mov,
      descricao: source.descricao,
      vencimento: source.vencimento,
      vencimento_display: source.vencimento_display,
      vencimento_auto: source.vencimento_auto,
      manualEdited: source.manualEdited,
      destino: source.destino,
      codigo_xml: source.codigo_xml,
      descricao_xml: source.descricao_xml,
      fornecedor_id: source.fornecedor_id,
      unidade_xml: source.unidade_xml,
    }

    setLines((prev) => {
      const copy = [...prev]
      copy.splice(sourceIdx + 1, 0, newLine)
      return copy
    })

    // Foco no campo Favorecido da nova linha
    setTimeout(() => {
      const el = gridLineRefs.current.get(`${newLineId}_favorecido`)
      if (el) {
        el.focus()
      }
    }, 0)
  }

  // Remove line with min 1 rule
  const handleRemoveLine = (lineId: string) => {
    // EXCLUIR O ITEM, NÃO A LINHA (Fábio, 09/12/2026).
    //
    // Na grade de lote parcelado a linha é (item x parcela). Remover UMA linha
    // deixava as outras parcelas do mesmo item na tela — e no save virava um
    // item com metade das ocorrências, sem que ninguém tivesse pedido isso.
    // A unidade de decisão é o ITEM (a mesma régua da validação e do
    // cancelamento): a lixeira remove o item inteiro.
    //
    // A identidade é a mesma da grade: sku -> produto -> codigo_xml ->
    // descricao + valor. `valor` entra porque há itens distintos com a mesma
    // descrição na mesma parcela (Giro Sicredi: amortização e juros).
    // Para linha sem parcela (compra de 1x), a identidade não tem o que juntar
    // e o comportamento antigo continua: remove só aquela linha.
    const alvo = lines.find((l) => l.id === lineId)
    const chaveDoAlvo = alvo ? identidadeDaLinhaDoGrid(alvo) : ''
    const temParcelas = lines.some((l) => typeof l.parcelaAtual === 'number' && l.parcelaAtual > 0)
    const afetadas =
      alvo && chaveDoAlvo && temParcelas
        ? lines.filter((l) => identidadeDaLinhaDoGrid(l) === chaveDoAlvo)
        : []

    if (afetadas.length > 1) {
      // Trava por parcela paga: se QUALQUER uma das N parcelas está liquidada,
      // não remove o item — o caminho é estornar o pagamento primeiro.
      if (afetadas.some((l) => linhaTravadaPorParcela(l)) || linhaTravadaPorParcela(alvo!)) {
        toast({
          variant: 'destructive',
          title: 'Ação não permitida',
          description:
            'Uma das parcelas deste item está paga. Estorne o pagamento antes de excluir o item.',
        })
        return
      }
      if (lines.length - afetadas.length < 1) {
        toast({
          variant: 'destructive',
          title: 'Atenção',
          description: 'É necessário pelo menos um item',
        })
        return
      }
      const ids = new Set(afetadas.map((l) => l.id))
      setLines((prev) => prev.filter((l) => !ids.has(l.id)))
      setLineErrors((prev) => {
        const next = { ...prev }
        ids.forEach((id) => delete next[id])
        return next
      })
      toast({
        title: 'Item removido',
        description: `As ${afetadas.length} parcelas deste item foram retiradas do lote.`,
      })
      return
    }

    if (lines.length <= 1) {
      toast({
        variant: 'destructive',
        title: 'Atenção',
        description: 'É necessário pelo menos um item',
      })
      return
    }
    setLines((prev) => prev.filter((l) => l.id !== lineId))
    setLineErrors((prev) => {
      const next = { ...prev }
      delete next[lineId]
      return next
    })
  }

  // CHANGE 2: Batch total sum across all $ Total inputs
  const batchTotal = useMemo(() => {
    if (!Array.isArray(lines)) return 0
    return lines.reduce((acc, line) => {
      const v =
        typeof line?.valor_total_num === 'number' && !isNaN(line.valor_total_num)
          ? line.valor_total_num
          : 0
      return acc + v
    }, 0)
  }, [lines])

  const divergenciaValor = useMemo(() => {
    if (typeof draftSummary?.valor !== 'number' || isNaN(draftSummary.valor)) {
      return false
    }
    const diff = Math.round(Math.abs(draftSummary.valor - batchTotal) * 100) / 100
    return diff > 0.01
  }, [draftSummary?.valor, batchTotal])

  // Creation flow flag: true when not editing an existing lote, not duplicating, and not editing a series
  const isCreationFlow = !editLoteId && !duplicateLoteId && !editSeriesId
  // DUPLICAR MONTA COMO CRIAÇÃO NA TELA (Fábio, 18/12/2026). Duplicar não é edição: não
  // há registros a preservar. Tratada como edição, a grade de parcelas abria vazia
  // ("PARCELAS (0)") e as validações do cabeçalho eram puladas, deixando o Salvar livre
  // sem checar nada. Vale só para a TELA (grade, validações, trava do Salvar); a
  // gravação da duplicação segue como era (já gravava certo — teste do dono, 42 registros).
  const montaComoCriacao = isCreationFlow || Boolean(duplicateLoteId)

  // Live validations memo for creation flow panel
  const panelValidations = useMemo<{
    isValid: boolean
    errors: string[]
    avisos: string[]
  }>(() => {
    if (!montaComoCriacao) return { isValid: true, errors: [], avisos: [] }
    try {
      const errs: string[] = []
      const avisos: string[] = []

      // 1. Header obrigatórios
      // Lotes de vendas (liq-recebiveis-/dre-vendas-/ifood-/banco-vendas-) não exigem Favorecido
      if (!isVendasLote) {
        const hasLineWithoutFav = lines.some((l) => !(l.favorecido && l.favorecido.trim()))
        const favMissing = hasLineWithoutFav && !header.favorecido.trim()
        if (favMissing) {
          errs.push('Favorecido é obrigatório')
        }
      }
      if (!header.data.trim()) {
        errs.push('Data é obrigatória')
      } else if (!isVendasLote) {
        // Data atípica (>180 dias): item consultivo (aviso não-bloqueante), não altera isValid
        const atipicaRes = avaliarDataAtipica(header.data)
        if (atipicaRes.isAtipica) {
          avisos.push(
            `Data atípica (${atipicaRes.dataBr || header.data}) — mais de 6 meses de distância de hoje. Confirme se é intencional.`,
          )
        }
      }
      if (!header.filial.trim()) {
        errs.push('Filial não selecionada')
      } else {
        const rawF = String(header.filial || '').trim()
        const resolvedCheck = resolveFilialIdFromLabel(rawF)
        if (!resolvedCheck) {
          errs.push(
            'Não foi possível identificar a filial. Verifique o cadastro de filiais e tente novamente.',
          )
        }
      }
      if (!header.tipo.trim()) {
        errs.push('Tipo de pagamento é obrigatório')
      }
      if (!header.vencimento_lote || !header.vencimento_lote.trim()) {
        errs.push('Data de vencimento é obrigatória')
      }

      // 2. Parcelado (only when recorrencia is "Mais de uma vez")
      if (header.recorrencia === 'Mais de uma vez') {
        const numParcelas = parseInt(header.num_parcelas, 10)
        if (isNaN(numParcelas) || numParcelas < 2 || numParcelas > 60) {
          errs.push('Nº de parcelas entre 2 e 60')
        }
        if (!header.primeiro_vencimento.trim()) {
          errs.push('1º vencimento é obrigatório')
        }
        const intervaloDias = parseInt(header.intervalo_dias, 10)
        if (isNaN(intervaloDias) || intervaloDias < 1) {
          errs.push('Intervalo mínimo de 1 dia')
        }
      }

      // 3. Lines
      let missingContaCount = 0
      let missingValorCount = 0
      lines.forEach((l) => {
        if (!l.conta || !l.conta.trim()) {
          missingContaCount++
        }
        if (!l.valor_total_num || l.valor_total_num <= 0) {
          missingValorCount++
        }
      })

      if (missingContaCount > 0) {
        errs.push(
          missingContaCount === 1
            ? '1 item sem conta vinculada'
            : `${missingContaCount} itens sem conta vinculada`,
        )
      }
      if (missingValorCount > 0) {
        errs.push(
          missingValorCount === 1
            ? 'Informe o valor do item'
            : `Informe o valor dos itens (${missingValorCount} pendentes)`,
        )
      }

      return {
        isValid: errs.length === 0,
        errors: errs,
        avisos,
      }
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular validações ao vivo:', err)
      setCascadeFailed(true)
      return { isValid: true, errors: [], avisos: [] }
    }
  }, [
    montaComoCriacao,
    isVendasLote,
    lines,
    header.favorecido,
    header.data,
    header.filial,
    header.tipo,
    header.vencimento_lote,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    resolveFilialIdFromLabel,
  ])

  // Avaliação de data atípica do cabeçalho (>180 dias) para exibição de alerta no Live Summary Panel
  const dataAtipicaInfo = useMemo(() => {
    try {
      if (isVendasLote) {
        return { isAtipica: false, dataBr: '', diferencaDias: 0 }
      }
      return avaliarDataAtipica(header.data)
    } catch {
      return { isAtipica: false, dataBr: '', diferencaDias: 0 }
    }
  }, [header.data, isVendasLote])

  // Value divergence memo between entered batch total and original document
  const divergenceInfo = useMemo(() => {
    try {
      const refValue = draftSummary?.valor ?? importedEnvelopeRef.current?.valor_total_nf ?? null
      const hasDivergence =
        typeof refValue === 'number' && refValue > 0 && Math.abs(refValue - batchTotal) > 0.01
      const divergenceDiff = hasDivergence
        ? Math.round(Math.abs(refValue - batchTotal) * 100) / 100
        : 0
      return {
        refValue,
        hasDivergence,
        divergenceDiff,
      }
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular divergência de valor:', err)
      setCascadeFailed(true)
      return {
        refValue: null,
        hasDivergence: false,
        divergenceDiff: 0,
      }
    }
  }, [draftSummary?.valor, batchTotal])

  // Effect de inicialização: No fluxo de criação, quando o modal inicializa/abre,
  // se o campo Data Vcto já tiver um valor, define o 1º vencimento (primeiro_vencimento) com esse mesmo valor imediatamente.
  useEffect(() => {
    if (!open || !isCreationFlow) return
    setHeader((prev) => {
      const vcto = (prev.vencimento_lote || '').trim()
      const targetVcto = vcto ? vcto.slice(0, 10) : ''
      if (targetVcto && prev.primeiro_vencimento !== targetVcto) {
        return {
          ...prev,
          primeiro_vencimento: targetVcto,
        }
      }
      return prev
    })
  }, [open, isCreationFlow, header.vencimento_lote])

  // Retry counter and failure state for installment cascade computation
  const [cascadeRetryCounter, setCascadeRetryCounter] = useState(0)
  const [cascadeFailed, setCascadeFailed] = useState(false)

  // Live cascade memo: distribuição das parcelas.
  // 13/11/2026 — ANTES: `if (!isCreationFlow) return []`. A cascata só existia na
  // criação; em edição voltava VAZIA, e por isso o grid nunca acompanhava o
  // "N° parcelas" (o painel Resumo mostrava 3 por outro caminho, e a lista
  // editável continuava com 1). Agora roda nos DOIS modos: quem decide o que
  // fazer com o resultado é o efeito de sincronização — criação reconstrói,
  // edição preserva o que existe e acrescenta só o que faltar.
  const installmentCascade = useMemo<ComputedParcela[]>(() => {
    try {
      const resolvedVenc =
        header.vencimento_lote && header.vencimento_lote.trim() !== ''
          ? header.vencimento_lote.slice(0, 10)
          : null
      const res = calculateInstallmentCascade(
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
        {
          valor_total_num: batchTotal,
          vencimento: header.vencimento_lote || undefined,
        },
        resolvedVenc,
      )
      setCascadeFailed(false)
      return res
    } catch (err) {
      console.error('[LancamentoLote] Erro ao calcular cascata de parcelas:', err)
      setCascadeFailed(true)
      return []
    }
  }, [
    isCreationFlow,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    header.parcelas_xml,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    rawContasPagamento,
    batchTotal,
    cascadeRetryCounter,
  ])

  // Rascunho local de texto digitado nos campos de data das parcelas (dd/mm/aa)
  const [parcelaDateDrafts, setParcelaDateDrafts] = useState<Record<string, string>>({})
  // Rascunho local de texto digitado nos campos de valor das parcelas (máscara de moeda R$ X.XXX,XX)
  const [parcelaValueDrafts, setParcelaValueDrafts] = useState<Record<number, string>>({})

  // Sync effect: whenever installmentCascade recalculates, update editableParcelas preserving manual edits
  useEffect(() => {
    try {
      const defaultCompetencia =
        header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

      const tipoNomeNorm = String(header.tipo || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim()
      const isCredito = tipoNomeNorm.includes('credito')
      const matchedConta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
      const isCartaoCredito = matchedConta?.tipo === 'Cartao Credito'

      setEditableParcelas((prev) => {
        let baseList: typeof prev
        if (!montaComoCriacao) {
          if (prev.length === 0) return prev

          // 13/11/2026 — BUG: em EDIÇÃO a quantidade de parcelas não mudava.
          // Editando um rascunho com 1 parcela e pondo "N° parcelas = 3", o grid
          // continuava mostrando PARCELAS (1): este ramo preservava `prev` e NUNCA
          // olhava `installmentCascade` — a cascata era calculada, aparecia no painel
          // como referência e era descartada.
          // Correção: quando o usuário pede MAIS parcelas do que existem, as
          // adicionais nascem da cascata. As existentes seguem preservadas, com
          // suas edições manuais, então nada do que já está na tela muda.
          if (installmentCascade.length > prev.length) {
            const preservadas = prev.map((item) => ({
              ...item,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }))
            const novas = installmentCascade.slice(prev.length).map((computed, offset) => {
              const idx = prev.length + offset
              const editada = manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
              const anterior = prev[idx]
              return {
                numero: computed.parcela_atual,
                vencimento: editada && anterior ? anterior.vencimento : computed.vencimento,
                data_competencia:
                  editada && anterior
                    ? (anterior.data_competencia ?? defaultCompetencia)
                    : defaultCompetencia,
                valor: editada && anterior ? anterior.valor : computed.valor,
                edited: editada,
              }
            })
            return [...preservadas, ...novas]
          }

          // FIX 11/11/2026: o espelhamento cego do Vcto do cabeçalho em TODAS as parcelas
          // era o que apagava o vencimento digitado no modo EDIÇÃO (a marcação usada aqui
          // não incluía quem digitou vencimento). Agora: sem âncora digitada, a grade
          // preserva o vencimento que veio do banco; com âncora, a cascata parte dela.
          const vencimentosPorAncora =
            manuallyVctoParcelas.size > 0
              ? aplicarAncorasDeVencimento({
                  total: prev.length,
                  vencimentoCabecalho: header.vencimento_lote,
                  intervaloDias: header.intervalo_dias,
                  atuais: prev.map((p) => p.vencimento),
                  ancoras: manuallyVctoParcelas,
                })
              : null
          baseList = prev.map((item, idx) => {
            const vencAncorado = vencimentosPorAncora ? vencimentosPorAncora[idx] : null
            return {
              ...item,
              ...(vencAncorado ? { vencimento: vencAncorado } : {}),
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        } else if (manuallyEditedParcelas.size > 0 && prev.length === installmentCascade.length) {
          baseList = prev.map((item, idx) => {
            const computed = installmentCascade[idx]
            if (manuallyEditedParcelas.has(idx)) {
              if (manuallyValuedParcelas.has(idx)) return item
              return {
                ...item,
                numero: computed ? computed.parcela_atual : item.numero,
                valor: computed ? computed.valor : item.valor,
              }
            }
            return {
              ...item,
              numero: computed ? computed.parcela_atual : item.numero,
              valor: computed ? computed.valor : item.valor,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        } else {
          baseList = installmentCascade.map((computed, idx) => {
            if ((manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)) && prev[idx]) {
              return {
                numero: computed.parcela_atual,
                vencimento: prev[idx].vencimento,
                data_competencia: prev[idx].data_competencia ?? defaultCompetencia,
                valor: prev[idx].valor,
                edited: true,
              }
            }
            return {
              numero: computed.parcela_atual,
              vencimento: computed.vencimento,
              data_competencia: prev[idx]?.data_competencia ?? defaultCompetencia,
              valor: computed.valor,
              edited: false,
            }
          })
        }

        // Se for cartão de crédito e tiver vencimento de lote no header, aplicar regra de vencimento às parcelas (competência permanece inalterada)
        if (
          (isCreationFlow || !vctoGravadoRef.current) &&
          isCredito &&
          isCartaoCredito &&
          header.vencimento_lote &&
          matchedConta?.dia_vencimento &&
          baseList.length > 0
        ) {
          const diaVencConta = matchedConta.dia_vencimento
          const baseVencIso = header.vencimento_lote
          baseList = baseList.map((item, idx) => {
            const isManuallyEdited =
              manuallyEditedParcelas.has(idx) || manuallyDatedParcelas.has(idx)
            if (isManuallyEdited) {
              return item
            }

            const parcelaNumero = item.numero || idx + 1
            const newVenc =
              idx === 0
                ? baseVencIso
                : calculateCreditCardParcelaVencimento(baseVencIso, diaVencConta, parcelaNumero)

            return {
              ...item,
              vencimento: newVenc,
              data_competencia: item.data_competencia ?? defaultCompetencia,
            }
          })
        }

        return baseList
      })
    } catch (err) {
      console.error('[LancamentoLote] Erro ao sincronizar parcelas editáveis:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => setCascadeRetryCounter((c) => c + 1)}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [
    installmentCascade,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyDatedParcelas,
    header.data,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    rawContasPagamento,
    manuallyVctoParcelas,
    montaComoCriacao,
    isCreationFlow,
  ])

  // GRADE DE PARCELAS NA EDIÇÃO (Fábio, 16/12/2026).
  //
  // DEFEITO: em edição a grade ficava presa ao estado da abertura. Pedir parcelas num
  // lançamento sem parcelamento não abria a grade; reduzir parcelas não encolhia; excluir
  // um item não refazia os valores (o Salvar travava por divergência). E a lista de
  // edição é um item POR REGISTRO (item x parcela), enquanto o Recalcular a trata como
  // uma entrada por parcela — daí R$ 43,86 = 131,58 / 3 no lote BRF 16944148.
  //
  // REGRA: quando o USUÁRIO muda o nº de parcelas ou o total do lote (item novo,
  // excluído, valor alterado), a grade é refeita POR PARCELA do lote: valores divididos
  // por igual (resíduo na última), as parcelas que já existiam mantêm vencimento e
  // competência, as novas seguem a cascata. Valor digitado à mão sobrevive enquanto nem
  // o nº de parcelas nem o total mudarem. Lote com parcela paga não recalcula sozinho.
  // A base é capturada quando a abertura termina — abrir nunca recalcula nada.
  const baseGradeEdicaoRef = useRef<{ n: number; total: number } | null>(null)
  useEffect(() => {
    if (!open || isCreationFlow || loadingEditData) {
      baseGradeEdicaoRef.current = null
      return
    }
    const n = installmentCascade.length
    const base = baseGradeEdicaoRef.current
    if (!base) {
      baseGradeEdicaoRef.current = { n, total: batchTotal }
      return
    }
    const mudouN = n !== base.n
    const mudouTotal = Math.abs(batchTotal - base.total) > 0.005
    if (!mudouN && !mudouTotal) return
    baseGradeEdicaoRef.current = { n, total: batchTotal }
    if (isLiquidado || isRateioParcelaEdit) return
    const defaultCompetencia =
      header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null
    setEditableParcelas((prev) => {
      if (n <= 1) return mudouN ? [] : prev
      const porNumero = new Map<number, (typeof prev)[number]>()
      prev.forEach((p, i) => {
        const num = Number(p.numero) || i + 1
        if (!porNumero.has(num)) porNumero.set(num, p)
      })
      const existentes = Array.from(porNumero.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([, p]) => p)
      return installmentCascade.map((c, i) => ({
        numero: c.parcela_atual,
        vencimento: existentes[i]?.vencimento ?? c.vencimento,
        data_competencia: existentes[i]?.data_competencia ?? defaultCompetencia,
        valor: c.valor,
        edited: false,
      }))
    })
    setManuallyEditedParcelas(new Set())
    setManuallyValuedParcelas(new Set())
    setManuallyDatedParcelas(new Set())
    setManuallyVctoParcelas(new Set())
    setHasPreservedManualEdits(false)
    setParcelaValueDrafts({})
    setParcelaDateDrafts({})
  }, [
    open,
    isCreationFlow,
    loadingEditData,
    installmentCascade,
    batchTotal,
    isLiquidado,
    isRateioParcelaEdit,
    header.data,
  ])

  // Reset editable parcelas and manual edits when modal closes or switches record
  useEffect(() => {
    if (!open) {
      setEditableParcelas([])
      setManuallyEditedParcelas(new Set())
      setManuallyValuedParcelas(new Set())
      setManuallyDatedParcelas(new Set())
      setManuallyVctoParcelas(new Set())
      setHasPreservedManualEdits(false)
      setParcelaDateDrafts({})
      setParcelaValueDrafts({})
      setIsRateioParcelaEdit(false)
    }
  }, [open, editLoteId, duplicateLoteId, editSeriesId])

  // VCTO DO CABEÇALHO REFAZ A GRADE (Fábio, 16/12/2026).
  //
  // DEFEITO: com o Vcto do cabeçalho editado à mão, o save copiava esse Vcto para
  // TODAS as parcelas de todos os itens (lote de cartão gravado 3x em 15/02/27).
  // REGRA: mudar o Vcto (ou o 1º vencimento) refaz a grade NA HORA — parcela 1 = Vcto,
  // as seguintes pela fatura do cartão (mesmo dia nos meses seguintes) ou pelo
  // intervalo do lote — e o save grava o que a grade mostra. Datas digitadas antes nas
  // parcelas são descartadas: o operador trocou a base. Em edição, a grade tem uma
  // entrada por registro (item x parcela); a data vai para todas as do mesmo número.
  const reancorarGradePeloVcto = useCallback(
    (iso: string) => {
      if (!iso) return
      vctoGravadoRef.current = null
      const tipoNorm = String(header.tipo || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      const conta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
      const diaVencCartao =
        tipoNorm.includes('credito') &&
        conta?.tipo === 'Cartao Credito' &&
        typeof conta.dia_vencimento === 'number' &&
        conta.dia_vencimento > 0
          ? conta.dia_vencimento
          : null
      setEditableParcelas((prev) => {
        if (prev.length === 0) return prev
        const vencimentos = vencimentosDaGradePeloVcto(
          prev.map((p, i) => Number(p.numero) || i + 1),
          iso,
          header.intervalo_dias,
          diaVencCartao,
        )
        return prev.map((p, i) => ({ ...p, vencimento: vencimentos[i] || p.vencimento }))
      })
      setManuallyVctoParcelas(new Set())
      setParcelaDateDrafts((prev) => {
        const next: Record<string, string> = {}
        for (const [k, v] of Object.entries(prev)) {
          if (!k.endsWith('-vencimento')) next[k] = v
        }
        return next
      })
    },
    [header.tipo, header.conta_pagamento, header.intervalo_dias, rawContasPagamento],
  )

  // CONTA PADRÃO QUANDO A CONTA VEM VAZIA (Fábio, 16/12/2026).
  // Rascunhos da importação automática de NF-e chegavam sem Conta Pgto (969 de 971 na
  // produção) e o modal mostrava o campo vazio. Ao abrir um lançamento com forma e
  // filial definidas e conta vazia, aplica a mesma regra de quando se escolhe a forma
  // (resolveContaPadraoParaForma): conta padrão da filial, se compatível com a forma.
  // Uma vez por combinação filial + forma: se o operador limpar a conta, não volta.
  const contaPadraoAplicadaRef = useRef<string>('')
  useEffect(() => {
    if (!open) {
      contaPadraoAplicadaRef.current = ''
      return
    }
    if (loadingEditData || isLockedByStatus) return
    if ((header.conta_pagamento || '').trim()) return
    if (!header.filial || !header.tipo) return
    if (rawFiliais.length === 0 || rawContasPagamento.length === 0) return
    if (formasPgto.length === 0 && !formasPgtoError) return
    const chave = `${header.filial}|${header.tipo}`
    if (contaPadraoAplicadaRef.current === chave) return
    contaPadraoAplicadaRef.current = chave
    const conta = resolveContaPadraoParaForma(
      header.filial,
      header.tipo,
      rawFiliais,
      rawContasPagamento,
      formasPgto,
      formasPgtoError,
    )
    if (!conta) return
    contaHerdadaRef.current = true
    setHeader((prev) =>
      (prev.conta_pagamento || '').trim() ? prev : { ...prev, conta_pagamento: conta },
    )
  }, [
    open,
    loadingEditData,
    isLockedByStatus,
    header.conta_pagamento,
    header.filial,
    header.tipo,
    rawFiliais,
    rawContasPagamento,
    formasPgto,
    formasPgtoError,
  ])

  // Multi-line and installment recurrence detection:
  // When batch has 2+ lines and installment recurrence is active, shared grid edits and recalculation are blocked.
  const hasInstallmentRecurrence =
    Boolean(header.parcelas_xml && header.parcelas_xml.length > 0) ||
    header.recorrencia === 'Mais de uma vez'
  const isMultiLineInstallments = lines.length >= 2 && hasInstallmentRecurrence

  // TRAVA DE 100% (Fábio, 09/12/2026).
  //
  // A soma das parcelas tem de fechar com o total do lote. A tolerância é de
  // 1 centavo por parcela: o arredondamento cai na última (416,67 x 11 +
  // 416,63), e exigir igualdade exata travaria o Salvar em lote legítimo.
  // Só vale quando há 2+ parcelas: 1 parcela É o total da linha.
  const divergenciaSomaParcelas = useMemo(() => {
    if (!Array.isArray(editableParcelas) || editableParcelas.length <= 1) return 0
    const soma = editableParcelas.reduce((acc, p) => acc + (Number(p.valor) || 0), 0)
    const diff = Math.round((soma - batchTotal) * 100) / 100
    return Math.abs(diff)
  }, [editableParcelas, batchTotal])

  const toleranciaParcelas = Math.max(0.01, editableParcelas.length * 0.01)
  const somaParcelasFechada = divergenciaSomaParcelas <= toleranciaParcelas

  // Flag indicando se há edições manuais em parcelas pendentes de recalcular
  const hasPendingRecalculate =
    !isMultiLineInstallments &&
    (manuallyEditedParcelas.size > 0 || editableParcelas.some((p) => Boolean(p.edited)))

  // Handler for manual recalculation from header keeping manually edited parcelas (v0.0.1489)
  const handleRecalculateCascade = useCallback(() => {
    if (isMultiLineInstallments) return
    try {
      const resolvedVenc =
        header.vencimento_lote && header.vencimento_lote.trim() !== ''
          ? header.vencimento_lote.slice(0, 10)
          : null
      const freshCascade = calculateInstallmentCascade(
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
        {
          valor_total_num: batchTotal,
          vencimento: header.vencimento_lote || undefined,
        },
        resolvedVenc,
      )

      const defaultCompetencia =
        header.data && header.data.trim() !== '' ? header.data.slice(0, 10) : null

      setParcelaDateDrafts({})
      setParcelaValueDrafts({})

      setEditableParcelas((prev) => {
        const idByNumero = new Map<number, string>()
        const prevByNumero = new Map<number, (typeof prev)[number]>()
        for (const p of prev) {
          if (p.id) {
            idByNumero.set(p.numero, p.id)
          }
          prevByNumero.set(p.numero, p)
        }

        const totalInstallments = freshCascade.length
        let hasAnyManualPreserved = false

        // 1. Identificar parcelas com valor manual vs aberto
        let manualSum = 0
        const openIndices: number[] = []

        for (let idx = 0; idx < totalInstallments; idx++) {
          const isManualValued = manuallyValuedParcelas.has(idx)
          const isManualDated = manuallyDatedParcelas.has(idx)
          if (isManualValued || isManualDated) {
            hasAnyManualPreserved = true
          }

          if (isManualValued) {
            const computed = freshCascade[idx]
            const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
            const typedVal = existingItem?.valor ?? computed.valor
            manualSum += typedVal
          } else {
            openIndices.push(idx)
          }
        }

        setHasPreservedManualEdits(hasAnyManualPreserved)

        // 2. Calcular valores redistribuídos para parcelas abertas
        const allocatedValues: number[] = new Array(totalInstallments).fill(0)

        if (openIndices.length === 0) {
          // Todas as parcelas foram valoradas manualmente
          for (let idx = 0; idx < totalInstallments; idx++) {
            const computed = freshCascade[idx]
            const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
            allocatedValues[idx] = existingItem?.valor ?? computed.valor
          }
        } else {
          // Há parcelas abertas: distribuir o restante igualmente
          const remainingAmount = Math.round((batchTotal - manualSum) * 100) / 100
          const openCount = openIndices.length
          const baseCents = Math.floor((remainingAmount * 100) / openCount)
          const baseVal = baseCents / 100
          const sumBase = (baseCents * openCount) / 100
          const centsRemainder = Math.round((remainingAmount - sumBase) * 100) / 100

          for (let k = 0; k < openCount; k++) {
            const openIdx = openIndices[k]
            if (k === openCount - 1) {
              // Última parcela aberta recebe o resto de centavos
              allocatedValues[openIdx] = Math.round((baseVal + centsRemainder) * 100) / 100
            } else {
              allocatedValues[openIdx] = baseVal
            }
          }

          for (let idx = 0; idx < totalInstallments; idx++) {
            if (manuallyValuedParcelas.has(idx)) {
              const computed = freshCascade[idx]
              const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]
              allocatedValues[idx] = existingItem?.valor ?? computed.valor
            }
          }
        }

        // 3. Montar grade final respeitando vencimento e competência
        const vencimentosPorAncora =
          manuallyVctoParcelas.size > 0
            ? aplicarAncorasDeVencimento({
                total: freshCascade.length,
                vencimentoCabecalho: header.vencimento_lote,
                intervaloDias: header.intervalo_dias,
                atuais: prev.map((p) => p.vencimento),
                ancoras: manuallyVctoParcelas,
              })
            : null
        return freshCascade.map((computed, idx) => {
          const isManualValued = manuallyValuedParcelas.has(idx)
          const isManualDated = manuallyDatedParcelas.has(idx)
          const isAnyManual = isManualValued || isManualDated || manuallyEditedParcelas.has(idx)
          const existingItem = prevByNumero.get(computed.parcela_atual) ?? prev[idx]

          // Competência: se marcada como digitada manualmente ou já preenchida na grade, mantém a digitada; senão default do cabeçalho. NUNCA vencimento.
          const compValue =
            existingItem?.data_competencia && existingItem.data_competencia.trim() !== ''
              ? existingItem.data_competencia
              : defaultCompetencia

          // FIX 11/11/2026: o vencimento tem UM dono — a âncora digitada. Antes o
          // Recalcular só preservava vencimento de parcela com valor/competência
          // digitados, então quem digitava a data e clicava Recalcular perdia tudo.
          const vencValue = vencimentosPorAncora
            ? (vencimentosPorAncora[idx] ?? computed.vencimento)
            : (isManualValued || isManualDated) && existingItem?.vencimento
              ? existingItem.vencimento
              : computed.vencimento

          return {
            id: idByNumero.get(computed.parcela_atual),
            numero: computed.parcela_atual,
            vencimento: vencValue,
            data_competencia: compValue,
            valor: allocatedValues[idx],
            edited: isAnyManual,
          }
        })
      })
    } catch (err) {
      console.error('[LancamentoLote] Erro ao recalcular parcelas:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction altText="Tentar novamente" onClick={() => handleRecalculateCascade()}>
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [
    isMultiLineInstallments,
    header.recorrencia,
    header.num_parcelas,
    header.primeiro_vencimento,
    header.intervalo_dias,
    header.parcelas_xml,
    header.tipo,
    header.conta_pagamento,
    header.vencimento_lote,
    header.data,
    rawContasPagamento,
    batchTotal,
    manuallyEditedParcelas,
    manuallyValuedParcelas,
    manuallyDatedParcelas,
    manuallyVctoParcelas,
  ])

  // Toast on cascade failure with "Tentar novamente" action
  useEffect(() => {
    if (cascadeFailed) {
      toast({
        variant: 'destructive',
        title: 'Não foi possível calcular a distribuição das parcelas.',
        action: (
          <ToastAction
            altText="Tentar novamente"
            onClick={() => setCascadeRetryCounter((c) => c + 1)}
          >
            Tentar novamente
          </ToastAction>
        ),
      })
    }
  }, [cascadeFailed])

  // Incompatibilidade reativa de conta de pagamento com filiais do rateio
  const rateioIncompatibilidadeInfo = useMemo(() => {
    const isTransferencia =
      String(header.tipo || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '') === 'transferencia'

    if (!rateioAtivo || !header.conta_pagamento || isTransferencia) {
      return {
        temIncompatibilidade: false,
        temNaoMapeado: false,
        filiaisFaltantes: [],
        rotulosNaoMapeados: [],
        nomeConta: '',
        mensagem: '',
      }
    }

    const conta = rawContasPagamento.find((c) => c.id === header.conta_pagamento)
    const filiaisFaltantes: string[] = []
    const rotulosNaoMapeados: string[] = []

    Object.entries(rateioPercentuais).forEach(([filial, perc]) => {
      if ((Number(perc) || 0) > 0) {
        const filialId = resolveFilialIdFromLabel(filial)
        if (!filialId) {
          // Rótulo não resolveu para nenhuma filial: causa distinta
          rotulosNaoMapeados.push(filial)
        } else {
          const ok =
            Boolean(conta) && Array.isArray(conta?.filiais) && conta!.filiais!.includes(filialId)
          if (!ok) {
            filiaisFaltantes.push(filial)
          }
        }
      }
    })

    const nomeConta = conta?.nome || ''
    const temNaoMapeado = rotulosNaoMapeados.length > 0
    const temIncompatibilidade = filiaisFaltantes.length > 0

    let mensagem = ''
    if (temNaoMapeado) {
      const rotulosStr = rotulosNaoMapeados.join(', ')
      mensagem =
        rotulosNaoMapeados.length === 1
          ? `O rótulo do rateio ${rotulosStr} não está vinculado a nenhuma filial e precisa ser mapeado.`
          : `Os rótulos do rateio ${rotulosStr} não estão vinculados a nenhuma filial e precisam ser mapeados.`
    } else if (temIncompatibilidade) {
      mensagem = `A conta de pagamento${nomeConta ? ` ${nomeConta}` : ''} não pertence às filiais: ${filiaisFaltantes.join(', ')}. Escolha uma conta compatível com todas as filiais ou inclua essas filiais no cadastro da conta.`
    }

    return {
      temIncompatibilidade,
      temNaoMapeado,
      filiaisFaltantes,
      rotulosNaoMapeados,
      nomeConta,
      mensagem,
    }
  }, [
    rateioAtivo,
    header.conta_pagamento,
    header.tipo,
    rateioPercentuais,
    rawContasPagamento,
    resolveFilialIdFromLabel,
  ])

  // Save handler
  // handleSave e commitPayloads: ver montarSalvarLote, chamado logo antes do return (Onda 3c-3).

  // Keyboard navigation: Enter on last cell (Histórico) creates a new empty line
  const handleLineKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
    isLastCol: boolean,
  ) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      if (isLastCol) {
        if (idx === lines.length - 1) {
          handleAddLine()
        }
      }
    }
  }

  // Determina a lista de contas e aviso para uma linha específica com base no favorecido ativo
  // Custo Médio (13/11/2026): o indicador só aparece quando a conta da linha
  // tem "Apura custo médio" ligado no Plano de Contas. Conta sem o toggle
  // mostra "—" e não dispara nenhuma consulta.
  const contaApuraCustoMedio = useCallback(
    (contaId: string): boolean => {
      if (!contaId) return false
      return planoContasMap.get(contaId)?.apura_custo_medio === true
    },
    [planoContasMap],
  )

  const getLinePlanoContasConfig = useCallback(
    (
      lineFavorecidoId: string | undefined,
      selectedContaId: string | undefined,
      isLearnedAccount: boolean = false,
    ) => {
      // Favorecido efetivo: se modo único => header.favorecido; se múltiplos => line.favorecido
      const effectiveFavId = (
        favorecidoMode === 'unico' ? header.favorecido : lineFavorecidoId
      )?.trim()

      // Se nenhum favorecido selecionado: lista vazia com placeholder orientando a seleção do favorecido
      if (!effectiveFavId) {
        return {
          options: [],
          emptyMessage: 'Selecione um favorecido para carregar o plano de contas',
          isFilteredOut: false,
        }
      }

      const cacheEntry = favorecidoPlanosCache.get(effectiveFavId)

      // Se o cache ainda não carregou: manter planoContasOptions silenciosamente (sem flash)
      if (!cacheEntry || cacheEntry.status === 'loading') {
        return {
          options: planoContasOptions,
          emptyMessage: 'Buscando itens...',
          isFilteredOut: false,
        }
      }

      // Se o cache deu erro: manter planoContasOptions
      if (cacheEntry.status === 'error') {
        return {
          options: planoContasOptions,
          emptyMessage: 'Nenhuma conta encontrada',
          isFilteredOut: false,
        }
      }

      // Cache carregado com sucesso ('loaded')
      const allowedIds = new Set(cacheEntry.ids)
      const filteredOptions = planoContasOptions.filter((opt) => {
        if (!allowedIds.has(opt.value)) return false
        const mapInfo = planoContasMap.get(opt.value)
        return mapInfo?.habilita_lancamentos !== false
      })

      // Se havia uma conta selecionada que saiu da lista autorizada, mantemos visível injetando a option
      let finalOptions = filteredOptions
      let isFilteredOut = false

      if (selectedContaId && !allowedIds.has(selectedContaId)) {
        // Se for conta aprendida/resolvida de-para, injetamos como forced option sem disparar o aviso falso-positivo
        isFilteredOut = !isLearnedAccount
        // Procurar nos dados de planoContasOptions ou planoContasMap
        const existingOpt = planoContasOptions.find((o) => o.value === selectedContaId)
        const mapInfo = planoContasMap.get(selectedContaId)
        const injectedOpt: ComboboxOption = existingOpt || {
          value: selectedContaId,
          label: mapInfo ? mapInfo.nome : 'Conta selecionada',
          sublabel: mapInfo ? String(mapInfo.codigo) : undefined,
          searchText: mapInfo ? `${mapInfo.codigo} ${mapInfo.nome}` : '',
          badge: mapInfo?.codigo ? String(mapInfo.codigo) : undefined,
        }
        // Injetar no início das opções (forced first option)
        finalOptions = [injectedOpt, ...filteredOptions]
      }

      return {
        options: finalOptions,
        emptyMessage: 'Nenhuma conta vinculada a este favorecido',
        isFilteredOut,
      }
    },
    [
      favorecidoMode,
      header.favorecido,
      planoContasOptions,
      loadingPlanoContas,
      favorecidoPlanosCache,
      planoContasMap,
    ],
  )

  // Visual anchor bar color derived from selected filial (same pattern as InsumoEditor)
  const headerFilialColor = useMemo(() => {
    if (!header.filial) return 'hsl(var(--primary))'
    const found = rawFiliais.find((f) => f.id === header.filial || f.nome === header.filial)
    if (found?.cor_identificacao && found.cor_identificacao.trim() !== '') {
      return found.cor_identificacao
    }
    return 'hsl(var(--primary))'
  }, [header.filial, rawFiliais])

  // Salvar do lote (handleSave + commitPayloads): lancamento-lote/salvarLote.tsx (Onda 3c-3).
  const { handleSave, commitPayloads } = montarSalvarLote({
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
  })

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isSaving && !isOpen && onClose()}>
      <DialogContent
        className="w-full max-w-[98vw] max-h-[96vh] flex flex-col p-4 sm:p-5 overflow-hidden bg-white [&>button:last-child]:hidden"
        aria-describedby="dialog-lote-desc"
        onPointerDownOutside={(e) => {
          const target = e.target as HTMLElement | null
          if (
            target &&
            (target.closest('[data-simple-combobox-dropdown]') ||
              target.closest('[role="listbox"]') ||
              target.closest('[role="option"]'))
          ) {
            e.preventDefault()
          }
        }}
        onInteractOutside={(e) => {
          const target = e.target as HTMLElement | null
          if (
            target &&
            (target.closest('[data-simple-combobox-dropdown]') ||
              target.closest('[role="listbox"]') ||
              target.closest('[role="option"]'))
          ) {
            e.preventDefault()
          }
        }}
      >
        {isLockedRateio && (
          <div
            role="alert"
            className="shrink-0 flex items-start gap-2 px-4 py-2 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 text-xs leading-relaxed"
          >
            <span className="font-semibold shrink-0">Rateado entre filiais.</span>
            <span>
              Este lançamento é um rateio: um registro mestre com o valor total e um registro por
              filial. A edição está bloqueada porque alterar aqui duplicaria o valor no DRE. Para
              mudar a divisão, exclua este lançamento e crie o rateio novamente.
            </span>
          </div>
        )}

        <DialogHeader className="shrink-0 border-b pb-1.5">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <DialogTitle className="text-xl font-bold text-stone-900">
                {duplicateLoteId
                  ? 'Duplicar Lançamento'
                  : isSingleItemEdit
                    ? 'Editar Lançamento'
                    : editLoteId
                      ? 'Editar Lançamento em Lote'
                      : 'Lançamento em Lote'}
              </DialogTitle>
              <DialogDescription id="dialog-lote-desc" className="text-xs text-muted-foreground">
                {duplicateLoteId
                  ? 'Revise os dados duplicados e salve para criar um novo lançamento.'
                  : 'Preencha o cabeçalho compartilhado e defina os itens nas linhas da grade para gravação em lote.'}
              </DialogDescription>
            </div>
            <div className="flex items-center shrink-0">
              {/* Botões Importar XML e Importar PDF no cabeçalho */}
              {!isDraftEdit && (
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={xmlFileInputRef}
                    type="file"
                    multiple
                    accept=".xml"
                    className="hidden"
                    onChange={handleXmlFileChange}
                    aria-label="Selecionar arquivo XML"
                  />
                  <input
                    ref={pdfFileInputRef}
                    type="file"
                    accept=".pdf,image/png,image/jpeg,.png,.jpg,.jpeg"
                    className="hidden"
                    onChange={handlePdfFileChange}
                    aria-label="Selecionar arquivo PDF ou Imagem"
                  />
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || isImportingXml || isImportingPdf || isLockedByStatus}
                    onClick={() => xmlFileInputRef.current?.click()}
                    aria-label="Importar XML de despesa"
                    className="gap-2 text-xs font-semibold bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isImportingXml ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        Importando...
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5 text-white" />
                        Importar XML
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isSaving || isImportingXml || isImportingPdf || isLockedByStatus}
                    onClick={() => pdfFileInputRef.current?.click()}
                    aria-label="Importar PDF de despesa"
                    className="gap-2 text-xs font-semibold bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isImportingPdf ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                        Importando...
                      </>
                    ) : (
                      <>
                        <FileText className="w-3.5 h-3.5 text-white" />
                        Importar PDF
                      </>
                    )}
                  </Button>
                  {/* A chave do XML aparece apenas dentro do quadro Conferência
                      (Fábio, 15/11/2026). Aqui, no topo, ela era duplicata. */}
                </div>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={isSaving}
                onClick={onClose}
                aria-label="Fechar"
                className="ml-2 w-11 h-11 min-w-[44px] min-h-[44px] rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:outline-hidden z-10"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Bloco fiscal complementar superior (colapsado por padrão) */}
        {/*
          CAIXA "INFORMAÇÕES COMPLEMENTARES" REMOVIDA (Fábio, 15/11/2026).
          Ocupava uma faixa de 44px acima do cabeçalho para mostrar texto do XML
          que não é consultado no dia a dia ("Dados da Fatura: ..."). O conteúdo
          continua acessível em "Informações Adicionais" (rodapé do formulário).
        */}

        {/* Change 4: Resumo NF-e block (linha horizontal compacta) */}
        {isDraftEdit && (
          <div role="region" aria-label="Chave de acesso do XML" className="hidden">
            <div className="hidden">
              <div className="hidden">
                {(draftSummary?.chave_acesso || chaveAcessoLote) && (
                  <>
                    <div className="hidden">
                      <span
                        className="font-mono text-[10px] text-stone-600 truncate select-all cursor-help"
                        title={`Chave de acesso do XML: ${draftSummary?.chave_acesso || chaveAcessoLote || ''}`}
                      >
                        {draftSummary?.chave_acesso || chaveAcessoLote}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const chave = String(
                            draftSummary?.chave_acesso || chaveAcessoLote || '',
                          ).trim()
                          if (chave) {
                            navigator.clipboard.writeText(chave)
                            toast({
                              title: 'Chave copiada',
                              description: 'Chave de acesso copiada para a área de transferência',
                            })
                          }
                        }}
                        aria-label="Copiar chave de acesso"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center p-1 text-stone-500 hover:text-stone-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 rounded shrink-0 cursor-pointer transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Bloco fiscal complementar intermediário (colapsado por padrão) */}
        {/*
          BLOCO DUPLICADO REMOVIDO (Fábio, 15/11/2026).
          Havia DUAS caixas "Informações complementares" — a "superior" (topo) e a
          "intermediária" (aqui). Mostravam o MESMO texto, cada uma com sua própria
          variável de estado (`isTopFiscalExpanded` / `isBottomFiscalExpanded`):
          o usuário abria uma e a outra continuava fechada, gastando 44px de altura
          por nada. Ficou só a de cima.
        */}

        {loadingEditData ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3 text-stone-500">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
            <p className="text-sm">
              {editSeriesId
                ? 'Carregando ocorrências da série...'
                : duplicateLoteId
                  ? 'Carregando dados para duplicação...'
                  : 'Carregando dados do lote...'}
            </p>
          </div>
        ) : isSeriesEmpty ? (
          <div className="py-16 flex flex-col items-center justify-center gap-2 text-stone-500">
            <p className="text-sm font-medium text-stone-600">
              Nenhuma ocorrência futura nesta série
            </p>
            <p className="text-xs text-stone-400">
              Não existem lançamentos a partir da data informada para esta recorrência.
            </p>
          </div>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-2 overflow-hidden py-1">
            <div
              ref={dialogScrollContainerRef}
              className="flex-1 min-w-0 overflow-y-auto space-y-2 pr-1"
            >
              {/* Banner informativo quando lançamento está liquidado e/ou conciliado */}
              {!isDraftEdit && isLockedByStatus && (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-3 p-3.5 bg-amber-50 border border-amber-200 text-amber-900 rounded-lg text-xs leading-relaxed shadow-xs"
                >
                  <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold text-amber-950">
                      {isLiquidado && header.conciliado
                        ? 'Lançamento liquidado e conciliado'
                        : isLiquidado
                          ? 'Lançamento liquidado'
                          : 'Lançamento conciliado'}
                    </p>
                    <p className="text-amber-800">
                      {isLiquidado && header.conciliado
                        ? isVendasLote
                          ? 'Lançamento liquidado e conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, reabra a liquidação e desconcilie o título.'
                          : 'Lançamento liquidado e conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, reabra a liquidação e desconcilie o título.'
                        : isLiquidado
                          ? isVendasLote
                            ? 'Lançamento liquidado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, reabra a liquidação.'
                            : 'Lançamento liquidado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, reabra a liquidação.'
                          : isVendasLote
                            ? 'Lançamento conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente, Data de Competência, Data de Vencimento (Vcto) e Conta de Pagamento. Para alterar os demais dados, desconcilie o título.'
                            : 'Lançamento conciliado: permitida apenas a edição de Histórico, Conta, Nº NF, NF Assinada, Conferente e Data de Competência. Para alterar os demais dados, desconcilie o título.'}
                    </p>
                  </div>
                </div>
              )}

              {/* ===================== HEADER SECTION ===================== */}
              <div className="space-y-3">
                <LoteCabecalho
                  advanceFromHeader={advanceFromHeader}
                  combinedFavorecidosOptions={combinedFavorecidosOptions}
                  contaHerdadaRef={contaHerdadaRef}
                  contaPagamentoMismatch={contaPagamentoMismatch}
                  contaPgtoRef={contaPgtoRef}
                  contaSemRecorrencia={contaSemRecorrencia}
                  dataVctoLoteRef={dataVctoLoteRef}
                  expressionErrors={expressionErrors}
                  extraContaPagamentoOption={extraContaPagamentoOption}
                  favorecidoRef={favorecidoRef}
                  fetchFavorecidoFormaPgto={fetchFavorecidoFormaPgto}
                  filiaisComboboxOptions={filiaisComboboxOptions}
                  filteredContasPagamentoOptions={filteredContasPagamentoOptions}
                  formaPgtoRef={formaPgtoRef}
                  formasPgto={formasPgto}
                  formasPgtoComboboxOptions={formasPgtoComboboxOptions}
                  formasPgtoError={formasPgtoError}
                  getHeaderVctoPlaceholder={getHeaderVctoPlaceholder}
                  handleFavorecidoResetSearch={handleFavorecidoResetSearch}
                  handleFavorecidoSearch={handleFavorecidoSearch}
                  handleOpenFavorecidoCreate={handleOpenFavorecidoCreate}
                  handleOpenFavorecidoEdit={handleOpenFavorecidoEdit}
                  header={header}
                  headerErrors={headerErrors}
                  isLockedByStatus={isLockedByStatus}
                  isSaving={isSaving}
                  isVctoLoteAuto={isVctoLoteAuto}
                  isVendasLote={isVendasLote}
                  loadingContasPagamento={loadingContasPagamento}
                  loadingFavorecidos={loadingFavorecidos}
                  loadingFiliais={loadingFiliais}
                  loadingFormasPgto={loadingFormasPgto}
                  parcelasCamposHost={parcelasCamposHost}
                  pendingFavorecidoTextRef={pendingFavorecidoTextRef}
                  quandoDataRef={quandoDataRef}
                  rateioAtivo={rateioAtivo}
                  rawContasPagamento={rawContasPagamento}
                  rawFiliais={rawFiliais}
                  reancorarGradePeloVcto={reancorarGradePeloVcto}
                  setExtraContaPagamentoOption={setExtraContaPagamentoOption}
                  setHeader={setHeader}
                  setHeaderErrors={setHeaderErrors}
                  setIsVctoLoteAuto={setIsVctoLoteAuto}
                  triggerExpressionError={triggerExpressionError}
                  userEditedVctoLoteRef={userEditedVctoLoteRef}
                  userInteractedFilialRef={userInteractedFilialRef}
                  userInteractedTipoRef={userInteractedTipoRef}
                />

                {/* Block 2: Conferência — renderizado no vazio da lateral quando o
                    hospedeiro existe; sem hospedeiro, cai no lugar original. */}
                {(() => {
                  const conferenciaCard = (
                    <LoteConferencia
                      advanceFromHeader={advanceFromHeader}
                      chaveAcessoLote={chaveAcessoLote}
                      combinedConferentesOptions={combinedConferentesOptions}
                      conferenteRef={conferenteRef}
                      draftSummary={draftSummary}
                      handlePrintDragOver={handlePrintDragOver}
                      handlePrintDrop={handlePrintDrop}
                      handlePrintPaste={handlePrintPaste}
                      handleRemovePrint={handleRemovePrint}
                      header={header}
                      isLockedByStatus={isLockedByStatus}
                      isSaving={isSaving}
                      loadingConferentes={loadingConferentes}
                      printError={printError}
                      printFile={printFile}
                      printFileInputRef={printFileInputRef}
                      printPreview={printPreview}
                      setHeader={setHeader}
                      validateAndSetPrintFile={validateAndSetPrintFile}
                    />
                  )
                  return conferenciaHost
                    ? ReactDOM.createPortal(conferenciaCard, conferenciaHost)
                    : conferenciaCard
                })()}
              </div>

              <LoteGradeItens
                PARCELAS_POR_PAGINA={PARCELAS_POR_PAGINA}
                advanceGridField={advanceGridField}
                batchTotal={batchTotal}
                combinedLineFavorecidosOptions={combinedLineFavorecidosOptions}
                contaApuraCustoMedio={contaApuraCustoMedio}
                destinoApontamento={destinoApontamento}
                divergenciaValor={divergenciaValor}
                draftSummary={draftSummary}
                evaluatePeso={evaluatePeso}
                evaluateValorTotal={evaluateValorTotal}
                expressionErrors={expressionErrors}
                favorecidoMode={favorecidoMode}
                favorecidoTemPerfilApontamento={favorecidoTemPerfilApontamento}
                fetchFavorecidoFormaPgto={fetchFavorecidoFormaPgto}
                getLinePlanoContasConfig={getLinePlanoContasConfig}
                handleAddLine={handleAddLine}
                handleDuplicateLine={handleDuplicateLine}
                handleFavorecidoResetSearch={handleFavorecidoResetSearch}
                handleFavorecidoSearch={handleFavorecidoSearch}
                handleLineKeyDown={handleLineKeyDown}
                handleOpenFavorecidoCreate={handleOpenFavorecidoCreate}
                handleOpenFavorecidoEdit={handleOpenFavorecidoEdit}
                handlePesoBlur={handlePesoBlur}
                handlePesoKeyDown={handlePesoKeyDown}
                handleRemoveLine={handleRemoveLine}
                handleValorTotalBlur={handleValorTotalBlur}
                handleValorTotalKeyDown={handleValorTotalKeyDown}
                header={header}
                isLockedByStatus={isLockedByStatus}
                isSaving={isSaving}
                itemDaConta={itemDaConta}
                lineErrors={lineErrors}
                lines={lines}
                linesVisiveis={linesVisiveis}
                linhaTravadaPorParcela={linhaTravadaPorParcela}
                loadingFavorecidos={loadingFavorecidos}
                loadingPlanoContas={loadingPlanoContas}
                loadingUnidadesMedida={loadingUnidadesMedida}
                paginaParcelas={paginaParcelas}
                parcelasDisponiveis={parcelasDisponiveis}
                parseXmlFlag={parseXmlFlag}
                pendingFavorecidoTextRef={pendingFavorecidoTextRef}
                planoContasMap={planoContasMap}
                precisaPaginacao={precisaPaginacao}
                setGridRef={setGridRef}
                setPaginaParcelas={setPaginaParcelas}
                skuEspelhoRef={skuEspelhoRef}
                totalPaginasParcelas={totalPaginasParcelas}
                unidadesMedidaOptions={unidadesMedidaOptions}
                updateLineField={updateLineField}
              />

              {/* HOST DA GRADE DE PARCELAS NA EDIÇÃO (10/12/2026).
                  O host do portal vive, na criação, dentro do bloco de rateio —
                  que na EDIÇÃO não é renderizado (rateio é decisão de origem).
                  Sem host, o createPortal cai no fallback e o card de parcelas
                  vai para o fim do <aside>, depois da Conferência: no lote do
                  Gimba ficou em top≈19.545px e ninguém via a grade, embora ela
                  estivesse inteira no DOM.
                  Aqui o host existe nos DOIS modos, logo abaixo da grade de itens. */}
              {isEditingExisting && !duplicateLoteId && editableParcelas.length > 0 && (
                <div
                  ref={setParcelasHostEdicao}
                  className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                />
              )}

              {/* RATEIO SÓ NA CRIAÇÃO (Fábio, 16/11/2026).
          O painel aparecia também na EDIÇÃO, mas o salvamento só existe no
          caminho de criação (`if (isCreationFlow && rateioAtivo)`). Na edição
          o usuário ligava o rateio, distribuía os percentuais, salvava — e o
          rateio era descartado EM SILÊNCIO, gravando tudo numa filial só.
          Pior: num lote já rateado (mestre + filhos), salvar pela edição normal
          pode tratar o mestre como lançamento comum e deixar os filhos órfãos.
          Rateio é decisão de ORIGEM: se a divisão estava errada, exclui e refaz. */}
              {(isCreationFlow || Boolean(duplicateLoteId)) && (
                <div className="flex flex-col lg:flex-row gap-3 items-start">
                  <div
                    ref={setParcelasHost}
                    className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                  />
                  <div className="w-full lg:w-[300px] lg:shrink-0 flex flex-col">
                    <div className="bg-white border border-stone-200/80 rounded-lg overflow-hidden flex flex-col">
                      <RateioBloco
                        conta={lines[0]?.conta || ''}
                        valorTotal={batchTotal}
                        data={header.data || ''}
                        descricao={lines[0]?.descricao || ''}
                        contaPagamento={header.conta_pagamento || ''}
                        observacao=""
                        ativo={rateioAtivo}
                        percentuais={rateioPercentuais}
                        onToggleChange={(v) => {
                          // Bloqueio cruzado (Fábio, 14/11/2026): ligar o rateio com
                          // parcelamento ativo descartaria as parcelas em silêncio
                          // (a rota de rateio não conhece parcelas de pagamento).
                          // Ao ligar o rateio, o parcelamento é desligado e avisado.
                          setRateioAtivo(v)
                          if (v && header.recorrencia === 'Mais de uma vez') {
                            setHeader((prev) => ({
                              ...prev,
                              recorrencia: 'Nao se repete',
                              num_parcelas: '2',
                            }))
                            setEditableParcelas([])
                            toast({
                              title: 'Parcelamento desativado',
                              description:
                                'Rateio e parcelamento não se combinam: o rateio grava um lançamento por filial, sem parcelas.',
                            })
                          }
                        }}
                        onPercentuaisChange={setRateioPercentuais}
                        incompatibleFiliais={rateioIncompatibilidadeInfo.filiaisFaltantes}
                        compacto
                      />
                    </div>

                    {/* Aviso inline de incompatibilidade de conta com filiais do rateio ou rótulo não mapeado */}
                    {(rateioIncompatibilidadeInfo.temIncompatibilidade ||
                      rateioIncompatibilidadeInfo.temNaoMapeado) && (
                      <div
                        role="alert"
                        aria-live="polite"
                        className="flex items-start gap-2 p-2.5 rounded-lg border border-destructive/30 bg-destructive/5 text-destructive text-xs leading-relaxed"
                      >
                        <AlertTriangle
                          className="w-4 h-4 text-destructive shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <div className="flex-1">
                          <span className="font-semibold block text-destructive mb-0.5">
                            {rateioIncompatibilidadeInfo.temNaoMapeado
                              ? 'Rótulo de rateio não mapeado'
                              : 'Incompatibilidade de conta e filial'}
                          </span>
                          <span className="text-muted-foreground/80 dark:text-muted-foreground/75">
                            {rateioIncompatibilidadeInfo.mensagem}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* HOST DA GRADE DE PARCELAS NA EDIÇÃO (10/12/2026).
                  O host de cima (`setParcelasHost`) vive dentro do bloco
                  `isCreationFlow || duplicateLoteId`, que na EDIÇÃO não existe.
                  Sem host, o createPortal cai no fallback e o card de parcelas é
                  renderizado dentro do <aside>, DEPOIS da Conferência — no lote do
                  Gimba em top≈19.545px, fora da vista. A grade existia no DOM e
                  ninguém a via.
                  Agora o host existe nos dois modos. */}
              {isEditingExisting && !duplicateLoteId && editableParcelas.length > 0 && (
                <div
                  ref={setParcelasHost}
                  className="flex-1 min-w-0 flex flex-col justify-start empty:hidden"
                />
              )}

              {!isCreationFlow && isRateioParcelaEdit && (
                <div>
                  <RateioBloco
                    conta={lines[0]?.conta || ''}
                    valorTotal={batchTotal}
                    data={header.data || ''}
                    descricao={lines[0]?.descricao || ''}
                    contaPagamento={header.conta_pagamento || ''}
                    observacao=""
                    readOnlyIndicator
                  />
                  <p className="text-[11px] text-stone-500 mt-1.5 pl-1">
                    Parcela de rateio — exclua ou gerencie pelo rateio completo na lista de
                    lançamentos
                  </p>
                </div>
              )}

              {/* Informações Adicionais (Collapsible - reservado abaixo dos lançamentos) */}
              <Collapsible
                open={informacoesAdicionaisOpen}
                onOpenChange={setInformacoesAdicionaisOpen}
                className="bg-stone-50/70 border border-stone-200 rounded-xl"
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    aria-label="Informações Adicionais"
                    className="w-full flex items-center justify-between p-4 text-xs font-semibold text-stone-800 hover:text-stone-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 focus-visible:rounded-xl"
                  >
                    <span>Informações Adicionais</span>
                    <ChevronDown
                      className={cn(
                        'w-4 h-4 text-stone-500 transition-transform duration-200',
                        informacoesAdicionaisOpen && 'rotate-180',
                      )}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent className="px-4 pb-4 pt-1 border-t border-stone-200/60">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    {/* Conciliado */}
                    <div className="space-y-1">
                      <div className="h-6 hidden sm:block" />
                      <div className="flex items-center space-x-2 min-h-[44px]">
                        <Checkbox
                          id="header-conciliado"
                          checked={header.conciliado}
                          onCheckedChange={(checked) =>
                            setHeader((prev) => ({ ...prev, conciliado: Boolean(checked) }))
                          }
                          disabled={isSaving || isLockedByStatus}
                          aria-label="Conciliado"
                        />
                        <Label
                          htmlFor="header-conciliado"
                          className={cn(
                            'text-xs font-medium cursor-pointer select-none text-stone-700',
                            isLockedByStatus && 'cursor-not-allowed opacity-60',
                          )}
                        >
                          Conciliado
                        </Label>
                      </div>
                    </div>

                    {/* Transf Mogo */}
                    <div className="space-y-1">
                      <div className="h-6 flex items-center">
                        <Label
                          htmlFor="header-transf-mogo"
                          className="text-xs font-semibold text-stone-700"
                        >
                          Transf Mogo
                        </Label>
                      </div>
                      <SimpleCombobox
                        id="header-transf-mogo"
                        value={header.transf_mogo}
                        onChange={(val) =>
                          setHeader((prev) => ({
                            ...prev,
                            transf_mogo: (val || 'Pendente') as 'Pendente' | 'Confirmado' | 'Erro',
                          }))
                        }
                        options={[
                          { value: 'Pendente', label: 'Pendente' },
                          { value: 'Confirmado', label: 'Confirmado' },
                          { value: 'Erro', label: 'Erro' },
                        ]}
                        disabled={isSaving || isLockedByStatus}
                        ariaLabel="Transferência Mogo"
                      />
                    </div>
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>

            {/* Live Summary Panel (F360 style skeleton for creation flow) */}
            {/* 13/11/2026 — o modo DUPLICAR também precisa desta lateral: é nela que vivem
                os hospedeiros (conferenciaHost / parcelasCamposHost) do retrofit. Sem ela,
                os portais caem no fallback e Conferência + campos de Parcelas voltam a
                empilhar na coluna esquerda, empurrando a grade. */}
            {(isCreationFlow || isEditingExisting || Boolean(duplicateLoteId)) && (
              <aside
                role="complementary"
                aria-label="Resumo ao vivo do lançamento"
                className="w-full lg:w-[330px] lg:shrink-0 flex flex-col bg-stone-50/70 border border-stone-200 rounded-xl p-3 space-y-3 overflow-y-auto max-h-[40vh] lg:max-h-full"
              >
                <LoteResumoLateral
                  batchTotal={batchTotal}
                  combinedFavorecidosOptions={combinedFavorecidosOptions}
                  dataAtipicaInfo={dataAtipicaInfo}
                  divergenceInfo={divergenceInfo}
                  filteredContasPagamentoOptions={filteredContasPagamentoOptions}
                  header={header}
                  knownFavorecidosRef={knownFavorecidosRef}
                  lines={lines}
                  panelValidations={panelValidations}
                  rawContasPagamento={rawContasPagamento}
                />

                {/* Hospedeiros do espaço vazio (13/11/2026): Conferência e os campos de
                    parcelas descem para cá. Vazio e sem borda quando não há conteúdo. */}
                <div
                  ref={setParcelasCamposHost}
                  className="empty:hidden shrink-0"
                  aria-live="off"
                />
                <div ref={setConferenciaHost} className="empty:hidden shrink-0" aria-live="off" />

                {/* Installments Table / Cascade */}
                <LoteGradeParcelas
                  batchTotal={batchTotal}
                  editableParcelas={editableParcelas}
                  handleRecalculateCascade={handleRecalculateCascade}
                  hasPendingRecalculate={hasPendingRecalculate}
                  hasPreservedManualEdits={hasPreservedManualEdits}
                  header={header}
                  isMultiLineInstallments={isMultiLineInstallments}
                  loadingEditData={loadingEditData}
                  parcelaDateDrafts={parcelaDateDrafts}
                  parcelaValueDrafts={parcelaValueDrafts}
                  parcelasHost={parcelasHost}
                  parcelasHostEdicao={parcelasHostEdicao}
                  setEditableParcelas={setEditableParcelas}
                  setManuallyDatedParcelas={setManuallyDatedParcelas}
                  setManuallyEditedParcelas={setManuallyEditedParcelas}
                  setManuallyValuedParcelas={setManuallyValuedParcelas}
                  setManuallyVctoParcelas={setManuallyVctoParcelas}
                  setParcelaDateDrafts={setParcelaDateDrafts}
                  setParcelaValueDrafts={setParcelaValueDrafts}
                  useEditorV2={useEditorV2}
                />
              </aside>
            )}
          </div>
        )}

        <DialogFooter className="shrink-0 border-t pt-3 flex flex-col sm:flex-row gap-2 justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={isSaving}
            className="min-h-[44px] w-full sm:w-auto"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={
              isSaving ||
              loadingEditData ||
              isSeriesEmpty ||
              filiaisOptions.length === 0 ||
              (montaComoCriacao && !panelValidations.isValid) ||
              Boolean(
                contaPagamentoMismatch &&
                String(header.tipo || '')
                  .trim()
                  .toLowerCase()
                  .normalize('NFD')
                  .replace(/[\u0300-\u036f]/g, '') !== 'transferencia',
              ) ||
              recorrenciaBloqueada ||
              // TRAVA DE 100%: a soma das parcelas tem de fechar com o total do lote.
              !somaParcelasFechada
            }
            className="min-h-[44px] w-full sm:w-auto bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs font-medium"
          >
            {isSaving ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </span>
            ) : editSeriesId ? (
              'Salvar Série'
            ) : isSingleItemEdit ? (
              'Salvar Lançamento'
            ) : (
              'Salvar Lote'
            )}
          </Button>
        </DialogFooter>

        <LoteDialogos
          commitPayloads={commitPayloads}
          duplicateMatches={duplicateMatches}
          duplicateTotalCount={duplicateTotalCount}
          executePdfImport={executePdfImport}
          executeXmlImport={executeXmlImport}
          favorecidoDialogOpen={favorecidoDialogOpen}
          favorecidoEditingRecord={favorecidoEditingRecord}
          favorecidoIsLoadingRecord={favorecidoIsLoadingRecord}
          favorecidoIsSubmitting={favorecidoIsSubmitting}
          handleSaveFavorecido={handleSaveFavorecido}
          nfeShockMatch={nfeShockMatch}
          pdfFileInputRef={pdfFileInputRef}
          pendingPayloadsToSaveRef={pendingPayloadsToSaveRef}
          pendingPdfDataUrl={pendingPdfDataUrl}
          pendingReplaceType={pendingReplaceType}
          pendingXmlText={pendingXmlText}
          setDuplicateMatches={setDuplicateMatches}
          setDuplicateTotalCount={setDuplicateTotalCount}
          setFavorecidoDialogOpen={setFavorecidoDialogOpen}
          setNfeShockMatch={setNfeShockMatch}
          setPendingPdfDataUrl={setPendingPdfDataUrl}
          setPendingXmlText={setPendingXmlText}
          setShowDuplicatesDialog={setShowDuplicatesDialog}
          setShowNfeShockDialog={setShowNfeShockDialog}
          setShowReplaceDialog={setShowReplaceDialog}
          showDuplicatesDialog={showDuplicatesDialog}
          showNfeShockDialog={showNfeShockDialog}
          showReplaceDialog={showReplaceDialog}
          tiposFavorecidoList={tiposFavorecidoList}
          tiposFavorecidoMap={tiposFavorecidoMap}
          xmlFileInputRef={xmlFileInputRef}
        />
      </DialogContent>
    </Dialog>
  )
}
