/// <reference path="../pb_data/types.d.ts" />
// 1700000203_homologacao_carga_favorecidos_lancamentos.js — SOMENTE HOMOLOGAÇÃO (15/12/2026)
//
// Cargas 2 e 3: copia de produção os FAVORECIDOS (fornecedores, inclui clientes), os
// CONFERENTES e os LANÇAMENTOS com competência a partir de 01/12/2026, pela rota somente
// leitura GET /backend/v1/sonda/copia (chave COPIA_PRODUCAO_CHAVE).
// Mesmos ids, SEM hooks (unsafeWithoutHooks + saveNoValidate): nada de movimentos de
// estoque, recorrências ou CMV gerados na cópia. Idempotente. Decisão do dono 15/12/2026.

migrate(
  (app) => {
    const ETAPAS = [
      { nome: 'fornecedores', extra: '' },
      { nome: 'conferentes', extra: '' },
      { nome: 'lancamentos', extra: '&desde=2026-12-01' },
    ]
    const BASE = 'https://gestao-de-insumos-f9832.shrd03.internal.goskip.dev/backend/v1/sonda/copia'
    const chave = String($secrets.get('COPIA_PRODUCAO_CHAVE') || '')
    if (!chave) throw new Error('Segredo COPIA_PRODUCAO_CHAVE ausente.')
    const semHooks = app.unsafeWithoutHooks()
    const resumo = []
    for (let c = 0; c < ETAPAS.length; c++) {
      const nome = ETAPAS[c].nome
      const col = app.findCollectionByNameOrId(nome)
      let pagina = 1
      let gravados = 0
      let pulados = 0
      for (;;) {
        const res = $http.send({
          url: BASE + '?colecao=' + nome + '&limite=500&pagina=' + pagina + ETAPAS[c].extra,
          method: 'GET',
          headers: { 'X-Copia-Chave': chave },
          timeout: 60,
        })
        if (res.statusCode !== 200 || !res.json || !res.json.sucesso) {
          throw new Error(
            'Cópia de ' +
              nome +
              ' falhou: HTTP ' +
              res.statusCode +
              ' ' +
              String(res.raw).slice(0, 200),
          )
        }
        const itens = res.json.itens || []
        for (let i = 0; i < itens.length; i++) {
          const dado = itens[i]
          try {
            app.findRecordById(nome, dado.id)
            pulados++
            continue
          } catch (_) {}
          delete dado.collectionId
          delete dado.collectionName
          delete dado.expand
          const rec = new Record(col)
          rec.load(dado)
          rec.set('id', dado.id)
          semHooks.saveNoValidate(rec)
          gravados++
        }
        if (itens.length < 500) break
        pagina++
      }
      resumo.push(nome + '=' + gravados + (pulados ? '(+' + pulados + ' ja existiam)' : ''))
    }
    console.log('[1700000203] ' + resumo.join(' '))
  },
  (app) => {},
)
