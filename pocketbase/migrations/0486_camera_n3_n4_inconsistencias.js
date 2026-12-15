/// <reference path="../pb_data/types.d.ts" />

// =============================================================================
// 0486 — CÂMERA N3 × N4: coleção `inconsistencias_conta`
//
// IDEIA (Fábio, 10/12/2026): "qualquer lançamento em N3 que possua N4 está
// errado e deve gerar uma inconsistência para correção". É rede de segurança:
// em vez de corrigir em silêncio, o sistema APONTA.
//
// POR QUE ISTO NÃO EXISTIA ANTES:
// O hook `lancamentos_bloqueio_n1_n2.js` já impede a ESCRITA em conta
// totalizadora (com filhos ativos) e resolve para a folha. Isso protege o
// futuro. O problema é o PASSADO: medido em 10/12/2026, 278 de 278 produtos
// ativos apontam `plano_conta_pai` para uma N3 que tem N4 filho — e como o
// código do produto JÁ É o código de uma conta N4 existente, o dado certo
// sempre existiu; só o vínculo está um nível acima.
//
// TIPOS:
//   item_em_conta_totalizadora  — SKU/produto apontando para conta com filho
//   lancamento_em_n3_com_n4     — lançamento em conta totalizadora (passado)
//   item_sem_conta_n4           — item cujo código não tem conta N4 no plano
//   item_codigo_divergente      — conta apontada tem código != do item
//
// EXCEÇÃO REGISTRADA COMO DADO (não como código):
//   Contas com `excecao_totalizadora = true` nunca geram inconsistência.
//   A primeira é a 99991008 Transitória a Pagar, que tem filha 99991010 e
//   recebe lançamento de propósito (4 registros de "REEMBOLSO Spazio").
//
// RUNTIME (PocketBase v0.36 — conferido no guia):
//   - callback recebe `app` (NÃO existe `Dao` nem `$app`)
//   - coleção existente: `col.fields` + `getByName` / `add` / `removeByName`
//   - coleção NOVA: `new Collection({ fields: [...objetos planos...] })`
//   - toda base precisa de `created` e `updated` (autodate), senão sort/filter 400
//   - migração roda em base vazia: busca por código usa filter e trata vazio
// =============================================================================

migrate(
  (app) => {
    // -------------------------------------------------------------------------
    // 1) Campo de exceção no plano de contas
    // -------------------------------------------------------------------------
    const plano = app.findCollectionByNameOrId('plano_contas_itens')
    if (!plano.fields.getByName('excecao_totalizadora')) {
      plano.fields.add(new BoolField({ name: 'excecao_totalizadora', required: false }))
      app.save(plano)
    }

    // -------------------------------------------------------------------------
    // 2) Coleção de inconsistências (campos como objetos planos)
    // -------------------------------------------------------------------------
    const col = new Collection({
      name: 'inconsistencias_conta',
      type: 'base',
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: null,
      updateRule: null,
      deleteRule: null,
      fields: [
        {
          name: 'tipo',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: [
            'item_em_conta_totalizadora',
            'lancamento_em_n3_com_n4',
            'item_sem_conta_n4',
            'item_codigo_divergente',
          ],
        },
        {
          name: 'colecao_alvo',
          type: 'select',
          required: false,
          maxSelect: 1,
          values: ['skus', 'produtos', 'lancamentos'],
        },
        { name: 'registro_id', type: 'text', required: false, max: 40 },
        { name: 'codigo', type: 'text', required: false, max: 40 },
        { name: 'rotulo', type: 'text', required: false, max: 120 },
        { name: 'conta_atual', type: 'text', required: false, max: 40 },
        {
          name: 'conta_atual_descricao',
          type: 'text',
          required: false,
          max: 160,
        },
        { name: 'conta_esperada', type: 'text', required: false, max: 40 },
        {
          name: 'conta_esperada_descricao',
          type: 'text',
          required: false,
          max: 160,
        },
        {
          name: 'gravidade',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['alta', 'media', 'baixa'],
        },
        {
          name: 'status',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: ['aberta', 'corrigida', 'ignorada'],
        },
        { name: 'valor_envolvido', type: 'number', required: false },
        { name: 'detectada_em', type: 'date', required: false },
        { name: 'resolvida_em', type: 'date', required: false },
        { name: 'observacao', type: 'text', required: false, max: 500 },
        { name: 'created', type: 'autodate', onCreate: true, onUpdate: false },
        { name: 'updated', type: 'autodate', onCreate: true, onUpdate: true },
      ],
    })

    col.indexes = [
      'CREATE INDEX `idx_incons_status` ON `inconsistencias_conta` (`status`)',
      'CREATE INDEX `idx_incons_tipo` ON `inconsistencias_conta` (`tipo`)',
      'CREATE UNIQUE INDEX `idx_incons_alvo` ON `inconsistencias_conta` (`colecao_alvo`, `registro_id`, `tipo`)',
    ]

    app.save(col)

    // -------------------------------------------------------------------------
    // 3) Exceção legítima registrada como DADO
    //    99991008 Transitória a Pagar tem filha 99991010 e recebe lançamento
    //    de propósito. Em base vazia a lista vem vazia — não é erro.
    // -------------------------------------------------------------------------
    const achadas = app.findRecordsByFilter('plano_contas_itens', "codigo = '99991008'", '', 1, 0)
    if (achadas && achadas.length > 0) {
      const conta = achadas[0]
      conta.set('excecao_totalizadora', true)
      app.save(conta)
    }
  },

  (app) => {
    let col = null
    try {
      col = app.findCollectionByNameOrId('inconsistencias_conta')
    } catch (_) {
      col = null
    }
    if (col) {
      app.delete(col)
    }

    const plano = app.findCollectionByNameOrId('plano_contas_itens')
    if (plano.fields.getByName('excecao_totalizadora')) {
      plano.fields.removeByName('excecao_totalizadora')
      app.save(plano)
    }
  },
)
