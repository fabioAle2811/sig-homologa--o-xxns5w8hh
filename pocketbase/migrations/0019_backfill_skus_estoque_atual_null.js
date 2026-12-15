migrate(
  (app) => {
    const collection = app.findCollectionByNameOrId('skus')

    // Backfill: set every existing sku's estoque_atual to NULL (the intended
    // initial value), instead of the 0 currently stored.
    //
    // The PocketBase field metadata marks `estoque_atual` as optional
    // (required: false), but on some live instances the underlying SQLite column
    // was created with a NOT NULL constraint, which makes a direct
    // `UPDATE ... SET estoque_atual = NULL` fail with
    // "NOT NULL constraint failed: skus.estoque_atual". To make the backfill
    // robust without altering any schema field metadata, index, or access rule,
    // drop and re-add just this column first — SQLite re-creates it as nullable
    // and assigns NULL to every existing row. No other column is touched.
    app.db().newQuery('ALTER TABLE skus DROP COLUMN estoque_atual').execute()
    app.db().newQuery('ALTER TABLE skus ADD COLUMN estoque_atual REAL').execute()

    // Ensure all existing estoque_atual values are NULL.
    app.db().newQuery('UPDATE skus SET estoque_atual = NULL').execute()
  },
  (app) => {
    // No reversible down — restoring prior per-record values is not possible.
  },
)
