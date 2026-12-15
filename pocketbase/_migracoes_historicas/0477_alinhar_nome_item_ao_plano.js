/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0477 — alinha o nome de TODO item ao nome da conta de mesmo código.
 *
 * DECISÃO DO DONO (09/12/2026): o Plano é a FONTE do nome. O item é o espelho.
 *
 * O QUE ESTAVA ERRADO
 *
 * `skus.item` e `produtos.nome` eram digitáveis e não tinham amarra com o
 * Plano. O caso visível era o 3004027:
 *
 *   item  : "Cerveja Stella Artois Pure Gold 600ml"   (37 chars)
 *   conta : "Stella Artois Pure Gold 600ml"           (29 chars)
 *
 * O prefixo "Cerveja " é um desvio solitário: dos 81 itens do grupo 3004,
 * 80 não o têm; o de-para do Mogo também não o tem; e o próprio grupo já se
 * chama CERVEJAS. A conta está certa.
 *
 * Medição antes desta migração (o dado já estava quase certo — a porta é que
 * estava aberta): produtos 278/278 batem, skus 365/366. Só este divergia.
 *
 * O QUE FAZ
 *   - Para cada SKU ativo e cada PRODUTO ativo, se houver conta de MESMO CÓDIGO
 *     e o nome do item divergir do nome da conta, grava o nome da conta.
 *   - NÃO toca em item sem conta de mesmo código.
 *   - NÃO toca em inativo (nome de item morto acompanha quando o Plano mudar;
 *     aqui não é o assunto).
 *   - Idempotente: 2ª execução grava 0.
 *
 * POR QUE MIGRATION e não API: `skus`/`produtos` têm guard de request (B5) que
 * rejeita nome divergente — corretamente. A própria correção passaria por ele.
 * Migration grava pelo `app`, que é o caminho que o sistema usa nos seus
 * reparos (0364, 0396, 0419, 0475, 0476).
 */
migrate(
  (app) => {
    // mapa código -> nome da conta (uma leitura só, 980 contas)
    const nomePorCodigo = {}
    let contas = []
    let pagina = 1
    const POR_PAGINA = 500
    while (true) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'plano_contas_itens',
          'ativo = true',
          'codigo',
          POR_PAGINA,
          (pagina - 1) * POR_PAGINA,
        )
      } catch (_) {
        lote = []
      }
      if (!lote || lote.length === 0) break
      for (let i = 0; i < lote.length; i++) {
        const c = lote[i]
        const cod = Number(c.get('codigo') || 0)
        const nome = String(c.getString('nome') || '').trim()
        if (cod && nome) nomePorCodigo[String(cod)] = nome
      }
      if (lote.length < POR_PAGINA) break
      pagina++
    }
    console.log('[0477] contas carregadas: ' + Object.keys(nomePorCodigo).length)

    let corrigidosSku = 0
    let corrigidosProd = 0
    let jaIgual = 0

    // ---- SKUs ----
    let skusLidos = []
    pagina = 1
    while (true) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'skus',
          'ativo = true',
          'codigo',
          POR_PAGINA,
          (pagina - 1) * POR_PAGINA,
        )
      } catch (_) {
        lote = []
      }
      if (!lote || lote.length === 0) break
      for (let i = 0; i < lote.length; i++) skusLidos.push(lote[i])
      if (lote.length < POR_PAGINA) break
      pagina++
    }
    for (let i = 0; i < skusLidos.length; i++) {
      const sku = skusLidos[i]
      const cod = Number(sku.get('codigo') || 0)
      const nomeConta = nomePorCodigo[String(cod)]
      if (!cod || !nomeConta) continue
      const atual = String(sku.getString('item') || '').trim()
      if (atual === nomeConta) {
        jaIgual++
        continue
      }
      sku.set('item', nomeConta)
      app.save(sku)
      corrigidosSku++
      console.log('[0477] sku ' + cod + ': "' + atual + '" -> "' + nomeConta + '"')
    }

    // ---- PRODUTOS ----
    let prodsLidos = []
    pagina = 1
    while (true) {
      let lote = []
      try {
        lote = app.findRecordsByFilter(
          'produtos',
          'ativo = true',
          'codigo',
          POR_PAGINA,
          (pagina - 1) * POR_PAGINA,
        )
      } catch (_) {
        lote = []
      }
      if (!lote || lote.length === 0) break
      for (let i = 0; i < lote.length; i++) prodsLidos.push(lote[i])
      if (lote.length < POR_PAGINA) break
      pagina++
    }
    for (let i = 0; i < prodsLidos.length; i++) {
      const prod = prodsLidos[i]
      const cod = Number(prod.get('codigo') || 0)
      const nomeConta = nomePorCodigo[String(cod)]
      if (!cod || !nomeConta) continue
      const atual = String(prod.getString('nome') || '').trim()
      if (atual === nomeConta) {
        jaIgual++
        continue
      }
      prod.set('nome', nomeConta)
      app.save(prod)
      corrigidosProd++
      console.log('[0477] produto ' + cod + ': "' + atual + '" -> "' + nomeConta + '"')
    }

    console.log(
      '[0477] skus_lidos=' +
        skusLidos.length +
        ' produtos_lidos=' +
        prodsLidos.length +
        ' corrigidos_sku=' +
        corrigidosSku +
        ' corrigidos_produto=' +
        corrigidosProd +
        ' ja_igual=' +
        jaIgual,
    )
  },
  (app) => {
    // Down: restaura o único nome que existia divergente antes desta migração.
    try {
      const sk = app.findFirstRecordByData('skus', 'codigo', 3004027)
      if (sk) {
        sk.set('item', 'Cerveja Stella Artois Pure Gold 600ml')
        app.save(sk)
      }
    } catch (_) {}
  },
)
