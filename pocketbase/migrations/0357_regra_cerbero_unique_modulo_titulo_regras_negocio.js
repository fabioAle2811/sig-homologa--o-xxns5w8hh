migrate(
  (app) => {
    try {
      console.log(
        '[cerbero_indice] Iniciando verificação e aplicação da regra CERBERO em regras_negocio...',
      )

      const regrasCol = app.findCollectionByNameOrId('regras_negocio')
      const indexes = regrasCol.indexes || []
      const indexTarget =
        'CREATE UNIQUE INDEX idx_regras_negocio_modulo_titulo ON regras_negocio (modulo, titulo)'

      // PASSO 4: Idempotência — se o índice composto único já existe, pula sem erro
      const jaExiste = indexes.some(
        (idx) => typeof idx === 'string' && idx.includes('idx_regras_negocio_modulo_titulo'),
      )

      if (jaExiste) {
        console.log(
          '[cerbero_indice] skipped: índice único idx_regras_negocio_modulo_titulo já existe na coleção regras_negocio.',
        )
        return
      }

      // PASSO 1: DETECTAR DUPLICATAS PRIMEIRO (read-only, sem alterar nenhum registro)
      // Agrupar registros por modulo + titulo
      const records = app.findRecordsByFilter('regras_negocio', 'id != ""', 'modulo,titulo', 0, 0)

      const grupos = {}
      for (let i = 0; i < records.length; i++) {
        const rec = records[i]
        const modulo = rec.getString('modulo')
        const titulo = rec.getString('titulo')
        const chave = `${modulo}|||${titulo}`

        if (!grupos[chave]) {
          grupos[chave] = {
            modulo,
            titulo,
            ids: [],
          }
        }
        grupos[chave].ids.push(rec.id)
      }

      const conflitos = []
      for (const chave in grupos) {
        const g = grupos[chave]
        if (g.ids.length > 1) {
          conflitos.push(g)
        }
      }

      if (conflitos.length > 0) {
        const detalhesConflito = conflitos
          .map((c) => `[módulo: "${c.modulo}", título: "${c.titulo}", ids: [${c.ids.join(', ')}]]`)
          .join('; ')

        console.log(
          `[cerbero_indice] blocking: duplicatas encontradas em regras_negocio para modulo+titulo. Títulos em conflito para revisão manual: ${detalhesConflito}`,
        )
        throw new Error(
          `[cerbero_indice] blocking: operação abortada sem criar o índice. Títulos em conflito: ${detalhesConflito}`,
        )
      }

      console.log(
        `[cerbero_indice] Nenhuma duplicata encontrada entre os ${records.length} registros analisados em regras_negocio.`,
      )

      // PASSO 2: CRIAR O ÍNDICE COMPOSTO ÚNICO
      // Mantendo o índice não-único existente idx_regras_negocio_modulo intacto
      const previousIndexes = [...indexes]

      const newIndexes = indexes.filter(
        (idx) => typeof idx === 'string' && !idx.includes('idx_regras_negocio_modulo_titulo'),
      )
      newIndexes.push(indexTarget)

      regrasCol.indexes = newIndexes
      app.save(regrasCol)

      console.log(
        `[cerbero_indice] created: índice único idx_regras_negocio_modulo_titulo criado com sucesso. Índices anteriores: [${previousIndexes.join(', ')}] | Novos índices: [${regrasCol.indexes.join(', ')}]`,
      )

      // PASSO 3: VERIFICAÇÃO AUTOMATIZADA EM BANCO
      // Confirmar que inserir um segundo registro com mesmo modulo+titulo agora é rejeitado,
      // e que registros com o mesmo titulo em módulos diferentes continuam aceitos.
      const timestamp = new Date().getTime()
      const tituloTeste = `Teste Unicidade Cerbero ${timestamp}`
      const moduloA = 'ModuloTesteCerberoA'
      const moduloB = 'ModuloTesteCerberoB'

      const recA1 = new Record(regrasCol)
      recA1.set('modulo', moduloA)
      recA1.set('titulo', tituloTeste)
      recA1.set('regra', 'Regra de teste temporária da migração 0357')
      recA1.set('status', 'Ativa')
      app.save(recA1)

      let duplicataRejeitada = false
      let erroDuplicataMsg = ''
      try {
        const recDup = new Record(regrasCol)
        recDup.set('modulo', moduloA)
        recDup.set('titulo', tituloTeste)
        recDup.set('regra', 'Regra duplicada de teste para validação de unicidade')
        recDup.set('status', 'Ativa')
        app.save(recDup)
        try {
          app.delete(recDup)
        } catch (_) {}
      } catch (errDup) {
        duplicataRejeitada = true
        erroDuplicataMsg = errDup && errDup.message ? errDup.message : String(errDup)
      }

      let moduloB1Aceito = false
      let recB1 = null
      try {
        recB1 = new Record(regrasCol)
        recB1.set('modulo', moduloB)
        recB1.set('titulo', tituloTeste)
        recB1.set('regra', 'Regra em módulo diferente com mesmo título — deve ser aceita')
        recB1.set('status', 'Ativa')
        app.save(recB1)
        moduloB1Aceito = true
      } catch (errModB) {
        console.log(
          `[cerbero_indice] Erro inesperado ao salvar módulo diferente: ${errModB && errModB.message ? errModB.message : String(errModB)}`,
        )
      }

      // Limpeza estrita dos registros de teste temporários
      try {
        if (recA1 && recA1.id) {
          app.delete(recA1)
        }
      } catch (_) {}

      try {
        if (recB1 && recB1.id) {
          app.delete(recB1)
        }
      } catch (_) {}

      if (!duplicataRejeitada) {
        throw new Error(
          '[cerbero_indice] Falha na verificação: inserção de duplicata no mesmo módulo NÃO foi rejeitada!',
        )
      }

      if (!moduloB1Aceito) {
        throw new Error(
          '[cerbero_indice] Falha na verificação: inserção com mesmo título em módulo diferente foi rejeitada!',
        )
      }

      console.log(
        `[cerbero_indice] Verificação de restrição concluída com sucesso: duplicata mesmo módulo rejeitada (${erroDuplicataMsg}); mesmo título em módulos diferentes aceito.`,
      )
    } catch (err) {
      console.log(
        `[cerbero_indice] Erro durante execução: ${err && err.message ? err.message : String(err)}`,
      )
      throw err
    }
  },
  (app) => {
    try {
      const regrasCol = app.findCollectionByNameOrId('regras_negocio')
      regrasCol.indexes = (regrasCol.indexes || []).filter(
        (idx) => typeof idx === 'string' && !idx.includes('idx_regras_negocio_modulo_titulo'),
      )
      app.save(regrasCol)
      console.log(
        '[cerbero_indice] rollback: índice idx_regras_negocio_modulo_titulo removido de regras_negocio.',
      )
    } catch (err) {
      console.log(
        `[cerbero_indice] Erro no rollback: ${err && err.message ? err.message : String(err)}`,
      )
    }
  },
)
