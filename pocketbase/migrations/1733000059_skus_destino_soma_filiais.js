/// <reference path="../pb_data/types.d.ts" />
// 1733000059_skus_destino_soma_filiais.js — decisão do dono 17/12/2026 (opção A)
//
// A ficha técnica passa a ler o "Filial de destino" (`skus.destino`) dos insumos, em
// vez do campo escondido `skus.filiais`. Medido em 17/12 (368 insumos ativos): só 84
// com os dois iguais; 162 com destino maior, 114 com filiais maior, 2 diferentes,
// 4 só com filiais, 2 só com destino (Tomilho e Mel). Para NENHUM insumo sumir de
// ficha nenhuma, o destino de cada sku vira a SOMA dos dois campos, e `filiais`
// acompanha (mesma lista). O dono enxuga depois pelo cadastro o que sobrar.
// Vale para ativos e inativos. Idempotente: sku já igual não é tocado.

migrate(
  (app) => {
    const fil = app.findRecordsByFilter('filiais', 'id != ""', 'nome', 0, 0)
    const porId = {}
    const porNome = {}
    for (let i = 0; i < fil.length; i++) {
      porId[fil[i].id] = true
      porNome[String(fil[i].getString('nome') || '').toUpperCase()] = fil[i].id
    }
    const paraIds = (lista) => {
      const out = []
      for (let i = 0; i < lista.length; i++) {
        const v = String(lista[i] || '').trim()
        if (!v) continue
        const vU = v.toUpperCase()
        let ids = []
        if (porId[v]) ids = [v]
        else if (porNome[vU]) ids = [porNome[vU]]
        else if (vU === 'TODAS') ids = Object.keys(porId)
        else if (vU === 'AMBAS') ids = [porNome['SANTO DISCO'], porNome['SPAZIO SANTO DISCO']]
        for (let j = 0; j < ids.length; j++) {
          if (ids[j] && out.indexOf(ids[j]) === -1) out.push(ids[j])
        }
      }
      return out
    }
    const lerDestino = (s) => {
      const bruto = s.get('destino')
      if (Array.isArray(bruto)) return bruto
      const txt = String(s.getString('destino') || '').trim()
      if (txt.charAt(0) === '[') {
        try {
          const p = JSON.parse(txt)
          return Array.isArray(p) ? p : []
        } catch (_) {
          return []
        }
      }
      return txt ? [txt] : []
    }

    const skus = app.findRecordsByFilter('skus', 'id != ""', 'codigo', 0, 0)
    let alterados = 0
    let iguais = 0
    let falhas = 0
    for (let i = 0; i < skus.length; i++) {
      const s = skus[i]
      const dest = paraIds(lerDestino(s))
      const fils = paraIds(s.getStringSlice('filiais') || [])
      const soma = dest.slice()
      for (let j = 0; j < fils.length; j++) if (soma.indexOf(fils[j]) === -1) soma.push(fils[j])
      if (soma.length === 0) continue
      const mesmoDestino = soma.length === dest.length && dest.length === lerDestino(s).length
      const mesmoFiliais = soma.length === fils.length
      if (mesmoDestino && mesmoFiliais) {
        iguais++
        continue
      }
      try {
        s.set('destino', soma)
        s.set('filiais', soma)
        app.save(s)
        alterados++
      } catch (err) {
        falhas++
        console.warn('[1733000059] sku ' + s.get('codigo') + ' não salvou: ' + err)
      }
    }
    console.log(
      '[1733000059] skus=' +
        skus.length +
        ' alterados=' +
        alterados +
        ' iguais=' +
        iguais +
        ' falhas=' +
        falhas,
    )
  },
  (app) => {
    // sem volta: a soma não guarda de qual campo veio cada filial.
  },
)
