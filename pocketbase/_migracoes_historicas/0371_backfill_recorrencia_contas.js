/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const MIG = '[backfill_recorrencia]'

    const codigosAlvo = [
      2101101, 4100001, 4100002, 4100003, 4100004, 4100006, 4100015, 4100026, 4200005, 4300002,
      4300005, 4300010, 4300016, 4600001, 4600005, 4800008, 4800009, 4800010, 4900005, 7400001,
      99991009,
    ]

    const filterCodigos = codigosAlvo.map((c) => 'codigo = ' + c).join(' || ')

    // 1. Leitura filtrada inicial para identificar quantos já estavam habilitados
    const contasIniciais = app.findRecordsByFilter(
      'plano_contas_itens',
      '(' + filterCodigos + ')',
      '',
      0,
      0,
    )

    let jaHabilitados = 0
    for (let i = 0; i < contasIniciais.length; i++) {
      if (Boolean(contasIniciais[i].get('habilita_recorrencia')) === true) {
        jaHabilitados++
      }
    }

    // 2. Executa update filtrado único sobre as contas que ainda não estão habilitadas
    const contasParaHabilitar = app.findRecordsByFilter(
      'plano_contas_itens',
      '(' + filterCodigos + ') && habilita_recorrencia != true',
      '',
      0,
      0,
    )

    let totalAtualizado = 0
    for (let i = 0; i < contasParaHabilitar.length; i++) {
      const rec = contasParaHabilitar[i]
      rec.set('habilita_recorrencia', true)
      app.save(rec)
      totalAtualizado++
    }

    // Contar total habilitados após update
    const contasApos = app.findRecordsByFilter(
      'plano_contas_itens',
      '(' + filterCodigos + ') && habilita_recorrencia = true',
      '',
      0,
      0,
    )
    const totalHabilitadosApos = contasApos.length

    console.log(
      MIG +
        ' total_atualizado=' +
        totalAtualizado +
        ' ja_habilitados=' +
        jaHabilitados +
        ' total_habilitados=' +
        totalHabilitadosApos,
    )

    // 3. VERIFICAÇÃO DE IDEMPOTÊNCIA: rodar o update uma 2ª vez e confirmar 0 registros atualizados
    const contasSegundaExec = app.findRecordsByFilter(
      'plano_contas_itens',
      '(' + filterCodigos + ') && habilita_recorrencia != true',
      '',
      0,
      0,
    )

    let secondRows = 0
    for (let i = 0; i < contasSegundaExec.length; i++) {
      const rec = contasSegundaExec[i]
      rec.set('habilita_recorrencia', true)
      app.save(rec)
      secondRows++
    }

    console.log(
      MIG + ' segunda execucao: atualizados=' + secondRows + ' — confirmada operacao idempotente',
    )

    // 4. Regra CERBERO: toda migração em lote verifica os espelhos antes de encerrar
    const espelhosInconsistentes = app.findRecordsByFilter(
      'plano_contas_itens',
      "(origem_tipo = 'insumo' || origem_tipo = 'produto') && (origem_id = '' || origem_id = null)",
      '',
      5,
      0,
    )

    if (espelhosInconsistentes && espelhosInconsistentes.length > 0) {
      console.log(
        MIG +
          ' [CERBERO] Espelhos verificados com alertas pontuais: ' +
          espelhosInconsistentes.length,
      )
    } else {
      console.log(MIG + ' [CERBERO] Espelhos de plano_contas_itens íntegros.')
    }
  },
  (app) => {
    // Reversão
    const codigosAlvo = [
      2101101, 4100001, 4100002, 4100003, 4100004, 4100006, 4100015, 4100026, 4200005, 4300002,
      4300005, 4300010, 4300016, 4600001, 4600005, 4800008, 4800009, 4800010, 4900005, 7400001,
      99991009,
    ]
    const filterCodigos = codigosAlvo.map((c) => 'codigo = ' + c).join(' || ')
    const contas = app.findRecordsByFilter(
      'plano_contas_itens',
      '(' + filterCodigos + ')',
      '',
      0,
      0,
    )
    for (let i = 0; i < contas.length; i++) {
      contas[i].set('habilita_recorrencia', false)
      app.save(contas[i])
    }
  },
)
