/// <reference path="../pb_data/types.d.ts" />

// Backfill idempotente das legendas de unidade na Ficha Técnica (produto_insumos).
//
// A legenda exibida por linha vem do campo texto `unidade` gravado NA LINHA no
// momento em que ela e salva. Linhas criadas antes de o cadastro do produto
// ganhar "Unidade de Compra" (unidade_compra, relacao -> unidades_medida)
// ficaram com `unidade` vazio.
//
// Regra (aprovada pelo dono): para toda linha item_tipo='produto' (componente
// produto-preparado) com `unidade` vazio, copiar a SIGLA da unidade_compra do
// produto referenciado (produto_componente_id) para a linha. Tudo o mais
// (quantidade, custo, observacao) e preservado — so `unidade` e escrito.
//
// Idempotente por construcao: so toca em linhas com `unidade` vazio; na
// segunda execucao nenhuma linha e mais elegivel (no-op, regra CERBERO mig
// 0359). Ao final revarre e reporta residuos elegiveis ("toda migracao em
// lote verifica os espelhos antes de encerrar").
//
// NAO toca em lancamentos, vendas ou qualquer outra colecao para escrita —
// leitura apenas de produtos e unidades_medida.
migrate(
  (app) => {
    const SIGLA_PADRAO = { KG: 'KG', G: 'G', L: 'L', ML: 'ML', UN: 'UN' }

    // Sigla da unidade de compra a partir do ID da relacao. Sem unidade
    // valida no cadastro, a linha continua sem legenda (nada e inventado).
    const siglaUnidadeCompra = (unidadeCompraId) => {
      const id = String(unidadeCompraId || '').trim()
      if (!id) return ''
      let unidade = null
      try {
        unidade = app.findRecordById('unidades_medida', id)
      } catch (_) {
        unidade = null
      }
      if (!unidade) return ''
      const sigla = String(unidade.getString('sigla') || '').trim()
      return sigla ? sigla.toUpperCase() : ''
    }

    // A legenda gravada deve ter o mesmo formato que a tela grava ao salvar
    // um componente produto: a sigla da unidade_compra, uppercase (ex. KG).
    // (ver FichaTecnica.tsx: getInheritedUnit -> unidade_compra?.sigla)
    const backfill = () => {
      // item_tipo e select required (sku|produto): linhas 'produto' com
      // produto_componente_id vazio nao existem (hook valida), mas o filtro
      // extra nao custa nada e protege contra dados antigos.
      const elegiveis = app.findRecordsByFilter(
        'produto_insumos',
        "item_tipo = 'produto' && produto_componente_id != '' && (unidade = '' || unidade = null)",
        'created',
        0,
        0,
      )

      let atualizadas = 0
      let semUnidadeCadastro = 0
      for (const rec of elegiveis) {
        const componenteId = String(rec.getString('produto_componente_id') || '').trim()
        if (!componenteId) continue

        let produto = null
        try {
          produto = app.findRecordById('produtos', componenteId)
        } catch (_) {
          produto = null
        }
        if (!produto) {
          console.warn(
            '[0378_backfill_unidade] produto componente inexistente, linha ignorada: id=' +
              rec.id +
              ' componente=' +
              componenteId,
          )
          continue
        }

        const sigla = siglaUnidadeCompra(produto.getString('unidade_compra'))
        if (!sigla) {
          // Cadastro sem Unidade de Compra: permanece sem legenda.
          semUnidadeCadastro++
          continue
        }

        const legenda = SIGLA_PADRAO[sigla] || sigla
        rec.set('unidade', legenda)
        app.save(rec)
        atualizadas++
      }
      return { total: elegiveis.length, atualizadas, semUnidadeCadastro }
    }

    const primeira = backfill()

    // Verificacao de espelhos (regra CERBERO): revarre e corrige residuos
    // elegiveis (ex. linha criada por concorrencia durante a primeira varredura).
    const segunda = backfill()

    console.log(
      '[0378_backfill_unidade] 1a varredura: elegiveis=' +
        primeira.total +
        ' atualizadas=' +
        primeira.atualizadas +
        ' cadastroSemUnidade=' +
        primeira.semUnidadeCadastro +
        ' | 2a varredura (residuos): elegiveis=' +
        segunda.total +
        ' atualizadas=' +
        segunda.atualizadas +
        ' cadastroSemUnidade=' +
        segunda.semUnidadeCadastro,
    )
  },
  (app) => {
    // Sem reversao: os valores migrados sao dados de negocio (legendas de
    // exibicao); desfazer deixaria as linhas exatamente como estavam (vazias).
  },
)
