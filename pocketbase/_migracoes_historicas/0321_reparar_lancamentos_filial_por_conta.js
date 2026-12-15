migrate(
  (app) => {
    let lancamentosVazios = []
    try {
      lancamentosVazios = app.findRecordsByFilter(
        'lancamentos',
        "filial = '' || filial = null",
        'created',
        100000,
        0,
      )
    } catch (err) {
      throw new Error(
        'Erro ao buscar lancamentos com filial vazia: ' +
          (err && err.message ? err.message : String(err)),
      )
    }

    let countRepaired = 0
    let countSkippedByDesign = 0
    let countUnmapped = 0
    const unmappedList = []

    for (let i = 0; i < lancamentosVazios.length; i++) {
      const l = lancamentosVazios[i]
      const id = l.id
      const contaPagamento = l.getString('conta_pagamento') || ''
      const contaLiquidacao = l.getString('conta_liquidacao') || ''
      const descricao = l.getString('descricao') || ''
      const data = l.getString('data') || ''
      const ativo = l.getBool('ativo')

      // STEP 4 - o registro "TESTE" (0plerdrd0pg40ok, rateio master inativo) deve ser pulado por design
      if (id === '0plerdrd0pg40ok' || (descricao.trim().toUpperCase() === 'TESTE' && !ativo)) {
        countSkippedByDesign++
        continue
      }

      // STEP 2 & 3 - Resolver filiais através de conta_pagamento ou conta_liquidacao
      let resolvedFilialId = ''

      const candidateAccountIds = []
      if (contaPagamento) {
        candidateAccountIds.push(contaPagamento)
      }
      if (contaLiquidacao && contaLiquidacao !== contaPagamento) {
        candidateAccountIds.push(contaLiquidacao)
      }

      for (let c = 0; c < candidateAccountIds.length; c++) {
        const accId = candidateAccountIds[c]
        let accRecord = null
        try {
          accRecord = app.findRecordById('contas_pagamento', accId)
        } catch (err) {
          // Se a conta não existe, tratada como inexistente (não mapeada a menos que conta_liquidacao resolva)
          accRecord = null
        }

        if (!accRecord) {
          continue
        }

        let filiaisArr = []
        try {
          // Tentar obter via get() ou getStringSlice / get('filiais')
          const rawFiliais = accRecord.get('filiais')
          if (Array.isArray(rawFiliais)) {
            filiaisArr = rawFiliais
          } else if (typeof rawFiliais === 'string' && rawFiliais.trim() !== '') {
            const trimmed = rawFiliais.trim()
            if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
              try {
                const parsed = JSON.parse(trimmed)
                if (Array.isArray(parsed)) {
                  filiaisArr = parsed
                } else if (parsed) {
                  filiaisArr = [parsed]
                }
              } catch (e) {
                filiaisArr = [trimmed]
              }
            } else {
              filiaisArr = [trimmed]
            }
          }
        } catch (err) {
          throw new Error(
            'Erro ao ler relacao filiais da conta ' +
              accId +
              ' para lancamento ' +
              id +
              ': ' +
              (err && err.message ? err.message : String(err)),
          )
        }

        // Filtrar strings vazias
        filiaisArr = filiaisArr
          .map((v) => (v != null ? String(v).trim() : ''))
          .filter((v) => v.length > 0)

        // Quando a relação possui EXATAMENTE UM valor
        if (filiaisArr.length === 1) {
          resolvedFilialId = filiaisArr[0]
          break // encontrou relação unívoca
        }
      }

      if (resolvedFilialId) {
        try {
          app
            .db()
            .newQuery('UPDATE lancamentos SET filial = {:filial} WHERE id = {:id}')
            .bind({
              filial: resolvedFilialId,
              id: id,
            })
            .execute()
          countRepaired++
        } catch (err) {
          throw new Error(
            'Erro ao atualizar lancamento id ' +
              id +
              ': ' +
              (err && err.message ? err.message : String(err)),
          )
        }
      } else {
        countUnmapped++
        unmappedList.push({
          id: id,
          conta_pagamento: contaPagamento,
          conta_liquidacao: contaLiquidacao,
          descricao: descricao,
          data: data,
        })
      }
    }

    // STEP 5: Logging do resumo e dos não mapeados
    console.log(
      'REPARO_FILIAL_LANCAMENTOS: Reparados=' +
        countRepaired +
        ' | Pulados-por-design=' +
        countSkippedByDesign +
        ' | Nao-mapeados=' +
        countUnmapped,
    )
    for (let u = 0; u < unmappedList.length; u++) {
      const item = unmappedList[u]
      console.log(
        'NAO_MAPEADO: id=' +
          item.id +
          ' | conta_pagamento=' +
          item.conta_pagamento +
          ' | conta_liquidacao=' +
          item.conta_liquidacao +
          ' | descricao=' +
          item.descricao +
          ' | data=' +
          item.data,
      )
    }
  },
  (app) => {
    // Revert não aplicável para reparo de dados
  },
)
