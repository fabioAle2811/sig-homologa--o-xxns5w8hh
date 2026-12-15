// pocketbase/migrations/0492_lancamentos_decomposicao_nf.js
//
// =============================================================================
// DECOMPOSIÇÃO DA NF NO LANÇAMENTO (Fábio, 11/12/2026)
//
// "O que fazemos manualmente é a distribuição proporcional entre os itens
//  conforme o valor."
//
// A NF tem DOIS totais no XML:
//   <total><ICMSTot><vProd>  = soma dos produtos (sem frete, seguro, outras despesas)
//   <total><ICMSTot><vNF>    = VALOR TOTAL da nota (com tudo, líquido de desconto)
//
// O importador gravava `vProd` por item e descartava o `vNF`. Quando os dois
// diferem (frete na nota, desconto no total), essa diferença DESAPARECIA do
// lançamento — a compra ficava registrada abaixo do que foi pago e o custo
// médio do item nascia menor que o real.
//
// Estes dois campos tornam a conta auditável:
//   valor_produto  — o vProd original da linha, como veio do XML
//   acrescimo_nf   — a parte da diferença (vNF − Σ vProd) rateada nesta linha;
//                    POSITIVO quando a NF totaliza mais que os produtos (frete),
//                    NEGATIVO quando totaliza menos (desconto no total).
//
// Invariante que os campos permitem provar a qualquer momento:
//   valor = valor_produto + acrescimo_nf
//   Σ valor  ==  vNF
//
// SÓ ADICIONA CAMPOS. Nada é recalculado aqui: as NFs já aprovadas foram
// ajustadas à mão pelo dono e estão corretas — o histórico não é tocado
// (decisão explícita dele em 11/12/2026).
// =============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')
    if (!col) {
      throw new Error('Coleção lancamentos não encontrada — abortando sem alterar nada.')
    }

    if (!col.fields.getByName('valor_produto')) {
      col.fields.add(
        new NumberField({
          name: 'valor_produto',
          required: false,
          min: 0,
        }),
      )
    }

    if (!col.fields.getByName('acrescimo_nf')) {
      col.fields.add(
        new NumberField({
          name: 'acrescimo_nf',
          required: false,
        }),
      )
    }

    app.save(col)
  },
  (app) => {
    // Rollback: remove os dois campos. Sem eles o lançamento volta a guardar só
    // o valor final — nenhum dado de negócio se perde (o `valor` continua lá).
    try {
      const col = app.findCollectionByNameOrId('lancamentos')
      if (col) {
        if (col.fields.getByName('valor_produto')) col.fields.removeByName('valor_produto')
        if (col.fields.getByName('acrescimo_nf')) col.fields.removeByName('acrescimo_nf')
        app.save(col)
      }
    } catch (_) {
      // coleção já pode não existir num restore — nada a desfazer
    }
  },
)
