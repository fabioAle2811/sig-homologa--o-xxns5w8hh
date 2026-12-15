// pocketbase/hooks/criar_lancamento_conciliado.js
// Server-side route: POST /backend/v1/criar-lancamento-conciliado
// Endpoint atômico para criar um lançamento no sistema a partir de um movimento de extrato
// já conciliado em uma única transação, no padrão F360.
//
// Regras JSVM:
// - Funções utilitárias DENTRO do callback
// - Sem referências top-level
// - Transação atômica via $app.runInTransaction
// - Mensagens de erro em PT-BR sem detalhes técnicos

routerAdd(
  'POST',
  '/backend/v1/criar-lancamento-conciliado',
  (e) => {
    var authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { success: false, message: 'Não autenticado.' })
    }

    var toStr = function (v) {
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    var parseDateString = function (raw) {
      if (!raw) return ''
      var s = String(raw).trim()
      var match = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (!match) return ''
      var y = parseInt(match[1], 10)
      var m = parseInt(match[2], 10)
      var d = parseInt(match[3], 10)
      if (m < 1 || m > 12 || d < 1 || d > 31) return ''
      var mm = m < 10 ? '0' + m : '' + m
      var dd = d < 10 ? '0' + d : '' + d
      return match[1] + '-' + mm + '-' + dd + ' 00:00:00.000Z'
    }

    var round2 = function (num) {
      return Math.round(Number(num) * 100) / 100
    }

    try {
      var body = e.requestInfo().body || {}
      var movimentoId = toStr(body.movimentoId || body.movimento_id)

      if (!movimentoId) {
        return e.json(400, {
          success: false,
          message: 'Movimento de extrato não informado.',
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

      if (!movimento) {
        return e.json(404, {
          success: false,
          message: 'Movimento de extrato não encontrado.',
        })
      }

      // 2. Validações: não pode estar conciliado nem descartado
      var conciliadoCom = toStr(movimento.getString('conciliado_com'))
      if (conciliadoCom) {
        return e.json(400, {
          success: false,
          message: 'Este movimento já está conciliado.',
        })
      }

      var rawStatus = toStr(movimento.getString('status')).toLowerCase()
      if (rawStatus === 'descartado' || rawStatus === 'descarte') {
        return e.json(400, {
          success: false,
          message: 'Este movimento foi descartado e não pode ser criado.',
        })
      }

      // Dados do movimento
      var contaBancariaId = toStr(movimento.getString('conta'))
      var rawMovData = toStr(movimento.getString('data'))
      var parsedData = parseDateString(rawMovData)
      if (!parsedData) {
        return e.json(400, {
          success: false,
          message: 'Data do movimento de extrato inválida.',
        })
      }

      var movValor = movimento.getFloat('valor')
      var absValor = round2(Math.abs(Number(movValor) || 0))
      if (absValor <= 0) {
        return e.json(400, {
          success: false,
          message: 'O valor do movimento deve ser maior que zero.',
        })
      }

      var movTipoRaw = toStr(movimento.getString('tipo'))
      var movTipoUpper = movTipoRaw.toUpperCase()
      var mappedTipo = 'Debito'
      var mappedNatureza = 'Debito'
      if (movTipoUpper === 'CREDITO') {
        mappedTipo = 'Credito'
        mappedNatureza = 'Credito'
      } else {
        mappedTipo = 'Debito'
        mappedNatureza = 'Debito'
      }

      var movDescricao =
        toStr(movimento.getString('descricao')) || 'Lançamento via extrato bancário'
      var movDocumento = toStr(movimento.getString('num_documento'))

      // Helper para verificar se uma conta possui subcontas ativas
      var hasActiveChildren = function (cId) {
        if (!cId) return false
        try {
          var children = $app.findRecordsByFilter(
            'plano_contas_itens',
            'conta_pai = {:parentId} && ativo = true',
            '',
            1,
            0,
            { parentId: cId },
          )
          return Array.isArray(children) && children.length > 0
        } catch (_) {
          return false
        }
      }

      // 3. Resolução da conta contábil (rubrica do plano de contas)
      // Quando informada no override: validar se existe, está ativa, é analítica e sem subcontas ativas.
      var overrideConta = toStr(body.conta)
      var contaRubricaId = ''

      if (overrideConta) {
        var recContaOverride = null
        try {
          recContaOverride = $app.findRecordById('plano_contas_itens', overrideConta)
        } catch (_) {
          return e.json(400, {
            success: false,
            message: 'Conta contábil informada não encontrada.',
          })
        }

        if (!recContaOverride) {
          return e.json(400, {
            success: false,
            message: 'Conta contábil informada não encontrada.',
          })
        }

        var contaAtiva = recContaOverride.getBool('ativo')
        if (!contaAtiva) {
          return e.json(400, {
            success: false,
            message: 'A conta contábil selecionada está inativa.',
          })
        }

        var contaTipo = toStr(recContaOverride.getString('tipo')).toLowerCase()
        if (contaTipo !== 'analitica') {
          return e.json(400, {
            success: false,
            message: 'A conta contábil selecionada deve ser do tipo analítica.',
          })
        }

        if (hasActiveChildren(recContaOverride.id)) {
          return e.json(400, {
            success: false,
            message:
              'A conta contábil selecionada possui subcontas e não pode receber lançamentos.',
          })
        }

        contaRubricaId = recContaOverride.id
      } else {
        // Fallback: mesma resolução do transferencia_conta.js (conta folha ativa sem filhos ativos)
        try {
          var candidatas = $app.findRecordsByFilter(
            'plano_contas_itens',
            'ativo = true',
            'codigo',
            0,
            0,
          )

          if (Array.isArray(candidatas) && candidatas.length > 0) {
            var folhas = []
            for (var i = 0; i < candidatas.length; i++) {
              var cand = candidatas[i]
              if (!hasActiveChildren(cand.id)) {
                folhas.push(cand)
              }
            }

            var pool = folhas.length > 0 ? folhas : candidatas

            var normalizeText = function (str) {
              if (!str) return ''
              return String(str)
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .trim()
                .toUpperCase()
            }

            // Prioridade 1: conta dedicada "Transferencia entre Contas"
            // (por nome exato normalizado E/OU chave 9999 + grupo TRANSITORIO)
            for (var a = 0; a < pool.length; a++) {
              var nmeNorm = normalizeText(pool[a].getString('nome'))
              var grpNorm = normalizeText(pool[a].getString('grupo'))
              var chvStr = String(pool[a].get('chave_contabil') || '')
              if (
                nmeNorm === 'TRANSFERENCIA ENTRE CONTAS' &&
                (chvStr === '9999' || grpNorm === 'TRANSITORIO')
              ) {
                contaRubricaId = pool[a].id
                break
              }
            }

            // Se não encontrou com as duas condições, tenta apenas pelo nome exato no pool
            if (!contaRubricaId) {
              for (var a2 = 0; a2 < pool.length; a2++) {
                var nmeNorm2 = normalizeText(pool[a2].getString('nome'))
                if (nmeNorm2 === 'TRANSFERENCIA ENTRE CONTAS') {
                  contaRubricaId = pool[a2].id
                  break
                }
              }
            }

            // Prioridade 2: conta transitória 9999 / grupo TRANSITORIO
            if (!contaRubricaId) {
              for (var b = 0; b < pool.length; b++) {
                var chv = String(pool[b].get('chave_contabil') || '')
                var grp = normalizeText(pool[b].getString('grupo'))
                var nme = normalizeText(pool[b].getString('nome'))
                if (chv === '9999' || grp === 'TRANSITORIO' || nme.indexOf('TRANSIT') !== -1) {
                  contaRubricaId = pool[b].id
                  break
                }
              }
            }

            // Prioridade 3: primeira analítica
            if (!contaRubricaId) {
              for (var c = 0; c < pool.length; c++) {
                var tConta = String(pool[c].getString('tipo') || '').toLowerCase()
                if (tConta === 'analitica') {
                  contaRubricaId = pool[c].id
                  break
                }
              }
            }

            // Prioridade 4: primeira folha
            if (!contaRubricaId && pool.length > 0) {
              contaRubricaId = pool[0].id
            }
          }
        } catch (errPlano) {
          console.error(
            '[criar_lancamento_conciliado] Erro ao resolver rubrica contábil:',
            errPlano,
          )
        }

        if (!contaRubricaId) {
          return e.json(500, {
            success: false,
            message: 'Não foi possível resolver a conta contábil para o lançamento.',
          })
        }
      }

      // 4. Validação e resolução dos demais overrides
      // Valor
      var finalValor = absValor
      if (body.valor !== undefined && body.valor !== null && body.valor !== '') {
        var numVal = Number(body.valor)
        if (isNaN(numVal) || numVal <= 0) {
          return e.json(400, {
            success: false,
            message: 'O valor do lançamento deve ser maior que zero.',
          })
        }
        finalValor = round2(numVal)
      }

      // Data (Data Pagamento)
      var finalData = parsedData
      if (body.data !== undefined && body.data !== null && body.data !== '') {
        var parsedOverrideData = parseDateString(body.data)
        if (!parsedOverrideData) {
          return e.json(400, {
            success: false,
            message: 'Data informada é inválida.',
          })
        }
        finalData = parsedOverrideData
      }

      // Data de Competência (opcional, padrão finalData se não informada)
      var finalDataCompetencia = ''
      var rawCompetencia = body.data_competencia || body.dataCompetencia
      if (rawCompetencia !== undefined && rawCompetencia !== null && rawCompetencia !== '') {
        var parsedCompetencia = parseDateString(rawCompetencia)
        if (parsedCompetencia) {
          finalDataCompetencia = parsedCompetencia
        }
      }

      // Descrição
      var finalDescricao = movDescricao
      if (body.descricao !== undefined && body.descricao !== null) {
        var tDesc = toStr(body.descricao)
        if (tDesc) {
          finalDescricao = tDesc
        }
      }

      // Documento
      var finalDocumento = movDocumento
      if (body.documento !== undefined && body.documento !== null) {
        finalDocumento = toStr(body.documento)
      }

      // Favorecido (relation com fornecedores)
      var finalFavorecido = ''
      if (body.favorecido !== undefined && body.favorecido !== null) {
        var favId = toStr(body.favorecido)
        if (favId) {
          try {
            var recFav = $app.findRecordById('fornecedores', favId)
            if (recFav) {
              finalFavorecido = recFav.id
            } else {
              return e.json(400, {
                success: false,
                message: 'Favorecido informado não encontrado.',
              })
            }
          } catch (_) {
            return e.json(400, {
              success: false,
              message: 'Favorecido informado não encontrado.',
            })
          }
        }
      }

      // Forma de pagamento (tipo_pgto)
      var finalTipoPgto = ''
      if (body.tipo_pgto !== undefined && body.tipo_pgto !== null) {
        finalTipoPgto = toStr(body.tipo_pgto)
      }

      // 5. Resolução da filial (mesma do transferencia_conta.js)
      var resolveFilialId = function (rawVal) {
        if (!rawVal) return ''
        var valStr = toStr(rawVal)
        if (!valStr) return ''
        try {
          var recById = $app.findFirstRecordByFilter('filiais', 'id = {:id}', { id: valStr })
          if (recById) return recById.id
        } catch (_) {}
        try {
          var recByName = $app.findFirstRecordByFilter('filiais', 'nome = {:n}', { n: valStr })
          if (recByName) return recByName.id
        } catch (_) {}
        try {
          var recByLike = $app.findFirstRecordByFilter('filiais', 'nome ~ {:n}', { n: valStr })
          if (recByLike) return recByLike.id
        } catch (_) {}
        return valStr
      }

      var mapNomeToCanonicalFilial = function (nomeStr) {
        if (!nomeStr) return ''
        var upper = String(nomeStr).toUpperCase()
        if (upper.indexOf('SPAZIO') !== -1) return 'Spazio'
        if (upper.indexOf('BSIDE') !== -1 || upper.indexOf('B-SIDE') !== -1) return 'BSide'
        if (upper.indexOf('SANTO DISCO') !== -1) return 'Santo Disco'
        return ''
      }

      var resolveFilialFromConta = function (contaRec) {
        if (!contaRec) return ''
        var rawFiliaisRel = contaRec.get('filiais')
        var filialIdList = []
        if (Array.isArray(rawFiliaisRel)) {
          filialIdList = rawFiliaisRel
        } else if (typeof rawFiliaisRel === 'string' && rawFiliaisRel.trim() !== '') {
          var t = rawFiliaisRel.trim()
          if (t.charAt(0) === '[' && t.charAt(t.length - 1) === ']') {
            try {
              var parsed = JSON.parse(t)
              if (Array.isArray(parsed)) filialIdList = parsed
              else filialIdList = [t]
            } catch (_) {
              filialIdList = [t]
            }
          } else {
            filialIdList = [t]
          }
        }

        for (var f = 0; f < filialIdList.length; f++) {
          var fId = filialIdList[f]
          if (fId) {
            try {
              var fRec = $app.findRecordById('filiais', fId)
              if (fRec) {
                var cName = mapNomeToCanonicalFilial(fRec.getString('nome'))
                if (cName) return cName
              }
            } catch (_) {}
          }
        }

        var inferredFromNome = mapNomeToCanonicalFilial(contaRec.getString('nome'))
        if (inferredFromNome) return inferredFromNome

        var userFilialRaw = authRecord.get('filial')
        if (Array.isArray(userFilialRaw) && userFilialRaw.length > 0) {
          for (var u = 0; u < userFilialRaw.length; u++) {
            var ufName = mapNomeToCanonicalFilial(userFilialRaw[u])
            if (ufName) return ufName
          }
        } else if (typeof userFilialRaw === 'string' && userFilialRaw.trim() !== '') {
          var uName = mapNomeToCanonicalFilial(userFilialRaw)
          if (uName) return uName
        }

        return 'Spazio'
      }

      var contaRec = null
      if (contaBancariaId) {
        try {
          contaRec = $app.findRecordById('contas_pagamento', contaBancariaId)
        } catch (_) {
          contaRec = null
        }
      }

      var filialFinal = ''
      if (body.filial !== undefined && body.filial !== null && toStr(body.filial) !== '') {
        var canonicalOverrideFilial = mapNomeToCanonicalFilial(toStr(body.filial))
        if (!canonicalOverrideFilial) {
          return e.json(400, {
            success: false,
            message: 'Filial informada inválida. Opções válidas: Santo Disco, Spazio ou BSide.',
          })
        }
        filialFinal = canonicalOverrideFilial
      } else {
        filialFinal = resolveFilialFromConta(contaRec) || 'Spazio'
      }

      var currentUserId = toStr(authRecord.id)

      var createdLancamentoId = ''

      // 6. Execução em transação atômica
      $app.runInTransaction((txApp) => {
        var colLancamentos = txApp.findCollectionByNameOrId('lancamentos')

        var recLancamento = new Record(colLancamentos)
        var filialIdGravar = resolveFilialId(filialFinal)

        recLancamento.set('tipo', mappedTipo)
        recLancamento.set('natureza', mappedNatureza)
        recLancamento.set('filial', filialIdGravar)
        recLancamento.set('valor', finalValor)
        recLancamento.set('data', finalData)
        recLancamento.set('vencimento', finalData)
        if (finalDataCompetencia) {
          recLancamento.set('data_competencia', finalDataCompetencia)
        }
        recLancamento.set('conta', contaRubricaId)
        if (contaBancariaId) {
          recLancamento.set('conta_pagamento', contaBancariaId)
          recLancamento.set('conta_liquidacao', contaBancariaId)
        }
        recLancamento.set('liquidado', true)
        recLancamento.set('data_liquidacao', finalData)
        recLancamento.set('valor_liquidacao', finalValor)
        recLancamento.set('descricao', finalDescricao)
        if (finalDocumento) {
          recLancamento.set('documento', finalDocumento)
        }
        if (finalFavorecido) {
          recLancamento.set('favorecido', finalFavorecido)
        }
        if (finalTipoPgto) {
          recLancamento.set('tipo_pgto', finalTipoPgto)
        }
        recLancamento.set('conciliado', true)
        recLancamento.set('ativo', true)
        recLancamento.set('validado', true)
        recLancamento.set('tipo_origem', 'lancamento')
        recLancamento.set('tipo_mov', 'Nao Gera XML')
        recLancamento.set('multa', 0)
        recLancamento.set('juros', 0)
        recLancamento.set('outras_taxas', 0)
        recLancamento.set('desconto', 0)

        txApp.save(recLancamento)
        createdLancamentoId = recLancamento.id

        // Atualiza o movimento_extrato apontando para o novo lançamento
        var txMovimento = txApp.findRecordById('movimentos_extrato', movimentoId)
        txMovimento.set('conciliado_com', createdLancamentoId)
        txMovimento.set('conciliado_via', 'manual')
        txMovimento.set('conciliado_por', currentUserId || 'manual')

        txApp.save(txMovimento)
      })

      return e.json(200, {
        success: true,
        message: 'Lançamento criado e conciliado com sucesso.',
        lancamento_id: createdLancamentoId,
        movimento_id: movimentoId,
      })
    } catch (err) {
      console.error('[criar_lancamento_conciliado] Erro na criação e conciliação atômica:', err)
      return e.json(500, {
        success: false,
        message: 'Não foi possível criar e conciliar o lançamento.',
      })
    }
  },
  $apis.requireAuth(),
)
