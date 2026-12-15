/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0311: Converter lancamentos.filial de select para relation e reparar dados
 *
 * ESCOPO ESTREITO:
 * - Converter SOMENTE o campo filial da coleção lancamentos de select para relation única apontando para filiais.
 * - Manter required: true e nome 'filial'.
 * - Não remover, renomear, recriar nem reordenar nenhum outro campo.
 * - Não tocar nas rules da coleção.
 * - Reparo de dados via UPDATE SQL direto (sem disparar hooks).
 * - Sem try/catch silencioso no schema: falha visível com erro nomeando a coleção e o campo exatos.
 * - Resumo com contagens (convertidos, ja_corretos, nao_mapeados) e listagem de não-mapeados.
 */

migrate(
  (app) => {
    const filiaisCol = app.findCollectionByNameOrId('filiais')
    const lancamentosCol = app.findCollectionByNameOrId('lancamentos')

    // =========================================================================
    // PASSO 1A: Conversão de Schema
    // =========================================================================
    const filialField = lancamentosCol.fields.getByName('filial')
    if (!filialField) {
      throw new Error(
        "[0311] Coleção 'lancamentos' campo 'filial': campo não encontrado para conversão de schema.",
      )
    }

    const fieldType = typeof filialField.type === 'function' ? filialField.type() : filialField.type

    if (fieldType === 'select') {
      const wasRequired =
        typeof filialField.required === 'function'
          ? !!filialField.required()
          : !!filialField.required

      // Substitui campo select por relation única apontando para filiais
      lancamentosCol.fields.removeByName('filial')
      lancamentosCol.fields.add(
        new RelationField({
          name: 'filial',
          collectionId: filiaisCol.id,
          cascadeDelete: false,
          required: wasRequired,
          maxSelect: 1,
        }),
      )

      try {
        app.save(lancamentosCol)
      } catch (errSave) {
        throw new Error(
          "[0311] Falha ao salvar alteração de schema na coleção 'lancamentos', campo 'filial': " +
            (errSave && errSave.message ? errSave.message : String(errSave)),
        )
      }
      console.log(
        "[0311] Campo 'filial' da coleção 'lancamentos' convertido com sucesso de select para relation (target: filiais, required: " +
          wasRequired +
          ').',
      )
    } else if (fieldType === 'relation') {
      console.log(
        "[0311] Campo 'filial' da coleção 'lancamentos' já é relation única. Pulando conversão de schema.",
      )
    } else {
      throw new Error(
        "[0311] Coleção 'lancamentos' campo 'filial': tipo inesperado '" +
          fieldType +
          "', esperava 'select' ou 'relation'.",
      )
    }

    // =========================================================================
    // PASSO 1B: Reparo de Dados via UPDATE SQL Direto
    // =========================================================================
    // 1. Mapear filiais existentes por ID e por nomes normalizados
    function normalizeStr(s) {
      if (!s) return ''
      return String(s)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
    }

    const filiaisRecords = app.findRecordsByFilter('filiais', '', '', 0, 0)
    const validFilialIds = {}
    const nameMap = {}

    let santoDiscoId = ''
    let spazioId = ''
    let bsideId = ''

    for (let i = 0; i < filiaisRecords.length; i++) {
      const rec = filiaisRecords[i]
      const fid = String(rec.id || '').trim()
      if (!fid) continue

      validFilialIds[fid] = true

      const nNome = normalizeStr(rec.getString('nome'))
      const nFantasia = normalizeStr(rec.getString('nome_fantasia'))
      const nRazao = normalizeStr(rec.getString('razao_social'))

      if (nNome) nameMap[nNome] = fid
      if (nFantasia) nameMap[nFantasia] = fid
      if (nRazao) nameMap[nRazao] = fid

      if (nNome.indexOf('spazio') !== -1 || nFantasia.indexOf('spazio') !== -1) {
        spazioId = fid
      } else if (nNome.indexOf('santo disco') !== -1 && nNome.indexOf('spazio') === -1) {
        santoDiscoId = fid
      } else if (nNome.indexOf('bside') !== -1) {
        bsideId = fid
      }
    }

    // Mapeamentos de grafias legadas explícitas
    nameMap['santo disco'] = santoDiscoId || nameMap['santo disco']
    nameMap['spazio'] = spazioId || nameMap['spazio'] || nameMap['spazio santo disco']
    nameMap['spazio santo disco'] = spazioId || nameMap['spazio santo disco']
    nameMap['bside'] = bsideId || nameMap['bside']

    function resolveFilial(val) {
      if (!val || typeof val !== 'string') return null
      const trimmed = val.trim()
      if (!trimmed) return null

      // Já é ID válido
      if (validFilialIds[trimmed]) {
        return trimmed
      }

      const norm = normalizeStr(trimmed)
      if (nameMap[norm]) {
        return nameMap[norm]
      }

      // Fallbacks contextuais case-insensitive por substring
      if (norm.indexOf('spazio') !== -1) {
        return spazioId || nameMap['spazio'] || null
      }
      if (norm.indexOf('santo disco') !== -1 || norm === 'santo') {
        return santoDiscoId || nameMap['santo disco'] || null
      }
      if (norm.indexOf('bside') !== -1) {
        return bsideId || nameMap['bside'] || null
      }

      return null
    }

    // 2. Ler todos os registros de lancamentos
    const lancamentosRecords = app.findRecordsByFilter('lancamentos', '', '', 0, 0)

    let convertidos = 0
    let jaCorretos = 0
    let naoMapeados = 0
    const naoMapeadosList = []

    for (let j = 0; j < lancamentosRecords.length; j++) {
      const rec = lancamentosRecords[j]
      const rowId = String(rec.id || '')
      const currentVal = String(rec.getString('filial') || '').trim()

      if (validFilialIds[currentVal]) {
        jaCorretos++
        continue
      }

      const resolvedId = resolveFilial(currentVal)
      if (resolvedId && resolvedId !== currentVal) {
        app
          .db()
          .newQuery('UPDATE lancamentos SET filial = {:fid} WHERE id = {:id}')
          .bind({ fid: resolvedId, id: rowId })
          .execute()
        convertidos++
      } else {
        // Não resolveu com certeza: deixa intocado e registra
        naoMapeados++
        naoMapeadosList.push({ id: rowId, filial: currentVal })
      }
    }

    // =========================================================================
    // PASSO 1C: Visibilidade e Log de Resumo
    // =========================================================================
    console.log(
      '[0311_converter_lancamentos_filial_relation] Resumo: convertidos=' +
        convertidos +
        ', ja_corretos=' +
        jaCorretos +
        ', nao_mapeados=' +
        naoMapeados,
    )

    if (naoMapeados > 0) {
      for (let k = 0; k < naoMapeadosList.length; k++) {
        const item = naoMapeadosList[k]
        console.log(
          '[0311_converter_lancamentos_filial_relation] Nao-mapeado id=' +
            item.id +
            ', filial="' +
            item.filial +
            '"',
        )
      }
    }
  },
  (app) => {
    // Reverter de relation para select se necessário
    const col = app.findCollectionByNameOrId('lancamentos')
    const field = col.fields.getByName('filial')
    const fieldType = field ? (typeof field.type === 'function' ? field.type() : field.type) : null
    if (field && fieldType === 'relation') {
      col.fields.removeByName('filial')
      col.fields.add(
        new SelectField({
          name: 'filial',
          required: true,
          values: ['Santo Disco', 'Spazio', 'BSide'],
          maxSelect: 1,
        }),
      )
      app.save(col)
    }
  },
)
