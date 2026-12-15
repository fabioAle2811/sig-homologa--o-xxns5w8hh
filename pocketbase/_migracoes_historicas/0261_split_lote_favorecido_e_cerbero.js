/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // -------------------------------------------------------------
    // PARTE 1: Correção de contaminação de lote_id em lancamentos
    // -------------------------------------------------------------
    // Escopo estrito: somente registros cujo lote_id começa com "auto_rec_".
    // Invariante: um lote_id nunca contém registros de dois favorecidos diferentes.
    // Idempotência: rodar uma segunda vez encontra zero lotes com múltiplos favorecidos.
    // -------------------------------------------------------------
    const records = app.findRecordsByFilter('lancamentos', 'lote_id ~ "auto_rec_"', 'created', 0, 0)

    // Agrupa registros cujo lote_id começa estritamente com "auto_rec_"
    const lotesMap = {}
    for (let i = 0; i < records.length; i++) {
      const rec = records[i]
      const loteId = String(rec.getString('lote_id') || '').trim()
      if (loteId.indexOf('auto_rec_') !== 0) continue

      if (!lotesMap[loteId]) {
        lotesMap[loteId] = []
      }
      lotesMap[loteId].push(rec)
    }

    let lotesDivididosCount = 0
    let registrosRevinculadosCount = 0

    const slugify = (str) => {
      return String(str || '')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
    }

    const extractSufixo = (rec) => {
      const desc = String(rec.getString('descricao') || '').trim()
      // Padrão: "NF-e" seguido do número do documento (ex: "NF-e #40259", "NF-e 40259", "NF-e # 40259")
      const matchNfe = desc.match(/NF-e\s*#?\s*([0-9a-zA-Z_-]+)/i)
      if (matchNfe && matchNfe[1]) {
        return 'nf_' + matchNfe[1].toLowerCase()
      }

      // Se tiver campo documento preenchido
      const doc = String(rec.getString('documento') || '').trim()
      if (doc) {
        return 'nf_' + doc.toLowerCase()
      }

      // Se tiver chave de acesso (últimos 9 dígitos ou nNF da chave)
      const chave = String(rec.getString('chave_acesso') || '').trim()
      if (chave && chave.length >= 34) {
        // Posição 26-34 da chave é o número da NF
        const nNfChave = chave.substring(25, 34).replace(/^0+/, '') || chave.slice(-9)
        return 'nf_' + nNfChave.toLowerCase()
      }

      // Fallback: slug do favorecido (id ou nome)
      const favId = String(rec.getString('favorecido') || '').trim()
      if (favId) {
        try {
          const favRec = app.findRecordById('fornecedores', favId)
          if (favRec) {
            const nomeFav = favRec.getString('nome') || favRec.getString('razao_social') || ''
            const slug = slugify(nomeFav)
            if (slug) return 'fav_' + slug.substring(0, 20)
          }
        } catch (_) {}
        return 'fav_' + favId
      }

      return 'sub_' + rec.id
    }

    const loteKeys = Object.keys(lotesMap)
    for (let k = 0; k < loteKeys.length; k++) {
      const loteIdOriginal = loteKeys[k]
      const recsDoLote = lotesMap[loteIdOriginal]

      // Identifica favorecidos distintos no lote
      const favMap = {}
      for (let j = 0; j < recsDoLote.length; j++) {
        const r = recsDoLote[j]
        const fav = String(r.getString('favorecido') || '').trim() || '__sem_favorecido__'
        if (!favMap[fav]) {
          favMap[fav] = []
        }
        favMap[fav].push(r)
      }

      const favKeys = Object.keys(favMap)
      // Se tiver mais de um favorecido distinto, divide em sub-lotes determinísticos
      if (favKeys.length > 1) {
        lotesDivididosCount++

        for (let f = 0; f < favKeys.length; f++) {
          const fav = favKeys[f]
          const recsDoFav = favMap[fav]

          // Agrupa por nota/sufixo dentro do mesmo favorecido (para garantir separação por NF também)
          const nfSubMap = {}
          for (let m = 0; m < recsDoFav.length; m++) {
            const item = recsDoFav[m]
            const sufixo = extractSufixo(item)
            if (!nfSubMap[sufixo]) {
              nfSubMap[sufixo] = []
            }
            nfSubMap[sufixo].push(item)
          }

          const sufixoKeys = Object.keys(nfSubMap)
          for (let s = 0; s < sufixoKeys.length; s++) {
            const sufixo = sufixoKeys[s]
            const itemsDoSub = nfSubMap[sufixo]
            const novoLoteId = loteIdOriginal + '_' + sufixo

            for (let n = 0; n < itemsDoSub.length; n++) {
              const rItem = itemsDoSub[n]
              // Altera APENAS o campo lote_id; nenhum outro campo é modificado
              rItem.set('lote_id', novoLoteId)
              app.save(rItem)
              registrosRevinculadosCount++
            }
          }
        }
      }
    }

    console.log(
      '[migration 0261] Divisão de lotes concluída: ' +
        lotesDivididosCount +
        ' lote_ids divididos, ' +
        registrosRevinculadosCount +
        ' registros re-vinculados.',
    )

    // -------------------------------------------------------------
    // PARTE 2: Regra CERBERO na coleção regras_negocio
    // -------------------------------------------------------------
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const tituloRegra = 'Lote de importação: um lote, um favorecido'
    const textoRegra =
      'DADO uma sessão de recebimento automático de NF-e que processa notas de favorecidos diferentes, QUANDO o hook cria os lançamentos dessas notas, ENTÃO cada nota recebe seu próprio lote_id, um lote nunca contém registros de dois favorecidos diferentes, e lotes históricos contaminados são divididos por favorecido pela migration, alterando apenas o campo lote_id e nunca valores, status ou liquidações.'
    const versaoOrigem = 'v0.0.1170'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && (titulo = {:titulo} || titulo ~ {:tituloBusca})',
        {
          modulo: 'Lancamentos',
          titulo: tituloRegra,
          tituloBusca: tituloRegra,
        },
      )
    } catch (_) {
      existingRegra = null
    }

    if (existingRegra) {
      existingRegra.set('modulo', 'Lancamentos')
      existingRegra.set('titulo', tituloRegra)
      existingRegra.set('regra', textoRegra)
      existingRegra.set('status', 'Ativa')
      existingRegra.set('origem', versaoOrigem)
      existingRegra.set('filial', '')
      app.save(existingRegra)
      console.log('[migration 0261] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
    } else {
      const novaRegra = new Record(regrasCol, {
        modulo: 'Lancamentos',
        titulo: tituloRegra,
        regra: textoRegra,
        status: 'Ativa',
        origem: versaoOrigem,
        filial: '',
      })
      app.save(novaRegra)
      console.log('[migration 0261] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }
  },
  (app) => {
    // Reversão da regra CERBERO
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Lancamentos" && titulo = {:titulo}',
        { titulo: 'Lote de importação: um lote, um favorecido' },
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
