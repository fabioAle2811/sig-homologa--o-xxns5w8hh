import pb from '@/lib/pocketbase/client'
import type { Ambiente, AmbienteInput } from '@/types/ambientes-templates'

export async function fetchAmbientes(filialId?: string, search?: string): Promise<Ambiente[]> {
  const filterParts: string[] = []

  if (filialId) {
    const escapedFilial = filialId.replace(/'/g, "\\'")
    filterParts.push(`filialId = '${escapedFilial}'`)
  }

  if (search && search.trim() !== '') {
    const escapedTerm = search.trim().replace(/'/g, "\\'")
    filterParts.push(`nome ~ '${escapedTerm}'`)
  }

  const filter = filterParts.join(' && ')

  return await pb.collection('ambientes').getFullList<Ambiente>({
    filter: filter || undefined,
    sort: 'nome',
    expand: 'filialId',
    requestKey: null,
  })
}

export type AmbienteStatusFiltro = 'ativos' | 'todos' | 'inativos'

export async function fetchAmbientesPaginated(options: {
  page?: number
  perPage?: number
  filialId?: string
  search?: string
  status?: AmbienteStatusFiltro
}): Promise<{
  items: Ambiente[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}> {
  const { page = 1, perPage = 20, filialId, search, status = 'todos' } = options
  const filterParts: string[] = []

  if (filialId) {
    const escapedFilial = filialId.replace(/'/g, "\\'")
    filterParts.push(`filialId = '${escapedFilial}'`)
  }

  /* A busca olha NOME e DESCRICAO. Antes filtrava so `nome`, entao escrever
     "producao" nao achava a Pizzaria mesmo com "Ambiente de producao" gravado
     na descricao — o campo aparecia na tela e nao era pesquisavel. */
  if (search && search.trim() !== '') {
    const escapedTerm = search.trim().replace(/'/g, "\\'")
    filterParts.push(`(nome ~ '${escapedTerm}' || descricao ~ '${escapedTerm}')`)
  }

  /* Filtro de status: o `ativo` saiu da grade (era o selo "Sim" repetido em
     toda linha), entao precisa de controle proprio na barra — senao um
     ambiente inativo fica invisivel ou vira linha cinza sem explicacao. */
  if (status === 'ativos') {
    filterParts.push(`ativo = true`)
  } else if (status === 'inativos') {
    filterParts.push(`ativo = false`)
  }

  const filter = filterParts.join(' && ')

  const res = await pb.collection('ambientes').getList<Ambiente>(page, perPage, {
    filter: filter || undefined,
    sort: 'nome',
    expand: 'filialId',
    requestKey: null,
  })

  return {
    items: res.items,
    totalItems: res.totalItems,
    totalPages: res.totalPages,
    page: res.page,
    perPage: res.perPage,
  }
}

export async function fetchAmbienteById(id: string): Promise<Ambiente> {
  return await pb.collection('ambientes').getOne<Ambiente>(id, {
    expand: 'filialId',
    requestKey: null,
  })
}

export async function createAmbiente(data: AmbienteInput): Promise<Ambiente> {
  return await pb.collection('ambientes').create<Ambiente>(data)
}

export async function updateAmbiente(id: string, data: Partial<AmbienteInput>): Promise<Ambiente> {
  return await pb.collection('ambientes').update<Ambiente>(id, data)
}

export async function deleteAmbiente(id: string): Promise<boolean> {
  return await pb.collection('ambientes').delete(id)
}
