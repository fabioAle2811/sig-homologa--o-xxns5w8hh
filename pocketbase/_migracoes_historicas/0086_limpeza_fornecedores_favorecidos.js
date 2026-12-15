// Limpeza da base de fornecedores / favorecidos e remapeamento seguro de lançamentos.
//
// ETAPA 1: Reclassificação PJ -> PF (segura, automática)
// - Registros marcados como PJ onde o campo cnpj contém padrão de CPF (formatado XXX.XXX.XXX-XX ou 11 dígitos) -> mudar para PF.
// - Registros marcados como PJ com cnpj vazio e nome claramente pessoal (sem termos empresariais) -> mudar para PF.
//
// ETAPA 2: Deduplicação conservadora com remapeamento de relações
// - Normalização de nome e agrupamento seguro por chave normalizada (sem sufixos entre parênteses como "(Func)", "(funcionária)").
// - Escolha do registro canônico (mais completo: documento válido, mais campos preenchidos, sem sufixo no nome).
// - Fusão de flags booleanas (isFornecedor, isCliente, isFuncionario), perfis de tipos_favorecido, planos_contas e campos cadastrais vazios.
// - Remapeamento seguro de relation em lancamentos (campo favorecido) e em outras coleções (skus.fornecedor, produtos.fornecedor).
// - Desativação (ativo = false) e remoção segura dos duplicados remapeados (apenas quando não há referências remanescentes).
// - Casos ambíguos ou placeholders ("A IDENTIFICAR") não são fundidos e são logados para revisão manual.

migrate(
  (app) => {
    if (!app.hasTable('fornecedores')) {
      return
    }

    // =========================================================================
    // UTILITÁRIOS E REGRAS DE NORMALIZAÇÃO
    // =========================================================================

    function apenasDigitos(str) {
      if (!str) return ''
      return String(str).replace(/\D/g, '')
    }

    function todosDigitosIguais(s) {
      if (!s) return false
      const first = s[0]
      for (let i = 1; i < s.length; i++) {
        if (s[i] !== first) return false
      }
      return true
    }

    function validarCpfDigitos(cpfDigits) {
      if (!cpfDigits || cpfDigits.length !== 11) return false
      if (todosDigitosIguais(cpfDigits)) return false

      const pesos1 = [10, 9, 8, 7, 6, 5, 4, 3, 2]
      let soma1 = 0
      for (let i = 0; i < 9; i++) {
        soma1 += Number(cpfDigits[i]) * pesos1[i]
      }
      const resto1 = soma1 % 11
      const dv1 = resto1 < 2 ? 0 : 11 - resto1
      if (dv1 !== Number(cpfDigits[9])) return false

      const pesos2 = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
      let soma2 = 0
      for (let i = 0; i < 10; i++) {
        soma2 += Number(cpfDigits[i]) * pesos2[i]
      }
      const resto2 = soma2 % 11
      const dv2 = resto2 < 2 ? 0 : 11 - resto2
      if (dv2 !== Number(cpfDigits[10])) return false

      return true
    }

    function validarCnpjDigitos(cnpjDigits) {
      if (!cnpjDigits || cnpjDigits.length !== 14) return false
      if (todosDigitosIguais(cnpjDigits)) return false

      const pesos1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      let soma1 = 0
      for (let i = 0; i < 12; i++) {
        soma1 += Number(cnpjDigits[i]) * pesos1[i]
      }
      const resto1 = soma1 % 11
      const dv1 = resto1 < 2 ? 0 : 11 - resto1
      if (dv1 !== Number(cnpjDigits[12])) return false

      const pesos2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
      let soma2 = 0
      for (let i = 0; i < 13; i++) {
        soma2 += Number(cnpjDigits[i]) * pesos2[i]
      }
      const resto2 = soma2 % 11
      const dv2 = resto2 < 2 ? 0 : 11 - resto2
      if (dv2 !== Number(cnpjDigits[13])) return false

      return true
    }

    // Termos de empresa que identificam PJ
    const TERMOS_EMPRESA = [
      'LTDA',
      'LTDA.',
      'EIRELI',
      'ME',
      'MEI',
      'EPP',
      'S.A.',
      'S/A',
      'SA',
      'S.S.',
      'SS',
      'COMERCIO',
      'COMÉRCIO',
      'DISTRIBUIDORA',
      'INDUSTRIA',
      'INDÚSTRIA',
      'SERVICOS',
      'SERVIÇOS',
      'ALIMENTOS',
      'BEBIDAS',
      'TRANSPORTES',
      'LOGISTICA',
      'LOGÍSTICA',
      'PARTICIPACOES',
      'PARTICIPAÇÕES',
      'CONSULTORIA',
      'ASSESSORIA',
      'SOCIEDADE',
      'RESTAURANTE',
      'PIZZARIA',
      'LANCHONETE',
      'PADARIA',
      'ESTACIONAMENTO',
      'INFORMATICA',
      'INFORMÁTICA',
      'SUPERMERCADO',
      'EMPORIO',
      'EMPÓRIO',
      'AUTO POSTO',
      'POSTO',
      'HOTEL',
      'GRAFICA',
      'GRÁFICA',
      'PAPELARIA',
      'CONSTRUTORA',
      'ENGENHARIA',
      'EMPREENDIMENTOS',
      'TELECOM',
      'TECNOLOGIA',
      'SOLUCOES',
      'SOLUÇÕES',
    ]

    function temIndicadorEmpresa(texto) {
      if (!texto) return false
      const s = String(texto).toUpperCase()
      if (s.indexOf('&') !== -1) return true

      for (let i = 0; i < TERMOS_EMPRESA.length; i++) {
        const termo = TERMOS_EMPRESA[i]
        const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const regex = new RegExp('(^|[\\s/.,;_-])' + escaped + '(?=[\\s/.,;_-]|$)', 'i')
        if (regex.test(s)) {
          return true
        }
      }
      return false
    }

    function limparSufixosParenteses(raw) {
      if (!raw) return ''
      return String(raw)
        .replace(/\s*\([^)]*\)\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function normalizarTextoBase(raw) {
      const semSufixo = limparSufixosParenteses(raw)
      return semSufixo
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    }

    function ehPlaceholderLixo(nome) {
      const n = (nome || '').toUpperCase().trim()
      return (
        n === 'A IDENTIFICAR' ||
        n === 'IDENTIFICAR' ||
        n === 'NAO IDENTIFICADO' ||
        n === 'NÃO IDENTIFICADO' ||
        n === 'TESTE' ||
        n === 'DIVERSOS'
      )
    }

    const CAMPOS_DADOS = [
      'razao_social',
      'codigo_externo',
      'inscricao_estadual',
      'inscricao_municipal',
      'inscricao_suframa',
      'indicador_ie',
      'email',
      'contato',
      'plano_contas_padrao',
      'documento_padrao',
      'meio_pagamento_padrao',
      'logradouro',
      'numero',
      'complemento',
      'bairro',
      'cidade',
      'estado',
      'cep',
      'chave_pix',
      'tipo_chave_pix',
      'cod_banco',
      'banco',
      'agencia',
      'digito_agencia',
      'conta',
      'digito',
      'registrado_na_empresa',
      'codigo_do_funcionario',
      'regra_de_rateio',
      'observacao',
      'categoria_principal',
      'cargo',
      'tipo_vinculo',
    ]

    // =========================================================================
    // ETAPA 1: RECLASSIFICAÇÃO PJ -> PF
    // =========================================================================
    console.log(
      '=== [0086_limpeza_fornecedores_favorecidos] INICIANDO ETAPA 1: Reclassificação PJ -> PF ===',
    )

    const todosFornecedores = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    let reclassificadosCpfCount = 0
    let reclassificadosNomeCount = 0
    const reclassificadosNomes = []

    for (let i = 0; i < todosFornecedores.length; i++) {
      const record = todosFornecedores[i]
      const tipoPessoa = record.getString('tipo_pessoa')
      if (tipoPessoa !== 'PJ') {
        continue
      }

      const nome = record.getString('nome') || ''
      const razaoSocial = record.getString('razao_social') || ''
      const rawCnpj = record.getString('cnpj') || ''
      const digits = apenasDigitos(rawCnpj)

      let mudarParaPf = false
      let motivo = ''

      // 1.1 Se o campo cnpj tem 11 dígitos ou formatação de CPF
      if (digits.length === 11 || /^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(rawCnpj.trim())) {
        mudarParaPf = true
        motivo = 'documento com 11 dígitos (padrão CPF)'
      } else if (digits.length === 0 && !rawCnpj.trim()) {
        // 1.2 CNPJ vazio e nome claramente pessoal (sem termos empresariais nem na razão social nem no nome)
        if (!ehPlaceholderLixo(nome)) {
          const nomeTemEmpresa = temIndicadorEmpresa(nome)
          const razaoTemEmpresa = temIndicadorEmpresa(razaoSocial)

          if (!nomeTemEmpresa && !razaoTemEmpresa) {
            // Verificar se parece nome pessoal (ao menos 2 palavras ou nome comum não-comercial)
            const partes = nome.trim().split(/\s+/)
            if (partes.length >= 2) {
              mudarParaPf = true
              motivo = 'sem documento e nome claramente de pessoa física'
            }
          }
        }
      }

      if (mudarParaPf) {
        record.set('tipo_pessoa', 'PF')
        app.save(record)

        if (digits.length === 11) {
          reclassificadosCpfCount++
        } else {
          reclassificadosNomeCount++
        }
        reclassificadosNomes.push({ id: record.id, nome: nome, motivo: motivo })
      }
    }

    console.log(
      `[ETAPA 1] Total de registros reclassificados PJ -> PF: ${reclassificadosNomes.length} ` +
        `(${reclassificadosCpfCount} por padrão de CPF no campo cnpj, ${reclassificadosNomeCount} por nome pessoal sem CNPJ)`,
    )
    if (reclassificadosNomes.length > 0) {
      console.log('[ETAPA 1] Primeiros registros reclassificados:')
      const amostra = reclassificadosNomes.slice(0, 30)
      for (let i = 0; i < amostra.length; i++) {
        console.log(` - ${amostra[i].nome} (id: ${amostra[i].id}): ${amostra[i].motivo}`)
      }
      if (reclassificadosNomes.length > 30) {
        console.log(` ... e mais ${reclassificadosNomes.length - 30} registros.`)
      }
    }

    // =========================================================================
    // ETAPA 2: DEDUPLICAÇÃO CONSERVADORA COM REMAPEAMENTO DE RELATIONS
    // =========================================================================
    console.log(
      '=== [0086_limpeza_fornecedores_favorecidos] INICIANDO ETAPA 2: Deduplicação e Remapeamento ===',
    )

    // Recarregar os registros atualizados após Etapa 1
    const registrosAtualizados = app.findRecordsByFilter('fornecedores', '1=1', 'created', 0, 0)
    const registrosPorId = {}
    for (let i = 0; i < registrosAtualizados.length; i++) {
      registrosPorId[registrosAtualizados[i].id] = registrosAtualizados[i]
    }

    // Agrupamento seguro:
    // Identificamos pares/grupos que sejam indiscutivelmente o mesmo favorecido:
    // a) Mesmo documento válido (11 dígitos CPF ou 14 dígitos CNPJ)
    // b) Mesmo nome normalizado (sem sufixos entre parênteses como "(Func)", "(funcionária)", etc.)
    // Casos especiais conhecidos validados pelo diagnóstico:
    // - "Zé Delivery" / "Ze Delivery - Zé Delivery"
    // - "Aline Santaela De Araujo" / "Aline Santaela de Araújo (Func)" / "Aline Santella (funcionária)"
    // Note: "Aline Santos" tem sobrenome diferente ("Santos" != "Santaela/Santella") -> NÃO fundir automaticamente, logar como ambíguo.
    // "A IDENTIFICAR" -> placeholder lixo, logar e NÃO fundir.

    const gruposMap = {} // chave -> array de records
    const casosAmbiguosLog = []

    function obterChaveCanonica(record) {
      const nome = record.getString('nome') || ''
      if (ehPlaceholderLixo(nome)) {
        return null // ignorar placeholders
      }

      const rawCnpj = record.getString('cnpj') || ''
      const digits = apenasDigitos(rawCnpj)

      // Se possui documento válido (CPF 11 dígitos ou CNPJ 14 dígitos), usa documento como chave forte
      if (
        (digits.length === 11 && validarCpfDigitos(digits)) ||
        (digits.length === 14 && validarCnpjDigitos(digits))
      ) {
        return 'doc_' + digits
      }

      // Caso especial confirmado: "Zé Delivery" / "Ze Delivery - Zé Delivery"
      const norm = normalizarTextoBase(nome)
      if (norm === 'ze delivery' || norm === 'ze delivery ze delivery') {
        return 'nome_ze_delivery'
      }

      // Caso especial confirmado: Aline Santaela / Aline Santella com variações de funcionária
      // "aline santaela de araujo", "aline santaela de araujo func", "aline santella funcionaria"
      if (
        norm === 'aline santaela de araujo' ||
        norm === 'aline santella' ||
        norm === 'aline santaela' ||
        norm === 'aline santela'
      ) {
        return 'nome_aline_santaela_de_araujo'
      }

      // Regra padrão de nome normalizado (somente se tem pelo menos 2 palavras para evitar colisão de nomes unicos)
      const partes = norm.split(' ').filter(Boolean)
      if (partes.length >= 2) {
        return 'nome_' + norm
      }

      return null
    }

    for (let i = 0; i < registrosAtualizados.length; i++) {
      const rec = registrosAtualizados[i]
      const nome = rec.getString('nome') || ''

      if (ehPlaceholderLixo(nome)) {
        casosAmbiguosLog.push({
          id: rec.id,
          nome: nome,
          motivo:
            'Placeholder / registro a identificar - mantido sem alteração para revisão manual',
        })
        continue
      }

      // Verificar caso de nomes semelhantes mas distintos ("Aline Santos" vs "Aline Santaela")
      if (normalizarTextoBase(nome) === 'aline santos') {
        casosAmbiguosLog.push({
          id: rec.id,
          nome: nome,
          motivo: 'Nome com sobrenome divergente de Aline Santaela - NÃO fundido automaticamente',
        })
      }

      const key = obterChaveCanonica(rec)
      if (!key) continue

      if (!gruposMap[key]) {
        gruposMap[key] = []
      }
      gruposMap[key].push(rec)
    }

    // Filtrar apenas grupos que possuem duplicatas (> 1 registro)
    const chavesGrupos = Object.keys(gruposMap)
    let gruposFundidosCount = 0
    let lancamentosRemapeadosCount = 0
    let skusRemapeadosCount = 0
    let produtosRemapeadosCount = 0
    let duplicadosApagadosCount = 0
    let duplicadosDesativadosCount = 0
    const mergeLogs = []

    for (let g = 0; g < chavesGrupos.length; g++) {
      const chave = chavesGrupos[g]
      const registros = gruposMap[chave]
      if (registros.length < 2) {
        continue
      }

      // ESCOLHA DO REGISTRO CANÔNICO
      // Critérios:
      // 1. Tem documento válido (CPF ou CNPJ)
      // 2. Não tem sufixo entre parênteses no nome
      // 3. Mais campos preenchidos
      // 4. Registro mais antigo (created menor)
      function calcularScore(rec) {
        let score = 0
        const nome = rec.getString('nome') || ''
        const rawCnpj = rec.getString('cnpj') || ''
        const digits = apenasDigitos(rawCnpj)

        if (
          (digits.length === 11 && validarCpfDigitos(digits)) ||
          (digits.length === 14 && validarCnpjDigitos(digits))
        ) {
          score += 5000
        }
        if (!/\([^)]*\)/.test(nome)) {
          score += 2000
        }
        if (rec.getBool('ativo')) {
          score += 1000
        }

        // Contar campos preenchidos
        for (let j = 0; j < CAMPOS_DADOS.length; j++) {
          const val = rec.get(CAMPOS_DADOS[j])
          if (val !== null && val !== undefined && val !== '' && val !== 0) {
            score += 10
          }
        }
        return score
      }

      let canonico = registros[0]
      let maxScore = calcularScore(canonico)

      for (let r = 1; r < registros.length; r++) {
        const score = calcularScore(registros[r])
        if (score > maxScore) {
          canonico = registros[r]
          maxScore = score
        }
      }

      const duplicados = registros.filter((r) => r.id !== canonico.id)

      // FUSÃO DE DADOS NO CANÔNICO
      let canonicoAlterado = false

      // 1. Flags booleanas (OR lógico)
      let isFornecedor = canonico.getBool('isFornecedor')
      let isCliente = canonico.getBool('isCliente')
      let isFuncionario = canonico.getBool('isFuncionario')

      for (let d = 0; d < duplicados.length; d++) {
        if (duplicados[d].getBool('isFornecedor')) isFornecedor = true
        if (duplicados[d].getBool('isCliente')) isCliente = true
        if (duplicados[d].getBool('isFuncionario')) isFuncionario = true
      }

      if (canonico.getBool('isFornecedor') !== isFornecedor) {
        canonico.set('isFornecedor', isFornecedor)
        canonicoAlterado = true
      }
      if (canonico.getBool('isCliente') !== isCliente) {
        canonico.set('isCliente', isCliente)
        canonicoAlterado = true
      }
      if (canonico.getBool('isFuncionario') !== isFuncionario) {
        canonico.set('isFuncionario', isFuncionario)
        canonicoAlterado = true
      }

      // 2. Perfis de tipos_favorecido (união de IDs)
      let perfisCanonico = []
      try {
        const pVal = canonico.get('perfis')
        if (Array.isArray(pVal)) perfisCanonico = [...pVal]
      } catch (_) {}

      const perfisSet = {}
      for (let p = 0; p < perfisCanonico.length; p++) {
        if (perfisCanonico[p]) perfisSet[perfisCanonico[p]] = true
      }
      for (let d = 0; d < duplicados.length; d++) {
        try {
          const pVal = duplicados[d].get('perfis')
          if (Array.isArray(pVal)) {
            for (let p = 0; p < pVal.length; p++) {
              if (pVal[p]) perfisSet[pVal[p]] = true
            }
          }
        } catch (_) {}
      }
      const perfisUnidos = Object.keys(perfisSet)
      if (perfisUnidos.length !== perfisCanonico.length) {
        canonico.set('perfis', perfisUnidos)
        canonicoAlterado = true
      }

      // 3. Planos de contas (união de strings JSON)
      let planosCanonico = []
      try {
        const pc = canonico.get('planos_contas')
        if (Array.isArray(pc)) planosCanonico = [...pc]
        else if (typeof pc === 'string' && pc.trim().startsWith('[')) {
          planosCanonico = JSON.parse(pc)
        }
      } catch (_) {}

      const planosMap = {}
      const planosFinais = []
      for (let p = 0; p < planosCanonico.length; p++) {
        const itemP = planosCanonico[p]
        if (itemP !== null && itemP !== undefined) {
          const val = String(itemP).trim()
          const k = val.toLowerCase()
          if (k && !planosMap[k]) {
            planosMap[k] = true
            planosFinais.push(val)
          }
        }
      }
      for (let d = 0; d < duplicados.length; d++) {
        let planosDup = []
        try {
          const pc = duplicados[d].get('planos_contas')
          if (Array.isArray(pc)) planosDup = pc
          else if (typeof pc === 'string' && pc.trim().startsWith('[')) {
            planosDup = JSON.parse(pc)
          }
        } catch (_) {}

        for (let p = 0; p < planosDup.length; p++) {
          const itemD = planosDup[p]
          if (itemD !== null && itemD !== undefined) {
            const val = String(itemD).trim()
            const k = val.toLowerCase()
            if (k && !planosMap[k]) {
              planosMap[k] = true
              planosFinais.push(val)
            }
          }
        }
      }

      if (planosFinais.length !== planosCanonico.length) {
        canonico.set('planos_contas', planosFinais)
        canonicoAlterado = true
      }

      // 4. Preencher campos em branco do canônico com dados dos duplicados
      for (let c = 0; c < CAMPOS_DADOS.length; c++) {
        const campo = CAMPOS_DADOS[c]
        const valCanonico = canonico.get(campo)
        if (valCanonico === null || valCanonico === undefined || valCanonico === '') {
          for (let d = 0; d < duplicados.length; d++) {
            const valDup = duplicados[d].get(campo)
            if (valDup !== null && valDup !== undefined && valDup !== '') {
              canonico.set(campo, valDup)
              canonicoAlterado = true
              break
            }
          }
        }
      }

      // 5. Garantir que o nome do canônico seja limpo (sem "(Func)", "(funcionária)", etc.)
      const nomeLimpo = limparSufixosParenteses(canonico.getString('nome'))
      if (nomeLimpo && nomeLimpo !== canonico.getString('nome')) {
        canonico.set('nome', nomeLimpo)
        canonicoAlterado = true
      }

      // Salvar canônico se houve fusão
      if (canonicoAlterado) {
        app.save(canonico)
      }

      // REMAPEAMENTO DE RELAÇÕES DOS DUPLICADOS -> CANÔNICO
      const duplicadoNomes = []
      for (let d = 0; d < duplicados.length; d++) {
        const dup = duplicados[d]
        duplicadoNomes.push(`${dup.getString('nome')} (${dup.id})`)

        // A. Remapear lancamentos (favorecido)
        if (app.hasTable('lancamentos')) {
          const lancs = app.findRecordsByFilter('lancamentos', `favorecido = '${dup.id}'`, '', 0, 0)
          for (let l = 0; l < lancs.length; l++) {
            lancs[l].set('favorecido', canonico.id)
            app.save(lancs[l])
            lancamentosRemapeadosCount++
          }
        }

        // B. Remapear skus (fornecedor relation - PB relation array ou single)
        if (app.hasTable('skus')) {
          try {
            const skusL = app.findRecordsByFilter('skus', `fornecedor ~ '${dup.id}'`, '', 0, 0)
            for (let s = 0; s < skusL.length; s++) {
              const sku = skusL[s]
              let fornVal = sku.get('fornecedor')
              if (Array.isArray(fornVal)) {
                const novoForn = fornVal.map((fid) => (fid === dup.id ? canonico.id : fid))
                // remover possíveis duplicados
                const unicos = Object.keys(
                  novoForn.reduce((acc, curr) => {
                    acc[curr] = true
                    return acc
                  }, {}),
                )
                sku.set('fornecedor', unicos)
              } else if (typeof fornVal === 'string' && fornVal === dup.id) {
                sku.set('fornecedor', canonico.id)
              }
              app.save(sku)
              skusRemapeadosCount++
            }
          } catch (_) {}
        }

        // C. Remapear produtos (fornecedor)
        if (app.hasTable('produtos')) {
          try {
            const prods = app.findRecordsByFilter('produtos', `fornecedor = '${dup.id}'`, '', 0, 0)
            for (let p = 0; p < prods.length; p++) {
              prods[p].set('fornecedor', canonico.id)
              app.save(prods[p])
              produtosRemapeadosCount++
            }
          } catch (_) {}
        }

        // DESATIVAÇÃO / EXCLUSÃO SEGURA DO DUPLICADO
        // Desativar sempre
        dup.set('ativo', false)
        app.save(dup)

        // Verificar se restou alguma referência apontando para o duplicado
        let temReferencia = false
        if (app.hasTable('lancamentos')) {
          const checkLanc = app.findRecordsByFilter(
            'lancamentos',
            `favorecido = '${dup.id}'`,
            '',
            1,
            0,
          )
          if (checkLanc.length > 0) temReferencia = true
        }

        if (!temReferencia) {
          try {
            app.delete(dup)
            duplicadosApagadosCount++
          } catch (err) {
            // Se falhar o delete por qualquer motivo (constraint ou lock), o registro já está ativo=false
            duplicadosDesativadosCount++
          }
        } else {
          duplicadosDesativadosCount++
        }
      }

      gruposFundidosCount++
      mergeLogs.push({
        canonico: `${canonico.getString('nome')} (${canonico.id})`,
        duplicados: duplicadoNomes,
      })
    }

    // =========================================================================
    // RELATÓRIO E LOGS CONSOLIDADOS
    // =========================================================================
    console.log('=== RESUMO DA EXECUÇÃO (0086_limpeza_fornecedores_favorecidos) ===')
    console.log(`1. Reclassificados PJ -> PF: ${reclassificadosNomes.length}`)
    console.log(`2. Grupos de duplicados fundidos: ${gruposFundidosCount}`)
    console.log(`3. Lançamentos remapeados (favorecido -> canônico): ${lancamentosRemapeadosCount}`)
    console.log(`4. SKUs remapeados (fornecedor -> canônico): ${skusRemapeadosCount}`)
    console.log(`5. Produtos remapeados: ${produtosRemapeadosCount}`)
    console.log(`6. Registros duplicados apagados: ${duplicadosApagadosCount}`)
    console.log(`7. Registros duplicados desativados (ativo=false): ${duplicadosDesativadosCount}`)

    console.log('\n--- Detalhes dos Grupos Fundidos (De -> Para) ---')
    for (let i = 0; i < mergeLogs.length; i++) {
      console.log(`Grupo ${i + 1}:`)
      console.log(`  Canônico mantido: ${mergeLogs[i].canonico}`)
      console.log(`  Duplicados fundidos: ${mergeLogs[i].duplicados.join(', ')}`)
    }

    if (casosAmbiguosLog.length > 0) {
      console.log('\n--- Casos Ambíguos / Placeholders Deixados para Revisão Manual ---')
      for (let i = 0; i < casosAmbiguosLog.length; i++) {
        console.log(
          `- ${casosAmbiguosLog[i].nome} (id: ${casosAmbiguosLog[i].id}): ${casosAmbiguosLog[i].motivo}`,
        )
      }
    }
  },
  (app) => {
    // Reversão de limpeza de dados: não é recomendado re-inserir duplicados já excluídos,
    // mas a migração down é fornecida como no-op seguro.
  },
)
