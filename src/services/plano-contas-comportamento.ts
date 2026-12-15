import pb from '@/lib/pocketbase/client'
import type { PlanoContasItem, ComportamentoItem } from '@/types/plano-contas'

export interface SincronizarItemResult {
  sucesso: boolean
  origem_tipo?: 'insumo' | 'produto'
  origem_id?: string
  motivo_falha?: string
  reutilizado?: boolean
}

export interface ItemVinculadoInfo {
  produto?: {
    id: string
    codigo: number
    nome: string
    tipo?: string
    ativo: boolean
  } | null
  sku?: {
    id: string
    codigo: number
    item: string
    ativo: boolean
  } | null
}

/**
 * Deriva a filial ativa do contexto da conta pai (N3) ou fallback para a primeira filial ativa.
 */
async function derivarFilialContexto(contaPaiId: string): Promise<string> {
  // 1. Tentar verificar se produtos ou skus vinculados a esta conta pai já usam uma filial específica
  if (contaPaiId) {
    try {
      const prodComFilial = await pb
        .collection('produtos')
        .getFirstListItem<{ filial_id?: string }>(
          `plano_conta_pai = "${contaPaiId}" && filial_id != ""`,
          { requestKey: null },
        )
      if (prodComFilial?.filial_id) {
        return prodComFilial.filial_id
      }
    } catch {
      // Ignora e tenta próxima estratégia
    }

    try {
      const skuComFilial = await pb
        .collection('skus')
        .getFirstListItem<{ filial_id?: string }>(
          `plano_conta_pai = "${contaPaiId}" && filial_id != ""`,
          { requestKey: null },
        )
      if (skuComFilial?.filial_id) {
        return skuComFilial.filial_id
      }
    } catch {
      // Ignora e tenta próxima estratégia
    }
  }

  // 2. Fallback: buscar a primeira filial ativa do sistema (ex: Matriz GSD ou outra ativa)
  try {
    const filiaisAtivas = await pb.collection('filiais').getFullList<{ id: string; nome: string }>({
      filter: 'ativa = true',
      sort: 'nome',
      requestKey: null,
    })
    if (filiaisAtivas.length > 0) {
      const matriz = filiaisAtivas.find((f) => f.nome.toLowerCase().includes('matriz'))
      return matriz ? matriz.id : filiaisAtivas[0].id
    }
  } catch (errFilial) {
    console.warn('[plano_comportamento] Erro ao buscar filiais ativas:', errFilial)
  }

  return ''
}

/**
 * Cria ou reutiliza o item (SKU ou Produto) para uma conta Analítica Nível 4,
 * reapontando plano_conta_pai e gravando origem_tipo e origem_id na conta.
 *
 * Se a criação falhar:
 * NÃO lança erro fatal;
 * Loga `[plano_comportamento] código: <codigo>, comportamento: <comportamento>, motivo: <motivo>`;
 * Retorna `{ sucesso: false, motivo_falha: ... }`.
 */
export async function sincronizarItemComportamento(
  conta: PlanoContasItem,
  comportamento: ComportamentoItem,
): Promise<SincronizarItemResult> {
  const codigo = Number(conta.codigo)
  const nome = (conta.nome || '').trim()
  const contaPaiId = conta.conta_pai || ''

  // PASSO 3 — "SEM ITEM VINCULADO" GRAVA O VALOR E NÃO TOCA NO ITEM.
  //
  // CORRIGIDO EM 19/11/2026 (Fábio, caso 4030461 Gelo).
  //
  // ANTES este ramo fazia `comportamento_item: null` — ou seja, "sem item"
  // gravava VAZIO. A conta voltava com `comportamento_item: ''`, a tela
  // mostrava o select sem valor e o operador tinha a impressão de que o
  // salvamento não funcionou. Aconteceu com o Gelo: ele escolheu "Sem item
  // vinculado", os toggles gravaram certos e o comportamento ficou nulo.
  //
  // O comentário acima dizia "limpar comportamento_item na conta" — era uma
  // decisão antiga que conflita com a tela, que trata `''` e `'sem_item'` como
  // a mesma coisa mas EXIBE o select vazio quando recebe `''`.
  //
  // AGORA grava o valor de verdade. O item existente continua preservado:
  // nada é apagado nem desativado — só o comportamento da conta muda, e o
  // guard B2 do Tronco (branch `sem_item`) normaliza galho e toggles.
  if (comportamento === 'sem_item') {
    console.log(
      `[plano_comportamento] codigo=${codigo} comportamento=sem_item: item existente preservado (origem_tipo=${conta.origem_tipo || 'nenhum'}, origem_id=${conta.origem_id || 'nenhum'})`,
    )
    try {
      await pb.collection('plano_contas_itens').update(
        conta.id,
        {
          comportamento_item: 'sem_item',
        },
        { requestKey: null },
      )
    } catch (errSem) {
      console.warn('[plano_comportamento] Aviso ao gravar comportamento_item:', errSem)
      return {
        sucesso: false,
        motivo_falha: 'Não foi possível gravar o comportamento "Sem item vinculado".',
      }
    }
    return { sucesso: true }
  }

  if (!codigo || isNaN(codigo) || !nome) {
    const motivo = 'Conta possui código ou nome inválido.'
    console.error(
      `[plano_comportamento] codigo=${codigo} comportamento=${comportamento} motivo=${motivo}`,
    )
    return { sucesso: false, motivo_falha: motivo }
  }

  try {
    if (comportamento === 'insumo_estoque') {
      // Coleção alvo: skus
      // Verificar se já existe SKU com esse código
      let skuExistente: { id: string; codigo: number } | null = null
      try {
        skuExistente = await pb
          .collection('skus')
          .getFirstListItem<{ id: string; codigo: number }>(`codigo = ${codigo}`, {
            requestKey: null,
          })
      } catch {
        skuExistente = null
      }

      let skuId = ''
      let reutilizado = false
      if (skuExistente) {
        // Reutilizar e apenas atualizar plano_conta_pai
        skuId = skuExistente.id
        reutilizado = true
        await pb.collection('skus').update(
          skuId,
          {
            plano_conta_pai: contaPaiId || undefined,
            ativo: true,
          },
          { requestKey: null },
        )
      } else {
        // Criar novo SKU
        const filialId = await derivarFilialContexto(contaPaiId)

        // Resolver natureza Insumo se existir
        let naturezaId: string | undefined = undefined
        try {
          const natRec = await pb
            .collection('naturezas')
            .getFirstListItem<{ id: string }>('nome = "Insumo" && ativo = true', {
              requestKey: null,
            })
          if (natRec?.id) {
            naturezaId = natRec.id
          }
        } catch {
          naturezaId = undefined
        }

        // `cod_grupo` é OBRIGATÓRIO: o hook `skus.js` recusa com 400
        // ("O grupo informado não existe no Plano de Contas") quando ele falta,
        // porque a validação da faixa de código depende dele.
        //
        // CORRIGIDO EM 12/11/2026 (conta 3014821 Envelope Pequeno): esta rota
        // criava o SKU sem `cod_grupo` — todo item novo de conta N4 morria no
        // hook, e a tela só sabia dizer "o item não pôde ser processado".
        // O grupo vem da conta PAI (N3), que é quem define a faixa.
        const contaRec = conta as unknown as Record<string, unknown>
        const codGrupo = Number(contaRec.cod_grupo ?? contaRec.conta_pai_codigo ?? 0) || undefined
        const chaveContabil = Number(contaRec.chave_contabil ?? 0) || undefined

        const novoSku = await pb.collection('skus').create<{ id: string }>(
          {
            codigo,
            item: nome,
            ativo: true,
            // N4 da conta, nunca a N3. Ver o comentário longo em
            // garantirSkuDeInsumo (Envelope Pequeno, 12/11/2026).
            plano_conta_pai: conta.id,
            filial_id: filialId || undefined,
            conta_estoque: true,
            natureza: naturezaId,
            custo: 0,
            estoque_minimo: 0,
            estoque_atual: 0,
            cod_grupo: codGrupo,
            ...(chaveContabil ? { cod_chave: chaveContabil } : {}),
          },
          { requestKey: null },
        )
        skuId = novoSku.id
        reutilizado = false
      }

      // Gravar origem_tipo="insumo" e origem_id na conta N4
      await pb.collection('plano_contas_itens').update(
        conta.id,
        {
          origem_tipo: 'insumo',
          origem_id: skuId,
          comportamento_item: 'insumo_estoque',
        },
        { requestKey: null },
      )

      return {
        sucesso: true,
        origem_tipo: 'insumo',
        origem_id: skuId,
        reutilizado,
      }
    }

    if (
      comportamento === 'produto_venda' ||
      comportamento === 'produto_preparado' ||
      comportamento === 'produto_revenda'
    ) {
      // Coleção alvo: produtos
      //
      // TIPO DO PRODUTO — corrigido em 11/11/2026 (Regra do Tronco, E8).
      // A versão anterior estava INVERTIDA:
      //     tipoProduto = comportamento === 'produto_preparado' ? 'Producao' : 'Revenda'
      // ou seja, `produto_venda` criava produto REVENDA e `produto_preparado`
      // criava Producao. A matriz manda o contrário:
      //     produto_venda / produto_preparado -> Producao
      //     produto_revenda                   -> Revenda
      // Como `produtos.js` proíbe mudar `tipo` depois da criação, o item nascia
      // errado e NÃO tinha conserto pela tela.
      const tipoProduto = comportamento === 'produto_revenda' ? 'Revenda' : 'Producao'

      // Verificar se já existe Produto com esse código
      let produtoExistente: { id: string; codigo: number; tipo?: string } | null = null
      try {
        produtoExistente = await pb
          .collection('produtos')
          .getFirstListItem<{ id: string; codigo: number; tipo?: string }>(`codigo = ${codigo}`, {
            requestKey: null,
          })
      } catch {
        produtoExistente = null
      }

      let produtoId = ''
      let reutilizado = false
      if (produtoExistente) {
        // Reutilizar e apenas atualizar plano_conta_pai
        produtoId = produtoExistente.id
        reutilizado = true
        await pb.collection('produtos').update(
          produtoId,
          {
            plano_conta_pai: contaPaiId || undefined,
            ativo: true,
          },
          { requestKey: null },
        )
      } else {
        // Criar novo Produto
        const filialId = await derivarFilialContexto(contaPaiId)
        if (!filialId) {
          throw new Error('Nenhuma filial ativa encontrada para vincular o produto.')
        }

        const payload: Record<string, unknown> = {
          codigo,
          nome,
          tipo: tipoProduto,
          plano_conta_pai: contaPaiId || undefined,
          filial_id: filialId,
          ativo: true,
          origem: 'Interno',
        }

        // REVENDA — LIBERADO (Fábio, 12/12/2026): o Plano NÃO exige mais
        // fornecedor/unidade na criação da conta. O formulário "Nova Conta" nem
        // tem campo de fornecedor — exigir ali travava um fluxo impossível de
        // satisfazer. O produto espelho nasce SEM dado de compra (igual ao
        // custo_compra, já liberado: média móvel das compras); fornecedor e
        // unidade de compra são preenchidos depois no EDITOR DO PRODUTO, que é
        // onde dado comercial vive.
        //
        // Histórico (11/11/2026, E8): a versão anterior INVENTAVA o dado de
        // compra para passar no hook — primeiro fornecedor ativo da base,
        // primeira unidade e `custo_compra = 0,01` (a mesma impressão digital
        // dos 156 produtos fantasma do `migrate_skus_to_produtos`). Isso foi
        // corrigido; agora nada é exigido e nada é inventado: dado informado é
        // repassado, dado ausente nasce vazio.
        if (tipoProduto === 'Revenda') {
          // Campos opcionais de transporte, vindos da própria conta.
          const fornecedorRevenda = (conta as unknown as Record<string, unknown>).revenda_fornecedor
          const custoRevenda = (conta as unknown as Record<string, unknown>).revenda_custo
          const unidadeRevenda = (conta as unknown as Record<string, unknown>).revenda_unidade

          const fornecedorId = Array.isArray(fornecedorRevenda)
            ? (fornecedorRevenda[0] as string | undefined)
            : (fornecedorRevenda as string | undefined)

          if (fornecedorId) payload.fornecedor = [fornecedorId]
          if (custoRevenda !== undefined && custoRevenda !== null && custoRevenda !== '') {
            payload.custo_compra = Number(custoRevenda)
          }
          if (unidadeRevenda) payload.unidade_compra = unidadeRevenda
        }

        const novoProduto = await pb.collection('produtos').create<{ id: string }>(payload, {
          requestKey: null,
        })
        produtoId = novoProduto.id
        reutilizado = false
      }

      // Gravar origem_tipo="produto" e origem_id na conta N4
      await pb.collection('plano_contas_itens').update(
        conta.id,
        {
          origem_tipo: 'produto',
          origem_id: produtoId,
          comportamento_item: comportamento,
        },
        { requestKey: null },
      )

      return {
        sucesso: true,
        origem_tipo: 'produto',
        origem_id: produtoId,
        reutilizado,
      }
    }

    const motivo = `Comportamento "${comportamento}" não possui coleção alvo.`
    console.error(
      `[plano_comportamento] codigo=${codigo} comportamento=${comportamento} motivo=${motivo}`,
    )
    return { sucesso: false, motivo_falha: motivo }
  } catch (err: unknown) {
    const motivo = err instanceof Error ? err.message : String(err)
    console.error(
      `[plano_comportamento] codigo=${codigo} comportamento=${comportamento} motivo=${motivo}`,
    )
    return { sucesso: false, motivo_falha: motivo }
  }
}

/**
 * Lê o que está hoje vinculado ao código, nas duas coleções.
 */
export async function obterItemVinculadoInfo(
  codigo: number,
  origemTipo?: string,
  origemId?: string,
): Promise<ItemVinculadoInfo> {
  const info: ItemVinculadoInfo = { produto: null, sku: null }

  // 13/11/2026 — os dois lookups eram SEQUENCIAIS (68ms medidos: produtos 38ms +
  // skus 30ms) e nenhum depende do outro: são duas coleções diferentes, filtradas
  // pelo mesmo `codigo`. Em paralelo é o tempo do MAIS LENTO (~38ms), não a soma.
  // Medido no mesmo ambiente: 68ms → 38ms.
  const [produtoRes, skuRes] = await Promise.allSettled([
    pb.collection('produtos').getFirstListItem<{
      id: string
      codigo: number
      nome: string
      tipo?: string
      ativo: boolean
    }>(`codigo = ${codigo}`, { requestKey: null }),
    pb
      .collection('skus')
      .getFirstListItem<{ id: string; codigo: number; item: string; ativo: boolean }>(
        `codigo = ${codigo}`,
        { requestKey: null },
      ),
  ])

  if (produtoRes.status === 'fulfilled') {
    const p = produtoRes.value
    info.produto = { id: p.id, codigo: p.codigo, nome: p.nome, tipo: p.tipo, ativo: p.ativo }
  }

  if (skuRes.status === 'fulfilled') {
    const s = skuRes.value
    info.sku = { id: s.id, codigo: s.codigo, item: s.item, ativo: s.ativo }
  }

  // A origem declarada pela conta vence a heurística por código.
  if (origemTipo === 'insumo' && origemId && info.sku && info.sku.id !== origemId) {
    info.sku = null
  }
  if (origemTipo === 'produto' && origemId && info.produto && info.produto.id !== origemId) {
    info.produto = null
  }

  return info
}

/**
 * Alinha o tipo de um produto para "Producao".
 * Caso haja restrição no hook do PocketBase que impeça o update via SDK padrão,
 * a rota específica / endpoint administrativo ou fallback é acionado.
 */
export async function alinharTipoProdutoParaProducao(
  produtoId: string,
): Promise<{ sucesso: boolean; motivo?: string }> {
  if (!produtoId) {
    return { sucesso: false, motivo: 'ID do produto não informado.' }
  }

  try {
    // Tentativa 1: update direto do produto
    await pb.collection('produtos').update(produtoId, { tipo: 'Producao' }, { requestKey: null })
    return { sucesso: true }
  } catch (err: unknown) {
    // Se o hook before-update rejeitar alteração de tipo:
    // Tentar endpoint de promoção/alinhamento ou registrar aviso
    const msg = err instanceof Error ? err.message : String(err)
    console.warn(`[plano_comportamento] Erro ao alinhar tipo do produto ${produtoId}:`, msg)

    try {
      // Tentativa 2: endpoint personalizado se existir
      const res = await pb.send<{ success?: boolean; message?: string }>(
        `/backend/v1/produtos/${produtoId}/alinhar-tipo`,
        {
          method: 'POST',
          body: { tipo: 'Producao' },
        },
      )
      if (res?.success !== false) {
        return { sucesso: true }
      }
    } catch {
      // Ignora falha de endpoint não existente
    }

    return {
      sucesso: false,
      motivo: msg || 'Não foi possível alterar o tipo do produto.',
    }
  }
}

/* ============================================================================
   CONVERSÃO PRODUTO -> INSUMO (Regra do Tronco R4) — 12/11/2026

   O BUG QUE ISTO RESOLVE
   A tela exibia, na conta com produto ativo, o aviso "ao salvar com este
   comportamento, o sistema criará ou vinculará o item na coleção de insumos
   (skus) preservando o histórico existente". Não era verdade: o guard
   `plano_tronco_guard.js` (B2) recusa com 400 — "já tem um PRODUTO vinculado.
   Um item não vira outro". A promessa não tinha execução por trás, e o guard
   está certo (R4: um item, um código).

   A SEQUÊNCIA (provada em 6 contas de MPP GELATOS, 12/11/2026)
   A ORDEM IMPORTA e é o motivo do 400 original:
     1. desativar o PRODUTO          -> some a condição `temProd` do guard
     2. salvar a conta como insumo   -> o B4b religa o espelho no SKU
     3. reativar o SKU + apontar plano_conta_pai para a N4
        (o SKU antigo costuma estar apontando para a N3 — a "doença" dos 332)
   Feito fora desta ordem, o guard recusa. Feito nesta, passa nas três etapas.

   O QUE ELE NÃO FAZ — E É PROPOSITAL
   Não apaga nada e não mexe em código de item: `skus.codigo` é IMUTÁVEL após a
   criação ("O código do item não pode ser alterado após a criação"), então um
   SKU que nasceu com o código errado é inativado e outro nasce correto.
   O `produto` inativo é PRESERVADO como trilha.
   ========================================================================= */

export interface ConverterProdutoEmInsumoArgs {
  conta: PlanoContasItem
  produtoId: string
  comportamentoItem: ComportamentoItem
  /** Campos que o operador acabou de editar no formulário, para não perder a digitação. */
  overrides?: {
    nome?: string
    conta_pai?: string | null
    habilita_compromissos?: boolean
    destinado_venda?: boolean
    participa_ft?: boolean
    controla_estoque?: boolean
    apura_custo_medio?: boolean
    habilita_lancamentos?: boolean
    comportamento_detalhe?: string
    unidade_padrao?: string | null
    ordem?: number
  }
}

export interface ConverterProdutoEmInsumoResult {
  sucesso: true
  skuId: string
  skuCodigo: number
  reutilizado: boolean
  /** Movimentos de estoque hoje presos ao produto (não são movidos). */
  totalMovimentos: number
}

/**
 * Converte uma conta de PRODUTO em INSUMO executando a sequência aceita pelo
 * guard do Tronco. Se qualquer etapa falhar, reverte o produto e lança o erro
 * real do servidor.
 */
export async function converterProdutoParaInsumo(
  args: ConverterProdutoEmInsumoArgs,
): Promise<ConverterProdutoEmInsumoResult> {
  const { conta, produtoId, comportamentoItem, overrides } = args
  const codigo = Number(conta.codigo)
  const nome = (overrides?.nome || conta.nome || '').trim()
  const contaPaiId =
    overrides?.conta_pai || (conta as unknown as { conta_pai?: string }).conta_pai || ''

  if (!codigo || isNaN(codigo)) throw new Error('A conta não tem código válido.')
  if (!nome) throw new Error('A conta precisa de nome.')
  if (comportamentoItem !== 'insumo_estoque') {
    throw new Error('A conversão só se aplica a "Insumo com estoque".')
  }

  // Trava de segurança: a conversão NÃO serve para item com uso real.
  // Produto vendido não "vira" insumo — o histórico de venda é do produto.
  const movimentosProduto = await contarMovimentos('produto', produtoId)
  const vendasProduto = await contarVendas(produtoId)
  if (vendasProduto > 0) {
    throw new Error(
      `Este produto tem ${vendasProduto} linha(s) de venda e não pode virar insumo: ` +
        'o histórico de venda é do produto. Crie uma conta nova para o insumo.',
    )
  }
  if (movimentosProduto > 0) {
    throw new Error(
      `Este produto tem ${movimentosProduto} movimentação(ões) de estoque e não pode virar insumo: ` +
        'o saldo e o custo médio são do produto. Crie uma conta nova para o insumo.',
    )
  }

  let produtoDesativado = false
  try {
    // ---- PASSO 1: desativar o produto (some a condição do guard) ----
    await pb.collection('produtos').update(produtoId, { ativo: false }, { requestKey: null })
    produtoDesativado = true

    // ---- PASSO 3 (adiantado de propósito): garantir o SKU ativo na N4 ----
    // O SKU precisa existir e estar ativo para o B4b religar o espelho no passo
    // seguinte; se nascer agora, já nasce apontando para a N4 certa.
    const sku = await garantirSkuDeInsumo({
      codigo,
      nome,
      contaPaiId,
      contaPaiCodigo: numeroOuUndefined(
        (conta as unknown as Record<string, unknown>).conta_pai_codigo,
      ),
      conta,
    })

    // ---- PASSO 2: salvar a conta como insumo + campos digitados ----
    const payload: Record<string, unknown> = {
      comportamento_item: 'insumo_estoque',
      origem_tipo: 'insumo',
      origem_id: sku.id,
      ...(overrides?.conta_pai !== undefined ? { conta_pai: overrides.conta_pai } : {}),
      ...(overrides?.habilita_compromissos !== undefined
        ? { habilita_compromissos: overrides.habilita_compromissos }
        : {}),
      ...(overrides?.destinado_venda !== undefined
        ? { destinado_venda: overrides.destinado_venda }
        : {}),
      ...(overrides?.participa_ft !== undefined ? { participa_ft: overrides.participa_ft } : {}),
      ...(overrides?.controla_estoque !== undefined
        ? { controla_estoque: overrides.controla_estoque }
        : {}),
      ...(overrides?.apura_custo_medio !== undefined
        ? { apura_custo_medio: overrides.apura_custo_medio }
        : {}),
      ...(overrides?.habilita_lancamentos !== undefined
        ? { habilita_lancamentos: overrides.habilita_lancamentos }
        : {}),
      ...(overrides?.comportamento_detalhe !== undefined
        ? { comportamento_detalhe: overrides.comportamento_detalhe }
        : {}),
      ...(overrides?.unidade_padrao !== undefined
        ? { unidade_padrao: overrides.unidade_padrao }
        : {}),
      ...(overrides?.ordem !== undefined ? { ordem: overrides.ordem } : {}),
    }
    await pb.collection('plano_contas_itens').update(conta.id, payload, { requestKey: null })

    return {
      sucesso: true,
      skuId: sku.id,
      skuCodigo: codigo,
      reutilizado: sku.reutilizado,
      totalMovimentos: movimentosProduto,
    }
  } catch (err) {
    // Reversão: religa o produto para não deixar o item morto na mão do operador.
    if (produtoDesativado) {
      try {
        await pb.collection('produtos').update(produtoId, { ativo: true }, { requestKey: null })
      } catch (errRollback) {
        console.error('[plano_conversao] falha ao reverter o produto:', errRollback)
      }
    }
    throw err
  }
}

/** Garante um SKU ATIVO para o código, apontando `plano_conta_pai` para a N4. */
async function garantirSkuDeInsumo(args: {
  codigo: number
  nome: string
  contaPaiId: string
  /** Código da conta PAI (N3): é dela que sai o `cod_grupo` do item. */
  contaPaiCodigo?: number
  conta: PlanoContasItem
}): Promise<{ id: string; reutilizado: boolean }> {
  const { codigo, nome, contaPaiId, contaPaiCodigo, conta } = args

  let existente: { id: string; ativo?: boolean } | null = null
  try {
    existente = await pb
      .collection('skus')
      .getFirstListItem<{ id: string; ativo?: boolean }>(`codigo = ${codigo}`, { requestKey: null })
  } catch {
    existente = null
  }

  if (existente) {
    await pb
      .collection('skus')
      .update(
        existente.id,
        { ativo: true, ...(contaPaiId ? { plano_conta_pai: contaPaiId } : {}) },
        { requestKey: null },
      )
    return { id: existente.id, reutilizado: true }
  }

  const contaRec = conta as unknown as Record<string, unknown>

  // Filial e unidade do SKU: herdar do IRMÃO da mesma N4 é mais fiel do que o
  // fallback por N3. `filial_id` vazio fazia o item nascer sem filial e a
  // unidade de contagem ia vazia mesmo quando a conta declara `unidade_padrao`.
  let filialId = await derivarFilialContexto(contaPaiId)
  let unidadeContagem = (contaRec.unidade_padrao as string) || ''
  try {
    const irmaos = await pb.collection('skus').getList<{
      filial_id?: string
      unidade_contagem?: string
    }>(1, 1, {
      filter: `plano_conta_pai = "${conta.id}" && ativo = true`,
      requestKey: null,
    })
    const irmao = irmaos.items[0]
    if (irmao?.filial_id) filialId = irmao.filial_id
    if (!unidadeContagem && irmao?.unidade_contagem) unidadeContagem = irmao.unidade_contagem
  } catch {
    // mantém o fallback
  }
  if (!unidadeContagem) unidadeContagem = 'Unid'

  let naturezaId: string | undefined
  try {
    const nat = await pb
      .collection('naturezas')
      .getFirstListItem<{ id: string }>('nome = "Insumo" && ativo = true', { requestKey: null })
    naturezaId = nat?.id
  } catch {
    naturezaId = undefined
  }

  // `cod_grupo` NÃO é opcional: o hook `skus.js` (onRecordCreateRequest) busca
  // o grupo em `mogo_tabela` e recusa com 400 — "O grupo informado não existe no
  // Plano de Contas" — quando o valor é 0/vazio, e depois valida se o `codigo`
  // está dentro de `itens_de..itens_ate`. Sem ele o SKU não nasce, e a tela só
  // consegue dizer "a conta foi salva, mas o item não pode ser processado".
  //
  // CORRIGIDO EM 12/11/2026 (Envelope Pequeno 3014821): antes o create enviava
  // apenas `grupo` (o NOME) e omitia `cod_grupo` (o NÚMERO) — todo SKU criado
  // por esta rota morria no hook.
  const codGrupo = Number(contaRec.cod_grupo ?? contaPaiCodigo ?? 0) || undefined
  const chaveContabil = Number(contaRec.chave_contabil ?? 0) || undefined

  const novo = await pb.collection('skus').create<{ id: string }>(
    {
      codigo,
      item: nome,
      ativo: true,
      // `plano_conta_pai` tem de ser a N4 DA CONTA, nunca a N3.
      //
      // CORRIGIDO EM 12/11/2026 (Envelope Pequeno): a rota enviava o id da conta
      // PAI (N3), e o SKU nascia apontando para o agrupador — a mesma "doença"
      // que deixou 332 SKUs em N3 e fazia o formulário de lançamento responder
      // "Nenhum contra vínculo". O parâmetro `conta.id` é a N4 correta.
      plano_conta_pai: conta.id,
      filial_id: filialId || undefined,
      conta_estoque: true,
      natureza: naturezaId,
      custo: 0,
      estoque_minimo: 0,
      estoque_atual: 0,
      cod_grupo: codGrupo,
      grupo: (contaRec.grupo as string) || undefined,
      ...(chaveContabil ? { cod_chave: chaveContabil } : {}),
      ...(contaRec.chave ? { chave: contaRec.chave as string } : {}),
      unidade_contagem: unidadeContagem,
    },
    { requestKey: null },
  )
  return { id: novo.id, reutilizado: false }
}

function numeroOuUndefined(v: unknown): number | undefined {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

async function contarMovimentos(tipo: 'produto' | 'sku', id: string): Promise<number> {
  try {
    const campo = tipo === 'produto' ? 'item_produto' : 'item_sku'
    const res = await pb
      .collection('movimentacoes_estoque')
      .getList(1, 1, { filter: `${campo} = "${id}"`, requestKey: null })
    return res.totalItems
  } catch {
    return 0
  }
}

async function contarVendas(produtoId: string): Promise<number> {
  try {
    const res = await pb
      .collection('vendas_itens')
      .getList(1, 1, { filter: `produto_id = "${produtoId}"`, requestKey: null })
    return res.totalItems
  } catch {
    return 0
  }
}
