migrate(
  (app) => {
    // 1. Seed naturezas via SQL
    app
      .db()
      .newQuery(
        'INSERT INTO naturezas (id, nome, ativo, created, updated) ' +
          "SELECT 'w8vcn6775xk5in4', 'Insumo', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM naturezas WHERE nome = 'Insumo');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO naturezas (id, nome, ativo, created, updated) ' +
          "SELECT 'n5iz1occr4n6erq', 'Produção', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM naturezas WHERE nome = 'Produção');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO naturezas (id, nome, ativo, created, updated) ' +
          "SELECT 'pmfy9huofe9d2ex', 'Venda', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM naturezas WHERE nome = 'Venda');",
      )
      .execute()

    // 2. Seed sub_naturezas via SQL
    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'a', 'Matéria-prima', 'w8vcn6775xk5in4', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Matéria-prima');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'b', 'Consumo interno', 'w8vcn6775xk5in4', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Consumo interno');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'c', 'Intermediário', 'w8vcn6775xk5in4', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Intermediário');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'd', 'Acabado', 'n5iz1occr4n6erq', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Acabado');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'e', 'Revenda', 'pmfy9huofe9d2ex', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Revenda');",
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO sub_naturezas (id, nome, natureza_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'f', 'Produzido', 'n5iz1occr4n6erq', 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') WHERE NOT EXISTS (SELECT 1 FROM sub_naturezas WHERE nome = 'Produzido');",
      )
      .execute()

    // 3. Seed 'grupos' and 'subgrupos' from skus via SQL
    app
      .db()
      .newQuery(
        'INSERT INTO grupos (id, nome, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 'g', grupo, 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') " +
          "FROM (SELECT DISTINCT grupo FROM skus WHERE grupo IS NOT NULL AND grupo != '') " +
          'WHERE grupo NOT IN (SELECT nome FROM grupos);',
      )
      .execute()

    app
      .db()
      .newQuery(
        'INSERT INTO subgrupos (id, nome, grupo_id, ativo, created, updated) ' +
          "SELECT LOWER(HEX(RANDOMBLOB(7))) || 's', s.subgrupo, COALESCE(g.id, ''), 1, strftime('%Y-%m-%d %H:%M:%S.000Z', 'now'), strftime('%Y-%m-%d %H:%M:%S.000Z', 'now') " +
          "FROM (SELECT DISTINCT grupo, subgrupo FROM skus WHERE subgrupo IS NOT NULL AND subgrupo != '') s " +
          'LEFT JOIN grupos g ON g.nome = s.grupo ' +
          'WHERE s.subgrupo NOT IN (SELECT nome FROM subgrupos);',
      )
      .execute()

    // 4. Update skus.natureza relation links
    app
      .db()
      .newQuery("UPDATE skus SET natureza = 'w8vcn6775xk5in4' WHERE natureza = 'Insumo';")
      .execute()

    app
      .db()
      .newQuery("UPDATE skus SET natureza = 'n5iz1occr4n6erq' WHERE natureza = 'Produção';")
      .execute()

    app
      .db()
      .newQuery("UPDATE skus SET natureza = 'pmfy9huofe9d2ex' WHERE natureza = 'Venda';")
      .execute()

    app
      .db()
      .newQuery(
        "UPDATE skus SET natureza = 'w8vcn6775xk5in4' WHERE natureza IS NULL OR natureza = '' OR natureza NOT IN (SELECT id FROM naturezas);",
      )
      .execute()
  },
  (app) => {},
)
