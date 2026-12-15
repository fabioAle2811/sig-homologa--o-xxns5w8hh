// Server-side route: GET /backend/v1/estoque/movimento
// Balanco do estoque por item no periodo (o "modo Periodo" do Kardex).
// Nasceu do benchmark Mogo x SIG (rel 94 — Movimento de Estoque Sintetico).
//
// Query: ?de=YYYY-MM-DD&ate=YYYY-MM-DD&filial=<id|todas>&modo=movimento|saldo
//
// Devolve, por item: abertura, entradas decompostas (compra/ajuste/producao),
// saidas decompostas (venda/manual/perda/equipe), fechamento, custo, valor,
// estoque_atual gravado e o desvio entre os dois.
//
// A CONFERENCIA (abertura + entradas - saidas vs estoque_atual) e' APENAS ALERTA.
// Decisao do Fabio em 16/11/2026: nao bloqueia nada.
//
// Nota de implementacao: usa findRecordsByFilter (padrao do projeto) em vez de
// $app.db().newQuery, que nesta versao do runtime rejeita o bind ("must be a pointer").

routerAdd('GET', '/backend/v1/estoque/movimento', (e) => {
  var auth = null
  try {
    var info = e.requestInfo()
    auth = info && info.auth ? info.auth : e.auth
  } catch (_) {
    auth = e.auth
  }
  if (!auth) {
    return e.json(401, { sucesso: false, erro: 'Nao autorizado. Faca login para continuar.' })
  }

  try {
    var q = {}
    try {
      var inf = e.requestInfo()
      q = (inf && inf.query) || {}
    } catch (_) {
      q = {}
    }

    var deParam = String(q.de || '').trim()
    var ateParam = String(q.ate || '').trim()
    var filialParam = String(q.filial || 'todas').trim()
    var modo = String(q.modo || 'movimento').trim()
    var grupoParam = String(q.grupo || '').trim()

    var ymd = function (d) {
      return (
        d.getFullYear() +
        '-' +
        ('0' + (d.getMonth() + 1)).slice(-2) +
        '-' +
        ('0' + d.getDate()).slice(-2)
      )
    }

    var deDia = ''
    var ateDia = ''
    if (/^\d{4}-\d{2}-\d{2}$/.test(deParam) && /^\d{4}-\d{2}-\d{2}$/.test(ateParam)) {
      deDia = deParam
      ateDia = ateParam
    } else {
      var agora = new Date()
      ateDia = ymd(agora)
      var d30 = new Date(agora.getTime() - 30 * 24 * 60 * 60 * 1000)
      deDia = ymd(d30)
    }
    var deISO = deDia + ' 00:00:00.000Z'
    var ateISO = ateDia + ' 23:59:59.999Z'

    // ---------- filtro base ----------
    var partesAb = ['data < {:de}']
    var partesMov = ['data >= {:de}', 'data <= {:ate}']
    var paramsAb = { de: deISO }
    var paramsMov = { de: deISO, ate: ateISO }

    if (filialParam && filialParam.toLowerCase() !== 'todas') {
      partesAb.push('filial = {:filial}')
      partesMov.push('filial = {:filial}')
      paramsAb.filial = filialParam
      paramsMov.filial = filialParam
    }

    // Uma leitura por janela (nunca filtro composto com ||): o runtime nao
    // garante o operador entre grupos, e um filtro malformado devolve vazio
    // em silencio — que foi o que aconteceu na primeira versao.
    var movsTodos = []
    try {
      // 1) movimentos DENTRO do periodo
      // ATENCAO: limit=0 devolve ZERO registros neste runtime (nao significa "sem limite").
      var LIMITE = 100000
      var dentroPeriodo = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        partesMov.join(' && '),
        'data',
        LIMITE,
        0,
        paramsMov,
      )
      var z1
      var vistos = {}
      for (z1 = 0; z1 < dentroPeriodo.length; z1++) {
        var rMov = dentroPeriodo[z1]
        vistos[rMov.id] = 1
        movsTodos.push(rMov)
      }
      // 2) movimentos ANTES do periodo (abertura)
      var antes = $app.findRecordsByFilter(
        'movimentacoes_estoque',
        partesAb.join(' && '),
        'data',
        LIMITE,
        0,
        paramsAb,
      )
      for (z1 = 0; z1 < antes.length; z1++) {
        var rAb = antes[z1]
        if (vistos[rAb.id]) continue
        movsTodos.push(rAb)
      }
    } catch (err2) {
      console.error('[estoque/movimento] erro ao ler o filme: ' + err2)
      return e.json(500, {
        sucesso: false,
        erro: 'Erro ao ler as movimentacoes de estoque: ' + String(err2),
      })
    }

    // ---------- agrega por item ----------
    var mapa = {}
    var chave = function (t, id) {
      return String(t || '') + '|' + String(id || '')
    }
    var criar = function (t, id) {
      return {
        item_tipo: t,
        item_id: id,
        abertura: 0,
        ent_compra: 0,
        ent_ajuste: 0,
        ent_producao: 0,
        ent_outras: 0,
        sai_venda: 0,
        sai_manual: 0,
        sai_perda: 0,
        sai_equipe: 0,
        sai_outras: 0,
        qtd_movs: 0,
      }
    }

    var i
    for (i = 0; i < movsTodos.length; i++) {
      var m = movsTodos[i]
      var tItem = String(m.getString('item_tipo') || 'sku')
      var idItem = String(m.getString('item_sku') || m.getString('item_produto') || '')
      if (!idItem) continue
      var k = chave(tItem, idItem)
      if (!mapa[k]) mapa[k] = criar(tItem, idItem)

      var tipo = String(m.getString('tipo') || '')
      var orig = String(m.getString('origem') || '')
      var qtd = Number(m.get('quantidade')) || 0
      var dataMov = String(m.getString('data') || '')

      // Vocabulário (Hades, 14/12/2026): estorno e correção trazem o SINAL na quantidade
      // (somam como entrada: positiva soma, negativa subtrai); perda é baixa com origem perda.
      var ehEntrada = tipo === 'entrada' || tipo === 'estorno' || tipo === 'correcao'
      var dentro = dataMov >= deISO && dataMov <= ateISO

      if (dataMov < deISO) {
        // ABERTURA: entrada soma, baixa/perda subtrai, ajuste reposiciona (nao soma)
        if (ehEntrada) mapa[k].abertura += qtd
        else if (tipo === 'ajuste') {
          /* ajuste reposiciona: nao entra na soma linear */
        } else mapa[k].abertura -= qtd
      } else if (dentro) {
        mapa[k].qtd_movs += 1
        if (ehEntrada) {
          if (orig === 'nfe') mapa[k].ent_compra += qtd
          else if (orig === 'contagem') mapa[k].ent_ajuste += qtd
          else if (orig === 'producao') mapa[k].ent_producao += qtd
          else mapa[k].ent_outras += qtd
        } else {
          if (tipo === 'perda' || orig === 'perda') mapa[k].sai_perda += qtd
          else if (orig === 'venda') mapa[k].sai_venda += qtd
          else if (orig === 'manual') mapa[k].sai_manual += qtd
          else if (orig === 'consumo_equipe') mapa[k].sai_equipe += qtd
          else mapa[k].sai_outras += qtd
        }
      }
    }

    // ---------- carrega os itens ----------
    var idsSku = []
    var idsProd = []
    var kk
    for (kk in mapa) {
      if (mapa[kk].item_tipo === 'sku') idsSku.push(mapa[kk].item_id)
      else if (mapa[kk].item_tipo === 'produto') idsProd.push(mapa[kk].item_id)
    }

    var infoSku = {}
    var infoProd = {}
    var carregar = function (colecao, ids, destino, ehSku) {
      var passo = 100
      var p
      for (p = 0; p < ids.length; p += passo) {
        var fatia = ids.slice(p, p + passo)
        if (!fatia.length) continue
        var marcas = []
        var binds = {}
        var j
        for (j = 0; j < fatia.length; j++) {
          marcas.push('{:i' + j + '}')
          binds['i' + j] = fatia[j]
        }
        try {
          var recs = $app.findRecordsByFilter(
            colecao,
            'id IN (' + marcas.join(',') + ')',
            '',
            500,
            0,
            binds,
          )
          var r
          for (r = 0; r < recs.length; r++) {
            var rec = recs[r]
            destino[rec.id] = {
              nome: String((ehSku ? rec.getString('item') : rec.getString('nome')) || ''),
              codigo:
                rec.get('codigo') === null || rec.get('codigo') === undefined
                  ? ''
                  : String(rec.get('codigo')),
              custo: Number(ehSku ? rec.get('custo') : rec.get('custo_compra')) || 0,
              minimo: Number(rec.get('estoque_minimo')) || 0,
              unidade: String(
                rec.getString('unidade_consumo') || rec.getString('unidade_compra') || '',
              ),
              estoque_atual: Number(rec.get('estoque_atual')) || 0,
              grupo: String(rec.getString('grupo') || ''),
              ativo: rec.get('ativo') === true,
            }
          }
        } catch (errItens) {
          console.error('[estoque/movimento] erro ao carregar ' + colecao + ': ' + errItens)
        }
      }
    }
    var falhasCarregar = []
    var carregar = function (colecao, ids, destino, ehSku) {
      var passo = 100
      var p
      for (p = 0; p < ids.length; p += passo) {
        var fatia = ids.slice(p, p + passo)
        if (!fatia.length) continue
        // O filtro do PocketBase NAO aceita IN (...): usa id = {:a} || id = {:b} ...
        var marcas = []
        var binds = {}
        var j
        for (j = 0; j < fatia.length; j++) {
          marcas.push('id = {:i' + j + '}')
          binds['i' + j] = fatia[j]
        }
        try {
          var recs = $app.findRecordsByFilter(
            colecao,
            marcas.join(' || '),
            '',
            Math.max(fatia.length, 100),
            0,
            binds,
          )
          var r
          for (r = 0; r < recs.length; r++) {
            var rec = recs[r]
            destino[rec.id] = {
              nome: String((ehSku ? rec.getString('item') : rec.getString('nome')) || ''),
              codigo:
                rec.get('codigo') === null || rec.get('codigo') === undefined
                  ? ''
                  : String(rec.get('codigo')),
              custo: Number(ehSku ? rec.get('custo') : rec.get('custo_compra')) || 0,
              minimo: Number(rec.get('estoque_minimo')) || 0,
              unidade: String(
                rec.getString('unidade_consumo') || rec.getString('unidade_compra') || '',
              ),
              estoque_atual: Number(rec.get('estoque_atual')) || 0,
              grupo: String(rec.getString('grupo') || ''),
              ativo: rec.get('ativo') === true,
            }
          }
        } catch (errItens) {
          falhasCarregar.push(colecao + ': ' + String(errItens))
          console.error('[estoque/movimento] erro ao carregar ' + colecao + ': ' + errItens)
        }
      }
    }
    carregar('skus', idsSku, infoSku, true)
    carregar('produtos', idsProd, infoProd, false)

    // Resumo enxuto para suporte (sem expor estrutura interna)
    var resumoCarregamento = {
      movimentacoes_lidas: movsTodos.length,
      itens_distintos: 0,
      falhas_carregamento: falhasCarregar.length,
    }
    var dk
    for (dk in mapa) resumoCarregamento.itens_distintos += 1

    // ---------- monta as linhas ----------
    var linhas = []
    var totAb = 0
    var totEnt = 0
    var totSai = 0
    var totFech = 0
    var totValor = 0
    var nAlerta = 0
    var nMovimento = 0

    for (kk in mapa) {
      var it = mapa[kk]
      var meta = it.item_tipo === 'sku' ? infoSku[it.item_id] : infoProd[it.item_id]
      if (!meta) continue

      var entTotal = it.ent_compra + it.ent_ajuste + it.ent_producao + it.ent_outras
      var saiTotal = it.sai_venda + it.sai_manual + it.sai_perda + it.sai_equipe + it.sai_outras
      var fechamento = it.abertura + entTotal - saiTotal
      var temMov = entTotal !== 0 || saiTotal !== 0 || it.abertura !== 0

      if (!temMov && modo === 'movimento') continue
      if (grupoParam && meta.grupo !== grupoParam) continue
      if (temMov) nMovimento++

      var desvio = fechamento - meta.estoque_atual
      var temAlerta = Math.abs(desvio) > 0.011
      if (temAlerta) nAlerta++

      var valor = fechamento * meta.custo

      linhas.push({
        item_tipo: it.item_tipo,
        item_id: it.item_id,
        codigo: meta.codigo,
        nome: meta.nome,
        grupo: meta.grupo,
        unidade: meta.unidade,
        ativo: meta.ativo,
        abertura: Math.round(it.abertura * 1000) / 1000,
        ent_compra: Math.round(it.ent_compra * 1000) / 1000,
        ent_ajuste: Math.round(it.ent_ajuste * 1000) / 1000,
        ent_producao: Math.round(it.ent_producao * 1000) / 1000,
        ent_outras: Math.round(it.ent_outras * 1000) / 1000,
        sai_venda: Math.round(it.sai_venda * 1000) / 1000,
        sai_manual: Math.round(it.sai_manual * 1000) / 1000,
        sai_perda: Math.round(it.sai_perda * 1000) / 1000,
        sai_equipe: Math.round(it.sai_equipe * 1000) / 1000,
        sai_outras: Math.round(it.sai_outras * 1000) / 1000,
        fechamento: Math.round(fechamento * 1000) / 1000,
        custo: Math.round(meta.custo * 10000) / 10000,
        valor: Math.round(valor * 100) / 100,
        estoque_atual: Math.round(meta.estoque_atual * 1000) / 1000,
        desvio: Math.round(desvio * 1000) / 1000,
        alerta: temAlerta,
        minimo: meta.minimo,
        abaixo_minimo: meta.minimo > 0 && fechamento < meta.minimo,
        qtd_movs: it.qtd_movs,
        tem_movimento: temMov,
      })

      totAb += it.abertura
      totEnt += entTotal
      totSai += saiTotal
      totFech += fechamento
      totValor += valor
    }

    linhas.sort(function (a, b) {
      return Math.abs(b.valor) - Math.abs(a.valor)
    })

    return e.json(200, {
      sucesso: true,
      de: deISO,
      ate: ateISO,
      filial: filialParam,
      modo: modo,
      total_itens: linhas.length,
      itens_com_movimento: nMovimento,
      itens_com_alerta: nAlerta,
      totais: {
        abertura_qtd: Math.round(totAb * 1000) / 1000,
        entradas_qtd: Math.round(totEnt * 1000) / 1000,
        saidas_qtd: Math.round(totSai * 1000) / 1000,
        fechamento_qtd: Math.round(totFech * 1000) / 1000,
        abertura_valor: Math.round(totAb * 100) / 100,
        entradas_valor: Math.round(totEnt * 100) / 100,
        saidas_valor: Math.round(totSai * 100) / 100,
        fechamento_valor: Math.round(totFech * 100) / 100,
        valor_total: Math.round(totValor * 100) / 100,
      },
      linhas: linhas,
      resumo: resumoCarregamento,
    })
  } catch (errGeral) {
    console.error('[estoque/movimento] erro inesperado: ' + errGeral)
    return e.json(500, {
      sucesso: false,
      erro: 'Erro ao calcular o movimento do estoque: ' + String(errGeral),
    })
  }
})
