/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    console.log(
      '[migration 0268] Iniciando migração do campo conta de depara_itens para Relation...',
    )

    const deparaCol = app.findCollectionByNameOrId('depara_itens')
    const planoCol = app.findCollectionByNameOrId('plano_contas_itens')

    // =========================================================================
    // PASSO 1 — Schema: Converter campo 'conta' de Text para Relation
    // Relation, single (maxSelect: 1), opcional (required: false), alvo plano_contas_itens, cascadeDelete: false.
    // Se recusar in-place, cria fallback conta_id sem deletar conta.
    // =========================================================================

    // Salvar mapeamento id -> valor textual antigo do campo conta de todos os registros
    let oldContaValues = []
    try {
      oldContaValues = app
        .db()
        .newQuery('SELECT id, codigo_xml, descricao_xml, sku, conta FROM depara_itens')
        .all()
    } catch (errQ) {
      console.warn('[migration 0268] Falha ao consultar registros via db():', errQ)
      // Fallback via findRecordsByFilter
      const recs = app.findRecordsByFilter('depara_itens', '', '', 0, 0)
      for (let r = 0; r < recs.length; r++) {
        oldContaValues.push({
          id: recs[r].id,
          codigo_xml: recs[r].getString('codigo_xml'),
          descricao_xml: recs[r].getString('descricao_xml'),
          sku: recs[r].getString('sku'),
          conta: recs[r].getString('conta'),
        })
      }
    }

    console.log(
      '[migration 0268] Registros lidos de depara_itens para conversão: ' + oldContaValues.length,
    )

    let schemaInPlaceSuccess = false
    let targetFieldName = 'conta'

    try {
      if (deparaCol.fields.getByName('conta')) {
        deparaCol.fields.removeByName('conta')
      }
      deparaCol.fields.add(
        new RelationField({
          name: 'conta',
          collectionId: planoCol.id,
          cascadeDelete: false,
          required: false,
          maxSelect: 1,
        }),
      )
      app.save(deparaCol)
      schemaInPlaceSuccess = true
      targetFieldName = 'conta'
      console.log(
        '[migration 0268] Conversão de schema in-place do campo "conta" para Relation concluída com sucesso.',
      )
    } catch (errInPlace) {
      console.warn(
        '[migration 0268] Conversão in-place de "conta" recusada pela plataforma: ' +
          errInPlace +
          '. Criando campo fallback "conta_id"...',
      )
      // Recarrega coleção limpa
      const freshDeparaCol = app.findCollectionByNameOrId('depara_itens')
      if (!freshDeparaCol.fields.getByName('conta_id')) {
        freshDeparaCol.fields.add(
          new RelationField({
            name: 'conta_id',
            collectionId: planoCol.id,
            cascadeDelete: false,
            required: false,
            maxSelect: 1,
          }),
        )
        app.save(freshDeparaCol)
      }
      schemaInPlaceSuccess = false
      targetFieldName = 'conta_id'
      console.log(
        '[migration 0268] Campo fallback "conta_id" criado como Relation. Campo "conta" mantido como arquivo histórico.',
      )
    }

    // =========================================================================
    // PASSO 2 — Passada de dados idempotente:
    // Para cada registro de depara_itens:
    // - Caso especial conhecido: codigo_xml 20045 ("QUEIJO PROVOLONE FRESCO DEFUMADO 1 KG") cujo irmão 20046 aponta para o mesmo sku com conta.
    //   Copiar o id de conta do irmão para ele, após validar que a conta do irmão está viva.
    // - Se a conta existe em plano_contas_itens: mantém.
    // - Se o id está morto ou o valor vazio: limpa a relation e loga em PT-BR o codigo_xml, a descricao_xml e o valor morto.
    // Logar por grupo em PT-BR: quantos mantidos, quantos esvaziados, quantos preenchidos pelo caso irmão.
    // =========================================================================

    // Mapeamento em memória de skus para irmão 20046 ou qualquer irmão com conta viva
    // Identificar a conta viva do irmão 20046
    let contaIrmao20046 = null
    for (let k = 0; k < oldContaValues.length; k++) {
      const row = oldContaValues[k]
      if (String(row.codigo_xml || '').trim() === '20046') {
        const rawConta = String(row.conta || '').trim()
        if (rawConta) {
          try {
            const recConta = app.findRecordById('plano_contas_itens', rawConta)
            if (recConta && recConta.id) {
              contaIrmao20046 = recConta.id
            }
          } catch (_) {}
        }
      }
    }

    let mantidosCount = 0
    let esvaziadosCount = 0
    let preenchidosIrmaoCount = 0

    // Carregar registros frescos de depara_itens
    const allDeparaRecords = app.findRecordsByFilter('depara_itens', '', '', 0, 0)
    for (let i = 0; i < allDeparaRecords.length; i++) {
      const depRec = allDeparaRecords[i]
      const codXml = String(depRec.getString('codigo_xml') || '').trim()
      const descXml = String(depRec.getString('descricao_xml') || '').trim()

      // Valor antigo gravado
      let rawVal = ''
      if (schemaInPlaceSuccess) {
        // Encontrar valor do snapshot
        const snap = oldContaValues.find((s) => s.id === depRec.id)
        rawVal = snap ? String(snap.conta || '').trim() : ''
      } else {
        // Se fallback conta_id, podemos ler de depRec.getString('conta') ou do snapshot
        rawVal = String(depRec.getString('conta') || '').trim()
      }

      // Caso conhecido a preencher: codigo_xml 20045 com conta vazia e irmão 20046 com conta viva
      if (codXml === '20045' && (!rawVal || rawVal === '')) {
        if (contaIrmao20046) {
          depRec.set(targetFieldName, contaIrmao20046)
          app.save(depRec)
          preenchidosIrmaoCount++
          console.log(
            '[migration 0268] [PREENCHIDO POR IRMÃO] Item codigo_xml: 20045, descricao_xml: "' +
              descXml +
              '", conta atribuída do irmão 20046: ' +
              contaIrmao20046,
          )
          continue
        }
      }

      // Validação do valor antigo contra plano_contas_itens
      if (rawVal) {
        let contaViva = null
        try {
          const pRec = app.findRecordById('plano_contas_itens', rawVal)
          if (pRec && pRec.id) {
            contaViva = pRec.id
          }
        } catch (_) {
          contaViva = null
        }

        if (contaViva) {
          depRec.set(targetFieldName, contaViva)
          app.save(depRec)
          mantidosCount++
        } else {
          // Id morto ou não encontrado
          depRec.set(targetFieldName, '')
          app.save(depRec)
          esvaziadosCount++
          console.log(
            '[migration 0268] [ESVAZIADO - ID MORTO] Item codigo_xml: ' +
              codXml +
              ', descricao_xml: "' +
              descXml +
              '", valor morto: "' +
              rawVal +
              '"',
          )
        }
      } else {
        // Valor já estava vazio
        depRec.set(targetFieldName, '')
        app.save(depRec)
        esvaziadosCount++
        console.log(
          '[migration 0268] [ESVAZIADO - VAZIO] Item codigo_xml: ' +
            codXml +
            ', descricao_xml: "' +
            descXml +
            '", valor: vazio',
        )
      }
    }

    console.log(
      '[migration 0268] RESUMO DA PASSADA DE DADOS: Mantidos=' +
        mantidosCount +
        ', Esvaziados=' +
        esvaziadosCount +
        ', Preenchidos pelo caso irmão=' +
        preenchidosIrmaoCount +
        ' (Total processados=' +
        allDeparaRecords.length +
        ').',
    )

    // =========================================================================
    // PASSO 5 — Regra CERBERO em regras_negocio
    // Idempotente: rodar a migration duas vezes não deve duplicar a regra.
    // Módulo: "De-Para"
    // Título: "De-Para: conta por relation viva e fallback por item"
    // Status: "Ativa"
    // Origem: "v0.0.1202"
    // Texto: DADO um registro de depara_itens, QUANDO o endpoint resolve ou grava a conta do item, ENTÃO a conta é ligada por relation a um registro vivo de plano_contas_itens e ids de contas eliminadas ou inativas não são mantidos, e QUANDO a conta está vazia ou morta, ENTÃO o sistema resolve a conta do sku pelo critério canônico nome igual sob o pai antes do mais antigo.
    // =========================================================================

    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    const moduloRegra = 'De-Para'
    const tituloRegra = 'De-Para: conta por relation viva e fallback por item'
    const textoRegra =
      'DADO um registro de depara_itens, QUANDO o endpoint resolve ou grava a conta do item, ENTÃO a conta é ligada por relation a um registro vivo de plano_contas_itens e ids de contas eliminadas ou inativas não são mantidos, e QUANDO a conta está vazia ou morta, ENTÃO o sistema resolve a conta do sku pelo critério canônico nome igual sob o pai antes do mais antigo.'
    const statusRegra = 'Ativa'
    const versaoOrigem = 'v0.0.1202'

    let existingRegra = null
    try {
      existingRegra = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = {:modulo} && titulo = {:titulo}',
        {
          modulo: moduloRegra,
          titulo: tituloRegra,
        },
      )
    } catch (_) {
      existingRegra = null
    }

    if (existingRegra) {
      existingRegra.set('modulo', moduloRegra)
      existingRegra.set('titulo', tituloRegra)
      existingRegra.set('regra', textoRegra)
      existingRegra.set('status', statusRegra)
      existingRegra.set('origem', versaoOrigem)
      existingRegra.set('filial', '')
      app.save(existingRegra)
      console.log('[migration 0268] Regra CERBERO atualizada com sucesso: ' + existingRegra.id)
    } else {
      const novaRegra = new Record(regrasCol, {
        modulo: moduloRegra,
        titulo: tituloRegra,
        regra: textoRegra,
        status: statusRegra,
        origem: versaoOrigem,
        filial: '',
      })
      app.save(novaRegra)
      console.log('[migration 0268] Regra CERBERO inserida com sucesso: ' + novaRegra.id)
    }

    console.log('[migration 0268] Migration 0268 concluída com sucesso!')
  },
  (app) => {
    console.log('[migration 0268 down] Reversão estrutural...')
    try {
      const deparaCol = app.findCollectionByNameOrId('depara_itens')
      if (deparaCol.fields.getByName('conta')) {
        const field = deparaCol.fields.getByName('conta')
        if (field.type === 'relation') {
          deparaCol.fields.removeByName('conta')
          deparaCol.fields.add(
            new TextField({
              name: 'conta',
              required: false,
            }),
          )
          app.save(deparaCol)
        }
      }
      if (deparaCol.fields.getByName('conta_id')) {
        deparaCol.fields.removeByName('conta_id')
        app.save(deparaCol)
      }
    } catch (e) {
      console.warn('[migration 0268 down] Erro ao reverter depara_itens:', e)
    }
  },
)
