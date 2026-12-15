// Server-side route: POST /backend/v1/higienizar-conciliacao
// Higienização de conciliação órfã — v3 (2026-10-08).
//
// HISTÓRIA: v1 usava $app.filter() (não existe na JSVM) → query de vínculo
// falhava sempre → desconciliava alvos legítimos a cada abertura da tela.
// v2 corrigiu, mas por motivo de deploy não venceu a versão em execução.
// v3 = v2 reescrita com MARCADOR DE VERSÃO na resposta (version: 3) — se a
// resposta não tiver "version": 3, o código em execução é antigo.
//
// v3:
//   - Só desconcilia quem foi conciliado pela ROTA bancária (conta_liquidacao != '').
//   - Filtro de vínculo com params ('conciliado_com = {:lid}').
//   - Se a query de vínculo falhar, PRESERVA o registro (fail-safe) e reporta.
//   - Repara o vínculo no outro sentido: movimento conciliado → lançamento
//     com conciliado = false volta a true (reparados_vinculo).

routerAdd(
  'POST',
  '/backend/v1/higienizar-conciliacao',
  function (c) {
    function toStr(val) {
      if (val === null || val === undefined) return ''
      return String(val).trim()
    }

    try {
      var report = {
        success: true,
        version: 3,
        total_verificados: 0,
        total_limpos: 0,
        reparados_vinculo: 0,
        erros: [],
      }

      // 1. Lançamentos conciliados pela rota bancária (têm conta_liquidacao)
      var conciliados = []
      try {
        conciliados = $app.findRecordsByFilter(
          'lancamentos',
          'conciliado = true && conta_liquidacao != ""',
          '-created',
          0,
          0,
        )
      } catch (findErr) {
        conciliados = []
      }
      report.total_verificados = conciliados ? conciliados.length : 0

      for (var i = 0; i < conciliados.length; i++) {
        var lanc = conciliados[i]
        if (!lanc) continue

        var lancId = toStr(lanc.id)
        if (!lancId) continue

        // 2. Existe movimento apontando para ele (conciliado_com) OU o lançamento possui conciliado_mov_id não vazio?
        // Só desconcilia se NENHUMA das condições for atendida.
        var movIdRef = toStr(lanc.getString('conciliado_mov_id'))
        var temVinculo = false

        if (movIdRef) {
          // Lançamento possui ponteiro direto de conciliação para o movimento
          temVinculo = true
        } else {
          try {
            var movimentos = $app.findRecordsByFilter(
              'movimentos_extrato',
              'conciliado_com = {:lid}',
              '',
              1,
              0,
              { lid: lancId },
            )
            if (movimentos && movimentos.length > 0) temVinculo = true
          } catch (movErr) {
            report.erros.push({
              lancamento_id: lancId,
              motivo: 'falha na query de vínculo — registro preservado',
            })
            continue
          }
        }

        if (!temVinculo) {
          try {
            lanc.set('conciliado', false)
            lanc.set('conciliado_mov_id', '')
            $app.save(lanc)
            report.total_limpos++
          } catch (saveErr) {
            report.erros.push({
              lancamento_id: lancId,
              motivo: 'falha ao salvar',
            })
          }
        }
      }

      // 3. Vínculo quebrado no outro sentido: movimento → lançamento false
      // → repara o lançamento (conciliado = true)
      // Reconhece tanto o alvo direto (movimento.conciliado_com) quanto membros por conciliado_mov_id
      try {
        var movsConciliados = $app.findRecordsByFilter(
          'movimentos_extrato',
          'conciliado_com != ""',
          '',
          0,
          0,
        )
        for (var m = 0; m < movsConciliados.length; m++) {
          var mov = movsConciliados[m]
          var alvoId = toStr(mov.getString('conciliado_com'))
          var movId = toStr(mov.id)
          if (alvoId) {
            try {
              var alvo = $app.findRecordById('lancamentos', alvoId)
              if (alvo && !alvo.get('conciliado')) {
                alvo.set('conciliado', true)
                if (movId && !toStr(alvo.getString('conciliado_mov_id'))) {
                  alvo.set('conciliado_mov_id', movId)
                }
                $app.save(alvo)
                report.reparados_vinculo++
              }
            } catch (_) {
              // Movimento apontando para lançamento deletado ou recebível: deixa (histórico)
            }
          }

          // Repara membros do grupo associados ao movimento via conciliado_mov_id
          if (movId) {
            try {
              var membrosMov = $app.findRecordsByFilter(
                'lancamentos',
                'conciliado_mov_id = {:mid} && conciliado = false',
                '',
                0,
                0,
                { mid: movId },
              )
              for (var mm = 0; mm < membrosMov.length; mm++) {
                var membro = membrosMov[mm]
                membro.set('conciliado', true)
                $app.save(membro)
                report.reparados_vinculo++
              }
            } catch (_) {}
          }
        }
      } catch (errMovs) {
        report.erros.push({ motivo: 'falha ao varrer movimentos conciliados' })
      }

      // Reparação complementar: qualquer lançamento com conciliado_mov_id preenchido e conciliado = false
      try {
        var lancsComMov = $app.findRecordsByFilter(
          'lancamentos',
          'conciliado_mov_id != "" && conciliado = false',
          '',
          0,
          0,
        )
        for (var k = 0; k < lancsComMov.length; k++) {
          var recPendente = lancsComMov[k]
          var mId = toStr(recPendente.getString('conciliado_mov_id'))
          if (!mId) continue
          try {
            var mRecord = $app.findRecordById('movimentos_extrato', mId)
            // Se o movimento existe e está conciliado (tem conciliado_com), repara o lançamento
            if (mRecord && toStr(mRecord.getString('conciliado_com'))) {
              recPendente.set('conciliado', true)
              $app.save(recPendente)
              report.reparados_vinculo++
            }
          } catch (_) {}
        }
      } catch (errLancsComMov) {
        report.erros.push({ motivo: 'falha ao varrer lançamentos com conciliado_mov_id' })
      }

      var msg =
        report.total_limpos === 0 && report.reparados_vinculo === 0
          ? 'Nenhum lançamento órfão encontrado. A base de conciliações está íntegra.'
          : report.total_limpos +
            ' órfão(ões) higienizado(s) e ' +
            report.reparados_vinculo +
            ' vínculo(s) reparado(s).'

      return c.json(200, {
        success: true,
        version: 3,
        message: msg,
        total_verificados: report.total_verificados,
        total_limpos: report.total_limpos,
        reparados_vinculo: report.reparados_vinculo,
        erros: report.erros,
      })
    } catch (err) {
      return c.json(500, {
        success: false,
        message: 'Não foi possível concluir a higienização de conciliações no momento.',
      })
    }
  },
  $apis.requireAuth(),
)
