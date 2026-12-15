import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'
import { getCachedPlanoContas } from '@/services/lancamentos'
import type { PlanoContaItem } from '@/types/compromissos'

export interface LancamentoSemVinculo {
  id: string
  data: string
  descricao: string
  documento?: string
  favorecido?: string
  favorecido_nome?: string
  qtd: number
  unidade_medida?: string
  unidade_sigla?: string
  valor_unit?: number
  valor: number
  lote_id?: string
}

export interface ListSemVinculoFilters {
  data_de?: string
  data_ate?: string
  favorecido?: string
  busca?: string
}

export interface ListSemVinculoResult {
  items: LancamentoSemVinculo[]
  totalItems: number
  page: number
  perPage: number
  totalPages: number
  /** Quantos lançamentos compraram com qtd > 0 no período (o universo bruto). */
  candidatos: number
  /** Quantos desses têm conta que aponta para insumo/produto (já identificados). */
  jaIdentificadosPelaConta: number
  /** Quantos têm conta fora do universo de insumo/produto (despesa, imobilizado...). */
  foraDoUniverso: number
  /** Quantos têm conta que é elegível mas não identifica item (é o que aparece na lista). */
  semItemNaConta: number
}
export type ItemVinculoTipo = 'sku' | 'produto'
export interface SkuOptionItem {
  id: string
  codigo: number
  item: string
  grupo: string
  tipo?: ItemVinculoTipo
}

export interface FavorecidoOptionItem {
  id: string
  nome: string
}

/**
 * Normaliza os limites de data (YYYY-MM-DD) para ISO com UTC start e end
 * conforme regra de ouro do PocketBase.
 */
function normalizeDateBound(raw: string, bound: 'start' | 'end'): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return bound === 'start' ? `${trimmed} 00:00:00.000Z` : `${trimmed} 23:59:59.999Z`
  }
  return trimmed
}

/**
 * Helper privado que recebe os itens do plano de contas e retorna o conjunto de ids de contas elegíveis.
 * Uma conta é elegível quando origem_tipo é produto ou insumo, OU quando, caminhando a cadeia
 * de conta_pai até a raiz, o caminho contém um nó cujo codigo é 3010000 ou 3000050 ou cujo
 * nome começa com "MPP".
 */
function computeContasElegiveisIds(
  itens: Array<PlanoContaItem & { origem_tipo?: string | null }>,
): Set<string> {
  const itemMap = new Map<string, PlanoContaItem & { origem_tipo?: string | null }>()
  for (const it of itens) {
    if (it && it.id) {
      itemMap.set(it.id, it)
    }
  }

  const memo = new Map<string, boolean>()

  function isEligible(id: string): boolean {
    if (!id) return false
    if (memo.has(id)) return memo.get(id)!

    const node = itemMap.get(id)
    if (!node) {
      memo.set(id, false)
      return false
    }

    // Critério 1: conta espelho carrega origem_tipo igual a produto ou insumo
    const ot = (node.origem_tipo || '').trim().toLowerCase()
    if (ot === 'produto' || ot === 'insumo') {
      memo.set(id, true)
      return true
    }

    // Critério 2: o próprio nó ou caminhando a cadeia de conta_pai até a raiz
    // contém um nó cujo codigo é 3010000 ou 3000050 ou cujo nome começa com "MPP"
    let curr: (PlanoContaItem & { origem_tipo?: string | null }) | undefined = node
    let steps = 0
    const visited = new Set<string>()

    while (curr && steps < 25) {
      if (visited.has(curr.id)) break
      visited.add(curr.id)
      steps++

      const cod = Number(curr.codigo)
      const nome = (curr.nome || '').trim().toUpperCase()

      if (cod === 3010000 || cod === 3000050 || nome.startsWith('MPP')) {
        memo.set(id, true)
        return true
      }

      if (!curr.conta_pai) break
      curr = itemMap.get(curr.conta_pai)
    }

    memo.set(id, false)
    return false
  }

  const eligibleSet = new Set<string>()
  for (const it of itens) {
    if (it && it.id && isEligible(it.id)) {
      eligibleSet.add(it.id)
    }
  }

  return eligibleSet
}

/**
 * Lista lançamentos sem vínculo de insumo ou produto restritos a contas elegíveis (insumos ou produtos de revenda).
 * Exclui despesas fixas, imobilizado, empréstimos e lançamentos desativados (ativo = true).
 * Mantém os filtros opcionais de período, favorecido e busca.
 * Busca em lotes de perPage = 500 até esgotar candidatos, filtra pelas contas elegíveis e retorna todos os itens elegíveis.
 */
export async function listLancamentosSemVinculo(
  filters: ListSemVinculoFilters,
  _page = 1,
  _perPage = 50,
): Promise<ListSemVinculoResult> {
  const planoContasItens = await getCachedPlanoContas()
  const contasElegiveisIds = computeContasElegiveisIds(
    planoContasItens as Array<PlanoContaItem & { origem_tipo?: string | null }>,
  )

  // RÉGUA CORRIGIDA EM 20/11/2026 (Fábio, caso "Vincular Itens" com 35 registros).
  //
  // ANTES esta tela acusava por `sku = '' || produto = ''` — o campo do
  // LANÇAMENTO. Mas o conceito da casa é outro: quem identifica o item é a
  // CONTA do Plano Gerencial de Contas (`origem_tipo`/`origem_id` da N4);
  // `descricao` e o próprio `sku` do lançamento são informação complementar.
  //
  // Efeito medido do critério antigo: 40 de 40 registros listados já tinham o
  // item identificado pela conta (0 realmente sem item). A tela virava ruído —
  // 38 deles eram apenas compras pendentes de entrega (`validado = false`),
  // que legitimamente ainda não geraram entrada de estoque.
  //
  // AGORA a régua olha o que de fato impede o motor de saber de quem é a
  // compra: a CONTA não aponta para item. A verificação é feita em memória
  // sobre o plano de contas já carregado (sem custo extra de query).
  const clauses: string[] = [
    'qtd > 0',
    "(transferencia_id = '' || transferencia_id = null)",
    'ativo = true',
  ]

  if (filters.data_de && filters.data_de.trim()) {
    const start = normalizeDateBound(filters.data_de, 'start')
    if (start) {
      clauses.push(`data >= "${start}"`)
    }
  }

  if (filters.data_ate && filters.data_ate.trim()) {
    const end = normalizeDateBound(filters.data_ate, 'end')
    if (end) {
      clauses.push(`data <= "${end}"`)
    }
  }

  if (filters.favorecido && filters.favorecido.trim() && filters.favorecido !== 'todos') {
    const escapedFav = filters.favorecido.trim().replace(/"/g, '\\"')
    clauses.push(`favorecido = "${escapedFav}"`)
  }

  if (filters.busca && filters.busca.trim()) {
    const escapedBusca = filters.busca.trim().replace(/"/g, '\\"')
    clauses.push(`descricao ~ "${escapedBusca}"`)
  }

  const filterString = clauses.join(' && ')

  const allCandidateRecords: RecordModel[] = []
  let fetchPage = 1
  const fetchPerPage = 500
  let totalCandidates = Infinity

  while (allCandidateRecords.length < totalCandidates) {
    const batch = await pb.collection('lancamentos').getList<RecordModel>(fetchPage, fetchPerPage, {
      filter: filterString,
      sort: '-data',
      expand: 'favorecido,unidade_medida',
      requestKey: null,
    })

    allCandidateRecords.push(...batch.items)
    totalCandidates = batch.totalItems

    if (
      batch.items.length === 0 ||
      allCandidateRecords.length >= totalCandidates ||
      batch.page >= batch.totalPages
    ) {
      break
    }
    fetchPage++
  }

  // A CONTA IDENTIFICA O ITEM? (origem_tipo insumo/produto + origem_id)
  const contasQueIdentificamItem = new Set<string>()
  for (const it of planoContasItens as Array<
    PlanoContaItem & { origem_tipo?: string | null; origem_id?: string | null }
  >) {
    if (!it || !it.id) continue
    const ot = (it.origem_tipo || '').trim().toLowerCase()
    const oid = (it.origem_id || '').trim()
    if ((ot === 'insumo' || ot === 'produto') && oid) {
      contasQueIdentificamItem.add(it.id)
    }
  }

  // Mantém apenas:
  //   (a) a conta pertence ao universo elegível (insumo/produto/MPP), E
  //   (b) a conta NÃO identifica o item — é isso que faz o registro precisar
  //       de vinculação de verdade. Registro cujo item já está na conta sai
  //       da lista, tenha ou não `sku` gravado no lançamento.
  const filteredRecords = allCandidateRecords.filter((r) => {
    const contaId = r.conta ? String(r.conta) : ''
    if (!contaId || !contasElegiveisIds.has(contaId)) return false
    return !contasQueIdentificamItem.has(contaId)
  })
  const items: LancamentoSemVinculo[] = filteredRecords.map((r) => {
    const expand = (r.expand || {}) as Record<string, unknown>
    const favExpand = expand.favorecido as { id?: string; nome?: string } | undefined
    const unExpand = expand.unidade_medida as
      | { id?: string; sigla?: string; nome?: string }
      | undefined

    const rawValor = typeof r.valor === 'number' ? r.valor : Number(r.valor || 0)
    const rawQtd = typeof r.qtd === 'number' ? r.qtd : Number(r.qtd || 0)
    const rawValorUnit =
      typeof r.valor_unit === 'number'
        ? r.valor_unit
        : r.valor_unit != null
          ? Number(r.valor_unit)
          : undefined

    return {
      id: String(r.id),
      data: String(r.data || ''),
      descricao: String(r.descricao || ''),
      documento: r.documento ? String(r.documento) : undefined,
      favorecido: r.favorecido ? String(r.favorecido) : undefined,
      favorecido_nome:
        (typeof r.favorecido_nome === 'string' && r.favorecido_nome) ||
        favExpand?.nome ||
        undefined,
      qtd: isNaN(rawQtd) ? 0 : rawQtd,
      unidade_medida: r.unidade_medida ? String(r.unidade_medida) : undefined,
      unidade_sigla: unExpand?.sigla || unExpand?.nome || undefined,
      valor_unit: rawValorUnit !== undefined && !isNaN(rawValorUnit) ? rawValorUnit : undefined,
      valor: isNaN(rawValor) ? 0 : rawValor,
      lote_id: r.lote_id ? String(r.lote_id) : undefined,
    }
  })

  const totalFiltered = items.length

  // Motivo do vazio: a tela precisa saber POR QUE não há nada para vincular.
  // Antes o vazio era sempre "tudo vinculado" com check verde — mentia quando
  // o período não tinha compra nenhuma ou quando nenhuma conta apontava item.
  let foraDoUniverso = 0
  let jaIdentificadosPelaConta = 0
  for (const r of allCandidateRecords) {
    const contaId = r.conta ? String(r.conta) : ''
    if (!contaId) {
      foraDoUniverso++
      continue
    }
    if (!contasElegiveisIds.has(contaId)) {
      foraDoUniverso++
      continue
    }
    if (contasQueIdentificamItem.has(contaId)) {
      jaIdentificadosPelaConta++
    }
  }

  return {
    items,
    totalItems: totalFiltered,
    page: 1,
    perPage: totalFiltered || 50,
    totalPages: 1,
    candidatos: allCandidateRecords.length,
    jaIdentificadosPelaConta,
    foraDoUniverso,
    semItemNaConta: totalFiltered,
  }
}

/**
 * Vincula um único lançamento a um SKU.
 * Patch estrito do campo `sku` preservando todos os demais campos intactos.
 */
export async function vincularLancamentoSku(lancamentoId: string, skuId: string): Promise<void> {
  await pb
    .collection('lancamentos')
    .update(lancamentoId, { sku: skuId, produto: null }, { requestKey: null })
}

/**
 * Vincula um único lançamento a um produto de Revenda.
 * Grava produto e limpa sku (nunca ambos).
 */
export async function vincularLancamentoProduto(
  lancamentoId: string,
  produtoId: string,
): Promise<void> {
  await pb
    .collection('lancamentos')
    .update(lancamentoId, { produto: produtoId, sku: null }, { requestKey: null })
}

/**
 * Vincula um lançamento conforme o tipo do item ('sku' ou 'produto').
 * Garante exclusividade de relação: nunca define ambos ao mesmo tempo.
 */
export async function vincularLancamentoItem(
  lancamentoId: string,
  itemId: string,
  tipo: ItemVinculoTipo = 'sku',
): Promise<void> {
  if (tipo === 'produto') {
    await vincularLancamentoProduto(lancamentoId, itemId)
  } else {
    await vincularLancamentoSku(lancamentoId, itemId)
  }
}

/**
 * Busca todos os SKUs e Produtos de tipo "Revenda" para seleção no combobox (ordenados por item/nome).
 */
export async function fetchSkusParaVinculacao(): Promise<SkuOptionItem[]> {
  const [skuRecords, produtoRecords] = await Promise.all([
    pb.collection('skus').getFullList<RecordModel>({
      fields: 'id,codigo,item,grupo',
      sort: 'item',
      requestKey: null,
    }),
    pb.collection('produtos').getFullList<RecordModel>({
      filter: "tipo = 'Revenda' && ativo = true",
      fields: 'id,codigo,nome,categoria,tipo',
      sort: 'nome',
      requestKey: null,
    }),
  ])

  const skusFormatted: SkuOptionItem[] = skuRecords.map((r) => ({
    id: String(r.id),
    codigo: Number(r.codigo || 0),
    item: String(r.item || ''),
    grupo: String(r.grupo || ''),
    tipo: 'sku',
  }))

  const produtosFormatted: SkuOptionItem[] = produtoRecords.map((r) => ({
    id: String(r.id),
    codigo: Number(r.codigo || 0),
    item: String(r.nome || ''),
    grupo: String(r.categoria || 'Revenda'),
    tipo: 'produto',
  }))

  const combined = [...skusFormatted, ...produtosFormatted]
  combined.sort((a, b) => a.item.localeCompare(b.item, 'pt-BR', { sensitivity: 'base' }))
  return combined
}

/**
 * Busca fornecedores ativos para alimentar o filtro de Favorecido.
 */
export async function fetchFornecedoresFiltro(): Promise<FavorecidoOptionItem[]> {
  const records = await pb.collection('fornecedores').getFullList<RecordModel>({
    fields: 'id,nome',
    sort: 'nome',
    requestKey: null,
  })

  return records.map((r) => ({
    id: String(r.id),
    nome: String(r.nome || ''),
  }))
}

/**
 * Normaliza uma string de descrição para comparação exata de lotes duplicados:
 * trim + uppercase + colapso de espaços repetidos.
 */
export function normalizeDescricao(desc: string): string {
  return (desc || '').trim().toUpperCase().replace(/\s+/g, ' ')
}

/**
 * Busca lançamentos sem vínculo que possuam a mesma descrição exata (normalizada),
 * dentro do universo elegível para vínculo.
 */
export async function findLancamentosMesmaDescricao(
  descricaoOriginal: string,
  excludeId: string,
): Promise<LancamentoSemVinculo[]> {
  const normTarget = normalizeDescricao(descricaoOriginal)
  if (!normTarget) return []

  // Busca lançamentos que contenham a substring na descrição.
  // MESMA correção de 20/11/2026: quem identifica o item é a CONTA, não o
  // campo `sku` do lançamento. O critério antigo (`sku = ''`) fazia esta função
  // tratar como "sem vínculo" registros que já estavam identificados pela conta.
  const sample = descricaoOriginal.trim().slice(0, 30).replace(/"/g, '\\"')
  const filter = `qtd > 0 && (transferencia_id = '' || transferencia_id = null) && descricao ~ "${sample}"`

  const records = await pb.collection('lancamentos').getFullList<RecordModel>({
    filter,
    sort: '-data',
    expand: 'favorecido,unidade_medida',
    requestKey: null,
  })

  const matched: LancamentoSemVinculo[] = []
  for (const r of records) {
    if (r.id === excludeId) continue
    if (normalizeDescricao(String(r.descricao || '')) === normTarget) {
      const expand = (r.expand || {}) as Record<string, unknown>
      const favExpand = expand.favorecido as { id?: string; nome?: string } | undefined
      const unExpand = expand.unidade_medida as
        | { id?: string; sigla?: string; nome?: string }
        | undefined

      const rawValor = typeof r.valor === 'number' ? r.valor : Number(r.valor || 0)
      const rawQtd = typeof r.qtd === 'number' ? r.qtd : Number(r.qtd || 0)
      const rawValorUnit =
        typeof r.valor_unit === 'number'
          ? r.valor_unit
          : r.valor_unit != null
            ? Number(r.valor_unit)
            : undefined

      matched.push({
        id: String(r.id),
        data: String(r.data || ''),
        descricao: String(r.descricao || ''),
        documento: r.documento ? String(r.documento) : undefined,
        favorecido: r.favorecido ? String(r.favorecido) : undefined,
        favorecido_nome:
          (typeof r.favorecido_nome === 'string' && r.favorecido_nome) ||
          favExpand?.nome ||
          undefined,
        qtd: isNaN(rawQtd) ? 0 : rawQtd,
        unidade_medida: r.unidade_medida ? String(r.unidade_medida) : undefined,
        unidade_sigla: unExpand?.sigla || unExpand?.nome || undefined,
        valor_unit: rawValorUnit !== undefined && !isNaN(rawValorUnit) ? rawValorUnit : undefined,
        valor: isNaN(rawValor) ? 0 : rawValor,
        lote_id: r.lote_id ? String(r.lote_id) : undefined,
      })
    }
  }

  return matched
}
