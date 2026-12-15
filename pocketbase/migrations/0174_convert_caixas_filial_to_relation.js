/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0174: Converter caixas.filial de Select fixo para Relation com a coleção filiais
 *
 * 1. Adiciona o campo Text opcional filial_original em caixas.
 * 2. Lê os registros existentes em caixas (id e filial textual).
 * 3. Substitui o campo caixas.filial (Select) por RelationField apontando para a coleção filiais:
 *    - single (maxSelect: 1)
 *    - sem cascade delete (cascadeDelete: false)
 *    - required: false durante migração/opcional
 * 4. Backfill de conversão de dados:
 *    - Para cada registro existente de caixas, busca na coleção filiais o registro cujo nome seja igual
 *      ao texto armazenado (para os três nomes conhecidos 'Santo Disco', 'Spazio', 'BSide' e variantes).
 *    - Se encontrar o id da filial correspondente, atualiza filial = id.
 *    - Se não encontrar, seta filial = null e filial_original = texto original.
 * 5. Não toca em nenhuma outra coleção ou campo (lancamentos.filial e users.filial permanecem intactos).
 */

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const caixasCol = app.findCollectionByNameOrId('caixas')

    // 1. Ler todos os registros existentes de caixas para backfill
    let existingCaixas = []
    try {
      existingCaixas = app.db().newQuery('SELECT id, filial FROM caixas').all()
    } catch (_) {}

    // 2. Mapeamento de filiais por nome
    // Constrói mapa nome -> id (tanto exato quanto normalizado)
    const filialMap = {}
    try {
      const filiaisRecords = app.db().newQuery('SELECT id, nome FROM filiais').all()
      for (let i = 0; i < filiaisRecords.length; i++) {
        const row = filiaisRecords[i]
        const nome = (row.nome || '').toString().trim()
        filialMap[nome] = row.id

        // Mapeamentos conhecidos para resiliência:
        if (nome === 'Spazio Santo Disco') {
          filialMap['Spazio'] = row.id
        }
      }
    } catch (_) {}

    // 3. Adiciona campo Text opcional filial_original se ainda não existir
    if (!caixasCol.fields.getByName('filial_original')) {
      caixasCol.fields.add(
        new TextField({
          name: 'filial_original',
          required: false,
        }),
      )
    }

    // 4. Substitui o campo filial (Select) por RelationField apontando para filiais
    if (caixasCol.fields.getByName('filial')) {
      caixasCol.fields.removeByName('filial')
    }

    caixasCol.fields.add(
      new RelationField({
        name: 'filial',
        collectionId: filiaisCol.id,
        cascadeDelete: false,
        required: false,
        maxSelect: 1,
      }),
    )

    app.save(caixasCol)

    // 5. Backfill de dados
    for (let j = 0; j < existingCaixas.length; j++) {
      const cx = existingCaixas[j]
      const rawText = (cx.filial || '').toString().trim()
      let targetFilialId = filialMap[rawText]

      // Tenta fallbacks conhecidos caso o texto original seja Santo Disco, Spazio ou BSide
      if (!targetFilialId && rawText.toLowerCase().includes('spazio')) {
        targetFilialId = filialMap['Spazio'] || filialMap['Spazio Santo Disco']
      } else if (!targetFilialId && rawText.toLowerCase().includes('santo disco')) {
        targetFilialId = filialMap['Santo Disco']
      } else if (!targetFilialId && rawText.toLowerCase().includes('bside')) {
        targetFilialId = filialMap['BSide']
      }

      if (targetFilialId) {
        try {
          app
            .db()
            .newQuery(
              'UPDATE caixas SET filial = {:fid}, filial_original = {:orig} WHERE id = {:id}',
            )
            .bind({ fid: targetFilialId, orig: '', id: cx.id })
            .execute()
        } catch (_) {}
      } else if (rawText) {
        try {
          app
            .db()
            .newQuery("UPDATE caixas SET filial = '', filial_original = {:orig} WHERE id = {:id}")
            .bind({ orig: rawText, id: cx.id })
            .execute()
        } catch (_) {}
      }
    }
  },
  (app) => {
    try {
      const caixasCol = app.findCollectionByNameOrId('caixas')
      if (caixasCol.fields.getByName('filial_original')) {
        caixasCol.fields.removeByName('filial_original')
      }
      if (caixasCol.fields.getByName('filial')) {
        caixasCol.fields.removeByName('filial')
      }
      caixasCol.fields.add(
        new SelectField({
          name: 'filial',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        }),
      )
      app.save(caixasCol)
    } catch (_) {}
  },
)
