// pocketbase/hooks/caixa_movimentacao_lancamento.js
//
// A PONTE Caixa Diário -> Lançamentos (Fábio, 09/12/2026).
//
// "Ligar as ocorrências de modo que elas fiquem pendentes para a administração
// consolidar": uma saída de caixa tem de virar OCORRÊNCIA na fila de
// conferência, igual a NF-e faz.
//
// A fila é a aba "Pendente conferência" de Lançamentos, que lê
// `ativo = true && aguardando_aprovacao = true` (medido: 793 registros).
//
// POR QUE DOIS GATILHOS:
//   onRecordAfterCreateSuccess -> o INSERT é o caminho normal de uma saída nova.
//     (onRecordUpdate NÃO roda no create — provado: mov criada ficou com
//     lancamento_id vazio e só preencheu depois de um PATCH.)
//   onRecordUpdate             -> edição e exclusão no caixa aberto.
//
// IDEMPOTENTE: enquanto `lancamento_id` estiver vazio, cria o espelho; depois
// apenas sincroniza valor/descrição/conta/favorecido. Excluir no caixa inativa
// o espelho (nunca deleta).
//
// JSVM PocketBase (Goja): TODO o código fica dentro do callback. Declaração
// top-level não sobrevive (o build rejeita com "hook scoping error") — por isso
// o corpo é repetido nos dois gatilhos em vez de virar função compartilhada.

// ---------------- CREATE ----------------
onRecordAfterCreateSuccess((e) => {
  try {
    var ORIGEM_CAIXA = 'caixa_diario'

    var rec = e.record
    if (!rec) return e.next()

    var movId = String(rec.id || '')
    if (!movId) return e.next()

    var caixaId = ''
    try {
      caixaId = String(rec.get('caixa') || '')
    } catch (_) {
      caixaId = ''
    }
    if (!caixaId) return e.next()

    var planoContaId = ''
    try {
      planoContaId = String(rec.get('plano_conta') || '')
    } catch (_) {
      planoContaId = ''
    }
    if (!planoContaId) {
      console.log('[caixa_ponte] sem_plano_conta mov=' + movId)
      return e.next()
    }

    var valor = 0
    try {
      valor = Number(rec.get('valor') || 0)
    } catch (_) {
      valor = 0
    }
    if (!(valor > 0)) return e.next()

    var filialId = ''
    var filialNome = ''
    try {
      var caixa = $app.findRecordById('caixas', caixaId)
      filialId = String(caixa.get('filial') || '')
    } catch (errCaixa) {
      console.log('[caixa_ponte] caixa_invalido=' + caixaId + ' ' + String(errCaixa))
      return e.next()
    }
    if (!filialId) {
      console.log('[caixa_ponte] caixa_sem_filial=' + caixaId)
      return e.next()
    }
    try {
      var filialRec = $app.findRecordById('filiais', filialId)
      filialNome = String(filialRec.get('nome') || '')
    } catch (_) {
      filialNome = ''
    }

    var contaPgto = ''
    try {
      var contasCx = $app.findRecordsByFilter(
        'contas_pagamento',
        'ativo = true && tipo = "Dinheiro"',
        'nome',
        0,
        0,
      )
      if (contasCx && contasCx.length) {
        var alvo = String(filialNome).toUpperCase()
        for (var i = 0; i < contasCx.length; i++) {
          var nomeCx = String(contasCx[i].getString('nome') || '').toUpperCase()
          if (alvo && nomeCx.indexOf(alvo) !== -1) {
            contaPgto = String(contasCx[i].id || '')
            break
          }
        }
        if (!contaPgto) contaPgto = String(contasCx[0].id || '')
      }
    } catch (_) {
      contaPgto = ''
    }

    var dataMov = ''
    try {
      dataMov = String(rec.get('data') || '')
    } catch (_) {
      dataMov = ''
    }

    var favorecidoId = ''
    try {
      favorecidoId = String(rec.get('fornecedor') || '')
    } catch (_) {
      favorecidoId = ''
    }

    var descricao = ''
    try {
      descricao = String(rec.get('descricao') || '')
    } catch (_) {
      descricao = ''
    }

    try {
      var col = $app.findCollectionByNameOrId('lancamentos')
      var novo = new Record(col)
      novo.set('descricao', descricao || 'Saída de caixa')
      novo.set('valor', valor)
      novo.set('data', dataMov)
      novo.set('data_competencia', dataMov)
      novo.set('vencimento', dataMov)
      novo.set('conta', planoContaId)
      novo.set('filial', filialId)
      novo.set('natureza', 'Debito')
      novo.set('tipo', 'Debito')
      novo.set('tipo_pgto', 'Dinheiro')
      novo.set('ativo', true)
      // A OCORRÊNCIA nasce PENDENTE: é isso que a põe na fila da administração.
      novo.set('aguardando_aprovacao', true)
      novo.set('validado', false)
      // Marca de origem: o hook de volta usa isto para achar o filho do caixa.
      novo.set('origem_importacao', ORIGEM_CAIXA)
      if (favorecidoId) novo.set('favorecido', favorecidoId)
      if (contaPgto) novo.set('conta_pagamento', contaPgto)
      $app.save(novo)

      var novoId = String(novo.id || '')
      if (novoId) {
        try {
          rec.set('lancamento_id', novoId)
          $app.save(rec)
        } catch (errVinc) {
          console.log('[caixa_ponte] erro_vincular=' + String(errVinc))
        }
        console.log(
          '[caixa_ponte] criado lancamento=' + novoId + ' mov=' + movId + ' valor=' + valor,
        )
      }
    } catch (errCreate) {
      console.log('[caixa_ponte] erro_criar=' + String(errCreate))
    }
  } catch (errH) {
    console.log('[caixa_ponte] erro_create: ' + String(errH))
  }

  return e.next()
}, 'movimentacoes_caixa')

// ---------------- UPDATE (edição e exclusão) ----------------
onRecordUpdate((e) => {
  try {
    var ORIGEM_CAIXA = 'caixa_diario'

    var rec = e.record
    if (!rec) return e.next()

    var movId = String(rec.id || '')
    if (!movId) return e.next()

    var caixaId = ''
    try {
      caixaId = String(rec.get('caixa') || '')
    } catch (_) {
      caixaId = ''
    }
    if (!caixaId) return e.next()

    var ativo = true
    try {
      ativo = rec.get('ativo') !== false
    } catch (_) {
      ativo = true
    }

    var lancamentoIdAtual = ''
    try {
      lancamentoIdAtual = String(rec.get('lancamento_id') || '')
    } catch (_) {
      lancamentoIdAtual = ''
    }

    // Sem espelho ainda (ex.: movimentação antiga) -> cria agora.
    if (!lancamentoIdAtual) {
      if (ativo === false) return e.next()

      var planoContaIdU = ''
      try {
        planoContaIdU = String(rec.get('plano_conta') || '')
      } catch (_) {
        planoContaIdU = ''
      }
      if (!planoContaIdU) return e.next()

      var valorU = 0
      try {
        valorU = Number(rec.get('valor') || 0)
      } catch (_) {
        valorU = 0
      }
      if (!(valorU > 0)) return e.next()

      var filialIdU = ''
      var filialNomeU = ''
      try {
        var caixaU = $app.findRecordById('caixas', caixaId)
        filialIdU = String(caixaU.get('filial') || '')
      } catch (errCx) {
        console.log('[caixa_ponte] caixa_invalido=' + caixaId + ' ' + String(errCx))
        return e.next()
      }
      if (!filialIdU) return e.next()
      try {
        var filialRecU = $app.findRecordById('filiais', filialIdU)
        filialNomeU = String(filialRecU.get('nome') || '')
      } catch (_) {
        filialNomeU = ''
      }

      var contaPgtoU = ''
      try {
        var contasCxU = $app.findRecordsByFilter(
          'contas_pagamento',
          'ativo = true && tipo = "Dinheiro"',
          'nome',
          0,
          0,
        )
        if (contasCxU && contasCxU.length) {
          var alvoU = String(filialNomeU).toUpperCase()
          for (var j = 0; j < contasCxU.length; j++) {
            var nomeCxU = String(contasCxU[j].getString('nome') || '').toUpperCase()
            if (alvoU && nomeCxU.indexOf(alvoU) !== -1) {
              contaPgtoU = String(contasCxU[j].id || '')
              break
            }
          }
          if (!contaPgtoU) contaPgtoU = String(contasCxU[0].id || '')
        }
      } catch (_) {
        contaPgtoU = ''
      }

      var dataU = ''
      try {
        dataU = String(rec.get('data') || '')
      } catch (_) {
        dataU = ''
      }
      var favU = ''
      try {
        favU = String(rec.get('fornecedor') || '')
      } catch (_) {
        favU = ''
      }
      var descU = ''
      try {
        descU = String(rec.get('descricao') || '')
      } catch (_) {
        descU = ''
      }

      try {
        var colU = $app.findCollectionByNameOrId('lancamentos')
        var novoU = new Record(colU)
        novoU.set('descricao', descU || 'Saída de caixa')
        novoU.set('valor', valorU)
        novoU.set('data', dataU)
        novoU.set('data_competencia', dataU)
        novoU.set('vencimento', dataU)
        novoU.set('conta', planoContaIdU)
        novoU.set('filial', filialIdU)
        novoU.set('natureza', 'Debito')
        novoU.set('tipo', 'Debito')
        novoU.set('tipo_pgto', 'Dinheiro')
        novoU.set('ativo', true)
        novoU.set('aguardando_aprovacao', true)
        novoU.set('validado', false)
        novoU.set('origem_importacao', ORIGEM_CAIXA)
        if (favU) novoU.set('favorecido', favU)
        if (contaPgtoU) novoU.set('conta_pagamento', contaPgtoU)
        $app.save(novoU)

        var novoIdU = String(novoU.id || '')
        if (novoIdU) {
          try {
            rec.set('lancamento_id', novoIdU)
            $app.save(rec)
          } catch (errVincU) {
            console.log('[caixa_ponte] erro_vincular=' + String(errVincU))
          }
          console.log('[caixa_ponte] criado(update) lancamento=' + novoIdU + ' mov=' + movId)
        }
      } catch (errCreateU) {
        console.log('[caixa_ponte] erro_criar=' + String(errCreateU))
      }
      return e.next()
    }

    // Espelho existe -> sincroniza.
    var espelho = null
    try {
      espelho = $app.findRecordById('lancamentos', lancamentoIdAtual)
    } catch (_) {
      espelho = null
    }
    if (!espelho) {
      try {
        rec.set('lancamento_id', '')
        $app.save(rec)
      } catch (_) {}
      return e.next()
    }

    if (ativo === false) {
      try {
        if (espelho.get('ativo') !== false) {
          espelho.set('ativo', false)
          $app.save(espelho)
        }
      } catch (_) {}
      return e.next()
    }

    var mudou = false
    try {
      var vM = Number(rec.get('valor') || 0)
      if (Number(espelho.get('valor') || 0) !== vM) {
        espelho.set('valor', vM)
        mudou = true
      }
    } catch (_) {}
    try {
      var dM = String(rec.get('descricao') || '')
      if (String(espelho.get('descricao') || '') !== dM) {
        espelho.set('descricao', dM)
        mudou = true
      }
    } catch (_) {}
    try {
      var cM = String(rec.get('plano_conta') || '')
      if (cM && String(espelho.get('conta') || '') !== cM) {
        espelho.set('conta', cM)
        mudou = true
      }
    } catch (_) {}
    try {
      var fM = String(rec.get('fornecedor') || '')
      if (String(espelho.get('favorecido') || '') !== fM) {
        espelho.set('favorecido', fM)
        mudou = true
      }
    } catch (_) {}

    if (mudou) {
      try {
        $app.save(espelho)
      } catch (errSave) {
        console.log('[caixa_ponte] erro_sync=' + String(errSave))
      }
    }
  } catch (errH2) {
    console.log('[caixa_ponte] erro_update: ' + String(errH2))
  }

  return e.next()
}, 'movimentacoes_caixa')
