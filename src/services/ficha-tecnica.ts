import pb from '@/lib/pocketbase/client'
import type {
  ProdutoInsumo,
  ProdutoInsumoCreateInput,
  ProdutoInsumoUpdateInput,
  SkuSelectorItem,
  ProdutoComponenteSelectorItem,
} from '@/types/ficha-tecnica'
import type { Produto } from '@/types/produtos'

const COLLECTION_INSUMOS = 'produto_insumos'
const COLLECTION_PRODUTOS = 'produtos'
const COLLECTION_SKUS = 'skus'

/**
 * Unidade que chega como ID de registro (relacao nao expandida) NAO e unidade:
 * `produtos.unidade_compra` e uma relacao para `unidades_medida`. Gravar o ID no
 * campo de texto `produto_insumos.unidade` fazia a coluna QTD exibir
 * "0,110di1k4xibsq4x2wc" na ficha (Fabio, 05/12/2026).
 */
const ID_DE_REGISTRO = /^[a-z0-9]{15}$/

function unidadeSegura(valor: string | null | undefined): string | null {
  if (!valor) return null
  const limpo = String(valor).trim()
  if (!limpo || ID_DE_REGISTRO.test(limpo)) return null
  return limpo
}

/**
 * TRES REGRAS, TODAS DO FABIO (08/12/2026)
 *
 * 1) "Catalogo unico (Tronco com seus galhos). A filial e filtro, ou seja, os
 *    itens estao disponiveis conforme as filiais que constam no cadastro do item."
 *
 *    -> o seletor filtra por `filiais` (lista de disponibilidade), NUNCA por
 *       `filial_id` (filial do cadastro, legado, congelada na criacao).
 *
 * 2) Um produto de ficha pode estar DISPONIVEL EM VARIAS filiais. Por isso o
 *    seletor aceita item disponivel em QUALQUER uma das filiais do produto pai,
 *    e nao so na primeira. Ex.: o "Molho para Pizza" tem filiais
 *    [SD, Spazio, Matriz, BSide] e usa "Alho" e "Oregano", que estao em
 *    [SD, Spazio] — sem a uniao, esses insumos sumiam do seletor e as 20 fichas
 *    de pizza apareciam com componente faltando (medido: 119 de 186 componentes
 *    ficavam invisiveis).
 *
 * 3) "Itens de Venda nao podem fazer parte de FT, apenas insumos e produtos
 *    intermediarios (preparados sem venda)."
 *
 *    -> o seletor de PREPARADOS so aceita produto cuja conta pai no Plano
 *       Gerencial e MPP (Materia-Prima Processada).
 *
 * POR QUE MPP, E NAO "NAO VENDIDO"
 *
 * - `destinado_venda` esta errado na base: 137 preparados de cardapio estao com
 *   true, e os intermediarios reais (Base Pizza, Molho para Pizza, Kit Pizza
 *   Grande) tambem estao com true. Nao serve de filtro.
 * - "nao aparece em vendas_itens" deixaria passar 96 itens de cardapio que ainda
 *   nao venderam (as pizzas individuais, por exemplo).
 * - A conta MPP e a estrutura que o PROPRIO Fabio montou no Plano: o Frango
 *   Artesanal (3013627) nasceu sob `3013600 MPP PROCESSADOS`. Ela separa os 25
 *   intermediarios dos 253 itens de cardapio, e nenhum dos 6 componentes de
 *   produto que ja existem fica de fora.
 *
 * 4) A REGUA COMPLETA (Fabio, 08/12/2026): conta e MPP **OU** `participa_ft`.
 *
 *    O item de venda continua fora por PADRAO — nenhuma das 131 contas de venda
 *    e MPP nem esta marcada. Mas a segunda porta existe para o COMBO: no dia em
 *    que um item de venda compoe outro, o operador marca `participa_ft` na conta
 *    e ele aparece. Ver o bloco REGUA DE NATUREZA mais abaixo.
 *
 * `filial_id` continua existindo nas duas colecoes como "filial do cadastro"
 * (legado). Ninguem mais filtra por ele aqui.
 */

/** Lista de filiais de um produto: usa `filiais`; cai para `filial_id` se vazio. */
function filiaisDoProduto(filiais?: string[] | null, filialId?: string | null): string[] {
  const lista = Array.isArray(filiais) ? filiais.filter((f) => !!f) : []
  if (lista.length > 0) return lista
  const so = (filialId || '').trim()
  return so ? [so] : []
}

/**
 * Monta o filtro de disponibilidade: `ativo = true` e item disponivel em
 * QUALQUER uma das filiais informadas.
 *
 * `filiais ?~ "<id>"` casa quando o id esta na lista de disponibilidade do item.
 * Sem filial informada, nao filtra: listar tudo e melhor do que listar nada
 * (um seletor vazio nao deixa montar a ficha).
 */
function filtroDisponibilidade(filiais: string[]): string {
  const base = 'ativo = true'
  const ids = filiais.map((f) => String(f).trim()).filter((f) => !!f)
  if (ids.length === 0) return base
  const ou = ids.map((f) => `filiais ?~ "${f.replace(/"/g, '\\"')}"`).join(' || ')
  return `${base} && (${ou})`
}

/**
 * INSUMO: A FILIAL VEM DO "FILIAL DE DESTINO" (Fabio, 17/12/2026)
 *
 * O seletor de insumos filtrava por `skus.filiais`, um campo que NENHUMA tela de
 * insumo mostra ou edita (herança de importação). O operador configura o "Filial de
 * destino" (`skus.destino`, JSON com ids de filial) e o insumo seguia invisível:
 * Tomilho e Mel, criados em 16/12, nao apareciam em ficha nenhuma; so 84 de 368
 * insumos ativos tinham os dois campos iguais. Decisao do Fabio (opcao A): o insumo
 * vale pelo `destino`; a migracao 1733000059 somou ao destino as filiais do campo
 * escondido (nada sumiu de ficha), e o hook skus_filiais_do_destino mantem
 * `filiais` = `destino` dali em diante. Produtos continuam por `filiais` (esse
 * campo aparece e e editado no cadastro de produto).
 */
function filtroDisponibilidadeInsumo(filiais: string[]): string {
  const base = 'ativo = true'
  const ids = filiais.map((f) => String(f).trim()).filter((f) => !!f)
  if (ids.length === 0) return base
  const ou = ids.map((f) => `destino ~ "${f.replace(/"/g, '\\"')}"`).join(' || ')
  return `${base} && (${ou})`
}

/**
 * REGUA DE NATUREZA DO COMPONENTE (Fabio, 08/12/2026)
 *
 * "regua (conta e MPP) OU (participa_ft = true)"
 *
 * Um item pode compor ficha quando:
 *   (a) a conta dele no Plano Gerencial e MPP (Materia-Prima Processada), ou
 *   (b) participa_ft = true — a excecao explicita do operador (combo).
 *
 * POR QUE AS DUAS PORTAS: o MPP e a estrutura que o proprio Fabio montou no
 * Plano e cobre os intermediarios (Base Pizza, Molho, Marinada...). O
 * `participa_ft` e a valvula de escape para o caso que a arvore nao preve —
 * e e o unico caminho para o COMBO, um item de venda que passa a compor.
 *
 * O BURACO QUE ESTA REGUA FECHA (medido em 08/12/2026):
 * o picker de INSUMOS nao tinha filtro de natureza NENHUM — listava os 366
 * SKUs ativos, inclusive vinho (42), cerveja (24), material de limpeza (25),
 * expediente (20) e agua/refrigerante (15). Com a regua: 219.
 *
 * ARMADILHA DO NIVEL (custou uma medicao errada):
 * SKU aponta `plano_conta_pai` para a N4 do item, e o MPP esta no nome da N3
 * (pai do pai). Produto ja aponta direto para a N3. Por isso cada colecao
 * consulta o nivel que lhe corresponde.
 */

/**
 * Insumo (SKU): conta do item e a N4, entao o MPP esta no pai dela.
 * `plano_conta_pai.nome ~ "MPP"` tambem entra porque UM SKU (3011406 Azeitona
 * Chilena) aponta direto para a N3 — a uniao cobre os dois formatos sem
 * depender de qual nivel o cadastro escolheu.
 */
const FILTRO_NATUREZA_INSUMO =
  '(plano_conta_pai.conta_pai.nome ~ "MPP" || plano_conta_pai.nome ~ "MPP" || plano_conta_pai.participa_ft = true)'

/**
 * Codigos das contas N4 marcadas `participa_ft = true` no Plano Gerencial.
 *
 * Por que por CODIGO e nao por relation: o vinculo produto <-> conta e pelo
 * codigo (regra R3 do Tronco — o codigo do item e o da conta), e o campo que
 * o operador marca vive na N4. O PocketBase nao junta por codigo, entao a
 * lista e resolvida numa consulta e virada em OR explicito.
 *
 * Hoje devolve 76 codigos, e 68 deles ja sao MPP — o OR so acrescenta o caso
 * fora da arvore (o combo).
 */
async function codigosComParticipaFt(): Promise<number[]> {
  try {
    const contas = await pb.collection('plano_contas_itens').getFullList<{ codigo: number }>({
      filter: 'ativo = true && nivel = 4 && participa_ft = true',
      fields: 'codigo',
      requestKey: null,
    })
    return contas.map((c) => Number(c.codigo)).filter((n) => Number.isFinite(n) && n > 0)
  } catch (err) {
    // Falhar aqui NAO pode derrubar o seletor: sem a lista, o picker volta a
    // ser MPP puro (o comportamento anterior a esta mudanca).
    console.error('[ficha-tecnica] participa_ft: falha ao listar contas', err)
    return []
  }
}

export const fichaTecnicaService = {
  /**
   * Busca o produto pai por ID com expansão completa
   */
  async getProdutoById(id: string): Promise<Produto> {
    return await pb.collection(COLLECTION_PRODUTOS).getOne<Produto>(id, {
      expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id,unidade_compra',
      requestKey: null,
    })
  },

  /**
   * Lista todos os insumos de um produto por produto_id,
   * ordenados por ordem asc e created asc.
   * Expande sku_id e produto_componente_id.
   */
  async listByProdutoId(produtoId: string): Promise<ProdutoInsumo[]> {
    const escapedProdutoId = produtoId.replace(/'/g, "\\'")
    return await pb.collection(COLLECTION_INSUMOS).getFullList<ProdutoInsumo>({
      filter: `produto_id = '${escapedProdutoId}'`,
      sort: '+ordem,+created',
      expand: 'sku_id,produto_componente_id',
      requestKey: null,
    })
  },

  /**
   * Busca um registro de produto_insumos por ID com expansões
   */
  async getInsumoById(id: string): Promise<ProdutoInsumo> {
    return await pb.collection(COLLECTION_INSUMOS).getOne<ProdutoInsumo>(id, {
      expand: 'sku_id,produto_componente_id',
      requestKey: null,
    })
  },

  /**
   * SKUs disponiveis nas filiais do produto, para o seletor de INSUMOS.
   *
   * REGUA DE NATUREZA (Fabio, 08/12/2026): so entra o insumo cuja conta e MPP
   * ou que esteja marcado `participa_ft = true`. Antes desta mudanca o seletor
   * listava TODOS os 366 SKUs ativos — vinho, cerveja, material de limpeza e
   * expediente apareciam como candidatos a ingrediente de pizza.
   */
  async listSkusByFilial(
    filialId?: string | null,
    filiais?: string[] | null,
  ): Promise<SkuSelectorItem[]> {
    return await pb.collection(COLLECTION_SKUS).getFullList<SkuSelectorItem>({
      filter: `${filtroDisponibilidadeInsumo(filiaisDoProduto(filiais, filialId))} && ${FILTRO_NATUREZA_INSUMO}`,
      sort: 'codigo',
      requestKey: null,
    })
  },

  /**
   * Produtos INTERMEDIARIOS disponiveis nas filiais do produto, para o seletor
   * de PREPARADOS. Exclui o proprio produto (um item nao e componente de si).
   *
   * REGUA (Fabio, 08/12/2026): conta MPP  OU  `participa_ft = true`.
   * O primeiro picker e a arvore do Plano (Base Pizza, Molho, Kit Pizza Grande);
   * o segundo e a porta do COMBO — um item de venda marcado a mao pelo operador.
   *
   * O `participa_ft` do produto vive na conta N4 de MESMO CODIGO (o vinculo
   * produto <-> conta e por codigo, regra R3 do Tronco), por isso a lista de
   * codigos vem de `codigosComParticipaFt()` e entra como OR de codigo.
   */
  async listProdutosComponentesByFilial(
    filialId: string,
    excludeProdutoId: string,
    filiais?: string[] | null,
  ): Promise<ProdutoComponenteSelectorItem[]> {
    const escapedExclude = excludeProdutoId.replace(/'/g, "\\'")

    // PocketBase: `~` e "contem", NAO expressao regular. Testado em 08/12:
    // `codigo ~ "^(3013604|3013605)$"` devolveu 0. Por isso o OR e explicito,
    // em lotes de 40 (o PocketBase recusa filtros muito longos).
    const base = `${filtroDisponibilidade(filiaisDoProduto(filiais, filialId))} && plano_conta_pai.nome ~ "MPP" && id != '${escapedExclude}'`

    const mpp = await pb
      .collection(COLLECTION_PRODUTOS)
      .getFullList<ProdutoComponenteSelectorItem>({
        filter: base,
        sort: 'codigo',
        requestKey: null,
      })

    const codigos = await codigosComParticipaFt()
    // Os que ja vieram por MPP nao precisam ser buscados de novo.
    const jaVieram = new Set(mpp.map((p) => Number(p.codigo)))
    const faltantes = codigos.filter((c) => !jaVieram.has(c))

    const extras: ProdutoComponenteSelectorItem[] = []
    const LOTE = 40
    for (let i = 0; i < faltantes.length; i += LOTE) {
      const lote = faltantes.slice(i, i + LOTE)
      const ou = lote.map((c) => `codigo = ${c}`).join(' || ')
      try {
        const itens = await pb
          .collection(COLLECTION_PRODUTOS)
          .getFullList<ProdutoComponenteSelectorItem>({
            filter: `${filtroDisponibilidade(filiaisDoProduto(filiais, filialId))} && (${ou}) && id != '${escapedExclude}'`,
            sort: 'codigo',
            requestKey: null,
          })
        extras.push(...itens)
      } catch (err) {
        // Lote com erro nao derruba o seletor: perde-se a excecao daquele lote,
        // mantendo a arvore MPP (comportamento anterior a esta mudanca).
        console.error('[ficha-tecnica] participa_ft: falha no lote', lote, err)
      }
    }

    const porId = new Map<string, ProdutoComponenteSelectorItem>()
    for (const p of [...mpp, ...extras]) porId.set(p.id, p)
    return [...porId.values()].sort((a, b) => Number(a.codigo) - Number(b.codigo))
  },

  /**
   * Cria um item na ficha técnica
   */
  async create(data: ProdutoInsumoCreateInput): Promise<ProdutoInsumo> {
    const payload: Record<string, any> = {
      produto_id: data.produto_id,
      item_tipo: data.item_tipo,
      quantidade: data.quantidade,
      unidade: unidadeSegura(data.unidade),
      ordem:
        data.ordem !== undefined && data.ordem !== null && !isNaN(Number(data.ordem))
          ? Number(data.ordem)
          : null,
      observacao: data.observacao?.trim() || null,
    }

    if (data.item_tipo === 'sku') {
      payload.sku_id = data.sku_id || null
      payload.produto_componente_id = null
    } else {
      payload.produto_componente_id = data.produto_componente_id || null
      payload.sku_id = null
    }

    return await pb.collection(COLLECTION_INSUMOS).create<ProdutoInsumo>(payload, {
      expand: 'sku_id,produto_componente_id',
      requestKey: null,
    })
  },

  /**
   * Atualiza quantidade, unidade, ordem, observacao de um item da ficha técnica
   */
  async update(id: string, data: ProdutoInsumoUpdateInput): Promise<ProdutoInsumo> {
    const payload: Record<string, any> = {
      quantidade: data.quantidade,
      unidade: data.unidade !== undefined ? unidadeSegura(data.unidade) : undefined,
      ordem:
        data.ordem !== undefined
          ? data.ordem !== null && !isNaN(Number(data.ordem))
            ? Number(data.ordem)
            : null
          : undefined,
      observacao: data.observacao !== undefined ? data.observacao?.trim() || null : undefined,
    }

    // Remove campos undefined
    Object.keys(payload).forEach((key) => {
      if (payload[key] === undefined) {
        delete payload[key]
      }
    })

    return await pb.collection(COLLECTION_INSUMOS).update<ProdutoInsumo>(id, payload, {
      expand: 'sku_id,produto_componente_id',
      requestKey: null,
    })
  },

  /**
   * Remove um item da ficha técnica
   */
  async delete(id: string): Promise<boolean> {
    return await pb.collection(COLLECTION_INSUMOS).delete(id)
  },

  /**
   * Busca insumos de ficha técnica para uma lista de produtos em lote,
   * com expansão de sku_id e produto_componente_id.
   * Se produtoIds for vazio, retorna lista vazia.
   */
  async listByProdutoIds(produtoIds: string[]): Promise<ProdutoInsumo[]> {
    if (!produtoIds || produtoIds.length === 0) return []

    // Limitar em batches se necessário (PocketBase aceita filtros com múltiplos ||)
    const BATCH_SIZE = 100
    const results: ProdutoInsumo[] = []

    for (let i = 0; i < produtoIds.length; i += BATCH_SIZE) {
      const chunk = produtoIds.slice(i, i + BATCH_SIZE)
      const filter = chunk.map((id) => `produto_id = '${id.replace(/'/g, "\\'")}'`).join(' || ')

      const items = await pb.collection(COLLECTION_INSUMOS).getFullList<ProdutoInsumo>({
        filter,
        sort: '+ordem,+created',
        expand: 'sku_id,produto_componente_id',
        requestKey: null,
      })
      results.push(...items)
    }

    return results
  },

  /**
   * Busca todas as fichas técnicas ativas do sistema com expansão de sku_id e produto_componente_id.
   * Útil para mapear custos de fichas em lote na listagem geral.
   */
  async listAllComComponentes(): Promise<ProdutoInsumo[]> {
    return await pb.collection(COLLECTION_INSUMOS).getFullList<ProdutoInsumo>({
      sort: '+produto_id,+ordem,+created',
      expand: 'sku_id,produto_componente_id',
      requestKey: null,
    })
  },
}
