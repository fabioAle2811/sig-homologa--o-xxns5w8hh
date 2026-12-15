// pocketbase/hooks/lancamentos_obrigatorios_gate.js
//
// POR QUE ESTE HOOK EXISTE (13/12/2026)
//
// Medido em produção (13/12 05:12:28): o POST /api/collections/lancamentos/records
// devolveu 400 com a mensagem "Failed to create record." — sem dizer qual campo.
// A causa: quando a gravação falha na validação do PocketBase SEM field errors,
// a resposta perde o detalhe. Os gates anteriores (habilita_lancamentos,
// aponta_folha, vinculo, recorrencia) apenas propagam esse erro e o registram
// como "erro inesperado", o que faz parecer bug deles quando na verdade é o
// schema recusando o payload.
//
// O QUE ESTE HOOK FAZ
// Antes do save, confere os campos obrigatórios da coleção `lancamentos` e, se
// faltar algum, recusa com 400 legível e um mapa de campo -> mensagem em
// português. O front (obterMensagemErroUnificada + FIELD_LABELS_PT_BR) já sabe
// renderizar `err.response.data` como "Vencimento: informe o vencimento...".
//
// REGRA: nunca inventar valor. Campo ausente é recusado com o nome do campo,
// não preenchido com um palpite (princípio: nenhum número parecido com o certo).
//
// JSVM Goja: toda a lógica INLINE no callback; e.next() em todo caminho de
// sucesso; o catch relança sempre (lei do Hades).

onRecordCreateRequest((e) => {
  try {
    var record = e.record
    if (!record) {
      return e.next()
    }

    function texto(campo) {
      var v = record.get(campo)
      if (v === null || v === undefined) return ''
      return String(v).trim()
    }

    function numeroPreenchido(campo) {
      var v = record.get(campo)
      if (v === null || v === undefined || v === '') return false
      return !isNaN(Number(v))
    }

    var faltando = {}

    if (!texto('data')) faltando.data = 'Informe a data do lançamento.'
    if (!texto('conta')) faltando.conta = 'Escolha a conta do plano de contas.'
    if (!numeroPreenchido('valor')) faltando.valor = 'Informe o valor do lançamento.'
    if (!texto('tipo')) faltando.tipo = 'Informe o tipo (crédito ou débito).'
    if (!texto('vencimento')) faltando.vencimento = 'Informe o vencimento do lançamento.'
    if (!texto('natureza')) {
      faltando.natureza = 'Informe a natureza (venda, insumo ou despesa).'
    }
    if (!texto('filial')) faltando.filial = 'Escolha a filial do lançamento.'

    var campos = []
    for (var k in faltando) {
      if (Object.prototype.hasOwnProperty.call(faltando, k)) campos.push(k)
    }

    if (campos.length > 0) {
      console.log(
        '[lancamentos_obrigatorios] bloqueado=true campos=' +
          campos.join(',') +
          ' origem=onRecordCreateRequest',
      )
      throw new BadRequestError(
        'Não foi possível salvar o lançamento: ' +
          campos.length +
          ' campo(s) obrigatório(s) em falta.',
        faltando,
      )
    }

    console.log('[lancamentos_obrigatorios] bloqueado=false origem=onRecordCreateRequest')
  } catch (err) {
    if (
      err instanceof BadRequestError ||
      (err && err.name === 'BadRequestError') ||
      (err && err.status === 400)
    ) {
      throw err
    }
    console.error('[lancamentos_obrigatorios] erro inesperado em onRecordCreateRequest:', err)
    // Lei do Hades: nunca engolir erro de gravação (200 vazio = "salvei" falso).
    throw err
  }

  return e.next()
}, 'lancamentos')
