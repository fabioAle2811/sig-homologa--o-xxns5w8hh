import { addMonthsClamped } from '@/lib/cartao-vencimento'

// Soma dias a uma data ISO YYYY-MM-DD mantendo consistência de fuso local.
// (addDaysToDateString não é exportado por cartao-vencimento; replicado aqui.)
function addDaysIso(baseDateStr: string, days: number): string {
  const [yearStr, monthStr, dayStr] = baseDateStr.slice(0, 10).split('-')
  const date = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1, parseInt(dayStr, 10))
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
    date.getDate(),
  ).padStart(2, '0')}`
}

/**
 * Lei única do vencimento das parcelas (fix 11/11/2026).
 *
 * PROBLEMA QUE ISTO RESOLVE
 * O grid de parcelas tinha TRÊS escritores de vencimento brigando entre si:
 *   1. o efeito de sincronização, que no modo EDIÇÃO espelhava o Vcto do cabeçalho
 *      em TODAS as parcelas não marcadas — e a marcação só existia ao digitar
 *      competência ou valor, nunca ao digitar vencimento;
 *   2. o "Recalcular", que só preservava o vencimento de parcelas com valor ou
 *      competência digitados — nunca o de quem digitou o vencimento;
 *   3. o handler inline, que reancorava a cascata mas não sobrevivia aos dois acima.
 * Resultado: o vencimento digitado era desfeito no mesmo instante, porque o efeito
 * roda logo depois de cada setState que altera manuallyEditedParcelas.
 *
 * REGRA (o que o humano digitou vence qualquer regeneração)
 *   A primeira âncora é a primeira parcela com vencimento digitado (ou o Vcto do
 *   cabeçalho). Cada âncora digitada vale como 1º vencimento a partir dela: a
 *   parcela recebe o valor digitado e as seguintes seguem a cascata até a próxima
 *   âncora, que reinicia a corrente. Parcelas antes da primeira âncora não são
 *   tocadas. Sem âncoras, é a cascata do cabeçalho pura.
 *   Alterar o cabeçalho depois NÃO apaga as âncoras: elas são digitadas e vencem.
 */
export function aplicarAncorasDeVencimento(params: {
  /** Quantidade de parcelas da corrente (tamanho da grade). */
  total: number
  /** Data ISO do Vcto do cabeçalho (base da cascata quando não há âncora). */
  vencimentoCabecalho: string | null | undefined
  /** Intervalo em dias: 30 = passo mensal com clamp de fim de mês. */
  intervaloDias: number | string
  /** Vencimentos atuais da grade (fallback quando falta base). */
  atuais?: Array<string | null | undefined>
  /** Índices (0-based) com vencimento DIGITADO por humano. */
  ancoras: Iterable<number>
}): Array<string | null> {
  const total = Math.max(0, Number(params.total) || 0)
  const resultado: Array<string | null> = new Array(total).fill(null)
  if (total === 0) return resultado

  const atuais = params.atuais || []
  const inter =
    typeof params.intervaloDias === 'number'
      ? params.intervaloDias
      : parseInt(String(params.intervaloDias || '30'), 10) || 30

  const passo = (baseIso: string, n: number): string =>
    inter === 30 ? addMonthsClamped(baseIso, n) : addDaysIso(baseIso, n * inter)

  const limpar = (v: string | null | undefined): string => (v ? String(v).slice(0, 10) : '')

  const indices = Array.from(new Set(Array.from(params.ancoras))).filter(
    (i) => Number.isInteger(i) && i >= 0 && i < total,
  )
  indices.sort((a, b) => a - b)

  const cabecalhoIso = limpar(params.vencimentoCabecalho)

  // A primeira âncora manda; sem âncora, a corrente começa na parcela 0 (cabeçalho).
  const primeiraAncora = indices.length > 0 ? indices[0] : 0

  // Antes da primeira âncora nada é recalculado: mantém o que está na grade.
  for (let i = 0; i < primeiraAncora; i++) {
    resultado[i] = limpar(atuais[i]) || null
  }

  // (Fábio, 17/12/2026) DEFEITO: com a parcela 1 DIGITADA (âncora 0), a base era o Vcto
  // do cabeçalho e a data digitada voltava sozinha para ele ao sair do campo (edição de
  // lote: 1ª parcela presa em 02/12 = Vcto). Âncora digitada vale pelo que foi digitado,
  // em qualquer posição; o cabeçalho só é a base quando não há âncora nenhuma.
  let baseIso =
    indices.length === 0
      ? cabecalhoIso
      : limpar(atuais[primeiraAncora]) || (primeiraAncora === 0 ? cabecalhoIso : '')
  let baseIdx = primeiraAncora

  if (!baseIso) {
    for (let i = primeiraAncora; i < total; i++) {
      resultado[i] = limpar(atuais[i]) || null
    }
    return resultado
  }

  for (let i = baseIdx; i < total; i++) {
    // Âncora digitada reinicia a corrente na própria parcela.
    if (i !== baseIdx && indices.indexOf(i) !== -1) {
      const novaBase = limpar(atuais[i])
      if (novaBase) {
        baseIso = novaBase
        baseIdx = i
      }
    }
    resultado[i] = i === baseIdx ? baseIso : passo(baseIso, i - baseIdx)
  }

  return resultado
}
