// pocketbase/migrations/0428_unificar_etiene_seoane_funci.js
// Migration 0428: Unificação pontual do favorecido duplicado "Etiene Seoane (Funci)"
//   ORIGEM:  2jqlu913srcslzl -> DESTINO (canônico): h5cfum9dl06k58r "Etiene Sousa de Seoane"
//
// Segue exatamente o padrão consagrado das migrações de unificação (0426/0247/0184/0266/0267):
//   (a) remapear TODAS as relações → fornecedores da origem para o destino;
//   (b) garantir alias em clientes_alias com a grafia "Etiene Seoane (Funci)" apontando
//       para o canônico (evita que o consolidador de vendas recrie o duplicado);
//   (c) inativar a origem (ativo=false, NUNCA delete físico) anotando a observação com
//       'unificado_em:<id-destino> (<nome-destino>)' — nenhum outro campo da origem é alterado;
//   (d) verificação final (Regra CERBERO "toda migração em lote verifica os espelhos antes de
//       encerrar"): revarre as coleções e corrige na hora qualquer referência restante.
//
// Regras de segurança:
// - NÃO edita texto histórico de vendas/vendas_itens (o vínculo delas é via clientes_alias).
// - NÃO mexe em lancamentos.origem_rateio (aponta para lancamentos), nem em campos de users
//   (compromissos.responsavel_id/criado_por), nem no registro DESTINO.
// - NÃO toca nos homônimos não-relacionados "ETIENE MEDEIROS" (d12oi25l3my6awt) nem em
//   "Manoel Ferreira Da Silva Junior / Etiene" (8pce0ttf6e4pwgi).
// - Idempotente: 2ª execução é no-op (sem referências, origem já inativa/anotada).
// - Em banco vazio (sem os registros) é no-op silencioso, sem erro (Regra CERBERO).

migrate(
  (app) => {
    const ORIGEM_ID = '2jqlu913srcslzl' // Etiene Seoane (Funci)
    const DESTINO_ID = 'h5cfum9dl06k58r' // Etiene Sousa de Seoane (canônico)
    const NOME_ORIGEM = 'Etiene Seoane (Funci)'
    const NOME_DESTINO = 'Etiene Sousa de Seoane'

    // Todas as relações (coleção, campo) do schema live que referenciam fornecedores.
    const referencias = [
      { colecao: 'lancamentos', campo: 'favorecido' },
      { colecao: 'movimentacoes_caixa', campo: 'fornecedor' },
      { colecao: 'clientes_alias', campo: 'favorecido' },
      { colecao: 'depara_itens', campo: 'fornecedor' },
      { colecao: 'conferentes', campo: 'fornecedor_id' },
      { colecao: 'produtos', campo: 'fornecedor' },
      { colecao: 'skus', campo: 'fornecedor' },
    ]

    try {
      // Origem e destino precisam existir; em banco vazio (cópia/template) é no-op.
      let origem = null
      let destino = null
      try {
        origem = app.findRecordById('fornecedores', ORIGEM_ID)
      } catch (e) {
        origem = null
      }
      try {
        destino = app.findRecordById('fornecedores', DESTINO_ID)
      } catch (e) {
        destino = null
      }
      if (!origem || !destino) {
        console.log(
          'Migration 0428: registros não encontrados (banco vazio/cópia?) origem=' +
            !!origem +
            ' destino=' +
            !!destino +
            ' — no-op.',
        )
        return
      }

      function reatribuirColecao(colecao, campo) {
        let remapeados = 0
        let tentativas = 0
        for (let passada = 0; passada < 2; passada++) {
          const rows = app.findRecordsByFilter(colecao, campo + ' = {:origem}', '', 10000, 0, {
            origem: ORIGEM_ID,
          })
          if (rows.length === 0) break
          tentativas += rows.length
          for (let i = 0; i < rows.length; i++) {
            const rec = rows[i]
            if (passada === 0) {
              console.log(
                'Migration 0428: remapeando ' +
                  colecao +
                  '.' +
                  campo +
                  ' id=' +
                  rec.id +
                  ' ' +
                  ORIGEM_ID +
                  ' -> ' +
                  DESTINO_ID,
              )
            }
            rec.set(campo, DESTINO_ID)
            app.save(rec)
            remapeados++
          }
        }
        return { remapeados, tentativas }
      }

      console.log(
        'Migration 0428: Unificando favorecido ' +
          ORIGEM_ID +
          ' (' +
          NOME_ORIGEM +
          ') -> ' +
          DESTINO_ID +
          ' (' +
          NOME_DESTINO +
          ')',
      )

      // (a) Remapear todas as relações → fornecedores
      let totalRemapeados = 0
      for (let r = 0; r < referencias.length; r++) {
        const ref = referencias[r]
        const res = reatribuirColecao(ref.colecao, ref.campo)
        totalRemapeados += res.remapeados
        console.log(
          'Migration 0428: ' +
            ref.colecao +
            '.' +
            ref.campo +
            ' — ' +
            res.remapeados +
            ' registro(s) remapeado(s).',
        )
      }

      // favorecidos_aprendidos: campos TEXT favorecido e favorecido_id (não são relation)
      let aprendidosRemapeados = 0
      const aprendidos = app.findRecordsByFilter(
        'favorecidos_aprendidos',
        'favorecido = {:o} || favorecido_id = {:o}',
        '',
        10000,
        0,
        { o: ORIGEM_ID },
      )
      for (let i = 0; i < aprendidos.length; i++) {
        const rec = aprendidos[i]
        if (String(rec.get('favorecido') || '') === ORIGEM_ID) rec.set('favorecido', DESTINO_ID)
        if (String(rec.get('favorecido_id') || '') === ORIGEM_ID)
          rec.set('favorecido_id', DESTINO_ID)
        app.save(rec)
        aprendidosRemapeados++
      }
      console.log(
        'Migration 0428: favorecidos_aprendidos — ' +
          aprendidosRemapeados +
          ' registro(s) regravado(s).',
      )

      // (b) Garantir alias com a grafia da origem apontando para o canônico
      //     (mesma rotina da 0247/0426; evita que novas vendas com "Etiene Seoane (Funci)"
      //      recriem o duplicado via consolidador)
      function normalizaNome(s) {
        let out = String(s || '').normalize('NFKD')
        out = out.replace(/[\u0300-\u036f]/g, '')
        out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
        out = out.replace(/\s+/g, ' ').trim()
        return out
      }
      const aliasNorm = normalizaNome(NOME_ORIGEM)
      const aliasExistentes = app.findRecordsByFilter(
        'clientes_alias',
        'alias_norm = {:an} && favorecido = {:canId}',
        '',
        1,
        0,
        { an: aliasNorm, canId: DESTINO_ID },
      )
      if (aliasExistentes.length === 0) {
        const colAlias = app.findCollectionByNameOrId('clientes_alias')
        const novoAlias = new Record(colAlias)
        novoAlias.set('alias', NOME_ORIGEM)
        novoAlias.set('alias_norm', aliasNorm)
        novoAlias.set('favorecido', DESTINO_ID)
        novoAlias.set('origem', 'unificacao-migracao-0428')
        novoAlias.set('ativo', true)
        app.save(novoAlias)
        console.log('Migration 0428: alias criado: ' + NOME_ORIGEM + ' -> ' + DESTINO_ID)
      } else {
        const ex = aliasExistentes[0]
        if (ex.get('ativo') !== true) {
          ex.set('ativo', true)
          app.save(ex)
        }
      }

      // (c) Inativar a origem e anotar a observação (nenhum outro campo é alterado)
      const obsAtual = String(origem.get('observacao') || '')
      const tagUnif = 'unificado_em:' + DESTINO_ID + ' (' + NOME_DESTINO + ')'
      origem.set('ativo', false)
      if (obsAtual.indexOf('unificado_em:' + DESTINO_ID) === -1) {
        origem.set('observacao', (obsAtual ? obsAtual + ' | ' : '') + tagUnif)
      }
      app.save(origem)
      console.log('Migration 0428: origem inativada e anotada: ' + tagUnif)

      // (d) Regra CERBERO — verificação final dos espelhos antes de encerrar:
      //     nenhuma referência pode restar; se sobrar, corrige na mesma migração.
      let restantes = 0
      for (let r = 0; r < referencias.length; r++) {
        const ref = referencias[r]
        const res = reatribuirColecao(ref.colecao, ref.campo)
        if (res.remapeados > 0) {
          console.log(
            'Migration 0428 CERBERO: ' +
              res.remapeados +
              ' referência(s) residual(is) em ' +
              ref.colecao +
              '.' +
              ref.campo +
              ' corrigida(s).',
          )
          restantes += res.remapeados
        }
      }
      const aprendidosRestantes = app.findRecordsByFilter(
        'favorecidos_aprendidos',
        'favorecido = {:o} || favorecido_id = {:o}',
        '',
        10000,
        0,
        { o: ORIGEM_ID },
      )
      for (let i = 0; i < aprendidosRestantes.length; i++) {
        const rec = aprendidosRestantes[i]
        if (String(rec.get('favorecido') || '') === ORIGEM_ID) rec.set('favorecido', DESTINO_ID)
        if (String(rec.get('favorecido_id') || '') === ORIGEM_ID)
          rec.set('favorecido_id', DESTINO_ID)
        app.save(rec)
        restantes++
      }

      // Confirmação final do estado da origem (inativa + anotada) e do destino (intacto)
      const origemFinal = app.findRecordById('fornecedores', ORIGEM_ID)
      if (origemFinal.get('ativo') !== false) {
        origemFinal.set('ativo', false)
        app.save(origemFinal)
        restantes++
      }
      const obsFinal = String(origemFinal.get('observacao') || '')
      if (obsFinal.indexOf('unificado_em:' + DESTINO_ID) === -1) {
        origemFinal.set('observacao', (obsFinal ? obsFinal + ' | ' : '') + tagUnif)
        app.save(origemFinal)
        restantes++
      }
      const destinoFinal = app.findRecordById('fornecedores', DESTINO_ID)
      if (destinoFinal.get('ativo') !== true) {
        throw new Error('Migration 0428: destino ' + DESTINO_ID + ' deveria permanecer ativo.')
      }

      console.log(
        'Migration 0428 Concluída: remapeados=' +
          totalRemapeados +
          ', aprendidos=' +
          aprendidosRemapeados +
          ', corrigidos na verificação final=' +
          restantes +
          '. Origem ativo=' +
          origemFinal.get('ativo') +
          ', obs="' +
          origemFinal.get('observacao') +
          '"',
      )
    } catch (err) {
      console.log('Migration 0428 erro fatal:', err)
      throw err
    }
  },
  (app) => {
    // down: no-op — unificação de dados históricos não é reversível sem remapear de volta
    console.log('Migration 0428 down: no-op (preservação de dados históricos)')
  },
)
