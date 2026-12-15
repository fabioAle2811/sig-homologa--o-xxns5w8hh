// Migracao 0496: DIAGNOSTICO para a camada de cardapio (passo 0 do prompt 1).
// NAO ALTERA NADA: nenhum save, nenhum delete. So le e grava no log do servidor
// com o prefixo [0496].
//
// Responde:
//   a) quais canais existem em cadastros (tipo = canal) e quantos produtos ativos
//      estao habilitados em cada um via produtos.venda_canais;
//   b) o padrao real de nome das pizzas Individuais, tacas de vinho e cervejas
//      com dois tamanhos;
//   c) como estao Caprese e Alecrim (duvidas abertas na comparacao de cardapios);
//   d) quais categorias de produto estao em uso.
//
// venda_canais chega no JSVM como array de bytes UTF-8 (ver sonda_venda_canais.js):
// a leitura abaixo tenta string JSON, lista de objetos e lista de bytes.
migrate((app) => {
  var P = '[0496] '

  function decodeBytes(v) {
    var s = ''
    for (var i = 0; i < v.length; i++) s += String.fromCharCode(v[i])
    return s
  }

  function lerVendaCanais(r) {
    var raw = null
    try {
      raw = r.get('venda_canais')
    } catch (_) {
      return []
    }
    if (!raw) return []
    if (raw.length && typeof raw[0] === 'object' && raw[0] !== null) return raw
    var s = ''
    try {
      s = r.getString('venda_canais')
    } catch (_) {
      s = ''
    }
    if (!s || s.charAt(0) !== '[') {
      try {
        s = typeof raw === 'string' ? raw : decodeBytes(raw)
      } catch (_) {
        s = ''
      }
    }
    if (/^[\d,\s]+$/.test(String(s).substring(0, 40))) {
      var parts = String(s).split(',')
      var out = ''
      for (var j = 0; j < parts.length; j++) {
        if (parts[j] !== '') out += String.fromCharCode(parseInt(parts[j], 10))
      }
      s = out
    }
    try {
      var arr = JSON.parse(s)
      return Array.isArray(arr) ? arr : []
    } catch (_) {
      return []
    }
  }

  function hab(e) {
    if (!e) return false
    var h = e.habilitado
    return !(h === false || h === 'false' || h === 0 || h === '0')
  }

  // ---------- a) canais ----------
  var canais = []
  try {
    canais = app.findRecordsByFilter('cadastros', "tipo = 'canal'", 'nome', 200, 0)
  } catch (err) {
    console.log(P + 'canais: filtro FALHOU: ' + err)
  }
  var nomeCanal = {}
  for (var c = 0; c < canais.length; c++) {
    nomeCanal[canais[c].id] = canais[c].getString('nome')
  }

  var produtos = []
  try {
    produtos = app.findRecordsByFilter('produtos', 'ativo = true', 'nome', 5000, 0)
  } catch (err) {
    console.log(P + 'produtos: filtro FALHOU: ' + err)
    return
  }
  console.log(P + 'produtos ativos: ' + produtos.length)

  var habPorCanal = {}
  var semPrecoPorCanal = {}
  var canalDesconhecido = 0
  var comVendaCanais = 0
  var porId = {}
  for (var p = 0; p < produtos.length; p++) {
    var r = produtos[p]
    var vc = lerVendaCanais(r)
    porId[r.id] = vc
    if (vc.length) comVendaCanais++
    for (var k = 0; k < vc.length; k++) {
      var e = vc[k]
      if (!e || !e.canal_id) continue
      if (!nomeCanal[e.canal_id]) canalDesconhecido++
      if (hab(e)) {
        habPorCanal[e.canal_id] = (habPorCanal[e.canal_id] || 0) + 1
        if (!(Number(e.preco) > 0))
          semPrecoPorCanal[e.canal_id] = (semPrecoPorCanal[e.canal_id] || 0) + 1
      }
    }
  }
  console.log(P + 'produtos ativos com venda_canais preenchido: ' + comVendaCanais)
  console.log(P + 'entradas apontando para canal inexistente: ' + canalDesconhecido)
  for (var c2 = 0; c2 < canais.length; c2++) {
    var cr = canais[c2]
    console.log(
      P +
        'CANAL id=' +
        cr.id +
        ' nome=' +
        cr.getString('nome') +
        ' ativo=' +
        cr.getBool('ativo') +
        ' habilitados=' +
        (habPorCanal[cr.id] || 0) +
        ' habilitados_sem_preco=' +
        (semPrecoPorCanal[cr.id] || 0),
    )
  }

  function resumoCanais(r) {
    var vc = porId[r.id] || []
    var partes = []
    for (var i = 0; i < vc.length; i++) {
      var e = vc[i]
      if (!e) continue
      partes.push((nomeCanal[e.canal_id] || e.canal_id) + ':' + (hab(e) ? '' : 'OFF:') + e.preco)
    }
    return partes.join(' | ')
  }

  function amostra(rotulo, filtro, limite) {
    var lista = []
    try {
      lista = app.findRecordsByFilter(
        'produtos',
        'ativo = true && (' + filtro + ')',
        'nome',
        500,
        0,
      )
    } catch (err) {
      console.log(P + rotulo + ': filtro FALHOU: ' + err)
      return
    }
    console.log(P + rotulo + ': total=' + lista.length)
    for (var i = 0; i < lista.length && i < limite; i++) {
      var r = lista[i]
      console.log(
        P +
          rotulo +
          ' | codigo=' +
          r.getString('codigo') +
          ' | nome=' +
          r.getString('nome') +
          ' | categoria=' +
          r.getString('categoria') +
          ' | tipo=' +
          r.getString('tipo') +
          ' | preco_venda=' +
          r.getString('preco_venda') +
          ' | canais=' +
          resumoCanais(r),
      )
    }
  }

  // ---------- b) padrao de nomes ----------
  amostra('INDIVIDUAL', "nome ~ 'individual'", 12)
  amostra('TACA', "nome ~ 'taça' || nome ~ 'Taça' || nome ~ 'TAÇA' || nome ~ 'taca'", 8)
  amostra('CERVEJA', "nome ~ '600' || nome ~ '330' || nome ~ '355'", 10)

  // ---------- c) duvidas abertas ----------
  amostra('CAPRESE', "nome ~ 'caprese'", 10)
  amostra('ALECRIM', "nome ~ 'alecrim'", 10)

  // ---------- d) categorias em uso ----------
  var cats = {}
  for (var q = 0; q < produtos.length; q++) {
    var cat = produtos[q].getString('categoria') || '(vazia)'
    cats[cat] = (cats[cat] || 0) + 1
  }
  var nomesCat = Object.keys(cats).sort()
  console.log(P + 'categorias distintas: ' + nomesCat.length)
  for (var z = 0; z < nomesCat.length; z++) {
    console.log(P + 'CATEGORIA ' + nomesCat[z] + ' = ' + cats[nomesCat[z]])
  }
  console.log(P + 'fim do diagnostico (nada foi alterado)')
})
