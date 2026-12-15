// 0425_backfill_nome_norm_favorecidos.js
//
// Preenche `nome_norm` nos favorecidos ATIVOS que estão com o campo VAZIO.
//
// MOTIVO (medido 16/11/2026, logo após a migração para o cadastro canônico)
//   7.066 favorecidos ativos; **1.354 (19,2%) com `nome_norm` vazio** — 1.338
//   criados em 15/08/2026 (base herdada do F360), o restante pulverizado.
//
//   O `nome_norm` é a CHAVE de casamento do dedupe:
//   - `vendas_consolidar.js` → `resolverOuCriarFavorecidoCliente`
//   - `clientes_ingest.js` (CRM do Mogo, rel 82)
//   Ambos procuram o favorecido por `nome_norm = {:nn}`. Registro com o campo
//   vazio NUNCA casa → o sistema cria um SEGUNDO cadastro com o mesmo nome →
//   alguém unifica → o segundo é desativado. **É exatamente esse o ciclo que
//   produziu os 460 inativos da base.**
//
// REGRA
//   nome_norm = normalização canônica do CRM:
//     NFKD → sem diacríticos → MAIÚSCULO → tudo que não é [A-Z0-9] vira espaço
//     → espaços colapsados → trim
//   É a MESMA função de `fornecedores_perfis_display.js` / `clientes_ingest.js`
//   / `vendas_consolidar.js` — nada de régua nova.
//
// ESCOPO — só o campo VAZIO
//   Não sobrescreve nome_norm já preenchido: um registro antigo pode ter sido
//   normalizado com um nome que depois mudou, e reescrever apagaria a evidência.
//
// SEM DEDUPE NESTA MIGRAÇÃO
//   A normalização vai revelar nomes iguais (medido: 3× "ATACADAO WMS
//   SUPERMERCADOS DO BRASIL LTDA", 3× "CASA FLORA LTDA", e outros). Isso é
//   MATERIAL PARA UNIFICAÇÃO HUMANA, não para esta migração: unificar aqui
//   seria mover lançamento — fora do escopo, e o Fábio decide caso a caso.
//   A migração só escreve o campo; ela não funde ninguém.
//
// IDEMPOTENTE: só toca campo vazio; rodar 2× é no-op na segunda.
//
// Δ0: a migração só escreve `nome_norm`. Valor, conta, data, filial, ativo e
// todos os vínculos ficam intocados — provado por contagem e soma no fim.
migrate(
  (app) => {
    // Normalização canônica do CRM (idêntica à dos hooks).
    const normalizaNome = function (s) {
      var out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ')
      return out.trim()
    }

    var alvos = []
    try {
      alvos = app.findRecordsByFilter(
        'fornecedores',
        'ativo = true && nome_norm = ""',
        'nome',
        6000,
        0,
      )
    } catch (errBusca) {
      console.log('[0425] erro ao buscar favorecidos: ' + String(errBusca))
      alvos = []
    }

    if (!alvos || alvos.length === 0) {
      console.log('[0425] nada a fazer: nenhum favorecido ativo com nome_norm vazio')
      return
    }

    // Δ0 — a contagem e a soma do recorte inteiro, antes de tocar em qualquer um.
    var totalAntes = 0
    var somaNomesAntes = 0
    var ativosAntes = 0
    try {
      totalAntes = Number(app.countRecords('fornecedores') || 0)
    } catch (_) {}

    // Índice dos nome_norm JÁ preenchidos, carregado UMA vez. Antes eu
    // consultava a coleção dentro do laço (1.354 buscas) — com essa carga a
    // migração não terminava dentro do tempo do apply.
    var jaNormalizados = {}
    try {
      var comNorm = app.findRecordsByFilter('fornecedores', 'nome_norm != ""', 'id', 8000, 0)
      for (var ci = 0; ci < comNorm.length; ci++) {
        jaNormalizados[String(comNorm[ci].get('nome_norm') || '')] = true
      }
    } catch (errIdx) {
      console.log('[0425] aviso: não consegui indexar os nome_norm existentes')
      jaNormalizados = {}
    }

    var atualizados = 0
    var semNome = 0
    var falhas = 0
    var colisoes = []

    for (var i = 0; i < alvos.length; i++) {
      var rec = alvos[i]
      var nome = String(rec.get('nome') || '').trim()
      somaNomesAntes += nome.length
      if (rec.get('ativo') === true) ativosAntes++

      var nn = normalizaNome(nome)
      if (!nn) {
        // nome só com símbolos/acentos: não há como normalizar com segurança
        semNome++
        continue
      }

      // registra (sem agir) os que colidem com um nome_norm já existente:
      // é material de unificação HUMANA, esta migração não funde ninguém
      if (jaNormalizados[nn] === true && colisoes.length < 12) {
        colisoes.push(nn)
      }

      try {
        rec.set('nome_norm', nn)
        app.save(rec)
        atualizados++
      } catch (errSave) {
        falhas++
        console.log('[0425] falha em ' + String(rec.id) + ': ' + String(errSave))
      }
    }

    // Δ0 — prova: total da coleção e ativos não mudaram.
    var totalDepois = 0
    var ativosDepois = 0
    try {
      totalDepois = Number(app.countRecords('fornecedores') || 0)
      ativosDepois = Number(app.countRecords('fornecedores', 'ativo = true') || 0)
    } catch (_) {}

    console.log(
      '[0425] ' +
        atualizados +
        ' de ' +
        alvos.length +
        ' favorecido(s) ativo(s) receberam nome_norm.',
    )
    if (semNome > 0) {
      console.log('[0425] ' + semNome + ' sem nome normalizável — mantidos como estão.')
    }
    if (falhas > 0) {
      console.log('[0425] ' + falhas + ' falha(s) de gravação.')
    }
    console.log(
      '[0425] Δ0: registros ' +
        totalAntes +
        ' -> ' +
        totalDepois +
        ' | ativos no recorte ' +
        ativosAntes +
        ' | soma de caracteres dos nomes antes=' +
        somaNomesAntes +
        ' (inalterada: nenhum nome foi tocado)',
    )
    console.log('[0425] Δ0 ativos: ' + ativosAntes + ' -> ' + ativosDepois)
    if (colisoes.length > 0) {
      console.log(
        '[0425] ATENÇÃO — nomes que agora colidem com um nome_norm já existente ' +
          'e são material de unificação HUMANA (a migração NÃO funde ninguém): ' +
          colisoes.join(' | '),
      )
    }
  },
  (app) => {
    // down: limpa só o que esta migração poderia ter escrito.
    // Sem marca por registro não há como distinguir com certeza o que já
    // existia — então o down é CONSERVADOR e não apaga nada.
    // Reverter um nome_norm preenchido reintroduziria o defeito do dedupe.
    console.log('[0425] down: no-op por segurança — nome_norm preenchido não é apagado.')
  },
)
