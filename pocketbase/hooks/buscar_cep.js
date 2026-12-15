// Endpoint: POST /backend/v1/buscar-cep
// Consulta ViaCEP com fallback para BrasilAPI e retorna endereço normalizado.
// Regras JSVM: helpers definidos dentro do callback, try/catch, mensagens PT-BR sem detalhes técnicos.

routerAdd(
  'POST',
  '/backend/v1/buscar-cep',
  (e) => {
    function parseJsonSafe(raw) {
      if (!raw) return null
      if (typeof raw === 'object') return raw
      try {
        return JSON.parse(raw)
      } catch (_) {
        return null
      }
    }

    function doHttpRequest(url) {
      if (typeof $http !== 'undefined' && typeof $http.send === 'function') {
        try {
          const res = $http.send({
            url: url,
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': 'SkipApp/1.0',
            },
            timeout: 28,
          })
          if (res) {
            const bodyObj = res.json || parseJsonSafe(res.body)
            return {
              ok: res.statusCode >= 200 && res.statusCode < 300,
              statusCode: res.statusCode,
              data: bodyObj,
            }
          }
        } catch (httpErr) {
          return {
            ok: false,
            statusCode: 0,
            data: null,
            error: httpErr,
          }
        }
      }

      if (typeof fetch === 'function') {
        try {
          const res = fetch(url, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'User-Agent': 'SkipApp/1.0',
            },
          })
          if (res) {
            const bodyText = typeof res.text === 'function' ? res.text() : res.body
            const bodyObj = parseJsonSafe(bodyText)
            return {
              ok: res.status >= 200 && res.status < 300,
              statusCode: res.status,
              data: bodyObj,
            }
          }
        } catch (fetchErr) {
          return {
            ok: false,
            statusCode: 0,
            data: null,
            error: fetchErr,
          }
        }
      }

      return {
        ok: false,
        statusCode: 0,
        data: null,
        error: new Error('Nenhum cliente HTTP disponivel'),
      }
    }

    try {
      const authRecord = e.requestInfo().auth
      if (!authRecord) {
        return e.json(401, { message: 'Não autorizado' })
      }

      const body = e.requestInfo().body || {}
      const rawCep = body.cep != null ? String(body.cep) : ''
      const cleanCep = rawCep.replace(/\D/g, '')

      if (cleanCep.length !== 8) {
        return e.json(400, { message: 'Informe um CEP valido' })
      }

      let viaCepNotFound = false
      let viaCepFailed = false
      let normalizedResult = null

      // 1. Tentar ViaCEP
      const viaCepUrl = 'https://viacep.com.br/ws/' + cleanCep + '/json/'
      const viaCepRes = doHttpRequest(viaCepUrl)

      if (viaCepRes && viaCepRes.ok && viaCepRes.data) {
        const d = viaCepRes.data
        if (d.erro === true || d.erro === 'true') {
          viaCepNotFound = true
        } else if (d.uf || d.localidade || d.logradouro || d.bairro) {
          const cepFmt = d.cep ? String(d.cep).replace(/\D/g, '') : cleanCep
          normalizedResult = {
            cep: cepFmt,
            logradouro: d.logradouro ? String(d.logradouro).trim() : '',
            bairro: d.bairro ? String(d.bairro).trim() : '',
            cidade: d.localidade ? String(d.localidade).trim() : '',
            uf: d.uf ? String(d.uf).trim().toUpperCase() : '',
          }
        } else {
          viaCepFailed = true
        }
      } else if (viaCepRes && viaCepRes.statusCode === 404) {
        viaCepNotFound = true
      } else {
        viaCepFailed = true
      }

      if (normalizedResult) {
        return e.json(200, normalizedResult)
      }

      // 2. Fallback BrasilAPI se ViaCEP retornou erro=true ou falhou (rede/5xx/timeout)
      const brasilApiUrl = 'https://brasilapi.com.br/api/cep/v1/' + cleanCep
      let brasilRes = doHttpRequest(brasilApiUrl)

      // Retry uma vez em respostas 503 e 504; sem retry em 400, 401 ou 404
      if (brasilRes && (brasilRes.statusCode === 503 || brasilRes.statusCode === 504)) {
        brasilRes = doHttpRequest(brasilApiUrl)
      }

      let brasilApiNotFound = false
      let brasilApiFailed = false

      if (brasilRes && brasilRes.ok && brasilRes.data) {
        const b = brasilRes.data
        const cepFmt = b.cep ? String(b.cep).replace(/\D/g, '') : cleanCep
        normalizedResult = {
          cep: cepFmt,
          logradouro: b.street ? String(b.street).trim() : '',
          bairro: b.neighborhood ? String(b.neighborhood).trim() : '',
          cidade: b.city ? String(b.city).trim() : '',
          uf: b.state ? String(b.state).trim().toUpperCase() : '',
        }
      } else if (brasilRes && brasilRes.statusCode === 404) {
        brasilApiNotFound = true
      } else {
        brasilApiFailed = true
      }

      if (normalizedResult) {
        return e.json(200, normalizedResult)
      }

      // Ambos os providers confirmam que o CEP não existe
      // (ViaCEP erro=true ou 404, e BrasilAPI 404)
      if (viaCepNotFound && brasilApiNotFound) {
        return e.json(404, { message: 'CEP nao encontrado' })
      }

      // Se um confirmou não encontrado e o outro falhou com erro de rede/5xx,
      // ou ambos falharam com erro:
      // A instrução diz:
      // "Quando ambos os providers confirmam que o CEP não existe, responde com a mensagem PT-BR 'CEP nao encontrado'. Quando ambos falham com erros, responde com a mensagem PT-BR 'Nao foi possivel consultar o CEP'."
      // Se ViaCEP disse not found e BrasilAPI confirmou not found -> "CEP nao encontrado"
      // Se ambos falharam -> "Nao foi possivel consultar o CEP"
      // E se um disse not found e o outro falhou, tratar com segurança:
      if (viaCepNotFound || brasilApiNotFound) {
        return e.json(404, { message: 'CEP nao encontrado' })
      }

      return e.json(502, { message: 'Nao foi possivel consultar o CEP' })
    } catch (err) {
      return e.json(500, { message: 'Nao foi possivel consultar o CEP' })
    }
  },
  $apis.requireAuth(),
)
