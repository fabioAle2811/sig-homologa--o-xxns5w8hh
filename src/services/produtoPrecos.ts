import pb from '@/lib/pocketbase/client'

/**
 * Histórico de preço de venda do produto, por canal.
 *
 * A coleção `produto_precos` guarda VIGÊNCIAS, não valores soltos: cada linha
 * vale de `vigencia_inicio` até `vigencia_fim`. A linha com `vigencia_fim`
 * vazia é a vigente — e ela É o preço atual (opção A, decidida em 06/12/2026).
 *
 * A série é o registro completo: cada mudança de preço, com início e fim. Não
 * existe "vão" nem linha sintética: se um trecho não tem registro, ele não é
 * desenhado. O preço praticado hoje está na série como vigência aberta.
 */

export interface PrecoVigencia {
  id: string
  produto_id: string
  canal_id?: string
  preco: number
  vigencia_inicio: string
  vigencia_fim?: string
  reajuste_pct?: number | null
  motivo?: string
  origem?: string
}

export interface CanalNome {
  id: string
  nome: string
}

const MAX_TENTATIVAS_429 = 3
const ESPERA_429_MS = 1200

/**
 * Cache em memória por produto. A leitura da série é uma por ação do usuário
 * (abrir o painel): chamar de novo devolve o cache em vez de bater na coleção.
 * É invalidada quando um preço novo é gravado (ver alterarPreco), para o painel
 * nunca mostrar valor velho.
 */
const cacheHistorico = new Map<string, PrecoVigencia[]>()

/** Dedupe: requisições simultâneas do MESMO produto compartilham uma promessa. */
const emVoo = new Map<string, Promise<PrecoVigencia[]>>()

/** Invalida o cache — na gravação de um preço novo, ou tudo num reset. */
export function limparCachePrecos(produtoId?: string): void {
  if (produtoId) cacheHistorico.delete(produtoId)
  else cacheHistorico.clear()
}

function espera(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms))
}

/** 429 do PocketBase chega como ClientResponseError com `status`. */
function eh429(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { status?: number }).status === 429
}

/**
 * Lê todas as vigências de um produto, da mais antiga para a mais recente.
 *
 * Uma leitura só por ação: cache em memória + dedupe de chamadas simultâneas.
 * Em 429 (Too Many Requests) espera e tenta de novo, com espera crescente —
 * até 3 tentativas; erro que não é 429, ou 429 que persiste, é RELANÇADO.
 */
export async function fetchHistoricoPrecos(produtoId: string): Promise<PrecoVigencia[]> {
  if (!produtoId) return []
  const cacheado = cacheHistorico.get(produtoId)
  if (cacheado) return cacheado

  const andamento = emVoo.get(produtoId)
  if (andamento) return andamento

  const tarefa = (async (): Promise<PrecoVigencia[]> => {
    let ultimoErro: unknown = null
    for (let tentativa = 0; tentativa < MAX_TENTATIVAS_429; tentativa++) {
      try {
        const registros = await pb.collection('produto_precos').getFullList<PrecoVigencia>({
          filter: pb.filter('produto_id = {:id}', { id: produtoId }),
          sort: 'vigencia_inicio',
        })
        const lista = registros as unknown as PrecoVigencia[]
        cacheHistorico.set(produtoId, lista)
        return lista
      } catch (e: unknown) {
        ultimoErro = e
        if (!eh429(e)) throw e
        await espera(ESPERA_429_MS * (tentativa + 1))
      }
    }
    throw ultimoErro
  })()

  emVoo.set(produtoId, tarefa)
  try {
    return await tarefa
  } finally {
    emVoo.delete(produtoId)
  }
}

/** Canais de venda (cadastros com tipo = canal), para dar nome ao canal_id. */
export async function fetchCanaisVenda(): Promise<CanalNome[]> {
  try {
    const recs = await pb.collection('cadastros').getFullList({
      filter: 'tipo = "canal" && ativo = true',
      sort: 'nome',
    })
    return recs.map((r) => ({ id: r.id as string, nome: (r.nome as string) || '' }))
  } catch {
    return []
  }
}

/**
 * Calcula o reajuste entre duas vigências consecutivas.
 *
 * IMPORTANTE: a PRIMEIRA linha de uma série não tem reajuste — não existe preço
 * anterior. Ela é `null`, nunca 0. (0 significaria "o preço não mudou", que é
 * uma informação diferente e verdadeira em alguns casos.)
 */
export function reajusteDaSerie(
  atual: PrecoVigencia,
  anterior: PrecoVigencia | null,
): number | null {
  if (!anterior) return null
  const a = Number(anterior.preco) || 0
  const b = Number(atual.preco) || 0
  if (a <= 0) return null
  return ((b - a) / a) * 100
}

/** Data em dd/mm/aaaa, sem depender de fuso (o campo é date puro). */
export function diaCurto(iso?: string): string {
  if (!iso) return '—'
  const d = String(iso).slice(0, 10)
  const partes = d.split('-')
  if (partes.length !== 3) return d
  const [a, m, dd] = partes
  return `${dd}/${m}/${a}`
}

/** Preço em reais. */
export function brl(v: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  }).format(Number(v) || 0)
}

/** Percentual com sinal e uma casa, ou um travessão quando desconhecido. */
export function pctComSinal(v: number | null): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—'
  const sinal = v > 0 ? '+' : ''
  return `${sinal}${v.toFixed(1).replace('.', ',')}%`
}

/* ------------------------------------------------------------------ */
/* ALTERAR PREÇO                                                       */
/* ------------------------------------------------------------------ */

export interface AlterarPrecoPayload {
  produto_id: string
  canal_id: string
  preco: number
  motivo?: string
  vigencia_inicio?: string
}

export interface AlterarPrecoResultado {
  sucesso: boolean
  mensagem?: string
  vigencia_id?: string
  plano?: {
    produto_id: string
    produto_nome: string
    canal_id: string
    preco_anterior: number | null
    preco_novo: number
    reajuste_pct: number | null
    vigencia_inicio: string
    fecha_vigencia_aberta: string | null
  }
}

/**
 * Registra uma nova vigência de preço.
 *
 * Vai pela rota `POST /backend/v1/produtos/alterar-preco`, que é a ÚNICA porta
 * de escrita da série — a coleção tem `createRule = null`.
 *
 * A rota NÃO toca em `produtos.venda_canais` (foi o que destruiu o Alcachofra
 * numa versão anterior). O preço atual passa a ser lido da vigência aberta.
 *
 * Ela também fecha a vigência anterior e calcula o reajuste. Se já existir
 * vigência no mesmo dia, ATUALIZA em vez de duplicar (índice único).
 */
export async function alterarPreco(payload: AlterarPrecoPayload): Promise<AlterarPrecoResultado> {
  const resposta = await pb.send<AlterarPrecoResultado>('/backend/v1/produtos/alterar-preco', {
    method: 'POST',
    body: { ...payload, dry_run: false },
  })
  // Preço novo gravado: a série em cache deste produto ficou velha — invalida
  // para a próxima leitura (reabrir o painel) trazer o valor fresco.
  limparCachePrecos(payload.produto_id)
  return resposta
}
