// Server-side route: POST /api/backend/v1/fornecedores/import-batch
//
// Importação em lote de favorecidos a partir de uma exportação F360.
// Receione um JSON body: { "records": [ { ...favorecido }, ... ] } (máx 50).
//
// Para cada registro:
//  - Se `cnpj` não for vazio nem null, procura um registro existente com o
//    mesmo `cnpj`. Se existir, atualiza; senão, cria.
//  - Se `cnpj` for vazio ou null, sempre cria um novo registro.
//  - `ativo` é true para todos, exceto quando o registro trouxer ativo=false.
//
// Resposta 200 (parcial):
// { "totalReceived": number, "created": number, "updated": number,
//   "errors": [ { "rowIndex": number, "cnpj": string, "reason": string } ] }
//
// Resposta 500 somente quando o lote inteiro falha (nunca expõe stack trace).
routerAdd(
  'POST',
  '/backend/v1/fornecedores/import-batch',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const body = e.requestInfo().body || {}
    const records = body.records && Array.isArray(body.records) ? body.records : []

    // Overall 28-second timeout guard.
    const deadline = Date.now() + 28000

    const col = $app.findCollectionByNameOrId('fornecedores')

    const errorsOut = []
    let created = 0
    let updated = 0

    // Helper: robust string coercion (inline — see hook scoping rules).
    const toStr = (v) => {
      if (v === null || v === undefined) return ''
      if (v === '—' || v === '–' || v === '-') return ''
      return String(v).trim()
    }

    const isFalsey = (v) => {
      return v === false || v === 'false' || v === 'False' || v === 'FALSE' || v === 0
    }

    const validateSelect = (v, allowed) => {
      const s = toStr(v)
      for (let i = 0; i < allowed.length; i++) {
        if (s === allowed[i]) return s
      }
      return ''
    }

    const TIPO_PESSOA_VALUES = ['PF', 'PJ']
    const TIPO_FAVORECIDO_VALUES = ['Fornecedor', 'Cliente', 'Ambos']
    const TIPO_CHAVE_PIX_VALUES = ['CPF', 'CNPJ', 'Email', 'Telefone', 'Aleatória']

    // Cache local de formas_pgto ativas para resolver relation meio_pagamento_padrao
    const formasPgtoByName = {}
    const formasPgtoById = {}
    try {
      const allFormas = $app.findRecordsByFilter('formas_pgto', 'ativo = true', 'ordem', 200, 0)
      if (Array.isArray(allFormas)) {
        for (let f = 0; f < allFormas.length; f++) {
          const recF = allFormas[f]
          const fId = recF.id
          const fNome = (recF.getString('nome') || '').trim()
          formasPgtoById[fId] = fId
          if (fNome) {
            const norm = fNome
              .toLowerCase()
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
            formasPgtoByName[norm] = fId
            formasPgtoByName[fNome.toLowerCase()] = fId
          }
        }
      }
    } catch (_) {}

    const resolveFormaPgto = (val) => {
      const s = toStr(val).trim()
      if (!s) return { id: '', diverged: false }
      if (formasPgtoById[s]) return { id: s, diverged: false }
      const norm = s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
      if (formasPgtoByName[norm]) return { id: formasPgtoByName[norm], diverged: false }
      if (formasPgtoByName[s.toLowerCase()])
        return { id: formasPgtoByName[s.toLowerCase()], diverged: false }
      return { id: '', diverged: true }
    }

    let totalFail = 0

    for (let i = 0; i < records.length; i++) {
      // Timeout check.
      if (Date.now() > deadline) {
        errorsOut.push({
          rowIndex: i + 1,
          cnpj: '',
          reason: 'Tempo limite de processamento excedido para o lote.',
        })
        totalFail++
        continue
      }

      const row = records[i] || {}
      const rowIndex = i + 1

      try {
        const nome = toStr(row.nome)
        const cnpjRaw = toStr(row.cnpj)
        const cnpj = cnpjRaw

        // nome is required by the collection.
        if (nome === '') {
          errorsOut.push({
            rowIndex: rowIndex,
            cnpj: cnpj,
            reason: 'Nome do favorecido ausente.',
          })
          totalFail++
          continue
        }

        // tipo_pessoa — required, must be PF or PJ.
        let tipoPessoa = validateSelect(row.tipo_pessoa, TIPO_PESSOA_VALUES)
        if (tipoPessoa === '') {
          const digits = (cnpj || '').replace(/\D/g, '')
          if (digits.length === 11) {
            tipoPessoa = 'PF'
          } else {
            tipoPessoa = 'PJ'
          }
        }

        // tipo_favorecido — required, must be one of the allowed values.
        let tipoFavorecido = validateSelect(row.tipo_favorecido, TIPO_FAVORECIDO_VALUES)
        if (tipoFavorecido === '') {
          tipoFavorecido = 'Fornecedor'
        }

        // ativo — true unless explicitly false.
        const ativo = isFalsey(row.ativo) ? false : true

        // planos_contas — array; accept string (split by ;) or array.
        let planos = []
        if (Array.isArray(row.planos_contas)) {
          for (let j = 0; j < row.planos_contas.length; j++) {
            const p = toStr(row.planos_contas[j])
            if (p !== '') planos.push(p)
          }
        } else {
          const raw = toStr(row.planos_contas)
          if (raw !== '') {
            const parts = raw.split(';')
            for (let j = 0; j < parts.length; j++) {
              const p = (parts[j] || '').trim()
              if (p !== '' && p !== '—' && p !== '–' && p !== '-') {
                planos.push(p)
              }
            }
          }
        }

        const tipoChavePix = validateSelect(row.tipo_chave_pix, TIPO_CHAVE_PIX_VALUES)

        const rawMeio = toStr(row.meio_pagamento_padrao)
        const formaResolvida = resolveFormaPgto(rawMeio)
        if (formaResolvida.diverged && rawMeio) {
          errorsOut.push({
            rowIndex: rowIndex,
            cnpj: cnpj,
            reason: `Meio de pagamento "${rawMeio}" não encontrado em formas_pgto ativas. Campo deixado vazio.`,
          })
        }

        const payload = {
          nome: nome,
          cnpj: cnpj,
          razao_social: toStr(row.razao_social),
          codigo_externo: toStr(row.codigo_externo),
          contato: toStr(row.contato),
          contato2: toStr(row.contato2),
          email: toStr(row.email),
          plano_contas_padrao: toStr(row.plano_contas_padrao),
          tipo_pessoa: tipoPessoa,
          tipo_favorecido: tipoFavorecido,
          documento_padrao: '',
          meio_pagamento_padrao: formaResolvida.id,
          planos_contas: planos,
          logradouro: toStr(row.logradouro),
          numero: toStr(row.numero),
          complemento: toStr(row.complemento),
          bairro: toStr(row.bairro),
          cidade: toStr(row.cidade),
          estado: toStr(row.estado),
          cep: toStr(row.cep),
          chave_pix: toStr(row.chave_pix),
          tipo_chave_pix: tipoChavePix,
          cod_banco: toStr(row.cod_banco),
          banco: toStr(row.banco),
          agencia: toStr(row.agencia),
          digito_agencia: toStr(row.digito_agencia),
          conta: toStr(row.conta),
          digito: toStr(row.digito),
          registrado_na_empresa: toStr(row.registrado_na_empresa),
          codigo_do_funcionario: toStr(row.codigo_do_funcionario),
          regra_de_rateio: toStr(row.regra_de_rateio),
          observacao: toStr(row.observacao),
          ativo: ativo,
          tempo_entrega_medio: null,
          categoria_principal: null,
          inscricao_estadual: null,
          inscricao_municipal: null,
        }

        // Dedup by cnpj (only when non-empty).
        let existing = null
        if (cnpj !== '') {
          try {
            existing = $app.findFirstRecordByData('fornecedores', 'cnpj', cnpj)
          } catch (_) {}
        }

        if (existing) {
          existing.set('nome', payload.nome)
          existing.set('cnpj', payload.cnpj)
          existing.set('razao_social', payload.razao_social)
          existing.set('codigo_externo', payload.codigo_externo)
          existing.set('contato', payload.contato)
          existing.set('contato2', payload.contato2)
          existing.set('email', payload.email)
          existing.set('plano_contas_padrao', payload.plano_contas_padrao)
          existing.set('tipo_pessoa', payload.tipo_pessoa)
          existing.set('tipo_favorecido', payload.tipo_favorecido)
          existing.set('documento_padrao', payload.documento_padrao)
          existing.set('meio_pagamento_padrao', payload.meio_pagamento_padrao)
          existing.set('planos_contas', payload.planos_contas)
          existing.set('logradouro', payload.logradouro)
          existing.set('numero', payload.numero)
          existing.set('complemento', payload.complemento)
          existing.set('bairro', payload.bairro)
          existing.set('cidade', payload.cidade)
          existing.set('estado', payload.estado)
          existing.set('cep', payload.cep)
          existing.set('chave_pix', payload.chave_pix)
          existing.set('tipo_chave_pix', payload.tipo_chave_pix)
          existing.set('cod_banco', payload.cod_banco)
          existing.set('banco', payload.banco)
          existing.set('agencia', payload.agencia)
          existing.set('digito_agencia', payload.digito_agencia)
          existing.set('conta', payload.conta)
          existing.set('digito', payload.digito)
          existing.set('registrado_na_empresa', payload.registrado_na_empresa)
          existing.set('codigo_do_funcionario', payload.codigo_do_funcionario)
          existing.set('regra_de_rateio', payload.regra_de_rateio)
          existing.set('observacao', payload.observacao)
          existing.set('ativo', payload.ativo)
          existing.set('tempo_entrega_medio', null)
          existing.set('categoria_principal', null)
          existing.set('inscricao_estadual', null)
          existing.set('inscricao_municipal', null)
          $app.save(existing)
          updated++
        } else {
          const rec = new Record(col)
          rec.set('nome', payload.nome)
          rec.set('cnpj', payload.cnpj)
          rec.set('razao_social', payload.razao_social)
          rec.set('codigo_externo', payload.codigo_externo)
          rec.set('contato', payload.contato)
          rec.set('contato2', payload.contato2)
          rec.set('email', payload.email)
          rec.set('plano_contas_padrao', payload.plano_contas_padrao)
          rec.set('tipo_pessoa', payload.tipo_pessoa)
          rec.set('tipo_favorecido', payload.tipo_favorecido)
          rec.set('documento_padrao', payload.documento_padrao)
          rec.set('meio_pagamento_padrao', payload.meio_pagamento_padrao)
          rec.set('planos_contas', payload.planos_contas)
          rec.set('logradouro', payload.logradouro)
          rec.set('numero', payload.numero)
          rec.set('complemento', payload.complemento)
          rec.set('bairro', payload.bairro)
          rec.set('cidade', payload.cidade)
          rec.set('estado', payload.estado)
          rec.set('cep', payload.cep)
          rec.set('chave_pix', payload.chave_pix)
          rec.set('tipo_chave_pix', payload.tipo_chave_pix)
          rec.set('cod_banco', payload.cod_banco)
          rec.set('banco', payload.banco)
          rec.set('agencia', payload.agencia)
          rec.set('digito_agencia', payload.digito_agencia)
          rec.set('conta', payload.conta)
          rec.set('digito', payload.digito)
          rec.set('registrado_na_empresa', payload.registrado_na_empresa)
          rec.set('codigo_do_funcionario', payload.codigo_do_funcionario)
          rec.set('regra_de_rateio', payload.regra_de_rateio)
          rec.set('observacao', payload.observacao)
          rec.set('ativo', payload.ativo)
          rec.set('tempo_entrega_medio', null)
          rec.set('categoria_principal', null)
          rec.set('inscricao_estadual', null)
          rec.set('inscricao_municipal', null)
          $app.save(rec)
          created++
        }
      } catch (err) {
        const reason =
          err && err.message
            ? 'Falha ao gravar registro: ' + err.message
            : 'Falha ao gravar registro.'
        errorsOut.push({
          rowIndex: rowIndex,
          cnpj: '',
          reason: reason,
        })
        totalFail++
      }
    }

    // 500 only when the ENTIRE batch failed.
    if (records.length > 0 && created === 0 && updated === 0 && totalFail === records.length) {
      return e.json(500, {
        totalReceived: records.length,
        created: 0,
        updated: 0,
        errors: errorsOut,
      })
    }

    return e.json(200, {
      totalReceived: records.length,
      created: created,
      updated: updated,
      errors: errorsOut,
    })
  },
  $apis.requireAuth(),
)
