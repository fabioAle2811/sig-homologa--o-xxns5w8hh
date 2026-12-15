// Server-side route: POST /backend/v1/grupos/create-receitas-deducoes
// Cria os grupos de Receitas e Deduções na coleção mogo_tabela
// Endpoint idempotente

routerAdd('POST', '/backend/v1/grupos/create-receitas-deducoes', (e) => {
  try {
    const mogoCol = $app.findCollectionByNameOrId('mogo_tabela')

    let totalCreated = 0
    let totalSkipped = 0

    // Definição dos registros a serem criados
    // Passo A — CRIAR REGISTROS DO GRUPO RECEITAS:
    // - Registro 1: cod_grupo 1000000, grupo "RECEITAS", itens_de 1000001, itens_ate 1999999, chave "RECEITAS", cod_chave 1000
    // - Registro 2: cod_grupo 1000001, grupo "Receita de Vendas", itens_de 1000002, itens_ate 1000099, chave "RECEITAS", cod_chave 1000
    // - Registro 3: cod_grupo 1900000, grupo "RECEITAS NAO OPERACIONAIS", itens_de 1900001, itens_ate 1900099, chave "RECEITAS", cod_chave 1000
    // Passo B — CRIAR REGISTRO DO GRUPO DEDUCOES:
    // - Registro 4: cod_grupo 2000000, grupo "DEDUCOES DA RECEITA", itens_de 2101001, itens_ate 2101099, chave "DEDUCOES", cod_chave 2000
    const gruposParaCriar = [
      {
        cod_grupo: 1000000,
        grupo: 'RECEITAS',
        itens_de: 1000001,
        itens_ate: 1999999,
        chave: 'RECEITAS',
        cod_chave: 1000,
      },
      {
        cod_grupo: 1000001,
        grupo: 'Receita de Vendas',
        itens_de: 1000002,
        itens_ate: 1000099,
        chave: 'RECEITAS',
        cod_chave: 1000,
      },
      {
        cod_grupo: 1900000,
        grupo: 'RECEITAS NAO OPERACIONAIS',
        itens_de: 1900001,
        itens_ate: 1900099,
        chave: 'RECEITAS',
        cod_chave: 1000,
      },
      {
        cod_grupo: 2000000,
        grupo: 'DEDUCOES DA RECEITA',
        itens_de: 2101001,
        itens_ate: 2101099,
        chave: 'DEDUCOES',
        cod_chave: 2000,
      },
    ]

    for (let i = 0; i < gruposParaCriar.length; i++) {
      const item = gruposParaCriar[i]

      // Passo C — VERIFICAÇÃO DE IDEMPOTÊNCIA:
      // Antes de criar cada registro, verificar se já existe um registro com o mesmo cod_grupo na coleção.
      // Se existir, pular a criação daquele registro e incrementar uma variável skippedCount.
      let existing = null
      try {
        existing = $app.findFirstRecordByData('mogo_tabela', 'cod_grupo', item.cod_grupo)
      } catch (_) {
        existing = null
      }

      if (existing) {
        totalSkipped++
        continue
      }

      const record = new Record(mogoCol)
      record.set('cod_grupo', item.cod_grupo)
      record.set('grupo', item.grupo)
      record.set('itens_de', item.itens_de)
      record.set('itens_ate', item.itens_ate)
      record.set('chave', item.chave)
      record.set('cod_chave', item.cod_chave)
      record.set('limite_itens', item.itens_ate - item.itens_de + 1)

      $app.save(record)
      totalCreated++
    }

    // Passo D — RESPOSTA:
    // Retornar resposta JSON com: totalCreated, totalSkipped, message
    const message = totalCreated + ' grupos criados. ' + totalSkipped + ' grupos ja existiam.'

    return e.json(200, {
      totalCreated: totalCreated,
      totalSkipped: totalSkipped,
      message: message,
    })
  } catch (err) {
    console.error('[create-receitas-deducoes] Erro:', err)
    return e.json(500, {
      message: 'Nao foi possivel criar os grupos.',
    })
  }
})
