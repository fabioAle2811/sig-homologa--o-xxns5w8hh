// Server-side route: POST /api/backend/v1/import-favorecidos
// Importação/reimportação dinâmica de favorecidos a partir de planilha/CSV tratada.
// Recebe JSON body: { "records": [ {...favorecido}, ... ] } (sem limite artificial, com guard de 28s).
//
// Regras de processamento:
// 1. Chave de upsert:
//    - Se `id` presente e não vazio: `$app.findRecordById('fornecedores', id)`
//    - Senão se `cnpj` presente e não vazio: `$app.findFirstRecordByData('fornecedores', 'cnpj', cnpj)`
//    - Senão se `nome` presente e não vazio: `$app.findFirstRecordByData('fornecedores', 'nome', nome)`
//    - Se nenhum match: cria novo registro
//
// 2. Processamento de `perfis`:
//    - Nomes separados por `;` (ex: "Cliente;Fornecedor;Funcionario") ou array
//    - Busca cada nome em `tipos_favorecido` (campo `nome`) via `$app.findFirstRecordByData('tipos_favorecido', 'nome', nomeTrim)`
//    - Monta array de IDs
//    - Deriva isFornecedor, isCliente, isFuncionario a partir dos nomes resolvidos (case-insensitive)
//    - Deriva perfis_display = nomes unidos por "; "
//
// 3. Processamento de `ativo`:
//    - "Sim" / "true" / true / 1 → true
//    - "Não" / "false" / false / 0 → false
//    - Ausente/indefinido → true
//
// 4. Processamento de `planos_contas`:
//    - String separada por `;` ou array. Converte para array de strings.
//
// 5. Selects: tipo_pessoa ('PF' | 'PJ'), tipo_chave_pix, tipo_vinculo, documento_padrao, meio_pagamento_padrao
//
// 6. Numéricos: prazo_pagamento, limite_credito, salario_base, tempo_entrega_medio (NaN -> null)
//
// 7. Data: data_admissao (string não vazia -> parse)
//
// 8. Textuais: trim, '—', '–', '-' -> ''
//
// 9. NUNCA gravar `tipo_favorecido` (legado).

routerAdd(
  'POST',
  '/backend/v1/import-favorecidos',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const body = e.requestInfo().body || {}
    const records = body.records && Array.isArray(body.records) ? body.records : []

    const deadline = Date.now() + 28000
    const col = $app.findCollectionByNameOrId('fornecedores')

    const errorsOut = []
    let created = 0
    let updated = 0
    let totalFail = 0

    // Inline helpers (PocketBase JSVM scoping)
    const toStr = (v) => {
      if (v === null || v === undefined) return ''
      const s = String(v).trim()
      if (s === '—' || s === '–' || s === '-') return ''
      return s
    }

    const parseBool = (v) => {
      if (v === undefined || v === null || v === '') return true
      if (typeof v === 'boolean') return v
      const s = String(v).trim().toLowerCase()
      if (
        s === 'true' ||
        s === 'sim' ||
        s === '1' ||
        s === 's' ||
        s === 'yes' ||
        s === 'y' ||
        s === 'ativo'
      )
        return true
      if (
        s === 'false' ||
        s === 'não' ||
        s === 'nao' ||
        s === '0' ||
        s === 'n' ||
        s === 'no' ||
        s === 'inativo'
      )
        return false
      return true
    }

    const parseNum = (v) => {
      if (v === null || v === undefined || v === '' || v === '—' || v === '–' || v === '-')
        return null
      let s = String(v).trim()
      // Remove possíveis símbolos monetários ou formatações simples
      s = s.replace(/R\$\s?/, '').replace(/\s/g, '')
      // Se tem formato brasileiro ex "1.500,50" -> "1500.50"
      if (s.indexOf(',') !== -1 && s.indexOf('.') !== -1) {
        s = s.replace(/\./g, '').replace(',', '.')
      } else if (s.indexOf(',') !== -1) {
        s = s.replace(',', '.')
      }
      const n = Number(s)
      return isNaN(n) ? null : n
    }

    const validateSelect = (v, allowed, defaultVal = '') => {
      const s = toStr(v)
      if (!s) return defaultVal
      for (let i = 0; i < allowed.length; i++) {
        if (s.toLowerCase() === allowed[i].toLowerCase()) {
          return allowed[i]
        }
      }
      return defaultVal
    }

    const TIPO_PESSOA_VALUES = ['PF', 'PJ']
    const TIPO_CHAVE_PIX_VALUES = ['CPF', 'CNPJ', 'Email', 'Telefone', 'Aleatória']
    const TIPO_VINCULO_VALUES = ['CLT', 'PJ', 'Freelancer']
    const DOCUMENTO_PADRAO_VALUES = ['Nota Fiscal', 'Recibo', 'RPA', 'Fatura', 'Holerite']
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

    // Cache local de tipos_favorecido para evitar queries repetidas dentro do lote
    const tipoFavorecidoMap = {}
    try {
      const allTipos = $app.findRecordsByFilter('tipos_favorecido', '', '', 500, 0)
      if (Array.isArray(allTipos)) {
        for (let t = 0; t < allTipos.length; t++) {
          const recTipo = allTipos[t]
          const tName = (recTipo.getString('nome') || '').trim()
          if (tName) {
            tipoFavorecidoMap[tName.toLowerCase()] = {
              id: recTipo.id,
              nome: tName,
            }
          }
        }
      }
    } catch (_) {}

    for (let i = 0; i < records.length; i++) {
      if (Date.now() > deadline) {
        errorsOut.push({
          rowIndex: i + 1,
          nome: '',
          reason: 'Tempo limite de processamento excedido para o lote (28s).',
        })
        totalFail++
        continue
      }

      const row = records[i] || {}
      const rowIndex = i + 1
      const rawNome = toStr(row.nome)
      const rawId = toStr(row.id)
      const rawCnpj = toStr(row.cnpj)

      if (!rawNome) {
        errorsOut.push({
          rowIndex: rowIndex,
          nome: '',
          reason: 'Nome do favorecido é obrigatório.',
        })
        totalFail++
        continue
      }

      try {
        // 1. Resolver perfis e flags
        let perfisNomes = []
        if (Array.isArray(row.perfis)) {
          for (let p = 0; p < row.perfis.length; p++) {
            const pStr = toStr(row.perfis[p])
            if (pStr) perfisNomes.push(pStr)
          }
        } else {
          const rawPerfis = toStr(row.perfis)
          if (rawPerfis) {
            const parts = rawPerfis.split(';')
            for (let p = 0; p < parts.length; p++) {
              const pStr = toStr(parts[p])
              if (pStr) perfisNomes.push(pStr)
            }
          }
        }

        const perfisIds = []
        const resolvedNames = []
        let isFornecedor = false
        let isCliente = false
        let isFuncionario = false

        for (let p = 0; p < perfisNomes.length; p++) {
          const pName = perfisNomes[p]
          const pLower = pName.toLowerCase()

          // Procura no cache ou no banco
          let tipoObj = tipoFavorecidoMap[pLower]
          if (!tipoObj) {
            try {
              const found = $app.findFirstRecordByData('tipos_favorecido', 'nome', pName)
              if (found) {
                tipoObj = { id: found.id, nome: (found.getString('nome') || pName).trim() }
                tipoFavorecidoMap[pLower] = tipoObj
              }
            } catch (_) {}
          }

          if (tipoObj) {
            if (perfisIds.indexOf(tipoObj.id) === -1) {
              perfisIds.push(tipoObj.id)
            }
            if (resolvedNames.indexOf(tipoObj.nome) === -1) {
              resolvedNames.push(tipoObj.nome)
            }
          } else {
            // Nome não cadastrado em tipos_favorecido, ainda guardamos para o display/flags
            if (resolvedNames.indexOf(pName) === -1) {
              resolvedNames.push(pName)
            }
          }

          if (pLower.indexOf('fornecedor') !== -1) isFornecedor = true
          if (pLower.indexOf('cliente') !== -1) isCliente = true
          if (pLower.indexOf('funcionario') !== -1 || pLower.indexOf('funcionário') !== -1)
            isFuncionario = true
        }

        // Se booleans vierem explícitos na linha, respeitar também
        if (row.isFornecedor === true || String(row.isFornecedor).toLowerCase() === 'true')
          isFornecedor = true
        if (row.isCliente === true || String(row.isCliente).toLowerCase() === 'true')
          isCliente = true
        if (row.isFuncionario === true || String(row.isFuncionario).toLowerCase() === 'true')
          isFuncionario = true

        const perfisDisplay = resolvedNames.length > 0 ? resolvedNames.join('; ') : ''

        // 2. Planos de contas
        let planos = []
        if (Array.isArray(row.planos_contas)) {
          for (let j = 0; j < row.planos_contas.length; j++) {
            const val = toStr(row.planos_contas[j])
            if (val) planos.push(val)
          }
        } else {
          const rawPlanos = toStr(row.planos_contas)
          if (rawPlanos) {
            const parts = rawPlanos.split(';')
            for (let j = 0; j < parts.length; j++) {
              const val = toStr(parts[j])
              if (val) planos.push(val)
            }
          }
        }

        // 3. Tipo pessoa
        let tipoPessoa = validateSelect(row.tipo_pessoa, TIPO_PESSOA_VALUES, '')
        if (!tipoPessoa) {
          const digits = (rawCnpj || '').replace(/\D/g, '')
          if (digits.length === 11) {
            tipoPessoa = 'PF'
          } else {
            tipoPessoa = 'PJ'
          }
        }

        // 4. Outros selects
        const tipoChavePix = validateSelect(row.tipo_chave_pix, TIPO_CHAVE_PIX_VALUES, '')
        const tipoVinculo = validateSelect(row.tipo_vinculo, TIPO_VINCULO_VALUES, '')
        const docPadrao = validateSelect(row.documento_padrao, DOCUMENTO_PADRAO_VALUES, '')
        const resolvedForma = resolveFormaPgto(row.meio_pagamento_padrao)
        const meioPagtoPadrao = resolvedForma.id
        if (resolvedForma.diverged && toStr(row.meio_pagamento_padrao)) {
          errorsOut.push({
            rowIndex: rowIndex,
            nome: rawNome,
            reason: `Meio de pagamento "${toStr(row.meio_pagamento_padrao)}" não encontrado em formas_pgto ativas. Campo deixado vazio.`,
          })
        }

        // 5. Data admissão
        let dataAdmissao = toStr(row.data_admissao)
        if (dataAdmissao) {
          // Normaliza formatos DD/MM/YYYY para YYYY-MM-DD se necessário
          if (/^\d{2}\/\d{2}\/\d{4}$/.test(dataAdmissao)) {
            const [d, m, y] = dataAdmissao.split('/')
            dataAdmissao = y + '-' + m + '-' + d
          }
        }

        // 6. Upsert matching
        let existing = null
        if (rawId) {
          try {
            existing = $app.findRecordById('fornecedores', rawId)
          } catch (_) {}
        }
        if (!existing && rawCnpj) {
          try {
            existing = $app.findFirstRecordByData('fornecedores', 'cnpj', rawCnpj)
          } catch (_) {}
        }
        if (!existing && rawNome) {
          try {
            existing = $app.findFirstRecordByData('fornecedores', 'nome', rawNome)
          } catch (_) {}
        }

        const targetRec = existing || new Record(col)

        // Atribuir campos
        targetRec.set('nome', rawNome)
        targetRec.set('cnpj', rawCnpj)
        targetRec.set('razao_social', toStr(row.razao_social))
        targetRec.set('codigo_externo', toStr(row.codigo_externo))
        targetRec.set('tipo_pessoa', tipoPessoa)
        targetRec.set('categoria_principal', toStr(row.categoria_principal))
        targetRec.set('contato', toStr(row.contato))
        targetRec.set('contato2', toStr(row.contato2))
        targetRec.set('email', toStr(row.email))
        targetRec.set('ativo', parseBool(row.ativo))
        targetRec.set('plano_contas_padrao', toStr(row.plano_contas_padrao))
        targetRec.set('planos_contas', planos)
        targetRec.set('documento_padrao', docPadrao)
        targetRec.set('meio_pagamento_padrao', meioPagtoPadrao)
        targetRec.set('logradouro', toStr(row.logradouro))
        targetRec.set('numero', toStr(row.numero))
        targetRec.set('complemento', toStr(row.complemento))
        targetRec.set('bairro', toStr(row.bairro))
        targetRec.set('cidade', toStr(row.cidade))
        targetRec.set('estado', toStr(row.estado))
        targetRec.set('cep', toStr(row.cep))
        targetRec.set('chave_pix', toStr(row.chave_pix))
        targetRec.set('tipo_chave_pix', tipoChavePix)
        targetRec.set('cod_banco', toStr(row.cod_banco))
        targetRec.set('banco', toStr(row.banco))
        targetRec.set('agencia', toStr(row.agencia))
        targetRec.set('digito_agencia', toStr(row.digito_agencia))
        targetRec.set('conta', toStr(row.conta))
        targetRec.set('digito', toStr(row.digito))
        targetRec.set('prazo_pagamento', parseNum(row.prazo_pagamento))
        targetRec.set('limite_credito', parseNum(row.limite_credito))
        targetRec.set('registrado_na_empresa', toStr(row.registrado_na_empresa))
        targetRec.set('codigo_do_funcionario', toStr(row.codigo_do_funcionario))
        targetRec.set('cargo', toStr(row.cargo))
        targetRec.set('data_admissao', dataAdmissao || null)
        targetRec.set('salario_base', parseNum(row.salario_base))
        targetRec.set('tipo_vinculo', tipoVinculo)
        targetRec.set('regra_de_rateio', toStr(row.regra_de_rateio))
        targetRec.set('observacao', toStr(row.observacao))
        targetRec.set('indicador_ie', toStr(row.indicador_ie))
        targetRec.set('inscricao_suframa', toStr(row.inscricao_suframa))
        targetRec.set('inscricao_estadual', toStr(row.inscricao_estadual))
        targetRec.set('inscricao_municipal', toStr(row.inscricao_municipal))
        targetRec.set('tempo_entrega_medio', parseNum(row.tempo_entrega_medio))

        // Perfis e flags derivadas
        targetRec.set('perfis', perfisIds)
        targetRec.set('isFornecedor', isFornecedor)
        targetRec.set('isCliente', isCliente)
        targetRec.set('isFuncionario', isFuncionario)
        targetRec.set(
          'perfis_display',
          perfisDisplay || (resolvedNames.length > 0 ? resolvedNames.join(', ') : 'Sem perfil'),
        )

        $app.save(targetRec)

        if (existing) {
          updated++
        } else {
          created++
        }
      } catch (err) {
        const reason = err && err.message ? err.message : 'Falha ao salvar registro.'
        errorsOut.push({
          rowIndex: rowIndex,
          nome: rawNome,
          reason: reason,
        })
        totalFail++
      }
    }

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
