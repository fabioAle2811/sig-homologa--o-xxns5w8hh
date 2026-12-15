migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('plano_contas_itens')

    // 1. Verificar idempotência: se já existir conta com o nome exato "Transferencia entre Contas", não recriar
    let existing = null
    try {
      existing = app.findFirstRecordByData(
        'plano_contas_itens',
        'nome',
        'Transferencia entre Contas',
      )
    } catch (_) {
      existing = null
    }

    if (!existing) {
      // Também verifica com acentuação por segurança
      try {
        existing = app.findFirstRecordByData(
          'plano_contas_itens',
          'nome',
          'Transferência entre Contas',
        )
      } catch (_) {
        existing = null
      }
    }

    if (existing) {
      return
    }

    // 2. Encontrar nó pai no grupo TRANSITORIO (nível 2 ou nível 1)
    // Conforme estrutura existente: 5h23ekyz936qa1u (TRANSITÓRIA, codigo 99991001, nivel 2)
    let parentRec = null
    try {
      parentRec = app.findRecordById('plano_contas_itens', '5h23ekyz936qa1u')
    } catch (_) {
      try {
        parentRec = app.findFirstRecordByData('plano_contas_itens', 'codigo', 99991001)
      } catch (_) {
        try {
          parentRec = app.findFirstRecordByData('plano_contas_itens', 'codigo', 99991000)
        } catch (_) {}
      }
    }

    // Determinar o próximo código único >= 99991006
    let nextCodigo = 99991006
    try {
      const highestRows = app.findRecordsByFilter(
        'plano_contas_itens',
        'chave_contabil = 9999 || grupo = "TRANSITORIO"',
        '-codigo',
        1,
        0,
      )
      if (Array.isArray(highestRows) && highestRows.length > 0) {
        const topCod = Number(highestRows[0].get('codigo')) || 0
        if (topCod >= nextCodigo) {
          nextCodigo = topCod + 1
        }
      }
    } catch (_) {}

    const parentId = parentRec ? parentRec.id : ''
    const parentCodigo = parentRec ? Number(parentRec.get('codigo')) || 99991001 : 99991001
    const parentNome = parentRec ? String(parentRec.get('nome') || 'TRANSITÓRIA') : 'TRANSITÓRIA'

    const rec = new Record(col)
    rec.set('chave_contabil', 9999)
    rec.set('chave_nome', 'TRANSITORIA')
    rec.set('codigo', nextCodigo)
    rec.set('nome', 'Transferencia entre Contas')
    rec.set('nivel', 3)
    rec.set('natureza', 'Transitoria')
    rec.set('grupo', 'TRANSITORIO')
    rec.set('conta_pai', parentId)
    rec.set('conta_pai_codigo', parentCodigo)
    rec.set('conta_pai_nome', parentNome)
    rec.set('ordem', 1)
    rec.set('ativo', true)
    rec.set('habilita_compromissos', false)
    rec.set('origem_tipo', 'manual')
    rec.set('origem_id', '')
    rec.set('tipo', 'Analitica')
    rec.set('unidade_padrao', 'kzc1v8iajckfcez')

    app.save(rec)
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByData(
        'plano_contas_itens',
        'nome',
        'Transferencia entre Contas',
      )
      if (rec) {
        app.delete(rec)
      }
    } catch (_) {}
  },
)
