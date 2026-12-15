import pb from '@/lib/pocketbase/client'
import type { ProdutoVendaCanalEntry } from '@/types/produtos'

export interface PrecoPraticadoCanalInfo {
  canal_id: string
  preco_praticado: number
  quantidade: number
  receita: number
}

export interface PrecoPraticadoProduto {
  id: string
  codigo?: number
  nome: string
  categoria?: string
  preco_venda?: number
  venda_canais?: ProdutoVendaCanalEntry[]
  receita_total: number
  quantidade_total: number
  canais: Record<string, PrecoPraticadoCanalInfo>
}

export interface PrecoPraticadoPeriodo {
  dias: number
  data_inicio: string
  data_fim: string
  filial: string
}

export interface PrecoPraticadoResumo {
  total_produtos: number
  pares_casados: number
  itens_excluidos: number
  pares_sinalizados: number
}

export interface PrecoPraticadoResponse {
  sucesso: boolean
  periodo: PrecoPraticadoPeriodo
  resumo: PrecoPraticadoResumo
  produtos: PrecoPraticadoProduto[]
  mensagem?: string
}

// Cache em memória na sessão por chave `${dias}_${filial || 'Todas'}`
const memoryCache = new Map<string, PrecoPraticadoResponse>()

export async function fetchPrecoPraticado(
  dias: 7 | 30 | 90 = 30,
  filial?: string,
): Promise<PrecoPraticadoResponse> {
  const cleanFilial = filial && filial !== 'Todas' ? filial.trim() : 'Todas'
  const cacheKey = `${dias}_${cleanFilial}`

  if (memoryCache.has(cacheKey)) {
    return memoryCache.get(cacheKey)!
  }

  const queryParams = new URLSearchParams()
  queryParams.set('dias', String(dias))
  if (cleanFilial !== 'Todas') {
    queryParams.set('filial', cleanFilial)
  }

  const url = `/backend/v1/preco-praticado?${queryParams.toString()}`
  const response = await pb.send<PrecoPraticadoResponse>(url, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
    },
  })

  if (!response || response.sucesso === false) {
    throw new Error(response?.mensagem || 'Não foi possível calcular o preço praticado.')
  }

  memoryCache.set(cacheKey, response)
  return response
}

export function clearPrecoPraticadoCache(): void {
  memoryCache.clear()
}
