import pb from '@/lib/pocketbase/client'
import { buildPlanoContaCaminho } from '@/services/compromissos'
import type { PlanoContaItem } from '@/types/compromissos'
import type { PlanoContasItem } from '@/types/plano-contas'

export interface ItemVinculadoDetalhe {
  tipo: 'sku' | 'produto'
  id: string
  codigo: number
  nome: string
  ativo: boolean
  estoque_atual: number
  conta_estoque?: boolean
}

export interface DescendenteReativacao {
  id: string
  codigo: number
  nome: string
  nivel: number
}

export interface PlanoContaDetalheReativacao {
  conta: PlanoContasItem
  codigo: number
  nome: string
  contaPaiCodigo: number | null
  contaPaiNome: string | null
  caminhoCompleto: string
  descendentes: DescendenteReativacao[]
  itemVinculado: ItemVinculadoDetalhe | null
  itemAtivoComContaInativa: boolean
}

export async function fetchDetalhesParaReativacao(
  item: PlanoContasItem,
): Promise<PlanoContaDetalheReativacao> {
  // 1. Busca todas as contas (incluindo inativas e ativas) para resolver o caminho completo com precisão
  const allRecords = await pb.collection('plano_contas_itens').getFullList<PlanoContasItem>({
    sort: 'chave_contabil,nivel,ordem',
    requestKey: null,
  })

  // Converte para PlanoContaItem para usar o helper canônico buildPlanoContaCaminho
  const compromissosItems: PlanoContaItem[] = allRecords.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    nome: r.nome,
    nivel: r.nivel,
    tipo: r.tipo,
    natureza: r.natureza,
    grupo: r.grupo,
    chave_contabil: r.chave_contabil,
    chave_nome: r.chave_nome,
    conta_pai: r.conta_pai,
    conta_pai_codigo: r.conta_pai_codigo,
    conta_pai_nome: r.conta_pai_nome,
    ordem: r.ordem,
    ativo: r.ativo,
    habilita_compromissos: Boolean(r.habilita_compromissos),
  }))

  const caminho = buildPlanoContaCaminho(compromissosItems, item.id) || item.nome

  // 2. Calcula descendentes inativos que serão reativados junto (cascata)
  const descendentes: DescendenteReativacao[] = []
  const queue = [item.id]
  const visited = new Set<string>([item.id])

  while (queue.length > 0) {
    const parentId = queue.shift()!
    const directChildren = allRecords.filter((r) => r.conta_pai === parentId)
    for (const child of directChildren) {
      if (!visited.has(child.id)) {
        visited.add(child.id)
        descendentes.push({
          id: child.id,
          codigo: child.codigo,
          nome: child.nome,
          nivel: child.nivel,
        })
        queue.push(child.id)
      }
    }
  }

  // 3. Busca o item vinculado (sku ou produto) via espelho da conta (origem_tipo / origem_id)
  // ou relacionamento reverso (skus.conta_estoque / skus.plano_conta_pai / produtos.plano_conta_pai)
  let itemVinculado: ItemVinculadoDetalhe | null = null

  const origemTipo = item.origem_tipo
  const origemId = item.origem_id

  if (origemId) {
    if (origemTipo === 'insumo') {
      try {
        const skuRec = await pb.collection('skus').getOne<{
          id: string
          codigo: number
          item: string
          ativo: boolean
          estoque_atual: number
          conta_estoque?: boolean
        }>(origemId, { requestKey: null })
        if (skuRec) {
          itemVinculado = {
            tipo: 'sku',
            id: skuRec.id,
            codigo: skuRec.codigo,
            nome: skuRec.item,
            ativo: Boolean(skuRec.ativo),
            estoque_atual: Number(skuRec.estoque_atual ?? 0),
            conta_estoque: Boolean(skuRec.conta_estoque),
          }
        }
      } catch {
        /* intentionally ignored */
      }
    } else if (origemTipo === 'produto') {
      try {
        const prodRec = await pb.collection('produtos').getOne<{
          id: string
          codigo: number
          nome: string
          ativo: boolean
          estoque_atual: number
          conta_estoque?: boolean
        }>(origemId, { requestKey: null })
        if (prodRec) {
          itemVinculado = {
            tipo: 'produto',
            id: prodRec.id,
            codigo: prodRec.codigo,
            nome: prodRec.nome,
            ativo: Boolean(prodRec.ativo),
            estoque_atual: Number(prodRec.estoque_atual ?? 0),
            conta_estoque: Boolean(prodRec.conta_estoque),
          }
        }
      } catch {
        /* intentionally ignored */
      }
    }
  }

  // Fallback reverso caso origem_id esteja em branco mas exista sku ou produto vinculado
  if (!itemVinculado) {
    try {
      const skus = await pb.collection('skus').getList<{
        id: string
        codigo: number
        item: string
        ativo: boolean
        estoque_atual: number
        conta_estoque?: boolean
      }>(1, 1, {
        filter: `codigo = ${item.codigo} || plano_conta_pai = "${item.id}"`,
        requestKey: null,
      })
      if (skus.items.length > 0) {
        const s = skus.items[0]
        itemVinculado = {
          tipo: 'sku',
          id: s.id,
          codigo: s.codigo,
          nome: s.item,
          ativo: Boolean(s.ativo),
          estoque_atual: Number(s.estoque_atual ?? 0),
          conta_estoque: Boolean(s.conta_estoque),
        }
      }
    } catch {
      /* intentionally ignored */
    }
  }

  if (!itemVinculado) {
    try {
      const prods = await pb.collection('produtos').getList<{
        id: string
        codigo: number
        nome: string
        ativo: boolean
        estoque_atual: number
        conta_estoque?: boolean
      }>(1, 1, {
        filter: `codigo = ${item.codigo} || plano_conta_pai = "${item.id}"`,
        requestKey: null,
      })
      if (prods.items.length > 0) {
        const p = prods.items[0]
        itemVinculado = {
          tipo: 'produto',
          id: p.id,
          codigo: p.codigo,
          nome: p.nome,
          ativo: Boolean(p.ativo),
          estoque_atual: Number(p.estoque_atual ?? 0),
          conta_estoque: Boolean(p.conta_estoque),
        }
      }
    } catch {
      /* intentionally ignored */
    }
  }

  // Condição para o aviso âmbar:
  // "When the linked item is the only reason the account existed and the item is active while the account is inactive,
  // show an amber warning with the text Este item está ativo mas a conta estava inativa. Ao reativar, o item volta a receber compras e movimentos."
  const itemAtivoComContaInativa = Boolean(
    itemVinculado && itemVinculado.ativo === true && item.ativo === false,
  )

  return {
    conta: item,
    codigo: item.codigo,
    nome: item.nome,
    contaPaiCodigo: item.conta_pai_codigo ?? null,
    contaPaiNome: item.conta_pai_nome ?? null,
    caminhoCompleto: caminho,
    descendentes,
    itemVinculado,
    itemAtivoComContaInativa,
  }
}

export async function fetchCaminhoEContaPai(item: PlanoContasItem): Promise<{
  caminhoCompleto: string
  contaPaiCodigo: number | null
  contaPaiNome: string | null
}> {
  const allRecords = await pb.collection('plano_contas_itens').getFullList<PlanoContasItem>({
    sort: 'chave_contabil,nivel,ordem',
    requestKey: null,
  })

  const compromissosItems: PlanoContaItem[] = allRecords.map((r) => ({
    id: r.id,
    codigo: r.codigo,
    nome: r.nome,
    nivel: r.nivel,
    tipo: r.tipo,
    natureza: r.natureza,
    grupo: r.grupo,
    chave_contabil: r.chave_contabil,
    chave_nome: r.chave_nome,
    conta_pai: r.conta_pai,
    conta_pai_codigo: r.conta_pai_codigo,
    conta_pai_nome: r.conta_pai_nome,
    ordem: r.ordem,
    ativo: r.ativo,
    habilita_compromissos: Boolean(r.habilita_compromissos),
  }))

  const caminho = buildPlanoContaCaminho(compromissosItems, item.id) || item.nome

  return {
    caminhoCompleto: caminho,
    contaPaiCodigo: item.conta_pai_codigo ?? null,
    contaPaiNome: item.conta_pai_nome ?? null,
  }
}
