/// <reference path="../pb_data/types.d.ts" />

// 0488_seed_hades_regularizacao_dezembro.js
//
// REGULARIZAÇÃO DO REINO DE HADES — 11/12/2026
//
// POR QUÊ: as 6 entregas de 09–11/12/2026 entraram no ar sem lei registrada
// (CMV por venda, automação por evento, de-para por histórico, valor_liquidacao,
// vínculo do item × whitelist, câmera N3×N4). É o terceiro período consecutivo
// com o mesmo buraco (22/11–08/12 e agora 09–11/12): o mandato do dono de 17/10
// — "feature nova sem regra registrada = trabalho incompleto" — não sobrevive a
// uma semana de entrega acelerada.
//
// Esta migração fecha a fila. Cada regra foi escrita LENDO O CÓDIGO da entrega,
// não o resumo do roadmap: lei copiada de memória é pior que lei nenhuma.
//
// IDEMPOTENTE: busca por (modulo + titulo); só insere o que não existe.
// Rodar 2× não cria nada na segunda vez.
//
// Atenção JSVM: nada de auxiliar no topo do arquivo além do corpo do migrate;
// countRecords não aceita params neste runtime — medir com findRecordsByFilter.

migrate(
  (app) => {
    const COL = 'regras_negocio'
    const LOG = '[0488]'

    let col = null
    try {
      col = app.findCollectionByNameOrId(COL)
    } catch (_) {
      col = null
    }
    if (!col) {
      throw new Error(LOG + ' Abortado: coleção ' + COL + ' não existe.')
    }
    if (!col.fields.getByName('modulo') || !col.fields.getByName('titulo')) {
      throw new Error(LOG + ' Abortado: campos modulo/titulo ausentes em ' + COL + '.')
    }

    const ORIGEM = 'v0.0.2475 — regularização do Hades 11/12/2026 (mig 0488)'

    const REGRAS = [
      {
        modulo: 'Lancamentos',
        titulo: 'CMV é custo da VENDA, não da compra — e a DRE só soma cmv-venda',
        regra:
          'DADO o grupo CMV do Plano Gerencial no SIGGSD, QUANDO a DRE soma esse grupo, ENTÃO ela inclui SOMENTE lançamentos com origem_importacao = "cmv-venda"; se esse filtro sumir, a DRE volta a somar COMPRA de mercadoria como se fosse custo de venda — caso medido em nov/26 Santo Disco: R$ 51.320,36 (compra) contra R$ 21.906,54 (venda), margem 88,0%. DADO uma linha de venda com sabores no formato "N/D - Nome" separados por "|", QUANDO se calcula o custo da linha, ENTÃO cada sabor entra pela FRAÇÃO vendida (num/den), normalizada pela soma das frações quando ela não fecha 1, multiplicada pelo custo do produto e pela quantidade da linha; o custo do produto vem da ficha técnica por RECURSÃO (componente que é produto busca a FT dele), nunca de coluna de custo pronta. DADO o recálculo de um dia, ENTÃO ele é idempotente e agrupa por (filial, conta N4 do produto): apaga só os cmv-venda daquela competência e regrava. A rota é POST /backend/v1/cmv/gerar com dry-run por padrão. O que sobra de buraco é DADO (ficha técnica ausente), não código.',
      },
      {
        modulo: 'Vendas',
        titulo: 'Automação por EVENTO: venda entra, CMV e receita do dia se refazem — sem cron',
        regra:
          'DADO que uma venda ou um item de venda é criado, QUANDO o hook vendas_ingest_automacao roda em onRecordAfterCreateSuccess, ENTÃO ele refaz o dia DAQUELE registro, com debounce de 60 segundos por dia (a ingestão chega em rajada): o CMV é recalculado INLINE (curto e idempotente, escrito no próprio hook) e a RECEITA é pedida pela rota /backend/v1/vendas/consolidar que já existe (duplicar a régua de 2.000 linhas criaria duas réguas que divergem, e aí existem dois números para a mesma receita). A DRE recalcula na LEITURA — não é atualizada por escrita. O hook NUNCA bloqueia a venda: todo o corpo é try/catch e falha ali não é erro do usuário. E DADO um recorte de dias que já existia ANTES do publish, ENTÃO ele NÃO foi tocado por evento nenhum: "por evento" resolve o dado NOVO, e todo período anterior precisa de uma passada de fechamento (cron D-1) — caso medido: 2.596 itens de venda de dez/26 já estavam na base quando a automação foi publicada, e a competência ficou com R$ 70.908,56 de receita e ZERO de CMV (margem 100%, pior que o defeito que a mudança veio corrigir).',
      },
      {
        modulo: 'Cadastros',
        titulo: 'De-para por histórico: três camadas provadas, nunca casamento por palavra',
        regra:
          'DADO um item de NF-e que chegou sem SKU, QUANDO o sistema sugere o vínculo de de-para, ENTÃO a sugestão só pode nascer de três camadas provadas pelo próprio histórico: (1) mesmo fornecedor + mesmo codigo_xml já resolvido em depara_itens ATIVO; (2) mesmo fornecedor + mesmo codigo_xml já vinculado em lançamento anterior, e só quando o histórico aponta UM ÚNICO SKU para esse código (se já recebeu SKUs diferentes, o fornecedor mudou o item e adivinhar seria erro); (3) mesmo fornecedor + descrição normalizada IDÊNTICA já resolvida em de-para ou em histórico. Casamento por palavra solta ou por similaridade de texto é PROIBIDO: medido em 10/12, o casamento por tokens deu "BACON SUINO → Esponja" com score 1,00, porque o catálogo é de insumos e palavra solta atravessa categoria. A 4ª camada (codigo_xml = código do plano) é aritmeticamente impossível: codigo_xml é a chave de acesso da NF-e, 44 dígitos, e o código do item no Plano tem 7. FICAR SEM SUGESTÃO É RESULTADO LEGÍTIMO — melhor silêncio que chute, e a tela vincula à mão. Resultado da régua: 112 sugestões (98 chute) viraram 39, todas certas.',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Conciliação grava valor_liquidacao — e o vencimento não muda',
        regra:
          'DADO um lançamento que é conciliado com movimento de extrato, QUANDO a conciliação grava, ENTÃO ela grava os TRÊS campos juntos: conciliado = true, data_liquidacao = data do movimento e valor_liquidacao = SOMA dos movimentos de extrato vinculados a esse lançamento (regra N-para-1), arredondada a 2 casas; no caso 1-para-1 é o valor do próprio movimento. Gravar só os dois primeiros deixa valor_liquidacao no default 0 e QUALQUER relatório de "quanto foi pago" reporta zero — caso medido em 05/12: 90 lançamentos conciliados com valor real e liquidado zerado; backfill de 88 executado e provado (soma igual ao valor do lançamento, R$ 11.687,84, Δ0). DADO que o pagamento difere do valor do lançamento, ENTÃO o campo vencimento fica INTACTO (0 casos de sobrescrita em 1.451 medidos) — liquidar não reescreve a data de vencimento.',
      },
      {
        modulo: 'Lancamentos',
        titulo: 'Vínculo do item sobrevive ao whitelist do service',
        regra:
          'DADO que a tela de Lançamentos envia um vínculo de item (sku, produto, codigo_xml, descricao_xml) ou qualquer campo novo, QUANDO o payload atravessa src/services/lancamentos.ts, ENTÃO o campo precisa estar no whitelist campo a campo do CREATE e do UPDATE. O payload é Record<string, unknown>: campo fora da lista é descartado EM SILÊNCIO, sem erro de compilação e sem erro em runtime — o tipo TypeScript NÃO protege aqui, e o registro fica na conta Transitória sem ninguém ver. Esta é a TERCEIRA ocorrência do mesmo furo (peso_por_parcela em 04/12, aponta_folha em 07/12, sku em 11/12); as duas primeiras foram corrigidas e a terceira repetiu porque a correção foi de disciplina, não de mecanismo. Regra de aceite para qualquer campo novo: criar ou editar pela TELA e RELER o registro na base — o teste que vale é o campo de volta no banco, não o build verde. Complementa a regra de v0.0.2211 (mig 0436), que já dizia isso e não foi respeitada.',
      },
      {
        modulo: 'Plano de Contas',
        titulo:
          'Câmera N3×N4: conta com filho ativo não recebe vínculo — produto é exceção deliberada',
        regra:
          'DADO o Plano Gerencial de Contas, QUANDO um item (SKU ou produto) ou um lançamento aponta para uma conta que TEM FILHO ATIVO, ENTÃO essa conta é TOTALIZADORA e não deveria receber vínculo; o vínculo certo é a conta N4 de MESMO CÓDIGO do item, que na maioria das vezes já existe. A câmera (POST /backend/v1/plano/camera-n3-n4, dry-run por padrão) só DETECTA: registra o achado em inconsistencia_conta com a conta atual e a esperada, deixa a correção para decisão humana, não bloqueia escrita e não altera item nem lançamento. A marca excecao_totalizadora isenta as exceções legítimas (caso 99991008, com 4 lançamentos). EXCEÇÃO DELIBERADA DE MODELO: produto aponta para N3 (o grupo) e SKU aponta para N4 (a conta do código) — o modelo é MISTO de propósito, o hook produtos.js proíbe a mudança de conta de produto, e por isso os 278 produtos da varredura de 10/12 NÃO são defeito. Defeito real é só SKU em conta com filho. Idempotente: rodar 2× cria 0 e atualiza os existentes.',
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
      throw new Error(
        LOG +
          ' Contagem não fecha: antes ' +
          antes +
          ' + criadas ' +
          criadas +
          ' = ' +
          (antes + criadas) +
          ', depois ' +
          depois,
      )
    }
  },
  (app) => {
    // down: remove exatamente as 6 regras que esta migração criou (por modulo+titulo)
    const alvos = [
      {
        modulo: 'Lancamentos',
        titulo: 'CMV é custo da VENDA, não da compra — e a DRE só soma cmv-venda',
      },
      {
        modulo: 'Vendas',
        titulo: 'Automação por EVENTO: venda entra, CMV e receita do dia se refazem — sem cron',
      },
      {
        modulo: 'Cadastros',
        titulo: 'De-para por histórico: três camadas provadas, nunca casamento por palavra',
      },
      {
        modulo: 'Conciliacao',
        titulo: 'Conciliação grava valor_liquidacao — e o vencimento não muda',
      },
      { modulo: 'Lancamentos', titulo: 'Vínculo do item sobrevive ao whitelist do service' },
      {
        modulo: 'Plano de Contas',
        titulo:
          'Câmera N3×N4: conta com filho ativo não recebe vínculo — produto é exceção deliberada',
      },
    ]
    for (let i = 0; i < alvos.length; i++) {
      try {
        const rec = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:m} && titulo = {:t}',
          { m: alvos[i].modulo, t: alvos[i].titulo },
        )
        if (rec) app.delete(rec)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
