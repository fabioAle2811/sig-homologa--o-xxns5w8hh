import pb from '@/lib/pocketbase/client'
import type {
  CancelarFechamentoInput,
  CancelarFechamentoResponse,
  ConsolidarFechamentoInput,
  ConsolidarFechamentoResponse,
  FechamentoEstoque,
  FechamentoItem,
  ListarItensPaginadosOptions,
  ListarItensPaginadosResult,
} from '@/types/estoque'

export async function consolidarFechamentoEstoque(
  input: ConsolidarFechamentoInput,
): Promise<ConsolidarFechamentoResponse> {
  const response = await pb.send<ConsolidarFechamentoResponse>(
    '/backend/v1/fechamentos/consolidar',
    {
      method: 'POST',
      body: input,
    },
  )
  return response
}

export async function cancelarFechamentoEstoque(
  input: CancelarFechamentoInput,
): Promise<CancelarFechamentoResponse> {
  const response = await pb.send<CancelarFechamentoResponse>('/backend/v1/fechamentos/cancelar', {
    method: 'POST',
    body: input,
  })
  return response
}

export async function listarFechamentosEstoque(
  filialId?: string,
  ano?: string,
): Promise<FechamentoEstoque[]> {
  const filters: string[] = []
  if (filialId && filialId !== 'todas') {
    filters.push(`filial = "${filialId}"`)
  }
  if (ano && ano !== 'todos') {
    filters.push(`referencia ~ "${ano}-"`)
  }
  const filter = filters.join(' && ')
  const records = await pb.collection('fechamentos_estoque').getFullList<FechamentoEstoque>({
    filter: filter || undefined,
    sort: '-referencia,-created',
  })
  return records
}

export async function obterFechamentoPorId(id: string): Promise<FechamentoEstoque> {
  return await pb.collection('fechamentos_estoque').getOne<FechamentoEstoque>(id)
}

export async function listarItensDoFechamento(fechamentoId: string): Promise<FechamentoItem[]> {
  const records = await pb.collection('fechamento_itens').getFullList<FechamentoItem>({
    filter: `fechamento = "${fechamentoId}"`,
    sort: 'codigo,nome',
  })
  return records
}

export async function listarItensPaginadosDoFechamento(
  options: ListarItensPaginadosOptions,
): Promise<ListarItensPaginadosResult> {
  const { fechamentoId, page = 1, perPage = 50, search = '' } = options

  const trimmedSearch = search.trim().replace(/["\\]/g, '')
  let filter = `fechamento = "${fechamentoId}"`
  if (trimmedSearch) {
    filter += ` && (codigo ~ "${trimmedSearch}" || nome ~ "${trimmedSearch}")`
  }

  const result = await pb.collection('fechamento_itens').getList<FechamentoItem>(page, perPage, {
    filter,
    sort: 'codigo,nome',
  })

  return {
    items: result.items,
    page: result.page,
    perPage: result.perPage,
    totalItems: result.totalItems,
    totalPages: result.totalPages,
  }
}
