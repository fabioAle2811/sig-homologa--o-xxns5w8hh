/**
 * Centralizador de invalidações de cache de curta duração em memória
 * Usado para desacoplar componentes gigantes (ex.: LancamentoLote) de páginas leves (ex.: PlanoContas)
 * e evitar ciclos de importação estáticos / TDZ / rejeição de lazy().
 */

type InvalidationCallback = () => void

const modalPlanoContasSubscribers = new Set<InvalidationCallback>()

/**
 * Registra um callback para ser chamado quando o cache do plano de contas do modal for invalidado.
 * Retorna uma função de unsubscribe.
 */
export function subscribeModalPlanoContasInvalidation(callback: InvalidationCallback): () => void {
  modalPlanoContasSubscribers.add(callback)
  return () => {
    modalPlanoContasSubscribers.delete(callback)
  }
}

/**
 * Invalida/zera imediatamente o cache em memória compartilhado do plano de contas.
 * Executa todos os callbacks registrados sem alterar a semântica da função.
 */
export function invalidateModalPlanoContasCache(): void {
  for (const subscriber of modalPlanoContasSubscribers) {
    try {
      subscriber()
    } catch (err) {
      console.warn(
        '[cache-invalidations] Erro ao executar subscriber de invalidateModalPlanoContasCache:',
        err,
      )
    }
  }
}
