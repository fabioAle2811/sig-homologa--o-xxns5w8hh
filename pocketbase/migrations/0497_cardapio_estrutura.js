/// <reference path="../pb_data/types.d.ts" />

// Migracao 0497 — CAMADA DE CARDAPIO (passo 1 do prompt 1), 13/12/2026.
//
// Cria quatro colecoes e registra tres regras no Hades (CERBERO RULES SYNC):
//   cardapio_secoes        secoes do cardapio (Pizzas, Vinhos > Tintos...)
//   cardapio_itens         o item que o cliente le (nome e texto de vitrine)
//   cardapio_item_vinculos o DE-PARA: item do cardapio -> CONTA N4 (codigo)
//   cardapios              um cardapio por filial + canal
//
// DECISOES DO FABIO (13/12/2026):
//   - o vinculo do cardapio aponta SEMPRE para o codigo da conta N4, nunca para
//     a colecao (produtos ou skus). Pela Regra do Tronco um codigo tem um so item
//     vivo; o cardapio le o preco desse item vivo. Hoje, na revenda, e o insumo;
//     quando a regra "Revenda e PRODUTO, nao SKU" for executada, passa a ser o
//     produto — sem retrabalho no cardapio;
//   - sugestao por nome so com alta confianca; o vinculo e sempre por codigo;
//   - o cardapio nunca grava preco: le produtos/skus.venda_canais e produto_precos.
//
// NAO ALTERA NENHUM REGISTRO EXISTENTE. Idempotente: colecao que ja existe nao e
// recriada; secao e regra sao buscadas por nome/(modulo,titulo) antes de criar.
// Regras de acesso: list/view autenticado; create/update Admin ou Gestor;
// delete null (inativar com ativo=false e motivo em observacao).
migrate(
  (app) => {
    const LOG = '[0497]'
    const LIST = "@request.auth.id != ''"
    const WRITE =
      "@request.auth.id != '' && (@request.auth.role = 'Admin' || @request.auth.role = 'Gestor')"

    function existe(nome) {
      try {
        return app.findCollectionByNameOrId(nome)
      } catch (_) {
        return null
      }
    }

    const filiais = app.findCollectionByNameOrId('filiais')
    const cadastros = app.findCollectionByNameOrId('cadastros')
    const plano = app.findCollectionByNameOrId('plano_contas_itens')

    // ---------------- cardapio_secoes ----------------
    let secoes = existe('cardapio_secoes')
    if (!secoes) {
      secoes = new Collection({
        name: 'cardapio_secoes',
        type: 'base',
        listRule: LIST,
        viewRule: LIST,
        createRule: WRITE,
        updateRule: WRITE,
        deleteRule: null,
        fields: [
          { name: 'nome', type: 'text', required: true, max: 80 },
          { name: 'ordem', type: 'number', required: false },
          { name: 'frase_abertura', type: 'text', required: false, max: 300 },
          { name: 'citacao', type: 'text', required: false, max: 300 },
          { name: 'citacao_autor', type: 'text', required: false, max: 120 },
          { name: 'ativo', type: 'bool', required: false },
          { name: 'observacao', type: 'text', required: false, max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_cardapio_secoes_ordem ON cardapio_secoes (ordem)'],
      })
      app.save(secoes)
      secoes = app.findCollectionByNameOrId('cardapio_secoes')
      secoes.fields.add(
        new RelationField({
          name: 'secao_pai',
          required: false,
          maxSelect: 1,
          collectionId: secoes.id,
          cascadeDelete: false,
        }),
      )
      app.save(secoes)
      console.log(LOG + ' cardapio_secoes criada')
    }

    // ---------------- cardapio_itens ----------------
    let itens = existe('cardapio_itens')
    if (!itens) {
      itens = new Collection({
        name: 'cardapio_itens',
        type: 'base',
        listRule: LIST,
        viewRule: LIST,
        createRule: WRITE,
        updateRule: WRITE,
        deleteRule: null,
        fields: [
          { name: 'nome_cardapio', type: 'text', required: true, max: 120 },
          { name: 'texto_cardapio', type: 'text', required: false, max: 2000 },
          {
            name: 'secao_id',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: secoes.id,
            cascadeDelete: false,
          },
          { name: 'ordem', type: 'number', required: false },
          {
            name: 'selos',
            type: 'select',
            required: false,
            maxSelect: 5,
            values: ['NEW', 'Vegana', 'Temporada', 'Homenagem', 'Criação Santo Disco'],
          },
          { name: 'exibir', type: 'bool', required: false },
          { name: 'ativo', type: 'bool', required: false },
          { name: 'observacao', type: 'text', required: false, max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_cardapio_itens_secao ON cardapio_itens (secao_id)'],
      })
      app.save(itens)
      itens = app.findCollectionByNameOrId('cardapio_itens')
      itens.fields.add(
        new RelationField({
          name: 'harmoniza_com',
          required: false,
          maxSelect: 999,
          collectionId: itens.id,
          cascadeDelete: false,
        }),
      )
      app.save(itens)
      console.log(LOG + ' cardapio_itens criada')
    }

    // ---------------- cardapio_item_vinculos (o De-Para) ----------------
    if (!existe('cardapio_item_vinculos')) {
      const vinc = new Collection({
        name: 'cardapio_item_vinculos',
        type: 'base',
        listRule: LIST,
        viewRule: LIST,
        createRule: WRITE,
        updateRule: WRITE,
        deleteRule: null,
        fields: [
          {
            name: 'item_id',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: itens.id,
            cascadeDelete: false,
          },
          {
            name: 'conta_id',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: plano.id,
            cascadeDelete: false,
            help: 'Conta N4 Analitica. O item vivo de mesmo codigo (produto ou insumo) e resolvido na leitura.',
          },
          {
            name: 'codigo',
            type: 'number',
            required: false,
            help: 'Codigo da conta N4, preenchido pelo servidor.',
          },
          {
            name: 'apresentacao',
            type: 'select',
            required: true,
            maxSelect: 1,
            values: ['Grande', 'Individual', 'Taça', 'Garrafa', '330 ml', '600 ml', 'Única'],
          },
          { name: 'ordem_preco', type: 'number', required: false },
          { name: 'ativo', type: 'bool', required: false },
          { name: 'observacao', type: 'text', required: false, max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: [
          'CREATE UNIQUE INDEX idx_cardapio_vinc_conta ON cardapio_item_vinculos (conta_id)',
          'CREATE INDEX idx_cardapio_vinc_item ON cardapio_item_vinculos (item_id)',
          'CREATE INDEX idx_cardapio_vinc_codigo ON cardapio_item_vinculos (codigo)',
        ],
      })
      app.save(vinc)
      console.log(LOG + ' cardapio_item_vinculos criada')
    }

    // ---------------- cardapios ----------------
    if (!existe('cardapios')) {
      const card = new Collection({
        name: 'cardapios',
        type: 'base',
        listRule: LIST,
        viewRule: LIST,
        createRule: WRITE,
        updateRule: WRITE,
        deleteRule: null,
        fields: [
          { name: 'nome', type: 'text', required: true, max: 120 },
          {
            name: 'filial_id',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: filiais.id,
            cascadeDelete: false,
          },
          {
            name: 'canal_id',
            type: 'relation',
            required: true,
            maxSelect: 1,
            collectionId: cadastros.id,
            cascadeDelete: false,
          },
          { name: 'ativo', type: 'bool', required: false },
          { name: 'observacao', type: 'text', required: false, max: 300 },
          { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
          { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
        ],
        indexes: ['CREATE INDEX idx_cardapios_filial_canal ON cardapios (filial_id, canal_id)'],
      })
      app.save(card)
      console.log(LOG + ' cardapios criada')
    }

    // ---------------- semente das secoes (idempotente por nome + pai) ----------------
    const colSec = app.findCollectionByNameOrId('cardapio_secoes')
    function secao(nome, ordem, paiId, extra) {
      let rec = null
      try {
        rec = app.findFirstRecordByFilter(
          'cardapio_secoes',
          paiId ? 'nome = {:n} && secao_pai = {:p}' : "nome = {:n} && secao_pai = ''",
          paiId ? { n: nome, p: paiId } : { n: nome },
        )
      } catch (_) {
        rec = null
      }
      if (rec) return rec.id
      rec = new Record(colSec)
      rec.set('nome', nome)
      rec.set('ordem', ordem)
      rec.set('ativo', true)
      if (paiId) rec.set('secao_pai', paiId)
      if (extra) {
        for (const k in extra) rec.set(k, extra[k])
      }
      app.save(rec)
      return rec.id
    }
    secao('Entradas', 10)
    secao('Pizzas', 20, null, {
      frase_abertura: 'Fermentação Natural de Verdade: Sabor e Saúde se encontram aqui.',
    })
    secao('Sobremesas Artesanais', 30, null, {
      frase_abertura: 'Que o lado doce da vida esteja com você!',
    })
    secao('Gelatos', 40)
    const bebidas = secao('Bebidas', 50)
    secao('Sucos Naturais', 51, bebidas)
    secao('Refrigerantes', 52, bebidas)
    secao('Diversos', 53, bebidas)
    secao('Drinks & Destilados', 60)
    secao('Cervejas', 70)
    const vinhos = secao('Vinhos', 80, null, {
      citacao: 'Tudo vale a pena quando a garrafa não é pequena!',
      citacao_autor: 'Fernando Pessoa por Santo Disco',
    })
    secao('Brancos', 81, vinhos)
    secao('Espumantes', 82, vinhos)
    secao('Rosés', 83, vinhos)
    secao('Tintos', 84, vinhos)

    // ---------------- Hades: regras do cardapio (CERBERO RULES SYNC) ----------------
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const ORIGEM = 'v0.0.2584 — camada de cardápio, decisões do Fábio 13/12/2026'
    const REGRAS = [
      {
        modulo: 'Cardapios',
        titulo: 'Cardápio: o vínculo é sempre pelo código da conta N4',
        regra:
          'DADO um item de cardápio em cardapio_itens, QUANDO ele é ligado a algo vendável em cardapio_item_vinculos, ENTÃO o vínculo aponta SEMPRE para a conta N4 Analítica ativa do Plano Gerencial (conta_id), e o servidor grava o codigo da conta; o vínculo nunca aponta para a coleção produtos ou skus. QUANDO o cardápio lê preço e canal, ENTÃO resolve o item VIVO daquele código pela Regra do Tronco (um código, um item vivo): produto ativo de mesmo código, senão insumo ativo de mesmo código — hoje, na revenda, o insumo; depois da execução de "Revenda é PRODUTO, não SKU", o produto, sem retrabalho. Uma conta pertence a um só item de cardápio. Código sem item vivo é estado mostrado na tela (sem preço), nunca preço inventado.',
      },
      {
        modulo: 'Cardapios',
        titulo: 'Cardápio: sugestão de vínculo só com alta confiança, vínculo sempre confirmado',
        regra:
          'DADO itens vendáveis ainda sem vínculo, QUANDO o sistema sugere vínculos de cardápio, ENTÃO só sugere com ALTA confiança: nome normalizado IDÊNTICO depois de retirar apenas marcadores de apresentação conhecidos (Individual, (Vegana), prefixo Taça, 330ml/600ml), com o deslocamento de código registrado como evidência; similaridade de texto ou palavra solta é PROIBIDA, como na regra de de-para por histórico. A sugestão nunca grava: o vínculo só nasce quando a pessoa confirma, e sempre pelo código da conta N4. Ficar sem sugestão é resultado legítimo; o vínculo se faz à mão, por código.',
      },
      {
        modulo: 'Cardapios',
        titulo: 'Cardápio não escreve preço',
        regra:
          'DADO qualquer tela, rota ou hook da camada de cardápio, QUANDO ela precisa de preço ou canal, ENTÃO lê de venda_canais do item vivo (e, quando houver, de produto_precos) e NUNCA grava em produtos, skus, venda_canais ou produto_precos. Preço novo entra pelo fluxo de reajuste com ativação explícita, nunca pelo cardápio.',
      },
    ]
    for (let i = 0; i < REGRAS.length; i++) {
      const d = REGRAS[i]
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: d.modulo,
          t: d.titulo,
        })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        rec = new Record(colRegras)
        rec.set('modulo', d.modulo)
        rec.set('titulo', d.titulo)
        rec.set('filial', '')
      }
      rec.set('regra', d.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      app.save(rec)
    }
    console.log(LOG + ' secoes semeadas e 3 regras sincronizadas no Hades')
  },
  (app) => {
    // DOWN: remove so o que esta migracao criou (colecoes vazias de cardapio e as 3 regras).
    const nomes = ['cardapio_item_vinculos', 'cardapios', 'cardapio_itens', 'cardapio_secoes']
    for (let i = 0; i < nomes.length; i++) {
      try {
        app.delete(app.findCollectionByNameOrId(nomes[i]))
      } catch (_) {}
    }
    const titulos = [
      'Cardápio: o vínculo é sempre pelo código da conta N4',
      'Cardápio: sugestão de vínculo só com alta confiança, vínculo sempre confirmado',
      'Cardápio não escreve preço',
    ]
    for (let i = 0; i < titulos.length; i++) {
      try {
        app.delete(
          app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
            m: 'Cardapios',
            t: titulos[i],
          }),
        )
      } catch (_) {}
    }
  },
)
