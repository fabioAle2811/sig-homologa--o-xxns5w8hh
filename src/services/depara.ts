import pb from '@/lib/pocketbase/client'

/**
 * A matemática da conversão vive em `src/lib/conversao-depara.ts`, um módulo
 * puro com testes próprios. Aquele arquivo é a ÚNICA fonte da conta: antes ela
 * existia em dois lugares (aqui e na tela) e duas cópias divergem com o tempo.
 *
 * Aqui fica só o acesso a dados.
 */
export { descreverConversao } from '@/lib/conversao-depara'

export type DeparaConfianca = 'auto' | 'manual'
export type DeparaDirecao = 'multiplicar' | 'dividir'
export type DeparaFatorOrigem = 'nota' | 'manual' | 'importado'
/** Quem vence quando a nota discorda do cadastro. */
export type DeparaDecisaoDivergencia = 'nota' | 'cadastro'

export interface DeparaItemExpand {
  fornecedor?: {
    id: string
    nome: string
    cnpj?: string
  }
  sku?: {
    id: string
    codigo: number
    item: string
  }
}

export interface DeparaItem {
  id: string
  fornecedor: string
  sku: string
  codigo_xml: string
  descricao_xml: string
  unidade_xml?: string
  /** Unidade de DESTINO do vínculo (a do estoque). Sem ela o fator não tem sentido. */
  unidade_estoque?: string
  fator_conversao?: number
  /** Direção da conversão. Fator é sempre >= 1; a inversão vive aqui. */
  direcao?: DeparaDirecao
  /** De onde veio o fator: nota (qTrib/qCom), manual ou importado. */
  fator_origem?: DeparaFatorOrigem
  /** Lançamento de NF-e que originou o aprendizado. */
  lancamento_ref?: string
  /** Último fator visto na nota quando divergiu do cadastro. */
  divergencia_xml?: number
  /** Marcado quando a divergência foi resolvida a favor do cadastro. */
  revisar?: boolean
  confianca?: DeparaConfianca
  usos?: number
  ativo?: boolean
  created: string
  updated: string
  expand?: DeparaItemExpand
}

export interface DeparaListParams {
  page?: number
  perPage?: number
  fornecedorId?: string
  confianca?: 'Todas' | 'auto' | 'manual'
  status?: 'Todos' | 'Ativos' | 'Inativos'
  search?: string
  sortOrder?: 'asc' | 'desc'
}

export interface DeparaListResult {
  items: DeparaItem[]
  totalItems: number
  totalPages: number
  page: number
  perPage: number
}

export interface DeparaCreateInput {
  fornecedor: string
  sku: string
  codigo_xml?: string
  descricao_xml?: string
  unidade_xml?: string
  unidade_estoque?: string
  fator_conversao?: number
  direcao?: DeparaDirecao
  fator_origem?: DeparaFatorOrigem
  lancamento_ref?: string
  confianca?: DeparaConfianca
  ativo?: boolean
}

export interface DeparaUpdateInput {
  fornecedor?: string
  sku?: string
  codigo_xml?: string
  descricao_xml?: string
  unidade_xml?: string
  unidade_estoque?: string
  fator_conversao?: number
  direcao?: DeparaDirecao
  fator_origem?: DeparaFatorOrigem
  lancamento_ref?: string
  confianca?: DeparaConfianca
  ativo?: boolean
}

/** Payload do upsert em /backend/v1/depara/save. */
export interface SalvarDeparaInput {
  fornecedorId: string
  skuId: string
  codigo_xml?: string
  descricao_xml?: string
  unidade_xml?: string
  unidade_estoque?: string
  conta_id?: string
  fator_conversao?: number
  direcao?: DeparaDirecao
  fator_origem?: DeparaFatorOrigem
  lancamento_ref?: string
  confianca?: DeparaConfianca
  vigencia_inicio?: string
  /** Só é necessário quando a nota diverge do cadastro: 'nota' ou 'cadastro'. */
  decisao_divergencia?: DeparaDecisaoDivergencia
}

export interface SalvarDeparaResult {
  id: string
  direcao: DeparaDirecao
  /** null quando nenhum fator foi enviado. */
  fator_conversao: number | null
  fator_informado: boolean
  /** Fator que estava gravado, quando o novo diverge. null se não houve divergência. */
  divergencia_anterior: number | null
  divergencia_pendente: boolean
  decisao_divergencia: DeparaDecisaoDivergencia | ''
  /**
   * Presente quando a nota discorda do cadastro e o caller não decidiu ainda.
   * A tela mostra as duas contas e pergunta; nada foi gravado.
   */
  requer_decisao?: boolean
  cadastro_atual?: {
    fator_conversao: number
    direcao: DeparaDirecao
    unidade_estoque: string
    fator_origem: string
  }
  nota_atual?: {
    fator_conversao: number
    direcao: DeparaDirecao
    unidade_estoque: string
    unidade_xml: string
  }
}

/**
 * Lists depara_itens records with pagination, relation expansion and filters.
 * Read operations execute direct queries via PocketBase SDK.
 */
export async function listDeparaItens(params: DeparaListParams = {}): Promise<DeparaListResult> {
  const page = params.page || 1
  const perPage = params.perPage || 20

  const filterParts: string[] = []

  if (params.fornecedorId && params.fornecedorId.trim() !== '') {
    const escapedF = params.fornecedorId.replace(/'/g, "\\'")
    filterParts.push(`fornecedor = '${escapedF}'`)
  }

  if (params.confianca && params.confianca !== 'Todas') {
    filterParts.push(`confianca = '${params.confianca}'`)
  }

  if (params.status === 'Ativos') {
    filterParts.push(`ativo = true`)
  } else if (params.status === 'Inativos') {
    filterParts.push(`ativo = false`)
  }

  if (params.search && params.search.trim() !== '') {
    const term = params.search.trim().replace(/'/g, "\\'")
    filterParts.push(`(codigo_xml ~ '${term}' || descricao_xml ~ '${term}')`)
  }

  const filter = filterParts.length > 0 ? filterParts.join(' && ') : ''

  // Sort by usos: defaults to descending (-usos)
  const sortPrefix = params.sortOrder === 'asc' ? '' : '-'
  const sort = `${sortPrefix}usos,-created`

  const res = await pb.collection('depara_itens').getList<DeparaItem>(page, perPage, {
    filter,
    sort,
    expand: 'fornecedor,sku',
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
 * Upsert do de-para pelo par fornecedor + código do item.
 *
 * ESTE é o caminho de escrita correto. `createDeparaItem` abaixo faz create
 * direto na collection e NÃO deve ser usado para aprendizado: ele não conversa
 * com a lógica de direção/divergência.
 *
 * O backend normaliza o fator para >= 1, carrega a direção e, quando a nota
 * discorda do cadastro sem decisão, devolve `requer_decisao` com os dois
 * lados da conta em vez de sobrescrever. Nesse caso a tela chama de novo
 * com `decisao_divergencia`.
 */
export async function salvarDepara(data: SalvarDeparaInput): Promise<SalvarDeparaResult> {
  return await pb.send<SalvarDeparaResult>('/backend/v1/depara/save', {
    method: 'POST',
    body: data as unknown as Record<string, unknown>,
    requestKey: null,
  })
}

/**
 * Creates a new depara_itens record directly (CRUD manual da tela /de-para).
 * Prefira `salvarDepara` para qualquer fluxo de aprendizado ou conversão.
 */
export async function createDeparaItem(data: DeparaCreateInput): Promise<DeparaItem> {
  const payload = {
    fornecedor: data.fornecedor,
    sku: data.sku,
    codigo_xml: data.codigo_xml || '',
    descricao_xml: data.descricao_xml || '',
    unidade_xml: data.unidade_xml || '',
    unidade_estoque: data.unidade_estoque || '',
    fator_conversao: data.fator_conversao ?? 1,
    direcao: data.direcao || 'multiplicar',
    fator_origem: data.fator_origem || 'manual',
    lancamento_ref: data.lancamento_ref || '',
    confianca: data.confianca || 'manual',
    usos: 0,
    ativo: data.ativo ?? true,
  }

  return await pb.collection('depara_itens').create<DeparaItem>(payload, {
    expand: 'fornecedor,sku',
    requestKey: null,
  })
}

/**
 * Updates an existing depara_itens record.
 * Must NOT increment usos.
 */
export async function updateDeparaItem(id: string, data: DeparaUpdateInput): Promise<DeparaItem> {
  return await pb.collection('depara_itens').update<DeparaItem>(id, data, {
    expand: 'fornecedor,sku',
    requestKey: null,
  })
}

/**
 * Soft-deactivates a depara_itens record (ativo = false).
 * Never deletes the record.
 */
export async function deactivateDeparaItem(id: string): Promise<DeparaItem> {
  return await pb.collection('depara_itens').update<DeparaItem>(
    id,
    { ativo: false },
    {
      expand: 'fornecedor,sku',
      requestKey: null,
    },
  )
}

/**
 * Reactivates a depara_itens record (ativo = true).
 */
export async function reactivateDeparaItem(id: string): Promise<DeparaItem> {
  return await pb.collection('depara_itens').update<DeparaItem>(
    id,
    { ativo: true },
    {
      expand: 'fornecedor,sku',
      requestKey: null,
    },
  )
}
