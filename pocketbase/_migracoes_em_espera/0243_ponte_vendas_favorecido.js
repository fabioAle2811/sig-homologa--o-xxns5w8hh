// pocketbase/migrations/0243_ponte_vendas_favorecido.js
migrate(
  (app) => {
    try {
      function normalizaNome(s) {
        let out = String(s || '').normalize('NFKD')
        out = out.replace(/[\u0300-\u036f]/g, '')
        out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
        out = out.replace(/\s+/g, ' ').trim()
        return out
      }

      const colFornecedores = app.findCollectionByNameOrId('fornecedores')
      const favorecidoCache = {}

      function resolverOuCriarFavorecidoCliente(textoCliente, filialOrigem) {
        const raw = String(textoCliente || '').trim()
        if (!raw) return ''
        const nn = normalizaNome(raw)
        if (!nn) return ''

        if (favorecidoCache[nn] !== undefined) {
          return favorecidoCache[nn]
        }

        let candidatos = []
        try {
          candidatos = app.findRecordsByFilter('fornecedores', 'nome_norm = {:nn}', '', 10, 0, {
            nn: nn,
          })
        } catch (errC) {
          candidatos = []
        }

        if (candidatos.length === 0) {
          try {
            const porNome = app.findRecordsByFilter('fornecedores', 'nome = {:n}', '', 10, 0, {
              n: raw,
            })
            for (let i = 0; i < porNome.length; i++) {
              const r = porNome[i]
              if (normalizaNome(r.get('nome')) === nn) candidatos.push(r)
            }
          } catch (errN) {
            // ignora
          }
        }

        if (candidatos.length === 1) {
          const cand = candidatos[0]
          if (cand.get('isCliente') !== true || cand.get('tipo_favorecido') !== 'Cliente') {
            cand.set('isCliente', true)
            cand.set('tipo_favorecido', 'Cliente')
            if (!cand.get('nome_norm')) cand.set('nome_norm', nn)
            try {
              app.save(cand)
            } catch (errUp) {}
          }
          favorecidoCache[nn] = cand.id
          return cand.id
        }

        if (candidatos.length > 1) {
          const apenasClientes = candidatos.filter(
            (c) => c.get('isCliente') === true || c.get('tipo_favorecido') === 'Cliente',
          )
          if (apenasClientes.length === 1) {
            favorecidoCache[nn] = apenasClientes[0].id
            return apenasClientes[0].id
          }
          favorecidoCache[nn] = ''
          return ''
        }

        // Sem candidato -> cria
        try {
          const novo = new Record(colFornecedores)
          novo.set('nome', raw)
          novo.set('nome_norm', nn)
          novo.set('isCliente', true)
          novo.set('isFornecedor', false)
          novo.set('isFuncionario', false)
          novo.set('tipo_favorecido', 'Cliente')
          novo.set('tipo_pessoa', 'PF')
          novo.set('ativo', true)
          novo.set('revisar', false)
          novo.set('origem_crm', 'vendas-consolidar')
          if (filialOrigem) {
            novo.set('observacao', 'vendas:' + filialOrigem)
          }
          app.save(novo)
          favorecidoCache[nn] = novo.id
          return novo.id
        } catch (errCr) {
          favorecidoCache[nn] = ''
          return ''
        }
      }

      // 1) Garantir cadastro "Entregadores" em fornecedores (tipo Cliente) se não existir
      let entregadoresId = resolverOuCriarFavorecidoCliente('Entregadores', 'Santo Disco')
      console.log('Migration 0243: Entregadores favorecido id =', entregadoresId)

      // 2) Nos lançamentos com lote_id ~ "dre-vendas-" e modalidade "Assinada" e favorecido vazio
      let dreAssinadasAtualizadas = 0
      let dreAssinadasVaziasDivergentes = 0

      const dreRecs = app.findRecordsByFilter(
        'lancamentos',
        'lote_id ~ "dre-vendas-" && modalidade = "Assinada" && (favorecido = "" || favorecido = null)',
        '',
        500,
        0,
      )

      console.log('Migration 0243: DRE Assinada candidatas encontradas:', dreRecs.length)

      for (let i = 0; i < dreRecs.length; i++) {
        const lRec = dreRecs[i]
        const filial = lRec.get('filial')
        const dataVal = lRec.get('data') // e.g. "2026-10-01 00:00:00.000Z"
        if (!dataVal || !filial) continue

        // Buscar vendas Assinada daquele dia e filial
        // Modalidades que o consolidador trata como Assinada: Assinada, vendafiada, vendafiada1, fiado
        let vendasDia = []
        try {
          vendasDia = app.findRecordsByFilter(
            'vendas',
            'filial = {:f} && data = {:d} && (ativo = true || ativo = null)',
            '',
            1000,
            0,
            { f: filial, d: dataVal },
          )
        } catch (errV) {
          vendasDia = []
        }

        const vendasAssinada = vendasDia.filter((v) => {
          const m = String(v.get('modalidade') || '')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
          return m === 'assinada' || m === 'vendafiada' || m === 'vendafiada1' || m === 'fiado'
        })

        const clientesSet = {}
        for (let j = 0; j < vendasAssinada.length; j++) {
          const c = String(vendasAssinada[j].get('cliente') || '').trim()
          if (c) clientesSet[c] = true
        }

        const clientesLista = Object.keys(clientesSet)
        if (clientesLista.length === 1) {
          const cliNome = clientesLista[0]
          const favId = resolverOuCriarFavorecidoCliente(cliNome, filial)
          if (favId) {
            lRec.set('favorecido', favId)
            app.save(lRec)
            dreAssinadasAtualizadas++
          } else {
            dreAssinadasVaziasDivergentes++
          }
        } else {
          // divergentes (0 ou 2+ clientes) -> permanece vazio conforme regra
          dreAssinadasVaziasDivergentes++
        }
      }

      console.log(
        'Migration 0243: DRE Assinada atualizadas:',
        dreAssinadasAtualizadas,
        'vazias/divergentes:',
        dreAssinadasVaziasDivergentes,
      )

      // 3) Nos lançamentos da perna PIX (lote_id ~ "banco-vendas-") com favorecido vazio
      let pixAtualizados = 0
      let pixSemVinculo = 0

      const pixRecs = app.findRecordsByFilter(
        'lancamentos',
        'lote_id ~ "banco-vendas-" && (favorecido = "" || favorecido = null)',
        '',
        1000,
        0,
      )

      console.log('Migration 0243: PIX candidatos encontrados:', pixRecs.length)

      for (let k = 0; k < pixRecs.length; k++) {
        const pRec = pixRecs[k]
        const filialPix = pRec.get('filial')
        const dataPix = pRec.get('data')
        const docPix = String(pRec.get('documento') || '').trim()
        const valorPix = Number(pRec.get('valor') || 0)

        let vendaEncontrada = null

        // Tenta vincular à venda pelo numero_pedido (gravado no campo documento), filial e data
        if (docPix && docPix !== 'Banco Mogo' && docPix.indexOf('R58') < 0) {
          try {
            const vCand = app.findRecordsByFilter(
              'vendas',
              'filial = {:f} && data = {:d} && numero_pedido = {:np} && (ativo = true || ativo = null)',
              '',
              5,
              0,
              { f: filialPix, d: dataPix, np: docPix },
            )
            if (vCand.length === 1) {
              vendaEncontrada = vCand[0]
            } else if (vCand.length > 1) {
              // desempata por valor
              const matchVal = vCand.filter(
                (v) => Math.abs(Number(v.get('valor') || 0) - valorPix) < 0.01,
              )
              if (matchVal.length === 1) vendaEncontrada = matchVal[0]
            }
          } catch (errVP) {}
        }

        // Se ainda não encontrou e o lançamento tem valor único naquele dia/filial na modalidade PIX
        if (!vendaEncontrada && filialPix && dataPix && valorPix > 0) {
          try {
            const vCandVal = app.findRecordsByFilter(
              'vendas',
              'filial = {:f} && data = {:d} && (ativo = true || ativo = null)',
              '',
              1000,
              0,
              { f: filialPix, d: dataPix },
            )
            const candPix = vCandVal.filter((v) => {
              const m = String(v.get('modalidade') || '')
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '')
              const isPix = m === 'pix' || m === 'recpix'
              const vVal = Number(v.get('valor') || 0)
              return isPix && Math.abs(vVal - valorPix) < 0.01
            })
            if (candPix.length === 1) {
              vendaEncontrada = candPix[0]
            }
          } catch (errVal) {}
        }

        if (vendaEncontrada) {
          const cliVenda = String(vendaEncontrada.get('cliente') || '').trim()
          if (cliVenda) {
            const favId = resolverOuCriarFavorecidoCliente(cliVenda, filialPix)
            if (favId) {
              pRec.set('favorecido', favId)
              app.save(pRec)
              pixAtualizados++
            } else {
              pixSemVinculo++
            }
          } else {
            pixSemVinculo++
          }
        } else {
          pixSemVinculo++
        }
      }

      console.log(
        'Migration 0243: PIX atualizados:',
        pixAtualizados,
        'sem vínculo/vazios:',
        pixSemVinculo,
      )
    } catch (err) {
      console.log('Migration 0243 erro:', err)
      throw err
    }
  },
  (app) => {
    // Revert no-op
  },
)
