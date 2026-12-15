/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0402: Reparo de referências em `produto_insumos` com SKUs inativos
 * apontando para produtos vivos de mesmo código (e caminho inverso se houver).
 *
 * Diagnóstico:
 * - O componente "Kit Pizza Grande" (código 3011710) possui duas entidades na base:
 *   1. SKU `ah7kpeqoztfa4wx` (skus): ativo=false, custo=0 (desativado na deduplicação de espelhos N4).
 *   2. Produto `wooiuwxl673s3q5` (produtos): ativo=true, tipo='Producao', tem sub-receita em produto_insumos.
 * - A linha de produto_insumos da ficha da Benedetta (id `fehgx6blnt2fd60`, produto_id `7wm7yof2cu1aoc4`)
 *   apontava para `item_tipo='sku'` e `sku_id='ah7kpeqoztfa4wx'`. Por estar inativo e com custo zero,
 *   a Ficha Técnica da Benedetta exibia o componente como Primário, custo "—" e total R$ 0,00.
 * - Na ficha da Alcachofra, a linha aponta para `item_tipo='produto'` e `produto_componente_id='wooiuwxl673s3q5'`,
 *   resolvendo o Kit como Preparado (R$ 3,75).
 *
 * Ações da migração:
 * 1. Encontrar todas as linhas de `produto_insumos` com `item_tipo='sku'` cujo `sku_id` aponte
 *    para SKU inativo (`ativo=false`) que possua um produto vivo (`ativo=true`) de mesmo `codigo`.
 *    Para cada uma:
 *      - item_tipo = 'produto'
 *      - produto_componente_id = <id do produto vivo>
 *      - sku_id = ''
 * 2. Verificar caminho inverso: linhas com `item_tipo='produto'` cujo `produto_componente_id`
 *    aponte para produto inativo (`ativo=false`) que possua um SKU vivo (`ativo=true`) de mesmo `codigo`.
 *    Para cada uma:
 *      - item_tipo = 'sku'
 *      - sku_id = <id do sku vivo>
 *      - produto_componente_id = ''
 * 3. Se houver coleção `snapshot_recalculo_estoque`, registrar snapshot preventivo do estado anterior.
 * 4. Idempotência estrita: segunda execução é no-op (regra CERBERO).
 * 5. Validação de espelhos N4 antes de encerrar (regra CERBERO).
 */
migrate(
  (app) => {
    var LOG = '[reparo_produto_insumos_0402]'
    console.log(LOG + ' Iniciando migracao de reparo de produto_insumos...')

    // Carregar todos os SKUs e Produtos para lookup em memória
    var allSkus = app.findRecordsByFilter('skus', '', '', 0, 0) || []
    var allProdutos = app.findRecordsByFilter('produtos', '', '', 0, 0) || []

    var skuById = {}
    var skusAtivosByCodigo = {}
    for (var s = 0; s < allSkus.length; s++) {
      var sku = allSkus[s]
      skuById[sku.id] = sku
      var codSku = String(sku.get('codigo') || '').trim()
      var skuAtivo = Boolean(sku.get('ativo'))
      if (codSku && skuAtivo && !skusAtivosByCodigo[codSku]) {
        skusAtivosByCodigo[codSku] = sku
      }
    }

    var produtoById = {}
    var produtosAtivosByCodigo = {}
    for (var p = 0; p < allProdutos.length; p++) {
      var prod = allProdutos[p]
      produtoById[prod.id] = prod
      var codProd = String(prod.get('codigo') || '').trim()
      var prodAtivo = Boolean(prod.get('ativo'))
      if (codProd && prodAtivo && !produtosAtivosByCodigo[codProd]) {
        produtosAtivosByCodigo[codProd] = prod
      }
    }

    var snapCol = null
    try {
      snapCol = app.findCollectionByNameOrId('snapshot_recalculo_estoque')
    } catch (_) {
      snapCol = null
    }

    var totalMigradosSkuParaProduto = 0
    var totalMigradosProdutoParaSku = 0

    // 1. Linhas com item_tipo='sku'
    var linhasSku = app.findRecordsByFilter('produto_insumos', "item_tipo = 'sku'", '', 0, 0) || []
    for (var i = 0; i < linhasSku.length; i++) {
      var linha = linhasSku[i]
      var sId = String(linha.get('sku_id') || '').trim()
      if (!sId) continue

      var skuRef = skuById[sId]
      if (!skuRef) continue

      var isAtivo = Boolean(skuRef.get('ativo'))
      if (isAtivo) continue // Já é ativo, nada a fazer

      var codigo = String(skuRef.get('codigo') || '').trim()
      if (!codigo) continue

      var prodVivo = produtosAtivosByCodigo[codigo]
      if (!prodVivo) continue

      // Snapshot antes de alterar
      if (snapCol) {
        try {
          var snapRec = new Record(snapCol)
          snapRec.set('tipo_registro', 'item')
          snapRec.set('item_tipo', 'sku')
          snapRec.set('item_id', linha.id)
          snapRec.set('item_codigo', codigo)
          snapRec.set(
            'item_nome',
            'produto_insumos:' + linha.id + ' (produto_id=' + linha.get('produto_id') + ')',
          )
          snapRec.set('estoque_atual_anterior', Number(linha.get('quantidade')) || 0)
          snapRec.set('movimento_id', '')
          snapRec.set(
            'motivo',
            'Migracao 0402: reatribuindo produto_insumos de sku inativo para produto vivo',
          )
          snapRec.set('dados_completos', {
            id: linha.id,
            produto_id: linha.get('produto_id'),
            item_tipo: linha.get('item_tipo'),
            sku_id: linha.get('sku_id'),
            produto_componente_id: linha.get('produto_componente_id'),
            quantidade: linha.get('quantidade'),
            unidade: linha.get('unidade'),
            ordem: linha.get('ordem'),
            novo_item_tipo: 'produto',
            novo_produto_componente_id: prodVivo.id,
          })
          app.save(snapRec)
        } catch (errSnap) {
          console.warn(LOG + ' Falha ao gravar snapshot para linha ' + linha.id + ':', errSnap)
        }
      }

      console.log(
        LOG +
          ' Migrando linha produto_insumos id=' +
          linha.id +
          ' (produto_id=' +
          linha.get('produto_id') +
          '): sku inativo=' +
          sId +
          ' (codigo=' +
          codigo +
          ') -> produto vivo=' +
          prodVivo.id +
          ' (' +
          prodVivo.get('nome') +
          ')',
      )

      linha.set('item_tipo', 'produto')
      linha.set('produto_componente_id', prodVivo.id)
      linha.set('sku_id', '')
      app.save(linha)
      totalMigradosSkuParaProduto++
    }

    // 2. Caminho inverso: linhas com item_tipo='produto' apontando para produto inativo com SKU vivo
    var linhasProd =
      app.findRecordsByFilter('produto_insumos', "item_tipo = 'produto'", '', 0, 0) || []
    for (var j = 0; j < linhasProd.length; j++) {
      var linhaP = linhasProd[j]
      var pId = String(linhaP.get('produto_componente_id') || '').trim()
      if (!pId) continue

      var prodRef = produtoById[pId]
      if (!prodRef) continue

      var isProdAtivo = Boolean(prodRef.get('ativo'))
      if (isProdAtivo) continue // Produto vivo, nada a fazer

      var codigoP = String(prodRef.get('codigo') || '').trim()
      if (!codigoP) continue

      var skuVivo = skusAtivosByCodigo[codigoP]
      if (!skuVivo) continue

      if (snapCol) {
        try {
          var snapRecP = new Record(snapCol)
          snapRecP.set('tipo_registro', 'item')
          snapRecP.set('item_tipo', 'produto')
          snapRecP.set('item_id', linhaP.id)
          snapRecP.set('item_codigo', codigoP)
          snapRecP.set(
            'item_nome',
            'produto_insumos:' + linhaP.id + ' (produto_id=' + linhaP.get('produto_id') + ')',
          )
          snapRecP.set('estoque_atual_anterior', Number(linhaP.get('quantidade')) || 0)
          snapRecP.set('movimento_id', '')
          snapRecP.set(
            'motivo',
            'Migracao 0402: reatribuindo produto_insumos de produto inativo para sku vivo',
          )
          snapRecP.set('dados_completos', {
            id: linhaP.id,
            produto_id: linhaP.get('produto_id'),
            item_tipo: linhaP.get('item_tipo'),
            sku_id: linhaP.get('sku_id'),
            produto_componente_id: linhaP.get('produto_componente_id'),
            quantidade: linhaP.get('quantidade'),
            unidade: linhaP.get('unidade'),
            ordem: linhaP.get('ordem'),
            novo_item_tipo: 'sku',
            novo_sku_id: skuVivo.id,
          })
          app.save(snapRecP)
        } catch (errSnapP) {
          console.warn(LOG + ' Falha ao gravar snapshot para linha ' + linhaP.id + ':', errSnapP)
        }
      }

      console.log(
        LOG +
          ' Migrando linha produto_insumos id=' +
          linhaP.id +
          ' (produto_id=' +
          linhaP.get('produto_id') +
          '): produto inativo=' +
          pId +
          ' (codigo=' +
          codigoP +
          ') -> sku vivo=' +
          skuVivo.id +
          ' (' +
          skuVivo.get('item') +
          ')',
      )

      linhaP.set('item_tipo', 'sku')
      linhaP.set('sku_id', skuVivo.id)
      linhaP.set('produto_componente_id', '')
      app.save(linhaP)
      totalMigradosProdutoParaSku++
    }

    console.log(
      LOG +
        ' Concluido: ' +
        totalMigradosSkuParaProduto +
        ' linhas migradas de SKU inativo -> Produto vivo; ' +
        totalMigradosProdutoParaSku +
        ' linhas migradas de Produto inativo -> SKU vivo.',
    )

    // 3. Regra CERBERO: validação de espelhos N4 antes de encerrar
    var espelhos =
      app.findRecordsByFilter(
        'plano_contas_itens',
        'origem_tipo != "" && origem_tipo != null',
        '',
        500,
        0,
      ) || []
    for (var k = 0; k < espelhos.length; k++) {
      var esp = espelhos[k]
      var oTipo = String(esp.get('origem_tipo') || '').trim()
      if (oTipo !== 'produto' && oTipo !== 'insumo' && oTipo !== 'manual') {
        throw new Error(
          '[CERBERO] Espelho N4 invalido id=' +
            esp.id +
            ' origem_tipo=' +
            oTipo +
            ' (deve ser produto|insumo|manual)',
        )
      }
    }
    console.log(
      LOG +
        ' Verificacao de espelhos N4 concluida com sucesso (' +
        espelhos.length +
        ' verificados).',
    )
  },
  (app) => {},
)
