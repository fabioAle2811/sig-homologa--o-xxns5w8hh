/// <reference path="../pb_data/types.d.ts" />
migrate(
  (app) => {
    // STEP 6: Corrigir SOMENTE o registro legado cujo id é `lbeg8v6tz9dz9or` na coleção lancamentos:
    // trocar o campo `filial` de `v14tbr3kz57k5xn` (Santo Disco) para `w1n3sddb1npjrwi` (BSide — a filial a que a conta `loip6g5yzepbmvg` pertence)
    // e o campo `destino` de "Santo Disco" para "BSide".
    // Idempotente: só atualiza se filial ainda for `v14tbr3kz57k5xn`. No-op quando já estiver correto ou registro ausente.
    // NÃO tocar em `cea6syqk34ijllm` e NÃO tocar em nenhum outro registro.
    try {
      const record = app.findRecordById('lancamentos', 'lbeg8v6tz9dz9or')
      if (record && record.get('filial') === 'v14tbr3kz57k5xn') {
        record.set('filial', 'w1n3sddb1npjrwi')
        record.set('destino', 'BSide')
        app.save(record)
      }
    } catch (_) {
      // No-op se o banco for vazio / nova instância
    }
  },
  (app) => {
    try {
      const record = app.findRecordById('lancamentos', 'lbeg8v6tz9dz9or')
      if (record && record.get('filial') === 'w1n3sddb1npjrwi') {
        record.set('filial', 'v14tbr3kz57k5xn')
        record.set('destino', 'Santo Disco')
        app.save(record)
      }
    } catch (_) {}
  },
)
