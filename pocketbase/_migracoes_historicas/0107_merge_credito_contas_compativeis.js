/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // 1. Localizar registro de formas_pgto com nome "Credito"
    let formaCredito = null
    try {
      formaCredito = app.findFirstRecordByData('formas_pgto', 'nome', 'Credito')
    } catch (_) {
      try {
        formaCredito = app.findFirstRecordByData('formas_pgto', 'nome', 'Crédito')
      } catch (e) {
        console.warn(
          '[0107_merge_credito_contas_compativeis] Forma Credito nao encontrada por nome:',
          e,
        )
      }
    }

    if (!formaCredito) {
      try {
        formaCredito = app.findRecordById('formas_pgto', '1xb5mscbt2gggoz')
      } catch (e) {
        console.error('[0107_merge_credito_contas_compativeis] Registro Credito nao encontrado:', e)
        return
      }
    }

    // 2. Carregar todas as contas_pagamento ativas do tipo "Cartao Credito"
    const contasCartao = app.findRecordsByFilter(
      'contas_pagamento',
      "tipo = 'Cartao Credito' && ativo = true",
      'created',
      0,
      0,
    )

    const cartaoIds = contasCartao.map((c) => c.id)

    // 3. Obter contas_compativeis atuais da forma Credito
    let currentContas = []
    try {
      const raw = formaCredito.get('contas_compativeis')
      if (Array.isArray(raw)) {
        currentContas = raw
      } else if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) currentContas = parsed
        } catch (_) {
          currentContas = [raw]
        }
      }
    } catch (_) {
      currentContas = []
    }

    // Merge idempotente: preserva os existentes primeiro, acrescenta os ausentes ao final, sem duplicatas
    const seen = new Set(currentContas)
    const merged = [...currentContas]
    let addedCount = 0

    for (const id of cartaoIds) {
      if (!seen.has(id)) {
        seen.add(id)
        merged.push(id)
        addedCount++
      }
    }

    // 4. Só grava se algo mudou
    if (addedCount > 0) {
      formaCredito.set('contas_compativeis', merged)
      app.save(formaCredito)
      console.log(
        '[0107_merge_credito_contas_compativeis] Contas compativeis atualizadas com sucesso. IDs adicionados: ' +
          addedCount +
          '. Total agora: ' +
          merged.length,
      )
    } else {
      console.log(
        '[0107_merge_credito_contas_compativeis] Nenhuma conta nova para adicionar. Total atual mantido: ' +
          merged.length,
      )
    }
  },
  (app) => {
    // Rollback: restaura os 3 IDs originais caso revertido
    try {
      let formaCredito = null
      try {
        formaCredito = app.findFirstRecordByData('formas_pgto', 'nome', 'Credito')
      } catch (_) {
        try {
          formaCredito = app.findRecordById('formas_pgto', '1xb5mscbt2gggoz')
        } catch (_) {}
      }

      if (formaCredito) {
        formaCredito.set('contas_compativeis', [
          'ee5q7gpqkusc4vu',
          '6ek67fzifejfrzi',
          '6zme0yqcn8vcgvt',
        ])
        app.save(formaCredito)
      }
    } catch (_) {}
  },
)
