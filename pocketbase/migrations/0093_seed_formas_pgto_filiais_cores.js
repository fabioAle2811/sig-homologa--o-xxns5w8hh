/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // CHANGE 3:
    // Seed 7 records in formas_pgto (idempotent — check existence before inserting; contas_compativeis starts empty):
    // 1. nome "Boleto", cor "#3B82F6", ordem 1, ativo true
    // 2. nome "Credito", cor "#10B981", ordem 2, ativo true
    // 3. nome "Debito", cor "#F59E0B", ordem 3, ativo true
    // 4. nome "Dinheiro", cor "#EF4444", ordem 4, ativo true
    // 5. nome "PIX", cor "#8B5CF6", ordem 5, ativo true
    // 6. nome "Transferencia", cor "#111827", ordem 6, ativo true
    // 7. nome "Conta Fiado", cor "#FEE2E2", ordem 7, ativo true
    // All with bandeira empty, dias_fechamento empty.
    const formasPgtoCol = app.findCollectionByNameOrId('formas_pgto')

    const seedFormas = [
      { nome: 'Boleto', cor: '#3B82F6', ordem: 1, ativo: true },
      { nome: 'Credito', cor: '#10B981', ordem: 2, ativo: true },
      { nome: 'Debito', cor: '#F59E0B', ordem: 3, ativo: true },
      { nome: 'Dinheiro', cor: '#EF4444', ordem: 4, ativo: true },
      { nome: 'PIX', cor: '#8B5CF6', ordem: 5, ativo: true },
      { nome: 'Transferencia', cor: '#111827', ordem: 6, ativo: true },
      { nome: 'Conta Fiado', cor: '#FEE2E2', ordem: 7, ativo: true },
    ]

    for (const item of seedFormas) {
      try {
        app.findFirstRecordByData('formas_pgto', 'nome', item.nome)
        // already exists — skip
      } catch (_) {
        const record = new Record(formasPgtoCol)
        record.set('nome', item.nome)
        record.set('cor', item.cor)
        record.set('ordem', item.ordem)
        record.set('ativo', item.ativo)
        record.set('contas_compativeis', [])
        app.save(record)
      }
    }

    // CHANGE 4:
    // Populate cor_identificacao in filiais (field exists but is empty in all records):
    // - Santo Disco (id v14tbr3kz57k5xn): "#DC2626"
    // - Spazio Santo Disco (id alx0niqww620p6p): "#FACC15"
    // - BSide (id w1n3sddb1npjrwi): "#1E3A8A"
    // - Matriz GSD (id elhm9to6lwoi7ch): "#FFFFFF"
    const filiaisCores = [
      { id: 'v14tbr3kz57k5xn', cor: '#DC2626' },
      { id: 'alx0niqww620p6p', cor: '#FACC15' },
      { id: 'w1n3sddb1npjrwi', cor: '#1E3A8A' },
      { id: 'elhm9to6lwoi7ch', cor: '#FFFFFF' },
    ]

    for (const item of filiaisCores) {
      try {
        const filialRecord = app.findRecordById('filiais', item.id)
        filialRecord.set('cor_identificacao', item.cor)
        app.save(filialRecord)
      } catch (_) {
        // Fallback using raw query if findRecordById signature varies
        try {
          app
            .db()
            .newQuery('UPDATE filiais SET cor_identificacao = {:cor} WHERE id = {:id}')
            .bind({ cor: item.cor, id: item.id })
            .execute()
        } catch (__) {}
      }
    }
  },
  (app) => {
    // Rollback CHANGE 4: reset cor_identificacao to empty
    const filiaisIds = ['v14tbr3kz57k5xn', 'alx0niqww620p6p', 'w1n3sddb1npjrwi', 'elhm9to6lwoi7ch']
    for (const id of filiaisIds) {
      try {
        const filialRecord = app.findRecordById('filiais', id)
        filialRecord.set('cor_identificacao', '')
        app.save(filialRecord)
      } catch (_) {}
    }

    // Rollback CHANGE 3: remove seeded formas_pgto
    const formas = [
      'Boleto',
      'Credito',
      'Debito',
      'Dinheiro',
      'PIX',
      'Transferencia',
      'Conta Fiado',
    ]
    for (const nome of formas) {
      try {
        const record = app.findFirstRecordByData('formas_pgto', 'nome', nome)
        app.delete(record)
      } catch (_) {}
    }
  },
)
