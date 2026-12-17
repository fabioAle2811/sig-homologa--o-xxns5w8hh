/// <reference path="../pb_data/types.d.ts" />
// skus_filiais_do_destino.js — Fábio, 17/12/2026
//
// O insumo tem dois campos de filial: `destino` (o "Filial de destino" do cadastro,
// único que o operador vê e edita) e `filiais` (relation escondida, herança de
// importação). A ficha técnica passou a ler o `destino` (opção A do dono); este hook
// mantém `filiais` = `destino` em toda criação/alteração, para que nenhum outro leitor
// do campo escondido volte a divergir. Nomes antigos no destino ("Santo Disco",
// "Ambas", "Todas") viram ids. Destino vazio não apaga `filiais`.

onRecordCreate((e) => {
  try {
    const bruto = e.record.get('destino')
    let lista = []
    if (Array.isArray(bruto)) lista = bruto
    else {
      const txt = String(e.record.getString('destino') || '').trim()
      if (txt.charAt(0) === '[') {
        try {
          const p = JSON.parse(txt)
          lista = Array.isArray(p) ? p : []
        } catch (_) {
          lista = []
        }
      } else if (txt) lista = [txt]
    }
    if (lista.length > 0) {
      const filiais = e.app.findRecordsByFilter('filiais', 'id != ""', 'nome', 0, 0)
      const ids = []
      for (let i = 0; i < lista.length; i++) {
        const v = String(lista[i] || '').trim()
        if (!v) continue
        const vU = v.toUpperCase()
        for (let j = 0; j < filiais.length; j++) {
          const f = filiais[j]
          const nomeU = String(f.getString('nome') || '').toUpperCase()
          const casa =
            f.id === v ||
            nomeU === vU ||
            vU === 'TODAS' ||
            (vU === 'AMBAS' && (nomeU === 'SANTO DISCO' || nomeU === 'SPAZIO SANTO DISCO'))
          if (casa && ids.indexOf(f.id) === -1) ids.push(f.id)
        }
      }
      if (ids.length > 0) e.record.set('filiais', ids)
    }
  } catch (err) {
    console.warn('[skus_filiais_do_destino] create: ' + err)
  }
  e.next()
}, 'skus')

onRecordUpdate((e) => {
  try {
    const bruto = e.record.get('destino')
    let lista = []
    if (Array.isArray(bruto)) lista = bruto
    else {
      const txt = String(e.record.getString('destino') || '').trim()
      if (txt.charAt(0) === '[') {
        try {
          const p = JSON.parse(txt)
          lista = Array.isArray(p) ? p : []
        } catch (_) {
          lista = []
        }
      } else if (txt) lista = [txt]
    }
    if (lista.length > 0) {
      const filiais = e.app.findRecordsByFilter('filiais', 'id != ""', 'nome', 0, 0)
      const ids = []
      for (let i = 0; i < lista.length; i++) {
        const v = String(lista[i] || '').trim()
        if (!v) continue
        const vU = v.toUpperCase()
        for (let j = 0; j < filiais.length; j++) {
          const f = filiais[j]
          const nomeU = String(f.getString('nome') || '').toUpperCase()
          const casa =
            f.id === v ||
            nomeU === vU ||
            vU === 'TODAS' ||
            (vU === 'AMBAS' && (nomeU === 'SANTO DISCO' || nomeU === 'SPAZIO SANTO DISCO'))
          if (casa && ids.indexOf(f.id) === -1) ids.push(f.id)
        }
      }
      if (ids.length > 0) e.record.set('filiais', ids)
    }
  } catch (err) {
    console.warn('[skus_filiais_do_destino] update: ' + err)
  }
  e.next()
}, 'skus')
