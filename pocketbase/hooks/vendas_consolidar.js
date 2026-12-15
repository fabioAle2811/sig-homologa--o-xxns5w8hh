// Server-side route: POST /backend/v1/vendas/consolidar
// CONSOLIDADOR DRE — camada contábil de vendas (modelo F360, Fábio 10/10):
//
//   RÉGUA NOVA (Fábio 06/11): Receita Bruta = pedido total (pré-desconto);
//   descontos/cortesias = DEDUÇÃO na 2101104. O par 2101116 (promo × subsídio)
//   se extingue — o subsídio entra no bruto da receita iFood e a promo da loja
//   vira dedução. Economicamente equivalente ao modelo anterior.
//
// Para cada dia+filial:
//   1. Receita bruta 1:1 por venda (PIX/banco, Assinada, granular genérica) —
//      bruto = valor + desconto_loja + desconto_ifood (split iFood) ou
//      valor + linha Desconto (pedidos não-iFood, caso 061091).
//   2. Taxas por modalidade (dos recebíveis do dia) — apropriação N3.
//   2b. DEDUÇÃO 2101104 = desconto_loja + desconto_ifood (split) + linhas
//       Desconto não-iFood + cortesias (lote próprio, com espelho 1000011).
//   3. Perna BANCO: PIX 1:1 pelo valor LÍQUIDO (casamento com extrato).
//
// Auth: segredo VENDAS_CONSOLIDAR_TOKEN. Body: {dia|de,ate, filial?, dry_run?}
routerAdd(
  'POST',
  '/backend/v1/vendas/consolidar',
  (e) => {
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
      expected = $secrets.get('VENDAS_CONSOLIDAR_TOKEN') || ''
    } catch (errS) {
      expected = ''
    }
    if (!expected || token !== expected) {
      return e.json(401, { error: 'Token inválido' })
    }

    const body = e.requestInfo().body || {}

    function normKey(s) {
      // À PROVA DE ENCODING (goja + NFC/NFD + arquivo misto — 3 versões anteriores
      // falharam, provado com debug 11/10): mantém SOMENTE codepoints [0-9a-z],
      // descarta todo o resto. Fonte 100% ASCII, sem regex com acento.
      const out = String(s || '').toLowerCase()
      let r = ''
      for (let i = 0; i < out.length; i++) {
        const c = out.charCodeAt(i)
        if ((c >= 48 && c <= 57) || (c >= 97 && c <= 122)) r += out[i]
      }
      return r
    }

    // Normalização padrão CRM (NFKD, sem acentos, uppercase, sem pontuação, espaços colapsados)
    function normalizaNome(s) {
      let out = String(s || '').normalize('NFKD')
      out = out.replace(/[\u0300-\u036f]/g, '')
      out = out.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ')
      out = out.replace(/\s+/g, ' ').trim()
      return out
    }

    // Similaridade Jaro-Winkler inline em JS puro para deduplicação/reuso fuzzy conservador
    function calcularJaroWinkler(s1, s2) {
      if (s1 === s2) return 1.0
      var len1 = s1.length
      var len2 = s2.length
      if (len1 === 0 || len2 === 0) return 0.0

      var matchDistance = Math.floor(Math.max(len1, len2) / 2) - 1
      if (matchDistance < 0) matchDistance = 0

      var s1Matches = new Array(len1)
      var s2Matches = new Array(len2)
      for (var i = 0; i < len1; i++) {
        s1Matches[i] = false
      }
      for (var j = 0; j < len2; j++) {
        s2Matches[j] = false
      }

      var matches = 0
      for (var i1 = 0; i1 < len1; i1++) {
        var start = Math.max(0, i1 - matchDistance)
        var end = Math.min(i1 + matchDistance + 1, len2)
        for (var k = start; k < end; k++) {
          if (s2Matches[k]) continue
          if (s1.charAt(i1) !== s2.charAt(k)) continue
          s1Matches[i1] = true
          s2Matches[k] = true
          matches++
          break
        }
      }

      if (matches === 0) return 0.0
      var transpositions = 0
      var point = 0
      for (var i2 = 0; i2 < len1; i2++) {
        if (!s1Matches[i2]) {
          continue
        }
        while (!s2Matches[point]) {
          point++
        }
        if (s1.charAt(i2) !== s2.charAt(point)) {
          transpositions++
        }
        point++
      }
      var halfTranspositions = transpositions / 2

      var jaro = (matches / len1 + matches / len2 + (matches - halfTranspositions) / matches) / 3

      var prefixLength = 0
      var maxPrefix = Math.min(4, Math.min(len1, len2))
      for (var p = 0; p < maxPrefix; p++) {
        if (s1.charAt(p) === s2.charAt(p)) {
          prefixLength++
        } else {
          break
        }
      }

      var winkler = jaro + prefixLength * 0.1 * (1 - jaro)
      if (winkler > 1.0) winkler = 1.0
      return winkler
    }

    // Cache e resolução de produto na coleção produtos por nome normalizado ou codigo
    const produtoCachePorTexto = {}
    let produtosCacheLista = null

    function resolverProduto(textoProduto) {
      const raw = String(textoProduto || '').trim()
      if (!raw) return ''
      if (produtoCachePorTexto[raw] !== undefined) {
        return produtoCachePorTexto[raw]
      }

      if (produtosCacheLista === null) {
        try {
          produtosCacheLista = $app.findRecordsByFilter('produtos', 'ativo = true', 'id', 0, 0)
        } catch (errP) {
          try {
            produtosCacheLista = $app.findRecordsByFilter('produtos', '', 'id', 0, 0)
          } catch (_) {
            produtosCacheLista = []
          }
        }
      }

      const pNorm = normalizaNome(raw)
      const isNum = /^\d+$/.test(raw)
      const numVal = isNum ? Number(raw) : null

      // 1. Casamento por codigo (quando raw for numérico)
      if (isNum && numVal !== null) {
        const matchesCod = produtosCacheLista.filter((p) => {
          const cod = Number(p.get ? p.get('codigo') : p.codigo)
          return cod === numVal
        })
        if (matchesCod.length === 1) {
          produtoCachePorTexto[raw] = matchesCod[0].id
          return matchesCod[0].id
        }
        if (matchesCod.length > 1) {
          // Ambíguo: não gravar
          produtoCachePorTexto[raw] = ''
          return ''
        }
      }

      // 2. Casamento por nome normalizado
      if (pNorm) {
        const matchesNome = produtosCacheLista.filter((p) => {
          const nm = String(p.get ? p.get('nome') : p.nome || '')
          return normalizaNome(nm) === pNorm
        })
        if (matchesNome.length === 1) {
          produtoCachePorTexto[raw] = matchesNome[0].id
          return matchesNome[0].id
        }
        if (matchesNome.length > 1) {
          // Ambíguo: não gravar
          produtoCachePorTexto[raw] = ''
          return ''
        }
      }

      produtoCachePorTexto[raw] = ''
      return ''
    }

    // RÉGUA DO FIADO (Fábio, 07/12/2026): o relatório do Mogo às vezes devolve a
    // modalidade como "Repique" — é ERRO DE RELATÓRIO, o certo é Venda Fiado.
    // A captura já corrige na origem (`vendas_capture.py`), mas o consolidador
    // também precisa reconhecer a grafia: linhas gravadas ANTES da contingência
    // (ou vindas de outro caminho) não podem cair no silêncio de `semDePara`.
    // `normKey('Venda Fiado')` = 'vendafiado' (com O, não com A) — por isso
    // 'vendafiado' PRECISA estar na lista, senão a regra não pega.
    const MODALIDADES_FIADO = {
      assinada: 1,
      vendafiada: 1,
      vendafiada1: 1,
      vendafiado: 1,
      fiado: 1,
      fiada: 1,
      fiada1: 1,
      repique: 1,
    }
    function ehModalidadeFiado(mod) {
      return MODALIDADES_FIADO[normKey(mod)] === 1
    }

    // Cache e resolução de favorecido (cliente) na coleção fornecedores e clientes_alias
    const colFornecedores = $app.findCollectionByNameOrId('fornecedores')
    // id da relação `perfis` -> tipos_favorecido "Cliente"
    const PERFIL_CLIENTE_ID = '86le6djs915soox'
    const favorecidoCachePorNorm = {}

    // CONTA DO PLANO GERENCIAL a partir do código de receita (Fábio, 20/11/2026).
    //
    // `plano_contas_padrao` em `fornecedores` é TEXT e guarda o **id** do
    // registro em `plano_contas_itens`. A rotina recebe o **código** da conta de
    // receita (1000003, 1000005, 1000010, 1000012...) vindo da modalidade, então
    // precisa traduzir código → id.
    //
    // Cache por código: a consolidação chama isto milhares de vezes por dia.
    const contaPlanoCachePorCodigo = {}
    function acharContaPlanoPorCodigo(codigo) {
      const cod = String(codigo || '').trim()
      if (!cod) return ''
      if (Object.prototype.hasOwnProperty.call(contaPlanoCachePorCodigo, cod)) {
        return contaPlanoCachePorCodigo[cod]
      }
      let id = ''
      try {
        const recs = $app.findRecordsByFilter(
          'plano_contas_itens',
          'codigo = {:cod} && ativo = true',
          'id',
          1,
          0,
          { cod: Number(cod) },
        )
        if (recs && recs.length > 0) id = recs[0].id
      } catch (errBuscaConta) {
        id = ''
      }
      contaPlanoCachePorCodigo[cod] = id
      return id
    }

    function resolverOuCriarFavorecidoCliente(
      textoCliente,
      filialOrigem,
      contaReceitaCodigo,
      telefoneCliente,
    ) {
      const raw = String(textoCliente || '').trim()
      if (!raw) return ''
      const nn = normalizaNome(raw)
      if (!nn) return ''

      const cacheKey =
        nn +
        (filialOrigem ? '|' + filialOrigem : '') +
        (telefoneCliente ? '|t' + telefoneCliente : '')

      // GUARD DA TORNEIRA (Fábio 27/10): o telefone é a fonte principal das
      // duplicatas familiares — o consolidador criava cadastro novo por NOME
      // sem olhar que o telefone já pertence a outro cadastro (mesmo domicílio,
      // pessoas distintas: Maira/Karina Oliveira, os Leonardos). Quando o
      // telefone do cliente da venda já existe em outro cadastro com nome
      // normalizado DIFERENTE, não cria em silêncio: usa o cadastro existente
      // e marca revisar=true nos dois para decisão humana.
      if (telefoneCliente) {
        try {
          const porTel = $app.findRecordsByFilter(
            'fornecedores',
            'telefone = {:t} && ativo = true',
            'created',
            5,
            0,
            { t: telefoneCliente },
          )
          if (porTel.length > 0) {
            const outroNome = porTel.some((p) => normalizaNome(p.get('nome')) !== nn)
            if (outroNome) {
              for (const p of porTel) {
                if (!p.get('revisar')) {
                  p.set('revisar', true)
                  try {
                    $app.save(p)
                  } catch (errRev) {
                    // não falha a venda por causa do flag de revisão
                  }
                }
              }
              // usa o cadastro existente mais antigo (dono histórico do telefone)
              favorecidoCachePorNorm[cacheKey] = porTel[0].id
              return porTel[0].id
            }
          }
        } catch (errTel) {
          // telefone não é unique nem indexado — segue o fluxo por nome
        }
      }

      if (favorecidoCachePorNorm[cacheKey] !== undefined) {
        return favorecidoCachePorNorm[cacheKey]
      }

      // ALIAS DE CLIENTE (Fábio, 20/11/2026).
      //
      // A grafia que vem do Mogo ("Luiz Henrique Gonçalves Da Silva (Func)") é
      // registrada em `clientes_alias` apontando para o cadastro canônico. O
      // comentário antigo dizia que esta função olhava `clientes_alias` — mas
      // não olhava: NENHUMA consulta existia. Resultado: cada grafia virava um
      // cadastro novo em vez de cair no canônico já unificado.
      //
      // Fica ANTES da busca por nome de propósito: o alias é decisão humana
      // explícita e vence o casamento automático.
      try {
        const porAlias = $app.findRecordsByFilter(
          'clientes_alias',
          'alias_norm = {:nn} && ativo = true',
          'created',
          5,
          0,
          { nn: nn },
        )
        if (porAlias.length > 0) {
          const alvoAliasId = String(porAlias[0].get('favorecido') || '').trim()
          if (alvoAliasId) {
            try {
              const alvoAlias = $app.findRecordById('fornecedores', alvoAliasId)
              if (alvoAlias) {
                favorecidoCachePorNorm[cacheKey] = alvoAlias.id
                return alvoAlias.id
              }
            } catch (errAlvoAlias) {
              // alias aponta para cadastro inexistente: segue o fluxo normal
            }
          }
        }
      } catch (errAliasVenda) {
        // coleção indisponível: não impede a consolidação
      }

      // REATIVAÇÃO EXPLÍCITA (Fábio, 21/11/2026) — OPÇÃO B.
      //
      // DEFEITO QUE ISTO FECHA: a busca abaixo NÃO filtrava `ativo`, então o
      // consolidador encontrava um cadastro INATIVO e lançava nele. No dia
      // seguinte, o bloco `migracaoFavorecido` via "inativo com lançamento
      // ativo" e o RESSUSCITAVA — o "Walking Dead": cadastros que o Fábio tinha
      // unificado/limpo voltavam à tela sozinhos. Prova: os 491 inativos de
      // hoje têm ZERO lançamento, porque a religação já levou todos.
      //
      // A REGRA AGORA É DECLARADA, NÃO ACIDENTAL:
      //   - se existe cadastro ATIVO com o nome, usa ele (comportamento normal);
      //   - se só existe INATIVO, ele é REATIVADO na hora, com trilha na
      //     observação — o Fábio quer esse alerta para analisar;
      //   - nunca se cria um cadastro novo só porque o existente estava inativo
      //     (isso duplicaria indefinidamente).
      //
      // O filtro por `ativo` continua AUSENTE de propósito: a reativação
      // depende de encontrar o inativo. O que muda é que agora ela é
      // intencional, síncrona e registrada — não um efeito colateral do dia
      // seguinte.
      let candidatos = []
      try {
        candidatos = $app.findRecordsByFilter('fornecedores', 'nome_norm = {:nn}', '', 10, 0, {
          nn: nn,
        })
      } catch (errNn) {
        candidatos = []
      }
      if (candidatos.length === 0) {
        try {
          candidatos = $app.findRecordsByFilter('fornecedores', 'nome = {:n}', '', 10, 0, {
            n: raw,
          })
        } catch (errN) {
          candidatos = []
        }
      }

      // Prefere SEMPRE um ativo. Só cai no inativo quando não há ativo nenhum.
      if (candidatos.length > 0) {
        const ativosC = candidatos.filter((c) => c.get('ativo') === true)
        if (ativosC.length > 0) {
          candidatos = ativosC
        }
      }

      let escolhido = null
      if (candidatos.length === 1) {
        escolhido = candidatos[0]
      } else if (candidatos.length > 1) {
        // desempate conservador (Fábio 27/10): mesmo telefone → mesmo cadastro;
        // senão, filial de origem; senão, ATIVO (Régua C 08/11: o dedupe deixa o
        // absorvido INATIVO com o mesmo nome — lançar no inativo esconde o lanc
        // da tela); senão, o mais antigo.
        const porFilial = candidatos.filter((p) => {
          const fil = String(p.get('filial') || '')
          return filialOrigem && (fil === filialOrigem || fil === String(filialOrigem))
        })
        const baseFav = porFilial.length > 0 ? porFilial : candidatos
        const ativosFav = baseFav.filter((p) => p.get('ativo') === true)
        escolhido = ativosFav.length > 0 ? ativosFav[0] : baseFav[0]
        if (candidatos.length > 1) {
          for (const p of candidatos) {
            if (!p.get('revisar')) {
              p.set('revisar', true)
              try {
                $app.save(p)
              } catch (errRev2) {
                // não falha a venda
              }
            }
          }
        }
      }

      if (escolhido) {
        // REATIVAÇÃO EXPLÍCITA (opção B, Fábio 21/11/2026).
        //
        // O cadastro encontrado estava INATIVO e vai receber um lançamento.
        // Reativamos AQUI, no mesmo instante, com trilha — em vez de deixar a
        // rotina do dia seguinte ressuscitar em silêncio:
        //   - o Fábio recebe o alerta no log e pode analisar;
        //   - não existe janela em que o lançamento aponte para um inativo;
        //   - e o comportamento é o mesmo de antes, só que declarado.
        try {
          if (escolhido.get('ativo') !== true) {
            escolhido.set('ativo', true)
            const obsRe = String(escolhido.getString('observacao') || '')
            const tagRe = 'reativado-vendas:' + new Date().toISOString().slice(0, 10)
            if (obsRe.indexOf('reativado-vendas:') === -1) {
              escolhido.set(
                'observacao',
                (obsRe ? obsRe + ' | ' : '') + tagRe + ' (recebeu lancamento de venda)',
              )
            }
            $app.save(escolhido)
            console.log(
              '[vendas_consolidar] REATIVADO favorecido id=' +
                escolhido.id +
                ' nome="' +
                String(escolhido.getString('nome') || '') +
                '" motivo="cadastro inativo recebeu lancamento de venda"',
            )
          }
        } catch (errReativa) {
          console.log('[vendas_consolidar] falha ao reativar: ' + String(errReativa))
        }

        // A conta do Plano Gerencial acompanha a modalidade (Fábio, 20/11/2026).
        // Só preenche quando o cadastro ainda não tem conta: é dado do CRM
        // Clientes e não deve ser sobrescrito a cada venda consolidada.
        if (contaReceitaCodigo) {
          try {
            if (!String(escolhido.get('plano_contas_padrao') || '').trim()) {
              var contaAlvoEsc = acharContaPlanoPorCodigo(contaReceitaCodigo)
              if (contaAlvoEsc) {
                escolhido.set('plano_contas_padrao', contaAlvoEsc)
                $app.save(escolhido)
              }
            }
          } catch (errContaEsc) {
            console.log('[favorecido_conta] falha ao gravar conta: ' + String(errContaEsc))
          }
        }
        favorecidoCachePorNorm[cacheKey] = escolhido.id
        return escolhido.id
      }

      // criar novo favorecido cliente
      // REGRA FÁBIO 16/11: todo cadastro originado por VENDAS nasce com Perfil Cliente.
      // Antes gravávamos só o boolean legado `isCliente` e NÃO a relation `perfis` nem
      // `tipo_favorecido` — o hook fornecedores_perfis_display não tinha de onde
      // sintetizar e o registro nascia ATIVO e SEM PERFIL (4 casos na base).
      try {
        const recF = new Record(colFornecedores)
        recF.set('nome', raw)
        recF.set('nome_norm', nn)
        recF.set('tipo_pessoa', 'PF')
        recF.set('isCliente', true)
        recF.set('tipo_favorecido', 'Cliente')
        recF.set('perfis', [PERFIL_CLIENTE_ID])
        recF.set('perfis_display', 'Cliente')
        recF.set('ativo', true)
        if (telefoneCliente) recF.set('telefone', telefoneCliente)
        if (filialOrigem) recF.set('filial', filialOrigem)
        recF.set('origem_crm', 'consolidador-vendas')
        // CONTA DO PLANO GERENCIAL (Fábio, 20/11/2026).
        //
        // ANTES: `recF.set('conta', contaReceitaCodigo)` — mas em `fornecedores`
        // `conta` é a conta BANCÁRIA (tem cod_banco/agencia/digito ao lado), não
        // a conta do Plano. O código de receita (1000003, 1000005...) ia para o
        // campo errado e o CRM ficava sem a conta gerencial.
        //
        // AGORA: `plano_contas_padrao` recebe o ID da conta do Plano (campo é
        // text, guarda o id do registro) — é o campo que o CRM Clientes usa.
        try {
          var contaAlvoNova = acharContaPlanoPorCodigo(contaReceitaCodigo)
          if (contaAlvoNova) recF.set('plano_contas_padrao', contaAlvoNova)
        } catch (errContaNova) {
          console.log('[favorecido_conta] falha ao resolver conta: ' + String(errContaNova))
        }
        $app.save(recF)
        favorecidoCachePorNorm[cacheKey] = recF.id
        return recF.id
      } catch (errCria) {
        return ''
      }
    }

    const body_dia = readVal(body, 'dia')
    const body_de = readVal(body, 'de')
    const body_ate = readVal(body, 'ate')
    const body_filial = readVal(body, 'filial')
    const rawDry = readVal(body, 'dry_run') || readVal(body, 'dryRun') || ''
    const dryRun = ['1', 'true', 'yes', 'sim'].includes(String(rawDry).toLowerCase())

    // Range mode: de/ate (inclusive), senão dia único
    const isRangeMode = !body_dia && body_de && body_ate
    let dias = []
    if (body_dia) {
      dias = [body_dia]
    } else if (isRangeMode) {
      const d0 = new Date(body_de + 'T12:00:00Z')
      const d1 = new Date(body_ate + 'T12:00:00Z')
      for (let d = new Date(d0); d <= d1; d.setUTCDate(d.getUTCDate() + 1)) {
        dias.push(d.toISOString().slice(0, 10))
      }
    } else {
      return e.json(400, { error: 'Informe dia OU de+ate' })
    }

    function dataISO(dia) {
      return dia + ' 00:00:00.000Z'
    }
    function diaMais(dia, n) {
      const d = new Date(dia + 'T12:00:00Z')
      d.setUTCDate(d.getUTCDate() + n)
      return d.toISOString().slice(0, 10)
    }

    // loteDeVenda — chave de lote por venda (granularidade 1 venda = 1 lote)
    function loteDeVenda(prefixo, slug, dia, sufixoModal, np, usados) {
      let base = prefixo + slug + '-' + dia
      if (sufixoModal) base += '-' + sufixoModal
      let npSlug = String(np || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '')
        .slice(0, 24)
      if (!npSlug) npSlug = 'snp'
      // FIX 09/11: se este lote JÁ existe no banco (pré-carregado em `usados`),
      // ele é a MESMA venda — reutiliza o id em vez de abrir '-2', '-3'...
      // Antes, cada re-consolidação do dia criava uma cópia nova do PIX.
      const chave = base + '-' + npSlug
      if (usados.has(chave)) {
        return chave
      }
      usados.add(chave)
      return chave
    }

    const resultados = []
    const resultadosRange = []
    const erros = []
    const avisos = []
    const totalsRange = {
      lancamentos: 0,
      banco_lancamentos: 0,
      banco_valor: 0,
      assinada_lancamentos: 0,
      assinada_valor: 0,
      granular_lancamentos: 0,
      granular_valor: 0,
      receita_bruta: 0,
      taxas_total: 0,
    }
    let diasOk = 0
    let diasBloqueados = 0
    let diasErro = 0

    // MIGRAÇÃO LEGADA REMOVIDA (Fábio, 13/12/2026).
    //
    // Aqui vivia um laço que inativava os lotes AGREGADOS de receita
    // (`dre-vendas-<dia>`) para substituí-los pelos lançamentos 1:1 por venda.
    //
    // MEDIDO ANTES DE REMOVER: ela pegava ZERO registros — e o campo
    // `motivo_exclusao` que ela gravaria estava vazio em TODOS os lançamentos
    // (inclusive nos inativos). Ou seja: nunca executou. Foi escrita, o QA
    // compilou, e o runtime nunca a rodou — mesmo padrão de hook sem 2º
    // argumento que já apareceu neste projeto.
    //
    // POR QUE SAI: além de morta, era perigosa. O filtro pegava qualquer
    // `dre-vendas-` com natureza Crédito e descrição diferente de
    // "Subsídio iFood custeado". Bastava alguém criar um lote assim para ela
    // começar a inativar em massa — foi essa a família do estrago de 10/12.
    //
    // E o consolidador NÃO PRECISA inativar: ele grava/atualiza por chave e
    // apaga o que saiu da fonte. Não existe mais motivo para marcar inativo.

    // modalidades_pgto → mapa de contas (receita/taxa) por nome e textos PDV
    const modByTexto = {}
    try {
      const mods = $app.findRecordsByFilter('modalidades_pgto', 'ativo = true', '', 100, 0)
      for (const m of mods) {
        const entry = {
          rec: String(m.get('conta_receita') || ''),
          taxa: String(m.get('conta_taxa') || ''),
          rota: String(m.get('rota') || ''),
          nome: String(m.get('nome') || ''),
        }
        modByTexto[normKey(m.get('nome'))] = entry
        let textos = m.get('textos_pdv') || []
        if (typeof textos === 'string') {
          try {
            textos = JSON.parse(textos)
          } catch (errP) {
            textos = []
          }
        }
        if (Array.isArray(textos) && textos.length > 0 && typeof textos[0] === 'number') {
          let s = ''
          for (let ci = 0; ci < textos.length; ci++) s += String.fromCharCode(textos[ci])
          try {
            textos = JSON.parse(s)
          } catch (errQ) {
            textos = []
          }
        }
        for (const t of textos) {
          const tk = normKey(t)
          if (tk && !modByTexto[tk]) modByTexto[tk] = entry
        }
      }
    } catch (errM) {
      return e.json(500, { error: 'falha ao ler modalidades_pgto — ' + String(errM) })
    }

    // ------------------------------------------------------------------
    // RÉGUA iFOOD POR PEDIDO (Fábio 09/11): o canal iFood deixa de sair da
    // `vendas` (que é MOGO) e passa a vir de ifood_pedidos + ifood_conc.
    // Sem isso a receita duplica: a `vendas` lança a leitura que o MOGO faz do
    // pedido iFood E a régua lança o relatório do iFood — R$ 214.439,51 + R$
    // 218.101,66 onde a receita real é R$ 217.631,00 (out/26).
    // `conta_receita = 1000012` em modalidades_pgto é o que marca o canal iFood.
    // Os outros canais (mesa, balcão, delivery próprio, PIX, cartões, vouchers)
    // continuam saindo do Mogo normalmente.
    // ------------------------------------------------------------------
    const CONTAS_CANAL_IFOOD = { 1000012: 1 }
    function ehCanalIfood(entryMod) {
      if (!entryMod) return false
      return CONTAS_CANAL_IFOOD[String(entryMod.rec || '')] === 1
    }

    const contasByCodigo = {}
    function contaId(codigo) {
      if (!codigo) return ''
      if (contasByCodigo[codigo] !== undefined) return contasByCodigo[codigo]
      try {
        const recs = $app.findRecordsByFilter('plano_contas_itens', 'codigo = {:c}', '', 1, 0, {
          c: codigo,
        })
        contasByCodigo[codigo] = recs.length > 0 ? recs[0].id : ''
      } catch (errC) {
        contasByCodigo[codigo] = ''
      }
      return contasByCodigo[codigo]
    }

    const filiaisDb = $app.findRecordsByFilter('filiais', '', '', 100, 0)
    const filialByName = {}
    for (const f of filiaisDb) {
      filialByName[String(f.get('nome') || '')] = f
    }

    const col = $app.findCollectionByNameOrId('lancamentos')

    for (const dia of dias) {
      for (const fname in filialByName) {
        const filialRecord = filialByName[fname]
        const filial = String(filialRecord.get('nome') || '')
        if (body_filial && body_filial !== filial) continue
        const filialRecordId = filialRecord.id
        // O slug continua derivado do nome APENAS como rótulo legível do lote.
        // Ele NAO É MAIS CHAVE DE NADA: a busca de lotes existentes passou a ser
        // por `filial` (relação/id) + dia — ver PREFIXOS_RECEITA abaixo. Assim,
        // renomear a filial continua mudando o texto do lote novo, mas o lote
        // antigo SEMPRE é encontrado e limpo, porque a busca não olha o nome.
        const slug = filial.toLowerCase().replace(/[^a-z0-9]+/g, '-')
        const loteId = 'dre-vendas-' + slug + '-' + dia
        const loteCortesiaId = 'ded-cortesia-' + slug + '-' + dia
        const cidCortesia = contaId('2101104')

        let vendas = []
        try {
          vendas = $app.findRecordsByFilter(
            'vendas',
            '(filial = {:f} || filial = {:fn}) && data >= {:de} && data < {:ate}',
            'created',
            0,
            0,
            {
              f: filialRecordId,
              fn: filial,
              de: dataISO(dia),
              ate: dataISO(diaMais(dia, 1)),
            },
          )
        } catch (errV) {
          try {
            vendas = $app.findRecordsByFilter(
              'vendas',
              'filial = {:fn} && data >= {:de} && data < {:ate} && ativo = true',
              'created',
              0,
              0,
              { fn: filial, de: dataISO(dia), ate: dataISO(diaMais(dia, 1)) },
            )
          } catch (errV2) {
            erros.push(filial + ' ' + dia + ': falha ao ler vendas — ' + String(errV2))
            continue
          }
        }
        // Venda INATIVADA não é receita (07/12/2026): o filtro antigo só olhava
        // a data e comentava "ativo=false não existe na coleção" — mas existe,
        // e uma venda excluída pelo dono continuava virando crédito no DRE.
        // `ativo` nulo conta como ativo (é o default dos registros antigos).
        vendas = vendas.filter((v) => {
          const d = String(v.get('data') || '').slice(0, 10)
          if (d !== dia) return false
          const ativo = v.get('ativo')
          return ativo === undefined || ativo === null || ativo === true
        })

        if (vendas.length === 0) {
          resultados.push({ filial: filial, dia: dia, lancamentos: 0, nota: 'sem vendas' })
          continue
        }

        // proteção reenvio — idempotência REAL (08/11): os lançamentos de receita
        // nascem com lote_id 'vendas-granular-...', 'assinada-vendas-...' e
        // 'banco-vendas-...' (por venda), NÃO 'dre-vendas-...'. A busca antiga só
        // via dedução/taxas — cada re-consolidação criava uma camada nova de
        // receita sem apagar a anterior (Receita Bruta inflada ~R$ 716 mil em
        // out/26). A busca agora cobre TODOS os lotes de receita do dia+filial
        // (formato novo e o legado '...-ifoodonline-<dia>-<np>').
        // FIX 09/11 (Fábio): a perna BANCO (PIX) saiu desta busca.
        // Os PIX nascem `liquidado = true` por design (1 lançamento por venda,
        // já liquidado no banco), então incluí-los aqui fazia o guard bloquear
        // QUALQUER dia com PIX — 48 de 62 dias de out/26 ficavam impossíveis de
        // re-consolidar. Pior: o delete abaixo apagava os PIX (com seus vínculos
        // de conciliação) antes da perna banco recriá-los. Cada perna tem o seu
        // próprio guard (a perna banco tem o `bancoBloqueado` mais adiante).
        // BUSCA POR FILIAL-ID + DIA, NUNCA POR NOME (Fábio, 14/11/2026).
        //
        // DEFEITO QUE ISTO CORRIGE: antes era `lote_id = {:l}`, com {:l} =
        // 'dre-vendas-<slug>-<dia>'. O slug nasce do NOME da filial
        // (`loteId = 'dre-vendas-' + slug + '-' + dia`). Quando o nome mudou de
        // "Spazio" para "Spazio Santo Disco", o lote virou
        // 'dre-vendas-spazio-santo-disco-<dia>' e o antigo
        // 'dre-vendas-spazio-<dia>' DEIXOU DE SER ENCONTRADO — nunca era
        // apagado. Resultado medido: 31 dias com DOIS lotes ativos e o DRE
        // somando R$ 11.176,24 a mais (2101107 R$ 10.673,17 + 2101108 R$ 503,07).
        //
        // `filial` é RELAÇÃO (id) — o id nunca muda quando o nome muda.
        // O dia é sufixo do lote. Os prefixos são lista fechada no código.
        // Assim a busca é imune a renomear filial.
        const PREFIXOS_RECEITA = [
          'dre-vendas-',
          'vendas-granular-',
          'assinada-vendas-',
          'assinada-desconto-vendas-',
          'ded-cortesia-',
        ]
        let existentes = []
        try {
          const candidatos = $app.findRecordsByFilter(
            'lancamentos',
            'filial = {:f} && lote_id ~ {:dd}',
            '-created',
            4000,
            0,
            { f: filialRecordId, dd: dia },
          )
          existentes = candidatos.filter(function (r) {
            let lt = ''
            try {
              lt = String(r.getString ? r.getString('lote_id') : r.get('lote_id') || '')
            } catch (_) {
              lt = ''
            }
            if (lt.indexOf(dia) < 0) return false
            for (let pi = 0; pi < PREFIXOS_RECEITA.length; pi++) {
              if (lt.indexOf(PREFIXOS_RECEITA[pi]) === 0) return true
            }
            return false
          })
        } catch (errE) {
          existentes = []
        }
        // Bloqueia o dia SÓ se houver registro CONCILIADO (vínculo bancário
        // real, que não pode ser refeito) ou EDITADO dentro de um lote de
        // RECEITA (dre-vendas / vendas-granular). Um `editado` em lote de
        // FIADO não pode travar a receita do dia: são pernas independentes, e
        // o delete protegido preserva o fiado.
        // `liquidado` sozinho não bloqueia (PIX nasce liquidado por design).
        //
        // BUG CORRIGIDO 14/12/2026 — a perna de fiado tem DOIS prefixos e só o
        // primeiro estava na lista: `assinada-desconto-vendas-` (o par de
        // DESCONTO de funcionário) não começa com `assinada-vendas`, caía no
        // `return true` e travava o DIA INTEIRO. Medido: R$ 1,08 (14/11),
        // R$ 5,40 (15/11), R$ 2,70 (03/12) e R$ 9,30 (06/12) — R$ 18,48
        // bloqueando R$ 1.101,43 de dedução. Lista de prefixos, e não
        // comparação solta, para a próxima perna nascer já coberta.
        const PREFIXOS_FIADO = ['assinada-vendas-', 'assinada-desconto-vendas-']
        const ehLoteFiado = (lt) => PREFIXOS_FIADO.some((p) => lt.indexOf(p) === 0)
        const bloqueado = existentes.some((r) => {
          if (r.get('conciliado') === true) return true
          if (r.get('editado') !== true) return false
          let lt = ''
          try {
            lt = String(r.getString('lote_id') || '')
          } catch (_) {
            lt = ''
          }
          if (ehLoteFiado(lt)) return false
          return true
        })
        if (bloqueado && !dryRun) {
          const msgBloq =
            filial +
            ' ' +
            dia +
            ': lote ' +
            loteId +
            ' tem registro conciliado/editado — desconcilie antes'
          erros.push(msgBloq)
          if (isRangeMode) {
            diasBloqueados++
            resultadosRange.push({
              dia: dia,
              status: 'bloqueado',
              mensagem: msgBloq,
              lancamentos: 0,
              banco_lancamentos: 0,
              banco_valor: 0,
              assinada_lancamentos: 0,
              assinada_valor: 0,
              granular_lancamentos: 0,
              granular_valor: 0,
              receita_bruta: 0,
              taxas_total: 0,
            })
          }
          continue
        }

        // ---- 1) receita bruta — RÉGUA NOVA (Fábio 06/11): Receita Bruta =
        // pedido total (pré-desconto); descontos/cortesias = DEDUÇÃO 2101104.
        const recita = {} // Mantido vazio (zero agregados de receita)
        let descontoIF = 0 // métrica: linha Desconto origem IFood
        let descontoEstab = 0 // métrica: linha Desconto origem Estabelecimento
        let cortesiaDia = 0 // dedução 2101104 (cortesias)
        let dedLojaIfood = 0 // dedução 2101104: desconto_loja (pedidos iFood)
        let dedIfoodSub = 0 // dedução 2101104: desconto_ifood (subsídio)
        let brutoIfood = 0 // receita bruta iFood = Σ (valor + desconto_loja + desconto_ifood)
        // `semDePara` alimenta o dry-run (projeção) e `semDeParaDia` a execução
        // real — os dois caminhos de `resultados.push` precisam do diagnóstico.
        const semDePara = {}
        const semDeParaDia = {}
        const semDeParaIds = {} // evita contar a MESMA venda duas vezes
        const linhaDescontoPorNp = {} // desconto de loja documentado em LINHA (pedidos não-iFood)
        const splitNps = new Set() // pedidos com desconto nas COLUNAS split (iFood)
        const funcionarioNps = new Set() // RÉGUA C: pedidos de funcionário (desconto no campo)
        for (const v of vendas) {
          const mod = String(v.get('modalidade') || '')
          if (mod === 'Desconto') {
            const o = String(v.get('desconto_origem') || '')
            if (o === 'IFood') descontoIF += Number(v.get('valor') || 0)
            else descontoEstab += Number(v.get('valor') || 0)
            if (o !== 'IFood') {
              const npL = String(v.get('numero_pedido') || '')
              linhaDescontoPorNp[npL] = (linhaDescontoPorNp[npL] || 0) + Number(v.get('valor') || 0)
            }
            continue
          }
          if (mod === 'Cortesia') {
            cortesiaDia += Number(v.get('valor') || 0)
            continue
          }
          dedLojaIfood += Number(v.get('desconto_loja') || 0)
          dedIfoodSub += Number(v.get('desconto_ifood') || 0)
          if (Number(v.get('desconto_loja') || 0) > 0 || Number(v.get('desconto_ifood') || 0) > 0) {
            splitNps.add(String(v.get('numero_pedido') || ''))
          }
          // RÉGUA C (Fábio 08/11): pedidos de funcionário (desconto no CAMPO) têm o
          // desconto coberto pelo PAR 1:1 no lote da venda — fora da dedução agregada.
          const nkFunc = normKey(mod)
          const npFunc = String(v.get('numero_pedido') || '')
          if (
            (Number(v.get('desconto') || 0) > 0 || (linhaDescontoPorNp[npFunc] || 0) > 0) &&
            ehModalidadeFiado(mod)
          ) {
            funcionarioNps.add(npFunc)
          }
          const entry = modByTexto[normKey(mod)]
          if (!entry || !entry.rec) {
            // Modalidade de FIADO não precisa estar em modalidades_pgto: ela é
            // lançada pela perna Assinada (1000010), não pelo de-para genérico.
            // Sem esta guarda o diagnóstico acusava "sem_de_para: Venda Fiado"
            // para uma receita que ENTROU corretamente na conta.
            if (!ehModalidadeFiado(mod)) {
              // ALARME (07/12/2026): modalidade sem de-para é RECEITA QUE NÃO
              // ENTRA NA DRE. Antes isso acontecia em silêncio absoluto — foi
              // assim que "Repique" passou meses fora.
              // SÓ conta uma vez: este laço de métrica e o da perna genérica
              // varrem a mesma lista, e somar nos dois dobrava o valor (medido:
              // R$ 99,98 aparecendo como R$ 199,98).
              const idSem = String(v.id || v.get('id') || '')
              if (!semDeParaIds[idSem]) {
                semDeParaIds[idSem] = 1
                semDePara[mod] = (semDePara[mod] || 0) + Number(v.get('valor') || 0)
                semDeParaDia[mod] = (semDeParaDia[mod] || 0) + Number(v.get('valor') || 0)
              }
            }
            continue
          }
        }

        // ---- 2) taxa por modalidade (dos recebíveis do dia) ----
        let recebiveis = []
        try {
          recebiveis = $app.findRecordsByFilter(
            'recebiveis',
            '(filial = {:f} || filial = {:fn}) && data_venda >= {:de} && data_venda < {:ate}',
            '',
            2000,
            0,
            { f: filialRecordId, fn: filial, de: dataISO(dia), ate: dataISO(diaMais(dia, 1)) },
          )
        } catch (errR) {
          recebiveis = []
        }
        const taxas = {}
        for (const r of recebiveis) {
          const mod = String(r.get('modalidade') || '')
          const entry = modByTexto[normKey(mod)]
          if (!entry || !entry.taxa) continue
          const bruto = Number(r.get('valor_bruto') || 0)
          const liquido = Number(r.get('valor_liquido') || 0)
          const taxa = Math.round((bruto - liquido) * 100) / 100
          if (taxa <= 0) continue
          taxas[entry.taxa] = (taxas[entry.taxa] || 0) + taxa
        }

        // Projeção granular de vendas para dry-run e métricas
        let projPixCriados = 0
        let projPixValor = 0
        let projAssinadaCriados = 0
        let projAssinadaValor = 0
        let projGenericaCriados = 0
        let projGenericaValor = 0
        let projIfoodDelegadoCriados = 0
        let projIfoodDelegadoValor = 0
        const projPorConta = {}

        for (const v of vendas) {
          const modV = String(v.get('modalidade') || '')
          if (modV === 'Desconto') continue
          const nk = normKey(modV)
          const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
          // RÉGUA NOVA (Fábio 06/11): bruto = pedido total = valor + desconto_loja + desconto_ifood
          const lojaV = Math.round(Number(v.get('desconto_loja') || 0) * 100) / 100
          const ifoodV = Math.round(Number(v.get('desconto_ifood') || 0) * 100) / 100
          // RÉGUA C (Fábio 08/11): desconto de funcionário no CAMPO (v.desconto > 0) =
          // valor JÁ é bruto pré-desconto — a linha Desconto é documentação, não soma.
          const descV = Math.round(Number(v.get('desconto') || 0) * 100) / 100
          const brutoV =
            Math.round(
              (valV +
                lojaV +
                ifoodV +
                (lojaV > 0 || ifoodV > 0 || descV > 0
                  ? 0
                  : linhaDescontoPorNp[String(v.get('numero_pedido') || '')] || 0)) *
                100,
            ) / 100
          if (!(brutoV > 0)) continue

          const isAssinadaV = ehModalidadeFiado(v.get('modalidade'))

          const entryV = modByTexto[nk]
          const cReceitaV = entryV ? String(entryV.rec || '') : ''

          // canal iFood nao gera receita aqui: vem de ifood_pedidos (régua por
          // pedido). Conta no projeto para o dry-run mostrar o que saiu.
          if (ehCanalIfood(entryV)) {
            projIfoodDelegadoCriados++
            projIfoodDelegadoValor = Math.round((projIfoodDelegadoValor + brutoV) * 100) / 100
            continue
          }

          if (cReceitaV === '1000003') {
            projPixCriados++
            projPixValor += brutoV
            projPorConta['1000003'] =
              Math.round(((projPorConta['1000003'] || 0) + brutoV) * 100) / 100
          } else if (isAssinadaV) {
            projAssinadaCriados++
            projAssinadaValor += brutoV
            projPorConta['1000010'] =
              Math.round(((projPorConta['1000010'] || 0) + brutoV) * 100) / 100
          } else if (cReceitaV) {
            projGenericaCriados++
            projGenericaValor += brutoV
            projPorConta[cReceitaV] =
              Math.round(((projPorConta[cReceitaV] || 0) + brutoV) * 100) / 100
          }
        }
        projPixValor = Math.round(projPixValor * 100) / 100
        projAssinadaValor = Math.round(projAssinadaValor * 100) / 100
        projGenericaValor = Math.round(projGenericaValor * 100) / 100
        const projTotalReceita =
          Math.round((projPixValor + projAssinadaValor + projGenericaValor) * 100) / 100

        if (dryRun) {
          const taxasResp = {}
          let somaTaxas = 0
          for (const cod in taxas) {
            taxasResp[cod] = Math.round(taxas[cod] * 100) / 100
            somaTaxas += taxas[cod]
          }
          const taxasTot = Math.round(somaTaxas * 100) / 100
          resultados.push({
            filial: filial,
            dia: dia,
            dry_run: true,
            lote_id: loteId,
            banco_lancamentos: -1,
            banco_valor: 0,
            assinada_lancamentos: projAssinadaCriados,
            assinada_valor: projAssinadaValor,
            granular_lancamentos: projGenericaCriados,
            granular_valor: projGenericaValor,
            receita_bruta: projTotalReceita,
            taxas_total: taxasTot,
            por_conta: projPorConta,
            descontos: {
              ifood: Math.round(descontoIF * 100) / 100,
              estabelecimento: Math.round(descontoEstab * 100) / 100,
            },
            cortesia_deducao: Math.round(cortesiaDia * 100) / 100,
            sem_de_para: semDePara,
          })
          continue
        }

        try {
          // FIX 09/11: NUNCA deleta registro conciliado/liquidado/editado.
          // Antes, o guard só impedia a consolidação do dia inteiro; quando
          // passava, este laço apagava TODOS os registros do dia, inclusive os
          // que tinham vínculo de conciliação. Agora os protegidos são
          // preservados e ficam registrados em `preservados`.
          // DELETE MOVIDO PARA O FIM (Fábio, 13/12/2026).
          //
          // Antes este laço apagava TODO lançamento de receita do dia e as pernas
          // recriavam do zero. Medido no dia 03/10: cada re-consolidação DESTRUÍA
          // e recriava os 150 registros (ids novos), e todo vínculo preso a um id
          // morria junto. Este é o gerador de inativos que o Fábio cobrou.
          //
          // Agora cada perna faz UPSERT pela sua chave (`recExistente`) e o que
          // sobra sem par é apagado no fim (`consumidos`). Registro que continua
          // sendo o mesmo NÃO troca de id; só some o que saiu da fonte.
          let preservados = 0
          const consumidos = new Set()
          // recExistente — acha o lançamento do dia que JÁ representa este item.
          // Uso: antes de criar, procurar; se achou, ATUALIZA o mesmo registro
          // (preserva id e conciliação) em vez de criar outro. Marca em
          // `consumidos` para a limpeza final não apagar.
          function recExistente(lote, contaId, tipo) {
            for (const r of existentes) {
              let lt = ''
              try {
                lt = String(r.getString('lote_id') || '')
              } catch (_) {
                lt = ''
              }
              // recExistenteConta — para os lançamentos AGREGADOS do dia (taxas,
              // dedução, cortesia): existe UM por conta+tipo por dia+filial.
              // A chave é (conta, tipo), NÃO o lote: o lote carrega o slug do
              // NOME da filial e muda quando ela é renomeada — casar por ele
              // recriava esses registros (churn de id medido no 03/10).
              if (lt !== lote) continue
              let c = ''
              try {
                c = String(r.getString('conta') || '')
              } catch (_) {
                c = ''
              }
              if (c !== String(contaId)) continue
              if (String(r.get('tipo') || '') !== String(tipo)) continue
              consumidos.add(r.id)
              return r
            }
            return null
          }
          // recExistenteConta — versão do helper para os AGREGADOS do dia
          // (taxas por conta, dedução, cortesia): a chave é (conta, tipo) porque
          // só existe UM por dia+filial. Casar por lote_id atrelava o registro ao
          // slug do NOME da filial — e renomear a filial recriava tudo.
          function recExistenteConta(contaId, tipo) {
            // 1a passada: o registro do LOTE agregado do dia (exato).
            // Sem isto o helper pegava "o primeiro 2101104 Debito que achasse"
            // — que podia ser o par de desconto de OUTRO pedido. O agregado
            // ficava sem dono, a limpeza final o apagava e ele renascia: era o
            // churn de 1-2 ids medido no 03/10 e 10/10.
            for (const r of existentes) {
              let c = ''
              let lt = ''
              try {
                c = String(r.getString('conta') || '')
                lt = String(r.getString('lote_id') || '')
              } catch (_) {
                continue
              }
              if (c !== String(contaId)) continue
              if (String(r.get('tipo') || '') !== String(tipo)) continue
              if (!loteId || lt !== loteId) continue
              consumidos.add(r.id)
              return r
            }
            // 2a passada: qualquer um de (conta, tipo) — base legada.
            for (const r of existentes) {
              let c = ''
              try {
                c = String(r.getString('conta') || '')
              } catch (_) {
                c = ''
              }
              if (c !== String(contaId)) continue
              if (String(r.get('tipo') || '') !== String(tipo)) continue
              consumidos.add(r.id)
              return r
            }
            return null
          }
          const col = $app.findCollectionByNameOrId('lancamentos')
          let criados = 0
          let criadosReceita = 0
          let atualizadosReceita = 0
          let apagadosReceita = 0
          let somaRec = 0
          let somaTax = 0
          const porContaResp = {}

          // débitos de taxa (apropriação N3)
          for (const cod in taxas) {
            const cid = contaId(cod)
            if (!cid) {
              erros.push(filial + ' ' + dia + ': conta taxa ' + cod + ' não encontrada')
              continue
            }
            let rec = recExistenteConta(cid, 'Debito')
            if (!rec) {
              rec = new Record(col)
              criadosReceita++
            } else {
              atualizadosReceita++
            }
            rec.set('ativo', true)
            rec.set('filial', filialRecordId)
            rec.set('data', dataISO(dia))
            rec.set('data_competencia', dataISO(dia))
            rec.set('vencimento', dataISO(dia))
            rec.set('conta', cid)
            rec.set('valor', Math.round(taxas[cod] * 100) / 100)
            rec.set('tipo', 'Debito')
            rec.set('natureza', 'Debito')
            rec.set('descricao', 'Taxas de ' + dia + ' — apropriação ' + cod)
            rec.set('documento', 'DRE Mogo ' + dia)
            rec.set('lote_id', loteId)
            rec.set('validado', false)
            rec.set('conciliado', false)
            rec.set('liquidado', false)
            $app.save(rec)
            criados++
            somaTax += taxas[cod]
            porContaResp[cod] = (porContaResp[cod] || 0) - Math.round(taxas[cod] * 100) / 100
          }

          // ---- 2b) DEDUÇÃO DA RECEITA — RÉGUA NOVA (Fábio 06/11): todos os
          // descontos viram DÉBITO na 2101104 Descontos e Cortesias (mesma
          // régua da cortesia). O par 2101116 (promo × subsídio) se extingue:
          // o subsídio entra no BRUTO da receita iFood (valor + descontos) e
          // a promo da loja vira dedução — economicamente equivalente.
          let dedLinhaEstab = 0
          for (const npL in linhaDescontoPorNp) {
            // RÉGUA C: nps de funcionário ficam fora (par 1:1 no lote da venda cobre)
            if (!splitNps.has(npL) && !funcionarioNps.has(npL))
              dedLinhaEstab += linhaDescontoPorNp[npL]
          }
          // RÉGUA iFOOD POR PEDIDO (Fábio 09/11): o desconto do canal iFood
          // (loja e iFood) NAO e mais deduzido aqui — ele vem da rota
          // ifood/consolidar (2101116 = incentivo_loja do relatorio). Deduzir
          // aqui tambem contaria duas vezes o mesmo desconto.
          const dedTotal = Math.round(dedLinhaEstab * 100) / 100
          if (dedTotal > 0) {
            const cidDed = contaId('2101104')
            if (!cidDed) {
              erros.push(filial + ' ' + dia + ': conta 2101104 não encontrada')
            } else {
              let recDed = recExistenteConta(cidDed, 'Debito')
              if (!recDed) {
                recDed = new Record(col)
                criadosReceita++
              } else {
                atualizadosReceita++
              }
              recDed.set('ativo', true)
              recDed.set('filial', filialRecordId)
              recDed.set('data', dataISO(dia))
              recDed.set('data_competencia', dataISO(dia))
              recDed.set('vencimento', dataISO(dia))
              recDed.set('conta', cidDed)
              recDed.set('valor', dedTotal)
              recDed.set('tipo', 'Debito')
              recDed.set('natureza', 'Debito')
              recDed.set(
                'descricao',
                'Descontos de vendas do dia (loja + subsídio iFood) — dedução da receita',
              )
              recDed.set('documento', 'DRE Mogo ' + dia)
              recDed.set('lote_id', loteId)
              recDed.set('validado', false)
              recDed.set('conciliado', false)
              recDed.set('liquidado', false)
              $app.save(recDed)
              criados++
              somaTax += dedTotal
              porContaResp['2101104'] = (porContaResp['2101104'] || 0) - dedTotal
            }
          }

          // ---- 3) perna BANCO (PIX 1:1) ----
          function ehDiaUtil(d) {
            const dt = new Date(d + 'T12:00:00Z')
            const wd = dt.getUTCDay()
            if (wd === 0 || wd === 6) return false
            const md = d.slice(5)
            const FERIADOS = [
              '01-01',
              '21-04',
              '01-05',
              '07-09',
              '12-10',
              '02-11',
              '15-11',
              '25-12',
            ]
            return !FERIADOS.includes(md)
          }
          function proximoDiaUtil(d) {
            let x = d
            while (!ehDiaUtil(x)) x = diaMais(x, 1)
            return x
          }
          const regrasBanco = [
            { conta: 'Sicredi', offset: 0 },
            { conta: 'Santander', offset: 1 },
          ]
          function dataBancoPara(contaTexto, diaVenda) {
            const c = String(contaTexto || '')
            for (const rb of regrasBanco) {
              if (c.toLowerCase().includes(rb.conta.toLowerCase())) {
                return rb.offset === 0 ? diaVenda : proximoDiaUtil(diaMais(diaVenda, rb.offset - 1))
              }
            }
            return diaVenda
          }
          let bancoValor = 0
          let bancoCriados = 0
          let bancoAtualizados = 0
          let bancoApagados = 0
          let bancoBloqueado = false
          const usadosBanco = new Set()
          const usadosGranular = new Set()
          const usadosAssinadaSet = new Set()
          // BANCO POR FILIAL-ID, NUNCA POR NOME (Fábio, 14/11/2026).
          // DEFEITO QUE ISTO CORRIGE: era `filial === 'Spazio'`, e o nome real é
          // "Spazio Santo Disco". A condição nunca casava, `contaLiqPix` vinha
          // vazia, e a perna PIX do Spazio ficava sem conta de liquidação.
          // Trocar nome por id elimina a classe inteira do defeito.
          const FILIAL_ID_SD = 'v14tbr3kz57k5xn'
          const FILIAL_ID_SPAZIO = 'alx0niqww620p6p'
          // `shiftBanco`: a data do PIX não é a da venda fora da SD (regra antiga).
          // Preservada como estava para não alterar conciliação já existente.
          const shiftBanco = filialRecordId !== FILIAL_ID_SD
          const dataBanco = shiftBanco ? proximoDiaUtil(dia) : dia
          const contaLiqPix =
            filialRecordId === FILIAL_ID_SD
              ? 'repiw0hhx9akas8'
              : filialRecordId === FILIAL_ID_SPAZIO
                ? 'nya2hw1uukd86m2'
                : ''
          const loteBancoPrefixo = 'banco-vendas-' + slug + '-'
          // lote do dia (agregado legado) — preservado se conciliado/liquidado
          const loteBancoId = loteBancoPrefixo + dia
          // FIX 09/11: a perna BANCO cria UM LOTE POR VENDA
          // ('banco-vendas-<slug>-<dia>-<np>' e, em re-execução, '-2', '-3'...),
          // mas o guard abaixo só olhava o lote AGREGADO do dia. Resultado: cada
          // re-consolidação criava outra cópia do mesmo PIX — 415 duplicatas em
          // out/26 (R$ 61.716,65) depois de 2 rodadas. Agora o guard cobre TODOS
          // os lotes de banco do dia (prefixo) e limpa os não-protegidos.
          try {
            const todosBancoDia = $app.findRecordsByFilter(
              'lancamentos',
              'lote_id ~ {:p}',
              '',
              2000,
              0,
              { p: loteBancoPrefixo + dia },
            )
            for (const tb of todosBancoDia) {
              let lt = ''
              try {
                lt = String(tb.getString('lote_id') || '')
              } catch (_) {
                lt = ''
              }
              if (lt) usadosBanco.add(lt)
            }
          } catch (_) {
            // sem pré-carga: cai no comportamento antigo
          }
          try {
            const antigosBanco = $app.findRecordsByFilter(
              'lancamentos',
              'lote_id ~ {:p}',
              '',
              2000,
              0,
              { p: loteBancoPrefixo + dia },
            )
            if (antigosBanco.length > 0) {
              // A perna BANCO agora faz UPSERT por venda: quem some da fonte e
              // apagado item a item depois do laco (Fabio 13/12/2026: "Apagar").
              // O delete global do dia NAO existe mais — ele era o que criava
              // buraco quando o dia tinha registro conciliado.
            }
          } catch (errAB) {
            // lote sintético pode não existir (GET 404 é ruído benigno)
          }
          const cidPix = contaId('1000003')
          for (const v of bancoBloqueado ? [] : vendas) {
            const mod = String(v.get('modalidade') || '')
            const entryM = modByTexto[normKey(mod)]
            if (!entryM || String(entryM.rec) !== '1000003') continue
            const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
            if (!(valV > 0)) continue
            const npV = String(v.get('numero_pedido') || '')
            const cliV = String(v.get('cliente') || '')
            const horaV = String(v.get('hora') || '')
            // UPSERT POR CHAVE DE NEGOCIO (Fabio, 13/12/2026).
            //
            // A chave da venda e dia + filial + numero_pedido + hora + modalidade,
            // medidamente UNICA na fonte (43.432 chaves para 43.432 linhas em
            // `vendas`, zero repeticao). Sem UPSERT o consolidador INSERIA outra
            // linha a cada execucao e o registro antigo virava inativo — foi assim
            // que nasceram os 630 cadaveres de PIX. Agora: existe -> ATUALIZA o
            // mesmo id (preserva conciliacao); nao existe -> CRIA.
            const horaSlug = String(horaV || '').replace(/[^0-9]/g, '')
            const lotePixV = loteDeVenda(
              'banco-vendas-',
              slug,
              dia,
              horaSlug || null,
              npV,
              usadosBanco,
            )
            let recB = null
            // BUSCA PELA CHAVE REAL, NAO PELO lote_id (Fabio, 13/12/2026).
            // O lote_id carrega o SLUG DO NOME da filial. Quando "Spazio" virou
            // "Spazio Santo Disco" o slug mudou e o mesmo PIX passou a ter dois
            // lotes — o UPSERT nao achava o antigo e criava outro (provado:
            // 02/10 np 055084, dois registros de R$ 270,60). A chave de negocio
            // nao pode nascer de NOME: aqui e (filial id + hora_venda + documento
            // + conta + tipo). Nome nunca entra.
            try {
              const jaTem = $app.findRecordsByFilter(
                'lancamentos',
                'filial = {:f} && hora_venda = {:h} && documento = {:d} && conta = {:c} && tipo = "Credito"',
                '',
                2,
                0,
                { f: filialRecordId, h: horaV, d: npV, c: cidPix },
              )
              if (jaTem.length > 0) recB = jaTem[0]
            } catch (_) {
              recB = null
            }
            const eraNovo = recB === null
            if (eraNovo) recB = new Record(col)
            recB.set('ativo', true)
            recB.set('filial', filialRecordId)
            recB.set('data', dataISO(dia))
            recB.set('data_competencia', dataISO(dia))
            recB.set('vencimento', dataISO(dataBanco))
            recB.set('conta', cidPix)
            recB.set('valor', valV)
            recB.set('tipo', 'Credito')
            recB.set('natureza', 'Credito')
            recB.set(
              'descricao',
              'PIX venda ' +
                (npV || 's/np') +
                (cliV ? ' ' + cliV : '') +
                (horaV ? ' ' + horaV : ''),
            )
            recB.set('documento', npV || '')
            recB.set('lote_id', lotePixV)
            recB.set('modalidade', mod)
            recB.set('hora_venda', horaV)

            if (cliV) {
              const favIdPix = resolverOuCriarFavorecidoCliente(
                cliV,
                filial,
                '1000003',
                String(v.get('observacao') || ''),
              )
              if (favIdPix) recB.set('favorecido', favIdPix)
            }

            // Nunca rebaixa o que o humano ja fez no registro existente.
            if (eraNovo) {
              recB.set('validado', false)
              recB.set('conciliado', false)
            }
            recB.set('liquidado', true)
            recB.set('valor_liquidacao', valV)
            recB.set('conta_liquidacao', contaLiqPix)
            recB.set('data_liquidacao', dataISO(dataBanco))
            $app.save(recB)
            if (eraNovo) {
              bancoCriados++
            } else {
              bancoAtualizados++
            }
            bancoValor += valV
          }

          // DELETE DO QUE SUMIU DA FONTE (Fabio, 13/12/2026: "Apagar").
          // Depois do UPSERT, todo PIX do dia que NAO foi tocado nesta rodada
          // deixou de existir na fonte do Mogo — entao apaga de verdade, em vez
          // de deixar cadaver. Protegido: conciliado/editado nao some (tem vinculo
          // bancario ou trabalho humano em cima) — vai para `avisos`.
          if (!bancoBloqueado) {
            const tocados = new Set()
            for (const bl of usadosBanco) tocados.add(String(bl))
            try {
              const doDia = $app.findRecordsByFilter(
                'lancamentos',
                'filial = {:f} && lote_id ~ {:p}',
                '',
                3000,
                0,
                { f: filialRecordId, p: loteBancoPrefixo + dia },
              )
              let apagadosBanco = 0
              for (const r of doDia) {
                let lt = ''
                try {
                  lt = String(r.getString('lote_id') || '')
                } catch (_) {
                  continue
                }
                if (!lt) continue
                if (tocados.has(lt)) continue
                if (r.get('conciliado') === true || r.get('editado') === true) {
                  avisos.push(
                    filial +
                      ' ' +
                      dia +
                      ': PIX ' +
                      lt +
                      ' saiu da fonte mas esta conciliado/editado — preservado',
                  )
                  continue
                }
                $app.delete(r)
                apagadosBanco++
              }
              if (apagadosBanco > 0) {
                bancoApagados = apagadosBanco
              }
            } catch (errDel) {
              erros.push(filial + ' ' + dia + ': limpeza PIX — ' + String(errDel))
            }
          }

          // ---- 4) perna ASSINADA 1:1 ----
          let assinadaCriados = 0
          let assinadaValor = 0
          const usadosAssinada = new Set()
          try {
            const cidAssinada = contaId('1000010')
            if (!cidAssinada) {
              erros.push(filial + ' ' + dia + ': conta 1000010 (Assinada) não encontrada')
            } else {
              // LIMPEZA (14/11/2026) — esta perna só CRIA. Sem o delete, rodar o
              // consolidar 2× no mesmo dia duplicava a Venda Assinada e o par de
              // desconto (provado: created 06:34 e 22:11 nos MESMOS lotes).
              // Espelha o que a perna BANCO e a CORTESIA já fazem.
              const antigosAssinada = (function () {
                try {
                  return $app.findRecordsByFilter(
                    'lancamentos',
                    '(lote_id ~ {:a} || lote_id ~ {:ad}) && lote_id ~ {:dd} && (filial = {:f} || filial = {:fn})',
                    '-created',
                    2000,
                    0,
                    {
                      a: 'assinada-vendas-',
                      ad: 'assinada-desconto-vendas-',
                      dd: dia,
                      f: filialRecordId,
                      fn: filial,
                    },
                  )
                } catch (errAA) {
                  return []
                }
              })()
              // NATUREZA DO BLOQUEIO (corrigido 14/11/2026): antes eram dois
              // conceitos colados num so, e isso engolia o dia inteiro.
              //
              //  (1) `liquidado` e o estado NORMAL de uma venda ja recebida —
              //      bloquear por ele congelava o dia para sempre e vendas novas
              //      nunca entravam (provado: 03/10 devolvia 0 de 4 vendas).
              //  (2) `conciliado` / `editado` sao acao humana — esses SIM protegem.
              //
              // Regra: bloqueia so o que tem acao humana. `liquidado` sozinho
              // nao bloqueia; protege apenas o proprio registro, mais abaixo.
              const assinadaBloqueada = antigosAssinada.some(function (r) {
                return r.get('conciliado') === true || r.get('editado') === true
              })
              if (assinadaBloqueada) {
                avisos.push(
                  filial +
                    ' ' +
                    dia +
                    ': lote assinada conciliado/editado — preservado, nada foi apagado',
                )
              } else if (!dryRun) {
                // DELETE REMOVIDO (Fabio 13/12/2026).
                //
                // Este laco apagava o lote assinada do dia no INICIO e a perna
                // recriava com ids novos. Era a causa medida da oscilacao
                // 191 ↔ 203 no 03/10: 12 registros (6 venda + 6 par de desconto)
                // nasciam numa rodada e morriam na seguinte. Agora a perna faz
                // UPSERT por lote+conta (recExistente) e o que sobra sem par cai
                // na LIMPEZA FINAL, que preserva liquidado/conciliado/editado.
                // MIGRACAO DO PAR LEGADO (14/11/2026): o modelo antigo empilhava
                // o desconto dentro do lote `assinada-vendas-`. Se um registro
                // liquidado/conciliado ficou la, ele continua no lote errado.
                // Aqui ele e movido para o lote proprio, preservando o id e o
                // vinculo (nada de apagar e recriar: conciliacao quebraria).
                // ATENCAO: a migracao escuta `antigosAssinada`, capturado ANTES
                // do delete. Migrar um registro ja apagado derruba o save inteiro
                // e leva junto os pares novos criados neste ciclo (aconteceu no
                // 1o teste do 03/10). So migra o que ainda existe no banco.
                const legadosDesconto = antigosAssinada.filter(function (r) {
                  if (String(r.get('lote_id') || '').indexOf('assinada-desconto-vendas-') === 0) {
                    return false
                  }
                  if (r.get('natureza') !== 'Debito') return false
                  if (!(Number(r.get('valor') || 0) > 0)) return false
                  // ainda vivo? (liquidado foi preservado; os demais morreram)
                  try {
                    $app.findRecordById('lancamentos', r.id)
                    return true
                  } catch (errVivo) {
                    return false
                  }
                })
                for (const lg of legadosDesconto) {
                  try {
                    const novoLote = loteDeVenda(
                      'assinada-desconto-vendas-',
                      slug,
                      dia,
                      null,
                      String(lg.get('documento') || ''),
                      usadosAssinada,
                    )
                    lg.set('lote_id', novoLote)
                    $app.save(lg)
                  } catch (errLg) {
                    avisos.push(
                      filial + ' ' + dia + ': par legado ' + lg.id + ' nao migrou — ' + errLg,
                    )
                  }
                }
              }
              // Em vez de engolir o dia, ver o que JA existe para nao duplicar.
              // IMPORTANTE (14/11/2026): so os PRESERVADOS contam como existentes.
              // Usar a lista inteira fazia o ciclo apagar tudo e depois pular a
              // criacao ("ja existe") — resultado: o desconto desaparecia na
              // reexecucao. Preservado = ficou no banco apos o delete.
              const assinadaExistentes = antigosAssinada.filter(function (r) {
                return r.get('liquidado') === true
              })
              const vendasAssinada = vendas
              for (const v of vendasAssinada) {
                const mod = String(v.get('modalidade') || '')
                const nkMod = normKey(mod)
                const isAssinada = ehModalidadeFiado(mod)
                if (!isAssinada) continue

                const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
                const npV = String(v.get('numero_pedido') || '')
                const lojaA = Number(v.get('desconto_loja') || 0)
                const ifoodA = Number(v.get('desconto_ifood') || 0)
                // RÉGUA C (Fábio 08/11): desconto de funcionário no CAMPO = valor já é bruto
                const descA = Number(v.get('desconto') || 0)
                // RÉGUA NOVA: bruto = pedido total (valor + descontos)
                const brutoA =
                  Math.round(
                    (valV +
                      lojaA +
                      ifoodA +
                      (lojaA > 0 || ifoodA > 0 || descA > 0 ? 0 : linhaDescontoPorNp[npV] || 0)) *
                      100,
                  ) / 100
                if (!(brutoA > 0)) continue
                const cliV = String(v.get('cliente') || '')
                const horaV = String(v.get('hora') || '')

                // NAO DUPLICAR (14/11/2026): se o registro ja existe e foi
                // preservado (liquidado/conciliado), reaproveita em vez de criar
                // um segundo. Antes, "preservar" + "criar sempre" = duplicata.
                const jaExisteA = assinadaExistentes.filter(function (r) {
                  return (
                    String(r.getString ? r.getString('documento') : r.get('documento') || '') ===
                      npV &&
                    r.get('natureza') === 'Credito' &&
                    Math.abs(Number(r.get('valor') || 0) - brutoA) < 0.01
                  )
                })[0]
                // O guard antigo fazia `continue` aqui sem marcar o registro como
                // reivindicado — e a LIMPEZA FINAL apagava o que ele tinha acabado
                // de achar. Resultado medido no 03/10: o dia alternava 191 ↔ 208 a
                // cada rodada. O UPSERT abaixo ja resolve a duplicata; se este
                // registro e o certo, ele e atualizado e marcado em `consumidos`.

                // UPSERT (Fabio 13/12/2026): o lote da venda assinada vem do numero
                // do pedido; o mesmo pedido e o MESMO lancamento. Antes o dia era
                // apagado no inicio e recriado com ids novos a cada rodada.
                const loteA = loteDeVenda('assinada-vendas-', slug, dia, null, npV, usadosAssinada)
                let recA = recExistente(loteA, cidAssinada, 'Credito')
                if (!recA) {
                  recA = new Record(col)
                  criadosReceita++
                } else {
                  atualizadosReceita++
                }
                recA.set('ativo', true)
                recA.set('filial', filialRecordId)
                recA.set('data', dataISO(dia))
                recA.set('data_competencia', dataISO(dia))
                recA.set('vencimento', dataISO(dia))
                recA.set('conta', cidAssinada)
                recA.set('valor', brutoA)
                recA.set('tipo', 'Credito')
                recA.set('natureza', 'Credito')
                recA.set(
                  'descricao',
                  'Venda Assinada ' +
                    (npV || 's/np') +
                    (cliV ? ' ' + cliV : '') +
                    (horaV ? ' ' + horaV : ''),
                )
                recA.set('documento', npV || '')
                recA.set(
                  'lote_id',
                  loteDeVenda('assinada-vendas-', slug, dia, null, npV, usadosAssinada),
                )
                recA.set('modalidade', 'Assinada')

                let favIdAssinada = ''
                if (cliV) {
                  favIdAssinada = resolverOuCriarFavorecidoCliente(
                    cliV,
                    filial,
                    '1000010',
                    String(v.get('observacao') || ''),
                  )
                  if (favIdAssinada) recA.set('favorecido', favIdAssinada)
                }

                recA.set('validado', false)
                recA.set('conciliado', false)
                recA.set('liquidado', false)
                $app.save(recA)
                assinadaCriados++
                assinadaValor += brutoA

                // RÉGUA C (Fábio 08/11): desconto de funcionário = crédito/benefício.
                // PAR 1:1 no MESMO lote: débito na 2101104 pelo desconto do campo —
                // a conciliação fecha o par (bruto − desconto = líquido). O desconto
                // de funcionário NÃO entra na dedução agregada do dia (F3).
                // Padrão B (David, 08/11): desconto em LINHA modalidade Desconto
                // (origem Estabelecimento) — o campo desconto fica 0. O par usa a
                // linha: descPar = campo desconto OU linha Desconto do np.
                const descLinhaB = linhaDescontoPorNp[npV] || 0
                const descParBase = descA > 0 ? descA : descLinhaB
                if (descParBase > 0) {
                  const cidDedF = contaId('2101104')
                  if (cidDedF) {
                    const descPar = Math.round(descParBase * 100) / 100
                    // NAO DUPLICAR o par de desconto — mas so conta como
                    // existente o par que ja esta no LOTE PROPRIO. Um par legado
                    // dentro de `assinada-vendas-` (modelo antigo) nao pode
                    // impedir a criacao do par novo, senao o dia fica meio-migrado.
                    const jaExisteP = assinadaExistentes.filter(function (r) {
                      const docR = String(
                        r.getString ? r.getString('documento') : r.get('documento') || '',
                      )
                      const loteR = String(r.get('lote_id') || '')
                      return (
                        docR === npV &&
                        loteR.indexOf('assinada-desconto-vendas-') === 0 &&
                        r.get('natureza') === 'Debito' &&
                        Math.abs(Number(r.get('valor') || 0) - descPar) < 0.01
                      )
                    })[0]
                    // Mesmo defeito do guard da venda: `continue` sem marcar em
                    // `consumidos` fazia a limpeza final apagar o par. UPSERT abaixo.
                    // UPSERT (Fabio 13/12/2026)
                    const loteP = loteDeVenda(
                      'assinada-desconto-vendas-',
                      slug,
                      dia,
                      null,
                      npV,
                      usadosAssinada,
                    )
                    let recPar = recExistente(loteP, cidDedF, 'Debito')
                    if (!recPar) {
                      recPar = new Record(col)
                      criadosReceita++
                    } else {
                      atualizadosReceita++
                    }
                    recPar.set('ativo', true)
                    recPar.set('filial', filialRecordId)
                    recPar.set('data', dataISO(dia))
                    recPar.set('data_competencia', dataISO(dia))
                    recPar.set('vencimento', dataISO(dia))
                    recPar.set('conta', cidDedF)
                    // valor POSITIVO com tipo Debito (padrão da dedução agregada —
                    // o campo valor tem validação min 1e-06 e rejeita negativo)
                    recPar.set('valor', descPar)
                    recPar.set('tipo', 'Debito')
                    recPar.set('natureza', 'Debito')
                    recPar.set(
                      'descricao',
                      'Desconto funcionário ' + (npV || 's/np') + (cliV ? ' ' + cliV : ''),
                    )
                    recPar.set('documento', npV || '')
                    // LOTE PROPRIO (Fabio 14/11): 1 lote = 1 lancamento.
                    // Era recA.get('lote_id') -> empilhava venda + desconto no MESMO
                    // lote e o form abria os dois juntos. O vinculo do par continua
                    // explicito no documento e nas contas (bruto 1000010 / desconto 2101104).
                    recPar.set(
                      'lote_id',
                      loteDeVenda(
                        'assinada-desconto-vendas-',
                        slug,
                        dia,
                        null,
                        npV,
                        usadosAssinada,
                      ),
                    )
                    recPar.set('modalidade', 'Assinada')
                    if (favIdAssinada) recPar.set('favorecido', favIdAssinada)
                    recPar.set('validado', false)
                    recPar.set('conciliado', false)
                    recPar.set('liquidado', false)
                    $app.save(recPar)
                    assinadaCriados++
                  } else {
                    erros.push(
                      filial + ' ' + dia + ': conta 2101104 não encontrada (par funcionário)',
                    )
                  }
                }
              }
              assinadaValor = Math.round(assinadaValor * 100) / 100
            }
          } catch (errA) {
            erros.push(filial + ' ' + dia + ': falha na perna assinada — ' + String(errA))
          }

          // ---- 5) PERNA GRANULAR GENÉRICA 1:1 ----
          let granularCriadosTotal = 0
          let granularValorTotal = 0
          let ifoodDelegadoCriados = 0
          let ifoodDelegadoValor = 0
          try {
            const vendasPorModalidade = {}
            for (const v of vendas) {
              const mod = String(v.get('modalidade') || '')
              if (mod === 'Desconto') continue
              const nkMod = normKey(mod)
              const isAssinada = ehModalidadeFiado(mod)
              if (isAssinada) continue

              const entryM = modByTexto[nkMod]
              if (!entryM || !entryM.rec) continue
              if (String(entryM.rec) === '1000003') continue

              const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
              const lojaV = Math.round(Number(v.get('desconto_loja') || 0) * 100) / 100
              const ifoodV = Math.round(Number(v.get('desconto_ifood') || 0) * 100) / 100
              const brutoV = Math.round((valV + lojaV + ifoodV) * 100) / 100
              if (!(brutoV > 0)) continue

              const modSlug = nkMod || 'outros'
              if (!vendasPorModalidade[modSlug]) {
                vendasPorModalidade[modSlug] = {
                  entry: entryM,
                  modOriginal: mod,
                  vendas: [],
                }
              }
              vendasPorModalidade[modSlug].vendas.push(v)
            }

            for (const modSlug in vendasPorModalidade) {
              const grupoMod = vendasPorModalidade[modSlug]
              const cidReceita = contaId(String(grupoMod.entry.rec))
              if (!cidReceita) {
                erros.push(
                  filial + ' ' + dia + ': conta receita ' + grupoMod.entry.rec + ' não encontrada',
                )
                continue
              }

              const nomeMod = grupoMod.entry.nome || grupoMod.modOriginal
              for (const v of grupoMod.vendas) {
                const valV = Math.round(Number(v.get('valor') || 0) * 100) / 100
                const npV = String(v.get('numero_pedido') || '')
                const lojaV = Number(v.get('desconto_loja') || 0)
                const ifoodV = Number(v.get('desconto_ifood') || 0)
                // RÉGUA C (Fábio 08/11): desconto de funcionário no CAMPO = valor já é bruto
                const descG = Number(v.get('desconto') || 0)
                // RÉGUA NOVA: lançamento pelo BRUTO (pedido total)
                const brutoV =
                  Math.round(
                    (valV +
                      lojaV +
                      ifoodV +
                      (lojaV > 0 || ifoodV > 0 || descG > 0 ? 0 : linhaDescontoPorNp[npV] || 0)) *
                      100,
                  ) / 100
                const cliV = String(v.get('cliente') || '')
                const horaV = String(v.get('hora') || '')

                // canal iFood NAO e lancado aqui (Fábio 09/11): a receita iFood
                // vem de ifood_pedidos via rota ifood/consolidar. Sem este guard
                // a receita do canal duplica (Mogo + relatorio iFood).
                if (ehCanalIfood(grupoMod.entry)) {
                  ifoodDelegadoCriados++
                  ifoodDelegadoValor = Math.round((ifoodDelegadoValor + brutoV) * 100) / 100
                  continue
                }

                // UPSERT (Fábio 13/12/2026): o mesmo pedido+modalidade+dia é o MESMO
                // lançamento. Antes era `new Record` sempre — a cada rodada o dia
                // era apagado e recriado com ids novos.
                const loteG = loteDeVenda(
                  'vendas-granular-',
                  slug,
                  dia,
                  modSlug,
                  npV,
                  usadosGranular,
                )
                let recG = recExistente(loteG, cidReceita, 'Credito')
                if (!recG) {
                  recG = new Record(col)
                  criadosReceita++
                } else {
                  atualizadosReceita++
                }
                recG.set('ativo', true)
                recG.set('filial', filialRecordId)
                recG.set('data', dataISO(dia))
                recG.set('data_competencia', dataISO(dia))
                recG.set('vencimento', dataISO(dia))
                recG.set('conta', cidReceita)
                recG.set('valor', brutoV)
                recG.set('tipo', 'Credito')
                recG.set('natureza', 'Credito')
                recG.set(
                  'descricao',
                  'Venda ' +
                    nomeMod +
                    ' ' +
                    (npV || 's/np') +
                    (cliV ? ' ' + cliV : '') +
                    (horaV ? ' ' + horaV : ''),
                )
                recG.set('documento', npV || '')
                recG.set(
                  'lote_id',
                  loteDeVenda('vendas-granular-', slug, dia, modSlug, npV, usadosGranular),
                )
                recG.set('modalidade', nomeMod)

                if (cliV) {
                  const favIdG = resolverOuCriarFavorecidoCliente(
                    cliV,
                    filial,
                    String(grupoMod.entry.rec),
                    String(v.get('observacao') || ''),
                  )
                  if (favIdG) recG.set('favorecido', favIdG)
                }

                recG.set('validado', false)
                recG.set('conciliado', false)
                recG.set('liquidado', false)
                $app.save(recG)
                granularCriadosTotal++
                granularValorTotal += brutoV
                porContaResp[grupoMod.entry.rec] =
                  Math.round(((porContaResp[grupoMod.entry.rec] || 0) + brutoV) * 100) / 100
              }
            }
            granularValorTotal = Math.round(granularValorTotal * 100) / 100
          } catch (errGen) {
            erros.push(
              filial + ' ' + dia + ': falha na perna granular genérica — ' + String(errGen),
            )
          }

          // ---- CORTESIA = DEDUÇÃO (Fábio 03/11: 2101104 - Descontos e Cortesias) ----
          // A cortesia deixa de ser receita e vira DÉBITO na N3 de dedução,
          // espelhando a régua do Mogo (cortesia fora do total do relatório).
          if (cortesiaDia > 0 && cidCortesia) {
            let antigosCortesia = []
            try {
              antigosCortesia = $app.findRecordsByFilter(
                'lancamentos',
                'lote_id = {:l} && ativo = true',
                '',
                100,
                0,
                { l: loteCortesiaId },
              )
            } catch (errCA) {
              antigosCortesia = []
            }
            let cortesiaBloqueada = false
            for (const ac of antigosCortesia) {
              if (ac.get('conciliado') === true || ac.get('liquidado') === true) {
                cortesiaBloqueada = true
                break
              }
            }
            if (cortesiaBloqueada) {
              avisos.push(filial + ' ' + dia + ': lote cortesia conciliado/liquidado — preservado')
            } else {
              // NAO apaga aqui: os registros de cortesia estao em `existentes` e
              // sao reivindicados por recExistente (UPSERT). O que nao for
              // reivindicado cai na LIMPEZA FINAL.
              let recC = recExistenteConta(cidCortesia, 'Debito')
              if (!recC) {
                recC = new Record(col)
                criadosReceita++
              } else {
                atualizadosReceita++
              }
              recC.set('ativo', true)
              recC.set('filial', filialRecordId)
              recC.set('data', dataISO(dia))
              recC.set('data_competencia', dataISO(dia))
              recC.set('vencimento', dataISO(dia))
              recC.set('conta', cidCortesia)
              recC.set('valor', Math.round(cortesiaDia * 100) / 100)
              recC.set('tipo', 'Debito')
              recC.set('natureza', 'Debito')
              recC.set('descricao', 'Cortesias do dia — dedução da receita (2101104)')
              recC.set('documento', 'Cortesia ' + dia)
              recC.set('lote_id', loteCortesiaId)
              recC.set('validado', false)
              recC.set('conciliado', false)
              recC.set('liquidado', false)
              $app.save(recC)
              criados++
              // Crédito espelho: a cortesia É receita bruta (Fábio: "Deduções da
              // Receita") — sem o crédito, a dedução descontaria 2×. Vai em
              // 1000011 Outras Receitas (cortesia não tem modalidade de pgto).
              const cidOutras = contaId('1000011')
              if (cidOutras) {
                let recCr = recExistenteConta(cidOutras, 'Credito')
                if (!recCr) {
                  recCr = new Record(col)
                  criadosReceita++
                } else {
                  atualizadosReceita++
                }
                recCr.set('ativo', true)
                recCr.set('filial', filialRecordId)
                recCr.set('data', dataISO(dia))
                recCr.set('data_competencia', dataISO(dia))
                recCr.set('vencimento', dataISO(dia))
                recCr.set('conta', cidOutras)
                recCr.set('valor', Math.round(cortesiaDia * 100) / 100)
                recCr.set('tipo', 'Credito')
                recCr.set('natureza', 'Credito')
                recCr.set(
                  'descricao',
                  'Cortesias do dia (receita bruta — contrapartida da dedução 2101104)',
                )
                recCr.set('documento', 'Cortesia ' + dia)
                recCr.set('lote_id', loteCortesiaId)
                recCr.set('validado', false)
                recCr.set('conciliado', false)
                recCr.set('liquidado', false)
                $app.save(recCr)
              }
            }
          }
          // LIMPEZA FINAL (Fábio, 13/12/2026) — só o que saiu da fonte.
          //
          // O delete do início do dia foi removido; aqui se apaga APENAS o
          // lançamento de receita do dia que nenhuma perna reivindicou
          // (`consumidos`). Protegidos por conciliação/liquidação/edição nunca
          // são apagados — vão para `preservados` e o aviso já é dado.
          if (!dryRun) {
            for (const r of existentes) {
              if (consumidos.has(r.id)) continue
              if (
                r.get('conciliado') === true ||
                r.get('liquidado') === true ||
                r.get('editado') === true
              ) {
                preservados++
                continue
              }
              try {
                $app.delete(r)
                apagadosReceita++
              } catch (errLim) {
                erros.push(
                  filial + ' ' + dia + ': limpeza de receita falhou em ' + r.id + ' — ' + errLim,
                )
              }
            }
            if (preservados > 0) {
              avisos.push(
                filial +
                  ' ' +
                  dia +
                  ': ' +
                  preservados +
                  ' lançamento(s) conciliado/liquidado/editado preservado(s) — não re-gerado(s)',
              )
            }
          }

          const receitaBrutaEfetiva =
            Math.round((projPixValor + projAssinadaValor + projGenericaValor) * 100) / 100
          const taxasTotReal = Math.round(somaTax * 100) / 100

          resultados.push({
            filial: filial,
            dia: dia,
            lote_id: loteId,
            lancamentos: criados,
            receita_criados: criadosReceita,
            receita_atualizados: atualizadosReceita,
            receita_apagados: apagadosReceita,
            banco_lancamentos: bancoCriados,
            banco_atualizados: bancoAtualizados,
            banco_apagados: bancoApagados,
            banco_valor: Math.round(bancoValor * 100) / 100,
            assinada_lancamentos: assinadaCriados,
            assinada_valor: assinadaValor,
            granular_lancamentos: granularCriadosTotal,
            granular_valor: granularValorTotal,
            receita_bruta: receitaBrutaEfetiva,
            taxas_total: taxasTotReal,
            por_conta: porContaResp,
            descontos: {
              ifood: Math.round(descontoIF * 100) / 100,
              estabelecimento: Math.round(descontoEstab * 100) / 100,
            },
            cortesia_deducao: Math.round(cortesiaDia * 100) / 100,
            // DIAGNÓSTICO NA EXECUÇÃO REAL (07/12/2026): o `sem_de_para` só
            // existia no dry-run — na execução o silêncio era total. Foi assim
            // que "Repique" (erro de relatório do Mogo) ficou fora da DRE por
            // meses sem ninguém ver. Agora ele aparece no resultado E nos
            // avisos, que o cron lê.
            sem_de_para: semDeParaDia,
          })
          // ALARME na resposta: modalidade sem de-para = receita fora da DRE.
          for (const modSem in semDeParaDia) {
            avisos.push(
              filial +
                ' ' +
                dia +
                ': MODALIDADE SEM DE-PARA "' +
                modSem +
                '" R$ ' +
                Number(semDeParaDia[modSem] || 0).toFixed(2) +
                ' — receita NÃO lançada. Cadastre em modalidades_pgto ou corrija a captura.',
            )
          }
        } catch (errG) {
          const msgG = filial + ' ' + dia + ': falha ao gravar — ' + String(errG)
          erros.push(msgG)
          if (isRangeMode) {
            diasErro++
            resultadosRange.push({
              dia: dia,
              status: 'erro',
              mensagem: 'Falha ao gravar lançamentos para o dia ' + dia + ' da filial ' + filial,
              lancamentos: 0,
            })
          }
        }
      }
    }

    // ---- MIGRAÇÃO PARA O CADASTRO CANÔNICO (Fábio 16/11) -------------------
    // Todo lançamento cujo `favorecido` aponta para um cadastro INATIVO é movido
    // para o cadastro canônico: o gêmeo ATIVO de mesmo nome normalizado; se não
    // houver, o próprio registro é RELIGADO (ativo=true) — a rota busca por
    // `ativo = true` e um inativo some da tela de quem precisa lançar.
    // Nunca apaga. Trilha na descrição (a coleção não tem campo de observação).
    // Idempotente: rodar 2× não muda nada, porque o alvo já é ativo.
    const migracaoFavorecido = {
      lancamentos_migrados: 0,
      registros_religados: 0,
      sem_solucao: 0,
      detalhe: [],
    }
    if (!dryRun) {
      try {
        // 1) qual é o cadastro canônico de cada favorecido INATIVO da base.
        //    Uma varredura só (513 inativos), sem tocar em lançamento nenhum.
        const PAG_FAV = 500
        let pagFav = 0
        const canonicoDe = {} // inativoId -> id do alvo ativo (ou '' se não há)
        while (true) {
          const loteFav = $app.findRecordsByFilter(
            'fornecedores',
            'ativo = false',
            'id',
            PAG_FAV,
            pagFav * PAG_FAV,
          )
          if (!loteFav || loteFav.length === 0) break
          for (let i = 0; i < loteFav.length; i++) {
            const favRec = loteFav[i]
            const favId = favRec.id
            if (!favId) continue
            canonicoDe[favId] = ''

            const nomeFav = String(favRec.getString('nome') || '').trim()
            let nn = ''
            try {
              nn = String(favRec.getString('nome_norm') || '').trim()
            } catch (_) {
              nn = ''
            }
            if (!nn && nomeFav) nn = normalizaNome(nomeFav)

            // O `nome_norm` do registro antigo carrega o sufixo manual
            // "(Func)"/"(funcionária)" — "ALINE SANTAELA DE ARAUJO FUNC" não casa
            // com "ALINE SANTAELA DE ARAUJO". Por isso normalizamos o NOME
            // (que descarta o parêntese) e tentamos também sem o sufixo solto.
            let nnBase = normalizaNome(nomeFav)
            if (!nnBase) nnBase = nn

            let gemeo = null
            const tentativas = []
            if (nn) tentativas.push(nn)
            if (nnBase && nnBase !== nn) tentativas.push(nnBase)
            for (let ti = 0; ti < tentativas.length && !gemeo; ti++) {
              try {
                const c1 = $app.findRecordsByFilter(
                  'fornecedores',
                  'nome_norm = {:nn} && ativo = true',
                  '-created',
                  5,
                  0,
                  { nn: tentativas[ti] },
                )
                if (c1 && c1.length > 0) gemeo = c1[0]
              } catch (_) {}
            }
            if (!gemeo && nomeFav) {
              try {
                const c2 = $app.findRecordsByFilter(
                  'fornecedores',
                  'nome = {:n} && ativo = true',
                  '-created',
                  5,
                  0,
                  { n: nomeFav },
                )
                if (c2 && c2.length > 0) gemeo = c2[0]
              } catch (_) {
                gemeo = null
              }
            }
            // último recurso: contenção do nome base nos ATIVOS (evita religar
            // um cadastro que já tem canônico ativo — religar duplicaria a tela)
            if (!gemeo && nnBase && nnBase.length >= 8) {
              try {
                const c3 = $app.findRecordsByFilter(
                  'fornecedores',
                  'nome_norm ~ {:nn} && ativo = true',
                  '-created',
                  5,
                  0,
                  { nn: nnBase },
                )
                if (c3 && c3.length === 1) gemeo = c3[0]
              } catch (_) {}
            }

            if (gemeo && gemeo.id !== favId) {
              canonicoDe[favId] = gemeo.id
            } else {
              // Sem gêmeo ativo: só RELIGA se houver lançamento ativo apontando
              // para ele. Inativo sem uso é limpeza legítima do Fábio — não se
              // desfaz. (Medido: 481 sem gêmeo, 427 sem lançamento nenhum.)
              let temLanc = false
              try {
                const usado = $app.findRecordsByFilter(
                  'lancamentos',
                  'ativo = true && favorecido = {:f}',
                  'id',
                  1,
                  0,
                  { f: favId },
                )
                temLanc = usado && usado.length > 0
              } catch (_) {
                temLanc = false
              }
              if (!temLanc) continue

              try {
                const rel = $app.findRecordById('fornecedores', favId)
                rel.set('ativo', true)
                const obsAtual = String(rel.getString('observacao') || '')
                const tag = 'religado-vendas:' + new Date().toISOString().slice(0, 10)
                if (obsAtual.indexOf('religado-vendas:') === -1) {
                  rel.set('observacao', (obsAtual ? obsAtual + ' | ' : '') + tag)
                }
                $app.save(rel)
                migracaoFavorecido.registros_religados++
                canonicoDe[favId] = favId
              } catch (_) {
                migracaoFavorecido.sem_solucao++
              }
            }
          }
          if (loteFav.length < PAG_FAV) break
          pagFav++
        }

        // 2) só agora, um lancamento por vez, e SÓ os que apontam para um
        //    cadastro inativo com canônico DIFERENTE (troca de verdade).
        let migrados = 0
        for (const inativoId in canonicoDe) {
          const alvoId = canonicoDe[inativoId]
          if (!alvoId || alvoId === inativoId) continue

          let nomeAntes = ''
          let nomeAlvo = ''
          try {
            nomeAntes = String(
              $app.findRecordById('fornecedores', inativoId).getString('nome') || '',
            )
            nomeAlvo = String($app.findRecordById('fornecedores', alvoId).getString('nome') || '')
          } catch (_) {
            continue
          }

          let pagina = 0
          while (true) {
            const lote = $app.findRecordsByFilter(
              'lancamentos',
              'ativo = true && favorecido = {:f}',
              'id',
              200,
              pagina * 200,
              { f: inativoId },
            )
            if (!lote || lote.length === 0) break
            for (let i = 0; i < lote.length; i++) {
              try {
                const recL = $app.findRecordById('lancamentos', lote[i].id)
                // o guard lancamentos_editado_guard marca `editado=true` quando um
                // campo de CONTEUDO muda e a chamada tem auth de usuário. Trocar o
                // favorecido não é edição humana: guardamos o valor e devolvemos.
                const eraEditado = recL.get('editado') === true
                recL.set('favorecido', alvoId)
                const desc = String(recL.getString('descricao') || '')
                if (desc.indexOf('[fav:') === -1) {
                  recL.set(
                    'descricao',
                    (desc ? desc + ' ' : '') + '[fav:' + nomeAntes + '→' + nomeAlvo + ']',
                  )
                }
                $app.save(recL)
                if (!eraEditado) {
                  try {
                    const recFix = $app.findRecordById('lancamentos', lote[i].id)
                    if (recFix.get('editado') === true) {
                      recFix.set('editado', false)
                      $app.save(recFix)
                    }
                  } catch (_) {}
                }
                migrados++
                migracaoFavorecido.lancamentos_migrados++
                if (migracaoFavorecido.detalhe.length < 15) {
                  migracaoFavorecido.detalhe.push({
                    lancamento: lote[i].id,
                    de: nomeAntes,
                    para: nomeAlvo,
                  })
                }
              } catch (_) {
                migracaoFavorecido.sem_solucao++
              }
            }
            // o filter já exclui o migrado (favorecido mudou), então a página
            // continua valendo em 0; sai quando a leva vier incompleta
            if (lote.length < 200) break
          }
        }
      } catch (errFav) {
        avisos.push('migração de favorecido: ' + String(errFav).slice(0, 160))
      }
    }

    const resp = {
      success: erros.length === 0,
      resultados: resultados,
      erros: erros,
      avisos: avisos,
      migracao_legado_agregados: {
        inativados: 0,
        preservados: 0,
      },
      migracao_favorecido: migracaoFavorecido,
    }
    if (isRangeMode) {
      resp.range = {
        de: body_de,
        ate: body_ate,
        dias_ok: diasOk,
        dias_bloqueados: diasBloqueados,
        dias_erro: diasErro,
        totals: totalsRange,
        resultados: resultados,
      }
    }
    return e.json(200, resp)
  },
  // Auth própria por token de serviço (padrão das rotas de vendas).
)
