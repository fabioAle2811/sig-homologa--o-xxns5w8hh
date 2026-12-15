// Server-side route: POST /backend/v1/depara/save
// Upsert de registros de mapeamento de-para (depara_itens)
//
// DESENHO (12/12/2026) — alinhado ao mercado (Conta Azul, TotalERP, Bling,
// Sigeflex, GestãoClick):
//
// 1. A chave é FORNECEDOR + CÓDIGO DO ITEM. É o que o fornecedor reconhece nas
//    próximas notas. Descrição serve como alternativa quando não há código.
//
// 2. A DIREÇÃO integra o registro. Um fator `12` sozinho é ambíguo: pode ser
//    "1 CX x 12 = 12 UN" ou "12 UN / 12 = 1 CX". ABC71 e Senior guardam a
//    operação junto do número; aqui o fator é normalizado para >= 1 e a
//    inversão vive em `direcao`.
//
// 3. DIVERGÊNCIA NÃO É RESOLVIDA EM SILÊNCIO. Quando o fator que chega difere
//    do gravado, o registro NÃO é sobrescrito sem ordem: o caller manda
//    `decisao_divergencia`:
//      'nota'     -> adota o valor da nota (o cadastro estava errado)
//      'cadastro' -> mantém o cadastro e marca para revisão
//    Sem decisão, nada é sobrescrito e a resposta devolve `requer_decisao`
//    com os dois valores, para a tela perguntar. Essa é a prática de mercado
//    (Acedata bloqueia quando nota e catálogo divergem; Sigeflex pede revisão):
//    duas fontes discordando não podem ter um vencedor automático.
//
// 4. FATOR AUSENTE NÃO ZERA O QUE EXISTE. `fator_informado` separa "não veio"
//    de "veio 1": quem não conhece a conversão não sobrescreve um fator 12.
//
// 5. `fator_origem` registra de onde veio o número: 'nota' (qTrib/qCom),
//    'manual' (digitado) ou 'importado' (carga).
//
// 6. DECISÃO DO DONO (12/12/2026): o aprendizado acontece NO VÍNCULO, não no
//    aceite da nota. O aceite vive fora do SIG hoje e não pode virar gargalo.
//    Custo aceito: vínculo de nota descartada permanece na base — por isso
//    `lancamento_ref` guarda a nota de origem. Quando a integração com a SEFAZ
//    for direta, a regra muda para o aceite.

routerAdd(
  'POST',
  '/backend/v1/depara/save',
  (e) => {
    try {
      const info = e.requestInfo()
      const body = info ? info.body || {} : {}

      const fornecedorId = String(body.fornecedorId || '').trim()
      const codigoXml = String(
        body.codigo_xml !== undefined && body.codigo_xml !== null ? body.codigo_xml : '',
      ).trim()
      const descricaoXml = String(
        body.descricao_xml !== undefined && body.descricao_xml !== null ? body.descricao_xml : '',
      ).trim()
      const skuId = String(body.skuId || '').trim()
      const contaId = String(
        body.conta_id !== undefined && body.conta_id !== null
          ? body.conta_id
          : body.conta !== undefined && body.conta !== null
            ? body.conta
            : '',
      ).trim()
      const unidadeXml =
        body.unidade_xml !== undefined && body.unidade_xml !== null
          ? String(body.unidade_xml).trim()
          : ''
      const unidadeEstoque =
        body.unidade_estoque !== undefined && body.unidade_estoque !== null
          ? String(body.unidade_estoque).trim()
          : ''

      let direcao = String(body.direcao || 'multiplicar')
        .trim()
        .toLowerCase()
      if (direcao !== 'multiplicar' && direcao !== 'dividir') {
        direcao = 'multiplicar'
      }

      // Fator sempre >= 1. Abaixo de 1 é conversão invertida: normaliza para o
      // inverso e troca a direção, para o número na tela continuar legível.
      let fatorConversao = 1
      const fatorRaw = body.fator_conversao
      const fatorInformado =
        fatorRaw !== undefined &&
        fatorRaw !== null &&
        !isNaN(Number(fatorRaw)) &&
        Number(fatorRaw) > 0

      if (fatorInformado) {
        const n = Number(fatorRaw)
        if (n > 0 && n < 1) {
          fatorConversao = Math.round((1 / n) * 10000) / 10000
          direcao = direcao === 'multiplicar' ? 'dividir' : 'multiplicar'
        } else {
          fatorConversao = Math.round(n * 10000) / 10000
        }
      }

      const confianca = body.confianca === 'manual' ? 'manual' : 'auto'
      const fatorOrigemBruto = String(body.fator_origem || '').trim()
      const fatorOrigem =
        fatorOrigemBruto === 'nota' || fatorOrigemBruto === 'importado'
          ? fatorOrigemBruto
          : 'manual'

      const lancamentoRef = String(body.lancamento_ref || '').trim()
      const vigenciaInicio = String(body.vigencia_inicio || '').trim()

      // 'nota' | 'cadastro' | '' (ainda não decidido)
      const decisaoBruta = String(body.decisao_divergencia || '').trim()
      const decisaoDivergencia =
        decisaoBruta === 'nota' || decisaoBruta === 'cadastro' ? decisaoBruta : ''

      if (!fornecedorId) {
        return e.json(400, { message: 'fornecedorId é obrigatório' })
      }
      if (!skuId) {
        return e.json(400, { message: 'skuId é obrigatório' })
      }

      // Buscar existente pelo par fornecedor + codigo_xml (chave de mercado).
      let existingRecord = null
      if (codigoXml) {
        try {
          const existingList = $app.findRecordsByFilter(
            'depara_itens',
            'fornecedor = {:fornecedorId} && codigo_xml = {:codigoXml}',
            '-created',
            1,
            0,
            { fornecedorId: fornecedorId, codigoXml: codigoXml },
          )
          if (existingList && existingList.length > 0) {
            existingRecord = existingList[0]
          }
        } catch (findErr) {
          console.error('[depara/save] Erro ao buscar de-para existente:', findErr)
        }
      }

      let savedRecordId = null
      let divergenciaAnterior = null

      if (existingRecord) {
        // --- ATUALIZAÇÃO ---
        let fatorAnterior = 1
        try {
          const fa = existingRecord.get('fator_conversao')
          if (fa !== null && fa !== undefined && Number(fa) > 0) {
            fatorAnterior = Number(fa)
          }
        } catch (_) {}

        const haDivergencia = fatorInformado && Math.abs(fatorAnterior - fatorConversao) > 0.0001

        if (haDivergencia && fatorOrigem === 'nota' && decisaoDivergencia === '') {
          // A NOTA discorda do CADASTRO e ninguém decidiu ainda.
          // Não sobrescreve, não perde a informação: devolve os dois números
          // para a tela mostrar a conta e perguntar. Escrever qualquer um dos
          // dois agora seria escolher pelo dono.
          return e.json(200, {
            id: existingRecord.id,
            divergencia_pendente: true,
            requer_decisao: true,
            cadastro_atual: {
              fator_conversao: fatorAnterior,
              direcao: String(existingRecord.getString('direcao') || 'multiplicar'),
              unidade_estoque: String(existingRecord.getString('unidade_estoque') || ''),
              fator_origem: String(existingRecord.getString('fator_origem') || ''),
            },
            nota_atual: {
              fator_conversao: fatorConversao,
              direcao: direcao,
              unidade_estoque: unidadeEstoque,
              unidade_xml: unidadeXml,
            },
          })
        }

        if (haDivergencia) {
          divergenciaAnterior = fatorAnterior
        }

        existingRecord.set('sku', skuId)

        // Divergência decidida a favor do cadastro: o fator NÃO muda, mas o
        // registro fica marcado para revisão e preserva o valor que a nota
        // vinha pedindo. Nada é apagado.
        const manterCadastro = haDivergencia && decisaoDivergencia === 'cadastro'

        if (fatorInformado && !manterCadastro) {
          existingRecord.set('fator_conversao', fatorConversao)
          existingRecord.set('direcao', direcao)
          existingRecord.set('fator_origem', fatorOrigem)
          if (unidadeEstoque) {
            existingRecord.set('unidade_estoque', unidadeEstoque)
          }
        }

        if (haDivergencia) {
          existingRecord.set('divergencia_xml', fatorConversao)
          existingRecord.set('revisar', manterCadastro)
        } else if (decisaoDivergencia === 'nota') {
          existingRecord.set('revisar', false)
        }

        if (unidadeXml) {
          existingRecord.set('unidade_xml', unidadeXml)
        }
        if (descricaoXml) {
          existingRecord.set('descricao_xml', descricaoXml)
        }
        if (contaId) {
          try {
            existingRecord.set('conta', String(contaId).trim())
          } catch (cErr) {
            console.warn('[depara/save] Falha ao persistir campo conta:', cErr)
          }
        }
        if (lancamentoRef) {
          existingRecord.set('lancamento_ref', lancamentoRef)
        }

        existingRecord.set('confianca', confianca)
        existingRecord.set('ativo', true)
        try {
          const usosAtual = Number(existingRecord.get('usos')) || 0
          existingRecord.set('usos', usosAtual + 1)
        } catch (_) {}

        $app.save(existingRecord)
        savedRecordId = existingRecord.id
      } else {
        // --- CRIAÇÃO ---
        const collection = $app.findCollectionByNameOrId('depara_itens')
        const newRecord = new Record(collection)

        newRecord.set('fornecedor', fornecedorId)
        newRecord.set('codigo_xml', codigoXml)
        newRecord.set('descricao_xml', descricaoXml)
        newRecord.set('sku', skuId)
        newRecord.set('fator_conversao', fatorInformado ? fatorConversao : 1)
        newRecord.set('direcao', direcao)
        newRecord.set('fator_origem', fatorInformado ? fatorOrigem : 'manual')
        if (contaId) {
          try {
            newRecord.set('conta', String(contaId).trim())
          } catch (cErr) {
            console.warn('[depara/save] Falha ao definir campo conta:', cErr)
          }
        }
        newRecord.set('unidade_xml', unidadeXml)
        if (unidadeEstoque) {
          newRecord.set('unidade_estoque', unidadeEstoque)
        }
        if (lancamentoRef) {
          newRecord.set('lancamento_ref', lancamentoRef)
        }
        if (vigenciaInicio) {
          try {
            newRecord.set('vigencia_inicio', vigenciaInicio)
          } catch (_) {}
        }
        newRecord.set('confianca', confianca)
        newRecord.set('usos', 1)
        newRecord.set('ativo', true)
        newRecord.set('revisar', false)

        $app.save(newRecord)
        savedRecordId = newRecord.id
      }

      return e.json(200, {
        id: savedRecordId,
        direcao: direcao,
        fator_conversao: fatorInformado ? fatorConversao : null,
        fator_informado: fatorInformado,
        divergencia_anterior: divergenciaAnterior,
        divergencia_pendente: false,
        decisao_divergencia: decisaoDivergencia,
      })
    } catch (err) {
      console.error('[depara/save] Erro ao salvar de-para:', err)
      return e.json(500, { message: 'Erro ao salvar de-para' })
    }
  },
  $apis.requireAuth(),
)
