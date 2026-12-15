import pb from '@/lib/pocketbase/client'

/**
 * IPCA — lido da BASE, não do IBGE em tempo real.
 *
 * Por que a coleção `ipca_mensal` existe (pedido do Fábio, 06/12/2026):
 * o histórico de preços lia o índice direto do IBGE no navegador. Se o IBGE
 * caísse, os cards de IPCA e de reajuste real sumiam — justamente o número que
 * responde "o preço acompanhou a inflação?".
 *
 * AGORA: a migration 0451 criou a coleção e 130 competências (2016-01 a
 * 2026-10) foram gravadas com o índice oficial do SIDRA 1737. A leitura é
 * local, rápida e não depende de terceiro estar no ar.
 *
 * REGRA: o INDICE é a fonte; a variação 12m dele é derivada. Se a coleção vier
 * vazia, a tela declara a falta em vez de buscar na internet e misturar as
 * duas réguas.
 */

export type IpcaSerie = Record<string, number>

export interface IpcaRegistro {
  competencia: string
  indice: number
  variacao_12m?: number
}

let cache: IpcaSerie | null = null

/** Carrega a série (AAAAMM -> índice) da coleção `ipca_mensal`. */
export async function fetchIpcaSerie(): Promise<IpcaSerie> {
  if (cache) return cache
  try {
    const registros = await pb.collection('ipca_mensal').getFullList<IpcaRegistro>({
      sort: 'competencia',
    })
    const serie: IpcaSerie = {}
    for (const r of registros) {
      const v = Number(r.indice)
      if (!Number.isNaN(v) && v > 0) serie[String(r.competencia)] = v
    }
    cache = serie
    return serie
  } catch {
    return {}
  }
}

/** Limpa o cache em memória (usado ao trocar de produto). */
export function limparCacheIpca(): void {
  cache = null
}

/** Último mês disponível na série (AAAA-MM). */
export function ultimoMes(serie: IpcaSerie): string | null {
  const ks = Object.keys(serie).sort()
  return ks.length ? ks[ks.length - 1] : null
}

/** Desloca um mês AAAA-MM por n meses. */
export function deslocarMes(yyyymm: string, n: number): string {
  const a = Number(yyyymm.slice(0, 4))
  const m = Number(yyyymm.slice(4, 6))
  const total = a * 12 + (m - 1) + n
  return `${Math.floor(total / 12)}${String((total % 12) + 1).padStart(2, '0')}`
}

/** Mês (AAAAMM) de uma data AAAA-MM-DD. */
export function mesDaData(data: string): string {
  return String(data).slice(0, 7).replace('-', '')
}

/**
 * Inflação entre dois meses, em %.
 * Devolve null quando falta qualquer um dos dois índices — nunca estima.
 */
export function ipcaEntre(serie: IpcaSerie, de: string, ate: string): number | null {
  const a = serie[de]
  const b = serie[ate]
  if (!a || !b || a <= 0) return null
  return (b / a - 1) * 100
}

/** IPCA acumulado nos últimos 12 meses disponíveis. */
export function ipca12Meses(serie: IpcaSerie): { pct: number; de: string; ate: string } | null {
  const ate = ultimoMes(serie)
  if (!ate) return null
  const de = deslocarMes(ate, -12)
  const pct = ipcaEntre(serie, de, ate)
  return pct === null ? null : { pct, de, ate }
}

/** Formata AAAAMM como MM/AAAA. */
export function mesLegivel(yyyymm: string): string {
  if (!yyyymm || yyyymm.length < 6) return yyyymm || '—'
  return `${yyyymm.slice(4, 6)}/${yyyymm.slice(0, 4)}`
}
