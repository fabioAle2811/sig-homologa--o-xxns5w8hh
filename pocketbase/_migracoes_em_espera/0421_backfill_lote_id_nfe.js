// 0421_backfill_lote_id_nfe.js
//
// Preenche `lote_id` nos lançamentos ATIVOS de NF-e que estão com o campo vazio
// (16/11/2026).
//
// MOTIVO
//   Medido: 506 lançamentos ativos de NF-e; **67 sem lote_id**, distribuídos em
//   14 notas (1 a 14 itens por nota). Todas com `chave_acesso` preenchida e
//   `filial` definida.
//
//   Consequência do lote vazio:
//   - Na tela de FATURAS os itens de uma mesma nota entram item a item, sem
//     agrupamento (a tela usa conta_pagamento + competência e lista cada
//     lançamento numa linha).
//   - O checkbox "excluir a série" da Faturas filtra por `lote_id` e, com o
//     campo vazio, NÃO pega nada — a exclusão em série não funciona.
//
// REGRA
//   lote_id = UUID determinístico de "nfe|<chave_acesso>|<filial>"
//
//   A `chave_acesso` é a identidade natural da nota fiscal (44 dígitos, única
//   por documento). A `filial` entra na semente porque a mesma nota pode ser
//   lançada em mais de uma filial — medido: 0 colisões hoje, mas a chave fica
//   correta se aparecer.
//
// IDEMPOTENTE: só toca registro com lote vazio; o UUID é determinístico, então
// rodar 2× produz o mesmo lote. Não altera valor, conta, quantidade nem data.
//
// Δ0: a migração só escreve `lote_id`.
migrate((app) => {
  // UUID v4 determinístico a partir de uma string.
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

  // O filtro NÃO pode exigir `origem_importacao`: medido em 16/11, os 15 itens
  // da NF 147194 estão com esse campo VAZIO (importados antes do campo existir),
  // e por isso ficaram de fora da primeira versão desta migração.
  // A chave_acesso é o discriminador correto: só nota fiscal tem 44 dígitos.
  var alvos = []
  try {
    alvos = app.findRecordsByFilter(
      'lancamentos',
      'ativo = true && lote_id = "" && chave_acesso != ""',
      'chave_acesso',
      5000,
      0,
    )
  } catch (errBusca) {
    console.log('[0421] erro ao buscar lancamentos: ' + String(errBusca))
    alvos = []
  }

  if (!alvos || alvos.length === 0) {
    console.log('[0421] nada a fazer: nenhum lancamento de NF-e sem lote_id')
    return
  }

  var atualizados = 0
  var semChave = 0
  var somaValorAntes = 0
  var somaValorDepois = 0
  var lotes = {}

  for (var i = 0; i < alvos.length; i++) {
    var rec = alvos[i]
    var valor = Number(rec.get('valor')) || 0
    somaValorAntes += valor

    var chave = String(rec.get('chave_acesso') || '').trim()
    var filial = String(rec.get('filial') || '').trim()

    if (!chave) {
      // Sem chave de acesso não há como agrupar com segurança: deixa como está.
      semChave++
      somaValorDepois += valor
      continue
    }

    var lote = uuidDe('nfe|' + chave + '|' + filial)
    lotes[lote] = true

    try {
      rec.set('lote_id', lote)
      app.save(rec)
      atualizados++
      somaValorDepois += valor
    } catch (errSave) {
      console.log('[0421] falha ao gravar lote em ' + String(rec.id) + ': ' + String(errSave))
      somaValorDepois += valor
    }
  }

  var totalLotes = 0
  for (var k in lotes) {
    if (Object.prototype.hasOwnProperty.call(lotes, k)) totalLotes++
  }

  console.log(
    '[0421] ' +
      atualizados +
      ' de ' +
      alvos.length +
      ' lancamento(s) de NF-e receberam lote_id, em ' +
      totalLotes +
      ' lote(s).',
  )
  if (semChave > 0) {
    console.log('[0421] ' + semChave + ' lancamento(s) sem chave_acesso — mantidos sem lote.')
  }
  console.log(
    '[0421] Δ0 de valor: antes=' +
      Math.round(somaValorAntes * 100) / 100 +
      ' depois=' +
      Math.round(somaValorDepois * 100) / 100,
  )

  if (atualizados === 0 && alvos.length > 0) {
    console.log('[0421] AVISO: nenhum registro atualizado — verifique permissões')
  }
})
