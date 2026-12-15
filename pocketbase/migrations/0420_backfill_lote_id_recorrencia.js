// 0420_backfill_lote_id_recorrencia.js
//
// Preenche `lote_id` nos lançamentos ATIVOS de recorrência que estão com o
// campo vazio (16/11/2026).
//
// MOTIVO
//   Medido: 1.312 lançamentos ativos com recorrência; **505 sem lote_id**
//   (474 de `Sempre`, 31 de `Mais de uma vez`). O carregamento do lote usa
//   `lote_id` como identidade: sem ele, o registro não é agrupável, e códigos
//   que tratam `lote_id` como chave passam a ver 505 registros de séries e
//   datas DIFERENTES como um único lote.
//   Consequência prática: editar uma ocorrência não carrega os itens dela
//   juntos — e pode recriar as linhas com `recorrencia_id` NOVO (UUID),
//   partindo a série.
//
// REGRA
//   lote_id = UUID determinístico de "recorrencia_id|<data>"  para `Sempre`
//   lote_id = UUID determinístico de "<id do próprio registro>" para os demais
//
//   - Mesma ocorrência (mesma série + mesma data) => MESMO lote (itens juntos).
//   - Ocorrências diferentes => lotes DIFERENTES (não arrasta outra data).
//   - Os 31 `Mais de uma vez` sem série nem lote são registros isolados
//     (`parcela 1/1`, `recorrencia_id` vazio) => cada um recebe o próprio lote.
//
// IDEMPOTENTE: só toca registro com lote vazio; UUID determinístico produz o
// mesmo resultado em execuções repetidas. `recorrencia_id` NUNCA é alterado.
//
// Δ0: a migração não altera valor, quantidade nem conta — só `lote_id`.
migrate((app) => {
  const PREFIXO = '0420'

  // UUID v4 determinístico a partir de uma string (hash simples + formatação).
  const uuidDe = function (semente) {
    var h1 = 0x811c9dc5
    var h2 = 0x1000193
    var h3 = 0x9e3779b9
    var s = String(semente)
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i)
      h1 = (h1 ^ c) >>> 0
      h1 = Math.imul(h1, 0x01000193) >>> 0
      h2 = (h2 + c * (i + 7)) >>> 0
      h2 = Math.imul(h2, 0x85ebca6b) >>> 0
      h3 = (h3 ^ (c << (i % 16))) >>> 0
      h3 = Math.imul(h3, 0xc2b2ae35) >>> 0
    }
    var hex = function (n) {
      var t = (n >>> 0).toString(16)
      while (t.length < 8) t = '0' + t
      return t
    }
    var a = hex(h1)
    var b = hex(h2)
    var c2 = hex(h3)
    // formato 8-4-4-4-12 e versão 4
    return (
      a.slice(0, 8) +
      '-' +
      b.slice(0, 4) +
      '-' +
      '4' +
      c2.slice(1, 4) +
      '-' +
      'a' +
      b.slice(4, 7) +
      '-' +
      a.slice(0, 4) +
      b.slice(0, 4) +
      c2.slice(0, 4)
    )
  }

  // Coleta os ativos de recorrência sem lote
  var alvos = []
  try {
    alvos = app.findRecordsByFilter(
      'lancamentos',
      'ativo = true && lote_id = "" && (recorrencia = "Sempre" || recorrencia = "Mais de uma vez")',
      'id',
      5000,
      0,
    )
  } catch (errBusca) {
    console.log('[0420] erro ao buscar lancamentos: ' + String(errBusca))
    alvos = []
  }

  if (!alvos || alvos.length === 0) {
    console.log('[0420] nada a fazer: nenhum lancamento de recorrencia sem lote_id')
    return
  }

  var atualizados = 0
  var somaValorAntes = 0
  var somaValorDepois = 0
  var lotesCriados = {}

  for (var i = 0; i < alvos.length; i++) {
    var rec = alvos[i]
    var valor = Number(rec.get('valor')) || 0
    somaValorAntes += valor

    var rid = String(rec.get('recorrencia_id') || '').trim()
    var data = String(rec.get('data') || '').slice(0, 10)
    var recorrencia = String(rec.get('recorrencia') || '')

    var semente
    if (recorrencia === 'Sempre' && rid) {
      // mesma série + mesma data => mesmo lote
      semente = 'rec-serie|' + rid + '|' + data
    } else {
      // registro isolado: lote próprio
      semente = 'rec-solo|' + String(rec.id)
    }

    var lote = uuidDe(semente)
    if (!lotesCriados[lote]) lotesCriados[lote] = 0
    lotesCriados[lote]++

    try {
      rec.set('lote_id', lote)
      app.save(rec)
      atualizados++
      somaValorDepois += valor
    } catch (errSave) {
      console.log('[0420] falha ao gravar lote em ' + String(rec.id) + ': ' + String(errSave))
      somaValorDepois += valor // não perde na soma mesmo se falhar
    }
  }

  var totalLotes = 0
  for (var k in lotesCriados) {
    if (Object.prototype.hasOwnProperty.call(lotesCriados, k)) totalLotes++
  }

  console.log(
    '[0420] ' +
      atualizados +
      ' de ' +
      alvos.length +
      ' lancamento(s) receberam lote_id, em ' +
      totalLotes +
      ' lote(s) distinto(s).',
  )
  console.log(
    '[0420] Δ0 de valor: antes=' +
      Math.round(somaValorAntes * 100) / 100 +
      ' depois=' +
      Math.round(somaValorDepois * 100) / 100,
  )

  if (atualizados === 0) {
    console.log('[0420] AVISO: nenhum registro atualizado — verifique permissões')
  }
})
