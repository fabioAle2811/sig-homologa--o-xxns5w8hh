// Endpoint: GET /backend/v1/export-plano-contas
// Exporta todos os registros ativos de plano_contas_itens em CSV delimitado por ponto e vírgula (;),
// com UTF-8 BOM e ordenação por chave_contabil ASC, nivel ASC, ordem ASC.

routerAdd(
  'GET',
  '/backend/v1/export-plano-contas',
  (e) => {
    try {
      const perPage = 500
      let page = 1
      const allRecords = []

      // 1. Buscar todos os registros de plano_contas_itens onde ativo == true, paginando (perPage 500)
      // Ordenar por chave_contabil ASC, nivel ASC, ordem ASC
      while (true) {
        let batch = []
        try {
          batch = $app.findRecordsByFilter(
            'plano_contas_itens',
            'ativo = true',
            'chave_contabil,nivel,ordem',
            perPage,
            (page - 1) * perPage,
          )
        } catch (errBatch) {
          console.error(
            '[export-plano-contas] Erro ao buscar lote (página ' + page + '):',
            errBatch,
          )
          return e.string(500, 'Erro ao exportar o Plano de Contas.')
        }

        if (!batch || batch.length === 0) {
          break
        }

        for (let i = 0; i < batch.length; i++) {
          allRecords.push(batch[i])
        }

        if (batch.length < perPage) {
          break
        }
        page++
      }

      // Função auxiliar para escapar valor no formato CSV com delimitador ';'
      function escapeCsvValue(val) {
        if (val === null || val === undefined) {
          return ''
        }
        const str = String(val)
        if (
          str.indexOf(';') !== -1 ||
          str.indexOf('"') !== -1 ||
          str.indexOf('\n') !== -1 ||
          str.indexOf('\r') !== -1
        ) {
          return '"' + str.replace(/"/g, '""') + '"'
        }
        return str
      }

      // 2. Colunas e mapeamento dos campos
      // chave_contabil -> chave_contabil
      // chave_nome -> chave_nome
      // codigo -> codigo_do_item
      // nome -> item_contabil
      // nivel -> nivel
      // tipo -> tipo
      // natureza -> natureza
      // grupo -> grupo
      // conta_pai_codigo -> conta_pai_codigo_
      // conta_pai_nome -> conta_pai_nome_
      const headers = [
        'chave_contabil',
        'chave_nome',
        'codigo_do_item',
        'item_contabil',
        'nivel',
        'tipo',
        'natureza',
        'grupo',
        'conta_pai_codigo_',
        'conta_pai_nome_',
      ]

      const rows = []
      rows.push(headers.join(';'))

      for (let i = 0; i < allRecords.length; i++) {
        const rec = allRecords[i]

        const chaveContabil = rec.get('chave_contabil')
        const chaveNome = rec.getString('chave_nome')
        const codigo = rec.get('codigo')
        const nome = rec.getString('nome')
        const nivel = rec.get('nivel')
        const tipo = rec.getString('tipo')
        const natureza = rec.getString('natureza')
        const grupo = rec.getString('grupo')
        const contaPaiCodigo = rec.get('conta_pai_codigo')
        const contaPaiNome = rec.getString('conta_pai_nome')

        const rowValues = [
          escapeCsvValue(
            chaveContabil !== null && chaveContabil !== undefined ? chaveContabil : '',
          ),
          escapeCsvValue(chaveNome || ''),
          escapeCsvValue(codigo !== null && codigo !== undefined ? codigo : ''),
          escapeCsvValue(nome || ''),
          escapeCsvValue(nivel !== null && nivel !== undefined ? nivel : ''),
          escapeCsvValue(tipo || ''),
          escapeCsvValue(natureza || ''),
          escapeCsvValue(grupo || ''),
          escapeCsvValue(
            contaPaiCodigo !== null && contaPaiCodigo !== undefined && contaPaiCodigo !== 0
              ? contaPaiCodigo
              : contaPaiCodigo === 0
                ? '0'
                : '',
          ),
          escapeCsvValue(contaPaiNome || ''),
        ]

        rows.push(rowValues.join(';'))
      }

      // 3. UTF-8 BOM (\uFEFF) + linhas unidas por \r\n
      const bom = '\uFEFF'
      const csvContent = bom + rows.join('\r\n')

      // 4. Configurar headers da resposta
      e.response.header().set('Content-Type', 'text/csv; charset=utf-8')
      e.response.header().set('Content-Disposition', 'attachment; filename=plano_contas_export.csv')

      // 5. Retornar corpo CSV
      return e.string(200, csvContent)
    } catch (err) {
      console.error('[export-plano-contas] Erro fatal:', err)
      return e.string(500, 'Erro ao exportar o Plano de Contas.')
    }
  },
  // CERBERO (14/12/2026): exportava o plano de contas INTEIRO sem autenticacao.
  // Provado: GET sem nenhum header no host interno devolvia HTTP 200 com
  // 101.095 bytes de CSV (981 contas). Quem consome e a tela /plano-contas,
  // por client autenticado.
  $apis.requireAuth(),
)
