/**
 * Módulo FOLHA de caches em memória compartilhados por favorecido.
 *
 * Quebra o ciclo de importação LancamentoLote ↔ Favorecidos: as invalidações
 * vivem aqui (sem depender de nenhum componente/página), o re-export em
 * pages/Favorecidos.tsx aponta para este módulo e components/LancamentoLote.tsx
 * mantém re-exports de compatibilidade. Nenhuma mudança de comportamento.
 */

export type FavorecidoFormaCacheEntry = {
  formaPgtoId: string | null
  formaNome: string | null
  status: 'loading' | 'loaded' | 'error'
}

// Cache favId -> forma padrão, pertencente à instância ativa do LancamentoLote
let globalFavorecidoFormaCache: Map<string, FavorecidoFormaCacheEntry> | null = null

export function setGlobalFavorecidoFormaCache(map: Map<string, FavorecidoFormaCacheEntry>): void {
  globalFavorecidoFormaCache = map
}

export function clearGlobalFavorecidoFormaCacheIfCurrent(
  map: Map<string, FavorecidoFormaCacheEntry>,
): void {
  if (globalFavorecidoFormaCache === map) {
    globalFavorecidoFormaCache = null
  }
}

export function invalidateFavorecidoFormaCache(favorecidoId?: string): void {
  if (globalFavorecidoFormaCache) {
    if (favorecidoId) {
      globalFavorecidoFormaCache.delete(favorecidoId)
    } else {
      globalFavorecidoFormaCache.clear()
    }
  }
}

// Cache favId -> última filial usada em lançamentos
export const favorecidoFilialCache = new Map<string, string | null>()

export function invalidateFavorecidoFilialCache(favorecidoId?: string): void {
  if (favorecidoId) {
    favorecidoFilialCache.delete(favorecidoId)
  } else {
    favorecidoFilialCache.clear()
  }
}
