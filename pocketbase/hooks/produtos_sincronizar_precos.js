// Rota: POST /backend/v1/produtos/sincronizar-precos
//
// O QUE ELA RESOLVE (pedido do Fábio, 06/12/2026):
//   O grid "Venda por Canal" gravava o preço SÓ em `produtos.venda_canais`. O
//   histórico (coleção `produto_precos`) nunca ficava sabendo — mudar ali fazia
//   a grade mostrar R$ 130 e o histórico continuar em R$ 128.
//
//   Ao SALVAR o cadastro, o editor chama esta rota com os preços dos canais.
//   Ela compara cada um com a vigência que VALE HOJE e só grava onde o preço
//   realmente mudou.
//
// REGRAS DECIDIDAS PELO FÁBIO (06/12/2026):
//   · data: o salvamento usa HOJE, mas o grid permite escolher a data por canal
//   · canal DESABILITADO não entra e NÃO encerra a vigência dele
//   · o "Preço de Venda" mestre é só atalho de digitação — quem entra no
//     histórico são os preços dos canais
//
// TRÊS ARMADILHAS REAIS, ACHADAS NO TESTE (não são teoria):
//
//   1. MESMA DATA. Fechar uma vigência no dia em que ela começou colide com o
//      índice único (produto+canal+vigencia_inicio) e a criação falhava em
//      silêncio (ia para `erros`, `criadas` ficava 0). → Se já existe linha
//      começando na data informada, ATUALIZA o preço dela.
//
//   2. DATA RETROATIVA ATRÁS DO FIM. Fechar a vigente com data anterior ao
//      início dela criaria fim < início. → Só fecha quando o início da vigente
//      é ANTERIOR à data nova.
//
//   3. DOIS PERÍODOS ABERTOS. Com data retroativa, a vigente (06/12) não podia
//      ser fechada (regra 2), e a nova (01/11) nascia aberta: duas linhas sem
//      fim no mesmo canal, e "qual vale hoje?" ficava ambíguo. → Aqui a vigente
//      é FECHADA no dia seguinte à nova, e a nova passa a ser a aberta. Isso
//      mantém UM período aberto por canal, que é a invariante da série.
//
// IDEMPOTENTE: salvar sem mexer em preço não cria nada.
//
// Body: { produto_id, canais: [{ canal_id, preco, vigencia_inicio? }] }
// `dry_run` default true.
routerAdd(
  'POST',
  '/backend/v1/produtos/sincronizar-precos',
  (e) => {
    try {
      const info = e.requestInfo()
      const body = info && info.body ? info.body : {}

      let dryRun = true
      if (body.dry_run === false || body.dry_run === 'false' || body.dry_run === 0) {
        dryRun = false
      }

      const produtoId = String(body.produto_id || '').trim()
      if (!produtoId) {
        return e.json(400, { sucesso: false, mensagem: 'produto_id é obrigatório.' })
      }

      const canais = Array.isArray(body.canais) ? body.canais : []
      if (canais.length === 0) {
        return e.json(200, { sucesso: true, dry_run: dryRun, criadas: 0, iguais: 0, detalhe: [] })
      }

      const hoje = new Date().toISOString().slice(0, 10)
      const colecao = $app.findCollectionByNameOrId('produto_precos')

      // soma N dias a uma data AAAA-MM-DD
      function maisDias(dia, n) {
        const t = new Date(dia + 'T00:00:00Z')
        t.setUTCDate(t.getUTCDate() + n)
        return t.toISOString().slice(0, 10)
      }

      const criadas = []
      const iguais = []
      const erros = []

      for (let i = 0; i < canais.length; i++) {
        const c = canais[i] || {}
        const canalId = String(c.canal_id || '').trim()
        const preco = Number(c.preco)

        if (!canalId) continue
        if (!preco || isNaN(preco) || preco <= 0) continue

        const inicio = String(c.vigencia_inicio || hoje).trim()
        if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio)) {
          erros.push(canalId + ': data inválida')
          continue
        }

        // ---- vigências desse produto+canal ----
        let vigencias = []
        try {
          vigencias = $app.findRecordsByFilter(
            'produto_precos',
            "produto_id = '" + produtoId + "' && canal_id = '" + canalId + "'",
            'vigencia_inicio',
            1000,
            0,
          )
        } catch (_) {
          vigencias = []
        }

        const tHoje = new Date(hoje + 'T00:00:00Z').getTime()
        const tInicio = new Date(inicio + 'T00:00:00Z').getTime()

        let vigenteAgora = null
        let ultima = null
        let doMesmoDia = null
        let ultimaInicio = ''

        for (let v = 0; v < vigencias.length; v++) {
          const rec = vigencias[v]
          const ini = String(rec.getString('vigencia_inicio') || '').slice(0, 10)
          const fim = String(rec.getString('vigencia_fim') || '').slice(0, 10)
          const estaAberta = fim === '' || fim === '0001-01-01'

          if (ini === inicio) doMesmoDia = rec
          if (!ultima || ini > ultimaInicio) {
            ultima = rec
            ultimaInicio = ini
          }

          const tIni = new Date(ini + 'T00:00:00Z').getTime()
          const tFim = estaAberta ? null : new Date(fim + 'T00:00:00Z').getTime()
          if (tIni <= tHoje && (tFim === null || tFim > tHoje)) vigenteAgora = rec
        }

        const referencia = doMesmoDia || vigenteAgora || ultima
        const precoAtual = referencia ? Number(referencia.get('preco')) : null

        if (precoAtual !== null && Math.abs(precoAtual - preco) < 0.005) {
          iguais.push({ canal_id: canalId, preco: preco })
          continue
        }

        const reajuste =
          precoAtual !== null && precoAtual > 0
            ? Math.round((preco / precoAtual - 1) * 100 * 100) / 100
            : null

        if (dryRun) {
          criadas.push({
            canal_id: canalId,
            de: precoAtual,
            para: preco,
            reajuste: reajuste,
            vigencia_inicio: inicio,
            acao: doMesmoDia ? 'atualiza' : 'cria',
          })
          continue
        }

        try {
          // ============================================================
          // CASO A — já existe linha começando nesta data: atualiza o preço
          // (criar outra violaria o índice único e falharia)
          // ============================================================
          if (doMesmoDia) {
            doMesmoDia.set('preco', preco)
            if (reajuste !== null) doMesmoDia.set('reajuste_pct', reajuste)
            doMesmoDia.set('motivo', 'Alterado no cadastro do produto')
            $app.save(doMesmoDia)
            criadas.push({
              canal_id: canalId,
              de: precoAtual,
              para: preco,
              vigencia_inicio: inicio,
              acao: 'atualiza',
            })
            continue
          }

          // ============================================================
          // CASO B — cria vigência nova em `inicio`
          //
          // A vigente só é fechada se começou ANTES de `inicio` (senão fim <
          // início). E quando ela TAMBÉM cobre hoje (caso retroativo), o fim
          // dela é o dia seguinte ao início da nova — assim o novo trecho
          // assume o período e o canal continua com UM período aberto só.
          // ============================================================
          if (vigenteAgora) {
            const iniVigente = new Date(
              String(vigenteAgora.getString('vigencia_inicio') || '').slice(0, 10) + 'T00:00:00Z',
            ).getTime()
            const fimAtual = String(vigenteAgora.getString('vigencia_fim') || '').slice(0, 10)
            const estaAberta = fimAtual === '' || fimAtual === '0001-01-01'

            if (iniVigente < tInicio) {
              // fecha no início da nova
              if (estaAberta || fimAtual > inicio) {
                vigenteAgora.set('vigencia_fim', inicio + ' 00:00:00.000Z')
                $app.save(vigenteAgora)
              }
            } else if (estaAberta) {
              // retroativo: a nova passa a ser a aberta
              vigenteAgora.set('vigencia_fim', maisDias(inicio, 1) + ' 00:00:00.000Z')
              $app.save(vigenteAgora)
            }
          }

          const nova = new Record(colecao)
          nova.set('produto_id', produtoId)
          nova.set('canal_id', canalId)
          nova.set('preco', preco)
          nova.set('vigencia_inicio', inicio + ' 00:00:00.000Z')
          if (reajuste !== null) nova.set('reajuste_pct', reajuste)
          nova.set('motivo', 'Alterado no cadastro do produto')
          nova.set('origem', 'MANUAL')
          $app.save(nova)

          criadas.push({
            canal_id: canalId,
            de: precoAtual,
            para: preco,
            vigencia_inicio: inicio,
            acao: 'cria',
          })
        } catch (err) {
          erros.push(canalId + ': ' + String(err))
        }
      }

      return e.json(200, {
        sucesso: true,
        dry_run: dryRun,
        criadas: criadas.length,
        iguais: iguais.length,
        detalhe: criadas,
        erros: erros,
      })
    } catch (err) {
      console.error('[sincronizar-precos] erro:', err)
      return e.json(500, { sucesso: false, mensagem: 'Erro inesperado: ' + String(err) })
    }
  },
  $apis.requireAuth(),
)
