/// <reference path="../pb_data/types.d.ts" />

// 0491_seed_hades_desktop_98_e_as_tres_telas_de_campo.js
//
// Declaração do dono, 11/12/2026:
//   "O uso do sistema é 98% desktop. As únicas funcionalidades previstas para uso
//    em tablet é Contagem de Estoque, Check-in/Checkout de Freelancers e acesso de
//    funcionários a extrato de pagamentos (celular)."
//
// POR QUE ISTO PRECISA SER LEI, e não anotação:
// a lei 2 do módulo Design System (v0.0.2096) já diz "44px é medida de toque de
// celular e estas telas são desktop", mas ela só diz o que NÃO usar. Sem a lista
// do outro lado, quem constrói a Contagem de Estoque no celular — que é uma tela
// usada em pé, na cozinha, com a mão ocupada — lê "estas telas são desktop" e
// aplica 32px de altura em alvo de toque, que é o erro inverso e igualmente caro.
// A regra genérica sem exceção nomeada vira armadilha nas duas direções.
//
// O número 98% não é enfeite: ele justifica a prioridade. Investir em ergonomia
// de toque fora das três telas é esforço que não devolve nada; investir dentro
// delas é o que faz a contagem terminar no celular em vez de virar caderno.
//
// IDEMPOTENTE por (modulo + titulo). Down remove só o que esta migração criou.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[0491]'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')
    }

    const ORIGEM = 'v0.0.2491 — declaração do dono 11/12/2026'

    const REGRAS = [
      {
        modulo: 'Design System',
        titulo: 'O uso é 98% desktop — e só três funcionalidades são de campo',
        regra:
          'DADO o desenho de qualquer tela do SIGGSD, QUANDO se decide ergonomia, densidade e tamanho de alvo de toque, ENTÃO a premissa é DESKTOP: cerca de 98% do uso acontece em computador, com mouse e teclado. ' +
          'As ÚNICAS funcionalidades previstas para uso fora do desktop são três, e só elas: ' +
          '(a) CONTAGEM DE ESTOQUE — tablet ou celular, na cozinha ou no estoque; ' +
          '(b) CHECK-IN / CHECK-OUT DE FREELANCERS — tablet, na entrada; ' +
          '(c) EXTRATO DE PAGAMENTOS DO FUNCIONÁRIO — celular. ' +
          'DADO uma tela dessas três, ENTÃO ela é desenhada para uso em pé: alvo de toque de no mínimo 44px de altura, uma ação principal por tela, sem hover como única pista de interação, sem tabela larga que exija rolagem horizontal, e funcionando com uma mão. ' +
          'DADO qualquer OUTRA tela, ENTÃO prevalece a lei de controles em 32px com canto reto e texto denso (v0.0.2096): não se aplica 44px por precaução, porque alvo grande em tela de desktop só reduz informação visível sem ganhar acerto de clique. ' +
          'Fica proibido tratar "mobile" como requisito transversal do sistema: o SIG é um sistema de gestão de desktop com três pontos de campo. Layout que sacrifica densidade das telas de escritório para caber no celular está resolvendo um problema que não existe.',
      },
      {
        modulo: 'Design System',
        titulo:
          'As três telas de campo têm regra própria de toque e não herdam a densidade do desktop',
        regra:
          'DADO a Contagem de Estoque, o Check-in/Check-out de Freelancers e o Extrato de Pagamentos do Funcionário, QUANDO se revisa a tela, ENTÃO o veredito usa a régua de campo, não a de escritório: (a) cada alvo de toque mede no mínimo 44px na menor dimensão, e o espaço entre alvos vizinhos impede toque acidental; (b) existe UMA ação principal óbvia por tela, e as ações destrutivas ficam fora do caminho do polegar; (c) o estado de cada elemento é legível ao sol e sem hover — nada depende de passar o mouse; (d) a tela funciona em pé, com uma mão, sem zoom e sem rolagem horizontal; (e) o número que importa (quantidade contada, hora do check-in, valor a receber) é grande o bastante para ser lido de relance e digitado com luva ou mão suja. ' +
          'Nestas três telas a densidade do Grafite CEDE lugar ao alcance: linha de tabela de 32px não se aplica a uma lista que se toca com o dedo. Fora delas, cede o contrário: 44px não se aplica. ' +
          'Consequência prática: as três telas podem ter componentes e medidas próprios, e isso NÃO é violação do Design System — é a exceção declarada pelo dono. Tela de escritório que copiar a medida da tela de campo, ou o inverso, é defeito nos dois sentidos.',
      },
    ]

    const antes = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    let criadas = 0
    let jaExistiam = 0

    for (let i = 0; i < REGRAS.length; i++) {
      const r = REGRAS[i]
      let existentes = null
      try {
        existentes = app.findRecordsByFilter(COL, 'modulo = {:m} && titulo = {:t}', '', 1, 0, {
          m: r.modulo,
          t: r.titulo,
        })
      } catch (_) {
        existentes = null
      }
      if (existentes && existentes.length > 0) {
        jaExistiam++
        continue
      }
      const rec = new Record(col)
      rec.set('modulo', r.modulo)
      rec.set('titulo', r.titulo)
      rec.set('regra', r.regra)
      rec.set('status', 'Ativa')
      rec.set('origem', ORIGEM)
      rec.set('filial', '')
      app.save(rec)
      criadas++
    }

    const depois = app.findRecordsByFilter(COL, 'id != ""', '', 0, 0).length
    console.log(
      LOG +
        ' criadas=' +
        criadas +
        ' | ja_existiam=' +
        jaExistiam +
        ' | total ' +
        antes +
        ' -> ' +
        depois,
    )
    if (depois !== antes + criadas) {
      throw new Error(LOG + ' Contagem não fecha: ' + antes + ' + ' + criadas + ' != ' + depois)
    }
  },
  (app) => {
    const alvos = [
      {
        modulo: 'Design System',
        titulo: 'O uso é 98% desktop — e só três funcionalidades são de campo',
      },
      {
        modulo: 'Design System',
        titulo:
          'As três telas de campo têm regra própria de toque e não herdam a densidade do desktop',
      },
    ]
    for (let i = 0; i < alvos.length; i++) {
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          {
            m: alvos[i].modulo,
            t: alvos[i].titulo,
          },
        )
        if (rec) app.delete(rec)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
