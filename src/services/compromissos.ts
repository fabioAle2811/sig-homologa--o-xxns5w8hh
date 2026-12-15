import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'
import type {
  Compromisso,
  TipoCompromisso,
  CreateCompromissoInput,
  UpdateCompromissoInput,
  FilialOption,
  UserOption,
  CompromissosFilterParams,
  CompromissosListResult,
  StatusCompromisso,
  AnalyzeDocumentResponse,
  PlanoContaItem,
} from '@/types/compromissos'

const COLLECTION = 'compromissos'
const PLANO_CONTAS_COLLECTION = 'plano_contas_itens'

/**
 * Normaliza um registro retornado pelo PocketBase para o tipo estrito PlanoContaItem.
 */
function normalizePlanoContaItem(record: RecordModel): PlanoContaItem {
  const r = record as Record<string, unknown>
  return {
    id: record.id,
    codigo: typeof r.codigo === 'number' ? r.codigo : Number(r.codigo || 0),
    nome: typeof r.nome === 'string' ? r.nome : '',
    nivel: typeof r.nivel === 'number' ? r.nivel : Number(r.nivel || 1),
    tipo: typeof r.tipo === 'string' ? r.tipo : '',
    natureza: typeof r.natureza === 'string' ? r.natureza : '',
    grupo: typeof r.grupo === 'string' ? r.grupo : '',
    conta_pai: typeof r.conta_pai === 'string' && r.conta_pai ? r.conta_pai : null,
    conta_pai_codigo:
      typeof r.conta_pai_codigo === 'number'
        ? r.conta_pai_codigo
        : r.conta_pai_codigo
          ? Number(r.conta_pai_codigo)
          : null,
    conta_pai_nome:
      typeof r.conta_pai_nome === 'string' && r.conta_pai_nome ? r.conta_pai_nome : null,
    ativo: Boolean(r.ativo),
    habilita_compromissos: Boolean(r.habilita_compromissos),
    origem_tipo: typeof r.origem_tipo === 'string' ? r.origem_tipo : null,
    origem_id: typeof r.origem_id === 'string' ? r.origem_id : null,
  }
}

/**
 * Normaliza um registro retornado pelo PocketBase para o tipo estrito Compromisso.
 */
function normalizeCompromisso(record: RecordModel): Compromisso {
  const r = record as Record<string, unknown>

  // Trata responsavel_id como array de IDs (multi-relação)
  let responsavelIds: string[] = []
  if (Array.isArray(r.responsavel_id)) {
    responsavelIds = r.responsavel_id.filter(
      (id): id is string => typeof id === 'string' && id.trim() !== '',
    )
  } else if (typeof r.responsavel_id === 'string' && r.responsavel_id.trim() !== '') {
    responsavelIds = [r.responsavel_id.trim()]
  }

  // Trata expand.responsavel_id para retornar os responsáveis como array de objetos { id, name }
  const rawExpandResp = record.expand?.responsavel_id
  let responsaveis: Array<{ id: string; name: string }> = []
  if (Array.isArray(rawExpandResp)) {
    responsaveis = rawExpandResp
      .filter((u): u is Record<string, unknown> => Boolean(u && typeof u === 'object'))
      .map((u) => ({
        id: typeof u.id === 'string' ? u.id : '',
        name: typeof u.name === 'string' && u.name.trim() ? u.name : 'Sem nome',
      }))
      .filter((u) => u.id !== '')
  } else if (rawExpandResp && typeof rawExpandResp === 'object') {
    const u = rawExpandResp as Record<string, unknown>
    if (typeof u.id === 'string' && u.id) {
      responsaveis = [
        {
          id: u.id,
          name: typeof u.name === 'string' && u.name.trim() ? u.name : 'Sem nome',
        },
      ]
    }
  }

  return {
    id: record.id,
    titulo: typeof r.titulo === 'string' ? r.titulo : '',
    tipo: r.tipo as TipoCompromisso,
    descricao: typeof r.descricao === 'string' ? r.descricao : null,
    filial_id: typeof r.filial_id === 'string' ? r.filial_id : '',
    responsavel_id: responsavelIds,
    responsaveis,
    plano_conta_id:
      typeof r.plano_conta_id === 'string' && r.plano_conta_id ? r.plano_conta_id : null,
    data_emissao: r.data_emissao ? String(r.data_emissao) : null,
    data_vencimento: String(r.data_vencimento || ''),
    dias_alerta: typeof r.dias_alerta === 'number' ? r.dias_alerta : Number(r.dias_alerta ?? 60),
    status: (r.status as StatusCompromisso) || 'Vigente',
    arquivo: typeof r.arquivo === 'string' && r.arquivo ? pb.files.getURL(record, r.arquivo) : null,
    documento_tipo: typeof r.documento_tipo === 'string' ? r.documento_tipo : null,
    documento_numero: typeof r.documento_numero === 'string' ? r.documento_numero : null,
    documento_emissor: typeof r.documento_emissor === 'string' ? r.documento_emissor : null,
    documento_data_emissao: r.documento_data_emissao ? String(r.documento_data_emissao) : null,
    versao: typeof r.versao === 'number' ? r.versao : Number(r.versao ?? 1),
    compromisso_anterior_id:
      typeof r.compromisso_anterior_id === 'string' ? r.compromisso_anterior_id : null,
    observacoes: typeof r.observacoes === 'string' ? r.observacoes : null,
    criado_por: typeof r.criado_por === 'string' ? r.criado_por : null,
    created_at: record.created || '',
    updated_at: record.updated || '',
    expand: record.expand as Compromisso['expand'],
  }
}

/**
 * Executa uma operação assíncrona com 1 retry automático após breve atraso
 * para absorver latência de wake-up do backend.
 */
async function withRetry<T>(operation: () => Promise<T>, retries = 1, delayMs = 600): Promise<T> {
  try {
    return await operation()
  } catch (err) {
    if (retries > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
      return withRetry(operation, retries - 1, delayMs)
    }
    throw err
  }
}

/**
 * Lê da coleção "compromissos"; filtros opcionais: filial_id, status, search.
 * Sort por data_vencimento ascendente; paginação de 20 por página;
 * Expand de filial_id e responsavel_id.
 */
export async function fetchCompromissos(
  page: number = 1,
  filters?: CompromissosFilterParams,
): Promise<CompromissosListResult> {
  try {
    return await withRetry(async () => {
      const filterClauses: string[] = []

      if (filters?.filial_id && filters.filial_id.trim()) {
        const escapedFilial = filters.filial_id.replace(/"/g, '\\"')
        filterClauses.push(`filial_id = "${escapedFilial}"`)
      }

      if (filters?.status && filters.status.trim()) {
        const escapedStatus = filters.status.replace(/"/g, '\\"')
        filterClauses.push(`status = "${escapedStatus}"`)
      }

      if (filters?.search && filters.search.trim()) {
        const escapedSearch = filters.search.trim().replace(/"/g, '\\"')
        filterClauses.push(`titulo ~ "${escapedSearch}"`)
      }

      const filterString = filterClauses.join(' && ')

      const res = await pb.collection(COLLECTION).getList<RecordModel>(page, 20, {
        filter: filterString || undefined,
        sort: 'data_vencimento',
        expand: 'filial_id,responsavel_id,plano_conta_id',
        requestKey: null,
      })

      return {
        items: (res.items || []).map(normalizeCompromisso),
        totalItems: res.totalItems || 0,
        totalPages: Math.max(1, res.totalPages || 1),
        page: res.page || 1,
        perPage: res.perPage || 20,
      }
    })
  } catch (err) {
    console.error('[compromissosService] Erro ao buscar compromissos:', err)
    throw new Error('Não foi possível carregar os compromissos. Tente novamente.')
  }
}

/**
 * Lê um compromisso por ID, expandindo filial_id e responsavel_id.
 */
export async function fetchCompromissoById(id: string): Promise<Compromisso> {
  try {
    return await withRetry(async () => {
      const record = await pb.collection(COLLECTION).getOne<RecordModel>(id, {
        expand: 'filial_id,responsavel_id,plano_conta_id',
        requestKey: null,
      })
      return normalizeCompromisso(record)
    })
  } catch (err) {
    console.error(`[compromissosService] Erro ao buscar compromisso ${id}:`, err)
    throw new Error('Não foi possível carregar o compromisso. Tente novamente.')
  }
}

/**
 * Cria registro em "compromissos" com todos os campos do formulário,
 * incluindo upload do arquivo (field file) se presente via FormData.
 */
export async function createCompromisso(data: CreateCompromissoInput): Promise<Compromisso> {
  try {
    const formData = new FormData()
    formData.append('titulo', data.titulo.trim())
    formData.append('tipo', data.tipo)
    formData.append('filial_id', data.filial_id)
    formData.append('data_vencimento', data.data_vencimento)
    formData.append('dias_alerta', String(data.dias_alerta ?? 60))
    formData.append('status', 'Vigente')
    formData.append('versao', '1')

    // responsavel_id é multi-relação: enviar array de strings (vazio [] se nada selecionado, NUNCA null)
    if (Array.isArray(data.responsavel_id)) {
      const validIds = data.responsavel_id.filter(
        (id) => typeof id === 'string' && id.trim() !== '',
      )
      if (validIds.length > 0) {
        validIds.forEach((id) => {
          formData.append('responsavel_id', id)
        })
      } else {
        // Envia array vazio em formato JSON ou append('') para limpar / vazio
        formData.append('responsavel_id', JSON.stringify([]))
      }
    } else {
      formData.append('responsavel_id', JSON.stringify([]))
    }

    if (data.plano_conta_id && data.plano_conta_id.trim()) {
      formData.append('plano_conta_id', data.plano_conta_id)
    }

    if (data.data_emissao && data.data_emissao.trim()) {
      formData.append('data_emissao', data.data_emissao)
    }

    if (data.descricao && data.descricao.trim()) {
      formData.append('descricao', data.descricao.trim())
    }

    if (data.observacoes && data.observacoes.trim()) {
      formData.append('observacoes', data.observacoes.trim())
    }

    if (data.documento_tipo && data.documento_tipo.trim()) {
      formData.append('documento_tipo', data.documento_tipo.trim())
    }

    if (data.documento_numero && data.documento_numero.trim()) {
      formData.append('documento_numero', data.documento_numero.trim())
    }

    if (data.documento_emissor && data.documento_emissor.trim()) {
      formData.append('documento_emissor', data.documento_emissor.trim())
    }

    if (data.documento_data_emissao && data.documento_data_emissao.trim()) {
      formData.append('documento_data_emissao', data.documento_data_emissao.trim())
    }

    if (data.arquivo instanceof File) {
      formData.append('arquivo', data.arquivo)
    }

    if (pb.authStore.model?.id) {
      formData.append('criado_por', pb.authStore.model.id)
    }

    const created = await pb.collection(COLLECTION).create<RecordModel>(formData, {
      expand: 'filial_id,responsavel_id,plano_conta_id',
      requestKey: null,
    })

    return normalizeCompromisso(created)
  } catch (err) {
    console.error('[compromissosService] Erro ao criar compromisso:', err)
    throw new Error('Não foi possível criar o compromisso. Verifique os dados e tente novamente.')
  }
}

/**
 * Atualiza registro existente em "compromissos" com os campos do formulário de edição.
 * Se houver novo arquivo (File), anexa no FormData; se não, mantém o anexo existente ou remove.
 */
export async function updateCompromisso(
  id: string,
  data: UpdateCompromissoInput,
): Promise<Compromisso> {
  try {
    const formData = new FormData()
    formData.append('titulo', data.titulo.trim())
    formData.append('tipo', data.tipo)
    formData.append('filial_id', data.filial_id)
    formData.append('data_vencimento', data.data_vencimento)
    formData.append('dias_alerta', String(data.dias_alerta ?? 60))

    // responsavel_id é multi-relação
    if (Array.isArray(data.responsavel_id)) {
      const validIds = data.responsavel_id.filter(
        (respId) => typeof respId === 'string' && respId.trim() !== '',
      )
      if (validIds.length > 0) {
        validIds.forEach((respId) => {
          formData.append('responsavel_id', respId)
        })
      } else {
        formData.append('responsavel_id', JSON.stringify([]))
      }
    } else {
      formData.append('responsavel_id', JSON.stringify([]))
    }

    formData.append(
      'plano_conta_id',
      data.plano_conta_id && data.plano_conta_id.trim() ? data.plano_conta_id : '',
    )
    formData.append(
      'data_emissao',
      data.data_emissao && data.data_emissao.trim() ? data.data_emissao : '',
    )
    formData.append(
      'descricao',
      data.descricao && data.descricao.trim() ? data.descricao.trim() : '',
    )
    formData.append(
      'observacoes',
      data.observacoes && data.observacoes.trim() ? data.observacoes.trim() : '',
    )
    formData.append(
      'documento_tipo',
      data.documento_tipo && data.documento_tipo.trim() ? data.documento_tipo.trim() : '',
    )
    formData.append(
      'documento_numero',
      data.documento_numero && data.documento_numero.trim() ? data.documento_numero.trim() : '',
    )
    formData.append(
      'documento_emissor',
      data.documento_emissor && data.documento_emissor.trim() ? data.documento_emissor.trim() : '',
    )
    formData.append(
      'documento_data_emissao',
      data.documento_data_emissao && data.documento_data_emissao.trim()
        ? data.documento_data_emissao.trim()
        : '',
    )

    if (data.arquivo instanceof File) {
      formData.append('arquivo', data.arquivo)
    } else if (data.manterArquivoExistente === false) {
      // Para limpar o arquivo no PocketBase
      formData.append('arquivo', '')
    }

    const updated = await pb.collection(COLLECTION).update<RecordModel>(id, formData, {
      expand: 'filial_id,responsavel_id,plano_conta_id',
      requestKey: null,
    })

    return normalizeCompromisso(updated)
  } catch (err) {
    console.error(`[compromissosService] Erro ao atualizar compromisso ${id}:`, err)
    throw new Error(
      'Não foi possível atualizar o compromisso. Verifique os dados e tente novamente.',
    )
  }
}

/**
 * Lê da coleção "filiais" onde ativa = true; retorna só id, nome e tipo.
 */
export async function fetchFiliaisForSelect(): Promise<FilialOption[]> {
  try {
    return await withRetry(async () => {
      const records = await pb
        .collection('filiais')
        .getFullList<{ id: string; nome: string; tipo: string }>({
          filter: 'ativa = true',
          sort: 'nome',
          fields: 'id,nome,tipo',
          requestKey: null,
        })
      return records.map((r) => ({
        id: r.id,
        nome: r.nome,
        tipo: r.tipo || '',
      }))
    })
  } catch (err) {
    console.error('[compromissosService] Erro ao buscar filiais para select:', err)
    throw new Error('Não foi possível carregar as filiais.')
  }
}

/**
 * Lê da coleção "users" onde ativo = true; retorna só id e name.
 */
export async function fetchUsersForSelect(): Promise<UserOption[]> {
  try {
    return await withRetry(async () => {
      const records = await pb.collection('users').getFullList<{ id: string; name: string }>({
        filter: 'ativo = true',
        sort: 'name',
        fields: 'id,name',
        requestKey: null,
      })
      return records.map((r) => ({
        id: r.id,
        name: r.name || 'Sem nome',
      }))
    })
  } catch (err) {
    console.error('[compromissosService] Erro ao buscar usuários para select:', err)
    throw new Error('Não foi possível carregar os usuários.')
  }
}

/**
 * Atualiza o status do registro para "Arquivado".
 */
export async function arquivarCompromisso(id: string): Promise<Compromisso> {
  try {
    const updated = await pb.collection(COLLECTION).update<RecordModel>(
      id,
      { status: 'Arquivado' },
      {
        expand: 'filial_id,responsavel_id,plano_conta_id',
        requestKey: null,
      },
    )
    return normalizeCompromisso(updated)
  } catch (err) {
    console.error(`[compromissosService] Erro ao arquivar compromisso ${id}:`, err)
    throw new Error('Não foi possível arquivar o compromisso. Tente novamente.')
  }
}

/**
 * Envia mimeType e base64Data para análise pelo endpoint de IA (/backend/v1/documents/analyze).
 * Em caso de sucesso (HTTP 200), retorna os dados extraídos estruturados.
 * Em caso de status diferente de 200, lê a mensagem de erro da resposta.
 * Em erro de rede, lança erro com mensagem amigável em PT-BR.
 */
export async function analyzeDocument(
  mimeType: string,
  base64Data: string,
): Promise<AnalyzeDocumentResponse> {
  try {
    // PADRÃO DA CASA (skip_cloud_sdk_guide): rotas /backend/v1/ são chamadas com
    // pb.send — aponta para a URL do backend E anexa o token automaticamente.
    // (fetch cru com caminho relativo bate no FRONTEND, que não serve backend:
    // a chamada nunca chega ao hook — bug 01h32–01h55, provado pelos logs.)
    try {
      const data = await pb.send<AnalyzeDocumentResponse>('/backend/v1/documents/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mimeType, base64Data }),
      })
      return data
    } catch (err) {
      let errorMessage = 'Nao foi possivel analisar o documento. Preencha os campos manualmente.'
      const resp = (err as { response?: { message?: string; error?: string } })?.response
      if (resp && typeof resp.message === 'string' && resp.message.trim()) {
        errorMessage = resp.message.trim()
      } else if (resp && typeof resp.error === 'string' && resp.error.trim()) {
        errorMessage = resp.error.trim()
      }
      throw new Error(errorMessage)
    }
  } catch (err) {
    if (err instanceof Error) {
      throw err
    }
    throw new Error('Nao foi possivel conectar ao servico de analise. Tente novamente.')
  }
}

/**
 * Lê da coleção "plano_contas_itens" onde ativo = true.
 * Busca TODOS os registros ativos (sem filtro de nivel ou habilita_compromissos no banco).
 * Retorna array de PlanoContaItem.
 */
export async function fetchPlanoContasForCompromissos(): Promise<PlanoContaItem[]> {
  try {
    return await withRetry(async () => {
      // PROJEÇÃO DE CAMPOS (2A, 12/11/2026)
      //
      // O plano tem 960 contas ativas. Sem `fields`, o PocketBase devolve o
      // registro INTEIRO (36 campos, incluindo os que esta função nunca lê):
      // 886 KB por abertura de tela, em toda chamada.
      //
      // Medido: 886 KB → 104 KB (88% menos) com os 5 campos que a função REALMENTE usa.
      // A árvore é montada por `conta_pai` (id do pai) subindo até a raiz, e cada
      // nível contribui com `nome` (ver buildPlanoContaCaminho). `codigo` e `nivel`
      // alimentam o dropdown e a ordenação. O resto dos campos vinha como
      // `undefined` e nunca era consumido aqui.
      //
      // ⚠️ Se alguém passar a ler outro campo de PlanoContaItem nesta função,
      // ele precisa entrar nesta lista — senão vem undefined e o cálculo erra
      // silenciosamente. O normalizador tolera a ausência, mas o valor default
      // (0, '', null, false) pode mascarar a falta.
      const records = await pb.collection(PLANO_CONTAS_COLLECTION).getFullList<RecordModel>({
        filter: 'ativo = true',
        sort: 'codigo',
        // `origem_tipo` e `origem_id` SÃO necessários (Fábio, 20/11/2026).
        //
        // Este resultado alimenta `getCachedPlanoContas`, que a tela "Vincular
        // Itens" usa para saber se a CONTA identifica o item. Sem estes dois
        // campos, o normalizador gravava `null` em todas as contas e a régua
        // respondia "não identifica" para TODAS — a tela listava 337 registros
        // quando o correto era 0.
        fields:
          'id,codigo,nome,nivel,tipo,natureza,grupo,conta_pai,conta_pai_codigo,' +
          'conta_pai_nome,ativo,habilita_compromissos,origem_tipo,origem_id',
        requestKey: null,
      })
      return records.map(normalizePlanoContaItem)
    })
  } catch (err) {
    console.error('[compromissosService] Erro ao buscar plano de contas:', err)
    throw new Error('Não foi possível carregar o plano de contas. Tente novamente.')
  }
}

/**
 * Função pura.
 * Recebe array de PlanoContaItem (todos os ativos) e um id alvo.
 * Constrói o caminho hierárquico subindo via campo conta_pai (id do pai) até chegar à raiz.
 * Junta os nomes com " > ", da raiz ao item alvo.
 * Retorna o caminho, ou apenas o nome do item se não achar pai.
 */
export function buildPlanoContaCaminho(itens: PlanoContaItem[], targetId: string): string {
  if (!targetId || itens.length === 0) return ''
  const itemMap = new Map<string, PlanoContaItem>()
  for (const item of itens) {
    itemMap.set(item.id, item)
  }

  const target = itemMap.get(targetId)
  if (!target) return ''

  const pathSegments: string[] = [target.nome]
  const visited = new Set<string>([target.id])

  let currentParentId = target.conta_pai
  let steps = 0
  const maxSteps = 20

  while (currentParentId && itemMap.has(currentParentId) && steps < maxSteps) {
    if (visited.has(currentParentId)) {
      // Previne loops circulares
      break
    }
    steps++
    visited.add(currentParentId)
    const parent = itemMap.get(currentParentId)!
    pathSegments.unshift(parent.nome)
    currentParentId = parent.conta_pai
  }

  return pathSegments.join(' > ')
}

/**
 * Habilita todas as contas analíticas (nível 4) filhas de um dado grupo (código do pai ou seus descendentes).
 */
export async function habilitarCompromissosPorGrupo(
  parentItemCodigo: number,
): Promise<{ atualizados: number }> {
  try {
    // 1. Ler todos os itens ativos do plano de contas para resolver a árvore
    const allRecords = await pb.collection(PLANO_CONTAS_COLLECTION).getFullList<RecordModel>({
      filter: 'ativo = true',
      sort: 'codigo',
      requestKey: null,
    })
    const allItems = allRecords.map(normalizePlanoContaItem)

    // 2. Encontrar todos os códigos de nós descendentes do parentItemCodigo
    // Um nó é descendente se conta_pai_codigo matches parentItemCodigo diretamente
    // ou se seu pai é um descendente já identificado.
    const descendantCodigos = new Set<number>([parentItemCodigo])
    let added = true
    while (added) {
      added = false
      for (const it of allItems) {
        if (
          it.conta_pai_codigo != null &&
          descendantCodigos.has(it.conta_pai_codigo) &&
          !descendantCodigos.has(it.codigo)
        ) {
          descendantCodigos.add(it.codigo)
          added = true
        }
      }
    }

    // 3. Filtrar itens de nível 4 cujo conta_pai_codigo pertença ao grupo ou aos seus descendentes
    const nivel4Itens = allItems.filter(
      (it) =>
        it.nivel === 4 && it.conta_pai_codigo != null && descendantCodigos.has(it.conta_pai_codigo),
    )

    let count = 0
    for (const item of nivel4Itens) {
      await pb
        .collection(PLANO_CONTAS_COLLECTION)
        .update(item.id, { habilita_compromissos: true }, { requestKey: null })
      count++
    }

    return { atualizados: count }
  } catch (err) {
    console.error('[compromissosService] Erro ao habilitar compromissos por grupo:', err)
    throw new Error('Não foi possível habilitar as contas para compromissos.')
  }
}

/**
 * Desabilita todas as contas analíticas (nível 4) filhas de um dado grupo (código do pai ou seus descendentes).
 */
export async function desabilitarCompromissosPorGrupo(
  parentItemCodigo: number,
): Promise<{ atualizados: number }> {
  try {
    const allRecords = await pb.collection(PLANO_CONTAS_COLLECTION).getFullList<RecordModel>({
      filter: 'ativo = true',
      sort: 'codigo',
      requestKey: null,
    })
    const allItems = allRecords.map(normalizePlanoContaItem)

    const descendantCodigos = new Set<number>([parentItemCodigo])
    let added = true
    while (added) {
      added = false
      for (const it of allItems) {
        if (
          it.conta_pai_codigo != null &&
          descendantCodigos.has(it.conta_pai_codigo) &&
          !descendantCodigos.has(it.codigo)
        ) {
          descendantCodigos.add(it.codigo)
          added = true
        }
      }
    }

    const nivel4Itens = allItems.filter(
      (it) =>
        it.nivel === 4 && it.conta_pai_codigo != null && descendantCodigos.has(it.conta_pai_codigo),
    )

    let count = 0
    for (const item of nivel4Itens) {
      await pb
        .collection(PLANO_CONTAS_COLLECTION)
        .update(item.id, { habilita_compromissos: false }, { requestKey: null })
      count++
    }

    return { atualizados: count }
  } catch (err) {
    console.error('[compromissosService] Erro ao desabilitar compromissos por grupo:', err)
    throw new Error('Não foi possível desabilitar o grupo. Tente novamente.')
  }
}

/**
 * Atualiza habilita_compromissos individualmente em um único registro.
 */
export async function toggleHabilitaCompromissosIndividual(
  id: string,
  newState: boolean,
): Promise<PlanoContaItem> {
  try {
    const updated = await pb
      .collection(PLANO_CONTAS_COLLECTION)
      .update<RecordModel>(id, { habilita_compromissos: newState }, { requestKey: null })
    return normalizePlanoContaItem(updated)
  } catch (err) {
    console.error(`[compromissosService] Erro ao atualizar habilita_compromissos de ${id}:`, err)
    throw new Error('Não foi possível atualizar. Tente novamente.')
  }
}

/**
 * Lê um registro por id de "plano_contas_itens", buscando também a cadeia de pais
 * para construir o caminho completo.
 * Retorna PlanoContaItem + campo adicional caminho_completo (string).
 */
export async function fetchPlanoContaById(
  id: string,
): Promise<PlanoContaItem & { caminho_completo: string }> {
  try {
    return await withRetry(async () => {
      const allActive = await fetchPlanoContasForCompromissos()
      const target = allActive.find((item) => item.id === id)
      if (target) {
        const caminho = buildPlanoContaCaminho(allActive, id)
        return {
          ...target,
          caminho_completo: caminho || target.nome,
        }
      }

      // Caso não esteja em allActive (ex: inativo), busca individualmente
      const record = await pb.collection(PLANO_CONTAS_COLLECTION).getOne<RecordModel>(id, {
        requestKey: null,
      })
      const normalized = normalizePlanoContaItem(record)
      const caminho = buildPlanoContaCaminho([...allActive, normalized], id)
      return {
        ...normalized,
        caminho_completo: caminho || normalized.nome,
      }
    })
  } catch (err) {
    console.error(`[compromissosService] Erro ao buscar plano de contas por id ${id}:`, err)
    throw new Error('Não foi possível carregar a conta do plano de contas. Tente novamente.')
  }
}
