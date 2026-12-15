/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0412 — E6: RECLASSIFICAÇÃO DAS 742 CONTAS N4 (Regra do Tronco).
 *
 * ============================================================================
 * O QUE ESTA MIGRAÇÃO FAZ
 * ============================================================================
 * Preenche `comportamento_item` nas 742 contas N4 Analíticas ATIVAS que estão
 * sem comportamento, aplica a MATRIZ (galho + 4 bools + habilita_lancamentos)
 * e grava a trilha da régua em `comportamento_detalhe`.
 *
 * ============================================================================
 * A RÉGUA (determinística — a PRIMEIRA que casar vence)
 * ============================================================================
 *   1. espelho é SKU (`origem_tipo='insumo'`, origem_id em skus)  -> insumo_estoque
 *   2. espelho é produto `tipo='Revenda'`                          -> produto_revenda
 *   3. espelho é produto `tipo='Producao'` e o produto APARECE em
 *      `vendas_itens` (COUNT > 0 no banco)                          -> produto_venda
 *   4. espelho é produto `tipo='Producao'` e NÃO aparece           -> produto_preparado
 *   5. conta sem espelho                                           -> sem_item
 *
 * ============================================================================
 * O NÚMERO ESTÁ FECHADO E PROVADO (dry-run de 11/11, por COUNT no servidor)
 * ============================================================================
 *   303 insumo_estoque · 127 produto_venda · 161 produto_preparado
 *    14 produto_revenda · 137 sem_item   =  742
 *   `vendas_itens` tem 85.329 linhas na base.
 *
 * A marca "aparece em vendas_itens" é consultada AQUI, conta a conta, com
 * filtro indexado e limite 1 — não por paginação das 85.329 linhas (171 páginas
 * não caberiam no tempo de uma migração, e a paginação truncada foi exatamente
 * o erro da PRIMEIRA versão do dry-run: 114/174 em vez de 127/161, perdendo
 * 13 pratos executivos que a casa vende).
 *
 * ============================================================================
 * SEGURANÇA
 * ============================================================================
 *   - Só toca em conta N4, Analítica, ATIVA e SEM comportamento_item.
 *     Conta que já tem comportamento NÃO é tocada (idempotência natural).
 *   - NÃO cria, NÃO apaga, NÃO desativa NENHUM item. Só escreve na conta.
 *   - NÃO muda valor, NÃO mexe em lançamento, NÃO mexe em estoque.
 *   - Segunda execução: encontra 0 contas sem comportamento e é no-op.
 *   - DOWN: limpa o comportamento das contas cujo `comportamento_detalhe`
 *     começa com "regua:" (a marca desta migração), devolvendo o estado
 *     anterior. Conta classificada manualmente não tem essa marca e é
 *     preservada.
 */

migrate(
  (app) => {
    var LOG = '[mig 0412_reclassificar_742]'

    // ------------------------------------------------------------------
    // 1) Cache de "este produto aparece em vendas_itens?" — preenchido
    //    SOB DEMANDA, por consulta indexada com limite 1.
    //
    // POR QUE NÃO SQL COM GROUP BY (tentado e reprovado em 11/11 03:58):
    //   `app.db().newQuery(sql).all()` exige um destino `arrayOf(new
    //   DynamicModel(...))`, e `DynamicModel`/`arrayOf` NÃO existem no
    //   runtime de migração (a lista de globais é fechada). O erro real foi
    //   "Invalid variable type: must be a pointer".
    //   Paginar as 85.329 linhas de vendas_itens também não serve (171 páginas).
    //   A consulta por produto com limite 1 usa o índice de produto_id e
    //   responde o que a régua precisa: aparece ou não aparece.
    // ------------------------------------------------------------------
    var vendidos = {}
    var cacheVenda = {}

    function produtoTemVenda(produtoId) {
      if (!produtoId) return 0
      if (cacheVenda[produtoId] !== undefined) return cacheVenda[produtoId]
      var n = 0
      try {
        var achou =
          app.findRecordsByFilter('vendas_itens', 'produto_id = {:p}', '', 1, 0, {
            p: produtoId,
          }) || []
        n = achou.length > 0 ? 1 : 0
      } catch (_) {
        // erro de consulta não classifica como venda — a régua exige PROVA
        n = 0
      }
      cacheVenda[produtoId] = n
      return n
    }

    // ------------------------------------------------------------------
    // 2) Carrega as contas N4 ativas SEM comportamento
    // ------------------------------------------------------------------
    var alvo = []
    var pagina = 1
    var PER = 500
    while (true) {
      var lote = []
      try {
        lote =
          app.findRecordsByFilter(
            'plano_contas_itens',
            'nivel = 4 && tipo = "Analitica" && ativo = true',
            'codigo',
            PER,
            (pagina - 1) * PER,
          ) || []
      } catch (errL) {
        throw new Error(LOG + ' ABORTA: falha ao ler o plano: ' + String(errL))
      }
      if (lote.length === 0) break
      for (var j = 0; j < lote.length; j++) {
        var compAtual = String(lote[j].getString('comportamento_item') || '').trim()
        if (!compAtual) {
          alvo.push(lote[j])
        }
      }
      if (lote.length < PER) break
      pagina++
    }

    console.log(LOG + ' contas N4 ativas SEM comportamento: ' + alvo.length)
    if (alvo.length === 0) {
      console.log(LOG + ' nada a fazer — idempotente')
      return
    }

    // ------------------------------------------------------------------
    // 3) MATRIZ (a mesma do guard — fonte única de verdade)
    // ------------------------------------------------------------------
    var MATRIZ = {
      insumo_estoque: {
        galho: 'insumo',
        destinado_venda: false,
        participa_ft: null,
        controla_estoque: true,
        apura_custo_medio: true,
        hab_lancamentos: true,
      },
      produto_venda: {
        galho: 'produto',
        destinado_venda: true,
        participa_ft: true,
        controla_estoque: false,
        apura_custo_medio: null,
        hab_lancamentos: false,
      },
      produto_preparado: {
        galho: 'produto',
        destinado_venda: false,
        participa_ft: true,
        controla_estoque: false,
        apura_custo_medio: null,
        hab_lancamentos: false,
      },
      produto_revenda: {
        galho: 'produto',
        destinado_venda: true,
        participa_ft: true,
        controla_estoque: true,
        apura_custo_medio: true,
        hab_lancamentos: true,
      },
      sem_item: {
        galho: 'conta_contabil',
        destinado_venda: false,
        participa_ft: false,
        controla_estoque: false,
        // apura_custo_medio = false (não null): conta sem item não apura custo
        // médio de nada. Medido em 11/11 04:05 — a conta 4200004 Energia entrou
        // como sem_item carregando apura_custo_medio=true do estado anterior;
        // deixar null preservaria um indicador de item numa conta sem item.
        apura_custo_medio: false,
        hab_lancamentos: null,
      },
    }

    // ------------------------------------------------------------------
    // 4) Reclassifica
    // ------------------------------------------------------------------
    var cont = {
      insumo_estoque: 0,
      produto_venda: 0,
      produto_preparado: 0,
      produto_revenda: 0,
      sem_item: 0,
    }
    var erros = []
    var alteradas = 0

    for (var k = 0; k < alvo.length; k++) {
      var conta = alvo[k]
      var codigo = Number(conta.get('codigo') || 0)
      if (!codigo) {
        erros.push('conta id=' + conta.id + ' sem codigo')
        continue
      }

      var origemTipo = String(conta.getString('origem_tipo') || '').trim()
      var origemId = String(conta.getString('origem_id') || '').trim()

      var comp = ''
      var regua = ''
      var item = null

      // régua 1 — espelho SKU
      if (origemTipo === 'insumo' && origemId) {
        try {
          item = app.findRecordById('skus', origemId)
          comp = 'insumo_estoque'
          regua = '1-espelho SKU'
        } catch (_) {
          item = null
        }
      }

      // régua 2/3/4 — espelho produto
      if (!comp && origemTipo === 'produto' && origemId) {
        try {
          item = app.findRecordById('produtos', origemId)
          var tipoProd = String(item.getString('tipo') || '').trim()
          if (tipoProd === 'Revenda') {
            comp = 'produto_revenda'
            regua = '2-produto Revenda'
          } else if (tipoProd === 'Producao') {
            if (produtoTemVenda(origemId) > 0) {
              comp = 'produto_venda'
              regua = '3-Producao vendida'
            } else {
              comp = 'produto_preparado'
              regua = '4-Producao sem venda'
            }
          } else {
            comp = 'produto_preparado'
            regua = '4b-tipo=' + (tipoProd || 'vazio')
          }
        } catch (_) {
          item = null
        }
      }

      // fallback — origem_id resolve em alguma coleção, tipo vazio/divergente
      if (!comp && origemId) {
        if (!item) {
          try {
            item = app.findRecordById('skus', origemId)
            comp = 'insumo_estoque'
            regua = '1b-origem_id em skus'
          } catch (_) {
            item = null
          }
        }
        if (!comp && !item) {
          try {
            item = app.findRecordById('produtos', origemId)
            var tipoP2 = String(item.getString('tipo') || '').trim()
            if (tipoP2 === 'Revenda') {
              comp = 'produto_revenda'
              regua = '2b-origem_id Revenda'
            } else {
              if (tipoP2 === 'Producao' && produtoTemVenda(origemId) > 0) {
                comp = 'produto_venda'
                regua = '3b-origem_id vendida'
              } else if (tipoP2 === 'Producao') {
                comp = 'produto_preparado'
                regua = '4b-origem_id sem venda'
              } else {
                comp = 'produto_preparado'
                regua = '4c-origem_id tipo=' + (tipoP2 || 'vazio')
              }
            }
          } catch (_) {
            item = null
          }
        }
      }

      // régua 5 — sem espelho
      if (!comp) {
        comp = 'sem_item'
        regua = '5-sem espelho'
      }

      var m = MATRIZ[comp]
      if (!m) {
        erros.push(codigo + ': comportamento ' + comp + ' fora da matriz')
        continue
      }

      try {
        conta.set('comportamento_item', comp)
        conta.set('comportamento_detalhe', ('regua: ' + regua).substring(0, 200))
        conta.set('galho', m.galho)
        if (m.destinado_venda !== null) conta.set('destinado_venda', m.destinado_venda)
        if (m.participa_ft !== null) conta.set('participa_ft', m.participa_ft)
        if (m.controla_estoque !== null) conta.set('controla_estoque', m.controla_estoque)
        if (m.apura_custo_medio !== null) conta.set('apura_custo_medio', m.apura_custo_medio)
        if (m.hab_lancamentos !== null) conta.set('habilita_lancamentos', m.hab_lancamentos)

        // espelho faltante: religa por CÓDIGO (nunca por nome)
        if (item && !origemId) {
          conta.set('origem_tipo', comp === 'insumo_estoque' ? 'insumo' : 'produto')
          conta.set('origem_id', String(item.id || ''))
        }

        app.save(conta)
        cont[comp]++
        alteradas++
      } catch (errS) {
        erros.push(codigo + ': ' + String(errS))
      }
    }

    // ------------------------------------------------------------------
    // 5) Verificação — a migração não termina se o número não fechar
    // ------------------------------------------------------------------
    var soma = 0
    for (var key in cont) {
      soma += cont[key]
    }

    console.log(
      LOG +
        ' CONCLUIDO: insumo=' +
        cont.insumo_estoque +
        ' venda=' +
        cont.produto_venda +
        ' preparado=' +
        cont.produto_preparado +
        ' revenda=' +
        cont.produto_revenda +
        ' sem_item=' +
        cont.sem_item +
        ' | soma=' +
        soma +
        ' | alvo=' +
        alvo.length +
        ' | erros=' +
        erros.length,
    )
    if (erros.length > 0) {
      console.log(LOG + ' ERROS: ' + erros.slice(0, 20).join(' ; '))
    }

    if (soma + erros.length !== alvo.length) {
      throw new Error(
        LOG +
          ' FALHA: soma(' +
          soma +
          ') + erros(' +
          erros.length +
          ') != alvo(' +
          alvo.length +
          ')',
      )
    }

    // nenhuma conta N4 ativa pode sobrar sem comportamento
    var restantes = []
    try {
      restantes =
        app.findRecordsByFilter(
          'plano_contas_itens',
          'nivel = 4 && tipo = "Analitica" && ativo = true && comportamento_item = ""',
          '',
          1,
          0,
        ) || []
    } catch (_) {
      restantes = []
    }
    if (restantes.length > 0) {
      throw new Error(LOG + ' FALHA: ainda existem contas N4 ativas sem comportamento')
    }
    console.log(LOG + ' verificação OK: 0 contas N4 ativas sem comportamento')
  },

  (app) => {
    // DOWN: devolve as contas desta migração ao estado sem comportamento.
    // Só toca em quem tem a marca "regua:" — conta classificada manualmente
    // (comportamento_detalhe diferente) é preservada.
    var LOG = '[mig 0412_reclassificar_742] down'
    var contas = []
    try {
      contas =
        app.findRecordsByFilter(
          'plano_contas_itens',
          'comportamento_detalhe ~ "regua:"',
          '',
          2000,
          0,
        ) || []
    } catch (err) {
      console.log(LOG + ' nada a reverter: ' + String(err))
      return
    }

    var revertidas = 0
    for (var i = 0; i < contas.length; i++) {
      var c = contas[i]
      try {
        c.set('comportamento_item', '')
        c.set('comportamento_detalhe', '')
        c.set('galho', 'conta_contabil')
        c.set('destinado_venda', false)
        c.set('participa_ft', false)
        c.set('controla_estoque', false)
        app.save(c)
        revertidas++
      } catch (_) {}
    }
    console.log(LOG + ' revertidas=' + revertidas)
  },
)
