// Server-side route: POST /backend/v1/import-plano-contas
// Endpoint de importação única e idempotente dos 78 registros Sintéticos na coleção plano_contas_itens
// Não requer autenticação.
routerAdd('POST', '/backend/v1/import-plano-contas', (e) => {
  try {
    const rawData = `[LEVEL 1 — 8 registros, sem pai]
1000|1000000|Receita Bruta de Vendas|1|Receita|RECEITAS|null|null
1900|1900000|RECEITAS NAO OPERACIONAIS|1|Receita|RECEITAS|null|null
2000|2000000|DEDUCOES DA RECEITA|1|Deducao|DEDUCOES|null|null
3000|3000000|CUSTOS VARIAVEIS (CMV)|1|Custo Variavel|CMV|null|null
4000|4000000|DESPESAS FIXAS|1|Despesa Fixa|DESPESAS|null|null
5000|5000000|ATIVO|1|Ativo|ATIVO|null|null
6000|6000000|PASSIVO|1|Passivo|PASSIVO|null|null
7000|7000000|PATRIMONIO LIQUIDO|1|Patrimonio Liquido|PATRIMONIO LIQUIDO|null|null

[LEVEL 2 — 23 registros, pai é o Nível 1 da mesma chave]
1000|1000001|Receita de Vendas|2|Receita|RECEITAS|1000000|Receita Bruta de Vendas
3000|3000050|CMV - PRODUTOS (TEORICO)|2|Custo Variavel|CMV|3000000|CUSTOS VARIAVEIS (CMV)
3000|3010000|CMV - INSUMOS (REAL)|2|Custo Variavel|CMV|3000000|CUSTOS VARIAVEIS (CMV)
4000|4010310|Insumos e Suprimentos - Funcionarios|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4030450|Insumos e Suprimentos - Expediente|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4030700|Insumos e Suprimentos - Utilidades|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4031100|Insumos e Suprimentos - Limpeza|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4100000|PESSOAL|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4200000|OCUPACAO|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4300000|ADMINISTRATIVAS|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4400000|COMERCIAL E MARKETING|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4500000|LOGISTICA E VEICULOS|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4600000|FINANCEIRAS|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4700000|IMPOSTOS SOBRE A OPERACAO|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
4000|4800000|DEPRECIACAO E AMORTIZACAO|2|Despesa Fixa|DESPESAS|4000000|DESPESAS FIXAS
5000|5100000|ATIVO CIRCULANTE|2|Ativo|ATIVO|5000000|ATIVO
5000|5200000|ATIVO NAO CIRCULANTE|2|Ativo|ATIVO|5000000|ATIVO
6000|6100000|PASSIVO CIRCULANTE|2|Passivo|PASSIVO|6000000|PASSIVO
6000|6200000|PASSIVO NAO CIRCULANTE|2|Passivo|PASSIVO|6000000|PASSIVO
7000|7100000|CAPITAL SOCIAL|2|Patrimonio Liquido|PATRIMONIO LIQUIDO|7000000|PATRIMONIO LIQUIDO
7000|7200000|RESERVAS DE LUCROS|2|Patrimonio Liquido|PATRIMONIO LIQUIDO|7000000|PATRIMONIO LIQUIDO
7000|7300000|LUCROS OU PREJUIZOS ACUMULADOS|2|Patrimonio Liquido|PATRIMONIO LIQUIDO|7000000|PATRIMONIO LIQUIDO
7000|7400000|RETIRADA DE SOCIOS|2|Patrimonio Liquido|PATRIMONIO LIQUIDO|7000000|PATRIMONIO LIQUIDO

[LEVEL 3 sob 3000050 — 19 registros, CMV Produtos Teorico]
3000|3000100|PIZZAS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3000500|PIZZAS INDIVIDUAIS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3000900|MASSAS & CARNES|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3001200|MASSAS & PRATOS INDIVIDUAIS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3001500|COMFORT DISH|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3001700|2A COZINHA|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3001900|2A COZINHA - ACOMP|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3002100|ACOMPANHAMENTOS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3002400|ENTRADAS & SALADAS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3002600|SOBREMESAS ARTESANAIS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3002800|GELATOS ARTESANAIS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3003100|SUCOS NATURAIS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3003400|AGUA E REFRIGERANTES|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3003600|SUCOS / ENERGETICOS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3003800|CAFES E CHAS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3004000|CERVEJAS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3004300|VINHOS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3004900|CAIPIRINHAS & DRINKS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)
3000|3005200|DESTILADOS|3|Custo Variavel|CMV|3000050|CMV - PRODUTOS (TEORICO)

[LEVEL 3 sob 3010000 — 16 registros, CMV Insumos Real]
3000|3010500|MPP ALCOOLICOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3010800|MPP BEBIDAS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3011100|MPP CONGELADOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3011400|MPP CONSERVAS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3011700|MPP EMBALAGENS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3011900|MPP FRIOS & EMBUTIDOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3012100|MPP GELATOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3012500|MPP HORTIFRUTI|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3012800|MPP INSUMOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3013100|MPP LATICINIOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3013400|MPP PASTAS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3013600|MPP PROCESSADOS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3013900|MPP PROTEINAS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3014200|MPP SOBREMESAS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3014500|MPP TEMPEROS|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)
3000|3014800|MPP MATERIA-PRIMA|3|Custo Variavel|CMV|3010000|CMV - INSUMOS (REAL)

[LEVEL 3 sob 5100000 — 4 registros, Ativo Circulante]
5000|5110000|DISPONIBILIDADES|3|Ativo|ATIVO|5100000|ATIVO CIRCULANTE
5000|5120000|CONTAS A RECEBER|3|Ativo|ATIVO|5100000|ATIVO CIRCULANTE
5000|5130000|ESTOQUES|3|Ativo|ATIVO|5100000|ATIVO CIRCULANTE
5000|5140000|IMPOSTOS A RECUPERAR|3|Ativo|ATIVO|5100000|ATIVO CIRCULANTE

[LEVEL 3 sob 5200000 — 2 registros, Ativo Nao Circulante]
5000|5210000|IMOBILIZADO|3|Ativo|ATIVO|5200000|ATIVO NAO CIRCULANTE
5000|5220000|INTANGIVEL|3|Ativo|ATIVO|5200000|ATIVO NAO CIRCULANTE

[LEVEL 3 sob 6100000 — 5 registros, Passivo Circulante]
6000|6110000|FORNECEDORES|3|Passivo|PASSIVO|6100000|PASSIVO CIRCULANTE
6000|6120000|OBRIGACOES TRABALHISTAS|3|Passivo|PASSIVO|6100000|PASSIVO CIRCULANTE
6000|6130000|IMPOSTOS A RECOLHER|3|Passivo|PASSIVO|6100000|PASSIVO CIRCULANTE
6000|6140000|EMPRESTIMOS E FINANCIAMENTOS - CURTO PRAZO|3|Passivo|PASSIVO|6100000|PASSIVO CIRCULANTE
6000|6150000|CONTAS A PAGAR DIVERSAS|3|Passivo|PASSIVO|6100000|PASSIVO CIRCULANTE

[LEVEL 3 sob 6200000 — 1 registro, Passivo Nao Circulante]
6000|6210000|EMPRESTIMOS E FINANCIAMENTOS - LONGO PRAZO|3|Passivo|PASSIVO|6200000|PASSIVO NAO CIRCULANTE`

    const chaveNomeMap = {
      1000: 'RECEITAS',
      1900: 'RECEITAS',
      2000: 'DEDUCOES',
      3000: 'CUSTOS VARIAVEIS',
      4000: 'DESPESAS FIXAS',
      5000: 'ATIVO',
      6000: 'PASSIVO',
      7000: 'PATRIMONIO LIQUIDO',
    }

    const lines = rawData.split('\n')
    const parsedRecords = []

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()
      if (!line || line.startsWith('[')) {
        continue
      }

      const parts = line.split('|')
      if (parts.length < 8) {
        continue
      }

      const chaveContabil = Number(parts[0].trim())
      const codigo = Number(parts[1].trim())
      const nome = parts[2].trim()
      const nivel = Number(parts[3].trim())
      const natureza = parts[4].trim()
      const grupo = parts[5].trim()

      const rawPaiCod = parts[6].trim()
      const contaPaiCodigo = rawPaiCod === 'null' || rawPaiCod === '' ? null : Number(rawPaiCod)

      const rawPaiNome = parts[7].trim()
      const contaPaiNome = rawPaiNome === 'null' || rawPaiNome === '' ? null : rawPaiNome

      const chaveNome = chaveNomeMap[chaveContabil] || grupo

      parsedRecords.push({
        chave_contabil: chaveContabil,
        chave_nome: chaveNome,
        codigo: codigo,
        nome: nome,
        nivel: nivel,
        natureza: natureza,
        grupo: grupo,
        conta_pai_codigo: contaPaiCodigo,
        conta_pai_nome: contaPaiNome,
      })
    }

    // Ordenação estrita: Nível 1 primeiro, depois Nível 2, depois Nível 3
    parsedRecords.sort((a, b) => a.nivel - b.nivel)

    const planoCol = $app.findCollectionByNameOrId('plano_contas_itens')
    let totalProcessed = 0
    let totalInserted = 0
    let totalSkipped = 0
    const errors = []

    // Map para controlar a ordem sequencial por conta pai (ou 'root' para nível 1)
    const orderCounters = {}

    for (let i = 0; i < parsedRecords.length; i++) {
      const item = parsedRecords[i]
      totalProcessed++

      try {
        // 4.a Consultar "plano_contas_itens" por um registro existente com o mesmo codigo
        let existing = null
        try {
          existing = $app.findFirstRecordByData('plano_contas_itens', 'codigo', item.codigo)
        } catch (_) {
          existing = null
        }

        if (existing) {
          totalSkipped++
          continue
        }

        let contaPaiId = null
        let contaPaiCodigoVal = null
        let contaPaiNomeVal = null
        const parentKey =
          item.nivel === 1
            ? 'root'
            : String(item.conta_pai_codigo !== null ? item.conta_pai_codigo : 'unknown')

        if (item.nivel === 1) {
          // 4.b Se nivel é 1: definir conta_pai como null, conta_pai_codigo como null, conta_pai_nome como null
          contaPaiId = null
          contaPaiCodigoVal = null
          contaPaiNomeVal = null
        } else {
          // 4.c Se nivel é 2 ou 3: consultar conta pai por codigo
          if (item.conta_pai_codigo === null || item.conta_pai_codigo === undefined) {
            errors.push({
              codigo: item.codigo,
              motivo: 'Conta de nível ' + item.nivel + ' sem código da conta pai especificado.',
            })
            continue
          }

          let paiRecord = null
          try {
            paiRecord = $app.findFirstRecordByData(
              'plano_contas_itens',
              'codigo',
              item.conta_pai_codigo,
            )
          } catch (_) {
            paiRecord = null
          }

          if (!paiRecord) {
            errors.push({
              codigo: item.codigo,
              motivo:
                'Conta pai com código ' +
                item.conta_pai_codigo +
                ' não encontrada para o registro ' +
                item.codigo +
                '.',
            })
            continue
          }

          contaPaiId = paiRecord.id
          contaPaiCodigoVal = item.conta_pai_codigo
          contaPaiNomeVal = item.conta_pai_nome || paiRecord.getString('nome')
        }

        // Calcula a ordem sequencial dentro do mesmo pai
        if (!orderCounters[parentKey]) {
          orderCounters[parentKey] = 1
        } else {
          orderCounters[parentKey] += 1
        }
        const ordem = orderCounters[parentKey]

        // 4.d Criar o registro em "plano_contas_itens"
        const newRecord = new Record(planoCol)
        newRecord.set('chave_contabil', item.chave_contabil)
        newRecord.set('chave_nome', item.chave_nome)
        newRecord.set('codigo', item.codigo)
        newRecord.set('nome', item.nome)
        newRecord.set('nivel', item.nivel)
        newRecord.set('tipo', 'Sintetica')
        newRecord.set('natureza', item.natureza)
        newRecord.set('grupo', item.grupo)
        if (contaPaiCodigoVal !== null) {
          newRecord.set('conta_pai_codigo', contaPaiCodigoVal)
        }
        if (contaPaiNomeVal !== null) {
          newRecord.set('conta_pai_nome', contaPaiNomeVal)
        }
        if (contaPaiId !== null) {
          newRecord.set('conta_pai', contaPaiId)
        }
        newRecord.set('ordem', ordem)
        newRecord.set('ativo', true)

        // Salva o registro — o hook BEFORE-CREATE existente de plano_contas_itens validará a inserção
        $app.save(newRecord)
        totalInserted++
      } catch (recordErr) {
        let motivo = 'Erro ao inserir conta.'
        if (recordErr && recordErr.message) {
          motivo = recordErr.message
        } else if (typeof recordErr === 'string') {
          motivo = recordErr
        }
        errors.push({
          codigo: item.codigo,
          motivo: motivo,
        })
      }
    }

    return e.json(200, {
      totalProcessed: totalProcessed,
      totalInserted: totalInserted,
      totalSkipped: totalSkipped,
      errors: errors,
    })
  } catch (err) {
    console.error('[import-plano-contas fatal error]', err)
    return e.json(500, {
      error: 'Erro interno ao processar a importação do plano de contas.',
    })
  }
})
