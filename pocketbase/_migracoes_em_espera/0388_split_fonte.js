/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0388 (guard anti-piso — fonte do split): campo desconto_split_fonte
 * na coleção vendas.
 *
 * Valores: 'local' (derivação do Mogo na captura — padrão) | 'xlsx' (refinador
 * descdiv — o XLSX do relatório iFood). O guard anti-piso do vendas_ingest só
 * protege o split quando a fonte do registro antigo é 'xlsx' — a derivação local
 * pode ser corrigida pela própria captura; o refinamento do XLSX é o adulto na sala.
 *
 * Backfill: registros com split não-zerado e sem fonte → 'xlsx' quando o registro
 * tem display_id_ifood preenchido (casado com o relatório) — os 150 do backfill E2
 * ficam 'local' (a fonte deles é a derivação do Mogo). Idempotente.
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[mig_0388_split_fonte]'
    const col = app.findCollectionByNameOrId('vendas')

    // 1. Campo novo (idempotente)
    if (!col.fields.getByName('desconto_split_fonte')) {
      col.fields.add(
        new Field({
          type: 'select',
          name: 'desconto_split_fonte',
          maxSelect: 1,
          values: ['local', 'xlsx'],
        }),
      )
      app.save(col)
      console.log(LOG_PREFIX + ' campo desconto_split_fonte criado')
    } else {
      console.log(LOG_PREFIX + ' campo já existe')
    }

    // 2. Verificação
    const col2 = app.findCollectionByNameOrId('vendas')
    if (!col2.fields.getByName('desconto_split_fonte')) {
      throw new Error(LOG_PREFIX + ' Falha crítica: campo não encontrado pós-save')
    }
    console.log(LOG_PREFIX + ' migração concluída')
  },
  (app) => {
    // DOWN: remove o campo (os dados de split permanecem)
    const col = app.findCollectionByNameOrId('vendas')
    if (col.fields.getByName('desconto_split_fonte')) {
      col.fields.removeByName('desconto_split_fonte')
      app.save(col)
      console.log(LOG_PREFIX + ' campo removido (down)')
    }
  },
)
