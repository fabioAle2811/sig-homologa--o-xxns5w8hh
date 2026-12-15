// CAMADA DE CARDAPIO — guarda do De-Para e rotas de leitura (passo 1), 13/12/2026.
//
// Regras no Hades (mig 0497, modulo Cardapios):
//   - "Cardápio: o vínculo é sempre pelo código da conta N4"
//   - "Cardápio: sugestão de vínculo só com alta confiança, vínculo sempre confirmado"
//   - "Cardápio não escreve preço"
//
// NADA AQUI GRAVA EM produtos, skus, venda_canais ou produto_precos.
// O unico registro que este arquivo altera e o proprio vinculo que esta sendo
// salvo (preenche codigo e ordem_preco antes da gravacao, sem $app.save).

// ---------------------------------------------------------------------------
// GUARDA: cardapio_item_vinculos (create e update, inclusive vindos de migracao)
// No JSVM uma funcao de fora do handler nao e visivel dentro dele: o guarda e
// repetido em cada handler de proposito.
// ---------------------------------------------------------------------------

onRecordCreate((e) => {
  function guarda(e) {
    const r = e.record
    const contaId = r.getString('conta_id')
    if (!contaId) throw new BadRequestError('Vínculo de cardápio exige a conta N4 (conta_id).')

    let conta = null
    try {
      conta = $app.findRecordById('plano_contas_itens', contaId)
    } catch (_) {
      throw new BadRequestError('Conta do vínculo não encontrada no Plano de Contas.')
    }
    if (conta.getInt('nivel') !== 4 || conta.getString('tipo') !== 'Analitica') {
      throw new BadRequestError(
        'O vínculo de cardápio aponta só para conta N4 Analítica (conta ' +
          conta.getString('codigo') +
          ').',
      )
    }
    if (!conta.getBool('ativo')) {
      throw new BadRequestError('A conta ' + conta.getString('codigo') + ' está inativa.')
    }
    if (conta.getString('comportamento_item') === 'sem_item') {
      throw new BadRequestError(
        'A conta ' + conta.getString('codigo') + ' é sem_item: não tem item vendável.',
      )
    }
    r.set('codigo', conta.getInt('codigo'))

    const apres = r.getString('apresentacao')
    const itemId = r.getString('item_id')
    if (itemId && apres) {
      let dup = []
      try {
        dup = $app.findRecordsByFilter(
          'cardapio_item_vinculos',
          'item_id = {:i} && apresentacao = {:a} && ativo = true && id != {:id}',
          '',
          1,
          0,
          { i: itemId, a: apres, id: r.id || '' },
        )
      } catch (_) {
        dup = []
      }
      if (dup && dup.length > 0) {
        throw new BadRequestError('Este item de cardápio já tem a apresentação ' + apres + '.')
      }
    }

    if (!r.getInt('ordem_preco')) {
      const ordem = {
        Grande: 1,
        Individual: 2,
        Taça: 1,
        Garrafa: 2,
        '330 ml': 1,
        '600 ml': 2,
        Única: 1,
      }
      r.set('ordem_preco', ordem[apres] || 1)
    }
  }
  if (!e.record.getBool('ativo')) e.record.set('ativo', true)
  guarda(e)
  // So conta com "Destinado a venda" marcado no Plano Gerencial entra no cardapio (mig 0498).
  const contaV = $app.findRecordById('plano_contas_itens', e.record.getString('conta_id'))
  if (!contaV.getBool('destinado_venda')) {
    throw new BadRequestError(
      'A conta ' +
        contaV.getString('codigo') +
        ' não está marcada como Destinado a venda no Plano de Contas.',
    )
  }
  e.next()
}, 'cardapio_item_vinculos')

onRecordUpdate((e) => {
  function guarda(e) {
    const r = e.record
    const contaId = r.getString('conta_id')
    if (!contaId) throw new BadRequestError('Vínculo de cardápio exige a conta N4 (conta_id).')

    let conta = null
    try {
      conta = $app.findRecordById('plano_contas_itens', contaId)
    } catch (_) {
      throw new BadRequestError('Conta do vínculo não encontrada no Plano de Contas.')
    }
    if (conta.getInt('nivel') !== 4 || conta.getString('tipo') !== 'Analitica') {
      throw new BadRequestError(
        'O vínculo de cardápio aponta só para conta N4 Analítica (conta ' +
          conta.getString('codigo') +
          ').',
      )
    }
    if (!conta.getBool('ativo')) {
      throw new BadRequestError('A conta ' + conta.getString('codigo') + ' está inativa.')
    }
    if (conta.getString('comportamento_item') === 'sem_item') {
      throw new BadRequestError(
        'A conta ' + conta.getString('codigo') + ' é sem_item: não tem item vendável.',
      )
    }
    r.set('codigo', conta.getInt('codigo'))

    const apres = r.getString('apresentacao')
    const itemId = r.getString('item_id')
    if (itemId && apres) {
      let dup = []
      try {
        dup = $app.findRecordsByFilter(
          'cardapio_item_vinculos',
          'item_id = {:i} && apresentacao = {:a} && ativo = true && id != {:id}',
          '',
          1,
          0,
          { i: itemId, a: apres, id: r.id || '' },
        )
      } catch (_) {
        dup = []
      }
      if (dup && dup.length > 0) {
        throw new BadRequestError('Este item de cardápio já tem a apresentação ' + apres + '.')
      }
    }

    if (!r.getInt('ordem_preco')) {
      const ordem = {
        Grande: 1,
        Individual: 2,
        Taça: 1,
        Garrafa: 2,
        '330 ml': 1,
        '600 ml': 2,
        Única: 1,
      }
      r.set('ordem_preco', ordem[apres] || 1)
    }
  }
  // vinculo sendo inativado nao precisa revalidar a conta
  if (e.record.getBool('ativo')) {
    guarda(e)
    const contaV = $app.findRecordById('plano_contas_itens', e.record.getString('conta_id'))
    if (!contaV.getBool('destinado_venda')) {
      throw new BadRequestError(
        'A conta ' +
          contaV.getString('codigo') +
          ' não está marcada como Destinado a venda no Plano de Contas.',
      )
    }
  }
  e.next()
}, 'cardapio_item_vinculos')

// ---------------------------------------------------------------------------
// GET /backend/v1/cardapio/de-para — itens do cardapio, vinculos e preco por canal
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/cardapio/de-para',
  (e) => {
    function lerVC(rec) {
      let raw = null
      try {
        raw = rec.get('venda_canais')
      } catch (_) {
        return []
      }
      if (!raw) return []
      if (raw.length && typeof raw[0] === 'object' && raw[0] !== null) return raw
      let s = ''
      try {
        s = rec.getString('venda_canais')
      } catch (_) {
        s = ''
      }
      if (!s || s.charAt(0) !== '[') {
        try {
          if (typeof raw === 'string') s = raw
          else {
            s = ''
            for (let i = 0; i < raw.length; i++) s += String.fromCharCode(raw[i])
          }
        } catch (_) {
          s = ''
        }
      }
      if (/^[\d,\s]+$/.test(String(s).substring(0, 40))) {
        const parts = String(s).split(',')
        let out = ''
        for (let j = 0; j < parts.length; j++)
          if (parts[j] !== '') out += String.fromCharCode(parseInt(parts[j], 10))
        s = out
      }
      try {
        const arr = JSON.parse(s)
        return Array.isArray(arr) ? arr : []
      } catch (_) {
        return []
      }
    }
    function hab(x) {
      if (!x) return false
      const h = x.habilitado
      return !(h === false || h === 'false' || h === 0 || h === '0')
    }
    function itemVivo(codigo) {
      try {
        const p = $app.findFirstRecordByFilter('produtos', 'codigo = {:c} && ativo = true', {
          c: codigo,
        })
        if (p) return { colecao: 'produtos', id: p.id, nome: p.getString('nome'), rec: p }
      } catch (_) {}
      try {
        const s = $app.findFirstRecordByFilter('skus', 'codigo = {:c} && ativo = true', {
          c: codigo,
        })
        if (s) return { colecao: 'skus', id: s.id, nome: s.getString('item'), rec: s }
      } catch (_) {}
      return null
    }

    function lerFiliais(rec) {
      try {
        const l = rec.getStringSlice('filiais')
        const out = []
        for (let i = 0; i < l.length; i++) out.push(String(l[i]))
        return out
      } catch (_) {
        return []
      }
    }
    function lerFiliaisCampo(rec, campo) {
      try {
        const l = rec.getStringSlice(campo)
        const out = []
        for (let i = 0; i < l.length; i++) out.push(String(l[i]))
        return out
      } catch (_) {
        return []
      }
    }
    function destinadoVenda(contaId) {
      try {
        return $app.findRecordById('plano_contas_itens', contaId).getBool('destinado_venda')
      } catch (_) {
        return false
      }
    }

    try {
      const canais = $app.findRecordsByFilter(
        'cadastros',
        "tipo = 'canal' && ativo = true",
        'nome',
        100,
        0,
      )
      const listaCanais = []
      for (let i = 0; i < canais.length; i++)
        listaCanais.push({ id: canais[i].id, nome: canais[i].getString('nome') })

      const secoes = $app.findRecordsByFilter('cardapio_secoes', 'ativo = true', 'ordem', 500, 0)
      const nomeSecao = {}
      const listaSecoes = []
      for (let i = 0; i < secoes.length; i++) {
        nomeSecao[secoes[i].id] = secoes[i].getString('nome')
        listaSecoes.push({
          id: secoes[i].id,
          nome: secoes[i].getString('nome'),
          ordem: secoes[i].getInt('ordem'),
          secao_pai: secoes[i].getString('secao_pai'),
        })
      }

      const itens = $app.findRecordsByFilter(
        'cardapio_itens',
        'ativo = true',
        'nome_cardapio',
        5000,
        0,
      )
      const saida = []
      for (let i = 0; i < itens.length; i++) {
        const it = itens[i]
        const vincs = $app.findRecordsByFilter(
          'cardapio_item_vinculos',
          'item_id = {:i} && ativo = true',
          'ordem_preco',
          20,
          0,
          { i: it.id },
        )
        const lv = []
        for (let k = 0; k < vincs.length; k++) {
          const v = vincs[k]
          const codigo = v.getInt('codigo')
          const vivo = itemVivo(codigo)
          const precos = {}
          if (vivo) {
            const vc = lerVC(vivo.rec)
            for (let q = 0; q < vc.length; q++) {
              const x = vc[q]
              if (!x || !x.canal_id) continue
              precos[x.canal_id] = { habilitado: hab(x), preco: Number(x.preco) || 0 }
            }
          }
          lv.push({
            id: v.id,
            codigo: codigo,
            apresentacao: v.getString('apresentacao'),
            ordem_preco: v.getInt('ordem_preco'),
            conta_destinado_venda: destinadoVenda(v.getString('conta_id')),
            item_vivo: vivo
              ? {
                  colecao: vivo.colecao,
                  id: vivo.id,
                  nome: vivo.nome,
                  filiais: lerFiliais(vivo.rec),
                }
              : null,
            precos: precos,
          })
        }
        saida.push({
          id: it.id,
          nome_cardapio: it.getString('nome_cardapio'),
          secao_id: it.getString('secao_id'),
          secao_nome: nomeSecao[it.getString('secao_id')] || '',
          ordem: it.getInt('ordem'),
          exibir: it.getBool('exibir'),
          vinculos: lv,
        })
      }
      // Templates por filial (mig 0498). Preco hoje nao varia por filial: a tela le o canal.
      const listaCardapios = []
      try {
        const cards = $app.findRecordsByFilter('cardapios', 'ativo = true', 'nome', 100, 0)
        for (let i = 0; i < cards.length; i++) {
          const c = cards[i]
          let filialNome = ''
          try {
            filialNome = $app.findRecordById('filiais', c.getString('filial_id')).getString('nome')
          } catch (_) {}
          listaCardapios.push({
            id: c.id,
            nome: c.getString('nome'),
            filial_id: c.getString('filial_id'),
            filial_nome: filialNome,
            formato: c.getString('formato'),
            canal_id: c.getString('canal_id'),
            itens_ocultos: lerFiliaisCampo(c, 'itens_ocultos'),
          })
        }
      } catch (_) {}
      return e.json(200, {
        sucesso: true,
        canais: listaCanais,
        secoes: listaSecoes,
        cardapios: listaCardapios,
        itens: saida,
      })
    } catch (err) {
      console.error('[cardapio/de-para] erro: ' + String(err))
      return e.json(500, { sucesso: false, mensagem: 'Falha ao montar o De-Para do cardápio.' })
    }
  },
  $apis.requireAuth(),
)

// ---------------------------------------------------------------------------
// GET /backend/v1/cardapio/sugerir-vinculos — SOMENTE LEITURA, alta confianca
// ---------------------------------------------------------------------------
routerAdd(
  'GET',
  '/backend/v1/cardapio/sugerir-vinculos',
  (e) => {
    function semAcento(s) {
      const de = 'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ'
      const para = 'aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'
      let out = ''
      for (let i = 0; i < s.length; i++) {
        const p = de.indexOf(s.charAt(i))
        out += p >= 0 ? para.charAt(p) : s.charAt(i)
      }
      return out
    }
    // Retira SO marcadores de apresentacao conhecidos. Nada de similaridade.
    function analisar(nome) {
      let n =
        ' ' +
        semAcento(String(nome || ''))
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim() +
        ' '
      let apres = null
      n = n.replace(/\(vegana\)/g, ' ')
      if (/ individual /.test(n)) {
        apres = 'Individual'
        n = n.replace(/ individual /g, ' ')
      } else if (/^ taca /.test(n)) {
        apres = 'Taça'
        n = n.replace(/^ taca /, ' ')
      } else if (/ 330 ?ml /.test(n)) {
        apres = '330 ml'
        n = n.replace(/ 330 ?ml /g, ' ')
      } else if (/ 600 ?ml /.test(n)) {
        apres = '600 ml'
        n = n.replace(/ 600 ?ml /g, ' ')
      }
      return { chave: n.replace(/\s+/g, ' ').trim(), apres: apres }
    }

    try {
      const jaVinculadas = {}
      const vincs = $app.findRecordsByFilter('cardapio_item_vinculos', 'ativo = true', '', 10000, 0)
      for (let i = 0; i < vincs.length; i++) jaVinculadas[vincs[i].getString('conta_id')] = true

      const contas = $app.findRecordsByFilter(
        'plano_contas_itens',
        "nivel = 4 && tipo = 'Analitica' && ativo = true && destinado_venda = true",
        'codigo',
        10000,
        0,
      )

      const grupos = {}
      let semItemVivo = 0
      for (let i = 0; i < contas.length; i++) {
        const c = contas[i]
        if (jaVinculadas[c.id]) continue
        const codigo = c.getInt('codigo')
        let nome = null
        let colecao = null
        try {
          const p = $app.findFirstRecordByFilter('produtos', 'codigo = {:c} && ativo = true', {
            c: codigo,
          })
          if (p) {
            nome = p.getString('nome')
            colecao = 'produtos'
          }
        } catch (_) {}
        if (!nome) {
          try {
            const s = $app.findFirstRecordByFilter('skus', 'codigo = {:c} && ativo = true', {
              c: codigo,
            })
            if (s) {
              nome = s.getString('item')
              colecao = 'skus'
            }
          } catch (_) {}
        }
        if (!nome) {
          semItemVivo++
          continue
        }
        const a = analisar(nome)
        if (!a.chave) continue
        if (!grupos[a.chave]) grupos[a.chave] = []
        grupos[a.chave].push({
          conta_id: c.id,
          codigo: codigo,
          nome: nome,
          colecao: colecao,
          marcador: a.apres,
        })
      }

      const sugestoes = []
      const chaves = Object.keys(grupos).sort()
      for (let i = 0; i < chaves.length; i++) {
        const membros = grupos[chaves[i]]
        const marcadores = {}
        for (let k = 0; k < membros.length; k++)
          if (membros[k].marcador) marcadores[membros[k].marcador] = true
        // dois itens com o mesmo marcador (ou dois sem marcador) = ambiguo: sem sugestao
        const vistos = {}
        let ambiguo = false
        for (let k = 0; k < membros.length; k++) {
          const m = membros[k].marcador || 'base'
          if (vistos[m]) ambiguo = true
          vistos[m] = true
        }
        // item sem par nao e sugerido: nao ha evidencia de que esteja no cardapio (mig 0498)
        if (ambiguo || membros.length < 2) continue
        for (let k = 0; k < membros.length; k++) {
          const m = membros[k]
          if (m.marcador) m.apresentacao = m.marcador
          else if (marcadores['Individual']) m.apresentacao = 'Grande'
          else if (marcadores['Taça']) m.apresentacao = 'Garrafa'
          else m.apresentacao = 'Única'
          delete m.marcador
        }
        const base = membros.filter(
          (x) =>
            x.apresentacao === 'Grande' ||
            x.apresentacao === 'Garrafa' ||
            x.apresentacao === 'Única',
        )[0]
        sugestoes.push({
          chave: chaves[i],
          nome_sugerido: base ? base.nome : membros[0].nome,
          confianca: 'alta',
          evidencia: 'nome idêntico após retirar marcador de apresentação',
          deslocamento_codigo:
            membros.length === 2 ? Math.abs(membros[0].codigo - membros[1].codigo) : null,
          vinculos: membros,
        })
      }
      return e.json(200, {
        sucesso: true,
        total: sugestoes.length,
        contas_sem_item_vivo: semItemVivo,
        sugestoes: sugestoes,
      })
    } catch (err) {
      console.error('[cardapio/sugerir-vinculos] erro: ' + String(err))
      return e.json(500, { sucesso: false, mensagem: 'Falha ao montar as sugestões de vínculo.' })
    }
  },
  $apis.requireAuth(),
)
