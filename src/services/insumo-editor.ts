import pb from '@/lib/pocketbase/client'
import type { SKU, Fornecedor, Filial } from '@/types/inventory'
import type {
  InsumoFormState,
  FornecedorOption,
  ItemPaiOption,
  GrupoOption,
  SubgrupoOption,
  NaturezaOption,
  SubNaturezaOption,
  MarcaOption,
  UnidadeMedidaOption,
  FilialOption,
} from '@/types/insumo-editor'
import { skuToFormState, formStateToUpdatePayload } from '@/types/insumo-editor'
import type {
  Grupo,
  SubgrupoCadastros,
  Natureza,
  SubNatureza,
  Marca,
  UnidadeMedida,
} from '@/types/cadastros'
import { getErrorMessage } from '@/lib/pocketbase/errors'

/**
 * Fetch a single SKU by id, expanding its relation fields so the editor can
 * show the fornecedor / item_pai / marca / natureza / sub_natureza names without extra round-trips.
 */
export async function fetchInsumoById(id: string): Promise<SKU> {
  try {
    return await pb.collection('skus').getOne<SKU>(id, {
      expand: 'fornecedor,item_pai,marca,natureza,sub_natureza',
      requestKey: null,
    })
  } catch (err: unknown) {
    const status = (err as { status?: number })?.status
    if (status === 404) {
      throw new NotFoundError('Insumo não encontrado.')
    }
    throw new Error(getErrorMessage(err))
  }
}

/** Thrown when getOne returns 404. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NotFoundError'
  }
}

/** Convenience: fetch + map to form state in one step. */
export async function fetchInsumoFormState(
  id: string,
): Promise<{ sku: SKU; form: InsumoFormState }> {
  const sku = await fetchInsumoById(id)
  return { sku, form: skuToFormState(sku) }
}

/**
 * Extract real backend error message from PocketBase responses or ClientResponseError.
 */
export function extractBackendErrorMessage(err: unknown): string {
  if (!err) return ''
  const errorObj = err as {
    response?: {
      message?: string
      data?: Record<string, unknown>
    }
    data?: {
      message?: string
      data?: Record<string, unknown>
    }
    message?: string
  }

  // 1. Check if response.message has specific hook message
  const respMsg = errorObj.response?.message
  if (
    typeof respMsg === 'string' &&
    respMsg.trim() !== '' &&
    respMsg !== 'Failed to create record.' &&
    respMsg !== 'Failed to update record.'
  ) {
    return respMsg.trim()
  }

  // 2. Check data.message
  const dataMsg = errorObj.data?.message
  if (
    typeof dataMsg === 'string' &&
    dataMsg.trim() !== '' &&
    dataMsg !== 'Failed to create record.' &&
    dataMsg !== 'Failed to update record.'
  ) {
    return dataMsg.trim()
  }

  // 3. Check response.data for field-specific errors
  const responseData = errorObj.response?.data || errorObj.data?.data
  if (responseData && typeof responseData === 'object') {
    const fieldErrors: string[] = []
    for (const [key, val] of Object.entries(responseData)) {
      if (
        val &&
        typeof val === 'object' &&
        typeof (val as { message?: unknown }).message === 'string'
      ) {
        fieldErrors.push((val as { message: string }).message)
      } else if (typeof val === 'string' && val.trim() !== '') {
        fieldErrors.push(`${key}: ${val.trim()}`)
      }
    }
    if (fieldErrors.length > 0) {
      return fieldErrors.join('; ')
    }
  }

  // 4. Try getErrorMessage helper
  try {
    const pbMsg = getErrorMessage(err)
    if (
      pbMsg &&
      pbMsg !== 'An unexpected error occurred.' &&
      pbMsg !== 'Failed to create record.' &&
      pbMsg !== 'Failed to update record.'
    ) {
      return pbMsg
    }
  } catch {
    // ignore
  }

  // 5. Fallback to generic response message or error message
  if (typeof respMsg === 'string' && respMsg.trim() !== '') {
    return respMsg.trim()
  }
  if (typeof errorObj.message === 'string' && errorObj.message.trim() !== '') {
    return errorObj.message.trim()
  }

  return ''
}

/**
 * Build the payload for creating a new insumo.
 * Estoque atual is strictly excluded because new items start at zero
 * and stock is registered through stock movements.
 */
export function buildCreateInsumoPayload(form: InsumoFormState): Record<string, unknown> {
  const payload = formStateToUpdatePayload(form)
  delete payload.estoque_atual
  return payload
}

/**
 * Persist the editor form state. Sends all editable fields.
 * Propagates the real backend error message when an error occurs.
 * Returns the updated record.
 */
export async function updateInsumo(id: string, form: InsumoFormState): Promise<SKU> {
  try {
    const payload = formStateToUpdatePayload(form)
    return await pb.collection('skus').update<SKU>(id, payload, { requestKey: null })
  } catch (err: unknown) {
    console.error('Erro ao atualizar insumo:', err)
    const message = extractBackendErrorMessage(err) || getErrorMessage(err)
    throw new Error(message)
  }
}

/**
 * Create a new insumo record.
 * Never sends estoque_atual in the payload.
 */
export async function createInsumo(form: InsumoFormState): Promise<SKU> {
  try {
    const payload = buildCreateInsumoPayload(form)
    return await pb
      .collection('skus')
      .create<SKU>(payload as Record<string, unknown>, { requestKey: null })
  } catch (err: unknown) {
    console.error('Erro ao criar insumo:', err)
    const message = extractBackendErrorMessage(err) || getErrorMessage(err)
    throw new Error(message)
  }
}

/**
 * Fetch records from 'mogo_tabela' collection with cod_grupo and grupo name.
 * Falls back to 'grupos' collection if mogo_tabela fails or returns empty.
 */
export async function fetchGruposOptions(): Promise<GrupoOption[]> {
  try {
    // Buscar do plano_contas_itens: CMV (nível 3, 3010500 a 3014800) + 4 grupos de suprimentos
    const filterExpr =
      '(nivel = 3 && (conta_pai_codigo = 3010000 || conta_pai_nome ~ "CMV - INSUMOS") && codigo >= 3010500 && codigo <= 3014800) || ' +
      'codigo = 4010310 || codigo = 4030450 || codigo = 4030700 || codigo = 4031100'

    const planoItens = await pb.collection('plano_contas_itens').getFullList<{
      id: string
      codigo: number
      nome: string
      nivel: number
      conta_pai_codigo: number
    }>({
      filter: filterExpr,
      sort: 'codigo',
      requestKey: null,
    })
    if (planoItens.length > 0) {
      // FIM DOS APELIDOS INVENTADOS (Fabio, 08/12/2026).
      //
      // Aqui havia:
      //   if (p.codigo === 4010310) nome = 'MPP FUNCIONÁRIOS'
      //   else if (p.codigo === 4030450) nome = 'MPP EXPEDIENTE'
      //   else if (p.codigo === 4030700) nome = 'MPP UTILIDADES'
      //   else if (p.codigo === 4031100) nome = 'MPP LIMPEZA'
      //
      // Essas 4 contas NAO sao MPP — chamam-se 'Alimentacao Funcionarios',
      // 'Suprimentos de Expediente', 'Suprimentos de Utilidades' e 'Insumos e
      // Suprimentos - Limpeza'. O apelido era gravado em `skus.grupo` e deixava
      // 64 itens com uma categoria que NAO EXISTE no Plano: cafe em po, bisteca,
      // guardanapo e copo descartavel apareciam como materia-prima processada.
      //
      // O nome agora vem da CONTA. Se a conta mudar de nome, o grupo acompanha.
      // (O plural 'grupos' tem os mesmos 4 apelidos mortos na tabela — ver a
      // inconsistencia registrada em artifacts/auditoria_campos_duplicados_plano.md.)
      return planoItens.map((p) => ({
        id: p.id,
        nome: p.nome,
        cod_grupo: p.codigo,
      }))
    }
  } catch (err) {
    console.warn('Erro ao carregar opções de grupos do plano de contas, tentando mogo_tabela:', err)
  }

  try {
    const mogoList = await pb
      .collection('mogo_tabela')
      .getFullList<{ id: string; grupo: string; cod_grupo: number }>({
        filter:
          '(cod_grupo >= 3010500 && cod_grupo <= 3014800) || ' +
          'cod_grupo = 4010310 || cod_grupo = 4030450 || cod_grupo = 4030700 || cod_grupo = 4031100',
        sort: 'cod_grupo',
        fields: 'id,grupo,cod_grupo',
        requestKey: null,
      })
    if (mogoList.length > 0) {
      return mogoList.map((m) => ({
        id: m.id,
        nome: m.grupo,
        cod_grupo: m.cod_grupo,
      }))
    }
  } catch (mogoErr: unknown) {
    console.warn('Erro ao buscar opções de grupos em mogo_tabela:', mogoErr)
  }

  return []
}

/**
 * Fetch records from 'subgrupos' collection.
 */
export async function fetchSubgruposOptions(): Promise<SubgrupoOption[]> {
  try {
    const list = await pb.collection('subgrupos').getFullList<SubgrupoCadastros>({
      filter: 'ativo = true',
      sort: 'nome',
      fields: 'id,nome,grupo_id',
      requestKey: null,
    })
    return list.map((s) => ({ id: s.id, nome: s.nome, grupo_id: s.grupo_id }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de subgrupos:', err)
    return []
  }
}

/**
 * Fetch records from 'naturezas' collection.
 */
export async function fetchNaturezasOptions(): Promise<NaturezaOption[]> {
  try {
    const list = await pb.collection('naturezas').getFullList<Natureza>({
      filter: 'ativo = true',
      sort: 'nome',
      fields: 'id,nome',
      requestKey: null,
    })
    return list.map((n) => ({ id: n.id, nome: n.nome }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de naturezas:', err)
    return []
  }
}

/**
 * Fetch records from 'sub_naturezas' collection.
 */
export async function fetchSubNaturezasOptions(): Promise<SubNaturezaOption[]> {
  try {
    const list = await pb.collection('sub_naturezas').getFullList<SubNatureza>({
      filter: 'ativo = true',
      sort: 'nome',
      fields: 'id,nome,natureza_id',
      requestKey: null,
    })
    return list.map((sn) => ({ id: sn.id, nome: sn.nome, natureza_id: sn.natureza_id }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de sub-naturezas:', err)
    return []
  }
}

/**
 * Fetch records from 'marcas' collection.
 */
export async function fetchMarcasOptions(): Promise<MarcaOption[]> {
  try {
    const list = await pb.collection('marcas').getFullList<Marca>({
      filter: 'ativo = true',
      sort: 'nome',
      fields: 'id,nome',
      requestKey: null,
    })
    return list.map((m) => ({ id: m.id, nome: m.nome }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de marcas:', err)
    return []
  }
}

/**
 * Fetch records from 'unidades_medida' collection.
 */
export async function fetchUnidadesMedidaOptions(): Promise<UnidadeMedidaOption[]> {
  try {
    const list = await pb.collection('unidades_medida').getFullList<UnidadeMedida>({
      filter: 'ativo = true',
      sort: 'sigla',
      fields: 'id,sigla,nome',
      requestKey: null,
    })
    return list.map((u) => ({ id: u.id, sigla: u.sigla, nome: u.nome || u.sigla }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de unidades de medida:', err)
    return []
  }
}

/**
 * Fornecedores eligible to be the default supplier of an insumo:
 * tipo_favorecido is 'Fornecedor' or 'Ambos', ordered by nome.
 * Efficient request selecting only needed fields.
 */
export async function fetchFornecedores(): Promise<FornecedorOption[]> {
  try {
    const allItems: FornecedorOption[] = []
    let page = 1
    const perPage = 200
    while (true) {
      const result = await pb.collection('fornecedores').getList<Fornecedor>(page, perPage, {
        filter: '(isFornecedor = true || perfis ~ "iddoqntk0fg38ka") && ativo = true',
        sort: 'nome',
        fields: 'id,nome',
        requestKey: null,
      })
      for (const f of result.items) {
        allItems.push({ id: f.id, nome: f.nome || '' })
      }
      if (result.page >= result.totalPages || result.items.length === 0) {
        break
      }
      page++
    }
    return allItems
  } catch (err: unknown) {
    console.error('Erro ao buscar fornecedores:', err)
    return []
  }
}

/**
 * Fetch the official list of filiais (branches) from the `filiais` collection.
 * Used by the insumo editor's "Filial de destino" field so the user picks and
 * sees friendly names instead of raw PocketBase record IDs.
 */
export async function fetchFilialOptions(): Promise<FilialOption[]> {
  try {
    const list = await pb.collection('filiais').getFullList<Filial>({
      filter: 'ativa = true',
      sort: 'nome',
      fields: 'id,nome,cor_identificacao',
      requestKey: null,
    })
    return list.map((f) => ({ id: f.id, nome: f.nome, cor_identificacao: f.cor_identificacao }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de filiais:', err)
    return []
  }
}

/**
 * Items eligible to be the parent of a derived/transformed insumo,
 * ordered by item, limited for UI speed and low memory.
 */
export async function fetchItemPaiOptions(): Promise<ItemPaiOption[]> {
  try {
    const list = await pb.collection('skus').getList<{ id: string; item: string }>(1, 100, {
      sort: 'item',
      fields: 'id,item',
      requestKey: null,
    })
    return list.items.map((s) => ({ id: s.id, item: s.item }))
  } catch (err: unknown) {
    console.error('Erro ao buscar opções de item pai:', err)
    return []
  }
}
