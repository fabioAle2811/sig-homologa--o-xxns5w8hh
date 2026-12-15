/// <reference path="../pb_data/types.d.ts" />

// 1733000041_unidades_lista_compras.js
//
// Lista de Compras — correção de unidades aprovada pelo dono em 15/12/2026.
// Estoque fica na unidade de consumo; contagem e parâmetros na unidade de contagem.
//   - 66 SKUs sem unidade (bebidas, Prato Descartável, Açúcar Sachê): contagem = consumo = "Unid".
//   - Lenha (3012807): é briquete/lenha ensacada → contagem = consumo = "Saco".
//   - Álcool (4031102) e Limpador Anti Limo (4031112): KG → "Unid" (contagem e consumo).
//   - Tomate Pelado (3011416): SIG segue em KG; planilhas contavam latas de 2,550 kg →
//     parâmetros (Mínimo, Dia, Econômica) das filiais × 2,55.
//   - Guardanapo Personalizado (4030462): padrão PCT (50 unid). Santo Disco contava unidade →
//     parâmetros da Santo Disco ÷ 50. Spazio já contava pacote.
//   - Caixa 35cm, Envelope e Hortelã: sem mudança. Cravo, Papel Manteiga, Mult Dry, Mult Wash
//     e Azeite Salão: aguardando confirmação do dono (não mexidos aqui).
// Roda em banco vazio (tudo em try). Down: no-op (dado; reverter manualmente se preciso).

migrate(
  (app) => {
    const MARCA = ' | Unidade ajustada 15/12/2026'
    function sku(cod) {
      try {
        return app.findFirstRecordByFilter('skus', 'codigo = {:c}', { c: cod })
      } catch (_) {
        return null
      }
    }
    function setUnid(cod, u, soSeVazio) {
      const r = sku(cod)
      if (!r) return 0
      if (soSeVazio && (r.getString('unidade_contagem') || r.getString('unidade_consumo'))) return 0
      r.set('unidade_contagem', u)
      r.set('unidade_consumo', u)
      app.save(r)
      return 1
    }
    function escalaParams(cod, fator, filialId, nota) {
      const r = sku(cod)
      if (!r) return 0
      let filtro = "item_tipo = 'sku' && item_sku = {:s}"
      const p = { s: r.id }
      if (filialId) {
        filtro += ' && filial = {:f}'
        p.f = filialId
      }
      let lista = []
      try {
        lista = app.findRecordsByFilter('parametros_reposicao', filtro, '', 0, 0, p)
      } catch (_) {
        lista = []
      }
      let n = 0
      for (let i = 0; i < lista.length; i++) {
        const x = lista[i]
        if (x.getString('observacao').indexOf(MARCA) >= 0) continue
        const campos = ['estoque_minimo', 'consumo_dia', 'lote_economico']
        for (let k = 0; k < campos.length; k++) {
          const v = Number(x.get(campos[k]) || 0)
          x.set(campos[k], Math.round(v * fator * 1000) / 1000)
        }
        x.set('observacao', (x.getString('observacao') + MARCA + ': ' + nota).slice(0, 2000))
        app.save(x)
        n++
      }
      return n
    }

    const VAZIOS = [
      3003408, 3003409, 3003410, 3003411, 3003412, 3003413, 3003414, 3003415, 3003416, 3004001,
      3004002, 3004004, 3004005, 3004006, 3004007, 3004008, 3004009, 3004010, 3004011, 3004012,
      3004013, 3004014, 3004016, 3004017, 3004018, 3004019, 3004020, 3004021, 3004024, 3004025,
      3004026, 3004027, 3004301, 3004302, 3004303, 3004304, 3004305, 3004306, 3004307, 3004308,
      3004309, 3004310, 3004311, 3004312, 3004313, 3004314, 3004315, 3004316, 3004317, 3004318,
      3004319, 3004320, 3004321, 3004322, 3004323, 3004324, 3004325, 3004326, 3004327, 3004334,
      3004339, 3004340, 3004341, 3004342, 3011719, 4030452,
    ]
    let nVaz = 0
    for (let i = 0; i < VAZIOS.length; i++) nVaz += setUnid(VAZIOS[i], 'Unid', true)
    const nLenha = setUnid(3012807, 'Saco', false)
    const nAlc = setUnid(4031102, 'Unid', false) + setUnid(4031112, 'Unid', false)
    const nTom = escalaParams(3011416, 2.55, '', 'planilha em latas de 2,550 kg → KG (× 2,55)')
    const nGua = escalaParams(
      4030462,
      1 / 50,
      'v14tbr3kz57k5xn',
      'planilha em unidades → PCT de 50 (÷ 50)',
    )
    console.log(
      '[1733000041] unidades: vazios=' +
        nVaz +
        ' lenha=' +
        nLenha +
        ' alcool/limpador=' +
        nAlc +
        ' params tomate=' +
        nTom +
        ' guardanapo=' +
        nGua,
    )
  },
  (app) => {},
)
