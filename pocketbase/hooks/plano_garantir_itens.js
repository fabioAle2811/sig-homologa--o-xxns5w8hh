// Rota: POST /backend/v1/plano/garantir-itens
//                        (?token=... | X-IfToken | X-Tronco-Token)
//                        body: { dry_run: true|false }
//
// REGRA DO TRONCO — E5 (Fábio, 11/11/2026)
//
// RECONCILIADOR IDEMPOTENTE do par conta N4 <-> item.
//
// Ele existe por duas razões:
//   1. APÓS o B1 criar o item e o B4 gravar o espelho, existe uma janela de
//      segundos em que a conta já foi salva e o `origem_id` ainda não. Se o
//      processo morrer no meio, o vínculo fica pendente. Esta rota religa por
//      CÓDIGO (nunca por nome — regra do Fábio: "qualquer alteração de um
//      caracter são dados perdidos").
//   2. É a PROVA DE IDEMPOTÊNCIA: a segunda execução tem de devolver
//      `criados: 0`. Se devolver qualquer outra coisa, o guard tem furo.
//
// O QUE ELA FAZ (nesta ordem):
//   (a) contas N4 ativas com comportamento que exige item, SEM espelho vivo
//       e SEM item de mesmo código -> CRIA o item (mesma matriz do guard)
//   (b) contas N4 com comportamento, SEM origem_id, mas com item vivo de
//       mesmo código -> grava o espelho (religa o vínculo)
//   (c) contas N4 com `origem_id` apontando para item que NÃO existe (id morto)
//       -> re-aponta para o item vivo de mesmo código, ou limpa o espelho
//
// O QUE ELA **NÃO** FAZ (de propósito):
//   - NÃO reclassifica comportamento (isso é a E6, com planilha aprovada)
//   - NÃO apaga nem desativa item (isso é a E7)
//   - NÃO toca em conta sem comportamento (não é assunto do tronco)
//   - NÃO mexe em estoque: quem nasce, nasce com 0
//
// SEGURANÇA:
//   - `dry_run` é o PADRÃO. Sem `{dry_run:false}` explícito, nada é gravado.
//   - Auth: superuser, Admin, ou token de serviço (secrets conhecidos).
//   - Idempotente: rodar 2× = mesmo estado; a 2ª devolve 0 criados.
//   - Relatório por conta: código, nome, ação, motivo. Nunca só um total.

routerAdd('POST', '/backend/v1/plano/garantir-itens', (e) => {
  try {
    var LOG = '[tronco/garantir-itens]'
    var reqInfo = e.requestInfo ? e.requestInfo() : null
    var authRecord = (reqInfo && reqInfo.auth) || null

    // ---------- auth ----------
    var isSuper = false
    try {
      isSuper = Boolean(
        authRecord &&
        (authRecord.collectionName === '_superusers' ||
          (typeof authRecord.isSuperuser === 'function' && authRecord.isSuperuser())),
      )
    } catch (_) {}

    var isAdminUser = false
    try {
      if (authRecord) {
        var role = String(
          (authRecord.getString
            ? authRecord.getString('role')
            : authRecord.get
              ? authRecord.get('role')
              : authRecord.role) || '',
        ).toLowerCase()
        if (role === 'admin') {
          isAdminUser = true
        }
      }
    } catch (_) {}

    function lerHeaderOuQuery(map, wantKey) {
      if (!map) return ''
      for (var k in map) {
        if (String(k).toLowerCase() === wantKey) {
          var v = map[k]
          if (v === null || v === undefined) return ''
          if (
            Array.isArray
              ? Array.isArray(v)
              : Object.prototype.toString.call(v) === '[object Array]'
          ) {
            return v.length > 0 ? String(v[0]) : ''
          }
          return String(v)
        }
      }
      return ''
    }

    var tokenParam =
      lerHeaderOuQuery(reqInfo && reqInfo.headers, 'x-tronco-token') ||
      lerHeaderOuQuery(reqInfo && reqInfo.headers, 'x-iftoken') ||
      lerHeaderOuQuery(reqInfo && reqInfo.query, 'token')

    if (!tokenParam) {
      var authHeader = lerHeaderOuQuery(reqInfo && reqInfo.headers, 'authorization')
      if (authHeader && authHeader.toLowerCase().indexOf('bearer ') === 0) {
        tokenParam = authHeader.substring(7).trim()
      }
    }

    var tokensValidos = []
    function coletarSegredo(chave) {
      try {
        var s = $secrets.get(chave)
        if (s && String(s).trim() !== '') tokensValidos.push(String(s).trim())
      } catch (_) {}
      try {
        var o = $os.getenv(chave)
        if (o && String(o).trim() !== '') tokensValidos.push(String(o).trim())
      } catch (_) {}
    }
    coletarSegredo('BACKFILL_PLANO_TOKEN')
    coletarSegredo('PB_SUPERUSER_TOKEN')
    coletarSegredo('ESTOQUE_MOV_TOKEN')

    var isTokenAuthorized = false
    if (tokenParam) {
      for (var t = 0; t < tokensValidos.length; t++) {
        if (tokensValidos[t] === tokenParam) {
          isTokenAuthorized = true
          break
        }
      }
    }

    if (!isSuper && !isAdminUser && !isTokenAuthorized) {
      return e.json(403, { success: false, error: 'Acesso restrito.' })
    }

    // ---------- dry_run é o PADRÃO ----------
    var body = (reqInfo && reqInfo.body) || {}
    var dryRun = true
    if (body.dry_run === false || body.dry_run === 'false' || body.dry_run === 0) {
      dryRun = false
    }

    // ---------- matriz (mesma do guard) ----------
    var ESPECIE = {
      insumo_estoque: 'sku',
      produto_venda: 'produto',
      produto_preparado: 'produto',
      produto_revenda: 'produto',
    }
    var TIPO_PRODUTO = {
      produto_venda: 'Producao',
      produto_preparado: 'Producao',
      produto_revenda: 'Revenda',
    }

    // ---------- carrega as contas N4 ativas ----------
    var contas = []
    var pageC = 1
    var PER = 500
    while (true) {
      var batch = []
      try {
        batch = $app.findRecordsByFilter(
          'plano_contas_itens',
          'nivel = 4',
          'codigo',
          PER,
          (pageC - 1) * PER,
        )
      } catch (errB) {
        return e.json(500, { success: false, error: 'Erro ao ler o plano: ' + String(errB) })
      }
      if (!batch || batch.length === 0) break
      for (var i2 = 0; i2 < batch.length; i2++) contas.push(batch[i2])
      if (batch.length < PER) break
      pageC++
    }

    var relatorio = []
    var criados = 0
    var religados = 0
    var espelhosLimpos = 0
    var semAcao = 0
    var erros = 0

    for (var c = 0; c < contas.length; c++) {
      var conta = contas[c]
      if (conta.get('ativo') === false) {
        semAcao++
        continue
      }
      var comp = String(conta.get('comportamento_item') || '').trim()
      if (!comp) {
        semAcao++
        continue
      }
      if (comp === 'sem_item') {
        semAcao++
        continue
      }
      var especie = ESPECIE[comp]
      if (!especie) {
        relatorio.push({
          conta: Number(conta.get('codigo') || 0),
          nome: String(conta.get('nome') || ''),
          acao: 'erro',
          motivo: 'comportamento desconhecido: ' + comp,
        })
        erros++
        continue
      }

      var codigo = Number(conta.get('codigo') || 0)
      if (!codigo) {
        semAcao++
        continue
      }

      var origemId = String(conta.get('origem_id') || '').trim()
      var origemTipo = String(conta.get('origem_tipo') || '').trim()

      // ---- item vivo de mesmo código ----
      var skuVivo = null
      try {
        skuVivo = $app.findFirstRecordByData('skus', 'codigo', codigo)
      } catch (_) {}
      var prodVivo = null
      try {
        prodVivo = $app.findFirstRecordByData('produtos', 'codigo', codigo)
      } catch (_) {}

      // ---- (c) espelho apontando para item morto ----
      var espelhoVivo = false
      if (origemId) {
        try {
          if (origemTipo === 'insumo') {
            $app.findRecordById('skus', origemId)
            espelhoVivo = true
          } else if (origemTipo === 'produto') {
            $app.findRecordById('produtos', origemId)
            espelhoVivo = true
          } else {
            try {
              $app.findRecordById('skus', origemId)
              espelhoVivo = true
            } catch (_) {
              try {
                $app.findRecordById('produtos', origemId)
                espelhoVivo = true
              } catch (_) {
                espelhoVivo = false
              }
            }
          }
        } catch (_) {
          espelhoVivo = false
        }
      }

      var itemAlvo = especie === 'sku' ? skuVivo : prodVivo

      // ---- caso A: item existe, espelho precisa ser gravado/religado ----
      if (itemAlvo && (!origemId || !espelhoVivo)) {
        var tipoEspelho = especie === 'sku' ? 'insumo' : 'produto'
        if (!dryRun) {
          try {
            conta.set('origem_tipo', tipoEspelho)
            conta.set('origem_id', String(itemAlvo.id || ''))
            $app.save(conta)
          } catch (errSave) {
            relatorio.push({
              conta: codigo,
              nome: String(conta.get('nome') || ''),
              acao: 'erro',
              motivo: 'falha ao gravar espelho: ' + String(errSave),
            })
            erros++
            continue
          }
        }
        religados++
        relatorio.push({
          conta: codigo,
          nome: String(conta.get('nome') || ''),
          acao: 'religou_espelho',
          motivo: espelhoVivo ? 'espelho apontava para item morto' : 'item existia sem espelho',
          item_id: String(itemAlvo.id || ''),
        })
        continue
      }

      // ---- caso B: espelho vivo mas item sumiu? já tratado acima ----
      if (espelhoVivo) {
        semAcao++
        continue
      }

      // ---- caso C: sem item nenhum -> cria ----
      if (!itemAlvo) {
        // guarda de duplicata: um código não pode ter as duas espécies vivas
        if (skuVivo && prodVivo) {
          relatorio.push({
            conta: codigo,
            nome: String(conta.get('nome') || ''),
            acao: 'erro',
            motivo: 'DUPLICADO: SKU e produto ativos com o mesmo código (R4)',
          })
          erros++
          continue
        }
        // existe item da OUTRA espécie: não inventa, reporta
        var outraEspecie = especie === 'sku' ? prodVivo : skuVivo
        if (outraEspecie) {
          relatorio.push({
            conta: codigo,
            nome: String(conta.get('nome') || ''),
            acao: 'conflito',
            motivo:
              'a conta pede ' +
              especie +
              ' mas o código já tem ' +
              (especie === 'sku' ? 'produto' : 'sku') +
              ' vivo — resolva o vínculo',
          })
          erros++
          continue
        }

        if (dryRun) {
          criados++
          relatorio.push({
            conta: codigo,
            nome: String(conta.get('nome') || ''),
            acao: 'criaria_' + especie,
            motivo: 'comportamento=' + comp,
          })
          continue
        }

        // ---- CRIA ----
        var contaPaiId = String(conta.get('conta_pai') || '').trim()
        var nomeConta = String(conta.get('nome') || '').trim()
        var criadoOk = false

        if (especie === 'sku') {
          try {
            var skusCol = $app.findCollectionByNameOrId('skus')
            var sku = new Record(skusCol)
            sku.set('codigo', codigo)
            sku.set('item', nomeConta)
            sku.set('ativo', true)
            if (contaPaiId) sku.set('plano_conta_pai', contaPaiId)
            sku.set('conta_estoque', true)
            sku.set('custo', 0)
            sku.set('estoque_minimo', 0)
            sku.set('estoque_atual', 0)
            try {
              var nat = $app.findFirstRecordByFilter('naturezas', 'nome = "Insumo"')
              if (nat) sku.set('natureza', nat.id)
            } catch (_) {}
            try {
              var fil = $app.findFirstRecordByFilter('filiais', 'ativa = true')
              if (fil) sku.set('filial_id', fil.id)
            } catch (_) {}
            $app.save(sku)
            conta.set('origem_tipo', 'insumo')
            conta.set('origem_id', String(sku.id || ''))
            $app.save(conta)
            criadoOk = true
            console.log(LOG + ' criou SKU codigo=' + codigo + ' id=' + sku.id)
          } catch (errSku) {
            relatorio.push({
              conta: codigo,
              nome: nomeConta,
              acao: 'erro',
              motivo: 'falha ao criar SKU: ' + String(errSku),
            })
            erros++
            continue
          }
        } else {
          var tipoProd = TIPO_PRODUTO[comp]
          try {
            var prodsCol = $app.findCollectionByNameOrId('produtos')
            var prod = new Record(prodsCol)
            prod.set('codigo', codigo)
            prod.set('nome', nomeConta)
            prod.set('tipo', tipoProd)
            prod.set('ativo', true)
            prod.set('origem', 'Interno')
            if (contaPaiId) prod.set('plano_conta_pai', contaPaiId)
            try {
              var filP = $app.findFirstRecordByFilter('filiais', 'ativa = true')
              if (filP) prod.set('filial_id', filP.id)
            } catch (_) {}
            // Revenda exige fornecedor/custo/unidade — o reconciliador NÃO inventa.
            if (tipoProd === 'Revenda') {
              relatorio.push({
                conta: codigo,
                nome: nomeConta,
                acao: 'pendente',
                motivo:
                  'revenda exige fornecedor/custo/unidade: crie pela tela do Plano, que coleta esses dados',
              })
              erros++
              continue
            }
            $app.save(prod)
            conta.set('origem_tipo', 'produto')
            conta.set('origem_id', String(prod.id || ''))
            $app.save(conta)
            criadoOk = true
            console.log(LOG + ' criou PRODUTO codigo=' + codigo + ' id=' + prod.id)
          } catch (errProd) {
            relatorio.push({
              conta: codigo,
              nome: nomeConta,
              acao: 'erro',
              motivo: 'falha ao criar produto: ' + String(errProd),
            })
            erros++
            continue
          }
        }

        if (criadoOk) {
          criados++
          relatorio.push({
            conta: codigo,
            nome: nomeConta,
            acao: 'criou_' + especie,
            motivo: 'comportamento=' + comp,
          })
        }
      }
    }

    console.log(
      LOG +
        ' dry_run=' +
        dryRun +
        ' criados=' +
        criados +
        ' religados=' +
        religados +
        ' erros=' +
        erros,
    )

    return e.json(200, {
      success: true,
      dry_run: dryRun,
      resumo: {
        contas_analisadas: contas.length,
        criados: criados,
        religados: religados,
        espelhos_limpos: espelhosLimpos,
        sem_acao: semAcao,
        erros: erros,
      },
      relatorio: relatorio,
    })
  } catch (errFatal) {
    console.error('[tronco/garantir-itens] erro fatal:', errFatal)
    return e.json(500, { success: false, error: String(errFatal) })
  }
})
