// Server-side route: POST /backend/v1/mercearia/ingest
// Porta de entrada do Projeto Mercearia: contas, boletos, DANFEs e guias salvos
// pelo Fábio no Dropbox (/Projeto_Mercearia) e entregues aqui pelo varredor do
// sandbox. Enfileira em pdf_import_jobs — o motor existente (nfe_pdf_import.js)
// extrai via Gemini e devolve o envelope normalizado (tipoDocumento, emitente,
// valores, vencimento...).
//
// Auth por serviço: header X-IfToken (ou ?token=) deve bater com o segredo
// MERCEARIA_INGEST_TOKEN. Header é lido case-insensitive e à prova de lista
// (Go canonicaliza X-IfToken -> X-Iftoken e pode entregar []string).
//
// Body:
// {
//   filename: "2026_09_14_Enel.pdf",   // obrigatório (só para rastreio)
//   pdf_base64: "JVBERi0...",          // obrigatório (data URL aceito)
//   get_job: "<jobId>",                // opcional: consulta status/resultado
// }
//
// Resposta do enqueue: { success, job_id, filename, fila }
// Resposta do get_job: { success, job_id, status, result?, erro? }
routerAdd(
  'POST',
  '/backend/v1/mercearia/ingest',
  (e) => {
    // ---- auth de serviço (padrão ifood_ingest) ----
    function readVal(map, wantKey) {
      if (!map) return ''
      for (const k in map) {
        if (String(k).toLowerCase() === wantKey) {
          const v = map[k]
          if (v === null || v === undefined) return ''
          if (Array.isArray(v)) return v.length > 0 ? String(v[0]) : ''
          return String(v)
        }
      }
      return ''
    }

    const token =
      readVal(e.requestInfo().headers, 'x-iftoken') || readVal(e.requestInfo().query, 'token')

    let expected = ''
    try {
      expected = $secrets.get('MERCEARIA_INGEST_TOKEN') || ''
    } catch (err) {
      expected = ''
    }
    if (!expected) {
      try {
        expected = $os.getenv('MERCEARIA_INGEST_TOKEN') || ''
      } catch (err2) {
        expected = ''
      }
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    const body = e.requestInfo().body || {}

    // ---- modo consulta: status/resultado de um job ----
    const getJob = String(body.get_job || '').trim()
    if (getJob) {
      let job = null
      try {
        job = $app.findRecordById('pdf_import_jobs', getJob)
      } catch (errG) {
        job = null
      }
      if (!job) {
        return e.json(404, { error: 'job não encontrado', job_id: getJob })
      }
      const status = String(job.getString('status') || '')
      const resp = {
        success: true,
        job_id: job.id,
        status: status,
      }
      if (status === 'error') {
        resp.erro = String(job.getString('erro') || '')
      }
      if (status === 'done') {
        const raw = job.get('result')
        let parsed = null
        if (raw && typeof raw === 'object') {
          try {
            parsed = JSON.parse(JSON.stringify(raw))
          } catch (errP1) {
            parsed = null
          }
        } else if (typeof raw === 'string') {
          try {
            parsed = JSON.parse(raw)
          } catch (errP2) {
            parsed = null
          }
        }
        // PocketBase pode serializar JSON como array de charcodes — decodifica
        if (Array.isArray(parsed)) {
          try {
            let str = ''
            for (let i = 0; i < parsed.length; i++) {
              str += String.fromCharCode(parsed[i])
            }
            parsed = JSON.parse(str)
          } catch (errP3) {
            parsed = null
          }
        }
        resp.result = parsed
      }
      return e.json(200, resp)
    }

    // ---- modo criação de lançamento (bloco 9: rascunho vira lançamento pendente) ----
    if (body.create_lancamento === true) {
      const env = body.envelope || {}
      const empresa = String(body.empresa || '').trim()
      const filiaisValidas2 = ['Santo Disco', 'Spazio', 'BSide']
      // mapa codinome Dropbox -> filial do lancamento
      const filialMap = { UnaBuona: 'Santo Disco', Spazio: 'Spazio', BlackSheep: 'BSide' }
      let filial = filialMap[empresa] || empresa || ''
      let filialIdResolvido = filial
      let filialEncontrada = false

      try {
        const recById = $app.findFirstRecordByFilter('filiais', 'id = {:id}', { id: filial })
        if (recById) {
          filialIdResolvido = recById.id
          filialEncontrada = true
        }
      } catch (_) {}

      if (!filialEncontrada) {
        try {
          let fRec = null
          try {
            fRec = $app.findFirstRecordByFilter('filiais', 'nome = {:n}', { n: filial })
          } catch (_) {}
          if (!fRec) {
            try {
              fRec = $app.findFirstRecordByFilter('filiais', 'nome ~ {:n}', { n: filial })
            } catch (_) {}
          }
          if (fRec) {
            filialIdResolvido = fRec.id
            filialEncontrada = true
          }
        } catch (_) {}
      }

      if (!filialEncontrada && filiaisValidas2.indexOf(filial) === -1) {
        return e.json(400, { error: 'empresa inválida', empresa: empresa })
      }

      // conta: explícita OU resolvida pelo tipo do documento via tipo_documento_conta
      let contaCodigo = String(body.conta_codigo || '').trim()
      if (!contaCodigo) {
        const tipoDoc = String(env.tipoDocumento || '')
          .trim()
          .toLowerCase()
        if (tipoDoc) {
          try {
            const tdr = $app.findFirstRecordByFilter(
              'tipo_documento_conta',
              'tipoDocumento = {:t}',
              {
                t: tipoDoc,
              },
            )
            if (tdr) contaCodigo = tdr.getString('conta_codigo') || ''
          } catch (errTd) {
            contaCodigo = ''
          }
        }
      }
      if (!contaCodigo) {
        return e.json(400, {
          error:
            'sem conta: passe conta_codigo ou cadastre o tipoDocumento em tipo_documento_conta',
          tipoDocumento: String(env.tipoDocumento || ''),
        })
      }
      let contaId = null
      try {
        const contaRec = $app.findFirstRecordByFilter('plano_contas_itens', 'codigo = {:c}', {
          c: contaCodigo,
        })
        contaId = contaRec ? contaRec.id : null
      } catch (errC) {
        contaId = null
      }
      if (!contaId) {
        return e.json(400, { error: 'conta_codigo não encontrada no plano de contas' })
      }

      const dataStr = String(env.data_emissao || '').trim()
      const vencStr = String(env.vencimento || '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dataStr) || !/^\d{4}-\d{2}-\d{2}$/.test(vencStr)) {
        return e.json(400, { error: 'datas inválidas no envelope' })
      }
      const valor = Number(env.valor_total_nf)
      if (!(valor > 0)) {
        return e.json(400, { error: 'valor_total_nf inválido' })
      }

      // favorecido: resolve por id do envelope ou aprende pelo CNPJ
      let favorecidoId = String(env.fornecedor_id || '').trim()
      if (!favorecidoId) {
        const emitCnpj = String(env.emitente_cnpj || '').replace(/\D/g, '')
        if (emitCnpj) {
          try {
            const favs = $app.findRecordsByFilter('favorecidos_aprendidos', '', '', 0, 0)
            for (let i = 0; i < favs.length; i++) {
              const chave = String(favs[i].getString('chave_origem') || '').replace(/\D/g, '')
              if (chave && chave === emitCnpj && favs[i].getString('favorecido_id')) {
                favorecidoId = favs[i].getString('favorecido_id')
                break
              }
            }
          } catch (errF) {}
        }
      }

      // conta de pagamento: padrão da filial
      let contaPgtoId = null
      try {
        let filRec = null
        if (filialIdResolvido) {
          try {
            filRec = $app.findFirstRecordByFilter('filiais', 'id = {:id}', {
              id: filialIdResolvido,
            })
          } catch (_) {}
        }
        if (!filRec) {
          try {
            filRec = $app.findFirstRecordByFilter('filiais', 'nome = {:n}', { n: filial })
          } catch (_) {}
        }
        if (filRec && filRec.getString('conta_padrao')) {
          contaPgtoId = filRec.getString('conta_padrao')
        }
      } catch (errF2) {}

      const descricao =
        String(env.natureza_operacao || '').trim() ||
        String(env.emitente_nome || '').trim() ||
        'Despesa Mercearia'

      const colLanc = $app.findCollectionByNameOrId('lancamentos')
      const rec = new Record(colLanc)
      rec.set('data', dataStr)
      rec.set('vencimento', vencStr)
      rec.set('conta', contaId)
      rec.set('filial', filialIdResolvido)
      rec.set('valor', valor)
      rec.set('tipo', 'Debito')
      rec.set('natureza', 'Debito')
      rec.set('descricao', descricao)
      rec.set('documento', String(body.filename || '').trim())
      if (favorecidoId) rec.set('favorecido', favorecidoId)
      if (contaPgtoId) rec.set('conta_pagamento', contaPgtoId)
      rec.set('lote_id', String(body.lote_id || 'mercearia-' + env.hash_documento).slice(0, 60))
      rec.set('conciliado', false)
      rec.set('validado', false)
      rec.set('ativo', true)
      $app.save(rec)

      return e.json(200, {
        success: true,
        lancamento_id: rec.id,
        filial: filialIdResolvido,
        valor: valor,
        validado: false,
      })
    }

    // ---- modo exclusão de lançamento de teste ----
    if (body.delete_lancamento === true) {
      const lid = String(body.lancamento_id || '').trim()
      if (!lid) return e.json(400, { error: 'lancamento_id obrigatório' })
      let rec = null
      try {
        rec = $app.findRecordById('lancamentos', lid)
      } catch (errD) {
        rec = null
      }
      if (!rec) return e.json(404, { error: 'lançamento não encontrado' })
      if (String(rec.getString('lote_id') || '').indexOf('mercearia-') !== 0) {
        return e.json(403, { error: 'só lança lote mercearia-*' })
      }
      $app.delete(rec)
      return e.json(200, { success: true, removido: lid })
    }

    // ---- modo enqueue ----
    const filename = String(body.filename || '').trim()
    let pdfBase64 = String(body.pdf_base64 || '').trim()
    if (!pdfBase64) {
      return e.json(400, { error: 'pdf_base64 obrigatório' })
    }
    // aceita data URL
    const commaIdx = pdfBase64.indexOf(',')
    if (pdfBase64.startsWith('data:') && commaIdx !== -1) {
      pdfBase64 = pdfBase64.substring(commaIdx + 1).trim()
    }
    // sanity: assinatura de PDF (%PDF -> JVBERi0 em base64)
    if (!pdfBase64.startsWith('JVBERi0')) {
      return e.json(400, { error: 'pdf_base64 não parece um PDF' })
    }
    // limite defensivo ~6MB de base64 (limite do campo pdf_base64)
    if (pdfBase64.length > 6000000) {
      return e.json(413, { error: 'PDF muito grande (limite ~4.5MB)' })
    }

    const col = $app.findCollectionByNameOrId('pdf_import_jobs')
    const rec = new Record(col)
    rec.set('pdf_base64', pdfBase64)
    rec.set('status', 'pending')
    rec.set('erro', '')
    $app.save(rec)

    return e.json(200, {
      success: true,
      job_id: rec.id,
      filename: filename,
      fila: 'pdf_import_jobs',
    })
  },
  // Sem $apis.requireAuth: autenticação pelo header X-IfToken ou ?token=.
)
