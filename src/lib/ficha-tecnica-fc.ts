/**
 * Helper para cálculo de custos com Fator de Correção (FC) na Ficha Técnica.
 *
 * Negócio:
 * - O FC (%) representa perda no processamento do insumo (ex.: 28% no filé mignon).
 * - O custo líquido por unidade/kg usado na Ficha Técnica é o custo bruto majorado:
 *     custo_liquido = custo_bruto ÷ (1 - FC / 100)
 * - Se fator_correcao for vazio, null, undefined ou <= 0, usa o custo bruto sem majoração.
 * - Se o FC for >= 100% (caso aberrante), evita divisão por zero ou negativa retornando custo bruto.
 * - O custo do ingrediente na ficha técnica é:
 *     custo_ingrediente = quantidade × custo_liquido
 */

/**
 * Converte qualquer entrada de valor monetário ou numérico para número puro.
 * Suporta formatos numéricos (110, 110.5) e strings formatadas em pt-BR ("R$ 110,00", "110,00").
 */
export function parseCustoValor(val: number | string | null | undefined): number {
  if (val === null || val === undefined) return 0
  if (typeof val === 'number') {
    return isNaN(val) ? 0 : val
  }
  const str = String(val).trim()
  if (!str) return 0

  // Se vier com formatação pt-BR ("1.100,50" ou "R$ 110,00")
  if (str.includes(',')) {
    const cleaned = str.replace(/[^\d,-]/g, '').replace(',', '.')
    const parsed = parseFloat(cleaned)
    return isNaN(parsed) ? 0 : parsed
  }

  // Se for string numérica direta ("110" ou "110.50")
  const cleaned = str.replace(/[^\d.-]/g, '')
  const parsed = parseFloat(cleaned)
  return isNaN(parsed) ? 0 : parsed
}

/**
 * Calcula o custo unitário líquido aplicando o Fator de Correção (FC).
 *
 * Fórmula:
 *   custo_liquido = custo_bruto ÷ (1 - FC / 100)
 *
 * Exemplo:
 *   calcularCustoLiquido(110, 28)
 *   110 ÷ (1 - 0.28) = 110 ÷ 0.72 = 152.7777... -> 152.78
 */
export function calcularCustoLiquido(
  custoBruto: number | string | null | undefined,
  fatorCorrecao: number | string | null | undefined,
): number {
  const bruto = parseCustoValor(custoBruto)
  if (bruto <= 0) return 0

  if (fatorCorrecao === null || fatorCorrecao === undefined || fatorCorrecao === '') {
    return bruto
  }

  const fc =
    typeof fatorCorrecao === 'number'
      ? fatorCorrecao
      : parseFloat(String(fatorCorrecao).replace(',', '.'))
  if (isNaN(fc) || fc <= 0) {
    return bruto
  }

  // Se FC >= 100%, para evitar divisão por 0 ou negativa
  if (fc >= 100) {
    return bruto
  }

  const divisor = 1 - fc / 100
  return bruto / divisor
}

/**
 * Calcula o custo total do ingrediente na ficha técnica:
 *   custo_ingrediente = quantidade × custo_liquido
 */
export function calcularCustoIngrediente(
  quantidade: number | string | null | undefined,
  custoBruto: number | string | null | undefined,
  fatorCorrecao: number | string | null | undefined,
): number {
  const qtd = parseCustoValor(quantidade)
  if (qtd <= 0) return 0
  const custoLiq = calcularCustoLiquido(custoBruto, fatorCorrecao)
  return qtd * custoLiq
}
