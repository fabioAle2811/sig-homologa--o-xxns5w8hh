import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

export type NfeRecebimentoResultado = 'criado' | 'duplicado' | 'erro' | 'ignorado'

export interface NfeRecebimento extends RecordModel {
  data_recebimento: string
  origem: string
  empresa: string
  arquivo: string
  chave_acesso: string
  resultado: NfeRecebimentoResultado
  mensagem: string
  lancamento_id?: string | null
  lote_id: string
  numero_nota?: string
  fornecedor?: string
  valor?: number
}

export interface ListNfeRecebimentosParams {
  page?: number
  perPage?: number
  resultado?: NfeRecebimentoResultado | 'todos'
  search?: string
  dataDe?: string
  dataAte?: string
}

export interface ListNfeRecebimentosResult {
  items: NfeRecebimento[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

const COLLECTION = 'nfe_recebimentos_automaticos'

function normalizeNfeRecebimento(record: RecordModel): NfeRecebimento {
  const r = record as Record<string, unknown>
  const expand = (record.expand || {}) as Record<string, unknown>

  return {
    id: String(record.id || ''),
    collectionId: String(record.collectionId || ''),
    collectionName: String(record.collectionName || COLLECTION),
    data_recebimento: String(r.data_recebimento || record.created || ''),
    origem: String(r.origem || ''),
    empresa: String(r.empresa || ''),
    arquivo: String(r.arquivo || ''),
    chave_acesso: String(r.chave_acesso || ''),
    resultado: (r.resultado || 'criado') as NfeRecebimentoResultado,
    mensagem: String(r.mensagem || ''),
    lancamento_id: r.lancamento_id ? String(r.lancamento_id) : null,
    lote_id: String(r.lote_id || ''),
    numero_nota: r.numero_nota ? String(r.numero_nota) : undefined,
    fornecedor: r.fornecedor ? String(r.fornecedor) : undefined,
    valor: typeof r.valor === 'number' ? r.valor : r.valor ? Number(r.valor) : undefined,
    created: String(record.created || ''),
    updated: String(record.updated || ''),
    expand: expand,
  }
}

function escapeFilterValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export async function listNfeRecebimentos(
  params: ListNfeRecebimentosParams = {},
): Promise<ListNfeRecebimentosResult> {
  try {
    const page = params.page && params.page > 0 ? params.page : 1
    const perPage = params.perPage && params.perPage > 0 ? params.perPage : 25
    const filterClauses: string[] = []

    if (params.resultado && params.resultado !== 'todos') {
      const resEsc = escapeFilterValue(params.resultado)
      filterClauses.push(`resultado = "${resEsc}"`)
    }

    if (params.dataDe && params.dataDe.trim()) {
      const deClean = params.dataDe.trim()
      filterClauses.push(`data_recebimento >= "${escapeFilterValue(deClean)} 00:00:00.000Z"`)
    }

    if (params.dataAte && params.dataAte.trim()) {
      const ateClean = params.dataAte.trim()
      filterClauses.push(`data_recebimento <= "${escapeFilterValue(ateClean)} 23:59:59.999Z"`)
    }

    if (params.search && params.search.trim()) {
      const term = escapeFilterValue(params.search.trim())
      filterClauses.push(
        `(fornecedor ~ "${term}" || empresa ~ "${term}" || arquivo ~ "${term}" || chave_acesso ~ "${term}" || numero_nota ~ "${term}")`,
      )
    }

    const filterString = filterClauses.join(' && ')

    const response = await pb.collection(COLLECTION).getList<RecordModel>(page, perPage, {
      filter: filterString || undefined,
      sort: '-data_recebimento,-created',
      expand: 'lancamento_id',
      requestKey: null,
    })

    return {
      items: response.items.map(normalizeNfeRecebimento),
      totalItems: response.totalItems,
      totalPages: response.totalPages,
      page: response.page,
      perPage: response.perPage,
    }
  } catch (err) {
    console.error('[nfeRecebimentosService] Erro ao listar recebimentos de NF-e:', err)
    throw new Error(
      'Não foi possível carregar os recebimentos automáticos de NF-e. Tente novamente.',
    )
  }
}

export async function getNfeRecebimentoById(id: string): Promise<NfeRecebimento> {
  try {
    const record = await pb.collection(COLLECTION).getOne<RecordModel>(id, {
      expand: 'lancamento_id',
      requestKey: null,
    })

    return normalizeNfeRecebimento(record)
  } catch (err) {
    console.error('[nfeRecebimentosService] Erro ao buscar recebimento de NF-e:', id, err)
    throw new Error('Não foi possível carregar o recebimento de NF-e. Tente novamente.')
  }
}
