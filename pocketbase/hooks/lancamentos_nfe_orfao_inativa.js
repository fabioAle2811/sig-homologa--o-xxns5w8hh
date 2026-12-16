// pocketbase/hooks/lancamentos_nfe_orfao_inativa.js
//
// Blindagem da fila de conferência de lançamentos (coleção "lancamentos").
//
// PROBLEMA REAL (caso NF 48644, reportado pelo Fábio):
// quando a NF-e entra automática e o operador classifica os ITENS, o
// RASCUNHO-RESUMO criado pelo fallback continua ativo e pendente. A despesa
// aparece duas vezes: o resumo com o valor total e as linhas de item somando o
// mesmo valor. Uma distração e a despesa é duplicada.
//
// ESTADO ANTERIOR DESTE HOOK: ele exigia `validado === true` no registro que
// entrava em estado resolvido. Mas a aprovação da fila (NfeFila.tsx /
// Lancamentos.tsx → aprovarLancamento) só grava `aguardando_aprovacao: false`
// e NUNCA toca `validado`. Conclusão: o guard nunca disparava por aprovação e
// a blindagem estava morta desde sempre.
//
// REGRA NOVA (segura, sem tocar item de ninguém):
// Só inativa linhas que sejam claramente RESUMO da nota, nunca linhas de item.
// Discriminador:
//   - RESUMO: qtd é 0, nulo ou vazio (o resumo do fallback nasce com qtd=0)
//   - ITEM: qtd > 0 (toda linha de <det> grava a quantidade)
// E só age quando existir, na MESMA nota, ao menos uma linha ativa com qtd > 0
// que já esteja resolvida (validado true OU aguardando_aprovacao false).
// Ou seja: o item foi classificado/aprovado, então o resumo perdeu a função.
//
// Regras rígidas:
// - NÃO deleta nada: só ativo = false.
// - Roda em UPDATE, nunca em create.
// - Nunca inativa linha com qtd > 0 (item) — mesmo que esteja pendente.
// - Corpo inteiro em try/catch; o guard nunca bloqueia o update.
//
// JSVM PocketBase (Goja): JS puro, callbacks isolados, nada top-level
// referenciado dentro do callback.

onRecordUpdate((e) => {
  try {
    var rec = e.record
    if (!rec) {
      return e.next()
    }

    var recId = String(rec.id || '')
    if (!recId) {
      return e.next()
    }

    // O registro só interessa quando ENTRA em estado resolvido:
    // validado true, OU aprovado (aguardando_aprovacao false).
    var validadoEntrante = false
    var aguardandoEntrante = true
    try {
      validadoEntrante = rec.get('validado') === true
    } catch (_) {
      validadoEntrante = false
    }
    try {
      var ag = rec.get('aguardando_aprovacao')
      aguardandoEntrante = ag === true
    } catch (_) {
      aguardandoEntrante = true
    }
    var resolvidoEntrante = validadoEntrante === true || aguardandoEntrante === false
    if (resolvidoEntrante !== true) {
      return e.next()
    }

    // Vínculo da nota: chave_acesso (44 dígitos), com fallback documento.
    var chaveAcesso = ''
    var documento = ''
    try {
      chaveAcesso = String(rec.get('chave_acesso') || '').trim()
    } catch (_) {
      chaveAcesso = ''
    }
    try {
      documento = String(rec.get('documento') || '').trim()
    } catch (_) {
      documento = ''
    }

    var campoVinculo = ''
    var valorVinculo = ''
    if (chaveAcesso !== '') {
      campoVinculo = 'chave_acesso'
      valorVinculo = chaveAcesso
    } else if (documento !== '') {
      campoVinculo = 'documento'
      valorVinculo = documento
    } else {
      return e.next()
    }

    // Todas as linhas ativas da mesma nota.
    var linhasNf = []
    try {
      linhasNf = e.app.findRecordsByFilter(
        'lancamentos',
        campoVinculo + ' = {:v} && ativo = true',
        '',
        0,
        0,
        { v: valorVinculo },
      )
    } catch (errBusca) {
      console.log('[inativa_nfe_resumo] erro_busca=' + String(errBusca))
      return e.next()
    }
    if (!linhasNf || linhasNf.length < 2) {
      // Nota com uma linha só: não há resumo a inativar (é o caso normal de nota
      // sem item, que DEVE permanecer na fila esperando classificação).
      return e.next()
    }

    // Existe item (qtd > 0) ativo e já resolvido nesta nota?
    //
    // ATENÇÃO à ordem: onRecordUpdate roda ANTES da gravação, então o registro
    // que disparou o hook ainda aparece com o estado ANTIGO no banco. Sem contar
    // o próprio `rec`, aprovar um item nunca satisfazia esta condição e o resumo
    // continuava ativo (comprovado na NF 48644: item aprovado, resumo intacto).
    var existeItemResolvido = false
    var recQtd = 0
    try {
      recQtd = Number(rec.get('qtd') || 0)
    } catch (_) {
      recQtd = 0
    }
    if (recQtd > 0) {
      existeItemResolvido = true
    }
    for (var i = 0; !existeItemResolvido && i < linhasNf.length; i++) {
      var ln = linhasNf[i]
      var qtdI = 0
      try {
        qtdI = Number(ln.get('qtd') || 0)
      } catch (_) {
        qtdI = 0
      }
      if (!(qtdI > 0)) continue
      var vI = false
      var aI = true
      try {
        vI = ln.get('validado') === true
      } catch (_) {
        vI = false
      }
      try {
        aI = ln.get('aguardando_aprovacao') === true
      } catch (_) {
        aI = true
      }
      if (vI === true || aI === false) {
        existeItemResolvido = true
        break
      }
    }
    if (!existeItemResolvido) {
      return e.next()
    }

    // Coleta os RESUMOS ativos restantes: qtd <= 0, pendentes, de importação
    // automática de NF-e, que não sejam o próprio registro do update.
    var resumos = []
    for (var j = 0; j < linhasNf.length; j++) {
      var linha = linhasNf[j]
      var linhaId = String(linha.id || '')
      if (!linhaId || linhaId === recId) {
        continue
      }

      var qtd = 0
      try {
        qtd = Number(linha.get('qtd') || 0)
      } catch (_) {
        qtd = 0
      }
      if (qtd > 0) {
        continue // é linha de ITEM: nunca mexer
      }

      var origemImport = ''
      var aguardando = false
      var validado = false
      var isRateioMaster = false
      try {
        origemImport = String(linha.get('origem_importacao') || '').trim()
      } catch (_) {
        origemImport = ''
      }
      try {
        aguardando = linha.get('aguardando_aprovacao') === true
      } catch (_) {
        aguardando = false
      }
      try {
        validado = linha.get('validado') === true
      } catch (_) {
        validado = false
      }
      try {
        isRateioMaster = linha.get('is_rateio_master') === true
      } catch (_) {
        isRateioMaster = false
      }

      if (
        origemImport === 'importacao-automatica-nfe' &&
        aguardando === true &&
        validado !== true &&
        isRateioMaster !== true
      ) {
        resumos.push(linha)
      }
    }
    if (resumos.length === 0) {
      return e.next()
    }

    // Inativa (nunca deleta). Salva via e.app (não $app): dentro de transação — gravação
    // atômica do lote (batch) — $app esperaria o próprio lock e travaria. e.app também não
    // dispara gates de request (15/12/2026).
    var idsInativados = []
    for (var k = 0; k < resumos.length; k++) {
      var resumo = resumos[k]
      try {
        resumo.set('ativo', false)
        var obsAtual = ''
        try {
          obsAtual = String(resumo.getString('observacao') || '')
        } catch (_) {
          obsAtual = ''
        }
        var marca = 'Resumo inativado automaticamente: itens da nota classificados.'
        if (obsAtual.indexOf(marca) === -1) {
          resumo.set('observacao', obsAtual ? obsAtual + ' | ' + marca : marca)
        }
        e.app.save(resumo)
        idsInativados.push(String(resumo.id || ''))
      } catch (errSave) {
        console.log('[inativa_nfe_resumo] erro_salvar=' + String(resumo.id) + ' ' + String(errSave))
      }
    }

    if (idsInativados.length > 0) {
      console.log(
        '[inativa_nfe_resumo] resumos_inativados=' +
          idsInativados.length +
          ' nf=' +
          valorVinculo +
          ' lancamento_id=' +
          recId +
          ' ids=' +
          idsInativados.join(','),
      )
    }
  } catch (errH) {
    console.log('[inativa_nfe_resumo] erro: ' + String(errH))
  }

  return e.next()
}, 'lancamentos')
