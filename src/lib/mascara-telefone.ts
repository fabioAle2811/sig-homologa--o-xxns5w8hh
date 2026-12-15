/**
 * Máscara e validação de telefone brasileiro (fixo e celular).
 * Funções puras, sem dependências externas.
 */

/** Retorna apenas os dígitos de um valor. */
export function removerMascaraTelefone(valor: string): string {
  return (valor || '').replace(/\D/g, '')
}

/**
 * Aplica a máscara de telefone brasileiro progressivamente.
 * - 11 dígitos (celular): (XX) 9XXXX-XXXX
 * - 10 dígitos (fixo): (XX) XXXX-XXXX
 * - Enquanto digita, formata parcialmente.
 */
export function aplicarMascaraTelefone(valor: string): string {
  const d = removerMascaraTelefone(valor).slice(0, 11)
  if (d.length === 0) return ''

  let out = '('
  // DDD: sempre os 2 primeiros dígitos
  out += d.slice(0, 2)
  if (d.length <= 2) return out

  out += ') '
  if (d.length <= 6) {
    // 3 a 6 dígitos → parte inicial do número (fixo ou celular indefinida ainda)
    out += d.slice(2)
    return out
  }

  if (d.length <= 10) {
    // 7 a 10 dígitos → trata como fixo: XXXX-XXXX (parcial)
    out += d.slice(2, 6) + '-' + d.slice(6)
    return out
  }

  // 11 dígitos → celular: 9XXXX-XXXX
  out += d.slice(2, 7) + '-' + d.slice(7)
  return out
}

/**
 * Valida um telefone.
 * Aceita 10 (fixo) ou 11 (celular) dígitos.
 * Campo opcional: vazio → true.
 */
export function validarTelefone(valor: string): boolean {
  const d = removerMascaraTelefone(valor)
  if (d.length === 0) return true
  return d.length === 10 || d.length === 11
}
