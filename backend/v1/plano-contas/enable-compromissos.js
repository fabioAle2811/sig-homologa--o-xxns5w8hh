// Server-side route: POST /backend/v1/plano-contas/enable-compromissos
// Habilita a flag 'habilita_compromissos' para registros elegíveis de nível 3 no Plano de Contas

routerAdd('POST', '/backend/v1/plano-contas/enable-compromissos', (e) => {
  try {
    // Passo A — ENCONTRAR REGISTROS ELEGÍVEIS:
    // Coleção plano_contas_itens onde nivel = 3 AND ativo = true
    // AND grupo está entre: "DESPESAS FIXAS", "RECEITAS", "DEDUCOES", "PASSIVO" (também aceita "DESPESAS")
    const filter =
      "nivel = 3 && ativo = true && (grupo = 'DESPESAS FIXAS' || grupo = 'DESPESAS' || grupo = 'RECEITAS' || grupo = 'DEDUCOES' || grupo = 'PASSIVO')"

    const records = $app.findRecordsByFilter('plano_contas_itens', filter, '', 0, 0)

    // Passo B — HABILITAR FLAG:
    // Para cada registro encontrado, definir habilita_compromissos como true e salvar
    let totalUpdated = 0
    for (let i = 0; i < records.length; i++) {
      const record = records[i]
      record.set('habilita_compromissos', true)
      $app.save(record)
      totalUpdated++
    }

    // Passo C — RETORNAR RESPOSTA:
    // Retornar JSON com totalUpdated e message
    return e.json(200, {
      totalUpdated: totalUpdated,
      message: totalUpdated + ' contas habilitadas para compromissos.',
    })
  } catch (err) {
    console.error('[enable-compromissos] Erro ao habilitar contas:', err)
    return e.json(500, {
      message: 'Nao foi possivel habilitar as contas.',
    })
  }
})
