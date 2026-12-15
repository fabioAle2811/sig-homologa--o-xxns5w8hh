import pb from '@/lib/pocketbase/client'
import type { BranchOption } from '@/types/caixa'

/**
 * Helper compartilhado para buscar filiais ativas do cadastro (coleção 'filiais').
 * Fonte única para todos os pickers de filial no módulo Caixa e na Validação de Caixa.
 *
 * Filtro: ativa = true && status = "Ativa"
 * Ordenação: nome
 * Campos: id, nome (sem expand)
 *
 * Em caso de erro, lança erro com mensagem em PT-BR.
 */
export async function fetchActiveBranches(): Promise<BranchOption[]> {
  try {
    const records = await pb.collection('filiais').getFullList<{ id: string; nome: string }>({
      filter: 'ativa = true && status = "Ativa"',
      sort: 'nome',
      fields: 'id,nome',
      requestKey: null,
    })

    return records.map((r) => ({
      id: r.id,
      nome: r.nome || 'Sem nome',
    }))
  } catch (err) {
    console.error('[branchService] Erro ao buscar filiais ativas:', err)
    throw new Error('Não foi possível carregar as filiais ativas.')
  }
}
