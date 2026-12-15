// Endpoint: GET /backend/v1/bancos/listar
// Retorna a lista completa de bancos brasileiros via BrasilAPI com fallback estático

routerAdd(
  'GET',
  '/backend/v1/bancos/listar',
  (e) => {
    const FALLBACK_BANCOS = [
      { codigo: '001', nome: 'Banco do Brasil' },
      { codigo: '004', nome: 'Banco do Nordeste' },
      { codigo: '021', nome: 'Banestes' },
      { codigo: '033', nome: 'Santander' },
      { codigo: '041', nome: 'Banrisul' },
      { codigo: '070', nome: 'BRB' },
      { codigo: '076', nome: 'Banco Inter' },
      { codigo: '094', nome: 'Itau BBA' },
      { codigo: '208', nome: 'BTG Pactual' },
      { codigo: '212', nome: 'Banco Original' },
      { codigo: '237', nome: 'Bradesco' },
      { codigo: '246', nome: 'Banco ABC' },
      { codigo: '260', nome: 'Nu Pagamentos (Nubank)' },
      { codigo: '290', nome: 'PagBank' },
      { codigo: '323', nome: 'Mercado Pago' },
      { codigo: '336', nome: 'Banco C6' },
      { codigo: '341', nome: 'Itau Unibanco' },
      { codigo: '364', Caixa: 'Caixa Economica Federal', nome: 'Caixa Economica Federal' },
      { codigo: '380', nome: 'PicPay' },
      { codigo: '748', nome: 'Sicredi' },
    ]

    function compareCodigoAsc(a, b) {
      const codeA = a && a.codigo != null ? String(a.codigo) : ''
      const codeB = b && b.codigo != null ? String(b.codigo) : ''
      const numA = parseInt(codeA, 10)
      const numB = parseInt(codeB, 10)
      if (!isNaN(numA) && !isNaN(numB) && numA !== numB) {
        return numA - numB
      }
      return codeA.localeCompare(codeB)
    }

    try {
      let apiData = null
      let fetchOk = false

      // Tentar via $http nativo do PocketBase (suporta timeout de 28 segundos sem setTimeout/setInterval)
      if (typeof $http !== 'undefined' && typeof $http.send === 'function') {
        try {
          const res = $http.send({
            url: 'https://brasilapi.com.br/api/banks/v1',
            method: 'GET',
            headers: {
              Accept: 'application/json',
            },
            timeout: 28,
          })
          if (res && res.statusCode === 200) {
            try {
              apiData = res.json || JSON.parse(res.body)
              fetchOk = Array.isArray(apiData)
            } catch (_) {
              fetchOk = false
            }
          }
        } catch (httpErr) {
          console.warn('[bancos_listar] $http falhou:', httpErr)
          fetchOk = false
        }
      }

      // Se $http não estiver disponível ou falhar, tentar fetch se existir
      if (!fetchOk && typeof fetch === 'function') {
        try {
          const res = fetch('https://brasilapi.com.br/api/banks/v1')
          if (res && res.status === 200) {
            const bodyText = typeof res.text === 'function' ? res.text() : res.body
            apiData = JSON.parse(bodyText)
            fetchOk = Array.isArray(apiData)
          }
        } catch (fetchErr) {
          console.warn('[bancos_listar] fetch falhou:', fetchErr)
          fetchOk = false
        }
      }

      if (fetchOk && Array.isArray(apiData)) {
        const bancos = []
        for (let i = 0; i < apiData.length; i++) {
          const item = apiData[i]
          if (!item) continue
          const code = item.code != null ? String(item.code).trim() : ''
          const name = item.name != null ? String(item.name).trim() : ''
          if (!name) continue
          bancos.push({
            codigo: code,
            nome: name,
          })
        }

        bancos.sort(compareCodigoAsc)

        return e.json(200, {
          total: bancos.length,
          bancos: bancos,
        })
      }

      // Fallback: 20 bancos mais comuns ordenados por código
      const fallbackSorted = FALLBACK_BANCOS.slice().sort(compareCodigoAsc)
      return e.json(200, {
        total: fallbackSorted.length,
        bancos: fallbackSorted,
      })
    } catch (err) {
      console.error('[bancos_listar] Erro inesperado:', err)
      const fallbackSorted = FALLBACK_BANCOS.slice().sort(compareCodigoAsc)
      return e.json(200, {
        total: fallbackSorted.length,
        bancos: fallbackSorted,
      })
    }
  },
  $apis.requireAuth(),
)
