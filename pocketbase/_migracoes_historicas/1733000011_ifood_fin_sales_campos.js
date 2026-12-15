// 1733000011_ifood_fin_sales_campos
//
// Correção da 1733000010 (11/12/2026).
//
// LIÇÃO (de novo): `col.fields.add({objeto plano})` NÃO cria o campo no
// PocketBase v0.36 — a chamada passa sem erro e o campo simplesmente não
// existe, então o hook grava num registro que só tem id/created/updated.
// A forma que funciona em col.fields.add é o CONSTRUTOR TIPADO:
// new TextField({...}), new NumberField({...}), etc.
// (Objetos planos só valem no array `fields` do new Collection({...}).)
//
// Idempotente: só adiciona o que ainda não existe (getByName com try).
// Os 1 registros criados sem campo ficam como estão e serão preenchidos
// pelo próximo pull (o upsert casa por sale_id, que também não gravou —
// então eles serão recriados: apagar é aceitável aqui porque são lixo de
// schema incompleto, criados há minutos, sem nenhum dado).

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('ifood_fin_sales')
    if (!col) throw new Error('Coleção ifood_fin_sales não existe.')

    // Limpa os registros criados com o schema incompleto (só têm id).
    // Seguro: nenhum tem sale_id, ou seja, nunca guardaram dado.
    const vazios = app.findRecordsByFilter('ifood_fin_sales', '', '', 0, 0)
    for (let i = 0; i < vazios.length; i++) {
      if (!String(vazios[i].get('sale_id') || '').trim()) {
        app.delete(vazios[i])
      }
    }

    const add = (campo) => {
      try {
        col.fields.getByName(campo.name)
      } catch (_) {
        col.fields.add(campo)
      }
    }

    add(new TextField({ name: 'sale_id', required: true, max: 64 }))
    add(new TextField({ name: 'short_id', max: 16 }))
    add(new TextField({ name: 'merchant_id', required: true, max: 64 }))
    add(new TextField({ name: 'merchant_ref_id', max: 64 }))
    add(
      new SelectField({
        name: 'filial',
        required: true,
        maxSelect: 1,
        values: ['Santo Disco', 'Spazio', 'BSide'],
      }),
    )
    add(new TextField({ name: 'status', max: 40 }))
    add(new TextField({ name: 'tipo', max: 40 }))
    add(new TextField({ name: 'categoria', max: 40 }))
    add(new TextField({ name: 'canal', max: 40 }))
    add(new DateField({ name: 'criado_em' }))
    add(new TextField({ name: 'data_venda', max: 10 }))

    add(new NumberField({ name: 'valor_cesta' }))
    add(new NumberField({ name: 'valor_entrega' }))
    add(new NumberField({ name: 'valor_taxa_servico' }))
    add(new NumberField({ name: 'valor_bruto' }))

    add(new NumberField({ name: 'valor_beneficios' }))
    add(new NumberField({ name: 'beneficio_ifood' }))
    add(new NumberField({ name: 'beneficio_loja' }))
    add(new NumberField({ name: 'beneficio_externo' }))
    add(new NumberField({ name: 'beneficio_chain' }))

    add(new NumberField({ name: 'saldo_venda' }))
    add(new NumberField({ name: 'comissao' }))
    add(new NumberField({ name: 'taxa_transacao' }))
    add(new NumberField({ name: 'taxa_servico' }))
    add(new NumberField({ name: 'subsidio' }))

    add(new TextField({ name: 'pgto_metodo', max: 60 }))
    add(new TextField({ name: 'pgto_tipo', max: 40 }))
    add(new NumberField({ name: 'pgto_valor' }))
    add(new TextField({ name: 'pgto_responsavel', max: 40 }))

    add(new JSONField({ name: 'bruto', maxSize: 6000 }))
    add(new TextField({ name: 'cobertura', max: 40 }))
    add(new TextField({ name: 'lote_id', max: 64 }))
    add(new BoolField({ name: 'ativo' }))

    try {
      col.indexes = {
        idx_ifsale: 'CREATE UNIQUE INDEX idx_ifsale ON ifood_fin_sales (sale_id)',
        idx_ifsale_merchant:
          'CREATE INDEX idx_ifsale_merchant ON ifood_fin_sales (merchant_id, data_venda)',
        idx_ifsale_lote: 'CREATE INDEX idx_ifsale_lote ON ifood_fin_sales (lote_id)',
      }
    } catch (_) {}

    app.save(col)
  },
  (app) => {},
)
