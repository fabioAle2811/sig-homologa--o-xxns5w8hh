import pb from '@/lib/pocketbase/client'
import type {
  Favorecido,
  FavorecidoCreateInput,
  FavorecidoUpdateInput,
  FavorecidoStatusFilter,
  ProfileFilter,
} from '@/types/favorecidos'

const COLLECTION = 'fornecedores'

/** Campos retornados pela listagem paginada (apenas o necessário para a tabela). */
const LIST_FIELDS =
  'id,nome,tipo_pessoa,cnpj,contato,email,perfis,perfis_display,ativo,isFornecedor,isCliente,isFuncionario,created,updated,expand.perfis.*'

/** Resultado paginado da listagem de favorecidos. */
export interface FavorecidoListResult {
  items: Favorecido[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
}

/** Parâmetros da listagem paginada de favorecidos. */
export interface FavorecidoListParams {
  page?: number
  perPage?: number
  search?: string
  profileFilter?: ProfileFilter
  statusFilter?: FavorecidoStatusFilter
  sort?: string
}

/** Parâmetros para exportação de favorecidos (sem paginação). */
export interface FavorecidoExportParams {
  search?: string
  profileFilter?: ProfileFilter
  statusFilter?: FavorecidoStatusFilter
  sort?: string
}

/**
 * Constrói a string de filtro do PocketBase para busca + perfil + status.
 * Retorna string vazia quando nenhum filtro é aplicado.
 */
function buildSingleProfileFilter(p: string): string | null {
  if (!p) return null
  const trimmed = p.trim()
  if (!trimmed || trimmed === 'todos') return null

  // Casos especiais / legados
  if (trimmed === 'fornecedor') {
    return '(isFornecedor = true || perfis ~ "iddoqntk0fg38ka")'
  }
  if (trimmed === 'cliente') {
    return '(isCliente = true || perfis ~ "86le6djs915soox")'
  }
  if (trimmed === 'funcionario') {
    return '(isFuncionario = true || perfis ~ "sb5ocl0aho8fzno")'
  }

  const safeId = trimmed.replace(/"/g, '\\"')
  return `(perfis ~ "${safeId}")`
}

/**
 * Constrói a string de filtro do PocketBase para busca + perfis (AND) + status.
 * Retorna string vazia quando nenhum filtro é aplicado.
 */
function buildFilter(
  search?: string,
  profileFilter?: ProfileFilter,
  statusFilter?: FavorecidoStatusFilter,
): string {
  const parts: string[] = []

  if (search && search.trim() !== '') {
    const term = search.trim().replace(/"/g, '\\"')
    parts.push(`(nome ~ "${term}" || cnpj ~ "${term}" || email ~ "${term}")`)
  }

  if (profileFilter && profileFilter !== 'todos') {
    if (Array.isArray(profileFilter)) {
      // Multi-seleção com lógica "E" (AND): cada perfil selecionado deve estar presente
      for (const item of profileFilter) {
        if (typeof item === 'string') {
          const clause = buildSingleProfileFilter(item)
          if (clause) {
            parts.push(clause)
          }
        }
      }
    } else if (typeof profileFilter === 'string') {
      const clause = buildSingleProfileFilter(profileFilter)
      if (clause) {
        parts.push(clause)
      }
    }
  }

  if (statusFilter === 'Ativos') {
    parts.push('ativo = true')
  } else if (statusFilter === 'Inativos') {
    parts.push('ativo = false')
  }

  return parts.length > 0 ? parts.join(' && ') : ''
}

/**
 * Serviço de acesso à collection `fornecedores` para a página de Favorecidos.
 * Todas as funções são assíncronas, tipadas e tratam erros com mensagens em PT-BR.
 */
export const favorecidosService = {
  /**
   * Lista favorecidos com paginação, busca e filtro de perfil no servidor.
   * Substitui o antigo `getFullList` para evitar carregar todos os registros.
   */
  async list(params: FavorecidoListParams = {}): Promise<FavorecidoListResult> {
    try {
      const page = params.page ?? 1
      const perPage = params.perPage ?? 50
      const sort = params.sort ?? 'nome'
      const filter = buildFilter(params.search, params.profileFilter, params.statusFilter)

      const res = await pb.collection(COLLECTION).getList<Favorecido>(page, perPage, {
        sort,
        requestKey: null,
        expand: 'perfis',
        fields: LIST_FIELDS,
        ...(filter ? { filter } : {}),
      })

      return {
        items: res.items,
        page: res.page,
        perPage: res.perPage,
        totalItems: res.totalItems,
        totalPages: res.totalPages,
      }
    } catch (error) {
      console.error('[favorecidosService.list] Erro ao carregar favorecidos:', error)
      throw new Error('Não foi possível carregar os favorecidos. Tente novamente.')
    }
  },

  /**
   * Busca TODOS os favorecidos correspondentes aos filtros atuais (sem paginação)
   * para exportação em CSV.
   */
  async getAllForExport(params: FavorecidoExportParams = {}): Promise<Favorecido[]> {
    try {
      const sort = params.sort ?? 'nome'
      const filter = buildFilter(params.search, params.profileFilter, params.statusFilter)

      const records = await pb.collection(COLLECTION).getFullList<Favorecido>({
        sort,
        requestKey: null,
        fields:
          'id,nome,tipo_pessoa,cnpj,contato,email,perfis,perfis_display,ativo,razao_social,categoria_principal',
        ...(filter ? { filter } : {}),
      })

      return records
    } catch (error) {
      console.error('[favorecidosService.getAllForExport] Erro ao exportar favorecidos:', error)
      throw new Error('Não foi possível exportar os favorecidos. Tente novamente.')
    }
  },

  /**
   * Busca um único favorecido pelo id, com TODOS os campos (sem `fields`),
   * para preencher o diálogo de edição.
   */
  async getById(id: string): Promise<Favorecido> {
    try {
      const record = await pb.collection(COLLECTION).getOne<Favorecido>(id, {
        requestKey: null,
        expand: 'perfis',
      })
      return record
    } catch (error) {
      console.error('[favorecidosService.getById] Erro ao carregar favorecido:', error)
      throw new Error('Não foi possível carregar o favorecido. Tente novamente.')
    }
  },

  /**
   * Cria um novo favorecido.
   * Favorecido recém-criado nasce ATIVO por padrão: se o chamador não enviar
   * explicitamente `ativo`, gravamos `true` (o bool sem default do PocketBase
   * gravaria `false` e o cadastro nasceria desativado).
   */
  async create(data: FavorecidoCreateInput): Promise<Favorecido> {
    try {
      const record = await pb.collection(COLLECTION).create<Favorecido>({
        ...data,
        ativo: data.ativo ?? true,
      })
      return record
    } catch (error) {
      console.error('[favorecidosService.create] Erro ao criar favorecido:', error)
      throw error
    }
  },

  /** Atualiza um favorecido existente. */
  async update(id: string, data: FavorecidoUpdateInput): Promise<Favorecido> {
    try {
      const record = await pb.collection(COLLECTION).update<Favorecido>(id, data)
      return record
    } catch (error) {
      console.error('[favorecidosService.update] Erro ao atualizar favorecido:', error)
      throw error
    }
  },

  /** Exclui um favorecido permanentemente. */
  async remove(id: string): Promise<void> {
    try {
      await pb.collection(COLLECTION).delete(id)
    } catch (error) {
      console.error('[favorecidosService.remove] Erro ao excluir favorecido:', error)
      throw new Error('Não foi possível excluir. Tente novamente.')
    }
  },

  /**
   * Verifica se o favorecido está vinculado a algum registro na coleção `skus`.
   * Retorna `true` se houver pelo menos 1 vínculo, `false` caso contrário.
   */
  async checkFavorecidoVinculos(id: string): Promise<boolean> {
    try {
      const safeId = id.replace(/'/g, "\\'")
      const res = await pb.collection('skus').getList(1, 1, {
        filter: `fornecedor = '${safeId}' || fornecedor ?= '${safeId}' || fornecedor ~ '${safeId}'`,
        fields: 'id',
        requestKey: null,
      })
      return res.totalItems > 0
    } catch (error) {
      console.error(
        '[favorecidosService.checkFavorecidoVinculos] Erro ao verificar vínculos:',
        error,
      )
      throw error
    }
  },

  /**
   * Atualização em massa de favorecidos.
   * Envia requisição para a rota `/backend/v1/fornecedores/bulk-update`.
   * Retorna contagem de sucessos e lista de falhas.
   */
  async bulkUpdateFavorecidos(
    ids: string[],
    field: string,
    value: unknown,
  ): Promise<{ updated: number; failed: { id: string; error: string }[] }> {
    try {
      const res = await pb.send('/backend/v1/fornecedores/bulk-update', {
        method: 'POST',
        body: { ids, field, value },
        requestKey: null,
      })
      return {
        updated: Number(res?.updated) || 0,
        failed: Array.isArray(res?.failed) ? res.failed : [],
      }
    } catch (error) {
      console.error(
        '[favorecidosService.bulkUpdateFavorecidos] Erro na atualização em massa:',
        error,
      )
      throw new Error('Não foi possível atualizar os favorecidos em lote. Tente novamente.')
    }
  },
}

export const checkFavorecidoVinculos = favorecidosService.checkFavorecidoVinculos
export const bulkUpdateFavorecidos = favorecidosService.bulkUpdateFavorecidos

export type {
  Favorecido,
  FavorecidoCreateInput,
  FavorecidoUpdateInput,
  ProfileFilter,
  FavorecidoStatusFilter,
}
