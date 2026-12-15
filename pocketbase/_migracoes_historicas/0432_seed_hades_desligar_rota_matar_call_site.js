/// <reference path="../pb_data/types.d.ts" />
/**
 * 0432_seed_hades_desligar_rota_matar_call_site
 *
 * Registra no Reino de Hades a lei que nasceu do caso "Promover a Insumo"
 * (20/11/2026): a rota /backend/v1/promover-conta-insumo estava desligada com
 * 410 desde 11/11 e o BOTAO continuou na tela em 104 contas N4 ativas por
 * nove dias, devolvendo erro a cada clique.
 *
 * O comentario dentro do hook afirmava, com todas as letras:
 *   "Verificado em 11/11: o front NAO chama esta rota em nenhum ponto
 *    (Cadastros.tsx, InsumoEditor.tsx, PlanoContas.tsx, services/*.ts)."
 * Estava errado. A verificacao foi feita ABRINDO arquivos, nao BUSCANDO o
 * nome do endpoint em todo o src/ — e PlanoContas.tsx chamava.
 *
 * A lei tem duas partes:
 *   (1) o PROCESSO: ao desligar uma rota, provar a ausencia de chamadas com
 *       busca no codigo inteiro, nao por leitura de arquivos escolhidos;
 *   (2) o GUARD (Cerbero): toda rota desativada responde num formato que o
 *       front reconhece, e o front trata esse formato derrubando o ponto de
 *       entrada em vez de mostrar toast de erro.
 *
 * Idempotente: busca por modulo+titulo; se existe, NAO toca.
 * Down: remove exatamente o que o up criou (por modulo+titulo).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Governanca',
        titulo: 'Rota desativada mata o ponto de entrada no front',
        regra:
          'DADO que uma rota de backend é desativada (responde 410) porque a operação que ela fazia passou a ser feita por outro caminho, QUANDO se declara a desativação concluída, ENTÃO é obrigatório (a) provar que nenhum ponto do front chama a rota — a prova é uma BUSCA pelo nome do endpoint em todo o src/ e no chunk de produção, NUNCA a leitura de uma lista de arquivos escolhidos a dedo; (b) remover o ponto de entrada na UI (botão, item de menu, atalho) no mesmo trabalho, porque botão que só devolve erro é pior que ausência: ele ocupa espaço, promete uma ação e quebra a confiança no sistema; (c) quando existir substituto, o texto da remoção cita o substituto no código, para quem procurar depois achar o caminho vivo. Fica proibido declarar "verifiquei que o front não chama" sem citar o comando de busca e o seu resultado vazio.',
        status: 'Ativa',
        origem: 'v0.0.2150',
        filial: '',
      },
      {
        modulo: 'Integridade',
        titulo: 'Rota desativada responde 410 com marcador que o front reconhece',
        regra:
          'DADO um endpoint do backend marcado como desativado, QUANDO ele recebe qualquer requisição, ENTÃO responde HTTP 410 com corpo JSON contendo `desativada: true` e uma `message` em português explicando o substituto, sem executar nenhuma escrita (o código antigo fica inalcançável atrás do return). E DADO o front tratando a resposta de uma chamada, QUANDO receber 410 com `desativada: true`, ENTÃO trata como defeito de código e não como erro do usuário: registra no console que o ponto de entrada deveria ter sido removido, em vez de exibir toast de "não foi possível" convidando a tentar de novo. Caso medido: POST /backend/v1/promover-conta-insumo devolvia 410 desde 11/11 e o botão seguia visível em 104 contas N4 ativas.',
        status: 'Ativa',
        origem: 'v0.0.2150',
        filial: '',
      },
      {
        modulo: 'Governanca',
        titulo: 'Antes de remover uma função de tela, provar que existe substituto',
        regra:
          'DADO uma função de tela que se pretende remover por estar duplicada em outro lugar, QUANDO se decide removê-la, ENTÃO é obrigatório provar no CÓDIGO que o caminho substituto existe e faz o mesmo efeito — não basta a impressão de que "dá para fazer na edição". Caso medido: o botão "Promover a Insumo" do Plano Gerencial parecia redundante com a edição da conta; a investigação mostrou que era pior — a rota dele respondia 410 — e que a edição cria o item com codigo = codigo da conta via sincronizarItemComportamento, o que é a regra correta (R3 do Tronco). A remoção só foi feita depois de localizar a função substituta e descrever o que ela faz.',
        status: 'Ativa',
        origem: 'v0.0.2150',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
      } catch (_) {
        existing = null
      }
      if (!existing) {
        const record = new Record(col, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    const seeds = [
      { modulo: 'Governanca', titulo: 'Rota desativada mata o ponto de entrada no front' },
      {
        modulo: 'Integridade',
        titulo: 'Rota desativada responde 410 com marcador que o front reconhece',
      },
      {
        modulo: 'Governanca',
        titulo: 'Antes de remover uma função de tela, provar que existe substituto',
      },
    ]
    for (const seed of seeds) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
        if (record) app.delete(record)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
