/// <reference path="../pb_data/types.d.ts" />

// 0490_seed_hades_pedra_de_entrada.js
//
// A PEDRA DE ENTRADA DO REINO DE HADES — declaração do dono, 11/12/2026.
//
// POR QUE ESTA REGRA EXISTE, e por que ela é a primeira:
// os agentes (e eu, Vivaldi, incluído) voltavam de tempo em tempo ao mesmo
// ponto: "esta tela não tem dado", "este recurso não foi usado", "esta coleção
// está vazia". Isso soa como diagnóstico, mas não é: é a leitura de uma obra em
// andamento como se fosse um produto pronto. O Fábio disse na íntegra:
//
//   "Sou o exército de um homem só. Tenho as rotinas adm-operacionais das duas
//    casas e da BSide que está em construção. Estamos desenvolvendo esse projeto
//    (Frank SIG desde 13/08/26), portanto ele está pré-operacional. A bagunça faz
//    parte da obra. A ausência de material também tem a ver com recursos muito
//    escassos (pessoas, dinheiro e tempo)."
//
// O sistema tem 4 meses de vida e uma pessoa operando. Volume baixo, coleção
// vazia e tela recém-criada são o ESTADO ESPERADO desse estágio — não evidência
// de que a feature é inútil ou de que o desenho está errado. Sem esta regra, o
// agente propõe cortar o que ainda não teve chance de ser usado, e o dono gasta
// o tempo dele defendendo o que já decidiu.
//
// O QUE ELA NÃO AUTORIZA (e é importante que sobreviva à citação acima):
// não é licença para tela mentir. "Tela não tem dado" é estado esperado;
// "tela diz que está tudo vinculado quando existem 0 insumos" é DEFEITO — e
// continua sendo, porque ali o sistema não está vazio, está falso. A distinção
// é entre ausência de dado (legítima) e afirmação falsa sobre o dado (defeito).
//
// IDEMPOTENTE por (modulo + titulo). Down remove só o que esta migração criou.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[0490]'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')
    }

    const ORIGEM = 'v0.0.2490 — declaração do dono 11/12/2026 (pedra de entrada)'

    const REGRAS = [
      {
        modulo: 'Governanca',
        titulo: 'Pedra de entrada: o SIG é obra em andamento tocada por uma pessoa',
        regra:
          'DADO qualquer análise, revisão, auditoria ou proposta sobre o SIGGSD, QUANDO se avalia se uma tela, coleção, recurso ou módulo "está sendo usado" ou "tem dado", ENTÃO levar em conta que: (a) ' +
          'o projeto nasceu em 13/08/2026 e é PRÉ-OPERACIONAL — quatro meses de vida, não quatro anos; (b) o dono é um exército de um homem só, com as rotinas administrativo-operacionais das duas casas (Santo Disco e Spazio) mais a BSide em construção; (c) a ausência de material e de dado tem origem em recursos escassos — pessoas, dinheiro e tempo —, não em desenho errado; (d) a bagunça faz parte da obra e é esperada neste estágio. ' +
          'Fica PROIBIDO usar volume baixo, coleção vazia, tela sem uso ou ausência de autoria como argumento para: cortar item de menu, remover tela, declarar feature inútil, propor reduzir escopo ou pedir que o dono justifique uma decisão já tomada. ' +
          'Fica TAMBÉM proibido repetir essa conversa: o dono já a encerrou explicitamente duas vezes, e cada repetição custa tempo dele. ' +
          'LIMITE QUE SOBREVIVE: ausência de dado é estado esperado e legítimo; afirmação FALSA sobre o dado continua sendo defeito — tela que mostra check verde de "tudo vinculado" com zero itens, total preenchido com lista vazia, ou estado vazio sem motivo e próximo passo. Ali o sistema não está vazio, está mentindo, e isso se corrige.',
      },
      {
        modulo: 'Governanca',
        titulo: 'Revisão de tela julga o desenho, nunca o volume do dado',
        regra:
          'DADO uma revisão de tela, componente ou fluxo do SIGGSD, QUANDO se emite veredito, ENTÃO o veredito se apoia em: aderência às leis do Design System no Hades, existência dos cinco estados (carregando, vazio com motivo e próximo passo, erro com o que fazer, sem permissão, com dados), legibilidade do número (moeda, alinhamento, período e fonte), acessibilidade, e coerência com o vocabulário do restaurante. ' +
          'NÃO são evidência válida para veredito: quantos registros a tela tem, há quanto tempo ninguém a abre, se o usuário Roberta já usou, se a coleção está vazia. ' +
          'DADO que a tela tem pouca ou nenhuma informação real, QUANDO se avalia o estado vazio, ENTÃO o critério é o TEXTO: ele explica por que está vazio e qual é o próximo passo? Se explica, o estado é correto e a tela está aprovada. ' +
          'A régua é o que o dono vê na tela quando estiver certo — nunca o que o banco tem hoje.',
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
        modulo: 'Governanca',
        titulo: 'Pedra de entrada: o SIG é obra em andamento tocada por uma pessoa',
      },
      {
        modulo: 'Governanca',
        titulo: 'Revisão de tela julga o desenho, nunca o volume do dado',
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
