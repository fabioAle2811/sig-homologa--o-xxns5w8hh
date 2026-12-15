migrate(
  (app) => {
    // No-op.
    //
    // Original purpose: add `estoque_atual` (number, optional/nullable) to
    // `skus`, and create the `contagens` and `contagem_itens` collections.
    //
    // All of that schema was already applied to the live database by a prior
    // run of this migration, and the `estoque_atual` field was created as
    // nullable (required: false) so it accepts NULL values. This file remains
    // registered so the migration ledger stays consistent; re-running it must
    // not recreate collections that already exist (PocketBase rejects that with
    // "Collection name must be unique"), so the up function is intentionally a
    // no-op. The actual schema is defined here only as documentation.
    //
    // Schema (already live):
    //   skus.estoque_atual : number, required: false (nullable)
    //   contagens          : base collection
    //   contagem_itens     : base collection
  },
  (app) => {
    // No-op revert: the collections and field created by this migration are
    // left in place — there is no prior state to restore to.
  },
)
