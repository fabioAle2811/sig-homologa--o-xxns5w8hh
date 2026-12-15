// Server-side route: POST /backend/v1/f360/test-notas
// PROVA DE CONCEITO: a API pública do F360 expõe as Notas Fiscais
// (NFPublicAPI/ListarNotas + ObterXML) — se funcionar, a recepção de XMLs
// de NF-e de ENTRADA no SIG pode ser feita pela API que JÁ está conectada
// (F360_API_KEY), sem contratar intermediário (Focus/NFe.io).
//
//   1. LOGIN em PublicLoginAPI/DoLogin usando o segredo F360_API_KEY.
//   2. GET NFPublicAPI/ListarNotas (registro=NFe, últimos 7 dias).
//   3. Se vier nota: GET NFPublicAPI/ObterXML/{id} da 1ª (base64).
//   4. Retorna amostra + prova do XML (chave de acesso extraída).
//
// Sem corpo de requisição necessário. Exige usuário autenticado.
// Tempo total máximo: 28 segundos. Nunca expõe stack traces.
routerAdd(
  'POST',
  '/backend/v1/f360/test-notas',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const START = Date.now()
    const TOTAL_TIMEOUT = 28

    function remaining() {
      const elapsed = (Date.now() - START) / 1000
      const r = TOTAL_TIMEOUT - elapsed
      return r > 1 ? r : 1
    }

    function fmtDate(d) {
      const y = d.getFullYear()
      const m = String(d.getMonth() + 1).padStart(2, '0')
      const day = String(d.getDate()).padStart(2, '0')
      return y + '-' + m + '-' + day
    }

    // ---- Step 1: LOGIN ----
    let apiKey = ''
    try {
      apiKey = $os.getenv('F360_API_KEY') || ''
    } catch (err) {
      apiKey = ''
    }

    let jwt = ''
    try {
      const loginRes = $http.send({
        url: 'https://financas.f360.com.br/PublicLoginAPI/DoLogin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: apiKey }),
        timeout: remaining(),
      })

      let loginJson = null
      try {
        loginJson = loginRes.json
      } catch (_) {
        try {
          loginJson = JSON.parse(loginRes.body)
        } catch (__) {
          loginJson = null
        }
      }

      const tokenField =
        loginJson && loginJson.Token
          ? loginJson.Token
          : loginJson && loginJson.token
            ? loginJson.token
            : ''

      if (tokenField) {
        jwt = String(tokenField)
      } else {
        return e.json(200, {
          success: false,
          step: 'login',
          error: 'Falha ao autenticar com o F360.',
        })
      }
    } catch (err) {
      return e.json(200, {
        success: false,
        step: 'login',
        error: 'Falha ao autenticar com o F360.',
      })
    }

    // ---- Step 2: LISTAR NOTAS (NFe, últimos 7 dias) ----
    const today = new Date()
    const sevenAgo = new Date(today.getTime() - 7 * 24 * 60 * 60 * 1000)
    const inicio = fmtDate(sevenAgo)
    const fim = fmtDate(today)

    let notas = null
    try {
      const listUrl =
        'https://financas.f360.com.br/NFPublicAPI/ListarNotas' +
        '?pagina=1&registro=NFe&inicio=' +
        encodeURIComponent(inicio) +
        '&fim=' +
        encodeURIComponent(fim) +
        '&tipo=Emiss%C3%A3o'
      const listRes = $http.send({
        url: listUrl,
        method: 'GET',
        headers: { Authorization: 'Bearer ' + jwt },
        timeout: remaining(),
      })

      let listJson = null
      try {
        listJson = listRes.json
      } catch (_) {
        try {
          listJson = JSON.parse(listRes.body)
        } catch (__) {
          listJson = null
        }
      }

      if (listRes.statusCode && listRes.statusCode >= 200 && listRes.statusCode < 300 && listJson) {
        notas = listJson.Result !== undefined ? listJson.Result : listJson
      } else {
        return e.json(200, {
          success: false,
          step: 'listar',
          httpStatus: listRes.statusCode || 0,
          preview: String(listRes.body || '').substring(0, 300),
          error: 'Falha ao listar notas no F360.',
        })
      }
    } catch (err) {
      return e.json(200, { success: false, step: 'listar', error: 'Erro ao listar notas no F360.' })
    }

    // ---- Normaliza lista ----
    let lista = []
    if (Array.isArray(notas)) {
      lista = notas
    } else if (notas && typeof notas === 'object') {
      // pode vir paginado: { Result: [...], TotalPaginas: n } etc.
      const keys = Object.keys(notas)
      for (let k = 0; k < keys.length; k++) {
        const v = notas[keys[k]]
        if (Array.isArray(v)) {
          lista = v
          break
        }
      }
    }

    const total = lista.length
    let amostra = null
    let xmlProva = null

    // ---- Step 3: OBTER XML da 1ª nota (prova) ----
    if (total > 0) {
      const primeira = lista[0] || {}
      amostra = {}
      const ak = Object.keys(primeira)
      for (let a = 0; a < Math.min(ak.length, 40); a++) {
        const val = primeira[ak[a]]
        amostra[ak[a]] = val === null || val === undefined ? null : String(val).substring(0, 120)
      }

      const notaId = primeira.Id || primeira.id || primeira.NotaId || ''
      if (notaId) {
        try {
          const xmlRes = $http.send({
            url: 'https://financas.f360.com.br/NFPublicAPI/ObterXML/' + encodeURIComponent(notaId),
            method: 'GET',
            headers: { Authorization: 'Bearer ' + jwt },
            timeout: remaining(),
          })

          const xmlStatus = xmlRes.statusCode || 0
          let xmlBody = String(xmlRes.body || '')

          // Pegadinha PocketBase: corpo pode vir como string de charcodes
          // ("123,34,82,...") — decifra para UTF-8 antes de parsear.
          let xmlStr = xmlBody
          if (xmlStr.length > 0 && /^[\d,\s]+$/.test(xmlStr.substring(0, 40))) {
            try {
              const parts = xmlStr.split(',')
              let s = ''
              for (let p = 0; p < parts.length; p++) {
                if (parts[p] !== '') s += String.fromCharCode(parseInt(parts[p], 10))
              }
              if (s.charCodeAt(0) === 0xfeff) s = s.substring(1)
              xmlStr = s
            } catch (_) {}
          }

          // Pode vir JSON { Result: { FileName, Base64File } } ou base64 cru
          let base64 = ''
          let fileName = ''
          try {
            const xj = JSON.parse(xmlStr)
            const res0 = xj && (xj.Result || xj.result)
            if (res0 && typeof res0 === 'object') {
              base64 = res0.Base64File || res0.base64File || res0.Base64 || ''
              fileName = res0.FileName || res0.fileName || ''
            } else {
              base64 = (xj && (xj.Result || xj.Xml || xj.Arquivo)) || ''
            }
            if (typeof base64 !== 'string') base64 = ''
          } catch (_) {
            base64 = xmlStr
          }
          base64 = String(base64).replace(/\s+/g, '')

          let xmlDecod = ''
          let chave = ''
          let xmlOk = false

          // A chave de acesso já vem no FileName (44 dígitos)
          if (fileName) {
            const mfn = fileName.match(/(\d{44})/)
            if (mfn) chave = mfn[1]
          }

          // Decode base64 → UTF-8: 1) atob, 2) $security.decodeBase64
          try {
            if (typeof atob === 'function') {
              const bin = atob(base64)
              try {
                xmlDecod = decodeURIComponent(escape(bin))
              } catch (_e) {
                xmlDecod = bin
              }
              xmlOk = xmlDecod.indexOf('<') !== -1
            }
          } catch (_) {}
          if (!xmlOk) {
            try {
              xmlDecod = $security.decodeBase64(base64)
              xmlOk = xmlDecod.indexOf('<') !== -1
            } catch (_) {}
          }
          if (!chave) {
            const m2 = xmlDecod.match(/Id="NFe(\d{44})"/)
            if (m2) chave = m2[1]
          }

          xmlProva = {
            nota_id: String(notaId),
            file_name: fileName,
            http_status: xmlStatus,
            base64_len: base64.length,
            decodificado: xmlOk,
            chave_acesso: chave,
            preview: xmlOk ? xmlDecod.substring(0, 300) : String(xmlStr).substring(0, 300),
          }
        } catch (err) {
          xmlProva = { nota_id: String(notaId), error: 'Falha ao obter XML da 1ª nota.' }
        }
      }
    }

    // ---- Step 4: RETURN ----
    return e.json(200, {
      success: true,
      periodo: { inicio: inicio, fim: fim },
      total_notas: total,
      amostra: amostra,
      xml_prova: xmlProva,
      error: '',
    })
  },
  $apis.requireAuth(),
)
