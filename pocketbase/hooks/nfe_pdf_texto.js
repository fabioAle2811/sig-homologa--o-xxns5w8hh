// Endpoint de diagnóstico para verificar se o PDF é digital (contém texto selecionável)
// Endpoint: POST /backend/v1/import/nfe-pdf/texto

routerAdd('POST', '/backend/v1/import/nfe-pdf/texto', async (e) => {
  try {
    let body
    try {
      const info = e.requestInfo()
      body =
        (info && info.body) ||
        (e.request && typeof e.request.json === 'function' ? await e.request.json() : null)
    } catch (_) {
      return e.json(400, { message: 'Nao foi possivel extrair o texto do PDF.' })
    }

    if (!body || typeof body !== 'object' || typeof body.pdf_base64 !== 'string') {
      return e.json(400, { message: 'Nao foi possivel extrair o texto do PDF.' })
    }

    let rawBase64 = body.pdf_base64.trim()
    const commaIndex = rawBase64.indexOf(',')
    if (rawBase64.startsWith('data:') && commaIndex !== -1) {
      rawBase64 = rawBase64.substring(commaIndex + 1).trim()
    }

    if (!rawBase64) {
      return e.json(400, { message: 'Nao foi possivel extrair o texto do PDF.' })
    }

    let extractedText = ''

    // Tentativa 1: API nativa Skip Cloud ($documents.toMarkdown + $filesystem.fileFromBytes)
    if (
      typeof $documents !== 'undefined' &&
      typeof $documents.toMarkdown === 'function' &&
      typeof $filesystem !== 'undefined' &&
      typeof $filesystem.fileFromBytes === 'function'
    ) {
      try {
        const buffer = Buffer.from(rawBase64, 'base64')
        const file = $filesystem.fileFromBytes(buffer, 'documento.pdf')
        const docResult = $documents.toMarkdown({ file: file })
        if (docResult && typeof docResult.markdown === 'string') {
          extractedText = docResult.markdown.trim()
        }
      } catch (docErr) {
        console.warn('[nfe-pdf-texto] Falha na extracao via $documents.toMarkdown:', docErr)
      }
    }

    // Tentativa 2: fallback para pdf-parse se disponível no ambiente
    if (!extractedText) {
      try {
        const pdfParser = require('pdf-parse')
        const buffer = Buffer.from(rawBase64, 'base64')
        const parsedResult = await pdfParser(buffer)
        if (parsedResult && typeof parsedResult.text === 'string') {
          extractedText = parsedResult.text.trim()
        }
      } catch (parseErr) {
        console.warn('[nfe-pdf-texto] Falha no fallback pdf-parse:', parseErr)
      }
    }

    if (!extractedText) {
      return e.json(422, {
        message:
          'Nao foi possivel extrair texto deste PDF. O documento pode ser escaneado ou ilegivel.',
      })
    }

    return e.json(200, {
      texto: extractedText,
      caracteres: extractedText.length,
    })
  } catch (fatalErr) {
    console.error('[nfe-pdf-texto] Erro inesperado no endpoint:', fatalErr)
    return e.json(422, {
      message:
        'Nao foi possivel extrair texto deste PDF. O documento pode ser escaneado ou ilegivel.',
    })
  }
})
