/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0278: Campo origem_cadastro em fornecedores, backfill da assinatura
 * de criação automática (sistema), verificação cruzada com nfe_recebimentos_automaticos
 * e registro da regra CERBERO em regras_negocio.
 *
 * STEP 1: Adiciona campo origem_cadastro (Select, valores ['manual', 'sistema'],
 *         maxSelect: 1, required: false, sem default no banco).
 *
 * STEP 2: Backfill idempotente nos registros com origem_cadastro vazia:
 *         Assinatura do hook:
 *         - razao_social preenchida E idêntica a nome
 *         - email vazio
 *         - contato vazio
 *         - telefone vazio
 *         - contato2 vazio
 *         - tipos_favorecido vazio (campo tipos/perfis vazio)
 *         - isCliente !== true
 *         - isFuncionario !== true
 *         - plano_contas_padrao vazio
 *         - planos_contas vazio
 *         - documento_padrao vazio
 *         - meio_pagamento_padrao vazio
 *         Se bater: origem_cadastro = 'sistema'.
 *         Senão: mantém vazio.
 *         Cross-check informativo: quantos carimbados com sistema têm nome referenciado
 *         no campo texto 'fornecedor' de nfe_recebimentos_automaticos.
 *         Logs em PT-BR.
 *
 * STEP 6: Regra CERBERO em regras_negocio:
 *         modulo: 'Favorecidos'
 *         titulo: 'Origem de cadastro: carimbo manual ou sistema em favorecidos'
 *         status: 'Ativa'
 *         origem: 'v0.0.1223'
 *         regra: 'DADO um novo registro na coleção fornecedores, QUANDO ele nasce pela tela, ENTÃO origem_cadastro recebe manual por padrão, e QUANDO ele nasce por caminho automático, como o hook de NF-e ou o consolidador de vendas, ENTÃO origem_cadastro recebe sistema, e o carimbo nunca é alterado em atualizações posteriores.'
 */

migrate(
  (app) => {
    // -------------------------------------------------------------
    // STEP 1 — SCHEMA: adicionar campo origem_cadastro em fornecedores
    // -------------------------------------------------------------
    const colFornecedores = app.findCollectionByNameOrId('fornecedores')

    let fieldOrigem = null
    try {
      fieldOrigem = colFornecedores.fields.getByName('origem_cadastro')
    } catch (_) {}

    if (!fieldOrigem) {
      colFornecedores.fields.add(
        new SelectField({
          name: 'origem_cadastro',
          required: false,
          values: ['manual', 'sistema'],
          maxSelect: 1,
        }),
      )
      app.save(colFornecedores)
    }

    // -------------------------------------------------------------
    // STEP 2 — BACKFILL: assinatura do hook em fornecedores
    // -------------------------------------------------------------
    function cleanStr(v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    function isJsonArrayEmpty(val) {
      if (!val) return true
      if (Array.isArray(val)) return val.length === 0
      if (typeof val === 'string') {
        const s = val.trim()
        if (s === '' || s === '[]' || s === 'null' || s === '{}') return true
        try {
          const parsed = JSON.parse(s)
          if (Array.isArray(parsed)) return parsed.length === 0
        } catch (_) {}
      }
      return false
    }

    function isPerfisEmpty(rec) {
      // Checa campo perfis (relation) e tipos se existir
      const p = rec.get('perfis')
      if (Array.isArray(p) && p.length > 0) return false
      if (typeof p === 'string' && p.trim() !== '') return false

      let t = null
      try {
        t = rec.get('tipos')
      } catch (_) {}
      if (Array.isArray(t) && t.length > 0) return false
      if (typeof t === 'string' && t.trim() !== '') return false

      const display = cleanStr(rec.getString('perfis_display'))
      // perfis_display pode estar preenchido como "Sem perfil" por migrações legadas antigas
      if (display !== '' && display !== 'Sem perfil') return false

      return true
    }

    // Busca fornecedores cuja origem_cadastro ainda não está preenchida
    const fornecedores = app.findRecordsByFilter(
      'fornecedores',
      'origem_cadastro = "" || origem_cadastro = null',
      'created',
      0,
      0,
    )

    let stampedCount = 0
    let emptyCount = 0
    const stampedNames = []

    for (let i = 0; i < fornecedores.length; i++) {
      const rec = fornecedores[i]

      const nome = cleanStr(rec.getString('nome'))
      const razao = cleanStr(rec.getString('razao_social'))
      const email = cleanStr(rec.getString('email'))
      const contato = cleanStr(rec.getString('contato'))
      const telefone = cleanStr(rec.getString('telefone'))
      const contato2 = cleanStr(rec.getString('contato2'))
      const isCliente = rec.getBool('isCliente') === true
      const isFuncionario = rec.getBool('isFuncionario') === true
      const planoPadrao = cleanStr(rec.getString('plano_contas_padrao'))
      const planosContas = rec.get('planos_contas')
      const docPadrao = cleanStr(rec.getString('documento_padrao'))
      const meioPgtoPadrao = cleanStr(rec.getString('meio_pagamento_padrao'))

      const signatureMatches =
        razao !== '' &&
        razao === nome &&
        email === '' &&
        contato === '' &&
        telefone === '' &&
        contato2 === '' &&
        isPerfisEmpty(rec) &&
        !isCliente &&
        !isFuncionario &&
        planoPadrao === '' &&
        isJsonArrayEmpty(planosContas) &&
        docPadrao === '' &&
        meioPgtoPadrao === ''

      if (signatureMatches) {
        rec.set('origem_cadastro', 'sistema')
        app.save(rec)
        stampedCount++
        if (nome) stampedNames.push(nome)
      } else {
        emptyCount++
      }
    }

    // Cross-check informativo em nfe_recebimentos_automaticos pelo campo texto 'fornecedor'
    let crossCheckCount = 0
    if (stampedNames.length > 0) {
      // Monta conjunto único de nomes carimbados em minúsculas normalizadas
      const normalizedStamped = {}
      for (let s = 0; s < stampedNames.length; s++) {
        normalizedStamped[stampedNames[s].toLowerCase().trim()] = true
      }

      try {
        const recebimentos = app.findRecordsByFilter(
          'nfe_recebimentos_automaticos',
          'fornecedor != "" && fornecedor != null',
          '',
          0,
          0,
        )
        const matchedNames = {}
        for (let r = 0; r < recebimentos.length; r++) {
          const fn = cleanStr(recebimentos[r].getString('fornecedor')).toLowerCase()
          if (fn && normalizedStamped[fn]) {
            matchedNames[fn] = true
          }
        }
        crossCheckCount = Object.keys(matchedNames).length
      } catch (errCross) {
        console.error('[0278_origem_cadastro] Erro no cross-check de recebimentos:', errCross)
      }
    }

    console.log(
      `[0278_origem_cadastro] Backfill concluído: ${stampedCount} registro(s) carimbado(s) como 'sistema', ` +
        `${emptyCount} mantido(s) com origem_cadastro vazia. ` +
        `Confirmação cruzada com nfe_recebimentos_automaticos: ${crossCheckCount} nome(s) coincidente(s).`,
    )

    // -------------------------------------------------------------
    // STEP 6 — CERBERO: sincronização de regra em regras_negocio
    // -------------------------------------------------------------
    const colRegras = app.findCollectionByNameOrId('regras_negocio')
    const tituloRegra = 'Origem de cadastro: carimbo manual ou sistema em favorecidos'

    let regraExistente = null
    try {
      regraExistente = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: tituloRegra,
      })
    } catch (_) {}

    if (!regraExistente) {
      const novaRegra = new Record(colRegras)
      novaRegra.set('modulo', 'Favorecidos')
      novaRegra.set('titulo', tituloRegra)
      novaRegra.set('status', 'Ativa')
      novaRegra.set('origem', 'v0.0.1223')
      novaRegra.set(
        'regra',
        'DADO um novo registro na coleção fornecedores, QUANDO ele nasce pela tela, ENTÃO origem_cadastro recebe manual por padrão, e QUANDO ele nasce por caminho automático, como o hook de NF-e ou o consolidador de vendas, ENTÃO origem_cadastro recebe sistema, e o carimbo nunca é alterado em atualizações posteriores.',
      )
      novaRegra.set('filial', '')
      app.save(novaRegra)
      console.log(`[0278_origem_cadastro] Regra CERBERO inserida com sucesso: "${tituloRegra}".`)
    } else {
      console.log(`[0278_origem_cadastro] Regra CERBERO já existente: "${tituloRegra}".`)
    }
  },
  (app) => {
    // Reversão
    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const regra = app.findFirstRecordByFilter(colRegras, 'titulo = {:t}', {
        t: 'Origem de cadastro: carimbo manual ou sistema em favorecidos',
      })
      if (regra) app.delete(regra)
    } catch (_) {}

    try {
      const colFornecedores = app.findCollectionByNameOrId('fornecedores')
      const f = colFornecedores.fields.getByName('origem_cadastro')
      if (f) {
        colFornecedores.fields.remove(f)
        app.save(colFornecedores)
      }
    } catch (_) {}
  },
)
