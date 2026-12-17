// pocketbase/hooks/estoque_custo_backfill_endpoint.js
//
// POST /backend/v1/estoque/backfill-custo-movimentos — CUSTO DOS MOVIMENTOS ANTIGOS.
// Decisão do dono, 17/12/2026 (migração 1733000058, regra Hades "Custo do movimento de
// estoque"): o passado recebe custo por backfill, com a MESMA régua do movimento novo.
//
// Query:
//   exec=1     grava. Sem a flag = SIMULAÇÃO: calcula o lote e devolve resumo + amostra.
//   limite=N   movimentos por chamada (default 1500, máx. 5000).
//   refazer=1  recalcula também os que já têm custo_origem (default: só os vazios).
// Auth: superusuário, usuário admin ou token de serviço (ESTOQUE_MOV_TOKEN etc.).
//
// Régua por movimento (data = dia de Brasília do movimento):
//   1. documento "estorno_<id>" → custo do movimento estornado (estorno);
//   2. origem nfe + tipo entrada → custo da nota do lançamento (documento):
//      valor_peso_kg > 0 ? valor_peso_kg : valor ÷ quantidade do movimento (a que esta
//      linha pôs no estoque, já por parcela); por último valor ÷ qtd (nota);
//   3. demais → média móvel ponderada de 4 meses ATÉ A DATA, igual a
//      lancamentos_custo_movel.js: compras validadas do item (sku = X ou conta espelho
//      do insumo; produto = X), janela [dia − 4 meses, fim do dia]; grupo por peso
//      (Σ peso_total × valor_peso_kg ÷ Σ peso_total) se houver, senão grupo por
//      quantidade (Σ valor ÷ Σ qtd) → media_4m;
//      sem compra na janela → a última compra até a data (ultima_compra);
//      nenhuma até a data → a primeira compra posterior (compra_posterior);
//      nenhuma compra → 0 (sem_custo).
// valor_total = quantidade × custo_unitario (sinal da quantidade).
//
// Idempotente: sem refazer, só toca movimento com custo_origem vazio; rodar de novo
// continua de onde parou. Gravar só custo não mexe no espelho estoque_atual (o hook de
// update compara tipo/quantidade/data/filial/item e sai sem recalcular).
// JSVM: tudo dentro do callback.

routerAdd('POST', '/backend/v1/estoque/backfill-custo-movimentos', (e) => {
  const LOG = '[backfill_custo_mov]'
  const t0 = Date.now()
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}
    const headers = info.headers || {}

    const primeiro = function (v) {
      if (v === undefined || v === null) return ''
      if (Array.isArray(v)) return v.length ? String(v[0]) : ''
      return String(v)
    }
    const lerMapa = function (map, chave) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === chave) return primeiro(map[k]).trim()
      }
      return ''
    }
    const flag = function (v) {
      const s = primeiro(v).trim().toLowerCase()
      return s === '1' || s === 'true' || s === 'sim'
    }

    // ---------- 1) autorização ----------
    const auth = info.auth || null
    let autorizado = false
    try {
      if (
        auth &&
        (auth.collectionName === '_superusers' ||
          (typeof auth.isSuperuser === 'function' && auth.isSuperuser()))
      ) {
        autorizado = true
      }
    } catch (_) {}
    try {
      if (!autorizado && auth && String(auth.getString('role') || '').toLowerCase() === 'admin') {
        autorizado = true
      }
    } catch (_) {}
    if (!autorizado) {
      let tok =
        lerMapa(headers, 'x-token') || lerMapa(headers, 'x-iftoken') || lerMapa(query, 'token')
      const authHeader = lerMapa(headers, 'authorization')
      if (!tok && authHeader.toLowerCase().indexOf('bearer ') === 0)
        tok = authHeader.substring(7).trim()
      if (tok) {
        const chaves = ['ESTOQUE_MOV_TOKEN', 'BACKFILL_PLANO_TOKEN', 'PB_SUPERUSER_TOKEN']
        for (let i = 0; i < chaves.length && !autorizado; i++) {
          let s = ''
          try {
            s = String($secrets.get(chaves[i]) || '').trim()
          } catch (_) {}
          if (!s) {
            try {
              s = String($os.getenv(chaves[i]) || '').trim()
            } catch (_) {}
          }
          if (s && s === tok) autorizado = true
        }
      }
    }
    if (!autorizado) {
      return e.json(403, { success: false, mensagem: 'Acesso restrito a administrador.' })
    }

    const exec = flag(query.exec)
    const refazer = flag(query.refazer)
    let limite = parseInt(primeiro(query.limite), 10)
    if (!(limite > 0)) limite = 1500
    if (limite > 5000) limite = 5000

    // ---------- 2) utilitários de número e data ----------
    const num = function (v) {
      const n = Number(v)
      return isFinite(n) ? n : 0
    }
    const r4 = function (n) {
      return Math.round(n * 10000) / 10000
    }
    const pad = function (n, z) {
      let s = String(n)
      while (s.length < (z || 2)) s = '0' + s
      return s
    }
    const iso = function (d) {
      return (
        d.getUTCFullYear() +
        '-' +
        pad(d.getUTCMonth() + 1) +
        '-' +
        pad(d.getUTCDate()) +
        ' ' +
        pad(d.getUTCHours()) +
        ':' +
        pad(d.getUTCMinutes()) +
        ':' +
        pad(d.getUTCSeconds()) +
        '.' +
        pad(d.getUTCMilliseconds(), 3) +
        'Z'
      )
    }
    // "2026-11-05 03:00:00.000Z" → Date (UTC)
    const parse = function (s) {
      const t = String(s || '').trim()
      if (t.length < 10) return null
      const d = new Date(t.replace(' ', 'T'))
      return isNaN(d.getTime()) ? null : d
    }
    // janela [dia − 4 meses 00:00 BRT, fim do dia BRT] — mesma de lancamentos_custo_movel.js
    const janela = function (dataMov) {
      const d = parse(dataMov)
      if (!d) return null
      const brt = new Date(d.getTime() - 3 * 3600 * 1000)
      const y = brt.getUTCFullYear()
      const m = brt.getUTCMonth()
      const dia = brt.getUTCDate()
      return {
        inicio: iso(new Date(Date.UTC(y, m - 4, dia, 3, 0, 0, 0))),
        fim: iso(new Date(Date.UTC(y, m, dia + 1, 2, 59, 59, 999))),
      }
    }
    const custoDaLinha = function (l) {
      if (l.vpk > 0) return l.vpk
      if (l.q > 0 && l.v > 0) return l.v / l.q
      return 0
    }

    // ---------- 3) compras validadas, por item ----------
    const espelho = {}
    try {
      const contas = $app.findRecordsByFilter(
        'plano_contas_itens',
        'origem_tipo = "insumo"',
        '',
        0,
        0,
      )
      for (let i = 0; i < contas.length; i++) {
        const sid = contas[i].getString('origem_id')
        if (sid) espelho[contas[i].id] = sid
      }
    } catch (err) {
      console.warn(LOG + ' contas espelho não carregadas: ' + String(err))
    }

    const compras = {} // 'sku:<id>' | 'produto:<id>' → [{data, vpk, pt, q, v}] em ordem de data
    const porLancamento = {}
    const lancs = $app.findRecordsByFilter(
      'lancamentos',
      'validado = true && (valor_peso_kg > 0 || qtd > 0)',
      'data',
      0,
      0,
    )
    for (let i = 0; i < lancs.length; i++) {
      const r = lancs[i]
      const linha = {
        data: r.getString('data'),
        vpk: num(r.get('valor_peso_kg')),
        pt: num(r.get('peso_total')),
        q: num(r.get('qtd')),
        v: num(r.get('valor')),
      }
      porLancamento[r.id] = linha
      const chaves = []
      const sku = r.getString('sku')
      const produto = r.getString('produto')
      const contaSku = espelho[r.getString('conta')] || ''
      if (sku) chaves.push('sku:' + sku)
      if (contaSku && contaSku !== sku) chaves.push('sku:' + contaSku)
      if (produto) chaves.push('produto:' + produto)
      for (let c = 0; c < chaves.length; c++) {
        if (!compras[chaves[c]]) compras[chaves[c]] = []
        compras[chaves[c]].push(linha)
      }
    }

    const memo = {}
    const custoEm = function (chave, dataMov) {
      const jn = janela(dataMov)
      if (!jn) return { custo: 0, origem: 'sem_custo' }
      const mk = chave + '|' + jn.fim
      if (memo[mk]) return memo[mk]
      const lista = compras[chave] || []
      let nPeso = 0
      let sPeso = 0
      let sPesoValor = 0
      let nQtd = 0
      let sQtd = 0
      let sQtdValor = 0
      let ultima = null
      let posterior = null
      for (let i = 0; i < lista.length; i++) {
        const l = lista[i]
        if (l.data > jn.fim) {
          if (!posterior) posterior = l
          break
        }
        ultima = l
        if (l.data < jn.inicio) continue
        if (l.vpk > 0) {
          nPeso++
          sPeso += l.pt
          sPesoValor += l.pt * l.vpk
        } else if (l.q > 0) {
          nQtd++
          sQtd += l.q
          sQtdValor += l.v
        }
      }
      let out = null
      if (nPeso > 0 && sPeso > 0) out = { custo: r4(sPesoValor / sPeso), origem: 'media_4m' }
      else if (nQtd > 0 && sQtd > 0) out = { custo: r4(sQtdValor / sQtd), origem: 'media_4m' }
      if ((!out || !(out.custo > 0)) && ultima && custoDaLinha(ultima) > 0) {
        out = { custo: r4(custoDaLinha(ultima)), origem: 'ultima_compra' }
      }
      if ((!out || !(out.custo > 0)) && posterior && custoDaLinha(posterior) > 0) {
        out = { custo: r4(custoDaLinha(posterior)), origem: 'compra_posterior' }
      }
      if (!out || !(out.custo > 0)) out = { custo: 0, origem: 'sem_custo' }
      memo[mk] = out
      return out
    }

    const chaveDoMov = function (m) {
      const t = m.getString('item_tipo')
      const id = t === 'produto' ? m.getString('item_produto') : m.getString('item_sku')
      return id ? t + ':' + id : ''
    }

    // custo de um movimento (sem gravar); estorno resolve o original (1 nível)
    const custoDoMovimento = function (m, profundidade) {
      const doc = m.getString('documento')
      if (doc.indexOf('estorno_') === 0 && profundidade < 2) {
        try {
          const orig = $app.findRecordById('movimentacoes_estoque', doc.substring(8))
          if (orig.getString('custo_origem') && !refazer) {
            return {
              custo: r4(num(orig.get('custo_unitario'))),
              origem: 'estorno',
              motivo: 'estorno',
            }
          }
          const c = custoDoMovimento(orig, profundidade + 1)
          return { custo: c.custo, origem: 'estorno', motivo: 'estorno<' + (c.motivo || c.origem) }
        } catch (_) {
          // original sumiu: cai na régua da data
        }
      }
      let motivoNota = ''
      if (m.getString('origem') === 'nfe' && m.getString('tipo') === 'entrada' && doc) {
        let l = porLancamento[doc] || null
        if (!l) {
          try {
            const r = $app.findRecordById('lancamentos', doc)
            l = { vpk: num(r.get('valor_peso_kg')), q: num(r.get('qtd')), v: num(r.get('valor')) }
          } catch (_) {
            l = null
          }
        }
        if (l) {
          // valor_peso_kg; senão valor do lançamento ÷ quantidade que ESTE movimento pôs no
          // estoque (já dividida por parcela); senão valor ÷ qtd
          const qMov = Math.abs(num(m.get('quantidade')))
          let cNota = l.vpk > 0 ? l.vpk : 0
          if (!(cNota > 0) && Math.abs(l.v) > 0 && qMov > 0) cNota = Math.abs(l.v) / qMov
          if (!(cNota > 0)) cNota = custoDaLinha({ vpk: 0, q: l.q, v: Math.abs(l.v) })
          if (cNota > 0) return { custo: r4(cNota), origem: 'nota', motivo: 'nota' }
          motivoNota = 'nota_sem_valor'
        } else {
          motivoNota = 'lancamento_ausente'
        }
      }
      const chave = chaveDoMov(m)
      if (!chave) return { custo: 0, origem: 'sem_custo', motivo: 'sem_item' }
      const cr = custoEm(chave, m.getString('data'))
      const motivoRegua = cr.origem === 'sem_custo' ? 'sem_compra_do_item' : cr.origem
      return {
        custo: cr.custo,
        origem: cr.origem,
        motivo: motivoNota ? motivoNota + '>' + motivoRegua : motivoRegua,
      }
    }

    // ---------- 4) lote de movimentos ----------
    const filtro = refazer ? '' : "custo_origem = ''"
    const lote = $app.findRecordsByFilter(
      'movimentacoes_estoque',
      filtro,
      'data,created',
      limite,
      0,
    )

    const porOrigem = {}
    const porMotivo = {}
    const amostra = []
    const amostraSemCusto = []
    let gravados = 0
    let erros = 0
    let valorTotal = 0
    for (let i = 0; i < lote.length; i++) {
      const m = lote[i]
      try {
        const c = custoDoMovimento(m, 0)
        const qtd = num(m.get('quantidade'))
        const valor = Math.round(qtd * c.custo * 100) / 100
        porOrigem[c.origem] = (porOrigem[c.origem] || 0) + 1
        const mot = c.motivo || c.origem
        porMotivo[mot] = (porMotivo[mot] || 0) + 1
        if (c.custo === 0 && amostraSemCusto.length < 15) {
          amostraSemCusto.push({
            id: m.id,
            data: m.getString('data').slice(0, 10),
            item: chaveDoMov(m),
            tipo: m.getString('tipo'),
            origem: m.getString('origem'),
            documento: m.getString('documento'),
            quantidade: qtd,
            motivo: mot,
          })
        }
        if (m.getString('tipo') !== 'ajuste') valorTotal += valor
        if (amostra.length < 15) {
          amostra.push({
            id: m.id,
            data: m.getString('data').slice(0, 10),
            item: chaveDoMov(m),
            tipo: m.getString('tipo'),
            origem: m.getString('origem'),
            quantidade: qtd,
            custo_unitario: c.custo,
            valor_total: valor,
            custo_origem: c.origem,
            motivo: mot,
          })
        }
        if (exec) {
          m.set('custo_unitario', c.custo)
          m.set('valor_total', valor)
          m.set('custo_origem', c.origem)
          $app.save(m)
          gravados++
        }
      } catch (err) {
        erros++
        console.error(LOG + ' movimento ' + m.id + ': ' + String(err))
      }
    }

    let pendentes = -1
    try {
      pendentes = Number(
        $app.countRecords('movimentacoes_estoque', $dbx.exp("COALESCE(custo_origem, '') = ''")) ||
          0,
      )
    } catch (_) {}

    return e.json(200, {
      success: true,
      exec: exec,
      refazer: refazer,
      lote: lote.length,
      gravados: gravados,
      erros: erros,
      por_origem: porOrigem,
      por_motivo: porMotivo,
      soma_valor_movimentos_sem_inventario: Math.round(valorTotal * 100) / 100,
      pendentes_sem_custo: pendentes,
      amostra: amostra,
      amostra_sem_custo: amostraSemCusto,
      duracao_ms: Date.now() - t0,
      mensagem: exec
        ? gravados +
          ' movimentos receberam custo.' +
          (pendentes > 0 ? ' Rode de novo para continuar.' : '')
        : 'Simulação: nada foi gravado. Use ?exec=1 para gravar.',
    })
  } catch (err) {
    console.error('[backfill_custo_mov] erro geral: ' + String(err))
    return e.json(500, { success: false, mensagem: String(err) })
  }
})
