// pocketbase/migrations/0247_unificar_duplicados_ponte.js
// Migration 0247: Unificação idempotente de duplicados inequívocos criados pela ponte vendas-consolidar
// Segue rigorosamente a rotina do endpoint clientes_unificar.js:
//   (a) remapear lancamentos.favorecido do duplicado para o canônico CRM (rel 82);
//   (b) criar alias em clientes_alias com a grafia do duplicado apontando para o canônico (se ainda não existir);
//   (c) inativar o duplicado (ativo: false, nunca delete físico) com marca de histórico na observação ('unificado_em:<canonicoId> (<canonicoNome>)');
//   (d) remapear aliases existentes que apontavam para o duplicado.
//
// Regras de segurança:
// - Canônico é SEMPRE o cadastro do CRM (origem_crm ~ 'mogo'), nunca o criado pela ponte.
// - Casos sem canônico CRM ou ambíguos ficam intocados (ex: Evelin, Rosana, Roberta/Deusdete).
// - Idempotente: se já unificado/inativo ou se o duplicado não existir, é no-op.

migrate(
  (app) => {
    function normalizaNome(s) {
      let out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      return out
    }

    function normalizaSemParenteses(s) {
      let semP = String(s || '').replace(/\s*\([^)]*\)\s*/g, ' ')
      return normalizaNome(semP)
    }

    // IDs dos 5 casos candidatos identificados na análise prévia da ponte:
    const candidatosIds = [
      '7vdlj5tenwcucs6', // David Santos dos Reis (ponte)
      'kzg46vwd8j4vcbr', // Augusto Cesar (ponte)
      '1h44yolemga6m5p', // Vanessa Silva (ponte)
      'xyirm2l2m50bn7i', // Teresinha do Carmos (ponte)
      'jvlk68ypori1kjr', // Paulo Henrique (ponte)
    ]

    // Casos expressamente proibidos de tocar (decisão humana pendente, sem canônico no CRM):
    const proibidosIds = new Set([
      'lu2r7yvqx1lin23', // Evelin Aparecida (Func)
      'jsu6lwahtcx9w22', // Rosana Florentino de Lima (Funci)
      '5dhxcb6b7teygdd', // Roberta Luque / Deusdete Gramínea Ruiz
    ])

    try {
      const colAlias = app.findCollectionByNameOrId('clientes_alias')

      // Carregar todos os fornecedores cadastrados
      const todosFornecedores = app.findRecordsByFilter('fornecedores', 'id != ""', '', 10000, 0)

      // Indexar cadastros do CRM por nome_norm e nome_norm sem parênteses
      const crmRecordsPorNomeNorm = {} // norm -> array
      const crmRecordsPorNomeLimpo = {} // normLimpo -> array
      const todosPorId = {}

      for (let i = 0; i < todosFornecedores.length; i++) {
        const f = todosFornecedores[i]
        todosPorId[f.id] = f

        const origem = String(f.get('origem_crm') || '').trim()
        const isCrm = origem.indexOf('mogo') >= 0 || origem === 'mogo-rel82'

        if (isCrm) {
          let nn = String(f.get('nome_norm') || '').trim()
          if (!nn) nn = normalizaNome(f.get('nome'))
          if (nn) {
            if (!crmRecordsPorNomeNorm[nn]) crmRecordsPorNomeNorm[nn] = []
            crmRecordsPorNomeNorm[nn].push(f)
          }

          const nnLimpo = normalizaSemParenteses(f.get('nome'))
          if (nnLimpo) {
            if (!crmRecordsPorNomeLimpo[nnLimpo]) crmRecordsPorNomeLimpo[nnLimpo] = []
            crmRecordsPorNomeLimpo[nnLimpo].push(f)
          }
        }
      }

      console.log('Migration 0247: Iniciando unificação de duplicados inequívocos da ponte...')

      let unificadosSucesso = 0
      let ignorados = 0
      let lancamentosRemapeadosTotal = 0
      let aliasesCriadosTotal = 0

      for (let c = 0; c < candidatosIds.length; c++) {
        const dupId = candidatosIds[c]

        if (proibidosIds.has(dupId)) {
          console.log('Migration 0247: ID explicitamente protegido ignorado:', dupId)
          continue
        }

        const dupRecord = todosPorId[dupId]
        if (!dupRecord) {
          console.log('Migration 0247: Cadastro duplicado não encontrado (já removido?):', dupId)
          ignorados++
          continue
        }

        // Se já foi unificado ou já está inativo com marcação, verificar se ainda há lançamentos pendentes
        const obsAtual = String(dupRecord.get('observacao') || '')
        const jaUnificado =
          obsAtual.indexOf('unificado_em:') >= 0 || obsAtual.indexOf('unificado_backfill:') >= 0

        const nomeDuplicado = String(dupRecord.get('nome') || '').trim()
        const nnDup = normalizaNome(nomeDuplicado)
        const nnDupLimpo = normalizaSemParenteses(nomeDuplicado)

        // Buscar canônico no CRM:
        // 1) Match direto no mapa de nome_norm do CRM
        let crmMatches = []
        if (nnDup && crmRecordsPorNomeNorm[nnDup]) {
          crmMatches = crmRecordsPorNomeNorm[nnDup]
        }
        // 2) Se não encontrou, match no nome limpo sem parênteses
        if (crmMatches.length === 0 && nnDupLimpo && crmRecordsPorNomeLimpo[nnDupLimpo]) {
          crmMatches = crmRecordsPorNomeLimpo[nnDupLimpo]
        }
        // 3) Tratamento explícito conhecido: David Santos dos Reis -> David Santos (id eeyuqq61o09g13b se existir no CRM)
        if (crmMatches.length === 0 && dupId === '7vdlj5tenwcucs6') {
          // Procurar "David Santos" no CRM
          const nnDavid = normalizaNome('David Santos')
          if (crmRecordsPorNomeNorm[nnDavid] && crmRecordsPorNomeNorm[nnDavid].length === 1) {
            crmMatches = crmRecordsPorNomeNorm[nnDavid]
          } else if (todosPorId['eeyuqq61o09g13b']) {
            crmMatches = [todosPorId['eeyuqq61o09g13b']]
          }
        }

        // Validação estrita: exatamente 1 canônico do CRM encontrado
        if (crmMatches.length !== 1) {
          console.log(
            'Migration 0247: Duplicado ' +
              dupId +
              ' (' +
              nomeDuplicado +
              ') NÃO possui match único no CRM (encontrados: ' +
              crmMatches.length +
              '). Deixando intacto.',
          )
          ignorados++
          continue
        }

        const canonicoRecord = crmMatches[0]
        const canonicoId = canonicoRecord.id
        const nomeCanonico = String(canonicoRecord.get('nome') || '').trim()

        if (canonicoId === dupId) {
          console.log('Migration 0247: Canônico e duplicado são o mesmo registro:', dupId)
          ignorados++
          continue
        }

        console.log(
          'Migration 0247: Unificando duplicado ' +
            dupId +
            ' (' +
            nomeDuplicado +
            ') -> Canônico ' +
            canonicoId +
            ' (' +
            nomeCanonico +
            ')',
        )

        // Extrair filial da observação se existir (ex: 'vendas: Santo Disco')
        let filial = ''
        if (obsAtual.indexOf('vendas:') >= 0) {
          filial = obsAtual.split('vendas:')[1].trim().split('|')[0].trim()
        }

        // (a) Remapear TODOS os lançamentos apontando para o duplicado
        const lancamentos = app.findRecordsByFilter(
          'lancamentos',
          'favorecido = {:dupId}',
          '',
          5000,
          0,
          { dupId: dupId },
        )

        for (let l = 0; l < lancamentos.length; l++) {
          const lrec = lancamentos[l]
          lrec.set('favorecido', canonicoId)
          app.save(lrec)
          lancamentosRemapeadosTotal++
        }

        // (b) Criar alias em clientes_alias com a grafia do duplicado (se tiver texto e não existir)
        if (nomeDuplicado && nnDup) {
          const existentes = app.findRecordsByFilter(
            'clientes_alias',
            'alias_norm = {:an} && favorecido = {:canId}',
            '',
            1,
            0,
            { an: nnDup, canId: canonicoId },
          )

          if (existentes.length === 0) {
            const novoAlias = new Record(colAlias)
            novoAlias.set('alias', nomeDuplicado)
            novoAlias.set('alias_norm', nnDup)
            novoAlias.set('favorecido', canonicoId)
            if (filial) {
              novoAlias.set('filial', filial)
            }
            novoAlias.set('origem', 'unificacao-migracao')
            novoAlias.set('ativo', true)
            app.save(novoAlias)
            aliasesCriadosTotal++
          } else {
            const ex = existentes[0]
            if (ex.get('ativo') !== true) {
              ex.set('ativo', true)
              app.save(ex)
            }
          }
        }

        // Remapear aliases que porventura já apontavam para o duplicado
        const aliasesDoDuplicado = app.findRecordsByFilter(
          'clientes_alias',
          'favorecido = {:dupId}',
          '',
          500,
          0,
          { dupId: dupId },
        )
        for (let k = 0; k < aliasesDoDuplicado.length; k++) {
          const al = aliasesDoDuplicado[k]
          al.set('favorecido', canonicoId)
          app.save(al)
        }

        // (c) Inativar o duplicado (ativo = false) e registrar observação de histórico
        dupRecord.set('ativo', false)
        const tagUnif = 'unificado_em:' + canonicoId + ' (' + nomeCanonico + ')'
        if (obsAtual.indexOf('unificado_em:') === -1) {
          dupRecord.set('observacao', (obsAtual ? obsAtual + ' | ' : '') + tagUnif)
        }
        app.save(dupRecord)

        unificadosSucesso++
      }

      console.log(
        'Migration 0247 Concluída: Unificados com sucesso:',
        unificadosSucesso,
        '| Ignorados/sem match:',
        ignorados,
        '| Lançamentos remapeados:',
        lancamentosRemapeadosTotal,
        '| Aliases criados:',
        aliasesCriadosTotal,
      )
    } catch (err) {
      console.log('Migration 0247 erro fatal:', err)
      throw err
    }
  },
  (app) => {
    // down: opcional/no-op para preservação de integridade de lançamentos
    console.log('Migration 0247 down: no-op (preservação de dados históricos)')
  },
)
