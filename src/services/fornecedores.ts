import pb from '@/lib/pocketbase/client'
import type {
  Fornecedor,
  TipoPessoa,
  TipoFavorecido,
  DocumentoPadrao,
  MeioPagamento,
} from '@/types/inventory'

export async function fetchFornecedores(): Promise<Fornecedor[]> {
  try {
    const allItems: Fornecedor[] = []
    let page = 1
    const perPage = 200
    while (true) {
      const result = await pb.collection('fornecedores').getList<Fornecedor>(page, perPage, {
        filter: '(isFornecedor = true || perfis ~ "iddoqntk0fg38ka") && ativo = true',
        sort: 'nome',
        requestKey: null,
      })
      allItems.push(...result.items)
      if (result.page >= result.totalPages || result.items.length === 0) {
        break
      }
      page++
    }
    return allItems
  } catch (err) {
    console.error('Erro ao buscar fornecedores:', err)
    return []
  }
}

export interface FornecedorCreateInput {
  nome: string
  cnpj: string
  tempo_entrega_medio?: number | null
  categoria_principal?: string
  contato?: string
  contato2?: string | null
  ativo?: boolean
  razao_social?: string
  codigo_externo?: string
  indicador_ie?: string
  inscricao_estadual?: string
  inscricao_municipal?: string
  inscricao_suframa?: string
  email?: string
  plano_contas_padrao?: string
  tipo_pessoa?: TipoPessoa
  tipo_favorecido?: TipoFavorecido
  documento_padrao?: DocumentoPadrao | ''
  meio_pagamento_padrao?: string | null
  planos_contas?: string[]
  // Endereço
  logradouro?: string
  numero?: string
  complemento?: string
  bairro?: string
  cidade?: string
  estado?: string
  cep?: string
  // Dados Financeiros
  chave_pix?: string
  tipo_chave_pix?: string
  cod_banco?: string
  banco?: string
  agencia?: string
  digito_agencia?: string
  conta?: string
  digito?: string
  // Folha de Pagamento
  registrado_na_empresa?: string
  codigo_do_funcionario?: string
  regra_de_rateio?: string
  // Observação
  observacao?: string
}

export async function bulkUpdateFornecedores(
  ids: string[],
  field: 'ativo' | 'tipo_favorecido',
  value: boolean | string,
): Promise<{ updated: number }> {
  return await pb.send<{ updated: number }>('/backend/v1/fornecedores/bulk-update', {
    method: 'POST',
    body: { ids, field, value },
  })
}

export type FornecedorUpdateInput = Partial<FornecedorCreateInput>

export async function createFavorecido(data: FornecedorCreateInput): Promise<Fornecedor> {
  return await pb.collection('fornecedores').create<Fornecedor>(data)
}

export async function updateFavorecido(
  id: string,
  data: FornecedorUpdateInput,
): Promise<Fornecedor> {
  return await pb.collection('fornecedores').update<Fornecedor>(id, data)
}

/** Linked SKUs: where the fornecedor relation (array) includes this favorecido id. */
export interface LinkedSKU {
  id: string
  codigo: number
  item: string
}

export async function fetchLinkedSkus(favorecidoId: string): Promise<LinkedSKU[]> {
  try {
    const escaped = favorecidoId.replace(/'/g, "\\'")
    const list = await pb.collection('skus').getFullList<LinkedSKU>({
      filter: `fornecedor ?~ '${escaped}'`,
      fields: 'id,codigo,item',
      sort: 'item',
      requestKey: null,
    })
    return list
  } catch (_) {
    return []
  }
}

/** Fetch linked SKUs for many favorecidos at once and return a map id -> LinkedSKU[]. */
export async function fetchLinkedSkusMap(
  favorecidoIds: string[],
): Promise<Map<string, LinkedSKU[]>> {
  const map = new Map<string, LinkedSKU[]>()
  for (const id of favorecidoIds) map.set(id, [])
  if (favorecidoIds.length === 0) return map
  try {
    // fetch all skus that have a fornecedor set, then bucket client-side.
    const list = await pb.collection('skus').getFullList<{
      id: string
      codigo: number
      item: string
      fornecedor: string[]
    }>({
      filter: `fornecedor != ''`,
      fields: 'id,codigo,item,fornecedor',
      sort: 'item',
      requestKey: null,
    })
    const idSet = new Set(favorecidoIds)
    for (const sku of list) {
      const arr = sku.fornecedor || []
      for (const fid of arr) {
        if (idSet.has(fid)) {
          map.get(fid)!.push({ id: sku.id, codigo: sku.codigo, item: sku.item })
        }
      }
    }
  } catch (_) {
    // ignore — return empty buckets
  }
  return map
}
