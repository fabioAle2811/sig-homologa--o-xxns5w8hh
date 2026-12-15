// Hook: marca `editado` / `conferido` quando um CAMPO DE CONTEUDO muda.
//
// ============================ HISTÓRICO DE DEFEITOS (14/12/2026) ===========
// Este hook passou por três versões erradas antes de funcionar. Cada erro
// passou pelo build verde — o QA do Skip compila, NÃO executa hooks.
//
//   1ª `onRecordUpdate` SEM o 2º argumento → handler nunca registrado.
//   2ª `onRecordUpdate` usando `e.requestInfo().auth` → model hook NÃO tem
//      contexto HTTP; requestInfo() LANÇA. O catch virava `temAuth=false` e o
//      hook saía em toda gravação.
//   3ª `onRecordUpdateRequest` lendo `e.request.header.get('X-Service')` → não
//      devolvia o valor; o header chegava vazio e toda escrita virava "humana".
//
// E o quarto, o mais caro: o `catch` que fazia `return e.next()`. Hooks são
// ENCADEADOS — um erro lançado por OUTRO hook chega ao meu catch, e eu o
// engolia, deixando a requisição passar. Foi assim que o guard de consistência
// parecia morto: ele LANÇAVA o 400 e este hook o comia. Medido no log:
//   [lancamentos_consistencia] lança "Reabra a liquidacao antes de desvalidar"
//   [editado_guard/request] erro: GoError: Reabra a liquidacao... → e.next()
//
// REGRA (Lei do Hades): hook NUNCA engole erro. O catch loga e RELANÇA.
//
// ============================ O DESENHO CERTO ==============================
//   A) `onRecordUpdateRequest` — tem contexto HTTP (`e.requestInfo()`, `e.auth`).
//      Distingue HUMANO de ROTINA e decide a marca antes do save.
//   B) `onRecordUpdate` — model hook, roda em qualquer `$app.save()`. Sem header
//      e sem requestInfo; aplica a marca só se o chamador pediu.
//
// `conferido` (Fábio, 14/12): rascunho de NF-e confere em vez de "editar".
// `editado` segue significando só "alguém alterou ESTE registro depois de
// criado" — é o que o consolidador lê para não refazer o dia.
//
// JSVM Goja: TODA a lógica INLINE em cada callback (top-level não é visível).
// ============================================================================

// ---------------------------------------------------------------- A) REQUEST
onRecordUpdateRequest((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()

    // ROTINA DECLARADA: não é humano, não marca.
    // `requestInfo().headers` é o mapa normalizado — em REQUEST hook ele
    // existe (é o oposto do model hook, onde requestInfo() lança).
    let ehServico = false
    try {
      const info = e.requestInfo()
      const hd = (info && info.headers) || {}
      const svc = String(hd['x-service'] || '').trim()
      if (svc) ehServico = true
    } catch (errHd) {
      console.log('[editado_guard/request] headers indisponiveis: ' + String(errHd))
      ehServico = false
    }
    if (ehServico) return e.next()

    // Sem auth de usuário = rotina (as rotas de serviço usam segredo próprio).
    let temHumano = false
    try {
      temHumano = !!e.auth
    } catch (_) {
      temHumano = false
    }
    if (!temHumano) return e.next()

    // RASCUNHO DE NF-e: conteúdo muda ao vincular itens, mas a marca que a tela
    // lê é `conferido`. Marcar `editado` aqui plantava o que travava o dia.
    let ehRascunho = false
    try {
      ehRascunho =
        String(rec.get('origem_importacao') || '') === 'importacao-automatica-nfe' &&
        rec.get('aguardando_aprovacao') === true
    } catch (_) {
      ehRascunho = false
    }

    // `original()` é o estado ANTES da gravação.
    let antes = null
    try {
      antes = rec.original()
    } catch (_) {
      antes = null
    }
    if (!antes) return e.next()

    // vencimento calculado automaticamente (cartão) NÃO é edição humana
    let vencAuto = false
    try {
      const ve = rec.get('vencimento_editado')
      if (ve === false || ve === 'false') vencAuto = true
    } catch (_) {
      vencAuto = false
    }

    const CAMPOS_CONTEUDO = [
      'data',
      'vencimento',
      'conta',
      'valor',
      'tipo',
      'natureza',
      'descricao',
      'documento',
      'favorecido',
      'conta_pagamento',
      'filial',
      'modalidade',
      'data_competencia',
    ]

    for (let i = 0; i < CAMPOS_CONTEUDO.length; i++) {
      const f = CAMPOS_CONTEUDO[i]
      if (f === 'vencimento' && vencAuto) continue

      let a = ''
      let b = ''
      try {
        a = String(antes.get(f) === null || antes.get(f) === undefined ? '' : antes.get(f))
      } catch (_) {
        a = ''
      }
      try {
        b = String(rec.get(f) === null || rec.get(f) === undefined ? '' : rec.get(f))
      } catch (_) {
        b = ''
      }

      if (a !== b) {
        if (ehRascunho) {
          rec.set('conferido', true)
        } else {
          rec.set('editado', true)
        }
        break
      }
    }

    return e.next()
  } catch (errR) {
    // NUNCA engolir: o erro pode ser de outro hook da cadeia (era o caso do
    // guard de consistência, cujo 400 morria aqui). Loga e relança sempre.
    console.error('[editado_guard/request] erro (repassado):', errR)
    throw errR
  }
}, 'lancamentos')

// ------------------------------------------------------------ B) MODEL HOOK
// Sem HTTP, sem header, sem requestInfo — é o que derrubava a 2ª versão.
// Aplica a marca APENAS quando o próprio chamador pediu (`_marcar_editado`).
onRecordUpdate((e) => {
  try {
    const rec = e.record
    if (!rec) return e.next()

    let querMarcar = false
    try {
      querMarcar = rec.get('_marcar_editado') === true
    } catch (_) {
      querMarcar = false
    }

    if (querMarcar) {
      try {
        rec.set('editado', true)
      } catch (_) {}
    }

    return e.next()
  } catch (errM) {
    console.error('[editado_guard/model] erro (repassado):', errM)
    throw errM
  }
}, 'lancamentos')
