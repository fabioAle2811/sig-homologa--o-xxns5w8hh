// MIGRAÇÃO AUTOMÁTICA DE OCORRÊNCIAS NO ALIAS (Fábio 18/11):
// "Essa função precisa ser automática na criação do alias."
//
// Ao criar um alias de cliente, TODAS as ocorrências existentes da grafia
// migram para o canônico:
//   1. VENDAS (vínculo por TEXTO): cliente = <grafia do alias> → <nome canônico>
//   2. LANÇAMENTOS (relation): favorecido de cadastro homônimo → canônico
//      (+ homônimo inativado com trilha — nunca deletar)
//   3. ALIASES antigos do mesmo texto apontando para outro cadastro → re-target
//
// Padrão da casa: side effects no AFTER (erro aqui NUNCA derruba a criação do
// alias; fica no log [alias_migrar]). Idempotente: venda já migrada tem
// cliente = nome canônico (não casa de novo com a grafia).
//
// IMPORTANTE (JSVM): callbacks rodam em VM pool separado — TODA a lógica é
// INLINE em cada callback (sem funções top-level compartilhadas).
//
// Backfill dos aliases JÁ EXISTENTES: rota POST /backend/v1/clientes-alias/migrar
// (auth de usuário) — body {alias_id?}; sem alias_id processa TODOS os ativos.

onRecordAfterCreateSuccess((e) => {
  try {
    const aliasRec = e.record
    const aliasTexto = String(aliasRec.get('alias') || '').trim()
    const canId = String(aliasRec.get('favorecido') || '').trim()
    const filial = String(aliasRec.get('filial') || '').trim()
    if (!aliasTexto || !canId) return e.next()

    let nomeCanonico = ''
    try {
      nomeCanonico = String($app.findRecordById('fornecedores', canId).get('nome') || '').trim()
    } catch (errC) {
      nomeCanonico = ''
    }
    if (!nomeCanonico || nomeCanonico === aliasTexto) return e.next()

    let vendasMigradas = 0
    let lancamentosRemapeados = 0
    let aliasesRetarget = 0

    // 1) VENDAS: texto exato da grafia → nome canônico
    try {
      let page = 0
      while (true) {
        const filtro = filial ? 'cliente = {:c} && filial = {:fn}' : 'cliente = {:c}'
        const binds = filial ? { c: aliasTexto, fn: filial } : { c: aliasTexto }
        const lote = $app.findRecordsByFilter('vendas', filtro, 'id', 500, page * 500, binds)
        if (!lote || lote.length === 0) break
        for (let i = 0; i < lote.length; i++) {
          const v = lote[i]
          const obs = String(v.get('observacao') || '')
          if (obs.indexOf('alias-migrado:' + aliasRec.id) !== -1) continue
          v.set('cliente', nomeCanonico)
          v.set('observacao', (obs ? obs + ' | ' : '') + 'alias-migrado:' + aliasRec.id)
          $app.save(v)
          vendasMigradas++
        }
        if (lote.length < 500) break
        page++
        if (page > 200) break
      }
    } catch (errV) {
      console.log('[alias_migrar] vendas: ' + String(errV))
    }

    // 2) LANÇAMENTOS: homônimos (mesmo nome_norm) → canônico + inativar homônimo
    try {
      let out = String(aliasTexto || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      if (out) {
        // Homônimos: casar por nome_norm (cadastros novos) E por nome exato
        // normalizado (cadastros ANTIGOS têm nome_norm vazio — caso Luiz
        // Henrique: o homônimo não casava e os lançamentos ficavam órfãos).
        const candidatos = []
        try {
          const porNorm = $app.findRecordsByFilter(
            'fornecedores',
            'nome_norm = {:nn}',
            'id',
            20,
            0,
            { nn: out },
          )
          for (let i = 0; i < porNorm.length; i++) candidatos.push(porNorm[i])
        } catch (eNorm) {}
        const q = out.split(' ').slice(0, 2).join(' ')
        if (q) {
          try {
            const porNome = $app.findRecordsByFilter('fornecedores', 'nome ~ {:q}', 'id', 500, 0, {
              q: q,
            })
            for (let i = 0; i < porNome.length; i++) {
              const c = porNome[i]
              let nnC = String(c.get('nome') || '').normalize('NFKD')
              nnC = nnC.replace(/[\u0300-\u036f]/g, '')
              nnC = nnC
                .toUpperCase()
                .replace(/[^A-Z0-9 ]/g, ' ')
                .replace(/\s+/g, ' ')
                .trim()
              if (nnC === out) candidatos.push(c)
            }
          } catch (eNome) {}
        }
        const vistos = {}
        const homonimos = []
        for (let i = 0; i < candidatos.length; i++) {
          const c = candidatos[i]
          if (vistos[c.id] || c.id === canId) continue
          vistos[c.id] = true
          homonimos.push(c)
        }
        for (let h = 0; h < homonimos.length; h++) {
          const hom = homonimos[h]
          if (hom.id === canId) continue

          // CRM CLIENTES (Fábio, 20/11/2026): o homônimo absorvido carrega dado
          // de CRM (perfil, conta do Plano por modalidade, telefone, e-mail).
          // Antes ele era só inativado e esse dado morria com ele. Agora o que
          // o canônico NÃO tem é herdado antes de inativar — sem sobrescrever
          // nada que o canônico já tenha definido.
          // BLINDAGEM (Fábio, 21/11/2026) — ISOLAMENTO TOTAL DA HERANÇA.
          //
          // Incidente real (Aline Santaela): a herança de CRM lançou
          // `ReferenceError: res is not defined` de dentro do seu próprio catch
          // (v0.0.2175). O erro subiu e ABORTOU o laço de homônimos inteiro:
          //   - 0 lançamentos migrados (o log da criação do alias provou)
          //   - homônimo NÃO inativado
          //   - e a rotina de religação o trouxe de volta: zumbi.
          //
          // A herança é um BÔNUS, nunca um pré-requisito. Obrigatoriamente ela
          // roda num try/catch cujo catch NÃO pode lançar — qualquer erro fica
          // registrado e o fluxo segue para a migração, que é o essencial.
          try {
            // No AFTER-CREATE não existe a variável `canonico` (ela só existe no
            // helper `migrarUm` do router). Carregamos o registro aqui — o
            // ReferenceError anterior abortava o loop inteiro antes do fix de
            // isolamento; agora falha só a herança, mas não deve falhar nunca.
            const canonico = $app.findRecordById('fornecedores', canId)
            let herdou = false
            const camposHerdaveis = [
              'plano_contas_padrao',
              'telefone',
              'email',
              'cnpj',
              'tipo_pessoa',
              'meio_pagamento_padrao',
              'prazo_pagamento',
              'limite_credito',
            ]
            for (let cf = 0; cf < camposHerdaveis.length; cf++) {
              const campo = camposHerdaveis[cf]
              const valorCanonico = String(canonico.get(campo) || '').trim()
              const valorHom = String(hom.get(campo) || '').trim()
              if (!valorCanonico && valorHom) {
                canonico.set(campo, hom.get(campo))
                herdou = true
              }
            }
            // perfil Cliente: se o canônico não é cliente e o homônimo era
            if (hom.get('isCliente') === true && canonico.get('isCliente') !== true) {
              canonico.set('isCliente', true)
              canonico.set('tipo_favorecido', 'Cliente')
              try {
                const perfisCan = canonico.get('perfis')
                const listaPerfis = Array.isArray(perfisCan) ? perfisCan.slice() : []
                if (listaPerfis.indexOf('86le6djs915soox') === -1) {
                  listaPerfis.push('86le6djs915soox')
                  canonico.set('perfis', listaPerfis)
                  canonico.set('perfis_display', 'Cliente')
                }
              } catch (errPerfil) {}
              herdou = true
            }
            if (herdou) {
              const obsCan = String(canonico.get('observacao') || '')
              if (obsCan.indexOf('herdado_de:') === -1) {
                canonico.set('observacao', (obsCan ? obsCan + ' | ' : '') + 'herdado_de:' + hom.id)
              }
              $app.save(canonico)
            }
          } catch (errHerda) {
            // No callback afterCreate não existe o objeto `res` do router —
            // só o do fluxo manual. Logar é o correto aqui.
            // IMPORTANTE: este catch NUNCA pode lançar. Se lançar, aborta a
            // migração de lançamentos logo abaixo — que é o que realmente
            // importa para não deixar o cadastro órfão.
            try {
              console.log('[alias_migrar] herdar de homonimo: ' + String(errHerda))
            } catch (_) {}
          }

          // A MIGRAÇÃO ABAIXO É O ESSENCIAL E NÃO DEPENDE DA HERANÇA ACIMA.
          // Roda sempre, mesmo que a herança tenha falhado por qualquer motivo.
          let page = 0
          while (true) {
            const lans = $app.findRecordsByFilter(
              'lancamentos',
              'favorecido = {:f} && ativo = true',
              'id',
              500,
              page * 500,
              { f: hom.id },
            )
            if (!lans || lans.length === 0) break
            for (let j = 0; j < lans.length; j++) {
              // POR REGISTRO: um lançamento que não salva não pode impedir os
              // outros de migrarem. Antes, um único erro abortava o laço inteiro
              // e o cadastro ficava órfão — exatamente o que gerou o zumbi.
              try {
                lans[j].set('favorecido', canId)
                $app.save(lans[j])
                lancamentosRemapeados++
              } catch (errUmLanc) {
                try {
                  console.log(
                    '[alias_migrar] falha ao migrar lancamento ' +
                      String(lans[j].id) +
                      ': ' +
                      String(errUmLanc),
                  )
                } catch (_) {}
              }
            }
            if (lans.length < 500) break
            page++
            if (page > 200) break
          }
          if (hom.get('ativo') === true) {
            try {
              hom.set('ativo', false)
              const obsH = String(hom.get('observacao') || '')
              if (obsH.indexOf('unificado_em:') === -1) {
                hom.set(
                  'observacao',
                  (obsH ? obsH + ' | ' : '') + 'unificado_em:' + canId + ' (' + nomeCanonico + ')',
                )
              }
              $app.save(hom)
            } catch (errInativa) {
              try {
                console.log(
                  '[alias_migrar] falha ao inativar homonimo ' +
                    String(hom.id) +
                    ': ' +
                    String(errInativa),
                )
              } catch (_) {}
            }
          }
        }
      }
    } catch (errL) {
      console.log('[alias_migrar] lancamentos: ' + String(errL))
    }

    // 3) ALIASES antigos do mesmo texto apontando para outro cadastro
    try {
      const antigos = $app.findRecordsByFilter(
        'clientes_alias',
        'alias = {:a} && favorecido != {:can}',
        'id',
        50,
        0,
        { a: aliasTexto, can: canId },
      )
      for (let k = 0; k < antigos.length; k++) {
        antigos[k].set('favorecido', canId)
        $app.save(antigos[k])
        aliasesRetarget++
      }
    } catch (errA) {
      console.log('[alias_migrar] aliases: ' + String(errA))
    }

    if (vendasMigradas > 0 || lancamentosRemapeados > 0 || aliasesRetarget > 0) {
      console.log(
        '[alias_migrar] "' +
          aliasTexto +
          '" → ' +
          nomeCanonico +
          ': ' +
          vendasMigradas +
          ' venda(s), ' +
          lancamentosRemapeados +
          ' lançamento(s), ' +
          aliasesRetarget +
          ' alias(es)',
      )
    }
  } catch (errM) {
    console.error('[alias_migrar] falha no afterCreate: ' + String(errM))
  }
  return e.next()
}, 'clientes_alias')

routerAdd(
  'POST',
  '/backend/v1/clientes-alias/migrar',
  (e) => {
    if (!e.auth) return e.json(401, { error: 'Não autorizado' })
    function normalizaNomeRouter(s) {
      let out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      return out
    }
    function migrarUm(aliasRec) {
      const aliasTexto = String(aliasRec.get('alias') || '').trim()
      const canId = String(aliasRec.get('favorecido') || '').trim()
      const filial = String(aliasRec.get('filial') || '').trim()
      const res = { vendas: 0, lancamentos: 0, aliases: 0, erros: [] }
      if (!aliasTexto || !canId) {
        res.erros.push('alias sem texto ou canônico')
        return res
      }
      let nomeCanonico = ''
      let canonico = null
      try {
        canonico = $app.findRecordById('fornecedores', canId)
        nomeCanonico = String(canonico.get('nome') || '').trim()
      } catch (errC) {
        res.erros.push('canônico não encontrado')
        return res
      }
      if (!nomeCanonico || nomeCanonico === aliasTexto) return res

      // vendas
      try {
        let page = 0
        while (true) {
          const filtro = filial ? 'cliente = {:c} && filial = {:fn}' : 'cliente = {:c}'
          const binds = filial ? { c: aliasTexto, fn: filial } : { c: aliasTexto }
          const lote = $app.findRecordsByFilter('vendas', filtro, 'id', 500, page * 500, binds)
          if (!lote || lote.length === 0) break
          for (let i = 0; i < lote.length; i++) {
            const v = lote[i]
            const obs = String(v.get('observacao') || '')
            if (obs.indexOf('alias-migrado:' + aliasRec.id) !== -1) continue
            v.set('cliente', nomeCanonico)
            v.set('observacao', (obs ? obs + ' | ' : '') + 'alias-migrado:' + aliasRec.id)
            $app.save(v)
            res.vendas++
          }
          if (lote.length < 500) break
          page++
          if (page > 200) break
        }
      } catch (errV) {
        res.erros.push('vendas: ' + String(errV))
      }

      // lançamentos de homônimos
      try {
        const nn = normalizaNomeRouter(aliasTexto)
        if (nn) {
          // Homônimos: nome_norm (novos) + nome exato normalizado (antigos
          // têm nome_norm vazio). Dedupe por id; canônico excluído.
          const candidatos = []
          try {
            const porNorm = $app.findRecordsByFilter(
              'fornecedores',
              'nome_norm = {:nn}',
              'id',
              20,
              0,
              { nn: nn },
            )
            for (let i = 0; i < porNorm.length; i++) candidatos.push(porNorm[i])
          } catch (eNorm) {}
          const q = nn.split(' ').slice(0, 2).join(' ')
          if (q) {
            try {
              const porNome = $app.findRecordsByFilter(
                'fornecedores',
                'nome ~ {:q}',
                'id',
                500,
                0,
                { q: q },
              )
              for (let i = 0; i < porNome.length; i++) {
                const c = porNome[i]
                let nnC = String(c.get('nome') || '').normalize('NFKD')
                nnC = nnC.replace(/[\u0300-\u036f]/g, '')
                nnC = nnC
                  .toUpperCase()
                  .replace(/[^A-Z0-9 ]/g, ' ')
                  .replace(/\s+/g, ' ')
                  .trim()
                if (nnC === nn) candidatos.push(c)
              }
            } catch (eNome) {}
          }
          const vistos = {}
          const homonimos = []
          for (let i = 0; i < candidatos.length; i++) {
            const c = candidatos[i]
            if (vistos[c.id] || c.id === canId) continue
            vistos[c.id] = true
            homonimos.push(c)
          }
          for (let h = 0; h < homonimos.length; h++) {
            const hom = homonimos[h]
            if (hom.id === canId) continue
            let page = 0
            while (true) {
              const lans = $app.findRecordsByFilter(
                'lancamentos',
                'favorecido = {:f} && ativo = true',
                'id',
                500,
                page * 500,
                { f: hom.id },
              )
              if (!lans || lans.length === 0) break
              for (let j = 0; j < lans.length; j++) {
                lans[j].set('favorecido', canId)
                $app.save(lans[j])
                res.lancamentos++
              }
              if (lans.length < 500) break
              page++
              if (page > 200) break
            }
            if (hom.get('ativo') === true) {
              hom.set('ativo', false)
              const obsH = String(hom.get('observacao') || '')
              if (obsH.indexOf('unificado_em:') === -1) {
                hom.set(
                  'observacao',
                  (obsH ? obsH + ' | ' : '') + 'unificado_em:' + canId + ' (' + nomeCanonico + ')',
                )
              }
              $app.save(hom)
            }
          }
        }
      } catch (errL) {
        res.erros.push('lancamentos: ' + String(errL))
      }

      // aliases antigos do mesmo texto
      try {
        const antigos = $app.findRecordsByFilter(
          'clientes_alias',
          'alias = {:a} && favorecido != {:can}',
          'id',
          50,
          0,
          { a: aliasTexto, can: canId },
        )
        for (let k = 0; k < antigos.length; k++) {
          antigos[k].set('favorecido', canId)
          $app.save(antigos[k])
          res.aliases++
        }
      } catch (errA) {
        res.erros.push('aliases: ' + String(errA))
      }

      console.log(
        '[alias_migrar] "' +
          aliasTexto +
          '" → ' +
          nomeCanonico +
          ': ' +
          res.vendas +
          ' venda(s), ' +
          res.lancamentos +
          ' lançamento(s), ' +
          res.aliases +
          ' alias(es)' +
          (res.erros.length ? ' | ERROS: ' + res.erros.join(' ; ') : ''),
      )
      return res
    }

    const body = e.requestInfo().body || {}
    const aliasId = String(body.alias_id || '').trim()
    const resultados = []
    try {
      if (aliasId) {
        const rec = $app.findRecordById('clientes_alias', aliasId)
        const r = migrarUm(rec)
        resultados.push({
          alias_id: aliasId,
          alias: String(rec.get('alias') || ''),
          vendas: r.vendas,
          lancamentos: r.lancamentos,
          aliases: r.aliases,
          erros: r.erros,
        })
      } else {
        let page = 0
        while (true) {
          const lote = $app.findRecordsByFilter(
            'clientes_alias',
            'ativo = true',
            'created',
            100,
            page * 100,
          )
          if (!lote || lote.length === 0) break
          for (let i = 0; i < lote.length; i++) {
            const r = migrarUm(lote[i])
            resultados.push({
              alias_id: lote[i].id,
              alias: String(lote[i].get('alias') || ''),
              vendas: r.vendas,
              lancamentos: r.lancamentos,
              aliases: r.aliases,
              erros: r.erros,
            })
          }
          if (lote.length < 100) break
          page++
          if (page > 50) break
        }
      }
      const tot = resultados.reduce(
        (acc, r) => ({
          vendas: acc.vendas + (r.vendas || 0),
          lancamentos: acc.lancamentos + (r.lancamentos || 0),
          aliases: acc.aliases + (r.aliases || 0),
        }),
        { vendas: 0, lancamentos: 0, aliases: 0 },
      )
      return e.json(200, { success: true, total: tot, detalhes: resultados })
    } catch (errR) {
      return e.json(500, { error: 'falha na migração: ' + String(errR) })
    }
  },
  $apis.requireAuth(),
)
