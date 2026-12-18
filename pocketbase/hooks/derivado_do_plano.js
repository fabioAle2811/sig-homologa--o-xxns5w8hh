// pocketbase/hooks/derivado_do_plano.js
//
// CATEGORIA E GRUPO DERIVADOS DO PLANO — decisão do dono, 18/12/2026
// (migração 1733000061, regra Hades "Categoria e grupo vêm do Plano de Contas").
//
// Desde 08/12 as fichas de Produto e Insumo MOSTRAM a conta N3 do Plano e não gravam
// mais `produtos.categoria` nem `skus.grupo` (cópias que divergiam do Plano). Só que
// nada passou a preencher essas colunas: cadastro novo nascia vazio, e grade, filtros,
// exportação e contagem de estoque (contagens_init usa skus.grupo como categoria) leem
// o texto. Este hook mantém o texto como ESPELHO do Plano, no servidor:
//
//   produtos (create/update): categoria = nome da N3 de plano_conta_pai
//   skus     (create/update): grupo = nome da N3, cod_grupo = código da N3
//   plano_contas_itens (update de N3 ou N4): regrava os produtos e insumos ligados a
//     ela quando o texto ficou diferente (renomear a N3 chega aos cadastros).
//
// N3 de um cadastro: plano_conta_pai de nível 3 é a própria N3; de nível 4 (espelho
// do item) é a conta-pai (conta_pai_codigo, nível 3). Sem conta ou outro nível: o
// texto fica como está (nada é inventado).
//
// SEM LAÇO: os handlers de produtos/skus só MUTAM e.record (a gravação é a do próprio
// chamador); o de plano só grava o cadastro cujo texto difere — depois de gravado ele
// bate, então uma segunda passada não grava nada.
// JSVM: tudo dentro de cada callback.

onRecordCreate((e) => {
  try {
    const r = e.record
    const pcId = String(r.getString('plano_conta_pai') || '').trim()
    if (pcId) {
      let pc = null
      try {
        pc = $app.findRecordById('plano_contas_itens', pcId)
      } catch (_) {}
      let n3 = null
      if (pc && pc.getInt('nivel') === 3) n3 = pc
      else if (pc && pc.getInt('nivel') === 4 && pc.getInt('conta_pai_codigo')) {
        try {
          n3 = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c} && nivel = 3', {
            c: pc.getInt('conta_pai_codigo'),
          })
        } catch (_) {}
      }
      const nome = n3 ? String(n3.getString('nome') || '').trim() : ''
      if (nome && r.getString('categoria') !== nome) r.set('categoria', nome)
    }
  } catch (err) {
    console.error('[derivado_do_plano/produto create] ' + String(err))
  }
  return e.next()
}, 'produtos')

onRecordUpdate((e) => {
  try {
    const r = e.record
    const pcId = String(r.getString('plano_conta_pai') || '').trim()
    if (pcId) {
      let pc = null
      try {
        pc = $app.findRecordById('plano_contas_itens', pcId)
      } catch (_) {}
      let n3 = null
      if (pc && pc.getInt('nivel') === 3) n3 = pc
      else if (pc && pc.getInt('nivel') === 4 && pc.getInt('conta_pai_codigo')) {
        try {
          n3 = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c} && nivel = 3', {
            c: pc.getInt('conta_pai_codigo'),
          })
        } catch (_) {}
      }
      const nome = n3 ? String(n3.getString('nome') || '').trim() : ''
      if (nome && r.getString('categoria') !== nome) r.set('categoria', nome)
    }
  } catch (err) {
    console.error('[derivado_do_plano/produto update] ' + String(err))
  }
  return e.next()
}, 'produtos')

onRecordCreate((e) => {
  try {
    const r = e.record
    const pcId = String(r.getString('plano_conta_pai') || '').trim()
    if (pcId) {
      let pc = null
      try {
        pc = $app.findRecordById('plano_contas_itens', pcId)
      } catch (_) {}
      let n3 = null
      if (pc && pc.getInt('nivel') === 3) n3 = pc
      else if (pc && pc.getInt('nivel') === 4 && pc.getInt('conta_pai_codigo')) {
        try {
          n3 = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c} && nivel = 3', {
            c: pc.getInt('conta_pai_codigo'),
          })
        } catch (_) {}
      }
      if (n3) {
        const nome = String(n3.getString('nome') || '').trim()
        const cod = n3.getInt('codigo')
        if (nome && r.getString('grupo') !== nome) r.set('grupo', nome)
        if (cod && r.getInt('cod_grupo') !== cod) r.set('cod_grupo', cod)
      }
    }
  } catch (err) {
    console.error('[derivado_do_plano/sku create] ' + String(err))
  }
  return e.next()
}, 'skus')

onRecordUpdate((e) => {
  try {
    const r = e.record
    const pcId = String(r.getString('plano_conta_pai') || '').trim()
    if (pcId) {
      let pc = null
      try {
        pc = $app.findRecordById('plano_contas_itens', pcId)
      } catch (_) {}
      let n3 = null
      if (pc && pc.getInt('nivel') === 3) n3 = pc
      else if (pc && pc.getInt('nivel') === 4 && pc.getInt('conta_pai_codigo')) {
        try {
          n3 = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c} && nivel = 3', {
            c: pc.getInt('conta_pai_codigo'),
          })
        } catch (_) {}
      }
      if (n3) {
        const nome = String(n3.getString('nome') || '').trim()
        const cod = n3.getInt('codigo')
        if (nome && r.getString('grupo') !== nome) r.set('grupo', nome)
        if (cod && r.getInt('cod_grupo') !== cod) r.set('cod_grupo', cod)
      }
    }
  } catch (err) {
    console.error('[derivado_do_plano/sku update] ' + String(err))
  }
  return e.next()
}, 'skus')

// Renomear (ou re-pendurar) uma conta do Plano chega aos cadastros ligados a ela.
onRecordAfterUpdateSuccess((e) => {
  e.next()
  const LOG = '[derivado_do_plano/plano]'
  try {
    const conta = e.record
    const nivel = conta.getInt('nivel')
    if (nivel !== 3 && nivel !== 4) return

    let n3 = null
    if (nivel === 3) n3 = conta
    else if (conta.getInt('conta_pai_codigo')) {
      try {
        n3 = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c} && nivel = 3', {
          c: conta.getInt('conta_pai_codigo'),
        })
      } catch (_) {}
    }
    if (!n3) return
    const nome = String(n3.getString('nome') || '').trim()
    const cod = n3.getInt('codigo')
    if (!nome) return

    // cadastros ligados direto a esta conta; se for N3, também os ligados às N4 filhas
    const filtroDireto = 'plano_conta_pai = {:id}'
    const filtroFilhas = 'plano_conta_pai.conta_pai_codigo = {:cod} && plano_conta_pai.nivel = 4'

    let produtos = 0
    let insumos = 0
    let erros = 0
    const coletar = function (colecao, filtro, params) {
      try {
        return $app.findRecordsByFilter(colecao, filtro, '', 0, 0, params) || []
      } catch (_) {
        return []
      }
    }

    const listasProd = [coletar('produtos', filtroDireto, { id: conta.id })]
    if (nivel === 3) listasProd.push(coletar('produtos', filtroFilhas, { cod: cod }))
    for (let l = 0; l < listasProd.length; l++) {
      for (let i = 0; i < listasProd[l].length; i++) {
        const p = listasProd[l][i]
        if (p.getString('categoria') === nome) continue
        try {
          p.set('categoria', nome)
          $app.save(p)
          produtos++
        } catch (err) {
          erros++
          console.error(LOG + ' produto ' + p.id + ': ' + String(err))
        }
      }
    }

    const listasSku = [coletar('skus', filtroDireto, { id: conta.id })]
    if (nivel === 3) listasSku.push(coletar('skus', filtroFilhas, { cod: cod }))
    for (let l = 0; l < listasSku.length; l++) {
      for (let i = 0; i < listasSku[l].length; i++) {
        const s = listasSku[l][i]
        if (s.getString('grupo') === nome && s.getInt('cod_grupo') === cod) continue
        try {
          s.set('grupo', nome)
          s.set('cod_grupo', cod)
          $app.save(s)
          insumos++
        } catch (err) {
          erros++
          console.error(LOG + ' insumo ' + s.id + ': ' + String(err))
        }
      }
    }

    if (produtos || insumos || erros) {
      console.log(
        LOG +
          ' conta ' +
          conta.getInt('codigo') +
          ' (N3 ' +
          cod +
          ' "' +
          nome +
          '"): produtos=' +
          produtos +
          ' insumos=' +
          insumos +
          ' erros=' +
          erros,
      )
    }
  } catch (err) {
    console.error(LOG + ' ' + String(err))
  }
}, 'plano_contas_itens')
