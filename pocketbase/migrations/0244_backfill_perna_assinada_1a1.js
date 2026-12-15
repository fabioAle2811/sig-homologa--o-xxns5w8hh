// pocketbase/migrations/0244_backfill_perna_assinada_1a1.js
migrate(
  (app) => {
    try {
      // 1. Funções utilitárias replicadas com exatidão do hook vendas_consolidar.js
      function normKey(s) {
        const out = String(s || '').toLowerCase()
        let r = ''
        for (let i = 0; i < out.length; i++) {
          const c = out.charCodeAt(i)
          if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) r += out[i]
        }
        return r
      }

      function normalizaNome(s) {
        let out = String(s || '').normalize('NFKD')
        out = out.replace(/[\u0300-\u036f]/g, '')
        out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
        out = out.replace(/\s+/g, ' ').trim()
        return out
      }

      function dataISO(d) {
        // Se d já tiver formato completo ISO "YYYY-MM-DD ...", extrai apenas os 10 primeiros caracteres YYYY-MM-DD
        const dia10 = String(d || '').slice(0, 10)
        return dia10 + ' 00:00:00.000Z'
      }

      // Resolver ou criar Favorecido do Cliente (idêntico ao hook vendas_consolidar.js e migration 0243)
      const colFornecedores = app.findCollectionByNameOrId('fornecedores')
      const favorecidoCachePorNorm = {}

      function resolverOuCriarFavorecidoCliente(textoCliente, filialOrigem) {
        const raw = String(textoCliente || '').trim()
        if (!raw) return ''
        const nn = normalizaNome(raw)
        if (!nn) return ''

        if (favorecidoCachePorNorm[nn] !== undefined) {
          return favorecidoCachePorNorm[nn]
        }

        // 1) Busca candidatos existentes com nome_norm exato
        let candidatos = []
        try {
          candidatos = app.findRecordsByFilter('fornecedores', 'nome_norm = {:nn}', '', 10, 0, {
            nn: nn,
          })
        } catch (errC) {
          candidatos = []
        }

        // Se não encontrou por nome_norm, tenta buscar por nome exato e normalizar
        if (candidatos.length === 0) {
          try {
            const porNome = app.findRecordsByFilter('fornecedores', 'nome = {:n}', '', 10, 0, {
              n: raw,
            })
            for (let i = 0; i < porNome.length; i++) {
              const r = porNome[i]
              const rNorm = normalizaNome(r.get('nome'))
              if (rNorm === nn) candidatos.push(r)
            }
          } catch (errN) {
            // ignora
          }
        }

        // Filtra ou prioriza por perfil Cliente se houver
        if (candidatos.length === 1) {
          const cand = candidatos[0]
          if (cand.get('isCliente') !== true || cand.get('tipo_favorecido') !== 'Cliente') {
            cand.set('isCliente', true)
            cand.set('tipo_favorecido', 'Cliente')
            if (!cand.get('nome_norm')) cand.set('nome_norm', nn)
            try {
              app.save(cand)
            } catch (errUp) {
              // prossegue mesmo se save falhar
            }
          }
          favorecidoCachePorNorm[nn] = cand.id
          return cand.id
        }

        if (candidatos.length > 1) {
          const apenasClientes = candidatos.filter(
            (c) => c.get('isCliente') === true || c.get('tipo_favorecido') === 'Cliente',
          )
          if (apenasClientes.length === 1) {
            favorecidoCachePorNorm[nn] = apenasClientes[0].id
            return apenasClientes[0].id
          }
          // Ambíguo: não cria duplicata, retorna vazio
          favorecidoCachePorNorm[nn] = ''
          return ''
        }

        // Nenhum candidato: cria cadastro novo em fornecedores no mesmo padrão CRM (rel 82)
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
          favorecidoCachePorNorm[nn] = novo.id
          return novo.id
        } catch (errCreate) {
          favorecidoCachePorNorm[nn] = ''
          return ''
        }
      }

      // 2. Resolver conta 1000010 ("a receber" / "Vendas Fiado")
      let cidAssinada = ''
      try {
        const contasRec = app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
          c: '1000010',
        })
        if (contasRec.length > 0) {
          cidAssinada = contasRec[0].id
        }
      } catch (errConta) {
        cidAssinada = ''
      }

      if (!cidAssinada) {
        console.log('Migration 0244: Conta 1000010 não encontrada no plano de contas. Abortando.')
        throw new Error('Conta 1000010 não encontrada para perna Assinada')
      }

      const colLancamentos = app.findCollectionByNameOrId('lancamentos')

      // 3. Buscar vendas do período 2026-10-01 a 2026-10-13 (ambas as filiais)
      let vendasList = []
      try {
        vendasList = app.findRecordsByFilter(
          'vendas',
          "data >= '2026-10-01 00:00:00.000Z' && data <= '2026-10-13 23:59:59.999Z' && (ativo = true || ativo = null)",
          'data,created',
          2000,
          0,
        )
      } catch (errV) {
        console.log('Migration 0244: Falha ao buscar vendas:', errV)
        throw errV
      }

      console.log(
        'Migration 0244: Total de vendas candidatas no período (todas modalidades):',
        vendasList.length,
      )

      let criadosTotal = 0
      let puladosExistentes = 0
      let puladosSemValor = 0
      let totalAssinadas = 0
      const contagemPorFilial = {}

      for (let i = 0; i < vendasList.length; i++) {
        const v = vendasList[i]
        const mod = String(v.get('modalidade') || '')
        const nkMod = normKey(mod)
        const isAssinada =
          nkMod === 'assinada' ||
          nkMod === 'vendafiada' ||
          nkMod === 'vendafiada1' ||
          nkMod === 'fiado' ||
          nkMod === 'fiada' ||
          nkMod === 'fiada1'

        if (!isAssinada) continue
        totalAssinadas++

        const filial = String(v.get('filial') || '').trim()
        const rawData = String(v.get('data') || '')
        const dia = rawData.slice(0, 10) // 'YYYY-MM-DD'
        const slug = filial.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        const loteAssinadaId = 'assinada-vendas-' + slug + '-' + dia

        const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
        if (!(valV > 0)) {
          puladosSemValor++
          continue
        }

        const npV = String(v.get('numero_pedido') || '')
        const cliV = String(v.get('cliente') || '')
        const horaV = String(v.get('hora') || '')

        // IDEMPOTÊNCIA OBRIGATÓRIA:
        // Verifica se já existe lançamento com o mesmo lote_id + documento (= npV)
        let existente = []
        try {
          existente = app.findRecordsByFilter(
            'lancamentos',
            'lote_id = {:lote} && documento = {:doc}',
            '',
            2,
            0,
            { lote: loteAssinadaId, doc: npV },
          )
        } catch (errE) {
          existente = []
        }

        if (existente.length > 0) {
          puladosExistentes++
          continue
        }

        // Criar lançamento da perna 1:1 replicando o hook vendas_consolidar.js
        const recA = new Record(colLancamentos)
        recA.set('ativo', true)
        recA.set('filial', filial)
        recA.set('data', dataISO(dia))
        recA.set('data_competencia', dataISO(dia))
        recA.set('vencimento', dataISO(dia))
        recA.set('conta', cidAssinada)
        recA.set('valor', valV)
        recA.set('tipo', 'Credito')
        recA.set('natureza', 'Credito')
        recA.set(
          'descricao',
          'Venda Assinada ' +
            (npV || 's/np') +
            (cliV ? ' ' + cliV : '') +
            (horaV ? ' ' + horaV : ''),
        )
        recA.set('documento', npV || '')
        recA.set('lote_id', loteAssinadaId)
        recA.set('modalidade', 'Assinada')

        if (cliV) {
          const favIdAssinada = resolverOuCriarFavorecidoCliente(cliV, filial)
          if (favIdAssinada) recA.set('favorecido', favIdAssinada)
        }

        recA.set('validado', false)
        recA.set('conciliado', false)
        recA.set('liquidado', false)

        app.save(recA)
        criadosTotal++
        contagemPorFilial[filial] = (contagemPorFilial[filial] || 0) + 1
      }

      console.log('Migration 0244 concluída!')
      console.log('Total de vendas com modalidade Assinada identificadas:', totalAssinadas)
      console.log('Total de pernas 1:1 criadas:', criadosTotal)
      console.log('Total puladas por já existirem (idempotência):', puladosExistentes)
      console.log('Total puladas sem valor positivo:', puladosSemValor)
      console.log('Pernas criadas por filial:', JSON.stringify(contagemPorFilial))
    } catch (err) {
      console.log('Migration 0244 erro:', err)
      throw err
    }
  },
  (app) => {
    // Revert opcional: remove lançamentos criados no lote assinada-vendas- no período
    try {
      const recs = app.findRecordsByFilter(
        'lancamentos',
        "lote_id ~ 'assinada-vendas-' && data >= '2026-10-01 00:00:00.000Z' && data <= '2026-10-13 23:59:59.999Z' && conciliado = false && liquidado = false",
        '',
        1000,
        0,
      )
      for (let i = 0; i < recs.length; i++) {
        app.delete(recs[i])
      }
    } catch (e) {
      console.log('Migration 0244 down error:', e)
    }
  },
)
