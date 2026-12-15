// Server-side route: POST /backend/v1/f360/test-connection
// Testa a conexão com a API pública do F360:
//   1. Faz login em PublicLoginAPI/DoLogin usando o segredo F360_API_KEY.
//   2. Sonda uma lista de endpoints candidatos com o JWT recebido.
//   3. Retorna um JSON com loginSuccess, jwtReceived, endpoints[] e error.
//
// Sem corpo de requisição necessário. Exige usuário autenticado.
routerAdd(
  'POST',
  '/backend/v1/f360/test-connection',
  (e) => {
    const authRecord = e.requestInfo().auth
    if (!authRecord) {
      return e.json(401, { error: 'Não autenticado' })
    }

    const LOGIN_URL = 'https://financas.f360.com.br/PublicLoginAPI/DoLogin'
    const CANDIDATE_URLS = [
      'https://financas.f360.com.br/PublicPessoaAPI/',
      'https://financas.f360.com.br/PublicPessoaAPI/Pessoas',
      'https://financas.f360.com.br/PublicNotaFiscalAPI/',
      'https://financas.f360.com.br/PublicNotaFiscalAPI/NotasFiscais',
      'https://financas.f360.com.br/PublicIntegracaoAPI/',
      'https://financas.f360.com.br/PublicIntegracaoAPI/Integracoes',
      'https://financas.f360.com.br/PublicTituloAPI/',
      'https://financas.f360.com.br/PublicPlanoContasAPI/',
      'https://financas.f360.com.br/PublicPlanoContasAPI/Planos',
      'https://financas.f360.com.br/PublicCentroCustoAPI/',
    ]

    function safePreview(body) {
      if (!body) return ''
      const s = String(body)
      return s.length > 500 ? s.substring(0, 500) : s
    }

    let apiKey
    try {
      apiKey = $os.getenv('F360_API_KEY')
    } catch (err) {
      return e.json(200, {
        loginSuccess: false,
        jwtReceived: false,
        endpoints: [],
        error: 'Falha ao autenticar com o F360. Verifique se a chave de API está correta.',
      })
    }

    // ---- Step 1: LOGIN ----
    let jwt = ''
    let loginSuccess = false
    let jwtReceived = false
    let loginError = ''

    try {
      const loginRes = $http.send({
        url: LOGIN_URL,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token: apiKey }),
        timeout: 28,
      })

      const loginStatus = loginRes.statusCode || 0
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

      if (loginStatus >= 200 && loginStatus < 300 && loginJson) {
        const tokenField =
          loginJson && loginJson.Token
            ? loginJson.Token
            : loginJson && loginJson.token
              ? loginJson.token
              : ''
        if (tokenField) {
          jwt = String(tokenField)
          jwtReceived = true
          loginSuccess = true
        } else {
          loginError = 'Falha ao autenticar com o F360. Verifique se a chave de API está correta.'
        }
      } else {
        loginError = 'Falha ao autenticar com o F360. Verifique se a chave de API está correta.'
      }
    } catch (err) {
      loginError = 'Falha ao autenticar com o F360. Verifique se a chave de API está correta.'
    }

    if (!loginSuccess) {
      return e.json(200, {
        loginSuccess: false,
        jwtReceived: false,
        endpoints: [],
        error:
          loginError || 'Falha ao autenticar com o F360. Verifique se a chave de API está correta.',
      })
    }

    // ---- Step 2: PROBE ENDPOINTS ----
    const endpoints = []
    for (let i = 0; i < CANDIDATE_URLS.length; i++) {
      const url = CANDIDATE_URLS[i]
      let status = 0
      let preview = ''
      try {
        const res = $http.send({
          url: url,
          method: 'GET',
          headers: {
            Authorization: 'Bearer ' + jwt,
          },
          timeout: 28,
        })
        status = res.statusCode || 0
        preview = safePreview(res.body)
      } catch (err) {
        status = 0
        preview = ''
      }
      endpoints.push({ path: url, status: status, preview: preview })
    }

    // ---- Step 3: RETURN ----
    return e.json(200, {
      loginSuccess: true,
      jwtReceived: jwtReceived,
      endpoints: endpoints,
      error: '',
    })
  },
  $apis.requireAuth(),
)
