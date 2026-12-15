// Server-side route: POST /api/backend/v1/import-batch
// Importação em lote de SKUs e Grupos vinda da planilha.
// Processa tudo no servidor (sem chamadas HTTP por linha) evitando o erro
// 429 "Too Many Requests" que ocorria ao criar cada registro pelo SDK no
// frontend. A inserção é idempotente (upsert por chave natural: `codigo`
// para skus, `cod_grupo` para grupos) e os erros são registrados em
// `import_erros` diretamente pelo backend.
//
// Body esperado:
// {
//   "skus":    [ { cod_chave, chave, cod_grupo, grupo, codigo, item, _linha, _arquivo }, ... ],
//   "grupos":  [ { cod_chave, chave, cod_grupo, grupo, itens_de, itens_ate, limite_itens, _linha, _arquivo }, ... ]
// }
// Os campos `_linha` e `_arquivo` são opcionais e usados apenas para o log
// de erros. Os campos numéricos aceitam string ou número.
//
// Resposta 200:
// {
//   "skus":   { inserted, updated, failed },
//   "grupos": { inserted, updated, failed },
//   "errors": [ { tipo, linha, motivo, dados, arquivo } ]  // espelha o que foi gravado em import_erros
// }
routerAdd(
  'POST',
  '/backend/v1/import-batch',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const body = e.requestInfo().body || {}
    const skusInput = body.skus && Array.isArray(body.skus) ? body.skus : []
    const gruposInput = body.grupos && Array.isArray(body.grupos) ? body.grupos : []

    const skusCol = $app.findCollectionByNameOrId('skus')
    const gruposCol = $app.findCollectionByNameOrId('grupos')
    const errosCol = $app.findCollectionByNameOrId('import_erros')

    const skusResult = { inserted: 0, updated: 0, failed: 0 }
    const gruposResult = { inserted: 0, updated: 0, failed: 0 }
    const errorsOut = []

    const logErro = (tipo, linha, motivo, dados, arquivo) => {
      try {
        const rec = new Record(errosCol)
        rec.set('tipo', tipo)
        rec.set('motivo', String(motivo || ''))
        rec.set('linha', Number(linha) || 0)
        rec.set('arquivo', String(arquivo || ''))
        rec.set('dados', dados || {})
        rec.set('status', 'pendente')
        $app.save(rec)
      } catch (_) {}
      errorsOut.push({
        tipo: tipo,
        linha: Number(linha) || 0,
        motivo: String(motivo || ''),
        dados: dados || {},
        arquivo: String(arquivo || ''),
      })
    }

    // ---------- Helper: resolve numeric / string fields robustly ----------
    const toNum = (v, fallback) => {
      if (v === null || v === undefined || v === '') return fallback
      if (typeof v === 'number') return isNaN(v) ? fallback : v
      let s = String(v).trim()
      if (s === '') return fallback
      // Formato PT-BR: "1.234,56" -> "1234.56" ou "1,5" -> "1.5"
      if (s.includes(',')) {
        s = s.replace(/\./g, '').replace(',', '.')
      } else {
        // Se houver múltiplos pontos, remove pontos de milhar
        const parts = s.split('.')
        if (parts.length > 2) {
          s = parts.slice(0, -1).join('') + '.' + parts[parts.length - 1]
        }
      }
      const n = Number(s)
      return isNaN(n) ? fallback : n
    }
    const toStr = (v, fallback) => {
      if (v === null || v === undefined) return fallback
      return String(v)
    }

    // Carrega mapa de grupos (mogo_tabela com fallback para grupos)
    const gruposMap = {}
    try {
      let records = []
      try {
        records = $app.findRecordsByFilter('mogo_tabela', '1=1', '', 500, 0)
      } catch (_) {
        records = []
      }
      if (!records || records.length === 0) {
        try {
          records = $app.findRecordsByFilter('grupos', '1=1', '', 500, 0)
        } catch (_) {
          records = []
        }
      }
      for (let g = 0; g < (records || []).length; g++) {
        const r = records[g]
        const nomeG = toStr(r.getString ? r.getString('grupo') : r.get('grupo'), '')
          .trim()
          .toLowerCase()
        if (nomeG) {
          gruposMap[nomeG] = {
            cod_chave: toNum(r.getInt ? r.getInt('cod_chave') : r.get('cod_chave'), null),
            chave: toStr(r.getString ? r.getString('chave') : r.get('chave'), ''),
            cod_grupo: toNum(r.getInt ? r.getInt('cod_grupo') : r.get('cod_grupo'), 0),
            grupo: toStr(r.getString ? r.getString('grupo') : r.get('grupo'), ''),
          }
        }
      }
    } catch (_) {}

    // Carrega mapa de unidades de medida cadastradas (normalização case-insensitive)
    const unidadesMedidaMap = {}
    try {
      let uRecords = []
      try {
        uRecords = $app.findRecordsByFilter('unidades_medida', '1=1', '', 500, 0)
      } catch (_) {
        uRecords = []
      }
      for (let u = 0; u < (uRecords || []).length; u++) {
        const ur = uRecords[u]
        const sigla = toStr(ur.getString ? ur.getString('sigla') : ur.get('sigla'), '').trim()
        const nome = toStr(ur.getString ? ur.getString('nome') : ur.get('nome'), '').trim()
        const officialSigla = sigla || nome
        if (sigla) {
          unidadesMedidaMap[sigla.toLowerCase()] = officialSigla
        }
        if (nome && !unidadesMedidaMap[nome.toLowerCase()]) {
          unidadesMedidaMap[nome.toLowerCase()] = officialSigla
        }
      }
    } catch (_) {}

    // ---------- GRUPOS (processa primeiro, pois skus podem referenciar) ----------
    for (let i = 0; i < gruposInput.length; i++) {
      const row = gruposInput[i] || {}
      const linha = row._linha !== undefined ? row._linha : i + 2
      const arquivo = row._arquivo || ''

      const codGrupo = toNum(row.cod_grupo, null)

      if (codGrupo === null || codGrupo === 0) {
        gruposResult.failed++
        logErro('grupos', linha, 'Código do grupo (CODGrupo) ausente ou inválido', row, arquivo)
        continue
      }

      const payload = {
        cod_chave: toNum(row.cod_chave, 3000),
        chave: toStr(row.chave, ''),
        cod_grupo: codGrupo,
        grupo: toStr(row.grupo, ''),
        itens_de: toNum(row.itens_de, 0),
        itens_ate: toNum(row.itens_ate, 0),
        limite_itens: toNum(row.limite_itens, 0),
      }

      // Procura registro existente pela chave natural (upsert).
      let existing = null
      try {
        existing = $app.findFirstRecordByData('grupos', 'cod_grupo', codGrupo)
      } catch (_) {}

      try {
        if (existing) {
          existing.set('cod_chave', payload.cod_chave)
          existing.set('chave', payload.chave)
          existing.set('grupo', payload.grupo)
          existing.set('itens_de', payload.itens_de)
          existing.set('itens_ate', payload.itens_ate)
          existing.set('limite_itens', payload.limite_itens)
          $app.save(existing)
          gruposResult.updated++
        } else {
          const rec = new Record(gruposCol)
          rec.set('cod_chave', payload.cod_chave)
          rec.set('chave', payload.chave)
          rec.set('cod_grupo', payload.cod_grupo)
          rec.set('grupo', payload.grupo)
          rec.set('itens_de', payload.itens_de)
          rec.set('itens_ate', payload.itens_ate)
          rec.set('limite_itens', payload.limite_itens)
          $app.save(rec)
          gruposResult.inserted++
        }
      } catch (err) {
        gruposResult.failed++
        const motivo = err && err.message ? err.message : 'Erro ao gravar grupo'
        logErro('grupos', linha, motivo, row, arquivo)
      }
    }

    // ---------- SKUS (upsert por `codigo`) ----------
    const seenCodes = {} // evita duplicar dentro do próprio lote

    for (let i = 0; i < skusInput.length; i++) {
      const row = skusInput[i] || {}
      const linha = row._linha !== undefined ? row._linha : i + 2
      const arquivo = row._arquivo || ''

      const codigo = toNum(row.codigo, null)
      const item = toStr(row.item, '').trim()

      if (codigo === null || codigo === 0) {
        skusResult.failed++
        logErro('skus', linha, 'Código do insumo ausente ou inválido', row, arquivo)
        continue
      }
      if (item === '') {
        skusResult.failed++
        logErro('skus', linha, 'Nome do item (Item) ausente', row, arquivo)
        continue
      }

      // Chave natural já presente neste lote? (duplicata na planilha)
      if (seenCodes[String(codigo)]) {
        skusResult.failed++
        const motivo = 'Código ' + codigo + ' duplicado dentro da própria planilha'
        logErro('skus', linha, motivo, row, arquivo)
        continue
      }

      let existing = null
      try {
        existing = $app.findFirstRecordByData('skus', 'codigo', codigo)
      } catch (_) {}

      // Verificação das colunas estruturais recebidas
      const hasCodChave =
        row.cod_chave !== undefined && row.cod_chave !== null && String(row.cod_chave).trim() !== ''
      const hasChave =
        row.chave !== undefined && row.chave !== null && String(row.chave).trim() !== ''
      const hasCodGrupo =
        row.cod_grupo !== undefined && row.cod_grupo !== null && String(row.cod_grupo).trim() !== ''
      const hasGrupo =
        row.grupo !== undefined && row.grupo !== null && String(row.grupo).trim() !== ''

      const inputGrupoNome = hasGrupo ? toStr(row.grupo, '').trim() : ''
      const matchedGrupo = inputGrupoNome ? gruposMap[inputGrupoNome.toLowerCase()] : null

      let finalCodChave = null
      let finalChave = ''
      let finalCodGrupo = 0
      let finalGrupo = ''

      if (existing) {
        // REGISTRO EXISTENTE: preserva valores atuais se não vierem na linha
        const currentCodChave = existing.getInt
          ? existing.getInt('cod_chave')
          : existing.get('cod_chave')
        const currentChave = existing.getString
          ? existing.getString('chave')
          : existing.get('chave')
        const currentCodGrupo = existing.getInt
          ? existing.getInt('cod_grupo')
          : existing.get('cod_grupo')
        const currentGrupo = existing.getString
          ? existing.getString('grupo')
          : existing.get('grupo')

        finalCodChave = hasCodChave ? toNum(row.cod_chave, currentCodChave) : currentCodChave
        finalChave = hasChave ? toStr(row.chave, currentChave) : currentChave
        finalCodGrupo = hasCodGrupo ? toNum(row.cod_grupo, currentCodGrupo) : currentCodGrupo
        finalGrupo = hasGrupo ? inputGrupoNome : currentGrupo

        // Se cod_chave ou cod_grupo atuais forem nulos/zero e não vieram na linha, tenta deduzir pelo grupo
        if (
          (finalCodChave === null ||
            finalCodChave === undefined ||
            finalCodGrupo === 0 ||
            !finalChave) &&
          matchedGrupo
        ) {
          if (finalCodChave === null || finalCodChave === undefined)
            finalCodChave = matchedGrupo.cod_chave
          if (!finalChave) finalChave = matchedGrupo.chave
          if (!finalCodGrupo || finalCodGrupo === 0) finalCodGrupo = matchedGrupo.cod_grupo
        }
      } else {
        // REGISTRO NOVO:
        // Se vieram cod_chave/cod_grupo, usa-os
        if (hasCodChave) {
          finalCodChave = toNum(row.cod_chave, null)
        }
        if (hasChave) {
          finalChave = toStr(row.chave, '')
        }
        if (hasCodGrupo) {
          finalCodGrupo = toNum(row.cod_grupo, 0)
        }
        finalGrupo = inputGrupoNome

        // Se não vieram, deduz pelo nome do grupo
        if (matchedGrupo) {
          if (finalCodChave === null || finalCodChave === undefined)
            finalCodChave = matchedGrupo.cod_chave
          if (!finalChave) finalChave = matchedGrupo.chave
          if (!finalCodGrupo || finalCodGrupo === 0) finalCodGrupo = matchedGrupo.cod_grupo
        } else if (!hasCodChave && !hasCodGrupo) {
          // Grupo não catalogado na tabela oficial
          finalCodChave = null
          finalCodGrupo = 0
          finalChave = ''
          if (inputGrupoNome) {
            logErro(
              'skus',
              linha,
              'Grupo "' + inputGrupoNome + '" não catalogado na tabela oficial',
              row,
              arquivo,
            )
          }
        }
      }

      // Leitura dos 8 campos operacionais (atualização parcial)
      // unidade_compra, unidade_consumo, unidade_contagem (strings)
      // fator_conversao_compra, fator_correcao, fator_conversao_estoque, fator_transformacao, estoque_minimo (numbers)
      const parseStrField = (v) => {
        if (v === undefined || v === null) return undefined
        const s = String(v).trim()
        return s === '' ? undefined : s
      }
      const parseNumField = (v) => {
        if (v === undefined || v === null) return undefined
        const s = String(v).trim()
        if (s === '') return undefined
        const n = toNum(s, null)
        return n === null ? undefined : n
      }

      const normalizeUnidade = (v) => {
        const parsed = parseStrField(v)
        if (parsed === undefined) return undefined
        const matched = unidadesMedidaMap[parsed.toLowerCase()]
        return matched !== undefined ? matched : parsed
      }

      const op_unidade_compra = normalizeUnidade(row.unidade_compra)
      const op_unidade_consumo = normalizeUnidade(row.unidade_consumo)
      const op_unidade_contagem = normalizeUnidade(row.unidade_contagem)
      const op_fator_conversao_compra = parseNumField(row.fator_conversao_compra)
      const op_fator_correcao = parseNumField(row.fator_correcao)
      const op_fator_conversao_estoque = parseNumField(row.fator_conversao_estoque)
      const op_fator_transformacao = parseNumField(row.fator_transformacao)
      const op_estoque_minimo = parseNumField(row.estoque_minimo)

      try {
        if (existing) {
          if (finalCodChave !== null && finalCodChave !== undefined)
            existing.set('cod_chave', finalCodChave)
          if (finalChave !== '') existing.set('chave', finalChave)
          if (finalCodGrupo !== null && finalCodGrupo !== undefined)
            existing.set('cod_grupo', finalCodGrupo)
          if (finalGrupo !== '') existing.set('grupo', finalGrupo)
          existing.set('item', item)

          if (op_unidade_compra !== undefined) existing.set('unidade_compra', op_unidade_compra)
          if (op_unidade_consumo !== undefined) existing.set('unidade_consumo', op_unidade_consumo)
          if (op_unidade_contagem !== undefined)
            existing.set('unidade_contagem', op_unidade_contagem)
          if (op_fator_conversao_compra !== undefined)
            existing.set('fator_conversao_compra', op_fator_conversao_compra)
          if (op_fator_correcao !== undefined) existing.set('fator_correcao', op_fator_correcao)
          if (op_fator_conversao_estoque !== undefined)
            existing.set('fator_conversao_estoque', op_fator_conversao_estoque)
          if (op_fator_transformacao !== undefined)
            existing.set('fator_transformacao', op_fator_transformacao)
          if (op_estoque_minimo !== undefined) existing.set('estoque_minimo', op_estoque_minimo)

          $app.save(existing)
          skusResult.updated++
        } else {
          const rec = new Record(skusCol)
          if (finalCodChave !== null && finalCodChave !== undefined)
            rec.set('cod_chave', finalCodChave)
          rec.set('chave', finalChave)
          rec.set('cod_grupo', finalCodGrupo)
          rec.set('grupo', finalGrupo)
          rec.set('codigo', codigo)
          rec.set('item', item)

          if (op_unidade_compra !== undefined) rec.set('unidade_compra', op_unidade_compra)
          if (op_unidade_consumo !== undefined) rec.set('unidade_consumo', op_unidade_consumo)
          if (op_unidade_contagem !== undefined) rec.set('unidade_contagem', op_unidade_contagem)
          if (op_fator_conversao_compra !== undefined)
            rec.set('fator_conversao_compra', op_fator_conversao_compra)
          if (op_fator_correcao !== undefined) rec.set('fator_correcao', op_fator_correcao)
          if (op_fator_conversao_estoque !== undefined)
            rec.set('fator_conversao_estoque', op_fator_conversao_estoque)
          if (op_fator_transformacao !== undefined)
            rec.set('fator_transformacao', op_fator_transformacao)
          if (op_estoque_minimo !== undefined) rec.set('estoque_minimo', op_estoque_minimo)

          $app.save(rec)
          skusResult.inserted++
        }
        seenCodes[String(codigo)] = true
      } catch (err) {
        skusResult.failed++
        const motivo = err && err.message ? err.message : 'Erro ao gravar insumo'
        logErro('skus', linha, motivo, row, arquivo)
      }
    }

    return e.json(200, {
      skus: skusResult,
      grupos: gruposResult,
      errors: errorsOut,
    })
  },
  $apis.requireAuth(),
)
