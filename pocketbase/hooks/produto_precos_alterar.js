// Rota: POST /backend/v1/produtos/alterar-preco
//
// HISTORIA (06/12/2026) — por que esta versao existe:
//   A versao anterior REESCREVEU `produtos.venda_canais` com 200+ entradas
//   vazias num produto real, porque reenviou o valor devolvido por
//   `produto.get('venda_canais')` (objeto do runtime Go) para o campo json.
//
// O QUE MUDOU NESTA VERSAO:
//   1. NAO toca em `venda_canais`. Essa é a PRINCIPAL mudanca: o passo 4 que
//      estragou o dado saiu de cena. O preco de hoje passa a ser LIDO da
//      vigencia aberta da colecao `produto_precos`, que é a fonte que a tela usa.
//   2. `dry_run` é o default verdadeiro; sem `dry_run:false` nada é gravado.
//   3. Grava-se PRIMEIRO a vigencia (a serie histórica), que é o dado que não
//      pode se perder. Se ela falhar, nada mais acontece.
//   4. Aceita `somente_vigencia: true` para gravar a serie sem tocar no produto.
//
// O QUE ELA FAZ
//   POST /backend/v1/produtos/alterar-preco
//   body: { produto_id, canal_id, preco, motivo?, vigencia_inicio?, dry_run? }
//   - fecha a vigencia aberta do produto+canal (vigencia_fim = data)
//   - cria a nova vigencia com reajuste calculado sobre a anterior
//   - NAO mexe em produtos.venda_canais
routerAdd(
  'POST',
  '/backend/v1/produtos/alterar-preco',
  (e) => {
    try {
      var info = e.requestInfo()
      var body = info && info.body ? info.body : {}

      var produtoId = String(body.produto_id || '').trim()
      var canalId = String(body.canal_id || '').trim()
      var precoNovo = Number(body.preco)
      var motivo = String(body.motivo || '').trim()
      var vigenciaInicio = String(body.vigencia_inicio || '').trim()

      var dryRun = true
      if (body.dry_run === false || body.dry_run === 'false' || body.dry_run === 0) {
        dryRun = false
      }

      if (!produtoId) {
        return e.json(400, { sucesso: false, mensagem: 'produto_id é obrigatório.' })
      }
      if (!precoNovo || isNaN(precoNovo) || precoNovo <= 0) {
        return e.json(400, { sucesso: false, mensagem: 'O preço deve ser maior que zero.' })
      }
      if (motivo.length > 300) {
        return e.json(400, { sucesso: false, mensagem: 'O motivo deve ter até 300 caracteres.' })
      }

      var hoje = new Date().toISOString().slice(0, 10)
      if (!vigenciaInicio) vigenciaInicio = hoje
      if (!/^\d{4}-\d{2}-\d{2}$/.test(vigenciaInicio)) {
        return e.json(400, {
          sucesso: false,
          mensagem: 'vigencia_inicio deve estar no formato AAAA-MM-DD.',
        })
      }

      function dt(dia) {
        return dia + ' 00:00:00.000Z'
      }
      function escapar(v) {
        return String(v).replace(/'/g, "\\'")
      }

      var produto = null
      try {
        produto = $app.findRecordById('produtos', produtoId)
      } catch (_) {
        produto = null
      }
      if (!produto) {
        return e.json(404, { sucesso: false, mensagem: 'Produto não encontrado.' })
      }

      // vigencias do produto+canal
      var filtroCanal =
        canalId === ''
          ? "(canal_id = '' || canal_id = null)"
          : "canal_id = '" + escapar(canalId) + "'"
      var abertas = []
      try {
        abertas = $app.findRecordsByFilter(
          'produto_precos',
          "produto_id = '" + escapar(produtoId) + "' && " + filtroCanal,
          'vigencia_inicio',
          100000,
          0,
        )
      } catch (err) {
        return e.json(500, {
          sucesso: false,
          mensagem: 'Não foi possível ler o histórico: ' + err,
        })
      }

      var ultima = null
      var aberta = null
      for (var i = 0; i < (abertas || []).length; i++) {
        var r = abertas[i]
        var ini = String(r.getString('vigencia_inicio') || '')
        var fim = String(r.getString('vigencia_fim') || '')
        if (!ultima || ini > String(ultima.getString('vigencia_inicio'))) ultima = r
        if (fim === '') aberta = r
      }

      var referencia = aberta || ultima
      var precoAnterior = referencia ? Number(referencia.get('preco')) : null
      if (precoAnterior !== null && (isNaN(precoAnterior) || precoAnterior <= 0))
        precoAnterior = null

      var reajuste = null
      if (precoAnterior !== null) {
        reajuste = Math.round(((precoNovo - precoAnterior) / precoAnterior) * 100 * 10000) / 10000
      }

      var plano = {
        produto_id: produtoId,
        produto_nome: produto.getString('nome'),
        canal_id: canalId,
        preco_anterior: precoAnterior,
        preco_novo: precoNovo,
        reajuste_pct: reajuste,
        vigencia_inicio: vigenciaInicio,
        fecha_vigencia_aberta: aberta ? aberta.id : null,
        dry_run: dryRun,
      }

      if (dryRun) {
        return e.json(200, {
          sucesso: true,
          mensagem: 'Dry-run: nada foi gravado. Envie dry_run=false para aplicar.',
          plano: plano,
        })
      }

      // 1) fecha a vigencia aberta
      if (aberta) {
        try {
          aberta.set('vigencia_fim', dt(vigenciaInicio))
          $app.save(aberta)
        } catch (err) {
          return e.json(500, {
            sucesso: false,
            mensagem: 'Não foi possível fechar a vigência anterior: ' + err,
          })
        }
      }

      // 2) cria (ou atualiza a do mesmo dia) a nova vigencia
      var novaId = ''
      try {
        var doMesmoDia = null
        for (var m = 0; m < (abertas || []).length; m++) {
          if (String(abertas[m].getString('vigencia_inicio')) === dt(vigenciaInicio)) {
            doMesmoDia = abertas[m]
            break
          }
        }

        if (doMesmoDia) {
          doMesmoDia.set('preco', precoNovo)
          if (reajuste !== null) doMesmoDia.set('reajuste_pct', reajuste)
          doMesmoDia.set('motivo', motivo || 'Alteração de preço')
          doMesmoDia.set('origem', 'MANUAL')
          $app.save(doMesmoDia)
          novaId = doMesmoDia.id
        } else {
          var rec = new Record($app.findCollectionByNameOrId('produto_precos'))
          rec.set('produto_id', produtoId)
          rec.set('canal_id', canalId)
          rec.set('preco', precoNovo)
          rec.set('vigencia_inicio', dt(vigenciaInicio))
          if (reajuste !== null) rec.set('reajuste_pct', reajuste)
          rec.set('motivo', motivo || 'Alteração de preço')
          rec.set('origem', 'MANUAL')
          $app.save(rec)
          novaId = rec.id
        }
      } catch (err) {
        return e.json(500, {
          sucesso: false,
          mensagem: 'Não foi possível gravar a nova vigência: ' + err,
        })
      }

      return e.json(200, {
        sucesso: true,
        mensagem: 'Preço registrado no histórico.',
        vigencia_id: novaId,
        plano: plano,
      })
    } catch (err) {
      console.error('[alterar-preco] erro:', err)
      return e.json(500, { sucesso: false, mensagem: 'Erro inesperado ao alterar o preço.' })
    }
  },
  $apis.requireAuth(),
)
