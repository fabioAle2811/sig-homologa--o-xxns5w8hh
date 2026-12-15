// pocketbase/migrations/0246_backfill_clientes_alias.js
migrate(
  (app) => {
    function normalizaNome(s) {
      let out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      return out
    }

    // Remove sufixos parentéticos como (FUNC), (FUNCI), (FUNCIONARIO), (CLIENTE), etc.
    function normalizaSemParenteses(s) {
      let semP = String(s || '').replace(/\s*\([^)]*\)\s*/g, ' ')
      return normalizaNome(semP)
    }

    try {
      const colAlias = app.findCollectionByNameOrId('clientes_alias')
      const colLancamentos = app.findCollectionByNameOrId('lancamentos')

      // 1. Carregar todos os fornecedores do sistema (indexar CRM vs ponte)
      const todosFornecedores = app.findRecordsByFilter('fornecedores', 'id != ""', '', 10000, 0)

      const crmPorNomeNorm = {} // nome_norm -> array de records
      const todosPorNomeNorm = {} // nome_norm -> array de records
      const crmRecords = []
      const ponteRecords = [] // criados com origem_crm 'vendas-consolidar'

      for (let i = 0; i < todosFornecedores.length; i++) {
        const f = todosFornecedores[i]
        let nn = String(f.get('nome_norm') || '').trim()
        if (!nn) nn = normalizaNome(f.get('nome'))
        if (!nn) continue

        if (!todosPorNomeNorm[nn]) todosPorNomeNorm[nn] = []
        todosPorNomeNorm[nn].push(f)

        const origem = String(f.get('origem_crm') || '').trim()
        const isCrm = origem.indexOf('mogo') >= 0 || origem === 'mogo-rel82'

        if (isCrm) {
          crmRecords.push(f)
          if (!crmPorNomeNorm[nn]) crmPorNomeNorm[nn] = []
          crmPorNomeNorm[nn].push(f)
        } else if (origem === 'vendas-consolidar') {
          ponteRecords.push(f)
        }
      }

      console.log(
        'Migration 0246: Total fornecedores:',
        todosFornecedores.length,
        'CRM:',
        crmRecords.length,
        'Ponte:',
        ponteRecords.length,
      )

      // 2. Coletar todas as grafias a avaliar:
      // - Nomes dos cadastros criados pela ponte (origem_crm 'vendas-consolidar')
      // - Textos do campo cliente nas vendas Assinada/Fiado
      const grafiasParaAvaliar = new Map() // raw -> { fontes: [...], filial: string }

      for (let i = 0; i < ponteRecords.length; i++) {
        const p = ponteRecords[i]
        const rawNome = String(p.get('nome') || '').trim()
        if (rawNome) {
          let fil = ''
          const obs = String(p.get('observacao') || '')
          if (obs.indexOf('vendas:') >= 0) {
            fil = obs.split('vendas:')[1].trim()
          }
          if (!grafiasParaAvaliar.has(rawNome)) {
            grafiasParaAvaliar.set(rawNome, {
              fontes: ['cadastro-ponte'],
              filial: fil,
              recordPonte: p,
            })
          } else {
            grafiasParaAvaliar.get(rawNome).recordPonte = p
          }
        }
      }

      // Buscar vendas assinada
      try {
        const vendasAssinada = app.findRecordsByFilter(
          'vendas',
          'modalidade ~ "Assinada" || modalidade ~ "fiad"',
          '',
          10000,
          0,
        )
        for (let j = 0; j < vendasAssinada.length; j++) {
          const v = vendasAssinada[j]
          const cl = String(v.get('cliente') || '').trim()
          if (cl) {
            const fil = String(v.get('filial') || '').trim()
            if (!grafiasParaAvaliar.has(cl)) {
              grafiasParaAvaliar.set(cl, { fontes: ['venda-assinada'], filial: fil })
            } else {
              const entry = grafiasParaAvaliar.get(cl)
              if (entry.fontes.indexOf('venda-assinada') === -1) {
                entry.fontes.push('venda-assinada')
              }
              if (!entry.filial && fil) entry.filial = fil
            }
          }
        }
      } catch (errVendas) {
        console.log('Migration 0246: aviso ao buscar vendas:', errVendas)
      }

      console.log('Migration 0246: Total de grafias para avaliar:', grafiasParaAvaliar.size)

      let aliasesCriados = 0
      let duplicatasIdentificadas = []
      let remapeamentosLancamentos = 0
      let ambiguos = []

      // 3. Avaliar cada grafia
      const remapeamentosPonteParaCan = {} // ponteId -> crmRecord.id

      for (const [raw, meta] of grafiasParaAvaliar.entries()) {
        const nnRaw = normalizaNome(raw)
        const nnLimpo = normalizaSemParenteses(raw)
        if (!nnRaw && !nnLimpo) continue

        // Se nnRaw já for idêntico a um CRM exato, não é variação gráfica precisando de alias
        // (a menos que seja ponte duplicado)
        let candidatosCrm = []

        // Testar match no CRM:
        // 1) por nnLimpo (removendo sufixo parentético como (Func), (Funci), etc.)
        if (nnLimpo && crmPorNomeNorm[nnLimpo]) {
          candidatosCrm = crmPorNomeNorm[nnLimpo]
        }

        // 2) se não achou por nnLimpo, tentar nnRaw
        if (candidatosCrm.length === 0 && nnRaw && crmPorNomeNorm[nnRaw]) {
          candidatosCrm = crmPorNomeNorm[nnRaw]
        }

        // 3) Se ainda não achou no CRM, buscar se casa com apenas 1 cliente canônico geral
        if (candidatosCrm.length === 0 && nnLimpo && todosPorNomeNorm[nnLimpo]) {
          const clis = todosPorNomeNorm[nnLimpo].filter(
            (c) => c.get('isCliente') === true || c.get('tipo_favorecido') === 'Cliente',
          )
          // Se tiver um CRM entre eles, usa; senão se tiver exatamente 1 cliente que não seja da ponte
          const crmSub = clis.filter((c) => String(c.get('origem_crm') || '').indexOf('mogo') >= 0)
          if (crmSub.length === 1) {
            candidatosCrm = crmSub
          } else if (
            clis.length === 1 &&
            String(clis[0].get('origem_crm') || '') !== 'vendas-consolidar'
          ) {
            candidatosCrm = clis
          }
        }

        // Se for inequívoco (exatamente 1 cadastro canônico encontrado)
        if (candidatosCrm.length === 1) {
          const canRec = candidatosCrm[0]
          const canId = canRec.id
          const canNome = String(canRec.get('nome') || '')

          // Criar alias se o alias_norm for diferente do nome_norm do canônico ou se tiver grafia variante
          const canNn = String(canRec.get('nome_norm') || '').trim()
          const precisaAlias = nnRaw !== canNn || raw !== canNome

          if (precisaAlias) {
            // Verificar se alias já existe
            const jaExiste = app.findRecordsByFilter(
              'clientes_alias',
              'alias_norm = {:an} && favorecido = {:fav}',
              '',
              1,
              0,
              { an: nnRaw, fav: canId },
            )

            if (jaExiste.length === 0) {
              const novoA = new Record(colAlias)
              novoA.set('alias', raw)
              novoA.set('alias_norm', nnRaw)
              novoA.set('favorecido', canId)
              if (meta.filial) novoA.set('filial', meta.filial)
              novoA.set('origem', 'backfill')
              novoA.set('ativo', true)
              app.save(novoA)
              aliasesCriados++
            }
          }

          // Se a grafia vinha de um cadastro duplicado da ponte:
          if (meta.recordPonte && meta.recordPonte.id !== canId) {
            const ponteId = meta.recordPonte.id
            remapeamentosPonteParaCan[ponteId] = canId
            duplicatasIdentificadas.push({
              duplicado_id: ponteId,
              duplicado_nome: raw,
              canonico_id: canId,
              canonico_nome: canNome,
            })
          }
        } else if (candidatosCrm.length > 1) {
          ambiguos.push({
            grafia: raw,
            motivo: 'Mais de um cadastro CRM encontrado (' + candidatosCrm.length + ')',
            candidatos: candidatosCrm.map((c) => ({ id: c.id, nome: String(c.get('nome') || '') })),
          })
        } else {
          // 0 candidatos CRM encontrados
          // Se for cadastro da ponte sem correspondente no CRM
          if (meta.recordPonte) {
            ambiguos.push({
              grafia: raw,
              motivo:
                'Nenhum cadastro CRM correspondente encontrado para este cadastro criado pela ponte',
              ponte_id: meta.recordPonte.id,
            })
          }
        }
      }

      console.log('Migration 0246: Aliases criados:', aliasesCriados)
      console.log('Migration 0246: Duplicatas identificadas:', duplicatasIdentificadas.length)
      console.log('Migration 0246: Ambíguos para revisão:', ambiguos.length)

      // 4. Remapeamento autorizado pela especificação:
      // "EXCETO os lancamentos criados pelo backfill da perna Assinada (v0.0.1100, lotes assinada-vendas-*)
      // que apontam para cadastros duplicados da ponte e cujo canônico CRM é inequívoco — esses podem ser remapeados pela migração."
      const ponteIdsParaRemapear = Object.keys(remapeamentosPonteParaCan)
      if (ponteIdsParaRemapear.length > 0) {
        for (let pIdx = 0; pIdx < ponteIdsParaRemapear.length; pIdx++) {
          const dupId = ponteIdsParaRemapear[pIdx]
          const canId = remapeamentosPonteParaCan[dupId]

          const lancamentosAssinada = app.findRecordsByFilter(
            'lancamentos',
            'lote_id ~ "assinada-vendas-" && favorecido = {:dupId}',
            '',
            1000,
            0,
            { dupId: dupId },
          )

          for (let l = 0; l < lancamentosAssinada.length; l++) {
            const lrec = lancamentosAssinada[l]
            lrec.set('favorecido', canId)
            app.save(lrec)
            remapeamentosLancamentos++
          }

          // Se a duplicata da ponte tiver apontamento inequívoco, também desativar o cadastro da ponte
          // e registrar a unificação na observação
          try {
            const dupRec = app.findRecordById('fornecedores', dupId)
            if (dupRec) {
              dupRec.set('ativo', false)
              const obs = String(dupRec.get('observacao') || '')
              const tag = 'unificado_backfill:' + canId
              if (obs.indexOf('unificado_backfill:') === -1) {
                dupRec.set('observacao', (obs ? obs + ' | ' : '') + tag)
              }
              app.save(dupRec)
            }
          } catch (eDup) {}
        }
      }

      console.log(
        'Migration 0246: Lancamentos de perna assinada remapeados:',
        remapeamentosLancamentos,
      )
    } catch (err) {
      console.log('Migration 0246 erro:', err)
      throw err
    }
  },
  (app) => {
    // down: apaga aliases com origem 'backfill'
    try {
      const aliases = app.findRecordsByFilter('clientes_alias', 'origem = "backfill"', '', 1000, 0)
      for (let i = 0; i < aliases.length; i++) {
        app.delete(aliases[i])
      }
    } catch (e) {
      console.log('Migration 0246 down erro:', e)
    }
  },
)
