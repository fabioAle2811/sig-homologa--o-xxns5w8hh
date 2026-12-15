/**
 * Validação de CPF e CNPJ por dígito verificador (algoritmo módulo 11).
 * Funções puras, sem dependências externas.
 */

/** Remove todos os caracteres não numéricos de uma string. */
function apenasDigitos(valor: string): string {
  return (valor || '').replace(/\D/g, '')
}

/** Retorna true se todos os caracteres da string forem iguais. */
function todosIguais(s: string): boolean {
  return s.split('').every((c) => c === s[0])
}

/**
 * Calcula um dígito verificador pelo módulo 11.
 * @param base string contendo apenas dígitos sobre a qual calcular
 * @param pesos array de pesos (mesmo comprimento de `base`)
 * @returns o dígito verificador calculado (0-9)
 */
function calcularDvMod11(base: string, pesos: number[]): number {
  let soma = 0
  for (let i = 0; i < pesos.length; i++) {
    soma += Number(base[i]) * pesos[i]
  }
  const resto = soma % 11
  return resto < 2 ? 0 : 11 - resto
}

/**
 * Valida um CPF pelo módulo 11.
 * - Remove caracteres não numéricos.
 * - Rejeita se não tiver 11 dígitos ou se todos forem iguais.
 * - Calcula os dois dígitos verificadores e compara com os informados.
 */
export function validarCPF(cpf: string): boolean {
  const d = apenasDigitos(cpf)
  if (d.length !== 11) return false
  if (todosIguais(d)) return false

  const pesos1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv1 = calcularDvMod11(d.slice(0, 9), pesos1)
  if (dv1 !== Number(d[9])) return false

  const pesos2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv2 = calcularDvMod11(d.slice(0, 10), pesos2)
  if (dv2 !== Number(d[10])) return false

  return true
}

/**
 * Valida um CNPJ pelo módulo 11.
 * - Remove caracteres não numéricos.
 * - Rejeita se não tiver 14 dígitos ou se todos forem iguais.
 * - Calcula os dois dígitos verificadores e compara com os informados.
 */
export function validarCNPJ(cnpj: string): boolean {
  const d = apenasDigitos(cnpj)
  if (d.length !== 14) return false
  if (todosIguais(d)) return false

  const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv1 = calcularDvMod11(d.slice(0, 12), pesos1)
  if (dv1 !== Number(d[12])) return false

  const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const dv2 = calcularDvMod11(d.slice(0, 13), pesos2)
  if (dv2 !== Number(d[13])) return false

  return true
}

/**
 * Valida um documento (CPF ou CNPJ) conforme o tipo de pessoa.
 * Campo opcional: se vazio, retorna true.
 * Se preenchido, valida pelo algoritmo correspondente ao tipo.
 */
export function validarDocumento(doc: string, tipoPessoa: 'PF' | 'PJ'): boolean {
  const d = apenasDigitos(doc)
  if (d.length === 0) return true
  return tipoPessoa === 'PF' ? validarCPF(d) : validarCNPJ(d)
}
