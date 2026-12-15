/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0361: Guard de simetria conta-item (STEP 4) e registro da regra CERBERO
 * - Executa varredura de integridade em plano_contas_itens onde nivel = 4 e origem_id != ''
 * - Identifica pares divergentes onde o codigo da conta difere do codigo do item vinculado (SKU ou Produto)
 * - Emite log com prefixo [guard_codigo_espelho] contendo a contagem de pares divergentes existentes
 * - Registra regra CERBERO em regras_negocio
 * - Idempotente: segunda execução é no-op e nunca bloqueia
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[guard_codigo_espelho]'
    console.log(LOG_PREFIX + ' Iniciando execucao da migracao 0361...')

    // 1. Contagem de pares divergentes existentes na base
    let totalContasN4ComOrigem = 0
    let paresDivergentes = 0
    const divergentesLista = []

    try {
      const perPage = 500
      let page = 1

      while (true) {
        let batch = []
        try {
          batch = app.findRecordsByFilter(
            'plano_contas_itens',
            "nivel = 4 && origem_id != ''",
            'codigo',
            perPage,
            (page - 1) * perPage,
          )
        } catch (errB) {
          console.error(LOG_PREFIX + ' Erro ao consultar plano_contas_itens:', errB)
          batch = []
        }

        if (!batch || batch.length === 0) {
          break
        }

        for (let i = 0; i < batch.length; i++) {
          totalContasN4ComOrigem++
          const cRec = batch[i]
          const oId = String(
            (cRec.getString ? cRec.getString('origem_id') : cRec.get('origem_id')) || '',
          ).trim()
          if (!oId) continue

          const oTipo = String(
            (cRec.getString ? cRec.getString('origem_tipo') : cRec.get('origem_tipo')) || '',
          ).trim()

          let itemRec = null
          if (oTipo === 'insumo') {
            try {
              itemRec = app.findRecordById('skus', oId)
            } catch (_) {
              itemRec = null
            }
          } else if (oTipo === 'produto') {
            try {
              itemRec = app.findRecordById('produtos', oId)
            } catch (_) {
              itemRec = null
            }
          } else {
            try {
              itemRec = app.findRecordById('skus', oId)
            } catch (_) {
              itemRec = null
            }
            if (!itemRec) {
              try {
                itemRec = app.findRecordById('produtos', oId)
              } catch (_) {
                itemRec = null
              }
            }
          }

          if (!itemRec) {
            continue
          }

          const cCodigo = Number(cRec.get('codigo') || 0)
          const iCodigo = Number(itemRec.get('codigo') || 0)

          if (cCodigo && iCodigo && cCodigo !== iCodigo) {
            paresDivergentes++
            divergentesLista.push({
              conta_id: cRec.id,
              conta_codigo: cCodigo,
              conta_nome: String(cRec.get('nome') || ''),
              item_id: itemRec.id,
              item_codigo: iCodigo,
            })
          }
        }

        if (batch.length < perPage) {
          break
        }
        page++
      }
    } catch (errScan) {
      console.error(LOG_PREFIX + ' Erro ao varrer pares divergentes:', errScan)
    }

    // STEP 4: Write one line with prefix [guard_codigo_espelho] containing how many divergent pairs currently exist in the base
    console.log(
      LOG_PREFIX +
        ' pares_divergentes_existentes=' +
        paresDivergentes +
        ' total_contas_n4_espelho=' +
        totalContasN4ComOrigem +
        (divergentesLista.length > 0 ? ' detalhes=' + JSON.stringify(divergentesLista) : ''),
    )

    // 2. Registrar Regra CERBERO na coleção regras_negocio
    try {
      const colRegras = app.findCollectionByNameOrId('regras_negocio')
      const moduloRegra = 'Plano de Contas'
      const tituloRegra =
        'Espelhos do Plano de Contas: simetria estrita de código conta e item vinculado'
      const textoRegra =
        'DADO uma conta de nível 4 analítica sendo criada ou atualizada com comportamento que exige item e com origem_id preenchido, QUANDO o código da conta diferir do código do item vinculado (SKU ou Produto), ENTÃO a gravação é rejeitada com a mensagem "O código da conta deve ser igual ao código do item vinculado", a menos que o campo allow_code_mismatch seja true no payload; e simetricamente, um SKU ou produto não pode ser criado com código divergente de sua conta.'
      const versaoOrigem = 'v0.0.1620'
      const statusRegra = 'Ativa'

      let existingRegra = null
      try {
        existingRegra = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          { m: moduloRegra, t: tituloRegra },
        )
      } catch (_) {
        existingRegra = null
      }

      if (existingRegra) {
        existingRegra.set('regra', textoRegra)
        existingRegra.set('status', statusRegra)
        existingRegra.set('origem', versaoOrigem)
        existingRegra.set('filial', '')
        app.save(existingRegra)
        console.log(LOG_PREFIX + ' Regra CERBERO atualizada: ' + existingRegra.id)
      } else {
        const novaRegra = new Record(colRegras, {
          modulo: moduloRegra,
          titulo: tituloRegra,
          regra: textoRegra,
          status: statusRegra,
          origem: versaoOrigem,
          filial: '',
        })
        app.save(novaRegra)
        console.log(LOG_PREFIX + ' Regra CERBERO criada: ' + novaRegra.id)
      }
    } catch (errRegra) {
      console.error(LOG_PREFIX + ' Erro ao sincronizar regra CERBERO:', errRegra)
    }

    console.log(LOG_PREFIX + ' Migracao 0361 concluida com sucesso.')
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Plano de Contas',
        t: 'Espelhos do Plano de Contas: simetria estrita de código conta e item vinculado',
      })
      if (rec) {
        app.delete(rec)
      }
    } catch (_) {}
  },
)
