/// <reference path="../pb_data/types.d.ts" />

/**
 * Migracao 0498: templates de cardapio por filial + desvincular/revincular.
 * Decisoes do Fabio, 13/12/2026:
 *
 *  1. "Quebrar o vinculo para o usuario ligar novamente" basta. Desvincular =
 *     inativar com motivo (nunca deletar). O indice unico de conta_id passa a
 *     valer SO para vinculos ativos, senao a conta desvinculada nunca mais
 *     poderia ser ligada de novo.
 *  2. So entram no cardapio contas com "Destinado a venda" marcado no Plano
 *     Gerencial de Contas (sugestao, busca por codigo e guarda).
 *  3. Cardapios sao por filial: Santo Disco e Spazio (Salao, Balcao, Folder
 *     Delivery) e BSide (Folder Delivery). A disponibilidade vem do campo
 *     `filiais` do item vivo (decisao de 08/12: a filial e filtro).
 *  4. Preco hoje nao varia por filial, mas nada deve impedir que varie: o
 *     cardapio guarda filial e canal, e a leitura de preco passa por um so ponto.
 *
 * Esta migracao NAO toca em produtos, skus, venda_canais nem produto_precos.
 */

migrate(
  (app) => {
    // ---- 1. indice unico de conta_id so entre vinculos ativos ----
    const colVinc = app.findCollectionByNameOrId('cardapio_item_vinculos')
    colVinc.indexes = (colVinc.indexes || [])
      .filter((i) => String(i).indexOf('idx_cardapio_vinc_conta ') === -1)
      .filter((i) => String(i).indexOf('idx_cardapio_vinc_conta_ativo') === -1)
    colVinc.indexes.push(
      'CREATE UNIQUE INDEX idx_cardapio_vinc_conta_ativo ON cardapio_item_vinculos (conta_id) WHERE ativo = 1',
    )
    app.save(colVinc)

    // ---- 2. cardapios: formato + itens ocultos ----
    const colCard = app.findCollectionByNameOrId('cardapios')
    const colItens = app.findCollectionByNameOrId('cardapio_itens')
    if (!colCard.fields.getByName('formato')) {
      colCard.fields.add(
        new SelectField({
          name: 'formato',
          values: ['Salão', 'Balcão', 'Folder Delivery'],
          maxSelect: 1,
          required: false,
        }),
      )
    }
    if (!colCard.fields.getByName('itens_ocultos')) {
      colCard.fields.add(
        new RelationField({
          name: 'itens_ocultos',
          collectionId: colItens.id,
          cascadeDelete: false,
          maxSelect: 999,
          required: false,
        }),
      )
    }
    colCard.indexes = (colCard.indexes || []).filter(
      (i) => String(i).indexOf('idx_cardapios_filial_formato') === -1,
    )
    colCard.indexes.push(
      'CREATE UNIQUE INDEX idx_cardapios_filial_formato ON cardapios (filial_id, formato) WHERE ativo = 1',
    )
    app.save(colCard)

    // ---- 3. os 7 cardapios ----
    const SD = 'v14tbr3kz57k5xn'
    const SPAZIO = 'alx0niqww620p6p'
    const BSIDE = 'w1n3sddb1npjrwi'
    const MESA = 'mzz1l97hn6uyiox'
    const BALCAO = '2r3tknryrmquty9'
    const DELIVERY = '6iebr4hgpy8bbf3'
    const CARDAPIOS = [
      { nome: 'Santo Disco · Salão', filial: SD, formato: 'Salão', canal: MESA },
      { nome: 'Santo Disco · Balcão', filial: SD, formato: 'Balcão', canal: BALCAO },
      {
        nome: 'Santo Disco · Folder Delivery',
        filial: SD,
        formato: 'Folder Delivery',
        canal: DELIVERY,
      },
      { nome: 'Spazio · Salão', filial: SPAZIO, formato: 'Salão', canal: MESA },
      { nome: 'Spazio · Balcão', filial: SPAZIO, formato: 'Balcão', canal: BALCAO },
      {
        nome: 'Spazio · Folder Delivery',
        filial: SPAZIO,
        formato: 'Folder Delivery',
        canal: DELIVERY,
      },
      {
        nome: 'BSide · Folder Delivery',
        filial: BSIDE,
        formato: 'Folder Delivery',
        canal: DELIVERY,
      },
    ]
    for (let i = 0; i < CARDAPIOS.length; i++) {
      const d = CARDAPIOS[i]
      try {
        app.findRecordById('filiais', d.filial)
        app.findRecordById('cadastros', d.canal)
      } catch (_) {
        continue // filial ou canal ausente: nao inventa
      }
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('cardapios', 'filial_id = {:f} && formato = {:fo}', {
          f: d.filial,
          fo: d.formato,
        })
      } catch (_) {
        rec = null
      }
      if (rec) continue
      rec = new Record(colCard)
      rec.set('nome', d.nome)
      rec.set('filial_id', d.filial)
      rec.set('formato', d.formato)
      rec.set('canal_id', d.canal)
      rec.set('ativo', true)
      rec.set('observacao', 'Criado pela mig 0498 (templates por filial, 13/12/2026).')
      app.save(rec)
    }

    // ---- 4. Hades: Caronte (revoga e recria com linhagem) + regra nova ----
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const ORIGEM = 'v0.0.2590 — templates por filial e desvincular, decisões do Fábio 13/12/2026'
    const REVOGAR = [
      'Cardápio: o vínculo é sempre pelo código da conta N4',
      'Cardápio: sugestão de vínculo só com alta confiança, vínculo sempre confirmado',
    ]
    for (let i = 0; i < REVOGAR.length; i++) {
      try {
        const r = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: 'Cardapios',
          t: REVOGAR[i],
        })
        if (r.getString('status') !== 'Revogada') {
          r.set('status', 'Revogada')
          r.set(
            'origem',
            r.getString('origem') +
              ' | Revogada em 13/12/2026 (v0.0.2590): substituída pela versão com Destinado a venda.',
          )
          app.save(r)
        }
      } catch (_) {}
    }
    const NOVAS = [
      {
        titulo:
          'Cardápio: vínculo pelo código da conta N4 Destinado a venda; desvincular libera a conta',
        regra:
          'DADO um item de cardápio, QUANDO ele é ligado a algo vendável em cardapio_item_vinculos, ENTÃO o vínculo aponta SEMPRE para a conta N4 Analítica ativa do Plano Gerencial com "Destinado a venda" marcado (conta_id), e o servidor grava o codigo da conta; nunca aponta para produtos ou skus. O preço e o canal vêm do item VIVO do código (produto ativo, senão insumo ativo). Uma conta pertence a um só item de cardápio ENQUANTO o vínculo estiver ativo. QUANDO um vínculo está errado, ENTÃO se DESVINCULA (ativo = falso, motivo em observacao, nunca deletar) e a conta fica livre para ser ligada de novo. Não há tela de edição de vínculo: desvincular e vincular de novo. Linhagem: substitui "Cardápio: o vínculo é sempre pelo código da conta N4" (v0.0.2584).',
      },
      {
        titulo:
          'Cardápio: sugestão só entre contas Destinado a venda, só pares, vínculo sempre confirmado',
        regra:
          'DADO contas N4 com "Destinado a venda" marcado ainda sem vínculo ativo, QUANDO o sistema sugere vínculos, ENTÃO só sugere GRUPOS de duas ou mais apresentações com nome normalizado IDÊNTICO depois de retirar apenas marcadores conhecidos (Individual, (Vegana), prefixo Taça, 330ml/600ml), com o deslocamento de código como evidência. Item sem par NÃO é sugerido (não há evidência de que esteja no cardápio). Similaridade de texto é PROIBIDA. A sugestão nunca grava: o vínculo só nasce com confirmação, pelo código. Linhagem: substitui "Cardápio: sugestão de vínculo só com alta confiança, vínculo sempre confirmado" (v0.0.2584), que sugeria itens sem par e aceitava conta só pelo comportamento.',
      },
      {
        titulo: 'Cardápio: um template por filial e formato',
        regra:
          'DADO os cardápios do Grupo, ENTÃO cada um é um registro em cardapios com filial, formato (Salão, Balcão, Folder Delivery) e canal de preço (Salão lê Mesa, Balcão lê Balcão, Folder Delivery lê Delivery). Hoje: Santo Disco e Spazio com os três formatos, BSide só Folder Delivery. O catálogo de itens e seções é ÚNICO; QUANDO um cardápio é montado, ENTÃO um item entra se tem vínculo ativo, se o item vivo de cada código tem a filial do cardápio em `filiais` (a filial é filtro, decisão de 08/12), se está habilitado com preço no canal do cardápio e se não está em itens_ocultos daquele cardápio. Preço hoje não varia por filial, mas a leitura de preço passa por um único ponto que recebe filial e canal, para que preço por filial entre sem refazer o cardápio.',
      },
    ]
    for (let i = 0; i < NOVAS.length; i++) {
      const d = NOVAS[i]
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: 'Cardapios',
          t: d.titulo,
        })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        rec = new Record(colRegras)
        rec.set('modulo', 'Cardapios')
        rec.set('titulo', d.titulo)
        rec.set('filial', '')
      }
      rec.set('regra', d.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      app.save(rec)
    }
  },
  (app) => {
    // DOWN: so desfaz o esquema; registros de cardapio e regras ficam (nunca deletar dado).
    const colVinc = app.findCollectionByNameOrId('cardapio_item_vinculos')
    colVinc.indexes = (colVinc.indexes || []).filter(
      (i) => String(i).indexOf('idx_cardapio_vinc_conta_ativo') === -1,
    )
    app.save(colVinc)
  },
)
