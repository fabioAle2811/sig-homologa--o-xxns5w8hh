// Endpoint: POST /backend/v1/buscar-cnae
// Consulta subclasse CNAE no IBGE e retorna código e descrição normalizados.
// Regras JSVM: helpers definidos dentro do callback, try/catch, mensagens PT-BR sem detalhes técnicos.

routerAdd(
  'POST',
  '/backend/v1/buscar-cnae',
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
      const rawCodigo = body.codigo != null ? String(body.codigo) : ''
      const cleanCodigo = rawCodigo.replace(/\D/g, '')

      if (cleanCodigo.length !== 7) {
        return e.json(400, { message: 'Informe um codigo CNAE valido' })
      }

      const ibgeUrl = 'https://servicodados.ibge.gov.br/api/v2/cnae/subclasses/' + cleanCodigo
      let ibgeRes = doHttpRequest(ibgeUrl)

      // Retry único em 503 e 504; sem retry em 400, 401 ou 404
      if (ibgeRes && (ibgeRes.statusCode === 503 || ibgeRes.statusCode === 504)) {
        ibgeRes = doHttpRequest(ibgeUrl)
      }

      if (ibgeRes && ibgeRes.ok && ibgeRes.data) {
        const d = ibgeRes.data
        // O IBGE pode retornar um objeto ou um array com o objeto da subclasse
        let item = null
        if (Array.isArray(d)) {
          if (d.length > 0) {
            item = d[0]
          } else {
            // Array vazio significa não encontrado no IBGE
            return e.json(404, { message: 'Codigo CNAE nao encontrado' })
          }
        } else if (typeof d === 'object') {
          // Se retornar objeto com id ou descricao
          if (d.id || d.descricao) {
            item = d
          }
        }

        if (item && (item.id || item.descricao)) {
          return e.json(200, {
            codigo: item.id != null ? String(item.id) : cleanCodigo,
            descricao: item.descricao ? String(item.descricao).trim() : '',
          })
        }
      }

      if (ibgeRes && ibgeRes.statusCode === 404) {
        return e.json(404, { message: 'Codigo CNAE nao encontrado' })
      }

      // Se statusCode for 400 ou 422 ou similar vindo da API externa
      if (ibgeRes && ibgeRes.statusCode === 400) {
        return e.json(400, { message: 'Informe um codigo CNAE valido' })
      }

      return e.json(502, { message: 'Nao foi possivel consultar o CNAE' })
    } catch (err) {
      return e.json(500, { message: 'Nao foi possivel consultar o CNAE' })
    }
  },
  $apis.requireAuth(),
)
