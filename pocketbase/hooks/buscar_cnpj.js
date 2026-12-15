// Endpoint: POST /backend/v1/buscar-cnpj
// Consulta CNPJ na BrasilAPI e retorna dados cadastrais normalizados da empresa.
// Regras JSVM: helpers definidos dentro do callback, try/catch, mensagens PT-BR sem detalhes técnicos.

routerAdd(
  'POST',
  '/backend/v1/buscar-cnpj',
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
      const rawCnpj = body.cnpj != null ? String(body.cnpj) : ''
      const cleanCnpj = rawCnpj.replace(/\D/g, '')

      if (cleanCnpj.length !== 14) {
        return e.json(400, { message: 'CNPJ inválido' })
      }

      const brasilApiUrl = 'https://brasilapi.com.br/api/cnpj/v1/' + cleanCnpj
      let brasilRes = doHttpRequest(brasilApiUrl)

      // Retry em 503 e 504
      if (brasilRes && (brasilRes.statusCode === 503 || brasilRes.statusCode === 504)) {
        brasilRes = doHttpRequest(brasilApiUrl)
      }

      if (brasilRes && brasilRes.ok && brasilRes.data) {
        const b = brasilRes.data

        // Resolver telefone (preferindo ddd + telefone ou campo telefone direto)
        let tel = ''
        if (b.ddd_telefone_1) {
          tel = String(b.ddd_telefone_1).trim()
        } else if (b.telefone) {
          tel = String(b.telefone).trim()
        } else if (b.contato && typeof b.contato === 'object' && b.contato.telefone) {
          tel = String(b.contato.telefone).trim()
        } else if (b.ddd_telefone_2) {
          tel = String(b.ddd_telefone_2).trim()
        }

        // Resolver email
        let mail = ''
        if (b.email) {
          mail = String(b.email).trim().toLowerCase()
        } else if (b.contato && typeof b.contato === 'object' && b.contato.email) {
          mail = String(b.contato.email).trim().toLowerCase()
        }

        // Resolver CNAE descrição
        let cnaeDesc = ''
        if (b.cnae_fiscal_descricao) {
          cnaeDesc = String(b.cnae_fiscal_descricao).trim()
        } else if (
          b.atividade_principal &&
          typeof b.atividade_principal === 'object' &&
          b.atividade_principal.descricao
        ) {
          cnaeDesc = String(b.atividade_principal.descricao).trim()
        }

        // Resolver CEP
        let cepVal = ''
        if (b.cep) {
          cepVal = String(b.cep).replace(/\D/g, '')
        } else if (b.endereco && typeof b.endereco === 'object' && b.endereco.cep) {
          cepVal = String(b.endereco.cep).replace(/\D/g, '')
        }

        // Resolver endereço
        const logradouro = b.logradouro
          ? String(b.logradouro).trim()
          : b.endereco && b.endereco.logradouro
            ? String(b.endereco.logradouro).trim()
            : ''
        const numero = b.numero
          ? String(b.numero).trim()
          : b.endereco && b.endereco.numero
            ? String(b.endereco.numero).trim()
            : ''
        const complemento = b.complemento
          ? String(b.complemento).trim()
          : b.endereco && b.endereco.complemento
            ? String(b.endereco.complemento).trim()
            : ''
        const bairro = b.bairro
          ? String(b.bairro).trim()
          : b.endereco && b.endereco.bairro
            ? String(b.endereco.bairro).trim()
            : ''
        const municipio = b.municipio
          ? String(b.municipio).trim()
          : b.endereco && b.endereco.municipio
            ? String(b.endereco.municipio).trim()
            : ''
        const uf = b.uf
          ? String(b.uf).trim().toUpperCase()
          : b.endereco && b.endereco.uf
            ? String(b.endereco.uf).trim().toUpperCase()
            : ''

        const normalized = {
          cnpj: cleanCnpj,
          razao_social: b.razao_social ? String(b.razao_social).trim() : '',
          nome_fantasia: b.nome_fantasia ? String(b.nome_fantasia).trim() : '',
          logradouro: logradouro,
          numero: numero,
          complemento: complemento,
          bairro: bairro,
          municipio: municipio,
          uf: uf,
          cep: cepVal,
          email: mail,
          telefone: tel,
          cnae_fiscal_descricao: cnaeDesc,
        }

        return e.json(200, normalized)
      }

      if (brasilRes && brasilRes.statusCode === 404) {
        return e.json(404, { message: 'CNPJ não encontrado' })
      }

      if (brasilRes && brasilRes.statusCode === 400) {
        return e.json(400, { message: 'CNPJ inválido' })
      }

      return e.json(502, { message: 'Não foi possível buscar os dados da empresa' })
    } catch (err) {
      return e.json(500, { message: 'Não foi possível buscar os dados da empresa' })
    }
  },
  $apis.requireAuth(),
)
