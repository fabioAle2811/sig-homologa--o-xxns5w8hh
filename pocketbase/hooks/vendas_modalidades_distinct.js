// Server-side route: POST /backend/v1/vendas/modalidades-distinct
// Retorna as modalidades distintas (não vazias) da coleção vendas, opcionalmente
// limitadas a um período (data_de / data_ate, AAAA-MM-DD) e a uma ou mais filiais (ids).
//
// Body: { data_de?: string, data_ate?: string, filial?: string[] | string }
// Resposta 200: { modalidades: string[], total: number }
//
// A leitura é UM SELECT DISTINCT no banco (sem ler registros inteiros).
// Condições de data seguem a convenção de dia cheio da tabela de vendas:
// início 00:00:00.000Z e fim 23:59:59.999Z. Requer autenticação.

routerAdd(
  'POST',
  '/backend/v1/vendas/modalidades-distinct',
  (e) => {
    try {
      const info = e.requestInfo()
      const body = info.body || {}

      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
      const MAX_FILIAIS = 50

      const dataDe = body.data_de ? String(body.data_de).trim() : ''
      const dataAte = body.data_ate ? String(body.data_ate).trim() : ''

      if (dataDe && !DATE_RE.test(dataDe)) {
        console.log('[modalidades_distinct] data_de inválida:', dataDe)
        return e.json(400, { message: 'Campo data_de inválido. Use o formato AAAA-MM-DD.' })
      }
      if (dataAte && !DATE_RE.test(dataAte)) {
        console.log('[modalidades_distinct] data_ate inválida:', dataAte)
        return e.json(400, { message: 'Campo data_ate inválido. Use o formato AAAA-MM-DD.' })
      }

      // Filial: aceita string única ou array; ignora vazios e duplicatas.
      let filiaisRaw = body.filial
      if (filiaisRaw === undefined || filiaisRaw === null || filiaisRaw === '') {
        filiaisRaw = []
      } else if (!Array.isArray(filiaisRaw)) {
        filiaisRaw = [filiaisRaw]
      }
      const filiais = []
      const seenFilial = {}
      for (let i = 0; i < filiaisRaw.length; i++) {
        const f = String(filiaisRaw[i] || '').trim()
        if (f && f !== 'Todas' && !seenFilial[f]) {
          seenFilial[f] = true
          filiais.push(f)
        }
      }
      if (filiais.length > MAX_FILIAIS) {
        console.log('[modalidades_distinct] filiais demais:', filiais.length)
        return e.json(400, {
          message: 'Muitas filiais informadas. Selecione até ' + MAX_FILIAIS + '.',
        })
      }

      // Montagem do SQL: somente placeholders nomeados, valores via bind().
      const conditions = ['modalidade IS NOT NULL', "TRIM(modalidade) <> ''"]
      const params = {}

      if (dataDe) {
        conditions.push('data >= {:de}')
        params.de = dataDe + ' 00:00:00.000Z'
      }
      if (dataAte) {
        conditions.push('data <= {:ate}')
        params.ate = dataAte + ' 23:59:59.999Z'
      }
      if (filiais.length > 0) {
        const ph = []
        for (let i = 0; i < filiais.length; i++) {
          const key = 'f' + i
          ph.push('{:' + key + '}')
          params[key] = filiais[i]
        }
        conditions.push('filial IN (' + ph.join(', ') + ')')
      }

      const sql =
        'SELECT DISTINCT modalidade AS modalidade FROM vendas WHERE ' +
        conditions.join(' AND ') +
        ' ORDER BY modalidade'

      const db = $app.db()
      const rows = arrayOf(new DynamicModel({ modalidade: '' }))
      db.newQuery(sql).bind(params).all(rows)

      // Dedup/trim em memória apenas sobre os valores distintos já retornados pelo banco.
      const seen = {}
      const modalidades = []
      for (let i = 0; i < rows.length; i++) {
        const m = String(rows[i].modalidade || '').trim()
        if (m && !seen[m]) {
          seen[m] = true
          modalidades.push(m)
        }
      }

      try {
        modalidades.sort((a, b) => a.localeCompare(b, 'pt-BR'))
      } catch (errSort) {
        console.log('[modalidades_distinct] localeCompare indisponível, usando ordem padrão')
        modalidades.sort()
      }

      return e.json(200, {
        modalidades: modalidades,
        total: modalidades.length,
      })
    } catch (err) {
      console.log('[modalidades_distinct] erro ao listar modalidades:', String(err))
      return e.json(500, {
        message: 'Erro ao carregar as modalidades.',
      })
    }
  },
  $apis.requireAuth(),
)
