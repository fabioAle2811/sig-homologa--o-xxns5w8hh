// pocketbase/hooks/lancamentos_aponta_folha_guard.js
//
// A FLAG DE APONTAMENTO — regra do Fábio (07/12/2026).
//
// CONCEITOS, SEPARADOS (Fábio, 07/12, refinamento):
//
//   1. COMPETÊNCIA é atributo do FATO, não da marca.
//      "Data Competência está atrelada ao dia/mês/ano que o fato ocorreu,
//       então TODAS as vendas e lançamentos devem ter competência."
//      Por isso este hook NÃO mexe em competência nenhuma: o campo é
//      `data_competencia` e vem do próprio lançamento (já preenchido em
//      100% dos 10.469 ativos, e nas parcelas já no mês da PARCELA).
//
//   2. A FLAG decide se o fato VIRA apontamento. É aditiva: o lançamento
//      continua no financeiro.
//
//   3. O PERFIL do favorecido decide PARA ONDE vai (funcionário × freelancer).
//      `aponta_folha_destino` é derivado, nunca digitado à mão.
//
// O QUE ESTE HOOK FAZ (BEFORE create/update):
//
//   a. Normaliza `aponta_folha` (bool). Vazio = false.
//
//   b. Se `aponta_folha = true`:
//      - o `favorecido` TEM de existir e ter perfil Funcionário e/ou Freelancer
//        (senão 400 — marca sem pessoa elegível é dado que mente);
//      - deriva `aponta_folha_destino`:
//          Funcionário (com ou sem Freelancer) -> 'funcionario'
//          só Freelancer                       -> 'freelancer'
//
//   c. Se `aponta_folha = false`: o destino é LIMPO. Motivo: destino é
//      consequência da marca; marca desligada não deixa resíduo.
//      (A competência NÃO é tocada — ela é do fato e vale com ou sem a marca.)
//
// IMPORTANTE (JSVM Goja): toda a lógica é INLINE em cada callback — callbacks
// rodam em VM separada e não enxergam função de topo. `e.next()` em todo
// caminho de sucesso.
//
// UM FUNCIONÁRIO QUE TAMBÉM É FREELANCER (18 pessoas hoje) vai para
// 'funcionario': o vínculo CLT é o principal e o período de freela é exceção.

onRecordCreateRequest((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const marcado = record.get('aponta_folha') === true

    if (!marcado) {
      record.set('aponta_folha_destino', '')
      return e.next()
    }

    const favId = String(record.get('favorecido') || '').trim()
    if (!favId) {
      throw new BadRequestError(
        'Marcação de apontamento exige um favorecido. Escolha o funcionário ou o freelancer.',
      )
    }

    let fav = null
    try {
      fav = $app.findRecordById('fornecedores', favId)
    } catch (_) {
      fav = null
    }
    if (!fav) {
      throw new BadRequestError('O favorecido informado não existe. Escolha um cadastro válido.')
    }

    const perfis = String(fav.get('perfis_display') || '')
    const isFunc = fav.get('isFuncionario') === true
    const isFreela = perfis.indexOf('Freelancer') !== -1

    if (!isFunc && !isFreela) {
      throw new BadRequestError(
        'Só funcionário ou freelancer gera apontamento. O favorecido "' +
          String(fav.get('nome') || '') +
          '" não tem nenhum dos dois perfis.',
      )
    }

    record.set('aponta_folha_destino', isFunc ? 'funcionario' : 'freelancer')
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    // Nao e bug deste guard: a gravacao recusou o registro (ex.: campo
    // obrigatorio ausente). O log dizia "erro inesperado" e culpava o guard.
    console.error(
      '[lancamentos_aponta_folha_guard create] gravacao recusada (nao e bug do guard):',
      err,
    )
    // NUNCA engolir erro de gravacao: sem este throw o PocketBase devolve
    // HTTP 200 com corpo vazio e o app acha que salvou (defeito 08/12/2026).
    throw err
  }

  return e.next()
}, 'lancamentos')

onRecordUpdateRequest((e) => {
  try {
    const record = e.record
    if (!record) return e.next()

    const marcado = record.get('aponta_folha') === true

    if (!marcado) {
      record.set('aponta_folha_destino', '')
      return e.next()
    }

    const favId = String(record.get('favorecido') || '').trim()
    if (!favId) {
      throw new BadRequestError(
        'Marcação de apontamento exige um favorecido. Escolha o funcionário ou o freelancer.',
      )
    }

    let fav = null
    try {
      fav = $app.findRecordById('fornecedores', favId)
    } catch (_) {
      fav = null
    }
    if (!fav) {
      throw new BadRequestError('O favorecido informado não existe. Escolha um cadastro válido.')
    }

    const perfis = String(fav.get('perfis_display') || '')
    const isFunc = fav.get('isFuncionario') === true
    const isFreela = perfis.indexOf('Freelancer') !== -1

    if (!isFunc && !isFreela) {
      throw new BadRequestError(
        'Só funcionário ou freelancer gera apontamento. O favorecido "' +
          String(fav.get('nome') || '') +
          '" não tem nenhum dos dois perfis.',
      )
    }

    record.set('aponta_folha_destino', isFunc ? 'funcionario' : 'freelancer')
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    // Nao e bug deste guard: a gravacao recusou o registro (ex.: campo
    // obrigatorio ausente). O log dizia "erro inesperado" e culpava o guard.
    console.error(
      '[lancamentos_aponta_folha_guard update] gravacao recusada (nao e bug do guard):',
      err,
    )
    // NUNCA engolir erro de gravacao: sem este throw o PocketBase devolve
    // HTTP 200 com corpo vazio e o app acha que salvou (defeito 08/12/2026).
    throw err
  }

  return e.next()
}, 'lancamentos')
