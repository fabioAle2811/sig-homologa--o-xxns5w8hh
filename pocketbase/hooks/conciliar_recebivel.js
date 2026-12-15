// Server-side route: POST /backend/v1/conciliar-recebivel
// OPÇÃO C (Fábio, 11/10): conciliação bancária DIRETA recebível × extrato.
//
//   "Vendas = DRE e Bancos para conciliação. Lançamentos apenas Débitos e
//    Créditos (exceto Vendas). As contas Banco abastecem: Conciliados e
//    Lançamentos (exceto transferências e Vendas)."
//
// A entrada bancária da operadora (crédito do adquirente no extrato) concilia
// DIRETO com o recebível F360 — SEM lançamento intermediário no diário.
//
// Vínculo (2 pontas, cada uma na coleção certa):
//   recebivel.conciliado_com      = movimento.id  (relation → movimentos_extrato, mig 0207)
//   movimento.conciliado_recebivel = recebivel.id (relation → recebiveis, mig 0208)
// movimento.conciliado_com NÃO é usado (relation → lancamentos, legado).
//
// Actions:
//   conciliar    : movimento_id + recebivel_id → grava os 2 lados. Valida:
//                  movimento livre, recebível livre, valor igual (tolerância
//                  0,01; diferença > 0,01 → exige confirmar=true).
//   desconciliar : movimento_id OU recebivel_id → limpa os 2 lados.
//   auto         : varre movimentos de crédito pendentes nas contas de
//                  adquirente (conta_liquidacao das modalidades) e casa com
//                  recebível pendente por (conta, valor exato, vencimento ±3d);
//                  colisão → desempata por vencimento mais próximo; empate → pula.
//
// Auth: usuário autenticado (mesmo padrão do conciliar_movimento).
routerAdd(
  'POST',
  '/backend/v1/conciliar-recebivel',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    function agoraISO() {
      return new Date().toISOString()
    }

    function normKey(s) {
      // à prova de encoding (goja): mantém SÓ codepoints [0-9a-z]
      var out = String(s || '').toLowerCase()
      var r = ''
      for (var i = 0; i < out.length; i++) {
        var c = out.charCodeAt(i)
        if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) r += out[i]
      }
      return r
    }

    try {
      var body = e.requestInfo().body || {}
      var action = toStr(body.action).toLowerCase()

      if (action !== 'conciliar' && action !== 'desconciliar' && action !== 'auto') {
        return e.json(400, {
          success: false,
          message: 'Ação inválida. Utilize conciliar, desconciliar ou auto.',
        })
      }

      // ---------- CONCILIAR ----------
      if (action === 'conciliar') {
        var movimentoId = toStr(body.movimento_id)
        var recebivelId = toStr(body.recebivel_id)
        if (!movimentoId || !recebivelId) {
          return e.json(400, {
            success: false,
            message: 'Informe movimento_id e recebivel_id.',
          })
        }

        var movimento = null
        try {
          movimento = $app.findRecordById('movimentos_extrato', movimentoId)
        } catch (errM) {
          return e.json(404, { success: false, message: 'Movimento de extrato não encontrado.' })
        }
        var recebivel = null
        try {
          recebivel = $app.findRecordById('recebiveis', recebivelId)
        } catch (errR) {
          return e.json(404, { success: false, message: 'Recebível não encontrado.' })
        }

        // livre dos 2 lados? (movimento pode estar vinculado por lancamento
        // legado OU por recebível)
        var movLink = toStr(movimento.getString('conciliado_com'))
        var movLinkRec = toStr(movimento.getString('conciliado_recebivel'))
        if (movLink || movLinkRec) {
          return e.json(409, {
            success: false,
            message: 'Este movimento do extrato já está conciliado. Desconcilie primeiro.',
          })
        }
        var recLink = toStr(recebivel.getString('conciliado_com'))
        if (recLink) {
          return e.json(409, {
            success: false,
            message: 'Este recebível já está conciliado com um movimento. Desconcilie primeiro.',
          })
        }

        // valor: crédito do extrato = líquido do recebível (tolerância 0,01)
        var valMov = Math.abs(Number(movimento.get('valor') || 0))
        var valRec = Math.abs(Number(recebivel.get('valor_liquido') || 0))
        var dif = Math.round((valMov - valRec) * 100) / 100
        if (Math.abs(dif) > 0.01 && body.confirmar !== true) {
          return e.json(409, {
            success: false,
            message:
              'Valores divergem (extrato R$' +
              valMov.toFixed(2) +
              ' × recebível R$' +
              valRec.toFixed(2) +
              ', dif R$' +
              dif.toFixed(2) +
              '). Reenvie com confirmar=true para aceitar.',
            diferenca: dif,
          })
        }

        var via = toStr(body.conciliado_via).toLowerCase()
        if (via !== 'auto' && via !== 'manual') via = 'manual'

        recebivel.set('conciliado_com', movimento.id)
        recebivel.set('conciliado_em', agoraISO())
        recebivel.set('conciliado_via', via)
        $app.save(recebivel)

        movimento.set('conciliado_recebivel', recebivel.id)
        movimento.set('conciliado_via', via)
        movimento.set(
          'conciliado_por',
          via === 'auto' ? 'automática (recebível)' : 'manual (recebível)',
        )
        $app.save(movimento)

        return e.json(200, {
          success: true,
          message: 'Recebível conciliado com o movimento do extrato.',
          data: { movimento_id: movimento.id, recebivel_id: recebivel.id },
        })
      }

      // ---------- DESCONCILIAR ----------
      if (action === 'desconciliar') {
        var movId = toStr(body.movimento_id)
        var recId = toStr(body.recebivel_id)
        if (!movId && !recId) {
          return e.json(400, {
            success: false,
            message: 'Informe movimento_id ou recebivel_id.',
          })
        }

        var movimento = null
        var recebivel = null
        if (movId) {
          try {
            movimento = $app.findRecordById('movimentos_extrato', movId)
          } catch (errM2) {
            return e.json(404, { success: false, message: 'Movimento de extrato não encontrado.' })
          }
          var alvoId = toStr(movimento.getString('conciliado_recebivel'))
          if (alvoId) {
            try {
              recebivel = $app.findRecordById('recebiveis', alvoId)
            } catch (errR2) {
              recebivel = null
            }
          }
        } else {
          try {
            recebivel = $app.findRecordById('recebiveis', recId)
          } catch (errR3) {
            return e.json(404, { success: false, message: 'Recebível não encontrado.' })
          }
          var movAlvoId = toStr(recebivel.getString('conciliado_com'))
          if (movAlvoId) {
            try {
              movimento = $app.findRecordById('movimentos_extrato', movAlvoId)
            } catch (errM3) {
              movimento = null
            }
          }
        }

        if (recebivel) {
          recebivel.set('conciliado_com', null)
          recebivel.set('conciliado_em', null)
          recebivel.set('conciliado_via', '')
          $app.save(recebivel)
        }
        if (movimento) {
          movimento.set('conciliado_recebivel', null)
          movimento.set('conciliado_via', null)
          movimento.set('conciliado_por', '')
          $app.save(movimento)
        }

        return e.json(200, {
          success: true,
          message: 'Desconciliação realizada.',
          data: {
            movimento_id: movimento ? movimento.id : '',
            recebivel_id: recebivel ? recebivel.id : '',
          },
        })
      }

      // ---------- AUTO ----------
      var janelaDias = Number(body.janela_dias || 3)
      var limite = Number(body.limite || 200)

      // conta_liquidacao (contas_pagamento) → lista de modalidades que usam essa conta
      var modLiq = {}
      try {
        var mods = $app.findRecordsByFilter('modalidades_pgto', 'ativo = true', '', 100, 0)
        for (var mi = 0; mi < mods.length; mi++) {
          var m = mods[mi]
          var liqId = toStr(m.getString('conta_liquidacao'))
          if (liqId && !modLiq[liqId]) modLiq[liqId] = []
          if (liqId) modLiq[liqId].push(m)
        }
      } catch (errMods) {
        return e.json(500, {
          success: false,
          message: 'Falha ao ler modalidades: ' + String(errMods),
        })
      }

      // movimentos de crédito pendentes (sem vínculo legado E sem recebível)
      var movs = []
      try {
        movs = $app.findRecordsByFilter(
          'movimentos_extrato',
          'tipo = "Credito" && (conciliado_com = "" || conciliado_com = null) && (conciliado_recebivel = "" || conciliado_recebivel = null)',
          '-data',
          limite,
          0,
        )
      } catch (errMv) {
        return e.json(500, {
          success: false,
          message: 'Falha ao ler movimentos: ' + String(errMv),
        })
      }

      // cache de modalidades por normKey(nome) e normKey(texto) → conta_liquidacao
      var modByTxt = {}
      for (var mc = 0; mc < mods.length; mc++) {
        var mm = mods[mc]
        var liqMm = toStr(mm.getString('conta_liquidacao'))
        if (!liqMm) continue
        modByTxt[normKey(mm.getString('nome'))] = liqMm
        var textosMm = mm.get('textos_pdv') || []
        if (typeof textosMm === 'string') {
          try {
            textosMm = JSON.parse(textosMm)
          } catch (errP) {
            textosMm = []
          }
        }
        if (Array.isArray(textosMm) && textosMm.length > 0 && typeof textosMm[0] === 'number') {
          var sMm = ''
          for (var ccMm = 0; ccMm < textosMm.length; ccMm++)
            sMm += String.fromCharCode(textosMm[ccMm])
          try {
            textosMm = JSON.parse(sMm)
          } catch (errQ) {
            textosMm = []
          }
        }
        for (var tiMm = 0; tiMm < textosMm.length; tiMm++) {
          var tk = normKey(textosMm[tiMm])
          if (tk && !modByTxt[tk]) modByTxt[tk] = liqMm
        }
      }

      var casados = 0
      var puladosColisao = 0
      var detalhes = []
      for (var mv = 0; mv < movs.length && casados < 100; mv++) {
        var mov = movs[mv]
        var contaMov = toStr(mov.getString('conta'))
        var valMov2 = Math.abs(Number(mov.get('valor') || 0))
        if (!contaMov || !valMov2) continue

        // a conta do movimento é conta de adquirente? (conta_liquidacao de alguma modalidade)
        if (!modLiq[contaMov]) continue

        // candidatos: recebíveis pendentes casados com venda, valor_liquido = valMov
        var cands = []
        try {
          cands = $app.findRecordsByFilter(
            'recebiveis',
            'valor_liquido = {:v} && (conciliado_com = "" || conciliado_com = null) && match_venda_id != ""',
            '',
            20,
            0,
            { v: valMov2 },
          )
        } catch (errC) {
          continue
        }
        // filtra por conta do adquirente (conta_liquidacao da modalidade do recebível)
        var validos = []
        for (var ci = 0; ci < cands.length; ci++) {
          var c = cands[ci]
          var contaRec = modByTxt[normKey(c.getString('modalidade'))]
          if (contaRec === contaMov) validos.push(c)
        }

        if (validos.length === 0) continue
        if (validos.length > 1) {
          // colisão: desempata por vencimento mais próximo da data do movimento
          var dataMov = toStr(mov.getString('data')).slice(0, 10)
          var melhor = null
          var melhorDif = 999999
          var empate = false
          for (var vi = 0; vi < validos.length; vi++) {
            var venc = toStr(validos[vi].getString('vencimento')).slice(0, 10)
            if (!venc || !dataMov) continue
            var difDias = Math.abs(
              (new Date(venc + 'T00:00:00Z') - new Date(dataMov + 'T00:00:00Z')) / 86400000,
            )
            if (isNaN(difDias)) continue
            if (difDias < melhorDif) {
              melhorDif = difDias
              melhor = validos[vi]
              empate = false
            } else if (difDias === melhorDif) {
              empate = true
            }
          }
          if (!melhor || empate || melhorDif > janelaDias) {
            puladosColisao++
            continue
          }
          validos = [melhor]
        }

        var rec = validos[0]
        // janela de vencimento
        var dataMov2 = toStr(mov.getString('data')).slice(0, 10)
        var vencRec = toStr(rec.getString('vencimento')).slice(0, 10)
        if (vencRec && dataMov2) {
          var diasDif = Math.abs(
            (new Date(vencRec + 'T00:00:00Z') - new Date(dataMov2 + 'T00:00:00Z')) / 86400000,
          )
          if (isNaN(diasDif) || diasDif > janelaDias) continue
        }

        rec.set('conciliado_com', mov.id)
        rec.set('conciliado_em', agoraISO())
        rec.set('conciliado_via', 'auto')
        $app.save(rec)
        mov.set('conciliado_recebivel', rec.id)
        mov.set('conciliado_via', 'auto')
        mov.set('conciliado_por', 'automática (recebível)')
        $app.save(mov)
        casados++
        detalhes.push({
          movimento: mov.id,
          recebivel: rec.id,
          valor: valMov2,
          adquirente: toStr(rec.getString('adquirente')),
        })
      }

      return e.json(200, {
        success: true,
        message: 'Conciliação automática concluída.',
        data: { casados: casados, pulados_colisao: puladosColisao, detalhes: detalhes },
      })
    } catch (err) {
      console.error('Erro na conciliação recebível×extrato:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível processar a conciliação.',
      })
    }
  },
  $apis.requireAuth(),
)
