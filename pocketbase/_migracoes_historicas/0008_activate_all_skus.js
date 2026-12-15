/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // Idempotent: setting ativo = true on every row is safe to re-run.
    // Rows already true stay true; rows false become true.
    app.db().newQuery('UPDATE skus SET ativo = 1 WHERE ativo = 0').execute()
  },
  (app) => {
    // Non-destructive revert: the prior state was uniformly `false` for
    // imported records, but rolling back to `false` for ALL records would
    // hide legitimately active ones. We leave the data as-is on revert.
  },
)
