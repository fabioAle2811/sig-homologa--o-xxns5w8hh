/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0307: Padronizar campo filial para ID da coleção filiais
 *
 * 1. Converte o campo 'filial' nas coleções que tinham SelectField ('lancamentos', 'vendas', 'recebiveis', 'ifood_fin_events', 'clientes_alias')
 *    para RelationField apontando para a coleção 'filiais'.
 * 2. Atualiza lancamentos.listRule e viewRule para permitir matching tanto por id quanto por filial.nome contra users.filial.
 * 3. Migra dados existentes nas coleções (lancamentos, vendas, vendas_itens, recebiveis, ifood_fin_events, clientes_alias, rateio_padrao, depara_mogo, movimentacoes_estoque, caixas)
 *    substituindo nomes ("Santo Disco", "Spazio", "Spazio Santo Disco", "BSide", "Matriz GSD") pelo ID correspondente de filiais.
 * 4. Idempotente: valores que já são IDs válidos de filial ficam intocados. Valores não reconhecidos ficam intocados.
 */

migrate(
  (app) => {
    function normalizeStr(s) {
      if (!s) return ''
      return String(s)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
    }

    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const filiaisRecords = app.findRecordsByFilter('filiais', '', '', 0, 0)

    const validIdSet = {}
    const nameToIdMap = {}
    let santoDiscoId = ''
    let spazioId = ''
    let bsideId = ''
    let matrizGsdId = ''

    for (let i = 0; i < filiaisRecords.length; i++) {
      const f = filiaisRecords[i]
      const fid = f.id
      validIdSet[fid] = true

      const nNome = normalizeStr(f.getString('nome'))
      const nFantasia = normalizeStr(f.getString('nome_fantasia'))
      const nRazao = normalizeStr(f.getString('razao_social'))

      if (nNome) nameToIdMap[nNome] = fid
      if (nFantasia) nameToIdMap[nFantasia] = fid
      if (nRazao) nameToIdMap[nRazao] = fid

      if (nNome.includes('spazio') || nFantasia.includes('spazio')) {
        spazioId = fid
      } else if (nNome.includes('santo disco') && !nNome.includes('spazio')) {
        santoDiscoId = fid
      } else if (nNome.includes('bside')) {
        bsideId = fid
      } else if (nNome.includes('matriz')) {
        matrizGsdId = fid
      }
    }

    function resolveFilialId(val) {
      if (!val || typeof val !== 'string') return null
      const trimmed = val.trim()
      if (!trimmed) return null
      if (validIdSet[trimmed]) return trimmed // Já é id válido

      const norm = normalizeStr(trimmed)
      if (nameToIdMap[norm]) return nameToIdMap[norm]

      // Fallback por prefixos / nomes curtos
      if (norm.startsWith('spazio') || norm.includes('spazio')) {
        return spazioId || nameToIdMap['spazio santo disco'] || null
      }
      if (norm.startsWith('santo disco') || norm === 'santo' || norm.includes('santo disco')) {
        return santoDiscoId || nameToIdMap['santo disco'] || null
      }
      if (norm.startsWith('bside') || norm.includes('bside')) {
        return bsideId || nameToIdMap['bside'] || null
      }
      if (norm.startsWith('matriz') || norm.includes('matriz gsd')) {
        return matrizGsdId || nameToIdMap['matriz gsd'] || null
      }

      return null
    }

    // 1. Converter schema das coleções com SelectField para RelationField
    const selectCollections = [
      'lancamentos',
      'vendas',
      'recebiveis',
      'ifood_fin_events',
      'clientes_alias',
    ]
    for (let c = 0; c < selectCollections.length; c++) {
      const colName = selectCollections[c]
      try {
        const col = app.findCollectionByNameOrId(colName)
        const field = col.fields.getByName('filial')
        if (field && field.type === 'select') {
          col.fields.removeByName('filial')
          col.fields.add(
            new RelationField({
              name: 'filial',
              collectionId: filiaisCol.id,
              cascadeDelete: false,
              required: false,
              maxSelect: 1,
            }),
          )
          if (colName === 'lancamentos') {
            col.listRule =
              "@request.auth.id != '' && (@request.auth.role = 'Admin' || (@collection.users.id ?= @request.auth.id && (@collection.users.filial ?~ filial || @collection.users.filial ?~ filial.nome || filial.nome ?~ @collection.users.filial)))"
            col.viewRule = col.listRule
          }
          app.save(col)
        }
      } catch (errSchema) {
        console.error(
          '[0307_padronizar_filial_id] Erro alterando schema de ' + colName + ':',
          errSchema,
        )
      }
    }

    // 2. Migrar dados nas tabelas afetadas
    const targetTables = [
      'lancamentos',
      'vendas',
      'vendas_itens',
      'recebiveis',
      'ifood_fin_events',
      'clientes_alias',
      'rateio_padrao',
      'depara_mogo',
      'movimentacoes_estoque',
      'caixas',
    ]

    const summary = {}

    for (let t = 0; t < targetTables.length; t++) {
      const table = targetTables[t]
      let migrated = 0
      let semMatch = 0
      try {
        const rows = app.findRecordsByFilter(table, 'filial != ""', '', 0, 0)

        for (let r = 0; r < rows.length; r++) {
          const row = rows[r]
          const rawFilial = row.getString('filial')
          const targetId = resolveFilialId(rawFilial)
          if (targetId && targetId !== rawFilial) {
            app
              .db()
              .newQuery('UPDATE ' + table + ' SET filial = {:targetId} WHERE id = {:id}')
              .bind({ targetId: targetId, id: row.id })
              .execute()
            migrated++
          } else if (!targetId && rawFilial) {
            semMatch++
          }
        }
        summary[table] = { migrados: migrated, semMatch: semMatch, total: rows.length }
      } catch (errTable) {
        console.error('[0307_padronizar_filial_id] Erro migrando tabela ' + table + ':', errTable)
        summary[table] = 'erro: ' + errTable
      }
    }

    console.log('[0307_padronizar_filial_id] Resumo de migração: ' + JSON.stringify(summary))
  },
  (app) => {
    // Revert se necessário
  },
)
