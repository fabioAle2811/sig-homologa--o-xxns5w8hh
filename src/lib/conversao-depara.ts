/**
 * Matemática da conversão de unidades de compra (de-para).
 *
 * MÓDULO PURO: nada aqui importa PocketBase, React ou rede. É de propósito —
 * esta é a parte do sistema que decide QUANTIDADE de estoque, e ela precisa
 * poder ser testada sem banco e sem navegador.
 *
 * REGRAS QUE ESTE ARQUIVO PROTEGE (todas vieram de erro real):
 *
 * 1. FATOR SEMPRE >= 1. Um fator 12 sozinho é ambíguo: pode ser
 *    "1 CX × 12 = 12 UN" ou "12 UN ÷ 12 = 1 CX". ABC71 e Senior guardam a
 *    operação junto do número; aqui a inversão vive em `direcao`.
 *
 * 2. A NOTA DECLARA, O SISTEMA NÃO ADIVINHA. qTrib/qCom vem de graça em toda
 *    NF-e. Quando não vem, o resultado é 1/multiplicar e o campo
 *    `declarado: false` avisa a tela — que então NÃO manda fator nenhum no
 *    vínculo, para não zerar uma conversão real.
 *
 * 3. CONVERSÃO É DE QUANTIDADE, NUNCA DE CUSTO (decisão de 17/11/2026).
 *    Converter custo foi o que produziu R$ 90,10/un contra R$ 0,63.
 */

export type DirecaoConversao = 'multiplicar' | 'dividir'

export interface FatorDeclarado {
  /** Fator normalizado, sempre >= 1. */
  fator: number
  direcao: DirecaoConversao
  /**
   * true quando a nota realmente declarou a razão.
   * false = "não veio": quem consome NÃO deve gravar este 1 como se fosse
   * conversão, senão apaga um 12 real.
   */
  declarado: boolean
}

/** Limite de sanidade: acima disso a razão é lixo de XML, não conversão. */
const FATOR_MAXIMO = 100000

const arredondar = (n: number) => Math.round(n * 10000) / 10000

/**
 * Extrai o fator de conversão a partir das duas quantidades da NF-e.
 *
 * uCom/qCom   = como o fornecedor VENDE  (ex.: 1 CX)
 * uTrib/qTrib = como ele TRIBUTA        (ex.: 15 UN)
 *
 * A razão entre elas é o fator que o próprio fornecedor declarou na nota.
 */
export function calcularFatorDaNota(qCom: number, qTrib: number): FatorDeclarado {
  if (!(qCom > 0) || !(qTrib > 0)) {
    return { fator: 1, direcao: 'multiplicar', declarado: false }
  }

  const razao = arredondar(qTrib / qCom)

  if (razao >= 1 && razao <= FATOR_MAXIMO) {
    return { fator: razao, direcao: 'multiplicar', declarado: true }
  }

  if (razao > 0 && razao < 1) {
    // uTrib MENOR que uCom (vende em UN, tributa em CX): inverte para manter
    // fator >= 1 e carrega a inversão na direção.
    const inverso = arredondar(qCom / qTrib)
    if (inverso >= 1 && inverso <= FATOR_MAXIMO) {
      return { fator: inverso, direcao: 'dividir', declarado: true }
    }
  }

  // Fora da faixa plausível: não é conversão, é erro de dado. Não converte.
  return { fator: 1, direcao: 'multiplicar', declarado: false }
}

/**
 * Normaliza um fator vindo do usuário ou de importação.
 *
 * Aceita a forma invertida (0,0833) e devolve 12/'dividir', para o número
 * na tela continuar legível em vez de virar uma dízima.
 */
export function normalizarFatorEntrada(
  fatorBruto: unknown,
  direcaoBruta?: unknown,
): FatorDeclarado {
  const direcao: DirecaoConversao = direcaoBruta === 'dividir' ? 'dividir' : 'multiplicar'
  const n = Number(fatorBruto)

  if (fatorBruto === null || fatorBruto === undefined || isNaN(n) || n <= 0) {
    return { fator: 1, direcao, declarado: false }
  }

  if (n < 1) {
    return {
      fator: arredondar(1 / n),
      direcao: direcao === 'multiplicar' ? 'dividir' : 'multiplicar',
      declarado: true,
    }
  }

  return { fator: arredondar(n), direcao, declarado: true }
}

/** Aplica a conversão à QUANTIDADE (nunca ao custo). */
export function converterQuantidade(
  quantidade: number,
  fator: number,
  direcao: DirecaoConversao,
): number {
  if (!(quantidade > 0)) return 0
  if (!(fator > 0)) return quantidade
  return direcao === 'dividir' ? arredondar(quantidade / fator) : arredondar(quantidade * fator)
}

/**
 * Diz se duas conversões discordam o suficiente para pedir decisão humana.
 * Tolerância de 0,0001 cobre ruído de ponto flutuante sem esconder divergência.
 */
export function haDivergencia(fatorA: number, fatorB: number): boolean {
  if (!isFinite(fatorA) || !isFinite(fatorB)) return false
  return Math.abs(Number(fatorA) - Number(fatorB)) > 0.0001
}

/**
 * Monta a frase da conta: "1 CX × 15 = 15 UN".
 *
 * Devolve string vazia quando não há fator — a tela mostra "sem dado".
 * "?" saiu do sistema: símbolo não é resposta, e foi o que gerou a queixa da
 * "Unid não identificada".
 */
export function descreverConversao(conta: {
  fator: number
  direcao: DirecaoConversao
  unidadeOrigem?: string
  unidadeDestino?: string
  quantidadeOrigem?: number
  quantidadeDestino?: number
}): string {
  const { fator, direcao } = conta
  if (!fator || fator <= 0) return ''

  const uOrigem = (conta.unidadeOrigem || '').trim() || 'sem unidade'
  const uDestino = (conta.unidadeDestino || '').trim() || 'sem unidade'
  const sinal = direcao === 'dividir' ? '÷' : '×'

  const qOrigem = conta.quantidadeOrigem && conta.quantidadeOrigem > 0 ? conta.quantidadeOrigem : 1
  const qDestino =
    conta.quantidadeDestino && conta.quantidadeDestino > 0
      ? conta.quantidadeDestino
      : converterQuantidade(qOrigem, fator, direcao)

  const fmt = (n: number) =>
    Number.isInteger(n) ? String(n) : n.toLocaleString('pt-BR', { maximumFractionDigits: 4 })

  return `${fmt(qOrigem)} ${uOrigem} ${sinal} ${fmt(fator)} = ${fmt(qDestino)} ${uDestino}`
}

/** Normaliza descrição para casar itens do mesmo fornecedor (sem acento, sem caixa). */
export function normalizarDescricao(t: string | null | undefined): string {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
