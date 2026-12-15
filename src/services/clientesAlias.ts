import pb from '@/lib/pocketbase/client'

export interface ClienteAliasItem {
  id: string
  alias: string
  alias_norm: string
  favorecido: string
  filial?: 'Santo Disco' | 'Spazio' | 'BSide' | ''
  origem?: string
  ativo: boolean
  created: string
  updated: string
  expand?: {
    favorecido?: {
      id: string
      nome: string
      nome_norm?: string
      tipo_favorecido?: string
      isCliente?: boolean
      origem_crm?: string
      cnpj?: string
      ativo?: boolean
    }
  }
}

export interface ClienteAliasListParams {
  page?: number
  perPage?: number
  search?: string
  filial?: string
  status?: 'Todos' | 'Ativos' | 'Inativos'
  origem?: string
  favorecidoId?: string
}

export interface ClientesAliasMetricas {
  totalAliases: number
  ativos: number
  inativos: number
  canonicosVinculados: number
  resolucoesPonte: number
}

export interface ClienteAliasListResult {
  items: ClienteAliasItem[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

export interface ClienteAliasCreateInput {
  alias: string
  favorecido: string
  filial?: 'Santo Disco' | 'Spazio' | 'BSide' | ''
  origem?: string
  ativo?: boolean
}

export interface ClienteAliasUpdateInput {
  alias?: string
  favorecido?: string
  filial?: 'Santo Disco' | 'Spazio' | 'BSide' | ''
  ativo?: boolean
}

export interface UnificarClienteInput {
  duplicado_id: string
  canonico_id: string
  filial?: string
}

export interface UnificarClienteResult {
  success: boolean
  duplicado_id: string
  duplicado_nome: string
  canonico_id: string
  canonico_nome: string
  lancamentos_remapeados: number
  aliases_criados: number
}

export function normalizarNomeCliente(s: string): string {
  let out = String(s || '').normalize('NFKD')
  out = out.replace(/[\u0300-\u036f]/g, '')
  out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
  out = out.replace(/\s+/g, ' ').trim()
  return out
}

/**
 * Lista aliases da coleção clientes_alias com paginação e busca
 */
export async function listClientesAliases(
  params: ClienteAliasListParams = {},
): Promise<ClienteAliasListResult> {
  const page = params.page || 1
  const perPage = params.perPage || 20

  const filterParts: string[] = []

  if (params.search && params.search.trim() !== '') {
    const term = params.search.trim().replace(/'/g, "\\'")
    const termNorm = normalizarNomeCliente(params.search).replace(/'/g, "\\'")
    filterParts.push(
      `(alias ~ '${term}' || alias_norm ~ '${termNorm}' || favorecido.nome ~ '${term}')`,
    )
  }

  if (params.filial && params.filial !== 'Todas' && params.filial.trim() !== '') {
    const fil = params.filial.replace(/'/g, "\\'")
    filterParts.push(`filial = '${fil}'`)
  }

  if (params.status === 'Ativos') {
    filterParts.push('ativo = true')
  } else if (params.status === 'Inativos') {
    filterParts.push('ativo = false')
  }

  if (params.origem && params.origem !== 'Todas' && params.origem.trim() !== '') {
    const orig = params.origem.replace(/'/g, "\\'")
    filterParts.push(`origem = '${orig}'`)
  }

  if (params.favorecidoId && params.favorecidoId.trim() !== '') {
    const fid = params.favorecidoId.replace(/'/g, "\\'")
    filterParts.push(`favorecido = '${fid}'`)
  }

  const filter = filterParts.length > 0 ? filterParts.join(' && ') : ''

  const res = await pb.collection('clientes_alias').getList<ClienteAliasItem>(page, perPage, {
    filter,
    sort: '-created',
    expand: 'favorecido',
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

/**
 * Cria novo alias
 */
export async function createClienteAlias(data: ClienteAliasCreateInput): Promise<ClienteAliasItem> {
  const aliasTrim = data.alias.trim()
  const aliasNorm = normalizarNomeCliente(aliasTrim)

  const payload = {
    alias: aliasTrim,
    alias_norm: aliasNorm,
    favorecido: data.favorecido,
    filial: data.filial || '',
    origem: data.origem || 'manual',
    ativo: data.ativo ?? true,
  }

  return await pb.collection('clientes_alias').create<ClienteAliasItem>(payload, {
    expand: 'favorecido',
    requestKey: null,
  })
}

/**
 * Atualiza alias (ex. retarget do canônico, filial, alias)
 */
export async function updateClienteAlias(
  id: string,
  data: ClienteAliasUpdateInput,
): Promise<ClienteAliasItem> {
  const payload: Record<string, unknown> = {}

  if (data.alias !== undefined) {
    const aliasTrim = data.alias.trim()
    payload.alias = aliasTrim
    payload.alias_norm = normalizarNomeCliente(aliasTrim)
  }
  if (data.favorecido !== undefined) {
    payload.favorecido = data.favorecido
  }
  if (data.filial !== undefined) {
    payload.filial = data.filial
  }
  if (data.ativo !== undefined) {
    payload.ativo = data.ativo
  }

  return await pb.collection('clientes_alias').update<ClienteAliasItem>(id, payload, {
    expand: 'favorecido',
    requestKey: null,
  })
}

/**
 * Alterna status ativo do alias
 */
export async function toggleClienteAliasAtivo(
  id: string,
  ativo: boolean,
): Promise<ClienteAliasItem> {
  return await pb.collection('clientes_alias').update<ClienteAliasItem>(
    id,
    { ativo },
    {
      expand: 'favorecido',
      requestKey: null,
    },
  )
}

/**
 * Exclui alias
 */
export async function deleteClienteAlias(id: string): Promise<boolean> {
  return await pb.collection('clientes_alias').delete(id)
}

/**
 * Executa unificação de duplicado via backend hook /backend/v1/unificar-cliente
 */
export async function unificarCliente(input: UnificarClienteInput): Promise<UnificarClienteResult> {
  return await pb.send<UnificarClienteResult>('/backend/v1/unificar-cliente', {
    method: 'POST',
    body: input,
  })
}

/**
 * Lista clientes disponíveis para seleção canônica (tipo_favorecido='Cliente' ou isCliente=true)
 */
export async function listClientesCanonicosOptions(
  search = '',
  limit = 500,
): Promise<
  Array<{ id: string; nome: string; origem_crm?: string; observacao?: string; cnpj?: string }>
> {
  const filterParts = [
    'ativo = true',
    "(isCliente = true || tipo_favorecido = 'Cliente' || tipo_favorecido = 'Ambos' || perfis_display ~ 'Cliente')",
  ]
  if (search.trim()) {
    const term = search.trim().replace(/'/g, "\\'")
    const termNorm = normalizarNomeCliente(term).replace(/'/g, "\\'")
    filterParts.push(`(nome ~ '${term}' || nome_norm ~ '${termNorm}')`)
  }

  // Se não houver termo de busca e limit for alto, busca todos com getFullList para garantir lista completa na UI
  if (!search.trim()) {
    try {
      const all = await pb.collection('fornecedores').getFullList({
        filter: filterParts.join(' && '),
        sort: 'nome',
        fields: 'id,nome,origem_crm,observacao,cnpj',
        requestKey: null,
      })
      return all.map((r) => ({
        id: r.id,
        nome: String(r.nome || ''),
        origem_crm: r.origem_crm ? String(r.origem_crm) : undefined,
        observacao: r.observacao ? String(r.observacao) : undefined,
        cnpj: r.cnpj ? String(r.cnpj) : undefined,
      }))
    } catch {
      // Fallback para getList caso getFullList falhe
    }
  }

  const res = await pb.collection('fornecedores').getList(1, limit, {
    filter: filterParts.join(' && '),
    sort: 'nome',
    fields: 'id,nome,origem_crm,observacao,cnpj',
    requestKey: null,
  })

  return res.items.map((r) => ({
    id: r.id,
    nome: String(r.nome || ''),
    origem_crm: r.origem_crm ? String(r.origem_crm) : undefined,
    observacao: r.observacao ? String(r.observacao) : undefined,
    cnpj: r.cnpj ? String(r.cnpj) : undefined,
  }))
}

/**
 * Lista cadastros de duplicatas potenciais criadas pela ponte (origem_crm='vendas-consolidar')
 */
/**
 * Retorna métricas globais da coleção clientes_alias e da ponte de vendas
 */
export async function getClientesAliasMetricas(): Promise<ClientesAliasMetricas> {
  try {
    const [allAliases, ponteLancamentos] = await Promise.all([
      pb.collection('clientes_alias').getFullList<ClienteAliasItem>({
        fields: 'id,favorecido,ativo,origem',
        requestKey: null,
      }),
      pb
        .collection('lancamentos')
        .getList(1, 1, {
          filter: "lote_id ~ 'assinada-vendas-' && favorecido != ''",
          fields: 'id',
          requestKey: null,
        })
        .catch(() => ({ totalItems: 0 })),
    ])

    const totalAliases = allAliases.length
    const ativos = allAliases.filter((a) => a.ativo).length
    const inativos = totalAliases - ativos
    const canonicosSet = new Set(allAliases.map((a) => a.favorecido).filter(Boolean))

    return {
      totalAliases,
      ativos,
      inativos,
      canonicosVinculados: canonicosSet.size,
      resolucoesPonte: ponteLancamentos.totalItems || 0,
    }
  } catch (err) {
    console.error('[getClientesAliasMetricas] Erro:', err)
    return {
      totalAliases: 0,
      ativos: 0,
      inativos: 0,
      canonicosVinculados: 0,
      resolucoesPonte: 0,
    }
  }
}

export async function listCadastrosPonteParaUnificar(
  search = '',
): Promise<
  Array<{ id: string; nome: string; nome_norm: string; observacao?: string; ativo: boolean }>
> {
  try {
    //
    // ANTES: filtro `origem_crm = 'vendas-consolidar'` — só os cadastros que a
    // ponte de vendas criou. Todo duplicado de OUTRA origem (backfill `mogo-rel82`,
    // `mogo-rel82` com nome alterado, cadastro manual) ficava INVISÍVEL nesta
    // tela. Caso real (Vinicius Oliveira Ribeiro X, origem `mogo-rel82`): o
    // Fábio não conseguia escolher a réplica aqui e foi para a aba "Novo Alias",
    // que NÃO migra lançamentos nem inativa o duplicado — a unificação ficou
    // pela metade.
    //
    // AGORA: qualquer cadastro ATIVO pode ser escolhido como duplicado. A tela
    // só não deve oferecer cadastros já inativos (não há o que unificar) nem o
    // canônico escolhido (o backend recusa duplicado === canônico).
    //
    // Calibragem: `ativo = true` + os dois perfis de cliente. A ponte de vendas
    // continua no topo porque é o caso mais frequente.
    const termo = search.trim()
    let filtro =
      "ativo = true && (isCliente = true || tipo_favorecido = 'Cliente' || perfis_display ~ 'Cliente')"

    // BUSCA NO SERVIDOR (Fábio, 07/12/2026).
    //
    // ANTES: `getList(1, 400, ...)` oferecia uma lista FECHADA de 400. O filtro
    // casava 7.287 cadastros — 6.887 ficavam fora. Efeito = o loop que ele viveu:
    // a tela diz "já existe, use Unificar", e o Unificar responde "Nenhum
    // cliente encontrado". Caso real: "Viviane Macedo (Func)".
    //
    // AGORA: o termo digitado vai para o servidor no filtro.
    if (termo) {
      const t = termo.replace(/'/g, "\\'")
      const tn = normalizarNomeCliente(termo).replace(/'/g, "\\'")
      filtro += ` && (nome ~ '${t}' || nome_norm ~ '${tn}')`
    }

    const res = await pb.collection('fornecedores').getList(1, termo ? 50 : 400, {
      filter: filtro,
      sort: termo ? 'nome' : '-created',
      fields: 'id,nome,nome_norm,observacao,ativo,origem_crm',
      requestKey: null,
    })

    return res.items.map((r) => ({
      id: r.id,
      nome: String(r.nome || ''),
      nome_norm: String(r.nome_norm || ''),
      observacao: r.observacao ? String(r.observacao) : undefined,
      ativo: Boolean(r.ativo),
    }))
  } catch (err) {
    console.error('[listCadastrosPonteParaUnificar] Erro ao listar cadastros da ponte:', err)
    return []
  }
} /**
 * Consulta de contagem (count-only) dos registros ativos da ponte de vendas (origem_crm='vendas-consolidar' && ativo=true).
 * Permite que o badge "Unificar Duplicatas" exiba o total verdadeiro mesmo acima do limite de 200 de exibição.
 */
export async function countCadastrosPonteAtivos(): Promise<number> {
  try {
    const res = await pb.collection('fornecedores').getList(1, 1, {
      filter: "origem_crm = 'vendas-consolidar' && ativo = true",
      fields: 'id',
      requestKey: null,
    })
    return res.totalItems || 0
  } catch (err) {
    console.error('[countCadastrosPonteAtivos] Erro ao contar cadastros da ponte ativos:', err)
    return 0
  }
}
