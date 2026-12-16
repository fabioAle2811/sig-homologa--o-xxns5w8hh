// Server-side route: POST /backend/v1/conciliar-movimento
// Endpoint para conciliar ou desconciliar movimentos de extrato com lançamentos do sistema.
// Requer autenticação ($apis.requireAuth()).
//
// Parâmetros no body JSON:
// - action (string, obrigatório): "conciliar" ou "desconciliar"
// - movimento_id (string, obrigatório): ID do registro em movimentos_extrato
// - lancamento_id (string, opcional se lancamentos_ids for fornecido): ID do registro principal em lancamentos
// - lancamentos_ids (array de strings, opcional): IDs dos lançamentos do grupo a conciliar (suporte N→1)
// - conciliado_via (string, opcional): "manual" ou "auto"
// - conciliado_por (string, opcional): descrição do autor
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - try/catch defensivo
// - Mensagens de erro em PT-BR sem detalhes técnicos

routerAdd(
  'POST',
  '/backend/v1/conciliar-movimento',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    try {
      var body = e.requestInfo().body || {}
      var action = toStr(body.action).toLowerCase()
      var movimentoId = toStr(body.movimento_id)

      if (!movimentoId) {
        return e.json(400, {
          success: false,
          message: 'Movimento de extrato não informado.',
        })
      }

      if (action !== 'conciliar' && action !== 'desconciliar') {
        return e.json(400, {
          success: false,
          message: 'Ação inválida. Utilize conciliar ou desconciliar.',
        })
      }

      // 1. Busca o movimento do extrato
      var movimento = null
      try {
        movimento = $app.findRecordById('movimentos_extrato', movimentoId)
      } catch (_) {
        return e.json(404, {
          success: false,
          message: 'Movimento de extrato não encontrado.',
        })
      }

      if (action === 'conciliar') {
        // Normaliza lista de IDs dos lançamentos (retrocompatível com lancamento_id único)
        var lancamentosIdsList = []
        if (Array.isArray(body.lancamentos_ids) && body.lancamentos_ids.length > 0) {
          for (var i = 0; i < body.lancamentos_ids.length; i++) {
            var idItem = toStr(body.lancamentos_ids[i])
            if (idItem && lancamentosIdsList.indexOf(idItem) === -1) {
              lancamentosIdsList.push(idItem)
            }
          }
        }

        var singleLancamentoId = toStr(body.lancamento_id)
        if (singleLancamentoId && lancamentosIdsList.indexOf(singleLancamentoId) === -1) {
          lancamentosIdsList.unshift(singleLancamentoId)
        }

        if (lancamentosIdsList.length === 0) {
          return e.json(400, {
            success: false,
            message: 'Lançamento do sistema não informado para conciliação.',
          })
        }

        // EXPANSÃO POR PAYMENT BATCH (12/12/2026 — pedido do Fábio).
        //
        // Um pagamento no banco quita N títulos: no caso do Aldo Rosa, um PIX
        // de R$ 905,00 quitou 3 títulos (181 + 543 + 181). O extrato mostra UM
        // movimento; a conciliação recebia UM título.
        //
        // Regra do mercado (SAP Payment Batch): "a single outgoing payment
        // order will be generated containing all the payment items". O que o
        // banco vê é o PAGAMENTO, não o título.
        //
        // Então: se o movimento (ou um dos títulos recebidos) aponta para um
        // settlement do tipo Pagamento, o conjunto de títulos é o POOL do
        // batch — e é ele que se concilia, nunca um filho solto.
        var settlementDoMov = toStr(movimento.getString('settlement_id'))
        var expansaoPorBatch = false
        if (!settlementDoMov) {
          // Descobre pelo título: o pai do primeiro que tiver settlement
          for (var sdl = 0; sdl < lancamentosIdsList.length; sdl++) {
            try {
              var recProbe = $app.findRecordById('lancamentos', lancamentosIdsList[sdl])
              var sidProbe = toStr(recProbe.getString('settlement_id'))
              if (sidProbe) {
                settlementDoMov = sidProbe
                break
              }
            } catch (_ep) {}
          }
        }

        if (settlementDoMov) {
          var settle = null
          try {
            settle = $app.findRecordById('settlements', settlementDoMov)
          } catch (_es) {
            settle = null
          }
          // Só expande para PAGAMENTO. No netting a conciliação é por perna
          // (cada empresa contra o seu próprio movimento), não pelo pool.
          if (settle && toStr(settle.getString('tipo')) === 'Pagamento') {
            var filhos = []
            try {
              filhos = $app.findRecordsByFilter(
                'settlement_itens',
                'settlement = {:sid}',
                'id',
                500,
                0,
                { sid: settlementDoMov },
              )
            } catch (_ef) {
              filhos = []
            }
            if (filhos && filhos.length > 0) {
              var pool = []
              var contasDoBatch = {}
              var contasDistintas = 0
              for (var f = 0; f < filhos.length; f++) {
                var lancIdF = toStr(filhos[f].getString('lancamento'))
                if (!lancIdF || pool.indexOf(lancIdF) !== -1) continue
                pool.push(lancIdF)
                // GUARDA DO PAR DE TRANSFERENCIA (bug 13/12, print do Fabio).
                //
                // Uma transferencia interna tem DUAS pernas: debito numa conta
                // e credito em OUTRA, com o MESMO `liquidacao_id`. O backfill
                // agrupou as duas no mesmo payment batch, e o batch passou a
                // somar zero: -4.500 + 4.500 = 0. Ao conciliar contra o
                // extrato de -4.500, a guarda via "saldo R$ 0,00" e recusava.
                //
                // Um payment batch paga UM favorecido com UMA conta. Se o pool
                // tem contas distintas, nao e pagamento — e transferencia, e a
                // conciliacao e POR PERNA (cada conta contra o seu movimento).
                try {
                  var recFilho = $app.findRecordById('lancamentos', lancIdF)
                  var cf = toStr(recFilho.getString('conta_pagamento'))
                  if (cf && !contasDoBatch[cf]) {
                    contasDoBatch[cf] = true
                    contasDistintas++
                  }
                } catch (_ecf) {}
              }
              if (contasDistintas > 1) {
                // Nao expande: deixa a conciliacao seguir título a título.
                console.log(
                  '[conciliar] settlement ' +
                    settlementDoMov +
                    ' tem ' +
                    contasDistintas +
                    ' contas distintas (par de transferencia) — sem expansao',
                )
                pool = []
              }
              // O pool do batch manda: concilia os N títulos do pagamento.
              if (pool.length > 0) {
                lancamentosIdsList = pool
                expansaoPorBatch = true
              }
            }
          }
        }

        // Valida que o movimento não está conciliado.
        //
        // EXCEÇÃO (12/12): se o vínculo existente aponta para um FILHO do
        // mesmo payment batch, o movimento não está "tomado" — está
        // parcialmente conciliado por um filho só. É o caso do Aldo Rosa:
        // o extrato aponta o título de R$ 543,00 e os outros 2 (181 + 181)
        // ficaram órfãos. Aqui o batch completo assume e fecha os três.
        var currentLink = toStr(movimento.getString('conciliado_com'))
        if (currentLink) {
          var linkEhFilhoDoBatch = false
          if (expansaoPorBatch) {
            for (var lc = 0; lc < lancamentosIdsList.length; lc++) {
              if (lancamentosIdsList[lc] === currentLink) linkEhFilhoDoBatch = true
            }
          }
          if (!linkEhFilhoDoBatch) {
            return e.json(400, {
              success: false,
              message: 'Este movimento de extrato já se encontra conciliado.',
            })
          }
        }

        // Validação de vínculo prévio dos lançamentos:
        // Permite o caso 1 lançamento -> N movimentos (ex.: saldo líquido fechando com
        // 1 crédito e 1 débito do extrato, ou múltiplos movimentos parciais).
        // Um lançamento pode receber mais de um movimento SE todos os movimentos forem
        // da mesma conta bancária e dentro de uma janela de conciliação compatível (±5 dias).
        // Bloqueia apenas se o lançamento estiver conciliado com movimento de OUTRA conta
        // bancária diferente da conta do movimento atual.
        var movContaId = toStr(movimento.getString('conta'))
        var movDataStr0 = toStr(movimento.getString('data')).substring(0, 10)
        for (var vIdx = 0; vIdx < lancamentosIdsList.length; vIdx++) {
          var vid = lancamentosIdsList[vIdx]
          var vinculos = []
          try {
            vinculos = $app.findRecordsByFilter(
              'movimentos_extrato',
              'conciliado_com = {:lid} && id != {:mid}',
              '',
              10,
              0,
              { lid: vid, mid: movimentoId },
            )
          } catch (vErr) {
            vinculos = []
          }
          if (vinculos && vinculos.length > 0) {
            for (var vk = 0; vk < vinculos.length; vk++) {
              var vConta = toStr(vinculos[vk].getString('conta'))
              if (movContaId && vConta && movContaId !== vConta) {
                return e.json(409, {
                  success: false,
                  message:
                    'Lançamento já conciliado com movimento de outra conta bancária (' +
                    vinculos[vk].getString('descricao') +
                    '). Desconcilie primeiro se quiser refazer.',
                })
              }
            }
          }
        }

        // 2. Busca e valida todos os lançamentos do grupo
        var recordsToReconcile = []
        for (var rIdx = 0; rIdx < lancamentosIdsList.length; rIdx++) {
          var targetId = lancamentosIdsList[rIdx]
          var lancRecord = null
          try {
            lancRecord = $app.findRecordById('lancamentos', targetId)
          } catch (_) {
            return e.json(404, {
              success: false,
              message: 'Lançamento do sistema não encontrado (' + targetId + ').',
            })
          }

          if (!lancRecord) {
            return e.json(404, {
              success: false,
              message: 'Lançamento do sistema não encontrado (' + targetId + ').',
            })
          }

          recordsToReconcile.push(lancRecord)
        }

        // Valor EFETIVO do lançamento para conferência de soma (em centavos):
        // valor_liquidacao quando > 0, senão |valor|.
        // 16/12/2026: o "Ajuste de liquidação" (tipo_origem = ajuste_liquidacao) fica FORA
        // da soma — regra do Hades "Grupos por liquidacao_id somam saldo líquido
        // assinado". Ele só registra o desconto/encargo; o dinheiro já está no
        // valor_liquidacao do título. Contá-lo (pelo |valor|, já que ele não tem
        // valor_liquidacao) somava o desconto duas vezes.
        function valorEfetivoCents(recLanc) {
          if (toStr(recLanc.getString('tipo_origem')).toLowerCase() === 'ajuste_liquidacao')
            return 0
          var vl = Number(recLanc.get('valor_liquidacao') || 0)
          if (vl > 0) return Math.round(vl * 100)
          return Math.round(Math.abs(Number(recLanc.get('valor') || 0)) * 100)
        }

        var movValorAbsCents = Math.round(Math.abs(Number(movimento.get('valor') || 0)) * 100)

        // GUARDA DE SOMA (bug 07/12/2026, screenshot Sicredi; fechada em
        // 12/12/2026): o movimento de extrato só casa com MAIS DE UM lançamento
        // quando a SOMA ABSOLUTA dos valores deles equivale ao valor absoluto do
        // movimento (tolerância ±0,01). Caso provado: movimento de -2.250,00
        // marcado com dois lançamentos (-2.250,00 e -4.918,49 "Revolut").
        //
        // ANTES a guarda só rodava em AUTO ("manual é escolha do operador") e
        // foi por essa porta que entraram 6 grupos errados: um boleto de
        // laticínio e um PIX para terceiro conciliados contra o mesmo lançamento
        // de panceta; R$ 7.000,00 contra uma saída de R$ 143,81. Operador
        // escolhendo não é operador conferindo.
        //
        // AGORA vale nos DOIS modos:
        //   AUTO   -> 409 sem saída (a máquina não decide sobre dinheiro errado)
        //   MANUAL -> 409 com os números na tela + `confirmar_divergencia: true`
        //             para seguir mesmo assim, com a divergência registrada em
        //             conciliado_por (rastro de auditoria).
        // Um único lançamento de valor exato continua passando sozinho.
        var viaAuto = toStr(body.conciliado_via).toLowerCase() === 'auto'
        var confirmarDivergencia =
          body.confirmar_divergencia === true ||
          toStr(body.confirmar_divergencia).toLowerCase() === 'true'
        var divergenciaConfirmada = false
        var saldoDivergenteCents = 0
        var movimentoDivergenteCents = 0
        if (recordsToReconcile.length > 1) {
          // GUARDA DE SALDO ASSINADO (corrigida 12/12/2026 — print do Fábio).
          //
          // A versão anterior somava VALORES ABSOLUTOS. Num netting
          // (compensação entre empresas do grupo) isso nunca fecha: um grupo
          // com Mútuo 6.856,19 a pagar + Giro 7.000,00 a receber somava
          // 13.856,19, enquanto o único movimento do extrato é o LÍQUIDO de
          // 143,81. A guarda então bloqueava o caso CERTO.
          //
          // A regra do mercado (bilateral netting — EmLedger, NetSuite):
          // os saldos brutos são COMPENSADOS e o que circula é a diferença.
          // Logo a conferência é do SALDO LÍQUIDO ASSINADO do grupo contra o
          // movimento, não da soma dos módulos.
          //
          // Aceita as duas leituras legítimas:
          //   (a) |saldo do grupo| == |movimento|  -> netting/compensação
          //   (b) soma dos |valores| == |movimento| -> grupo N:1 do mesmo sinal
          var somaAbsCents = 0
          var saldoAssinadoCents = 0
          for (var gs = 0; gs < recordsToReconcile.length; gs++) {
            var gRec = recordsToReconcile[gs]
            somaAbsCents += valorEfetivoCents(gRec)
            var gTipo = toStr(gRec.getString('tipo'))
            saldoAssinadoCents +=
              gTipo === 'Credito' ? valorEfetivoCents(gRec) : -valorEfetivoCents(gRec)
          }

          var movTipo = toStr(movimento.getString('tipo'))
          var movAssinadoCents = movTipo === 'Credito' ? movValorAbsCents : -movValorAbsCents

          var fechaNetting = Math.abs(saldoAssinadoCents - movAssinadoCents) <= 1
          var fechaSoma = Math.abs(somaAbsCents - movValorAbsCents) <= 1

          if (!fechaNetting && !fechaSoma) {
            var exatosAuto = []
            for (var ge = 0; ge < recordsToReconcile.length; ge++) {
              if (valorEfetivoCents(recordsToReconcile[ge]) === movValorAbsCents) {
                exatosAuto.push(recordsToReconcile[ge])
              }
            }
            if (exatosAuto.length === 1) {
              // Um único título bate o valor exato: não é grupo, é 1:1.
              // Vale nos dois modos: em AUTO o backend estreita (comportamento
              // original de 07/12); em MANUAL o operador pode ter selecionado a
              // mais e o 1:1 exato é a intenção legítima.
              recordsToReconcile = exatosAuto
            } else if (viaAuto) {
              return e.json(409, {
                success: false,
                message:
                  'O saldo dos lançamentos (R$' +
                  (saldoAssinadoCents / 100).toFixed(2) +
                  ') não fecha com o movimento do extrato (R$' +
                  (movAssinadoCents / 100).toFixed(2) +
                  '). A conciliação automática só aceita grupo quando o saldo líquido dos valores equivale ao movimento; caso contrário, concilie 1:1 por valor exato.',
              })
            } else if (!confirmarDivergencia) {
              return e.json(409, {
                success: false,
                requer_confirmacao: true,
                soma_lancamentos: saldoAssinadoCents / 100,
                valor_movimento: movAssinadoCents / 100,
                diferenca: (saldoAssinadoCents - movAssinadoCents) / 100,
                message:
                  'O saldo dos lançamentos (R$' +
                  (saldoAssinadoCents / 100).toFixed(2) +
                  ') não fecha com o movimento do extrato (R$' +
                  (movAssinadoCents / 100).toFixed(2) +
                  '), diferença de R$' +
                  (Math.abs(saldoAssinadoCents - movAssinadoCents) / 100).toFixed(2) +
                  '. Confira os lançamentos: se a divergência for intencional, confirme para conciliar mesmo assim.',
              })
            } else {
              // Confirmado pelo operador: segue, mas deixa o rastro.
              divergenciaConfirmada = true
              saldoDivergenteCents = saldoAssinadoCents
              movimentoDivergenteCents = movAssinadoCents
            }
          }
        }

        // Escolha do lançamento PRINCIPAL para vincular em movimento.conciliado_com:
        // Se lancamento_id foi fornecido explicitamente e está na lista, usamos ele como principal.
        // Caso contrário, selecionamos o lançamento com maior valor absoluto do grupo (ou o primeiro como desempate).
        var principalRecord = recordsToReconcile[0]
        if (singleLancamentoId) {
          for (var p = 0; p < recordsToReconcile.length; p++) {
            if (recordsToReconcile[p].id === singleLancamentoId) {
              principalRecord = recordsToReconcile[p]
              break
            }
          }
        } else if (recordsToReconcile.length > 1) {
          var maxVal = Math.abs(Number(recordsToReconcile[0].get('valor') || 0))
          for (var p2 = 1; p2 < recordsToReconcile.length; p2++) {
            var curVal = Math.abs(Number(recordsToReconcile[p2].get('valor') || 0))
            if (curVal > maxVal) {
              maxVal = curVal
              principalRecord = recordsToReconcile[p2]
            }
          }
        }

        var lancamentoPrincipalId = principalRecord.id

        // Origem da conciliação (auto ou manual) e descrição PT-BR
        var conciliadoVia = toStr(body.conciliado_via).toLowerCase()
        if (conciliadoVia !== 'auto' && conciliadoVia !== 'manual') {
          conciliadoVia = 'manual'
        }
        var conciliadoPor = toStr(body.conciliado_por)
        if (!conciliadoPor) {
          conciliadoPor = conciliadoVia === 'auto' ? 'automática' : 'manual'
        }
        // Rastro de auditoria: se a soma não fechou e o operador confirmou mesmo
        // assim, isso fica registrado no próprio lançamento.
        if (divergenciaConfirmada) {
          conciliadoPor =
            conciliadoPor +
            ' [divergência confirmada: saldo R$' +
            (saldoDivergenteCents / 100).toFixed(2) +
            ' x movimento R$' +
            (movimentoDivergenteCents / 100).toFixed(2) +
            ']'
        }
        // GUARDA DE CONTA (bug 11/12/2026): em conciliação AUTO o movimento de
        // extrato só casa com lançamento da MESMA conta bancária. O movimento
        // do Santander nunca deve marcar a perna de crédito do Nubank de um
        // par de transferência. Conciliação MANUAL não muda (escolha explícita
        // do operador, revisada pelo dono).
        if (conciliadoVia === 'auto') {
          for (var gc = 0; gc < recordsToReconcile.length; gc++) {
            var gLanc = recordsToReconcile[gc]
            var gContaLanc =
              toStr(gLanc.getString('conta_liquidacao')) ||
              toStr(gLanc.getString('conta_pagamento'))
            if (movContaId && gContaLanc && movContaId !== gContaLanc) {
              return e.json(409, {
                success: false,
                message:
                  'Conciliação automática exige a mesma conta bancária: o movimento é de outra conta que o lançamento (' +
                  gLanc.getString('descricao') +
                  ').',
              })
            }
          }
        }

        // Data de LIQUIDAÇÃO passa a ser a data do EXTRATO (melhor prática F360):
        // mantém a data de competência do lançamento e atualiza data_liquidacao
        // para a data do movimento bancário (liquidação de fato).
        var movDataStr = toStr(movimento.getString('data')).substring(0, 10)
        var movDataFull = movDataStr ? movDataStr + ' 00:00:00.000Z' : ''
        // valor do movimento (base do valor liquidado quando não houver soma de grupo)
        var movValorFull = Number(movimento.get('valor') || 0)

        // Atualiza movimento_extrato -> aponta conciliado_com para o lançamento principal e grava origem
        movimento.set('conciliado_com', lancamentoPrincipalId)
        movimento.set('conciliado_via', conciliadoVia)
        movimento.set('conciliado_por', conciliadoPor)
        // PAYMENT BATCH: o extrato passa a apontar para o PAGAMENTO, nao
        // para um titulo solto. E o que o mercado faz (SAP: "payment advice
        // for a single outgoing payment order").
        if (expansaoPorBatch && settlementDoMov) {
          movimento.set('settlement_id', settlementDoMov)
        }
        $app.save(movimento)

        // Atualiza todos os lançamentos do grupo -> conciliado = true (+ data_liquidacao = extrato + conciliado_mov_id = movimentoId)
        var reconciledIds = []
        // Soma absoluta (em centavos) já comprometida com este movimento —
        // base da guarda de soma da propagação por grupo abaixo.
        var somaComitadaCents = 0
        for (var sc = 0; sc < recordsToReconcile.length; sc++) {
          somaComitadaCents += valorEfetivoCents(recordsToReconcile[sc])
        }
        for (var sIdx = 0; sIdx < recordsToReconcile.length; sIdx++) {
          var rec = recordsToReconcile[sIdx]
          rec.set('conciliado', true)
          rec.set('conciliado_mov_id', movimentoId)
          if (movDataFull) {
            rec.set('data_liquidacao', movDataFull)
          }
          // VALOR LIQUIDADO (Fábio, 05/12/2026).
          //
          // A conciliação gravava `liquidado = true` e `data_liquidacao`, mas NUNCA
          // `valor_liquidacao` — o campo ficava no default 0. Resultado medido: 88
          // lançamentos conciliados com valor real e valor_liquidacao = 0, o que
          // faz qualquer relatório de "quanto foi pago" reportar zero.
          //
          // O valor liquidado é o que DE FATO saiu/entrou na conta: a SOMA dos
          // movimentos de extrato vinculados a este lançamento (regra N para 1 do
          // Hades). No caso 1-para-1 é o valor do próprio movimento; no N-para-1 é
          // a soma. Provado nos 88 retroativos: soma dos movimentos == valor do
          // lançamento em 88/88.
          //
          // Multa/juros/desconto NÃO entram aqui: eles são calculados no ato do
          // pagamento (liquidar_lancamento.js) e viram lançamentos derivados. A
          // conciliação apenas atesta o que o banco mostrou.
          if (movValorFull > 0) {
            // SÓ 1:1. Num grupo (netting ou N:1), o valor do movimento NÃO é a
            // parte de cada título — foi exatamente esse raciocínio que gravou
            // 143,81 num Mútuo de 6.856,19 e num Giro de 7.000.
            //
            // Num netting, cada título mantém o SEU valor liquidado: os brutos
            // são compensados entre si e o movimento do extrato é só o líquido
            // que circulou. Quem confere a compensação é a guarda de saldo
            // assinado, acima — não este campo.
            var somaMovsRec = 0
            try {
              var movsDoRec = $app.findRecordsByFilter(
                'movimentos_extrato',
                'conciliado_com = {:lid}',
                '',
                100,
                0,
                { lid: rec.id },
              )
              for (var mv = 0; mv < movsDoRec.length; mv++) {
                somaMovsRec += Number(movsDoRec[mv].get('valor') || 0)
              }
            } catch (somaErr) {
              somaMovsRec = 0
            }
            if (somaMovsRec <= 0) {
              somaMovsRec = movValorFull
            }
            if (reconciledIds.length === 0 && recordsToReconcile.length === 1) {
              // 1 título contra o movimento: aqui sim o valor do banco manda
              // (pagamento parcial, encargos do banco, etc.).
              rec.set('valor_liquidacao', Math.round(somaMovsRec * 100) / 100)
            } else if (!(Number(rec.get('valor_liquidacao') || 0) > 0)) {
              // Grupo: só preenche o que estiver vazio; nunca sobrescreve o
              // valor já liquidado de cada título.
              rec.set('valor_liquidacao', Math.round(somaMovsRec * 100) / 100)
            }
          }
          $app.save(rec)
          reconciledIds.push(rec.id)

          // Grupo por liquidacao_id (propagação existente) OU por transferencia_id
          // (transferências criam par débito/crédito sem liquidacao_id comum —
          // conciliar um lado concilia o par inteiro; auditoria 07/10)
          var transfId = toStr(rec.getString('transferencia_id'))
          if (transfId) {
            try {
              var transfGroup = $app.findRecordsByFilter(
                'lancamentos',
                'transferencia_id = {:tid} && id != {:currId}',
                '',
                100,
                0,
                { tid: transfId, currId: rec.id },
              )
              for (var tg = 0; tg < transfGroup.length; tg++) {
                var tRec = transfGroup[tg]
                // Guarda de conta: a propagação do grupo não cruza contas
                // bancárias (movimento do Santander nunca marca o Nubank).
                var tContaLanc =
                  toStr(tRec.getString('conta_liquidacao')) ||
                  toStr(tRec.getString('conta_pagamento'))
                if (movContaId && tContaLanc && movContaId !== tContaLanc) continue
                if (reconciledIds.indexOf(tRec.id) === -1) {
                  // GUARDA DE SOMA: o membro do grupo só entra se a soma
                  // absoluta dos valores continuar equivalente ao valor do
                  // movimento (±0,01) — nunca arrasta lançamento não
                  // relacionado só por compartilhar transferencia_id.
                  var novoTotalT = somaComitadaCents + valorEfetivoCents(tRec)
                  if (Math.abs(novoTotalT - movValorAbsCents) > 1) continue
                  tRec.set('conciliado', true)
                  tRec.set('conciliado_mov_id', movimentoId)
                  if (movDataFull) {
                    tRec.set('data_liquidacao', movDataFull)
                  }
                  $app.save(tRec)
                  reconciledIds.push(tRec.id)
                  somaComitadaCents = novoTotalT
                }
              }
            } catch (tErr) {
              console.error('Erro ao conciliar par da transferência:', tErr)
            }
          }

          // Grupo por liquidacao_id (mantém propagação existente)
          var liqId = toStr(rec.getString('liquidacao_id'))
          if (liqId) {
            try {
              var groupRecords = $app.findRecordsByFilter(
                'lancamentos',
                'liquidacao_id = {:lid} && id != {:currId}',
                '',
                100,
                0,
                { lid: liqId, currId: rec.id },
              )
              for (var g = 0; g < groupRecords.length; g++) {
                var gRec = groupRecords[g]
                // Guarda de conta: a propagação do grupo não cruza contas
                // bancárias.
                var gContaMembro =
                  toStr(gRec.getString('conta_liquidacao')) ||
                  toStr(gRec.getString('conta_pagamento'))
                if (movContaId && gContaMembro && movContaId !== gContaMembro) continue
                if (reconciledIds.indexOf(gRec.id) === -1) {
                  // GUARDA DE SOMA: o membro do grupo só entra se a soma
                  // absoluta dos valores continuar equivalente ao valor do
                  // movimento (±0,01) — nunca arrasta lançamento não
                  // relacionado só por compartilhar liquidacao_id (bug Revolut
                  // 07/12/2026: -4.918,49 arrastado para movimento de -2.250).
                  // PAYMENT BATCH (12/12/2026): quando e batch, todos os filhos
                  // entram — a soma do batch E o valor do movimento por
                  // construcao (validada na guarda de saldo assinado acima).
                  // Sem isso, 543 + 181 ja estoura 905 e o 3o filho ficaria
                  // orfao (bug do caso Aldo Rosa).
                  var novoTotalG = somaComitadaCents + valorEfetivoCents(gRec)
                  if (!expansaoPorBatch && Math.abs(novoTotalG - movValorAbsCents) > 1) continue
                  gRec.set('conciliado', true)
                  gRec.set('conciliado_mov_id', movimentoId)
                  $app.save(gRec)
                  reconciledIds.push(gRec.id)
                  somaComitadaCents = novoTotalG
                }
              }
            } catch (groupErr) {
              console.error('Erro ao conciliar lançamentos do mesmo grupo de liquidação:', groupErr)
            }
          }
        }

        // REANCORAGEM DO VALOR LIQUIDADO POR TÍTULO (defeito 5, 11/12/2026).
        //
        // O bloco acima grava `valor_liquidacao = soma dos movimentos vinculados
        // ao registro`. Num grupo N:1 todos os títulos apontam para o MESMO
        // movimento, então TODOS recebiam o total do grupo: o Giro INSS de
        // R$ 426,30 ficou gravado como R$ 783,44 (o valor dos dois títulos).
        //
        // Regra correta: quando o grupo FECHA (a soma dos títulos que se
        // comprometeram equivale ao movimento), o que cada título pagou é o
        // SEU PRÓPRIO valor — os ajustes (multa/juros/desconto) não passam por
        // aqui, viram lançamentos derivados em liquidar_lancamento.js.
        // Um grupo de 1 título mantém o valor do movimento na íntegra.
        if (reconciledIds.length > 1 && Math.abs(somaComitadaCents - movValorAbsCents) <= 1) {
          for (var rk = 0; rk < reconciledIds.length; rk++) {
            var rkRec = null
            try {
              rkRec = $app.findRecordById('lancamentos', reconciledIds[rk])
            } catch (_) {
              rkRec = null
            }
            if (!rkRec) continue
            var rkValorCents = Math.round(Math.abs(Number(rkRec.get('valor') || 0)) * 100)
            var rkAtualCents = Math.round(Number(rkRec.get('valor_liquidacao') || 0) * 100)
            if (rkValorCents > 0 && rkValorCents !== rkAtualCents) {
              rkRec.set('valor_liquidacao', rkValorCents / 100)
              $app.save(rkRec)
            }
          }
        }

        // Dedupe: a propagacao por liquidacao_id e por transferencia_id pode
        // reinserir o mesmo id. Devolver repetido confunde a tela.
        var reconciledUnicos = []
        for (var ru = 0; ru < reconciledIds.length; ru++) {
          if (reconciledUnicos.indexOf(reconciledIds[ru]) === -1) {
            reconciledUnicos.push(reconciledIds[ru])
          }
        }
        return e.json(200, {
          success: true,
          message: 'Movimento conciliado com sucesso.',
          data: {
            movimento_id: movimentoId,
            lancamento_id: lancamentoPrincipalId,
            lancamentos_ids: reconciledUnicos,
            settlement_id: expansaoPorBatch ? settlementDoMov : '',
            conciliado: true,
          },
        })
      } else {
        // action === 'desconciliar'
        var linkedLancamentoId = toStr(movimento.getString('conciliado_com'))

        // Limpa o vínculo e os campos de origem no movimento de extrato
        movimento.set('conciliado_com', null)
        movimento.set('conciliado_via', null)
        movimento.set('conciliado_por', '')
        $app.save(movimento)

        if (linkedLancamentoId) {
          // OPÇÃO C (Fábio, 11/10): o alvo pode ser RECEBÍVEL (conciliação direta
          // recebível × extrato — hook conciliar_recebivel.js grava recebível.id
          // em movimento.conciliado_com). Detecta pelo lookup: não é lançamento
          // → tenta recebível e limpa os campos de vínculo dele.
          var isRecebivelAlvo = false
          try {
            $app.findRecordById('lancamentos', linkedLancamentoId)
          } catch (notLanc) {
            isRecebivelAlvo = true
          }
          if (isRecebivelAlvo) {
            try {
              var recAlvo = $app.findRecordById('recebiveis', linkedLancamentoId)
              recAlvo.set('conciliado_com', null)
              recAlvo.set('conciliado_em', null)
              recAlvo.set('conciliado_via', '')
              $app.save(recAlvo)
            } catch (recErr) {
              console.error('Erro ao limpar recebível vinculado:', recErr)
            }
          } else {
            try {
              var linkedLancamento = $app.findRecordById('lancamentos', linkedLancamentoId)
              if (linkedLancamento) {
                // Verifica se AINDA RESTA algum outro movimento de extrato vinculado a este lançamento
                var outrosMovs = []
                try {
                  outrosMovs = $app.findRecordsByFilter(
                    'movimentos_extrato',
                    'conciliado_com = {:lid} && id != {:mid}',
                    '',
                    5,
                    0,
                    { lid: linkedLancamentoId, mid: movimentoId },
                  )
                } catch (oErr) {
                  outrosMovs = []
                }

                if (outrosMovs && outrosMovs.length > 0) {
                  // O lançamento ainda possui outro(s) movimento(s) vinculado(s) (1 lançamento -> N movimentos).
                  // Mantém o lançamento conciliado = true e atualiza conciliado_mov_id para apontar para o movimento remanescente.
                  linkedLancamento.set('conciliado', true)
                  linkedLancamento.set('conciliado_mov_id', outrosMovs[0].id)
                  $app.save(linkedLancamento)
                } else {
                  // Nenhum outro movimento vinculado ao lançamento principal.
                  // Desconcilia o lançamento principal.
                  //
                  // CADA MACACO NO SEU GALHO (Fábio, 17/11/2026):
                  // Desconciliar DESCONCILIA. Não toca em `liquidado` nem em
                  // `data_liquidacao` — isso é trabalho do desliquidar, que por
                  // sua vez exige desconciliação prévia.
                  //
                  // Aqui havia `set('data_liquidacao', get('data'))`, que
                  // sobrescrevia a data de pagamento com a de EMISSÃO. Efeito
                  // medido: liquidar em 22/10, conciliar, desconciliar ->
                  // a data virava 24/09 (competência).
                  linkedLancamento.set('conciliado', false)
                  linkedLancamento.set('conciliado_mov_id', '')
                  $app.save(linkedLancamento)

                  // P1: desconciliação N→1 COMPLETA apenas quando não restam movimentos vinculados.
                  // Busca parceiros por liquidacao_id / transferencia_id
                  var idsDoGrupo = [linkedLancamentoId]
                  var linkedLiqId = toStr(linkedLancamento.getString('liquidacao_id'))
                  var linkedTransfId = toStr(linkedLancamento.getString('transferencia_id'))
                  try {
                    var grupo = []
                    if (linkedLiqId) {
                      grupo = grupo.concat(
                        $app.findRecordsByFilter(
                          'lancamentos',
                          'liquidacao_id = {:lid} && id != {:currId}',
                          '',
                          100,
                          0,
                          { lid: linkedLiqId, currId: linkedLancamentoId },
                        ),
                      )
                    }
                    if (linkedTransfId) {
                      grupo = grupo.concat(
                        $app.findRecordsByFilter(
                          'lancamentos',
                          'transferencia_id = {:tid} && id != {:currId}',
                          '',
                          100,
                          0,
                          { tid: linkedTransfId, currId: linkedLancamentoId },
                        ),
                      )
                    }
                    for (var gi = 0; gi < grupo.length; gi++) {
                      var gId = toStr(grupo[gi].id)
                      if (gId && idsDoGrupo.indexOf(gId) === -1) idsDoGrupo.push(gId)
                    }
                  } catch (gErr) {
                    console.error('Erro ao montar grupo da desconciliação:', gErr)
                  }

                  // Também inclui quaisquer lançamentos com conciliado_mov_id apontando para este movimento
                  try {
                    var movMembers = $app.findRecordsByFilter(
                      'lancamentos',
                      'conciliado_mov_id = {:mid}',
                      '',
                      100,
                      0,
                      { mid: movimentoId },
                    )
                    for (var mmb = 0; mmb < movMembers.length; mmb++) {
                      var mmbId = toStr(movMembers[mmb].id)
                      if (mmbId && idsDoGrupo.indexOf(mmbId) === -1) idsDoGrupo.push(mmbId)
                    }
                  } catch (mmbErr) {
                    console.error('Erro ao buscar membros por conciliado_mov_id:', mmbErr)
                  }

                  // 1) desconcilia os membros do grupo (conciliado=false e conciliado_mov_id='')
                  for (var ti = 0; ti < idsDoGrupo.length; ti++) {
                    if (idsDoGrupo[ti] === linkedLancamentoId) continue
                    try {
                      var tRec = $app.findRecordById('lancamentos', idsDoGrupo[ti])
                      // Só desconcilia. `liquidado` e `data_liquidacao` são do
                      // desliquidar (Fábio, 17/11/2026).
                      tRec.set('conciliado', false)
                      tRec.set('conciliado_mov_id', '')
                      $app.save(tRec)
                    } catch (tdErr) {
                      console.error('Erro ao desconciliar membro do grupo:', tdErr)
                    }
                  }

                  // 2) TODOS os movimentos que apontam para QUALQUER membro do grupo
                  //    voltam a pendente (N→1 completa)
                  for (var mi = 0; mi < idsDoGrupo.length; mi++) {
                    try {
                      var movsDoMembro = $app.findRecordsByFilter(
                        'movimentos_extrato',
                        'conciliado_com = {:lid}',
                        '',
                        100,
                        0,
                        { lid: idsDoGrupo[mi] },
                      )
                      for (var mj = 0; mj < movsDoMembro.length; mj++) {
                        var movSolto = movsDoMembro[mj]
                        if (toStr(movSolto.id) === movimentoId) continue // principal já limpo acima
                        movSolto.set('conciliado_com', null)
                        movSolto.set('conciliado_via', null)
                        movSolto.set('conciliado_por', '')
                        $app.save(movSolto)
                      }
                    } catch (mmErr) {
                      console.error('Erro ao liberar movimentos do grupo:', mmErr)
                    }
                  }
                }
              }
            } catch (linkedErr) {
              console.error(
                'Lançamento vinculado não encontrado ou falha ao atualizar status:',
                linkedErr,
              )
            }
          }
        } else {
          // Caso o movimento não tenha conciliado_com direto mas existam lançamentos vinculados por conciliado_mov_id
          try {
            var orphanMembers = $app.findRecordsByFilter(
              'lancamentos',
              'conciliado_mov_id = {:mid}',
              '',
              100,
              0,
              { mid: movimentoId },
            )
            for (var om = 0; om < orphanMembers.length; om++) {
              var oRec = orphanMembers[om]
              // Se há algum movimento de extrato com conciliado_com apontando para este lançamento, preserva
              var oMovs = []
              try {
                oMovs = $app.findRecordsByFilter(
                  'movimentos_extrato',
                  'conciliado_com = {:lid} && id != {:mid}',
                  '',
                  1,
                  0,
                  { lid: oRec.id, mid: movimentoId },
                )
              } catch (_) {
                oMovs = []
              }
              if (oMovs && oMovs.length > 0) {
                oRec.set('conciliado', true)
                oRec.set('conciliado_mov_id', oMovs[0].id)
                $app.save(oRec)
              } else {
                oRec.set('conciliado', false)
                oRec.set('conciliado_mov_id', '')
                // Só desconcilia — não mexe em liquidação (Fábio, 17/11/2026).
                $app.save(oRec)
              }
            }
          } catch (omErr) {
            console.error(
              'Erro ao limpar lançamentos por conciliado_mov_id na desconciliação:',
              omErr,
            )
          }
        }

        return e.json(200, {
          success: true,
          message: 'Desconciliação realizada com sucesso.',
          data: {
            movimento_id: movimentoId,
            desconciliado: true,
          },
        })
      }
    } catch (err) {
      console.error('Erro na conciliação bancária:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível processar a conciliação.',
      })
    }
  },
  $apis.requireAuth(),
)
