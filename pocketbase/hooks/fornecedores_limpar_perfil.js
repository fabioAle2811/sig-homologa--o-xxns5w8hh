// Server-side route: POST /backend/v1/fornecedores/limpar-perfil-fornecedor
//
// TRATAMENTO ANTI-POLUIÇÃO (Fábio 27/10): a convergência de perfis (mig 0330)
// preservou o perfil Fornecedor herdado da contaminação F360 — clientes puros
// (Angela Parise, Angelina Gaech...) continuam com isFornecedor=true sem nunca
// terem sido pagos pelo grupo.
//
// REGRA (Fábio): cadastro com pedido Mogo (venda) NÃO é fornecedor.
//   • Mantém Fornecedor: quem tem lançamento de DÉBITO (pagamento real).
//     (984 débitos com favorecido na base — fornecedores legítimos.)
//   • Remove Fornecedor: quem tem venda Mogo (cliente) OU quem não tem
//     NENHUM movimento (nem venda, nem lançamento) — perfil órfão.
//   • Quem tem venda E débito (caso raro, ex.: funcionário que compra na
//     casa) mantém os DOIS perfis — Ambos.
//   • Funcionário (isFuncionario) NÃO é tocado.
//
// A remoção é na relation `perfis` — o hook fornecedores_perfis_display
// re-deriva isFornecedor/perfis_display automaticamente no save.
// Idempotente: pode rodar quantas vezes quiser.
// Auth: sessão de usuário (e.auth).

routerAdd('POST', '/backend/v1/fornecedores/limpar-perfil-fornecedor', (e) => {
  if (!e.auth) {
    return e.json(401, { error: 'Não autorizado' })
  }

  var FORNECEDOR_PROFILE_ID = 'iddoqntk0fg38ka'

  try {
    // 1) favorecidos com DÉBITO (pagamento real) — blindados
    var comDebito = {}
    var page = 0
    while (true) {
      var lanc = $app.findRecordsByFilter(
        'lancamentos',
        "favorecido != '' && tipo = 'Debito'",
        'id',
        500,
        page * 500,
      )
      if (!lanc || lanc.length === 0) break
      for (var i = 0; i < lanc.length; i++) {
        var fid = String(lanc[i].getString('favorecido') || '').trim()
        if (fid) comDebito[fid] = true
      }
      if (lanc.length < 500) break
      page++
    }

    // 2) clientes com venda Mogo (vendas.cliente casa por nome com favorecido)
    //    — usamos a relation direta quando existe; a captura grava o nome no
    //    campo `cliente` das vendas, então o casamento é por nome normalizado.
    var comVenda = {}
    page = 0
    while (true) {
      var vendas = $app.findRecordsByFilter('vendas', "cliente != ''", 'id', 500, page * 500)
      if (!vendas || vendas.length === 0) break
      for (var v = 0; v < vendas.length; v++) {
        var cli = String(vendas[v].getString('cliente') || '').trim()
        if (cli) comVenda[cli] = (comVenda[cli] || 0) + 1
      }
      if (vendas.length < 500) break
      page++
    }

    // índice de favorecidos por nome normalizado (ativos com perfil Fornecedor)
    function normalizaNome(s) {
      var out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      return out
    }

    var removidos = 0
    var mantidosAmbos = 0
    var removidosSemVenda = 0
    var blindadosDebito = 0
    var exemplos = []

    page = 0
    while (true) {
      var regs = $app.findRecordsByFilter(
        'fornecedores',
        'ativo = true && isFornecedor = true',
        'id',
        200,
        page * 200,
      )
      if (!regs || regs.length === 0) break

      for (var r = 0; r < regs.length; r++) {
        var rec = regs[r]
        // funcionário não é tocado
        if (rec.get('isFuncionario') === true) continue

        var fid2 = rec.id
        // tem débito → fornecedor legítimo (mantém; se também tem venda = Ambos)
        if (comDebito[fid2]) {
          blindadosDebito++
          continue
        }

        var nome = String(rec.getString('nome') || '').trim()
        var nn = normalizaNome(nome)
        var temVenda = comVenda[nome] !== undefined || comVenda[nn] !== undefined

        // regra: tem venda Mogo → NÃO é fornecedor.
        // sem venda E sem débito → perfil órfão, remove também.
        // (quem tem débito já saiu acima)
        var perfis = rec.get('perfis')
        var perfisArr = Array.isArray(perfis) ? perfis.slice() : []
        var idxForn = perfisArr.indexOf(FORNECEDOR_PROFILE_ID)
        if (idxForn === -1) continue // já sem perfil na relation

        if (temVenda) {
          removidos++
        } else {
          removidosSemVenda++
        }

        perfisArr.splice(idxForn, 1)
        rec.set('perfis', perfisArr)

        // tipo_favorecido acompanha: sem Fornecedor restante
        var tipoAtual = String(rec.getString('tipo_favorecido') || '').trim()
        if (tipoAtual === 'Fornecedor' || tipoAtual === 'Ambos') {
          rec.set('tipo_favorecido', 'Cliente')
        }

        var obs = String(rec.getString('observacao') || '')
        if (obs.indexOf('perfil-fornecedor-removido') === -1) {
          rec.set(
            'observacao',
            (obs ? obs + ' | ' : '') +
              'perfil-fornecedor-removido: sem débito/venda (tratamento 27/10)',
          )
        }

        $app.save(rec) // hook re-deriva isFornecedor/perfis_display

        if (exemplos.length < 10 && temVenda) {
          exemplos.push(nome)
        }
      }

      if (regs.length < 200) break
      page++
    }

    console.log(
      '[limpar-perfil-fornecedor] blindados(débito)=' +
        blindadosDebito +
        ' removidos(com venda)=' +
        removidos +
        ' removidos(órfãos)=' +
        removidosSemVenda,
    )

    return e.json(200, {
      success: true,
      blindados_debito: blindadosDebito,
      removidos_com_venda: removidos,
      removidos_orfaos: removidosSemVenda,
      exemplos: exemplos,
    })
  } catch (err) {
    console.error('[limpar-perfil-fornecedor] Erro:', err)
    return e.json(500, { error: 'Falha ao limpar perfis: ' + String(err) })
  }
})
