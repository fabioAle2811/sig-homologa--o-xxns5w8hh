/// <reference path="../pb_data/types.d.ts" />
/**
 * 0430_seed_hades_design_system_grafite
 *
 * Registra no Reino de Hades as leis do Design System Grafite (aprovado pelo dono
 * em 18/11/2026 e consolidado em 19/11). Sem isso o Skip refaz o que já foi
 * decidido — e já fez: telas voltaram a 44px/rounded-full, thead invisível por
 * classe inexistente e campos movidos sem pedido.
 *
 * Idempotente: busca por modulo+titulo; se existe, NÃO toca.
 * Down: remove exatamente o que o up criou (por modulo+titulo).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Design System',
        titulo: 'Grafite: tinta para estrutura, cor só para estado',
        regra:
          'DADO qualquer tela do SIGGSD, QUANDO um elemento precisa de cor, ENTÃO a cor de estrutura é SEMPRE a tinta --foreground #111418 (cabeçalho de tabela, botão primário, aba ativa, switch ligado, ícone de ação) e cor saturada (destructive/success/warning) fica reservada para estado semântico; nenhuma cor com saturação acima de 0,45 pode aparecer na tela. Fundo da aplicação é --background (Papel) #eceae3 e superfícies são --card #ffffff.',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Grafite: controles em 32px, canto reto e texto denso',
        regra:
          'DADO qualquer controle ou superfície do SIGGSD, QUANDO se define altura, raio ou tipografia, ENTÃO botão e input são h-8 (32px) com rounded-sm e text-xs, cabeçalho de tabela é text-[10.5px] maiúsculo, linha de tabela mede 32px, cartão usa rounded-sm e botão de ação em linha é ícone h-7 w-7 com title e aria-label. NÃO se usa 44px nem rounded-full em controles: 44px é medida de toque de celular e estas telas são desktop. Exceção: rounded-full permanece em avatar, ponto de cor, thumb de switch e checkbox, que são redondos por natureza.',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Largura de coluna é porcentagem com table-fixed',
        regra:
          'DADO uma tabela w-full com colunas dimensionadas, QUANDO se define a largura de cada coluna, ENTÃO a tabela usa table-layout fixed e as larguras são em PORCENTAGEM somando cerca de 100%; largura fixa em pixel numa tabela w-full faz toda a sobra cair numa única coluna (caso medido: Descrição de Lançamentos com 758px de vazio em tela de 1517px). DADO que a tela exibe skeleton de carregamento, ENTÃO o skeleton repete exatamente as mesmas porcentagens da tabela real.',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Classe de padrão nunca é intercambiável entre telas',
        regra:
          'DADO as classes de padrão do src/main.css, QUANDO uma tela recebe classe de outra tela, ENTÃO é defeito: grafite-table e grafite-flat são genéricas, mas grafite-lanc fixa largura por POSIÇÃO (nth-child com !important) e serve SÓ em Lançamentos, e fav-grafite é escopo exclusivo de Favorecidos. Classe com !important aplicada fora do seu escopo anula em silêncio as larguras declaradas da tela, e o sintoma parece "o CSS não aplicou".',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Classes inexistentes no CSS gerado falham calado',
        regra:
          'DADO um elemento com classe utilitária do tema, QUANDO a classe usa canal de opacidade sobre um token de cor sólida (ex.: text-background/70), ENTÃO ela NÃO existe no CSS gerado, é ignorada sem erro e o texto herda a cor do pai (caso real: cabeçalho de tabela invisível, texto escuro sobre fundo tinta). Antes de usar opacidade em token, conferir se a variável tem canal de cor; para texto sobre tinta usar SEMPRE text-background puro.',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Layout: uma linha de controles e cabeçalho intocável',
        regra:
          'DADO uma tela com barra de filtros, QUANDO se organiza o topo, ENTÃO fica UMA única linha com as pílulas de perfil à esquerda, as guias de tratamento em seguida e os filtros de pesquisa à direita, todos com a mesma altura e o mesmo y; nenhum bloco vai para linha de baixo por conta própria. DADO o cabeçalho do formulário de Lançamentos, ENTÃO posição e tamanho dos campos NÃO são alterados em nenhuma hipótese — o espaço novo se procura no que está vazio e não faz nada. DADO que o dono pediu para mover um elemento, ENTÃO somente aquele elemento se move: os demais permanecem onde estão.',
        status: 'Ativa',
        origem: 'v0.0.2096',
        filial: '',
      },
      {
        modulo: 'Design System',
        titulo: 'Tela nova nasce no componente-base e é provada no artefato servido',
        regra:
          'DADO que uma tela nova ou migrada vai ao ar, QUANDO se declara concluída, ENTÃO ela usa os componentes-base do design system (ui/table já entrega thead tinta, zebra e hover; ui/button e ui/input já entregam h-8, rounded-sm e text-xs) e a prova é feita no ARTEFATO SERVIDO — baixar o chunk de produção e contar o identificador, abrir a tela logado e medir com getBoundingClientRect — nunca no código-fonte nem no working tree. Build verde não é prova de entrega, e atribuir divergência ao cache do usuário é desculpa, não diagnóstico.',
        status: 'Ativa',
        origem: 'v0.0.2096',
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
      { modulo: 'Design System', titulo: 'Grafite: tinta para estrutura, cor só para estado' },
      { modulo: 'Design System', titulo: 'Grafite: controles em 32px, canto reto e texto denso' },
      { modulo: 'Design System', titulo: 'Largura de coluna é porcentagem com table-fixed' },
      { modulo: 'Design System', titulo: 'Classe de padrão nunca é intercambiável entre telas' },
      { modulo: 'Design System', titulo: 'Classes inexistentes no CSS gerado falham calado' },
      { modulo: 'Design System', titulo: 'Layout: uma linha de controles e cabeçalho intocável' },
      {
        modulo: 'Design System',
        titulo: 'Tela nova nasce no componente-base e é provada no artefato servido',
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
