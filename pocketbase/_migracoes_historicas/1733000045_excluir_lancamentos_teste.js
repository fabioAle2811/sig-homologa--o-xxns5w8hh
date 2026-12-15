/// <reference path="../pb_data/types.d.ts" />

// 1733000045_excluir_lancamentos_teste.js
//
// Decisão do dono 15/12/2026 (frente Lançamentos, onda 1): excluir três lançamentos de teste
// que ficaram ativos em produção. Nenhum está pago, conciliado ou validado.
//   - 0plerdrd0pg40ok  "TESTE"  R$ 100   17/10  SEM FILIAL (não aparece na tela)
//   - e8w2ijr6yhnbmbd  "TESTE"  R$ 1.200 06/11  BSide
//   - 6ozqiullgmprx7w  "TESTE"  R$ 100   10/11  Santo Disco
// "Letícia (Teste)" R$ 50 de 08/12 é teste de CANDIDATA (real) e fica.
//
// Cada exclusão só acontece se o registro ainda bater com o que foi conferido pela sonda
// (descrição, valor, não pago, não conciliado, não validado). Qualquer divergência = pula.
// Roda em banco vazio (não acha nada e segue). Down: no-op.

migrate(
  (app) => {
    const alvos = [
      { id: '0plerdrd0pg40ok', valor: 100 },
      { id: 'e8w2ijr6yhnbmbd', valor: 1200 },
      { id: '6ozqiullgmprx7w', valor: 100 },
    ]
    let excluidos = 0
    for (let i = 0; i < alvos.length; i++) {
      const a = alvos[i]
      let r = null
      try {
        r = app.findRecordById('lancamentos', a.id)
      } catch (_) {
        console.log('[1733000045] nao encontrado (ok): ' + a.id)
        continue
      }
      const desc = String(r.get('descricao') || '').trim()
      const valor = Number(r.get('valor') || 0)
      if (
        desc !== 'TESTE' ||
        valor !== a.valor ||
        r.getBool('liquidado') ||
        r.getBool('conciliado') ||
        r.getBool('validado')
      ) {
        console.log(
          '[1733000045] divergente, mantido: ' + a.id + ' desc=' + desc + ' valor=' + valor,
        )
        continue
      }
      app.delete(r)
      excluidos++
      console.log('[1733000045] excluido: ' + a.id)
    }
    console.log('[1733000045] total excluidos=' + excluidos)
  },
  (app) => {},
)
