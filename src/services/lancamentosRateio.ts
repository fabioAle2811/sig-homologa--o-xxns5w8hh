import pb from '../lib/pocketbase/client'
import { invalidateSummaryCache } from './lancamentos'
import type { Lancamento } from '../types/lancamentos'

export const FILIAIS_RATEIO = ['Santo Disco', 'Spazio', 'BSide'] as const
export type FilialRateio = (typeof FILIAIS_RATEIO)[number]

/**
 * Mapeamento canônico explícito entre o rótulo curto do rateio e o nome oficial
 * exato do registro correspondente na coleção `filiais`.
 * Mantém os rótulos originais como chaves de estado e persistência.
 */
export const FILIAIS_RATEIO_MAPEAMENTO: Record<FilialRateio, string> = {
  'Santo Disco': 'Santo Disco',
  Spazio: 'Spazio Santo Disco',
  BSide: 'BSide',
} as const

export interface RateioPercentualItem {
  filial: FilialRateio
  percentual: number
}

export interface RateioParcelaCalculada {
  filial: FilialRateio
  percentual: number
  valor: number
}

export interface RateioPadraoRecord {
  id: string
  conta: string
  filial: FilialRateio
  percentual: number
  created?: string
  updated?: string
}

export interface RateioParcelaPayload {
  filial: FilialRateio
  percentual: number
}

export interface FilialRecordMinimal {
  id: string
  nome: string
  nome_fantasia?: string
  razao_social?: string
}

export interface CriarLancamentoRateioPayload {
  conta: string
  valorTotal: number
  data: string
  descricao: string
  natureza: string
  favorecido?: string
  formaPgto?: string
  vencimento?: string
  documento?: string
  unidadeMedida?: string
  qtd?: number | null
  pesoTotal?: number | null
  valorUnit?: number | null
  valorPesoKg?: number | null
  contaPagamento?: string
  observacao?: string
  parcelas: RateioParcelaPayload[]
}

export interface CriarLancamentoRateioResponse {
  master?: Lancamento
  parcelas?: Lancamento[]
  [key: string]: unknown
}

/**
 * Calcula o valor de cada parcela com base no valor total e percentuais.
 * Arredonda a 2 casas decimais e aloca a diferença residual de centavos na ÚLTIMA parcela,
 * garantindo que a soma dos valores seja exatamente igual ao valorTotal.
 */
export function calcularParcelasRateio(
  valorTotal: number,
  percentuais: RateioPercentualItem[],
): RateioParcelaCalculada[] {
  if (percentuais.length === 0) {
    return []
  }

  const totalCentavos = Math.round(valorTotal * 100)
  const resultado: RateioParcelaCalculada[] = []

  // Identifica a última filial com participação estritamente positiva (> 0)
  // para absorver a diferença residual de centavos. Filiais com 0% NUNCA recebem residual.
  let lastPositiveIndex = -1
  for (let i = percentuais.length - 1; i >= 0; i--) {
    const p = Number(percentuais[i].percentual) || 0
    if (p > 0) {
      lastPositiveIndex = i
      break
    }
  }

  let somaCentavosOutros = 0

  for (let i = 0; i < percentuais.length; i++) {
    const item = percentuais[i]
    const perc = Number(item.percentual) || 0

    if (perc <= 0) {
      // Filial com 0% (ou não informada): SEMPRE 0 exato, sem residual
      resultado.push({
        filial: item.filial,
        percentual: perc,
        valor: 0,
      })
    } else if (i === lastPositiveIndex) {
      // Reserva o cálculo para após o loop para absorver o residual exato
      resultado.push({
        filial: item.filial,
        percentual: perc,
        valor: 0, // temporário
      })
    } else {
      const centavos = Math.round((totalCentavos * perc) / 100)
      somaCentavosOutros += centavos
      resultado.push({
        filial: item.filial,
        percentual: perc,
        valor: centavos / 100,
      })
    }
  }

  // Se houver filial com percentual positivo, a última positiva absorve o residual
  if (lastPositiveIndex >= 0) {
    const centavosUltimaPositiva = totalCentavos - somaCentavosOutros
    resultado[lastPositiveIndex].valor = centavosUltimaPositiva / 100
  }

  return resultado
}

/**
 * Valida se a soma dos percentuais é exatamente 100 com duas casas decimais.
 * Retorna mensagem de erro em PT-BR quando não for 100, ou null quando for válido.
 */
export function validarPercentuaisRateio(percentuais: RateioPercentualItem[]): string | null {
  const soma = percentuais.reduce((acc, curr) => acc + curr.percentual, 0)
  const somaArredondada = Math.round(soma * 100) / 100

  if (somaArredondada !== 100) {
    return 'A soma dos percentuais deve ser exatamente 100'
  }

  return null
}

export type LancamentoRateioClassificacao = 'master' | 'parcel' | 'comum'

/**
 * Classifica um registro de lançamento:
 * - 'master': is_rateio_master === true
 * - 'parcel': origem_rateio preenchido e is_rateio_master === false
 * - 'comum': demais lançamentos
 */
export function classificarLancamentoRateio(
  lancamento: Pick<Lancamento, 'is_rateio_master' | 'origem_rateio'>,
): LancamentoRateioClassificacao {
  if (lancamento.is_rateio_master === true) {
    return 'master'
  }
  if (Boolean(lancamento.origem_rateio) && !lancamento.is_rateio_master) {
    return 'parcel'
  }
  return 'comum'
}

/**
 * Retorna se o registro é o lançamento master de rateio.
 */
export function isLancamentoRateioMaster(
  lancamento: Pick<Lancamento, 'is_rateio_master'>,
): boolean {
  return lancamento.is_rateio_master === true
}

/**
 * Retorna se o registro é uma parcela filha de rateio.
 */
export function isLancamentoRateioParcela(
  lancamento: Pick<Lancamento, 'is_rateio_master' | 'origem_rateio'>,
): boolean {
  return Boolean(lancamento.origem_rateio) && !lancamento.is_rateio_master
}

function normalizeFilialString(s: string): string {
  if (!s) return ''
  return String(s)
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
}

/**
 * Resolve o ID canônico da filial a partir do valor de destino (nome/alias).
 * Case-insensitive, trimmed, aceita grafias legadas "Santo Disco", "Spazio", "BSide", "Spazio Santo Disco".
 * Retorna o ID se resolver para exatamente UMA filial, ou undefined caso vazio/ambíguo/não encontrado.
 */
export function resolverFilialPorDestino(
  destino: string | undefined | null,
  filiais: FilialRecordMinimal[],
): string | undefined {
  if (!destino || typeof destino !== 'string') return undefined
  const trimmed = destino.trim()
  if (!trimmed) return undefined

  // Se já for ID válido de uma filial
  const directMatch = filiais.find((f) => f.id === trimmed)
  if (directMatch) return directMatch.id

  // 1. Passo Mapeado: consultar o novo mapeamento rótulo -> nome oficial
  const nomeOficialMapeado = FILIAIS_RATEIO_MAPEAMENTO[trimmed as FilialRateio]
  if (nomeOficialMapeado) {
    const hitOficial = filiais.find((f) => f.nome === nomeOficialMapeado)
    if (hitOficial) {
      return hitOficial.id
    }
    // NUNCA resolver por correspondência parcial ou prefixo se o nome oficial não existir
    return undefined
  }

  // 2. Fallback para rótulos/destinos não mapeados:
  // Correspondência exata por nome, fantasia ou razão (case/accent-insensitive)
  const norm = normalizeFilialString(trimmed)
  if (!norm) return undefined

  const exactMatches = new Set<string>()
  for (const f of filiais) {
    const fId = f.id
    const nNome = normalizeFilialString(f.nome)
    const nFantasia = normalizeFilialString(f.nome_fantasia || '')
    const nRazao = normalizeFilialString(f.razao_social || '')

    if (nNome === norm || nFantasia === norm || nRazao === norm) {
      exactMatches.add(fId)
    }
  }

  if (exactMatches.size === 1) {
    return Array.from(exactMatches)[0]
  }

  return undefined
}

/**
 * Busca a lista de filiais ativas no PocketBase (uma vez por fluxo de criação).
 */
export async function buscarFiliaisAtivas(): Promise<FilialRecordMinimal[]> {
  try {
    return await pb.collection('filiais').getFullList<FilialRecordMinimal>({
      filter: 'ativa != false',
      sort: 'nome',
      requestKey: null,
    })
  } catch (err) {
    console.warn('[lancamentosRateio] Erro ao carregar filiais ativas:', err)
    return []
  }
}

/**
 * Busca percentuais padrão de rateio para uma conta na collection rateio_padrao.
 * Retorna pares filial/percentual ou array vazio se não houver registros.
 */
export async function buscarRateioPadraoPorConta(contaId: string): Promise<RateioPercentualItem[]> {
  if (!contaId) {
    return []
  }

  try {
    const records = await pb.collection('rateio_padrao').getFullList<RateioPadraoRecord>({
      filter: `conta = "${contaId}"`,
      sort: 'filial',
    })

    return records.map((r) => ({
      filial: r.filial as FilialRateio,
      percentual: Number(r.percentual || 0),
    }))
  } catch (err) {
    console.error('Erro ao buscar rateio_padrao para a conta:', err)
    return []
  }
}

/**
 * Envia criação de lançamento rateado para o endpoint backend.
 * Preenche o campo filial com o ID correspondente ao destino selecionado para o mestre e cada parcela filha.
 * Se o destino não puder ser resolvido para exatamente uma filial, invoca onUnresolvedDestino.
 */
export async function criarLancamentoRateio(
  payload: CriarLancamentoRateioPayload,
  onUnresolvedDestino?: () => void,
): Promise<CriarLancamentoRateioResponse> {
  const response = await pb.send<CriarLancamentoRateioResponse>('/backend/v1/lancamentos/rateio', {
    method: 'POST',
    body: payload,
  })

  try {
    const filiais = await buscarFiliaisAtivas()
    let unresolvableFound = false

    const mestreId = (response.mestreId as string) || (response.master?.id as string)
    const parcelas = (response.parcelas as Array<{ id: string; filial?: string }>) || []

    // 1. Atualizar registro mestre com ID da filial resolvida
    const masterDestino = payload.parcelas[0]?.filial
    if (mestreId && masterDestino) {
      const resolvedMasterFilialId = resolverFilialPorDestino(masterDestino, filiais)
      if (resolvedMasterFilialId) {
        await pb.collection('lancamentos').update(
          mestreId,
          {
            filial: resolvedMasterFilialId,
            destino: masterDestino,
          },
          { requestKey: null },
        )
        // Cache do resumo precisa ser limpo: a escrita de rateio altera registros, os totais devem bater com a lista.
        try {
          invalidateSummaryCache()
        } catch {
          /* invalidação do resumo não pode quebrar a escrita */
        }
      } else {
        unresolvableFound = true
      }
    }

    // 2. Atualizar cada parcela filha com ID da filial resolvida
    for (const p of parcelas) {
      if (!p.id) continue
      const parcelaDestino = p.filial
      if (parcelaDestino) {
        const resolvedParcelaFilialId = resolverFilialPorDestino(parcelaDestino, filiais)
        if (resolvedParcelaFilialId) {
          await pb.collection('lancamentos').update(
            p.id,
            {
              filial: resolvedParcelaFilialId,
              destino: parcelaDestino,
            },
            { requestKey: null },
          )
          // Cache do resumo precisa ser limpo: a escrita de rateio altera registros, os totais devem bater com a lista.
          try {
            invalidateSummaryCache()
          } catch {
            /* invalidação do resumo não pode quebrar a escrita */
          }
        } else {
          unresolvableFound = true
        }
      }
    }

    if (unresolvableFound && onUnresolvedDestino) {
      onUnresolvedDestino()
    }
  } catch (syncErr) {
    console.warn(
      '[lancamentosRateio] Aviso ao sincronizar filial por destino pós-criação:',
      syncErr,
    )
  }

  return response
}

/**
 * Exclui o rateio completo no backend passando o id do registro master no final do path.
 */
export async function excluirLancamentoRateioCompleto(
  masterId: string,
): Promise<{ success?: boolean; [key: string]: unknown }> {
  return await pb.send<{ success?: boolean }>(
    `/backend/v1/lancamentos/rateio/${encodeURIComponent(masterId)}`,
    {
      method: 'DELETE',
    },
  )
}
