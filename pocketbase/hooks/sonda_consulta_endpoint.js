// pocketbase/hooks/sonda_consulta_endpoint.js
//
// GET /backend/v1/sonda — CONSULTA SOMENTE LEITURA PARA AGENTES (14/12/2026).
//
// Por que existe: o agente que desenvolve o SIG (Claude, pelo MCP do Skip) não tem login
// no app e as ferramentas do Skip não leem registros. Sem isto, toda conferência de
// entrega dependia do dono colar consultas no console do navegador.
//
// Autenticação: cabeçalho X-Sonda-Chave = valor do segredo SONDA_CHAVE no formato
// "<chave>|<expira_em_epoch_ms>". O agente gera uma chave nova a cada sessão de trabalho
// (skip_cloud_set_secret) com validade curta; a chave nunca circula por chat nem fica no
// código. Segredo ausente, chave errada ou vencida => 401. Nada aqui grava.
//
// Query:
//   colecao=<nome>        obrigatória; coleções de sistema (_*), users e caches de token
//                         são recusadas
//   filtro=<filtro PB>    opcional (sintaxe de filtro do PocketBase)
//   ordem=<campos>        opcional (ex.: -created)
//   campos=<a,b,c>        opcional; restringe os campos devolvidos
//   limite=<n>            padrão 50, máximo 500
//   pagina=<n>            padrão 1
//   contar=1              devolve só o total que casa com o filtro
//
// Campos ocultos (hidden) nunca saem: a resposta usa publicExport().

routerAdd('GET', '/backend/v1/sonda', (e) => {
  try {
    const bruto = String($secrets.get('SONDA_CHAVE') || '')
    const partes = bruto.split('|')
    const chaveOk = partes[0] || ''
    const expira = Number(partes[1] || 0)
    const enviada = String(e.request.header.get('X-Sonda-Chave') || '')
    if (!chaveOk || chaveOk.length < 32 || !enviada || enviada !== chaveOk) {
      return e.json(401, { sucesso: false, erro: 'Chave de sonda ausente ou inválida.' })
    }
    if (!expira || Date.now() > expira) {
      return e.json(401, { sucesso: false, erro: 'Chave de sonda vencida.' })
    }

    const q = e.requestInfo().query || {}
    const colecao = String(q.colecao || '').trim()
    const BLOQUEADAS = ['users', 'ifood_token_cache']
    if (!colecao || colecao.charAt(0) === '_' || BLOQUEADAS.indexOf(colecao) !== -1) {
      return e.json(400, { sucesso: false, erro: 'Coleção não informada ou não permitida.' })
    }
    try {
      $app.findCollectionByNameOrId(colecao)
    } catch (_) {
      return e.json(400, { sucesso: false, erro: 'Coleção não existe: ' + colecao })
    }

    const filtro = String(q.filtro || '').trim() || 'id != ""'
    const ordem = String(q.ordem || '').trim()
    let limite = Number(q.limite || 50)
    if (!limite || limite < 1) limite = 50
    if (limite > 500) limite = 500
    let pagina = Number(q.pagina || 1)
    if (!pagina || pagina < 1) pagina = 1
    const campos = String(q.campos || '')
      .split(',')
      .map(function (c) {
        return c.trim()
      })
      .filter(function (c) {
        return !!c
      })

    if (String(q.contar || '') === '1') {
      // Conta pelo filtro em páginas de 1000 (sem carregar a coleção inteira de uma vez).
      let casam = 0
      let off = 0
      for (let g = 0; g < 1000; g++) {
        const lote = $app.findRecordsByFilter(colecao, filtro, '', 1000, off)
        if (!lote || lote.length === 0) break
        casam += lote.length
        if (lote.length < 1000) break
        off += 1000
      }
      return e.json(200, { sucesso: true, colecao: colecao, filtro: filtro, total: casam })
    }

    const recs = $app.findRecordsByFilter(colecao, filtro, ordem, limite, (pagina - 1) * limite)
    const itens = []
    for (let i = 0; i < recs.length; i++) {
      const exp = recs[i].publicExport()
      if (campos.length === 0) {
        itens.push(exp)
      } else {
        const r = { id: exp.id }
        for (let c = 0; c < campos.length; c++) r[campos[c]] = exp[campos[c]]
        itens.push(r)
      }
    }
    console.log('[sonda] colecao=' + colecao + ' itens=' + itens.length + ' pagina=' + pagina)
    return e.json(200, {
      sucesso: true,
      colecao: colecao,
      filtro: filtro,
      pagina: pagina,
      limite: limite,
      itens: itens,
    })
  } catch (err) {
    return e.json(400, { sucesso: false, erro: 'Consulta recusada: ' + String(err) })
  }
})
