/// <reference path="../pb_data/types.d.ts" />

// 1733000031_contagem_filial_por_id.js
//
// FASE 2 da frente Lista de Compras (14/12/2026) — a contagem passa a conhecer a filial
// PELO ID do cadastro Filiais.
//
// 1. filiais.sem_estoque_proprio (bool, default false): a filial que só faz gestão
//    administrativa e não tem estoque. Default false de propósito: filial nova nasce
//    COM estoque; a exceção é que precisa ser marcada. Marca a Matriz GSD (por id).
// 2. filiais.unidade_legado (select Santo Disco | Spazio | BSide): ponte, gravada no
//    próprio registro da filial (CADASTROS FIRST, item 6), entre o campo legado de
//    texto contagens.unidade e o id da filial. Preenchida por id. Nenhuma rotina
//    compara nome de filial: quem precisa traduzir o rótulo legado lê ESTE campo.
// 3. contagens.filial (relação para filiais): a filial da contagem, por id.
//    Backfill: pelo template (templates.filialId); sem template, pela ponte do item 2.
// 4. movimentacoes_estoque.quantidade deixa de ser obrigatória: o inventário ancora
//    TODO item contado, inclusive os sem divergência, e o PocketBase recusa 0 em
//    número obrigatório. A âncora de divergência zero tem quantidade 0.
// 5. CERBERO RULES SYNC: as regras de 1733000030 marcadas "Implantação: fase 2"
//    passam a descrever o comportamento vigente.
//
// IDs das filiais conferidos em produção em 14/12/2026 (rota /estoque/saldos-filial).
// Reversível: o down remove os campos e devolve os textos das regras.

migrate(
  (app) => {
    const LOG = '[1733000031]'
    const ID_MATRIZ = 'elhm9to6lwoi7ch'
    const PONTE = {
      v14tbr3kz57k5xn: 'Santo Disco',
      alx0niqww620p6p: 'Spazio',
      w1n3sddb1npjrwi: 'BSide',
    }

    // ---- 1 e 2: campos em filiais -------------------------------------------
    const filiais = app.findCollectionByNameOrId('filiais')
    if (!filiais.fields.getByName('sem_estoque_proprio')) {
      filiais.fields.add(new BoolField({ name: 'sem_estoque_proprio' }))
    }
    if (!filiais.fields.getByName('unidade_legado')) {
      filiais.fields.add(
        new SelectField({
          name: 'unidade_legado',
          maxSelect: 1,
          values: ['Santo Disco', 'Spazio', 'BSide'],
        }),
      )
    }
    app.save(filiais)

    // Confere os ids antes de escrever: se algum não existir, aborta inteira.
    const idsEsperados = Object.keys(PONTE).concat([ID_MATRIZ])
    for (let i = 0; i < idsEsperados.length; i++) {
      try {
        app.findRecordById('filiais', idsEsperados[i])
      } catch (_) {
        throw new Error(LOG + ' Abortado: filial ' + idsEsperados[i] + ' não existe.')
      }
    }

    const matriz = app.findRecordById('filiais', ID_MATRIZ)
    matriz.set('sem_estoque_proprio', true)
    app.save(matriz)

    for (const fid in PONTE) {
      const f = app.findRecordById('filiais', fid)
      f.set('unidade_legado', PONTE[fid])
      f.set('sem_estoque_proprio', false)
      app.save(f)
    }

    // ---- 3: contagens.filial + backfill -------------------------------------
    const contagens = app.findCollectionByNameOrId('contagens')
    if (!contagens.fields.getByName('filial')) {
      contagens.fields.add(
        new RelationField({
          name: 'filial',
          collectionId: filiais.id,
          maxSelect: 1,
          required: false,
          cascadeDelete: false,
        }),
      )
      app.save(contagens)
    }
    const contagensComCampo = app.findCollectionByNameOrId('contagens')
    contagensComCampo.addIndex('idx_contagens_filial', false, 'filial', '')
    app.save(contagensComCampo)

    const unidadeParaFilial = {}
    for (const fid in PONTE) unidadeParaFilial[PONTE[fid]] = fid

    const todas = app.findRecordsByFilter('contagens', 'id != ""', 'created', 0, 0)
    let porTemplate = 0
    let porPonte = 0
    let jaTinham = 0
    let semFilial = 0
    for (let i = 0; i < todas.length; i++) {
      const c = todas[i]
      if (c.getString('filial')) {
        jaTinham++
        continue
      }
      let fid = ''
      const tid = c.getString('templateId')
      if (tid) {
        try {
          fid = app.findRecordById('templates', tid).getString('filialId')
        } catch (_) {
          fid = ''
        }
        if (fid) porTemplate++
      }
      if (!fid) {
        fid = unidadeParaFilial[c.getString('unidade')] || ''
        if (fid) porPonte++
      }
      if (!fid) {
        semFilial++
        console.log(LOG + ' contagem sem filial resolvível: ' + c.id)
        continue
      }
      c.set('filial', fid)
      app.save(c)
    }

    // ---- 4: quantidade não obrigatória --------------------------------------
    const movs = app.findCollectionByNameOrId('movimentacoes_estoque')
    const qf = movs.fields.getByName('quantidade')
    if (qf && qf.required) {
      qf.required = false
      app.save(movs)
    }

    // ---- 5: regras Hades -----------------------------------------------------
    const ORIGEM = 'decisão do dono 14/12/2026 — frente Lista de Compras, fase 2'
    const TEXTOS = [
      {
        modulo: 'Estoque',
        titulo: 'Inventário é o único movimento arbitrado, e só a contagem Mensal o gera',
        regra:
          'DADO uma contagem de estoque, QUANDO ela é CONFERIDA pelo gestor, ENTÃO só a contagem do tipo Mensal (Inventário) gera movimento: um ajuste de origem inventario para CADA item contado — inclusive os sem divergência, que ancoram com quantidade 0 —, gravado na filial da contagem (contagens.filial, pelo id), na data da contagem, com saldo_resultante = quantidade física convertida para a unidade de consumo; ' +
          'a contagem Semanal NÃO gera movimento e NÃO altera saldo; ' +
          'nenhuma rotina escreve estoque_atual a partir de uma contagem (contagens_finalize só fecha a contagem); ' +
          'contagem sem filial por id não gera movimento e é registrada em log como erro — não existe filial padrão nem "primeira filial ativa"; ' +
          'filial com sem_estoque_proprio = true (Matriz GSD) não abre contagem. ' +
          'Vigente desde a fase 2 da frente Lista de Compras (14/12/2026).',
      },
      {
        modulo: 'Estoque',
        titulo: 'Contagem Semanal não movimenta estoque',
        regra:
          'DADO uma contagem Semanal, QUANDO ela é finalizada ou conferida, ENTÃO ela registra a leitura física por item e o estoque_sistema da abertura (saldo DA FILIAL derivado do filme, com a régua do corte), alimenta a Lista de Compras — e NÃO cria movimento nem altera saldo. ' +
          'A divergência semanal é indicador de perda e de qualidade de cadastro (ficha técnica, unidade, fator), nunca correção automática. ' +
          'Vigente desde a fase 2 da frente Lista de Compras (14/12/2026).',
      },
      {
        modulo: 'Estoque',
        titulo: 'Contagem nasce com a filial por id e o saldo da filial',
        regra:
          'DADO a abertura de uma contagem (POST /backend/v1/contagens/init), QUANDO a filial é definida, ENTÃO ela vem do template (templates.filialId) ou do filialId enviado — nunca do nome; se vierem os dois e forem diferentes, a abertura é recusada; ' +
          'o campo legado contagens.unidade é preenchido a partir de filiais.unidade_legado, a ponte gravada no cadastro da filial; ' +
          'filial com sem_estoque_proprio = true é recusada; ' +
          'estoque_sistema de cada item = saldo da filial derivado do filme na data da contagem (mesma régua da rota /estoque/saldos-filial), nunca o estoque_atual global, que soma filiais. ' +
          'Sem template, entram os SKUs ativos com conta_estoque cujo destino contém o id da filial ou o curinga TODAS/AMBAS.',
      },
    ]
    let criadas = 0
    let atualizadas = 0
    const regrasCol = app.findCollectionByNameOrId('regras_negocio')
    for (let i = 0; i < TEXTOS.length; i++) {
      const t = TEXTOS[i]
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
          m: t.modulo,
          t: t.titulo,
        })
      } catch (_) {
        rec = null
      }
      if (!rec) {
        rec = new Record(regrasCol)
        rec.set('modulo', t.modulo)
        rec.set('titulo', t.titulo)
        rec.set('filial', '')
        criadas++
      } else {
        atualizadas++
      }
      rec.set('regra', t.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      app.save(rec)
    }

    console.log(
      LOG +
        ' contagens=' +
        todas.length +
        ' | por_template=' +
        porTemplate +
        ' | por_ponte=' +
        porPonte +
        ' | ja_tinham=' +
        jaTinham +
        ' | sem_filial=' +
        semFilial +
        ' | regras criadas=' +
        criadas +
        ' atualizadas=' +
        atualizadas,
    )
  },
  (app) => {
    const contagens = app.findCollectionByNameOrId('contagens')
    try {
      contagens.removeIndex('idx_contagens_filial')
    } catch (_) {}
    contagens.fields.removeByName('filial')
    app.save(contagens)

    const filiais = app.findCollectionByNameOrId('filiais')
    filiais.fields.removeByName('sem_estoque_proprio')
    filiais.fields.removeByName('unidade_legado')
    app.save(filiais)

    const movs = app.findCollectionByNameOrId('movimentacoes_estoque')
    const qf = movs.fields.getByName('quantidade')
    if (qf) {
      qf.required = true
      app.save(movs)
    }

    try {
      const nova = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Estoque',
        t: 'Contagem nasce com a filial por id e o saldo da filial',
      })
      if (nova) app.delete(nova)
    } catch (_) {}

    const ANTIGOS = [
      {
        t: 'Inventário é o único movimento arbitrado, e só a contagem Mensal o gera',
        r:
          'DADO uma contagem de estoque, QUANDO ela é concluída, ENTÃO só a contagem do tipo Mensal (Inventário) gera movimento, e esse movimento é um ajuste de origem inventario por item contado, gravado na filial da contagem (pelo id), com saldo_resultante = quantidade física; ' +
          'a contagem Semanal NÃO gera movimento e NÃO altera saldo; ' +
          'nenhuma rotina escreve estoque_atual diretamente a partir de uma contagem; ' +
          'contagem sem filial identificada por id é recusada — não existe filial padrão nem "primeira filial ativa". ' +
          'Implantação: fase 2 da frente Lista de Compras (hoje contagens_finalize ainda escreve estoque_atual e contagens_ajuste_estoque ainda dispara na Semanal).',
      },
      {
        t: 'Contagem Semanal não movimenta estoque',
        r:
          'DADO uma contagem Semanal, QUANDO ela é finalizada ou conferida, ENTÃO ela registra a leitura física por item e a divergência contra o saldo teórico da filial, e alimenta a Lista de Compras — e NÃO cria movimento nem altera saldo. ' +
          'A divergência semanal é indicador de perda e de qualidade de cadastro (ficha técnica, unidade, fator), nunca correção automática. ' +
          'Implantação: fase 2 da frente Lista de Compras.',
      },
    ]
    for (let i = 0; i < ANTIGOS.length; i++) {
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          {
            m: 'Estoque',
            t: ANTIGOS[i].t,
          },
        )
        if (rec) {
          rec.set('regra', ANTIGOS[i].r)
          rec.set('origem', 'decisão do dono 14/12/2026 — frente Lista de Compras, fase 1')
          app.save(rec)
        }
      } catch (_) {}
    }
  },
)
