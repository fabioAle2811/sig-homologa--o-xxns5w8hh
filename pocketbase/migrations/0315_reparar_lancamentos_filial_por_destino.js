/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0315: Reparo de dados em lancamentos — filial preenchida a partir do destino
 *
 * ESCOPO ESTREITO (DATA ONLY):
 * - Não altera schema de nenhuma coleção.
 * - Lê todos os registros de lancamentos cujo campo filial é vazio, nulo ou em branco.
 * - Resolve a filial canônica a partir do campo destino (case-insensitive, trimmed, aliases legados).
 * - Quando resolve para exatamente uma filial, atualiza SOMENTE o campo filial via UPDATE SQL direto.
 * - Nunca adivinha: se destino for vazio, nulo ou ambíguo, não escreve nada e registra como não-mapeado.
 * - Falha visível em caso de erro no schema read ou no update SQL direto.
 * - Log de resumo com repaired, already_correct, unmapped e listagem de não-mapeados.
 */

migrate(
  (app) => {
    // 1. Carregar filiais e construir mapa de resolução dinâmico
    let filiaisRecords
    try {
      filiaisRecords = app.findRecordsByFilter('filiais', '', '', 0, 0)
    } catch (errFiliais) {
      throw new Error(
        "[0315] Falha ao ler coleção 'filiais': " +
          (errFiliais && errFiliais.message ? errFiliais.message : String(errFiliais)),
      )
    }

    function normalizeStr(s) {
      if (!s) return ''
      return String(s)
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/\s+/g, ' ')
    }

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

    // Mapeamentos de grafias legadas explícitas aceitas por nome
    if (santoDiscoId) {
      nameMap['santo disco'] = santoDiscoId
    }
    if (spazioId) {
      nameMap['spazio'] = spazioId
      nameMap['spazio santo disco'] = spazioId
    }
    if (bsideId) {
      nameMap['bside'] = bsideId
    }

    function resolveFilial(val) {
      if (!val || typeof val !== 'string') return null
      const trimmed = val.trim()
      if (!trimmed) return null

      // Se já for ID válido
      if (validFilialIds[trimmed]) {
        return trimmed
      }

      const norm = normalizeStr(trimmed)
      if (!norm) return null

      if (nameMap[norm]) {
        return nameMap[norm]
      }

      // Fallbacks contextuais sem ambiguidade
      const candidates = []
      if (spazioId && (norm === 'spazio' || norm.indexOf('spazio') !== -1)) {
        if (candidates.indexOf(spazioId) === -1) candidates.push(spazioId)
      }
      if (
        santoDiscoId &&
        (norm === 'santo disco' ||
          (norm.indexOf('santo disco') !== -1 && norm.indexOf('spazio') === -1))
      ) {
        if (candidates.indexOf(santoDiscoId) === -1) candidates.push(santoDiscoId)
      }
      if (bsideId && (norm === 'bside' || norm.indexOf('bside') !== -1)) {
        if (candidates.indexOf(bsideId) === -1) candidates.push(bsideId)
      }

      if (candidates.length === 1) {
        return candidates[0]
      }

      return null
    }

    // 2. Ler todos os registros de lancamentos
    let lancamentosRecords
    try {
      lancamentosRecords = app.findRecordsByFilter('lancamentos', '', '', 0, 0)
    } catch (errLanc) {
      throw new Error(
        "[0315] Falha ao ler coleção 'lancamentos': " +
          (errLanc && errLanc.message ? errLanc.message : String(errLanc)),
      )
    }

    let repairedCount = 0
    let alreadyCorrectCount = 0
    let unmappedCount = 0
    const unmappedList = []

    for (let j = 0; j < lancamentosRecords.length; j++) {
      const rec = lancamentosRecords[j]
      const rowId = String(rec.id || '')
      const currentFilial = String(rec.getString('filial') || '').trim()

      // Já possui filial válida vinculada
      if (validFilialIds[currentFilial]) {
        alreadyCorrectCount++
        continue
      }

      // Se filial está em branco / nula (ou não é filial válida)
      const destinoVal = String(rec.getString('destino') || '').trim()
      const resolvedId = resolveFilial(destinoVal)

      if (resolvedId && validFilialIds[resolvedId]) {
        try {
          app
            .db()
            .newQuery('UPDATE lancamentos SET filial = {:fid} WHERE id = {:id}')
            .bind({ fid: resolvedId, id: rowId })
            .execute()
        } catch (errUpdate) {
          throw new Error(
            "[0315] Falha no reparo do registro id='" +
              rowId +
              "': " +
              (errUpdate && errUpdate.message ? errUpdate.message : String(errUpdate)),
          )
        }
        repairedCount++
      } else {
        // Não foi possível resolver destino com exatidão: nunca inventar
        unmappedCount++
        unmappedList.push({
          id: rowId,
          destino: destinoVal,
          ativo: typeof rec.getBool === 'function' ? rec.getBool('ativo') : !!rec.get('ativo'),
          data: String(rec.getString('data') || ''),
        })
      }
    }

    // 3. Log de visibilidade
    console.log(
      '[0315_reparar_lancamentos_filial_por_destino] Resumo: repaired=' +
        repairedCount +
        ', already_correct=' +
        alreadyCorrectCount +
        ', unmapped=' +
        unmappedCount,
    )

    if (unmappedCount > 0) {
      for (let k = 0; k < unmappedList.length; k++) {
        const u = unmappedList[k]
        console.log(
          '[0315_reparar_lancamentos_filial_por_destino] Unmapped id=' +
            u.id +
            ', destino="' +
            u.destino +
            '", data=' +
            u.data +
            ', ativo=' +
            u.ativo,
        )
      }
    }
  },
  (app) => {
    // Data repair forward-only
  },
)
