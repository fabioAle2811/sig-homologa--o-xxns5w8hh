// pocketbase/migrations/0495_lancamentos_unidade_tributavel.js
//
// =============================================================================
// A NOTA GUARDA A PRÓPRIA CONVERSÃO (12/12/2026)
//
// PROBLEMA QUE ISSO RESOLVE:
// a NF-e traz DUAS unidades para o mesmo item — uCom/qCom (como o fornecedor
// vende, ex.: CX) e uTrib/qTrib (como ele tributa, ex.: UN). A razão qTrib/qCom
// É o fator de conversão que o fornecedor já declarou, de graça, em cada nota.
//
// O parser (nfe_import.js) já lê esses campos desde a v0.0.2525. Mas o hook que
// GRAVA os lançamentos (nfe_batch_import.js) descartava tudo: só guardava
// uCom/qCom. Consequência: ao vincular um item na fila de de-para semanas
// depois, o fator já não existia em lugar nenhum e o vínculo nascia com 1.
//
// A correção é guardar na linha do lançamento o que a nota declarou, no momento
// da importação. Com isso:
//   - a fila de de-para mostra o fator certo, sem reprocessar o XML;
//   - a conferência consegue comparar cadastro x nota (divergência é visível);
//   - o histórico vira fonte de re-semeadura do de-para (passo 4 do plano).
//
// POR QUE NA LINHA E NÃO NUMA TABELA DE ITENS DA NOTA:
// o SIG já materializa um lançamento por item (com parcela, rateio e conta).
// Criar uma segunda tabela de itens duplicaria a fonte do mesmo número — o que
// a arquitetura do projeto proíbe ("um número, uma fonte").
//
// IMPORTANTE — ESTES CAMPOS NÃO CONVERTEM NADA:
//   fator_nota é TESTEMUNHO do que o fornecedor declarou, não ordem de conversão.
//   A conversão continua acontecendo só no de-para, com direção explícita.
// =============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col) {
      throw new Error('Coleção lancamentos não encontrada — abortando sem alterar nada.')
    }

    if (!col.fields.getByName('unidade_tributavel')) {
      col.fields.add(
        new TextField({
          name: 'unidade_tributavel',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('quantidade_tributavel')) {
      col.fields.add(
        new NumberField({
          name: 'quantidade_tributavel',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('valor_unitario_tributavel')) {
      col.fields.add(
        new NumberField({
          name: 'valor_unitario_tributavel',
          required: false,
        }),
      )
    }

    // Fator normalizado (sempre >= 1) declarado pela nota: qTrib/qCom quando
    // a tributável é maior, ou qCom/qTrib quando é menor (a direção fica ao
    // lado, para o número não virar ambíguo).
    if (!col.fields.getByName('fator_nota')) {
      col.fields.add(
        new NumberField({
          name: 'fator_nota',
          required: false,
        }),
      )
    }

    // 'multiplicar' ou 'dividir'. Fator 12 sozinho não diz se é
    // "1 CX × 12 = 12 UN" ou "12 UN ÷ 12 = 1 CX".
    if (!col.fields.getByName('direcao_nota')) {
      col.fields.add(
        new TextField({
          name: 'direcao_nota',
          required: false,
        }),
      )
    }

    app.save(col)

    console.log(
      '[migration 0495] lancamentos: unidade_tributavel, quantidade_tributavel, valor_unitario_tributavel, fator_nota e direcao_nota disponíveis.',
    )
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (!col) return
      const nomes = [
        'unidade_tributavel',
        'quantidade_tributavel',
        'valor_unitario_tributavel',
        'fator_nota',
        'direcao_nota',
      ]
      for (let i = 0; i < nomes.length; i++) {
        if (col.fields.getByName(nomes[i])) {
          col.fields.removeByName(nomes[i])
        }
      }
      app.save(col)
    } catch (_) {
      // coleção já pode não existir num restore
    }
  },
)
