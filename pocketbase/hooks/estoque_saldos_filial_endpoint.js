// pocketbase/hooks/estoque_saldos_filial_endpoint.js
//
// GET /backend/v1/estoque/saldos-filial — SALDO DE TODOS OS ITENS, POR FILIAL, EM LOTE.
// Fase 1 da frente Lista de Compras (14/12/2026). SOMENTE LEITURA: não grava nada.
//
// Por que existe: a rota /estoque/saldo (estoque_saldo_endpoint.js) deriva o saldo de
// UM item. A Lista de Compras precisa do saldo de TODOS os itens de uma filial de uma
// vez. Esta rota percorre o filme (movimentacoes_estoque) uma única vez, paginado, e
// agrega por (item, filial).
//
// RÉGUA — a mesma da regra Hades "Saldo de estoque é derivado do filme, por filial"
// (mig 0374), acrescida da REGRA DE CORTE DO INVENTÁRIO decidida em 14/12/2026:
//   - ordem cronológica (data, created);
//   - entrada / estorno somam; baixa subtrai; correcao soma a quantidade com sinal;
//   - ajuste com origem "inventario" é o ÚNICO movimento arbitrado: fixa o saldo da
//     filial no valor contado (saldo_resultante) e vira a ÂNCORA da filial;
//   - CORTE: o inventário é feito com a casa fechada, entre o último dia útil do mês e
//     o primeiro movimento do dia útil seguinte. Logo, todo movimento (não-inventário)
//     com DIA <= dia da âncora já está dentro do contado e é ABSORVIDO — não altera o
//     saldo, mesmo que tenha sido lançado depois (ex.: NF-e atrasada);
//   - ajuste de outra origem (legado, anterior ao vocabulário de 14/12) segue a régua
//     antiga do Kardex: reposiciona pelo saldo_resultante. É contado em
//     `resumo.ajustes_legado` para ficar visível.
//   - "dia" = 10 primeiros caracteres de `data`, a mesma convenção do motor de vendas
//     (estoque_consumir_ficha) e do consumo da equipe.
//
// FILIAL SEMPRE POR ID (regra de projeto, 14/12/2026): `?filial=` recebe o id do
// cadastro Filiais. Esta rota nunca resolve filial por nome.
//
// Acesso: Admin. Usuários de filial entram quando users.filial virar relação (frente
// "filial por id") — até lá, filtrar por filial do usuário exigiria comparar nome.
//
// Query:
//   filial=<id>|todas   (default todas)
//   data=YYYY-MM-DD     posição no fim do dia (default: hoje)
//   itens=0             omite a lista de itens (só resumo e diagnóstico)
//   diagnostico=1       compara espelho estoque_atual x soma das filiais
//
// Regras JSVM: tudo inline no callback, try/catch, sem escopo top-level.

routerAdd('GET', '/backend/v1/estoque/saldos-filial', (e) => {
  try {
    var info = e.requestInfo()
    var auth = info && info.auth ? info.auth : e.auth
    // Chave de sonda (sonda_consulta_endpoint.js): leitura para o agente de desenvolvimento.
    var sondaBruta = String($secrets.get('SONDA_CHAVE') || '').split('|')
    var sondaEnviada = String(e.request.header.get('X-Sonda-Chave') || '')
    var viaSonda =
      sondaBruta[0].length >= 32 &&
      sondaEnviada === sondaBruta[0] &&
      Number(sondaBruta[1] || 0) > Date.now()
    if (!auth && !viaSonda) {
      return e.json(401, { sucesso: false, erro: 'Faça login para consultar saldos.' })
    }
    var role = viaSonda ? 'Admin' : String(auth.getString ? auth.getString('role') : '').trim()
    if (role !== 'Admin') {
      return e.json(403, {
        sucesso: false,
        erro: 'Consulta de saldos por filial disponível só para Admin nesta fase.',
      })
    }

    var q = info.query || {}
    var filialParam = String(q.filial || 'todas').trim()
    var todas = filialParam === '' || filialParam.toLowerCase() === 'todas'
    var dataParam = String(q.data || '').trim()
    var incluirItens = String(q.itens || '1').trim() !== '0'
    var diagnostico = String(q.diagnostico || '').trim() === '1'

    var hojeSP = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10)
    var diaFim = /^\d{4}-\d{2}-\d{2}$/.test(dataParam) ? dataParam : hojeSP
    var dataFim = diaFim + ' 23:59:59.999Z'

    // ---- Filiais (por id; nome só para exibir) ------------------------------
    var filiaisInfo = {}
    try {
      var fRecs = $app.findRecordsByFilter('filiais', 'id != ""', 'nome', 0, 0)
      for (var fi = 0; fi < fRecs.length; fi++) {
        filiaisInfo[fRecs[fi].id] = {
          id: fRecs[fi].id,
          nome: fRecs[fi].getString('nome'),
          ativa: fRecs[fi].getBool('ativa'),
        }
      }
    } catch (errF) {
      console.error('[estoque/saldos-filial] erro ao ler filiais:', errF)
    }
    if (!todas && !filiaisInfo[filialParam]) {
      return e.json(400, {
        sucesso: false,
        erro: 'Filial não encontrada pelo id informado.',
      })
    }

    // ---- Filme, paginado, agregado por (item, filial) -----------------------
    var filtro = 'data <= {:dataFim}'
    var params = { dataFim: dataFim }
    if (!todas) {
      filtro += ' && filial = {:filial}'
      params.filial = filialParam
    }

    var acc = {} // chave "tipoItem|itemId|filial" -> estado
    var resumo = {
      movimentos_lidos: 0,
      absorvidos_pelo_corte: 0,
      ajustes_legado: 0,
      ancoras_inventario: 0,
      tipos_desconhecidos: 0,
      sem_item: 0,
    }
    var PAGINA = 2000
    var offset = 0
    var guarda = 0
    while (true) {
      guarda++
      if (guarda > 500) {
        console.error('[estoque/saldos-filial] guarda de paginação atingida (1.000.000 movs)')
        break
      }
      var lote = []
      try {
        lote = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          filtro,
          'data,created,id',
          PAGINA,
          offset,
          params,
        )
      } catch (errM) {
        console.error('[estoque/saldos-filial] erro ao ler filme:', errM)
        return e.json(500, { sucesso: false, erro: 'Erro ao consultar o filme de estoque.' })
      }
      if (!lote || lote.length === 0) break

      for (var i = 0; i < lote.length; i++) {
        var m = lote[i]
        resumo.movimentos_lidos++
        var itemTipo = String(m.getString('item_tipo') || '').trim()
        var itemId = itemTipo === 'produto' ? m.getString('item_produto') : m.getString('item_sku')
        if (!itemId) {
          resumo.sem_item++
          continue
        }
        var fil = m.getString('filial') || 'sem_filial'
        var chave = itemTipo + '|' + itemId + '|' + fil
        var st = acc[chave]
        if (!st) {
          st = acc[chave] = {
            item_tipo: itemTipo,
            item_id: itemId,
            filial: fil,
            saldo: 0,
            ancora_dia: '',
            ancora_saldo: null,
            absorvidos: 0,
            movimentos: 0,
          }
        }
        st.movimentos++

        var tipo = String(m.getString('tipo') || '').trim()
        var origem = String(m.getString('origem') || '').trim()
        var qtd = Number(m.get('quantidade')) || 0
        var dia = String(m.getString('data') || '').slice(0, 10)
        var sRes = m.get('saldo_resultante')
        var temSRes = sRes !== null && sRes !== undefined && sRes !== ''

        if (tipo === 'ajuste' && origem === 'inventario') {
          // Âncora: o contado manda. Mesmo dia, o último lançado prevalece.
          st.saldo = temSRes ? Number(sRes) || 0 : 0
          st.ancora_dia = dia
          st.ancora_saldo = st.saldo
          resumo.ancoras_inventario++
          continue
        }

        if (st.ancora_dia && dia && dia <= st.ancora_dia) {
          st.absorvidos++
          resumo.absorvidos_pelo_corte++
          continue
        }

        if (tipo === 'entrada' || tipo === 'estorno') {
          st.saldo += qtd
        } else if (tipo === 'baixa') {
          st.saldo -= qtd
        } else if (tipo === 'correcao') {
          st.saldo += qtd
        } else if (tipo === 'ajuste') {
          resumo.ajustes_legado++
          if (temSRes) st.saldo = Number(sRes) || 0
          else st.saldo -= qtd
        } else {
          resumo.tipos_desconhecidos++
        }
      }

      if (lote.length < PAGINA) break
      offset += PAGINA
    }

    // ---- Itens: todos os que controlam estoque + os que aparecem no filme ---
    var itensInfo = {} // "tipo|id" -> info
    var carregar = function (colecao, tipoItem, campoNome) {
      var recs = []
      try {
        recs = $app.findRecordsByFilter(colecao, 'id != ""', 'codigo', 0, 0)
      } catch (errI) {
        console.error('[estoque/saldos-filial] erro ao ler ' + colecao + ':', errI)
        return
      }
      for (var r = 0; r < recs.length; r++) {
        var rec = recs[r]
        itensInfo[tipoItem + '|' + rec.id] = {
          item_tipo: tipoItem,
          item_id: rec.id,
          codigo: rec.getString('codigo'),
          nome: rec.getString(campoNome),
          unidade: tipoItem === 'sku' ? rec.getString('unidade_contagem') : '',
          ativo: rec.getBool('ativo'),
          conta_estoque: rec.getBool('conta_estoque'),
          espelho: Math.round((Number(rec.get('estoque_atual')) || 0) * 1000) / 1000,
          saldos: {},
          soma: 0,
        }
      }
    }
    carregar('skus', 'sku', 'item')
    carregar('produtos', 'produto', 'nome')

    for (var k in acc) {
      var s = acc[k]
      var ik = s.item_tipo + '|' + s.item_id
      var it = itensInfo[ik]
      if (!it) {
        it = itensInfo[ik] = {
          item_tipo: s.item_tipo,
          item_id: s.item_id,
          codigo: '',
          nome: '(item não encontrado no cadastro)',
          unidade: '',
          ativo: false,
          conta_estoque: false,
          espelho: 0,
          saldos: {},
          soma: 0,
        }
      }
      var saldoArr = Math.round(s.saldo * 1000) / 1000
      it.saldos[s.filial] = {
        saldo: saldoArr,
        inventario_dia: s.ancora_dia || null,
        absorvidos: s.absorvidos,
        movimentos: s.movimentos,
      }
      it.soma = Math.round((it.soma + saldoArr) * 1000) / 1000
    }

    var lista = []
    var divergentes = []
    var semInventario = 0
    var itensComSaldo = 0
    for (var key in itensInfo) {
      var item = itensInfo[key]
      var temMov = false
      for (var fk in item.saldos) {
        temMov = true
        if (!item.saldos[fk].inventario_dia) semInventario++
      }
      if (!item.conta_estoque && !temMov) continue
      if (temMov) itensComSaldo++
      lista.push(item)
      if (diagnostico && todas && item.conta_estoque) {
        var dif = Math.round((item.espelho - item.soma) * 1000) / 1000
        if (Math.abs(dif) > 0.001) {
          divergentes.push({
            item_tipo: item.item_tipo,
            item_id: item.item_id,
            codigo: item.codigo,
            nome: item.nome,
            espelho: item.espelho,
            soma_filiais: item.soma,
            diferenca: dif,
          })
        }
      }
    }
    lista.sort(function (a, b) {
      return String(a.codigo).localeCompare(String(b.codigo))
    })

    var resposta = {
      sucesso: true,
      somente_leitura: true,
      filial: todas ? 'todas' : filialParam,
      data_corte: diaFim,
      filiais: Object.keys(filiaisInfo).map(function (id) {
        return filiaisInfo[id]
      }),
      resumo: {
        movimentos_lidos: resumo.movimentos_lidos,
        itens_listados: lista.length,
        itens_com_movimento: itensComSaldo,
        pares_item_filial_sem_inventario: semInventario,
        ancoras_inventario: resumo.ancoras_inventario,
        absorvidos_pelo_corte: resumo.absorvidos_pelo_corte,
        ajustes_legado: resumo.ajustes_legado,
        tipos_desconhecidos: resumo.tipos_desconhecidos,
        movimentos_sem_item: resumo.sem_item,
      },
      regua:
        'Saldo derivado do filme por (item, filial); inventário é âncora; movimentos com dia <= dia do inventário são absorvidos.',
    }

    if (diagnostico) {
      if (!todas) {
        resposta.diagnostico = {
          aviso: 'O diagnóstico espelho x soma só vale com filial=todas.',
        }
      } else {
        divergentes.sort(function (a, b) {
          return Math.abs(b.diferenca) - Math.abs(a.diferenca)
        })
        resposta.diagnostico = {
          itens_estoque_avaliados: lista.filter(function (x) {
            return x.conta_estoque
          }).length,
          itens_espelho_divergente: divergentes.length,
          maiores_divergencias: divergentes.slice(0, 50),
        }
      }
    }

    if (incluirItens) resposta.itens = lista

    console.log(
      '[estoque/saldos-filial] ok filial=' +
        resposta.filial +
        ' corte=' +
        diaFim +
        ' movs=' +
        resumo.movimentos_lidos +
        ' itens=' +
        lista.length +
        (resposta.diagnostico && resposta.diagnostico.itens_espelho_divergente !== undefined
          ? ' divergentes=' + resposta.diagnostico.itens_espelho_divergente
          : ''),
    )

    return e.json(200, resposta)
  } catch (errGeral) {
    console.error('[estoque/saldos-filial] erro inesperado:', errGeral)
    return e.json(500, { sucesso: false, erro: 'Erro inesperado ao calcular saldos por filial.' })
  }
})
