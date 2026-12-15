/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0295 — Regra CERBERO: CAD-PLANO-CHAVE + coleção depara_mogo.
 *
 * Desenho aprovado pelo Fábio (22/10/2026): "TUDO começa no Plano de Contas.
 * Nada é criado sem vínculo com o Plano. Pelo código-chave do Plano fica
 * direto, nada de ponte normalizadora."
 *
 * PARTE 1 — Regra CERBERO CAD-PLANO-CHAVE:
 *   skus/produtos só nascem com codigo = conta N4 Analítica ATIVA existente
 *   no plano_contas_itens (guard cadastros_plano_guard.js). O pai (N3) é
 *   derivado pelo código (conta_pai da conta), nunca por nome. Espelho
 *   bidirecional (origem_tipo/origem_id) é criado automaticamente.
 *
 * PARTE 2 — Coleção depara_mogo (a ÚNICA ponte por nome, curada):
 *   nome exato do Mogo → codigo_plano (chave de execução). Cada entrada tem
 *   confiabilidade (exato | revisado | pendente) e auditoria. O runtime de
 *   ingest faz lookup EXATO por nome; sem entrada = fila de revisão.
 *   Idempotente por (modulo, titulo) na regra e por nome na coleção.
 */

migrate(
  (app) => {
    console.log('[migration 0295] CAD-PLANO-CHAVE + depara_mogo...')

    // ---------- PARTE 1: regra CERBERO ----------
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const versaoOrigem = 'v0.0.1301'

    const def = {
      modulo: 'Cadastros',
      titulo: 'Cadastros: TUDO começa no Plano de Contas (código-chave único)',
      regra:
        'DADO um sku ou produto sendo criado, QUANDO o campo codigo não corresponder a uma conta N4 Analítica ATIVA já existente em plano_contas_itens, ENTÃO bloqueia (400): crie a conta N4 primeiro. O plano_conta_pai é derivado PELO CÓDIGO (conta_pai da conta N4), nunca por nome; o espelho bidirecional (origem_tipo/origem_id) é criado automaticamente; e é bloqueada a criação se o espelho da conta apontar para item de código diferente. O código do Plano é a CHAVE ÚNICA de skus, produtos e contas — sem ponte normalizadora de nomes no runtime. A única ponta por nome admitida é o depara_mogo (mapa curado nome Mogo → codigo_plano, com confiabilidade e fila de revisão).',
      status: 'Ativa',
      origem: versaoOrigem,
      filial: '',
      termoBusca: 'TUDO começa no Plano',
    }

    let existing = null
    try {
      existing = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:termoBusca})',
        { modulo: def.modulo, titulo: def.titulo, termoBusca: def.termoBusca },
      )
    } catch (_) {
      existing = null
    }

    if (existing) {
      existing.set('modulo', def.modulo)
      existing.set('titulo', def.titulo)
      existing.set('regra', def.regra)
      existing.set('status', def.status)
      existing.set('origem', def.origem)
      existing.set('filial', def.filial)
      app.save(existing)
      console.log('[migration 0295] Regra CERBERO atualizada: ' + existing.id)
    } else {
      const nova = new Record(regrasCol, {
        modulo: def.modulo,
        titulo: def.titulo,
        regra: def.regra,
        status: def.status,
        origem: def.origem,
        filial: def.filial,
      })
      app.save(nova)
      console.log('[migration 0295] Regra CERBERO criada: ' + nova.id)
    }

    // ---------- PARTE 2: coleção depara_mogo ----------
    let col = null
    try {
      col = app.findCollectionByNameOrId('depara_mogo')
    } catch (_) {
      col = null
    }
    if (col) {
      console.log('[migration 0295] depara_mogo já existe — nada a fazer')
      return
    }

    const novaCol = new Collection({
      name: 'depara_mogo',
      type: 'base',
      listRule: '@request.auth.id != ""',
      viewRule: '@request.auth.id != ""',
      createRule: '@request.auth.id != ""',
      updateRule: '@request.auth.id != ""',
      deleteRule: '@request.auth.id != ""',
      fields: [
        { type: 'text', name: 'nome_mogo', required: true, max: 200 },
        { type: 'number', name: 'codigo_plano', required: true, onlyInt: true },
        {
          type: 'select',
          name: 'confiabilidade',
          required: true,
          maxSelect: 1,
          values: ['exato', 'revisado', 'pendente'],
        },
        { type: 'number', name: 'usos', onlyInt: true },
        { type: 'text', name: 'filial', max: 60 },
        { type: 'text', name: 'origem_captura', max: 60 },
        { type: 'text', name: 'observacao', max: 300 },
        { type: 'bool', name: 'ativo' },
        { type: 'autodate', name: 'created', onCreate: true },
        { type: 'autodate', name: 'updated', onCreate: true, onUpdate: true },
      ],
      indexes: [
        'CREATE UNIQUE INDEX idx_depara_mogo_nome ON depara_mogo (nome_mogo)',
        'CREATE INDEX idx_depara_mogo_codigo ON depara_mogo (codigo_plano)',
        'CREATE INDEX idx_depara_mogo_conf ON depara_mogo (confiabilidade)',
      ],
    })
    app.save(novaCol)
    console.log('[migration 0295] Coleção depara_mogo criada')
  },
  (app) => {
    // Down: remove a regra e a coleção
    try {
      const regra = app.findFirstRecordByFilter('regras_negocio', 'titulo = {:t}', {
        t: 'Cadastros: TUDO começa no Plano de Contas (código-chave único)',
      })
      if (regra) app.delete(regra)
    } catch (_) {}
    try {
      const col = app.findCollectionByNameOrId('depara_mogo')
      app.delete(col)
    } catch (_) {}
  },
)
