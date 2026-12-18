// pocketbase/hooks/derivados_backfill_endpoint.js
//
// POST /backend/v1/plano/derivados-backfill — ACERTO DE CATEGORIA/GRUPO PELO PLANO (18/12/2026).
// Decisão do dono (migração 1733000061, regra Hades "Categoria e grupo vêm do Plano de
// Contas"): o texto `produtos.categoria` e `skus.grupo`/`cod_grupo` espelha a conta N3
// do Plano. O hook derivado_do_plano.js cuida dos cadastros novos e alterados; esta rota
// acerta os que já estão gravados diferente.
//
// Query:
//   exec=1       grava. Sem a flag = SIMULAÇÃO: lista o que mudaria e não grava.
//   inativos=1   inclui cadastros inativos (padrão: só ativos).
// Auth: superusuário, usuário admin ou o segredo DERIVADOS_TOKEN no formato
//   "<token>|<expira_em_epoch_ms>" (token de serviço de vida curta), em X-Token.
//
// Gravação: um $app.save por cadastro (passa pelos hooks normais, inclusive o de
// derivação, que confirma o mesmo valor). Idempotente: rodar de novo não acha nada.
// JSVM: tudo dentro do callback.

routerAdd('POST', '/backend/v1/plano/derivados-backfill', (e) => {
  const LOG = '[derivados_backfill]'
  try {
    const info = e.requestInfo() || {}
    const query = info.query || {}
    const primeiro = function (v) {
      if (v === undefined || v === null) return ''
      if (Array.isArray(v)) return v.length ? String(v[0]) : ''
      return String(v)
    }
    const flag = function (v) {
      const s = primeiro(v).trim().toLowerCase()
      return s === '1' || s === 'true' || s === 'sim'
    }

    // ---------- autorização ----------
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
      let tok = ''
      try {
        tok = String(e.request.header.get('X-Token') || '').trim()
      } catch (_) {}
      let bruto = ''
      try {
        bruto = String($secrets.get('DERIVADOS_TOKEN') || '').trim()
      } catch (_) {}
      const partes = bruto.split('|')
      const chave = partes[0] || ''
      const expira = Number(partes[1] || 0)
      if (tok && chave.length >= 32 && tok === chave && expira && Date.now() < expira) {
        autorizado = true
      }
    }
    if (!autorizado) {
      return e.json(403, { sucesso: false, mensagem: 'Acesso restrito a administrador.' })
    }

    const exec = flag(query.exec)
    const inativos = flag(query.inativos)

    // ---------- Plano: N3 por id e por código ----------
    const contas =
      $app.findRecordsByFilter('plano_contas_itens', 'nivel = 3 || nivel = 4', '', 0, 0) || []
    const porId = {}
    const n3PorCodigo = {}
    for (let i = 0; i < contas.length; i++) {
      porId[contas[i].id] = contas[i]
      if (contas[i].getInt('nivel') === 3) n3PorCodigo[contas[i].getInt('codigo')] = contas[i]
    }
    const n3De = function (pcId) {
      const pc = porId[pcId]
      if (!pc) return null
      if (pc.getInt('nivel') === 3) return pc
      return n3PorCodigo[pc.getInt('conta_pai_codigo')] || null
    }

    const filtroAtivo = inativos ? 'plano_conta_pai != ""' : 'plano_conta_pai != "" && ativo = true'
    const mudancas = []

    const produtos = $app.findRecordsByFilter('produtos', filtroAtivo, 'codigo', 0, 0) || []
    for (let i = 0; i < produtos.length; i++) {
      const p = produtos[i]
      const n3 = n3De(p.getString('plano_conta_pai'))
      if (!n3) continue
      const nome = String(n3.getString('nome') || '').trim()
      if (!nome || p.getString('categoria') === nome) continue
      mudancas.push({
        colecao: 'produtos',
        id: p.id,
        codigo: p.getInt('codigo'),
        nome: p.getString('nome'),
        ativo: p.getBool('ativo'),
        campo: 'categoria',
        de: p.getString('categoria'),
        para: nome,
      })
    }

    const skus = $app.findRecordsByFilter('skus', filtroAtivo, 'codigo', 0, 0) || []
    for (let i = 0; i < skus.length; i++) {
      const s = skus[i]
      const n3 = n3De(s.getString('plano_conta_pai'))
      if (!n3) continue
      const nome = String(n3.getString('nome') || '').trim()
      const cod = n3.getInt('codigo')
      if (!nome) continue
      if (s.getString('grupo') === nome && s.getInt('cod_grupo') === cod) continue
      mudancas.push({
        colecao: 'skus',
        id: s.id,
        codigo: s.getInt('codigo'),
        nome: s.getString('item'),
        ativo: s.getBool('ativo'),
        campo: 'grupo/cod_grupo',
        de: s.getString('grupo') + ' / ' + s.getInt('cod_grupo'),
        para: nome + ' / ' + cod,
        _nome: nome,
        _cod: cod,
      })
    }

    const resumo = {
      modo: exec ? 'gravacao' : 'simulacao',
      inativos: inativos,
      produtos: mudancas.filter((m) => m.colecao === 'produtos').length,
      insumos: mudancas.filter((m) => m.colecao === 'skus').length,
    }

    if (!exec) {
      return e.json(200, { sucesso: true, resumo: resumo, mudancas: mudancas })
    }

    let gravados = 0
    const erros = []
    for (let i = 0; i < mudancas.length; i++) {
      const m = mudancas[i]
      try {
        const r = $app.findRecordById(m.colecao, m.id)
        if (m.colecao === 'produtos') r.set('categoria', m.para)
        else {
          r.set('grupo', m._nome)
          r.set('cod_grupo', m._cod)
        }
        $app.save(r)
        gravados++
      } catch (err) {
        erros.push(m.colecao + ' ' + m.codigo + ' ' + m.nome + ': ' + String(err))
      }
    }

    // conferência: relê e confere que o texto bate com o Plano
    const divergencias = []
    for (let i = 0; i < mudancas.length; i++) {
      const m = mudancas[i]
      try {
        const r = $app.findRecordById(m.colecao, m.id)
        const ok =
          m.colecao === 'produtos'
            ? r.getString('categoria') === m.para
            : r.getString('grupo') === m._nome && r.getInt('cod_grupo') === m._cod
        if (!ok) divergencias.push(m.colecao + ' ' + m.codigo + ' ' + m.nome)
      } catch (err) {
        divergencias.push(m.colecao + ' ' + m.codigo + ': ' + String(err))
      }
    }
    console.log(
      LOG +
        ' gravacao: produtos=' +
        resumo.produtos +
        ' insumos=' +
        resumo.insumos +
        ' gravados=' +
        gravados +
        ' erros=' +
        erros.length +
        ' divergencias=' +
        divergencias.length,
    )
    return e.json(200, {
      sucesso: erros.length === 0 && divergencias.length === 0,
      resumo: resumo,
      gravados: gravados,
      erros: erros,
      divergencias: divergencias,
      mudancas: mudancas,
    })
  } catch (err) {
    console.error(LOG + ' erro: ' + String(err))
    return e.json(500, { sucesso: false, mensagem: 'Erro no acerto: ' + String(err) })
  }
})
