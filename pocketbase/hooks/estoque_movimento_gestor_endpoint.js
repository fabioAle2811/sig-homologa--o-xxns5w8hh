// pocketbase/hooks/estoque_movimento_gestor_endpoint.js
//
// POST /backend/v1/estoque/movimento-gestor — CORREÇÃO, TRANSFERÊNCIA e PERDA (14/12/2026).
//
// Regra Hades "Vocabulário de movimentos de estoque": são os três movimentos que o
// GESTOR lança pelo Kardex. Nenhum deles fixa saldo (só o Inventário é arbitrado).
//   correcao      → tipo correcao, quantidade COM SINAL, origem manual
//   transferencia → par baixa (filial de origem) + entrada (filial de destino), mesmo
//                   documento, origem transferencia, gravados numa única transação
//   perda         → tipo baixa, origem perda
// Motivo é obrigatório nos três. A filial é sempre o id do cadastro Filiais; filial sem
// estoque próprio (Matriz GSD) é recusada. Movimento com dia <= ao último inventário da
// filial seria absorvido pelo corte (não mexeria no saldo): é recusado com explicação.
// O espelho estoque_atual é atualizado pelo hook de movimentacoes_estoque.
//
// Body: { acao, item_tipo: 'sku'|'produto', item_id, filial, filial_destino?,
//         quantidade, data: 'YYYY-MM-DD', motivo }
// Acesso: Admin ou Gestor logado. A chave de sonda NÃO serve aqui (rota que grava).

routerAdd('POST', '/backend/v1/estoque/movimento-gestor', (e) => {
  try {
    const info = e.requestInfo()
    const auth = info && info.auth ? info.auth : e.auth
    if (!auth) return e.json(401, { sucesso: false, erro: 'Faça login.' })
    const role = String(auth.getString('role') || '').trim()
    if (role !== 'Admin' && role !== 'Gestor') {
      return e.json(403, {
        sucesso: false,
        erro: 'Correção, transferência e perda são lançadas por Admin ou Gestor.',
      })
    }

    const b = info.body || {}
    const acao = String(b.acao || '').trim()
    if (acao !== 'correcao' && acao !== 'transferencia' && acao !== 'perda') {
      return e.json(400, {
        sucesso: false,
        erro: 'Ação deve ser correcao, transferencia ou perda.',
      })
    }
    const itemTipo = String(b.item_tipo || '').trim()
    const itemId = String(b.item_id || '').trim()
    if ((itemTipo !== 'sku' && itemTipo !== 'produto') || !itemId) {
      return e.json(400, {
        sucesso: false,
        erro: 'Informe o item (tipo e id).',
      })
    }
    const motivo = String(b.motivo || '').trim()
    if (motivo.length < 5) {
      return e.json(400, {
        sucesso: false,
        erro: 'Motivo obrigatório (mínimo 5 caracteres).',
      })
    }
    const q = Math.round((Number(b.quantidade) || 0) * 1000000) / 1000000
    if (acao === 'correcao') {
      if (!q)
        return e.json(400, {
          sucesso: false,
          erro: 'Correção precisa de quantidade diferente de zero.',
        })
    } else if (!(q > 0)) {
      return e.json(400, {
        sucesso: false,
        erro: 'Quantidade deve ser maior que zero.',
      })
    }
    const dia = String(b.data || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) {
      return e.json(400, {
        sucesso: false,
        erro: 'Data inválida (use AAAA-MM-DD).',
      })
    }
    const agora = new Date()
    const pad = (x) => (x < 10 ? '0' : '') + x
    // "hoje" no fuso de São Paulo (UTC-3, sem horário de verão)
    const sp = new Date(agora.getTime() - 3 * 3600 * 1000)
    const hojeSP =
      sp.getUTCFullYear() + '-' + pad(sp.getUTCMonth() + 1) + '-' + pad(sp.getUTCDate())
    if (dia > hojeSP)
      return e.json(400, {
        sucesso: false,
        erro: 'Data no futuro não é aceita.',
      })

    // Item
    const col = itemTipo === 'produto' ? 'produtos' : 'skus'
    const campo = itemTipo === 'produto' ? 'item_produto' : 'item_sku'
    let item = null
    try {
      item = $app.findRecordById(col, itemId)
    } catch (_) {
      return e.json(400, { sucesso: false, erro: 'Item não encontrado.' })
    }
    if (itemTipo === 'sku' && !item.getBool('conta_estoque')) {
      return e.json(400, {
        sucesso: false,
        erro: 'Este insumo não controla estoque (conta_estoque desligado).',
      })
    }
    const nomeItem = itemTipo === 'produto' ? item.getString('nome') : item.getString('item')
    const unidade =
      itemTipo === 'sku'
        ? item.getString('unidade_consumo') || item.getString('unidade_contagem')
        : ''

    // Filiais (sempre por id)
    const filialOk = (id, papel) => {
      if (!id) return { erro: 'Informe a filial ' + papel + '.' }
      let f = null
      try {
        f = $app.findRecordById('filiais', id)
      } catch (_) {
        return { erro: 'Filial ' + papel + ' não existe no cadastro.' }
      }
      if (!f.getBool('ativa')) return { erro: 'Filial ' + papel + ' está inativa.' }
      if (f.getBool('sem_estoque_proprio')) {
        return { erro: f.getString('nome') + ' não tem estoque próprio.' }
      }
      return { rec: f }
    }
    const fo = filialOk(
      String(b.filial || '').trim(),
      acao === 'transferencia' ? 'de origem' : 'informada',
    )
    if (fo.erro) return e.json(400, { sucesso: false, erro: fo.erro })
    let fd = null
    if (acao === 'transferencia') {
      fd = filialOk(String(b.filial_destino || '').trim(), 'de destino')
      if (fd.erro) return e.json(400, { sucesso: false, erro: fd.erro })
      if (fd.rec.id === fo.rec.id) {
        return e.json(400, {
          sucesso: false,
          erro: 'Origem e destino precisam ser filiais diferentes.',
        })
      }
    }

    // Corte do inventário: movimento com dia <= âncora seria absorvido.
    const ancoraDe = (filialId) => {
      try {
        const anc = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          campo + ' = {:i} && filial = {:f} && tipo = "ajuste" && origem = "inventario"',
          '-data,-created',
          1,
          0,
          { i: itemId, f: filialId },
        )
        if (anc && anc.length > 0) return String(anc[0].getString('data') || '').slice(0, 10)
      } catch (_) {}
      return ''
    }
    const checar = [fo.rec]
    if (fd) checar.push(fd.rec)
    for (let i = 0; i < checar.length; i++) {
      const a = ancoraDe(checar[i].id)
      if (a && dia <= a) {
        return e.json(400, {
          sucesso: false,
          erro:
            'O inventário de ' +
            a +
            ' em ' +
            checar[i].getString('nome') +
            ' já fixou o saldo até esse dia. Lance com data posterior a ' +
            a +
            '.',
        })
      }
    }

    const usuario = auth.getString('name') || auth.getString('email') || auth.id
    const sufixo = $security.randomString(10)
    const dataGravada = dia + ' 12:00:00.000Z'
    const colMov = $app.findCollectionByNameOrId('movimentacoes_estoque')
    const novo = (tipo, origem, filialId, qtd, doc, obs) => {
      const r = new Record(colMov)
      r.set('item_tipo', itemTipo)
      r.set(campo, itemId)
      r.set('tipo', tipo)
      r.set('origem', origem)
      r.set('filial', filialId)
      r.set('quantidade', qtd)
      r.set('unidade', unidade)
      r.set('data', dataGravada)
      r.set('documento', doc)
      r.set('observacao', obs)
      r.set('usuario', usuario)
      return r
    }

    const criados = []
    if (acao === 'correcao') {
      const r = novo(
        'correcao',
        'manual',
        fo.rec.id,
        q,
        'corr_' + sufixo,
        'Correção do gestor: ' + motivo,
      )
      $app.save(r)
      criados.push(r.id)
    } else if (acao === 'perda') {
      const r = novo('baixa', 'perda', fo.rec.id, q, 'perda_' + sufixo, 'Perda: ' + motivo)
      $app.save(r)
      criados.push(r.id)
    } else {
      const doc = 'transf_' + sufixo
      const nomeO = fo.rec.getString('nome')
      const nomeD = fd.rec.getString('nome')
      $app.runInTransaction((tx) => {
        const c = tx.findCollectionByNameOrId('movimentacoes_estoque')
        const mk = (tipo, filialId, obs) => {
          const r = new Record(c)
          r.set('item_tipo', itemTipo)
          r.set(campo, itemId)
          r.set('tipo', tipo)
          r.set('origem', 'transferencia')
          r.set('filial', filialId)
          r.set('quantidade', q)
          r.set('unidade', unidade)
          r.set('data', dataGravada)
          r.set('documento', doc)
          r.set('observacao', obs)
          r.set('usuario', usuario)
          tx.save(r)
          criados.push(r.id)
        }
        mk('baixa', fo.rec.id, 'Transferência para ' + nomeD + ': ' + motivo)
        mk('entrada', fd.rec.id, 'Transferência de ' + nomeO + ': ' + motivo)
      })
    }

    console.log(
      '[movimento_gestor] ' +
        acao +
        ' ' +
        itemTipo +
        ':' +
        itemId +
        ' q=' +
        q +
        ' dia=' +
        dia +
        ' por ' +
        usuario +
        ' ids=' +
        criados.join(','),
    )
    return e.json(200, {
      sucesso: true,
      acao: acao,
      item: nomeItem,
      ids: criados,
      mensagem:
        acao === 'correcao'
          ? 'Correção de ' + (q > 0 ? '+' : '') + q + ' ' + unidade + ' lançada.'
          : acao === 'perda'
            ? 'Perda de ' + q + ' ' + unidade + ' lançada.'
            : 'Transferência de ' + q + ' ' + unidade + ' lançada (saída e entrada).',
    })
  } catch (err) {
    return e.json(400, {
      sucesso: false,
      erro: 'Movimento recusado: ' + String(err),
    })
  }
})
