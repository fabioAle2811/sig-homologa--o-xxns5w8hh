// Hook: Salvar exemplo de extração validado pelo usuário em modelos_importacao
// Endpoint: POST /backend/v1/import/nfe-pdf/exemplo

routerAdd('POST', '/backend/v1/import/nfe-pdf/exemplo', async (e) => {
  if (!e.auth) {
    return e.json(401, { message: 'Nao autorizado' })
  }

  try {
    let body
    try {
      const info = e.requestInfo()
      body =
        (info && info.body) ||
        (e.request && typeof e.request.json === 'function' ? await e.request.json() : null)
    } catch (_) {
      return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
    }

    if (!body || typeof body !== 'object') {
      return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
    }

    const hashDocumento = typeof body.hash_documento === 'string' ? body.hash_documento.trim() : ''
    const tipoDocumento = typeof body.tipo_documento === 'string' ? body.tipo_documento.trim() : ''
    const chaveEmitente = typeof body.chave_emitente === 'string' ? body.chave_emitente.trim() : ''
    const envelope = body.envelope

    // Validações dos campos obrigatórios
    // hash_documento deve ser um hex de 64 caracteres (SHA-256)
    const isSha256 = /^[a-fA-F0-9]{64}$/.test(hashDocumento)
    if (!hashDocumento || !isSha256) {
      return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
    }

    if (!tipoDocumento) {
      return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
    }

    if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
      return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
    }

    if (!Array.isArray(envelope.itens) || envelope.itens.length === 0) {
      return e.json(400, {
        message: 'Nao foi possivel salvar o exemplo de extracao: o documento nao possui itens.',
      })
    }

    const colModelos = $app.findCollectionByNameOrId('modelos_importacao')

    let existingRecord = null
    try {
      existingRecord = $app.findFirstRecordByData(
        'modelos_importacao',
        'hash_documento',
        hashDocumento,
      )
    } catch (_) {
      existingRecord = null
    }

    if (existingRecord) {
      existingRecord.set('envelope_json', envelope)
      existingRecord.set('tipo_documento', tipoDocumento)
      if (chaveEmitente) {
        existingRecord.set('chave_emitente', chaveEmitente)
      }
      existingRecord.set('validado', true)
      const currentUso = existingRecord.getInt('uso_count') || 0
      existingRecord.set('uso_count', currentUso + 1)
      $app.save(existingRecord)
    } else {
      const newRecord = new Record(colModelos)
      newRecord.set('hash_documento', hashDocumento)
      newRecord.set('tipo_documento', tipoDocumento)
      if (chaveEmitente) {
        newRecord.set('chave_emitente', chaveEmitente)
      }
      newRecord.set('envelope_json', envelope)
      newRecord.set('validado', true)
      newRecord.set('uso_count', 1)
      $app.save(newRecord)
    }

    // PART 2: Template-building step
    // Tenta construir ou atualizar o template determinístico correspondente em templates_importacao
    try {
      let textoExtraido = ''

      // 1. Localizar o job cujo hash_documento bate com o exemplo
      try {
        const jobs = $app.findRecordsByFilter(
          'pdf_import_jobs',
          'result ~ \'"hash_documento":"' + hashDocumento.replace(/'/g, "\\'") + '"\'',
          '-created',
          1,
          0,
        )
        if (jobs && jobs.length > 0) {
          const res = jobs[0].get('result') || {}
          if (res && typeof res.texto_extraido === 'string') {
            textoExtraido = res.texto_extraido.trim()
          }
        }
      } catch (errFindJob) {
        console.warn('[nfe-pdf-exemplo] Erro ao buscar pdf_import_jobs por hash:', errFindJob)
      }

      // Se texto_extraido estiver vazio, ignora silenciosamente (ex: documento escaneado/imagem)
      if (textoExtraido && textoExtraido.length > 0) {
        // 2. Normalizar assinatura_layout: remover dígitos, espaços e pontuações, manter apenas letras, primeiros 200 caracteres
        const lettersOnly = textoExtraido.replace(/[^a-zA-ZÀ-ÿ]/g, '')
        const assinaturaLayout = lettersOnly.slice(0, 200)

        if (assinaturaLayout.length > 0) {
          // Determinar chave_emitente efetiva (CNPJ limpo ou assinaturaLayout quando ausente)
          let emitCnpjDigits = chaveEmitente.replace(/\D/g, '')
          if (!emitCnpjDigits && envelope && envelope.emitente_cnpj) {
            emitCnpjDigits = String(envelope.emitente_cnpj).replace(/\D/g, '')
          }
          const effectiveChave = emitCnpjDigits || assinaturaLayout

          // 3. Heurística de ancoragem para mapear campos do envelope ao texto
          const campos = {}

          function escapeRegExp(s) {
            return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
          }

          // Helper para encontrar âncora que precede o valor no texto
          function findAnchorForValue(valStr, capturePattern) {
            if (!valStr || typeof valStr !== 'string') return null
            const trimmedVal = valStr.trim()
            if (trimmedVal.length === 0) return null

            const valIdx = textoExtraido.indexOf(trimmedVal)
            if (valIdx === -1) return null

            // Analisar a janela de texto antes do valor (até 80 caracteres)
            const windowStart = Math.max(0, valIdx - 80)
            const preceding = textoExtraido.substring(windowStart, valIdx)

            // Extrair potenciais labels terminados em ':', quebra de linha ou delimitadores conhecidos
            const labelCandidates = [
              // Rótulos específicos comuns de guias e boletos
              'Valor Total do Documento',
              'Valor Total',
              'Total do Documento',
              'Data de Vencimento',
              'Vencimento',
              'Data do Vencimento',
              'Numero do Documento',
              'Número do Documento',
              'No do Documento',
              'Nº do Documento',
              'Numero da NF',
              'Número da NF',
              'Razao Social',
              'Razão Social',
              'Nome/Razao Social',
              'Nome / Razão Social',
              'Nome do Beneficiario',
              'Beneficiario',
              'Beneficiário',
              'Contribuinte',
              'Nome do Contribuinte',
              'Data de Emissao',
              'Data de Emissão',
              'Emissao',
              'Emissão',
              'Periodo de Apuracao',
              'Período de Apuração',
              'Competencia',
              'Competência',
              'Linha Digitavel',
              'Linha Digitável',
              'Codigo de Barras',
              'Código de Barras',
            ]

            let foundLabel = null
            for (let i = 0; i < labelCandidates.length; i++) {
              const cand = labelCandidates[i]
              const candIdx = preceding.lastIndexOf(cand)
              if (candIdx !== -1) {
                // Rótulo deve estar bem próximo do valor (dentro dos últimos 50 caracteres)
                if (preceding.length - candIdx <= 50) {
                  foundLabel = cand
                  break
                }
              }
            }

            // Se nenhum rótulo conhecido bateu, tentar extrair a última palavra/rótulo que antecede ':' ou quebra de linha
            if (!foundLabel) {
              const colonMatch = preceding.match(/([A-Za-zÀ-ÿ\s/.-]{3,35}):\s*$/)
              if (colonMatch && colonMatch[1]) {
                const cand = colonMatch[1].trim()
                if (cand.length >= 3) {
                  foundLabel = cand
                }
              }
            }

            if (!foundLabel) {
              const lineMatch = preceding.match(/\n([A-Za-zÀ-ÿ\s/.-]{3,35})\s*$/)
              if (lineMatch && lineMatch[1]) {
                const cand = lineMatch[1].trim()
                if (cand.length >= 3) {
                  foundLabel = cand
                }
              }
            }

            if (foundLabel) {
              return {
                anchor: foundLabel,
                pattern: capturePattern || '([^\\n\\r]+)',
              }
            }
            return null
          }

          // 3.1 valor_total_nf
          const rawTotalNum =
            typeof envelope.valor_total_nf === 'number'
              ? envelope.valor_total_nf
              : typeof envelope.valor_total === 'number'
                ? envelope.valor_total
                : parseFloat(
                    String(envelope.valor_total_nf || envelope.valor_total || '0').replace(
                      ',',
                      '.',
                    ),
                  )
          if (rawTotalNum && !isNaN(rawTotalNum) && rawTotalNum > 0) {
            // Formatos possíveis no texto brasileiro: "21.526,47" ou "21526,47" ou "123,45"
            const brFormater = rawTotalNum.toLocaleString('pt-BR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })
            const totalRule =
              findAnchorForValue(brFormater, '([0-9.]+,[0-9]{2})') ||
              findAnchorForValue(rawTotalNum.toFixed(2).replace('.', ','), '([0-9.]+,[0-9]{2})') ||
              findAnchorForValue(rawTotalNum.toFixed(2), '([0-9.]+)')
            if (totalRule) {
              campos.valor_total_nf = totalRule
            }
          }

          // 3.2 data_emissao
          if (envelope.data_emissao && typeof envelope.data_emissao === 'string') {
            const dtIso = envelope.data_emissao.slice(0, 10)
            let dtBr = ''
            if (/^\d{4}-\d{2}-\d{2}$/.test(dtIso)) {
              const parts = dtIso.split('-')
              dtBr = parts[2] + '/' + parts[1] + '/' + parts[0]
            }
            const emissaoRule =
              (dtBr ? findAnchorForValue(dtBr, '(\\d{2}/\\d{2}/\\d{4})') : null) ||
              findAnchorForValue(dtIso, '(\\d{4}-\\d{2}-\\d{2})')
            if (emissaoRule) {
              campos.data_emissao = emissaoRule
            }
          }

          // 3.3 vencimento
          if (envelope.vencimento && typeof envelope.vencimento === 'string') {
            const vencIso = envelope.vencimento.slice(0, 10)
            let vencBr = ''
            if (/^\d{4}-\d{2}-\d{2}$/.test(vencIso)) {
              const parts = vencIso.split('-')
              vencBr = parts[2] + '/' + parts[1] + '/' + parts[0]
            }
            const vencRule =
              (vencBr ? findAnchorForValue(vencBr, '(\\d{2}/\\d{2}/\\d{4})') : null) ||
              findAnchorForValue(vencIso, '(\\d{4}-\\d{2}-\\d{2})')
            if (vencRule) {
              campos.vencimento = vencRule
            }
          }

          // 3.4 emitente_nome
          if (envelope.emitente_nome && typeof envelope.emitente_nome === 'string') {
            const emitNome = envelope.emitente_nome.trim()
            if (emitNome.length > 2) {
              const nomeRule = findAnchorForValue(emitNome, '([^\\n\\r]{3,100})')
              if (nomeRule) {
                campos.emitente_nome = nomeRule
              }
            }
          }

          // 3.5 numero_nf
          if (envelope.numero_nf && typeof envelope.numero_nf === 'string') {
            const numNf = envelope.numero_nf.trim()
            if (numNf.length > 0) {
              const numRule = findAnchorForValue(numNf, '([A-Za-z0-9.\\-/]{1,40})')
              if (numRule) {
                campos.numero_nf = numRule
              }
            }
          }

          // 3.6 codigo_barras
          if (envelope.codigo_barras && typeof envelope.codigo_barras === 'string') {
            const codBarras = envelope.codigo_barras.trim().replace(/\D/g, '')
            if (codBarras.length >= 20) {
              // Pode estar presente sem pontuação ou com pontuação
              let barraRule = findAnchorForValue(codBarras, '([0-9]{20,60})')
              if (!barraRule) {
                // Tenta localizar um fragmento de 20 dígitos no texto
                const subFrag = codBarras.substring(0, 15)
                const fIdx = textoExtraido.indexOf(subFrag)
                if (fIdx !== -1) {
                  barraRule = {
                    anchor: 'Linha Digitavel',
                    pattern: '([0-9. -]{20,80})',
                  }
                }
              }
              if (barraRule) {
                campos.codigo_barras = barraRule
              }
            }
          }

          // Se conseguiu extrair campos com âncoras, faz o upsert na coleção templates_importacao
          if (Object.keys(campos).length > 0) {
            const colTemplates = $app.findCollectionByNameOrId('templates_importacao')
            let existingTemplate = null
            try {
              const filterExpr =
                "chave_emitente = '" +
                effectiveChave.replace(/'/g, "\\'") +
                "' && tipo_documento = '" +
                tipoDocumento.replace(/'/g, "\\'") +
                "'"
              const tmpls = $app.findRecordsByFilter(
                'templates_importacao',
                filterExpr,
                '-updated',
                1,
                0,
              )
              if (tmpls && tmpls.length > 0) {
                existingTemplate = tmpls[0]
              }
            } catch (_) {
              existingTemplate = null
            }

            if (existingTemplate) {
              existingTemplate.set('assinatura_layout', assinaturaLayout)
              existingTemplate.set('campos', campos)
              const curCount = existingTemplate.getInt('uso_count') || 0
              existingTemplate.set('uso_count', curCount + 1)
              $app.save(existingTemplate)
              console.log(
                '[nfe-pdf-exemplo] Template de importacao atualizado para chave:',
                effectiveChave,
                'tipo:',
                tipoDocumento,
              )
            } else {
              const newTmpl = new Record(colTemplates)
              newTmpl.set('chave_emitente', effectiveChave)
              newTmpl.set('tipo_documento', tipoDocumento)
              newTmpl.set('assinatura_layout', assinaturaLayout)
              newTmpl.set('campos', campos)
              newTmpl.set('uso_count', 1)
              $app.save(newTmpl)
              console.log(
                '[nfe-pdf-exemplo] Novo template de importacao criado para chave:',
                effectiveChave,
                'tipo:',
                tipoDocumento,
              )
            }
          }
        }
      }
    } catch (tmplErr) {
      // Template failures must never block the example save
      console.warn('[nfe-pdf-exemplo] Aviso ao construir/atualizar template:', tmplErr)
    }

    return e.json(200, {
      mensagem: 'Exemplo salvo com sucesso',
      hash_documento: hashDocumento,
    })
  } catch (err) {
    console.error('[nfe-pdf-import] Erro ao salvar exemplo validado:', err)
    return e.json(400, { message: 'Nao foi possivel salvar o exemplo de extracao.' })
  }
})
