/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0324: Reparo one-off de fornecedores (batch 2026-09-29)
 *
 * Sincroniza os 3 booleans (isFornecedor, isCliente, isFuncionario) e o campo perfis_display
 * a partir da relation 'perfis', usando UPDATE direto via SQL (app.db()) para não acionar hooks.
 * Processa todos os registros em lotes de 200 via app.findRecordsByFilter('fornecedores', '1=1', 'id', 200, offset).
 */

migrate(
  (app) => {
    const FORNECEDOR_ID = 'iddoqntk0fg38ka'
    const CLIENTE_ID = '86le6djs915soox'
    const FUNCIONARIO_ID = 'sb5ocl0aho8fzno'

    // Carregar tipos_favorecido para derivar perfis_display
    const tiposMap = {}
    try {
      const tipos = app.findRecordsByFilter('tipos_favorecido', '1=1', 'ordem', 0, 0)
      for (let tIdx = 0; tIdx < tipos.length; tIdx++) {
        const t = tipos[tIdx]
        tiposMap[t.id] = (t.getString('nome') || '').trim()
      }
    } catch (errTipos) {
      throw new Error(
        'Erro ao carregar tipos_favorecido: ' +
          (errTipos && errTipos.message ? errTipos.message : String(errTipos)),
      )
    }

    function parsePerfis(raw) {
      if (!raw) return []
      if (Array.isArray(raw)) {
        return raw.filter((id) => id && typeof id === 'string')
      }
      if (typeof raw === 'string') {
        const trimmed = raw.trim()
        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
              return parsed.filter((id) => id && typeof id === 'string')
            }
          } catch (_) {}
        }
        return trimmed ? [trimmed] : []
      }
      return []
    }

    function deriveDisplay(perfisIds) {
      const names = []
      for (let i = 0; i < perfisIds.length; i++) {
        const id = perfisIds[i]
        let nome = tiposMap[id]
        if (!nome) {
          try {
            const rec = app.findRecordById('tipos_favorecido', id)
            if (rec) {
              nome = (rec.getString('nome') || '').trim()
              if (nome) tiposMap[id] = nome
            }
          } catch (_) {}
        }
        if (nome) names.push(nome)
      }
      names.sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
      return names.join(', ')
    }

    // --- PASSO 1: CONTAGENS INICIAIS (ANTES) ---
    let totalVarreduraAntes = 0
    let countDisplayVazioComPerfisAntes = 0
    let countFornecedorDessincAntes = 0
    let countClienteDessincAntes = 0
    let countFuncionarioDessincAntes = 0
    let countLegadoFornecedorAntes = 0

    const BATCH_SIZE = 200
    let offset = 0

    while (true) {
      let records = []
      try {
        records = app.findRecordsByFilter('fornecedores', '1=1', 'id', BATCH_SIZE, offset)
      } catch (errQuery) {
        throw new Error(
          'Erro na leitura inicial do lote offset ' +
            offset +
            ': ' +
            (errQuery && errQuery.message ? errQuery.message : String(errQuery)),
        )
      }

      if (!records || records.length === 0) break

      for (let i = 0; i < records.length; i++) {
        const rec = records[i]
        totalVarreduraAntes++

        const perfisIds = parsePerfis(rec.get('perfis'))
        const perfisDisplay = (rec.getString('perfis_display') || '').trim()
        const isForn = rec.getBool('isFornecedor')
        const isCli = rec.getBool('isCliente')
        const isFunc = rec.getBool('isFuncionario')
        const tipoFav = rec.getString('tipo_favorecido') || ''

        if (perfisDisplay === '' && perfisIds.length > 0) {
          countDisplayVazioComPerfisAntes++
        }
        if (!isForn && perfisIds.indexOf(FORNECEDOR_ID) !== -1) {
          countFornecedorDessincAntes++
        }
        if (!isCli && perfisIds.indexOf(CLIENTE_ID) !== -1) {
          countClienteDessincAntes++
        }
        if (!isFunc && perfisIds.indexOf(FUNCIONARIO_ID) !== -1) {
          countFuncionarioDessincAntes++
        }
        if (tipoFav === 'Fornecedor' && !isForn) {
          countLegadoFornecedorAntes++
        }
      }

      offset += records.length
      if (records.length < BATCH_SIZE) break
    }

    console.log('[REPARO_FORNECEDORES_0324] CONTAGENS ANTES DO REPARO:')
    console.log('[REPARO_FORNECEDORES_0324] Total de registros varridos: ' + totalVarreduraAntes)
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com perfis_display vazio mas com relation perfis preenchida: ' +
        countDisplayVazioComPerfisAntes,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isFornecedor=false mas perfis contem iddoqntk0fg38ka: ' +
        countFornecedorDessincAntes,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isCliente=false mas perfis contem 86le6djs915soox: ' +
        countClienteDessincAntes,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isFuncionario=false mas perfis contem sb5ocl0aho8fzno: ' +
        countFuncionarioDessincAntes,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com tipo_favorecido legado Fornecedor enquanto isFornecedor=false: ' +
        countLegadoFornecedorAntes,
    )

    // --- PASSO 2: EXECUÇÃO DO REPARO EM LOTES ---
    let totalEscritos = 0
    offset = 0

    while (true) {
      let records = []
      try {
        records = app.findRecordsByFilter('fornecedores', '1=1', 'id', BATCH_SIZE, offset)
      } catch (errQuery) {
        throw new Error(
          'Erro na leitura para reparo no lote offset ' +
            offset +
            ': ' +
            (errQuery && errQuery.message ? errQuery.message : String(errQuery)),
        )
      }

      if (!records || records.length === 0) break

      for (let i = 0; i < records.length; i++) {
        const rec = records[i]
        const recId = rec.id

        const perfisIds = parsePerfis(rec.get('perfis'))
        const derivedDisplay = deriveDisplay(perfisIds)

        const derivedIsFornecedor = perfisIds.indexOf(FORNECEDOR_ID) !== -1
        const derivedIsCliente = perfisIds.indexOf(CLIENTE_ID) !== -1
        const derivedIsFuncionario = perfisIds.indexOf(FUNCIONARIO_ID) !== -1

        const currentDisplay = rec.getString('perfis_display') || ''
        const currentIsFornecedor = rec.getBool('isFornecedor')
        const currentIsCliente = rec.getBool('isCliente')
        const currentIsFuncionario = rec.getBool('isFuncionario')

        let changed = false
        if (currentDisplay !== derivedDisplay) changed = true
        if (currentIsFornecedor !== derivedIsFornecedor) changed = true
        if (currentIsCliente !== derivedIsCliente) changed = true
        if (currentIsFuncionario !== derivedIsFuncionario) changed = true

        if (changed) {
          try {
            app
              .db()
              .newQuery(
                'UPDATE fornecedores SET perfis_display = {:display}, isFornecedor = {:isForn}, isCliente = {:isCli}, isFuncionario = {:isFunc} WHERE id = {:id}',
              )
              .bind({
                display: derivedDisplay,
                isForn: derivedIsFornecedor ? 1 : 0,
                isCli: derivedIsCliente ? 1 : 0,
                isFunc: derivedIsFuncionario ? 1 : 0,
                id: recId,
              })
              .execute()
            totalEscritos++
          } catch (errWrite) {
            throw new Error(
              'Erro ao atualizar fornecedor id ' +
                recId +
                ': ' +
                (errWrite && errWrite.message ? errWrite.message : String(errWrite)),
            )
          }
        }
      }

      offset += records.length
      if (records.length < BATCH_SIZE) break
    }

    // --- PASSO 3: CONTAGENS FINAIS (DEPOIS) ---
    let totalVarreduraDepois = 0
    let countDisplayVazioComPerfisDepois = 0
    let countFornecedorDessincDepois = 0
    let countClienteDessincDepois = 0
    let countFuncionarioDessincDepois = 0
    let countLegadoFornecedorDepois = 0

    offset = 0
    while (true) {
      let records = []
      try {
        records = app.findRecordsByFilter('fornecedores', '1=1', 'id', BATCH_SIZE, offset)
      } catch (errQuery) {
        throw new Error(
          'Erro na leitura final do lote offset ' +
            offset +
            ': ' +
            (errQuery && errQuery.message ? errQuery.message : String(errQuery)),
        )
      }

      if (!records || records.length === 0) break

      for (let i = 0; i < records.length; i++) {
        const rec = records[i]
        totalVarreduraDepois++

        const perfisIds = parsePerfis(rec.get('perfis'))
        const perfisDisplay = (rec.getString('perfis_display') || '').trim()
        const isForn = rec.getBool('isFornecedor')
        const isCli = rec.getBool('isCliente')
        const isFunc = rec.getBool('isFuncionario')
        const tipoFav = rec.getString('tipo_favorecido') || ''

        if (perfisDisplay === '' && perfisIds.length > 0) {
          countDisplayVazioComPerfisDepois++
        }
        if (!isForn && perfisIds.indexOf(FORNECEDOR_ID) !== -1) {
          countFornecedorDessincDepois++
        }
        if (!isCli && perfisIds.indexOf(CLIENTE_ID) !== -1) {
          countClienteDessincDepois++
        }
        if (!isFunc && perfisIds.indexOf(FUNCIONARIO_ID) !== -1) {
          countFuncionarioDessincDepois++
        }
        if (tipoFav === 'Fornecedor' && !isForn) {
          countLegadoFornecedorDepois++
        }
      }

      offset += records.length
      if (records.length < BATCH_SIZE) break
    }

    console.log('[REPARO_FORNECEDORES_0324] CONTAGENS APÓS O REPARO:')
    console.log('[REPARO_FORNECEDORES_0324] Total de registros varridos: ' + totalVarreduraDepois)
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com perfis_display vazio mas com relation perfis preenchida: ' +
        countDisplayVazioComPerfisDepois,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isFornecedor=false mas perfis contem iddoqntk0fg38ka: ' +
        countFornecedorDessincDepois,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isCliente=false mas perfis contem 86le6djs915soox: ' +
        countClienteDessincDepois,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com isFuncionario=false mas perfis contem sb5ocl0aho8fzno: ' +
        countFuncionarioDessincDepois,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Registros com tipo_favorecido legado Fornecedor enquanto isFornecedor=false: ' +
        countLegadoFornecedorDepois,
    )
    console.log(
      '[REPARO_FORNECEDORES_0324] Total de registros efetivamente escritos: ' + totalEscritos,
    )

    console.log(
      '[REPARO_FORNECEDORES_0324] RESUMO EM PT-BR: Varredura de ' +
        totalVarreduraDepois +
        ' registros. Escritos: ' +
        totalEscritos +
        '. Perfis display vazio c/ perfis: ' +
        countDisplayVazioComPerfisAntes +
        ' -> ' +
        countDisplayVazioComPerfisDepois +
        '. isFornecedor dessincronizado: ' +
        countFornecedorDessincAntes +
        ' -> ' +
        countFornecedorDessincDepois +
        '. isCliente dessincronizado: ' +
        countClienteDessincAntes +
        ' -> ' +
        countClienteDessincDepois +
        '. isFuncionario dessincronizado: ' +
        countFuncionarioDessincAntes +
        ' -> ' +
        countFuncionarioDessincDepois +
        '. Legado Fornecedor com isFornecedor=false: ' +
        countLegadoFornecedorAntes +
        ' -> ' +
        countLegadoFornecedorDepois +
        '.',
    )
  },
  (app) => {
    // Migration de reparo de dados one-off; rollback no-op
  },
)
