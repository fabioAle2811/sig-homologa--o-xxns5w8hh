// ============================================================================
// 0417 — Limpeza dos 16 produtos "Revenda" mortos em MPP EMBALAGENS
// ============================================================================
// CONTEXTO (13/11/2026, autorizado pelo Fábio)
//
// A migração antiga `migrate_skus_to_produtos` criou um PRODUTO espelho para
// cada SKU e depois inativou o SKU. Neste grupo o caminho foi o INVERSO: o SKU
// é o dono real (tem movimento, custo e saldo) e o produto ficou como cadáver
// paralelo, 19 no total. Dois deles ainda tinham 1 movimento cada — esses foram
// REAPONTADOS para o SKU antes desta migração (item_tipo -> 'sku'), então
// nenhum histórico fica órfão aqui.
//
// ESCOPO ESTRITO: os 16 IDs abaixo. Nenhum filtro por nome ou intervalo — a
// lista é explícita para que rodar duas vezes não toque em nada novo.
//
// DISCIPLINA DE MIGRAÇÃO (base única, sem ambiente de teste):
//   1. aborta ANTES de apagar se qualquer pré-requisito falhar;
//   2. idempotente: registro já apagado é simplesmente ignorado;
//   3. prova Δ0 por contagem antes e depois do recorte inteiro.
// ============================================================================

const ALVOS = [
  { codigo: 3011701, id: '1c2z1ez5ee1g9ho' },
  { codigo: 3011702, id: 'ccum6l81wu0f2ki' },
  { codigo: 3011703, id: 'p5jwxuovbxmorz8' },
  { codigo: 3011704, id: 'xs0lp5fk6ym69wq' },
  { codigo: 3011705, id: 'zgo2o6sr5cj1cg5' },
  { codigo: 3011707, id: 'owddtmg5xo4ra7v' },
  { codigo: 3011708, id: '6miztkt36xanorw' },
  { codigo: 3011709, id: 'xwejstllo5lh6pk' },
  { codigo: 3011713, id: 'g921xn0cslvrxk5' },
  { codigo: 3011714, id: '3x4kwedr7itqfhf' },
  { codigo: 3011715, id: 'zkbiy4frtpei750' },
  { codigo: 3011717, id: 't5bxjccwdd38ttb' },
  { codigo: 3011718, id: '4ryy3ox1auso6fe' },
  { codigo: 3011724, id: 'kt18nfaju6km1l3' },
  { codigo: 3011725, id: 'sheqeidoumkk1n4' },
  { codigo: 3011730, id: 'd6hzj7adzb6xssy' },
]

// `$app.countRecords(col)` conta a coleção inteira; para recorte é preciso
// `findRecordsByFilter` com limite 1 — contar o array completo de 12 mil
// lançamentos só para saber se é zero desperdiça memória e tempo.
function contarComFiltro(app, col, filtro) {
  const recs = app.findRecordsByFilter(col, filtro, '', 1, 0)
  return recs.length > 0 ? 1 : 0
}

migrate(
  (app) => {
    // ---------- PRE-ESTADO (prova Δ0) ----------
    const antes = {
      produtos: app.countRecords('produtos'),
      skus: app.countRecords('skus'),
      movs: app.countRecords('movimentacoes_estoque'),
      vendas_itens: app.countRecords('vendas_itens'),
      contas: app.countRecords('plano_contas_itens'),
    }
    console.log('[0417] ANTES: ' + JSON.stringify(antes))

    // ---------- 1) PRÉ-REQUISITO: nenhum alvo pode ter vínculo vivo ----------
    // Se qualquer um tiver movimento no lado produto, venda, ficha técnica ou
    // conta apontando, a migração ABORTA inteira sem apagar nada.
    const bloqueios = []
    for (const alvo of ALVOS) {
      let existe = null
      try {
        existe = app.findRecordById('produtos', alvo.id)
      } catch (_) {
        continue // já apagado — idempotência
      }

      const checagens = [
        ['movimentacoes_estoque', "item_produto = '" + alvo.id + "'"],
        ['vendas_itens', "produto_id = '" + alvo.id + "'"],
        ['produto_insumos', "produto_id = '" + alvo.id + "'"],
        ['produto_insumos', "produto_componente_id = '" + alvo.id + "'"],
        ['plano_contas_itens', "origem_tipo = 'produto' && origem_id = '" + alvo.id + "'"],
      ]
      for (const [col, filtro] of checagens) {
        if (contarComFiltro(app, col, filtro) > 0) {
          bloqueios.push(alvo.codigo + ' bloqueado por ' + col)
        }
      }
    }

    if (bloqueios.length > 0) {
      const msg = '[0417] ABORTADO — vínculos vivos: ' + bloqueios.join(' | ')
      console.error(msg)
      throw new Error(msg)
    }

    // ---------- 2) APAGAR ----------
    let apagados = 0
    for (const alvo of ALVOS) {
      let rec = null
      try {
        rec = app.findRecordById('produtos', alvo.id)
      } catch (_) {
        continue
      }
      // Confirma que é o registro certo (id E código), nunca um homônimo.
      if (Number(rec.get('codigo')) !== Number(alvo.codigo)) {
        const msg =
          '[0417] ABORTADO — id ' +
          alvo.id +
          ' tem código ' +
          rec.get('codigo') +
          ', esperado ' +
          alvo.codigo
        console.error(msg)
        throw new Error(msg)
      }
      app.delete(rec)
      apagados++
      console.log('[0417] apagado produto ' + alvo.codigo)
    }

    // ---------- 3) PROVA Δ0 ----------
    const depois = {
      produtos: app.countRecords('produtos'),
      skus: app.countRecords('skus'),
      movs: app.countRecords('movimentacoes_estoque'),
      vendas_itens: app.countRecords('vendas_itens'),
      contas: app.countRecords('plano_contas_itens'),
    }
    console.log('[0417] DEPOIS: ' + JSON.stringify(depois))
    console.log(
      '[0417] DELTA: produtos=' +
        (depois.produtos - antes.produtos) +
        ' skus=' +
        (depois.skus - antes.skus) +
        ' movs=' +
        (depois.movs - antes.movs) +
        ' vendas_itens=' +
        (depois.vendas_itens - antes.vendas_itens) +
        ' contas=' +
        (depois.contas - antes.contas) +
        ' apagados=' +
        apagados,
    )

    if (depois.produtos !== antes.produtos - apagados) {
      throw new Error(
        '[0417] Δ0 VIOLADO — esperado produtos=' +
          (antes.produtos - apagados) +
          ', obtido ' +
          depois.produtos,
      )
    }
    if (depois.skus !== antes.skus || depois.movs !== antes.movs) {
      throw new Error('[0417] Δ0 VIOLADO em skus/movimentacoes')
    }
  },
  (app) => {
    // Down: não recria (o conteúdo é cadastro morto de migração antiga).
    // A trilha fica no log da migração e no backup work/bkp_lixo19_*.json.
    console.log('[0417] down: nada a reverter (limpeza de cadastro morto)')
  },
)
