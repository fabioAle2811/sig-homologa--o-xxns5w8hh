// pocketbase/hooks/contagens_ajuste_estoque.js
//
// AJUSTE DE INVENTÁRIO — quando uma contagem MENSAL vira "Conferida" (validada pelo
// gestor), gera um movimento de inventário por item contado.
//
// FASE 2 da frente Lista de Compras (14/12/2026) — regras Hades:
//   "Inventário é o único movimento arbitrado, e só a contagem Mensal o gera",
//   "Contagem Semanal não movimenta estoque",
//   "Filial sempre pelo id do cadastro Filiais".
//
//   - Só tipo = Mensal. A Semanal conferida não gera movimento.
//   - Filial = contagens.filial (id). Sem filial, NENHUM movimento é gerado e o caso
//     vai para o log como erro. Não existe mais busca por nome nem "primeira filial
//     ativa" (o fallback antigo podia lançar o inventário na filial errada).
//   - Filial com sem_estoque_proprio = true não recebe inventário.
//   - Um movimento para CADA item contado, inclusive sem divergência: o inventário é a
//     ÂNCORA do saldo da filial (regra "Corte do inventário"); item sem âncora não teria
//     corte. Divergência zero grava quantidade 0.
//   - tipo ajuste, origem inventario, saldo_resultante = físico convertido para a
//     unidade de consumo, data = data da contagem, documento = contagemId_skuId
//     (idempotente).
//
// CONVERSÃO DA CONTAGEM PARA A UNIDADE DE CONSUMO (Fábio, 14 e 15/11/2026) — mantida:
//   unidade_contagem == unidade_consumo -> fator 1
//   diferentes -> FCE (fator_conversao_estoque) se ≠ 1; senão FCCE
//   (fator_conversao_compra); fator 0/ausente nunca zera a contagem.

onRecordAfterUpdateSuccess((e) => {
  try {
    const record = e.record
    if (!record) return

    const newStatus = record.getString('status') || ''
    let oldStatus = ''
    try {
      const orig = record.original()
      if (orig) oldStatus = orig.getString('status') || ''
    } catch (errOrig) {
      console.warn('[contagens_ajuste] aviso ao obter record.original():', errOrig)
    }

    const virouConferida = newStatus === 'Conferida' && oldStatus !== 'Conferida'
    if (!virouConferida) return

    const contagemId = record.id
    const tipo = record.getString('tipo') || ''
    if (tipo !== 'Mensal') {
      console.log(
        '[contagens_ajuste] contagem ' +
          contagemId +
          ' é ' +
          (tipo || 'sem tipo') +
          ': conferida sem movimento (só o inventário Mensal move saldo).',
      )
      return
    }

    const filialId = record.getString('filial')
    if (!filialId) {
      console.error(
        '[contagens_ajuste] ERRO: inventário ' +
          contagemId +
          ' conferido SEM filial (contagens.filial vazio). Nenhum movimento gerado.',
      )
      return
    }
    let filialRec = null
    try {
      filialRec = $app.findRecordById('filiais', filialId)
    } catch (_) {
      console.error(
        '[contagens_ajuste] ERRO: filial ' +
          filialId +
          ' do inventário ' +
          contagemId +
          ' não existe. Nenhum movimento gerado.',
      )
      return
    }
    if (filialRec.getBool('sem_estoque_proprio')) {
      console.error(
        '[contagens_ajuste] ERRO: filial ' +
          filialId +
          ' não tem estoque próprio. Inventário ' +
          contagemId +
          ' sem movimento.',
      )
      return
    }

    const contagemData = record.get('data')

    let itens = []
    try {
      itens = $app.findRecordsByFilter(
        'contagem_itens',
        'contagem = {:cid}',
        'ordem,created',
        0,
        0,
        { cid: contagemId },
      )
    } catch (errItens) {
      console.error('[contagens_ajuste] erro ao buscar contagem_itens:', errItens)
      return
    }

    const movCol = $app.findCollectionByNameOrId('movimentacoes_estoque')
    let criados = 0
    let jaExistiam = 0
    let falhas = 0
    let comDivergencia = 0

    for (let i = 0; i < itens.length; i++) {
      const item = itens[i]
      const skuId = item.getString('sku')
      if (!skuId) continue

      const estoqueSistema = Number(item.get('estoque_sistema')) || 0
      const estoqueFisicoCru = Number(item.get('estoque_fisico')) || 0

      let fatorContagem = 1
      try {
        const skuCont = $app.findRecordById('skus', skuId)
        const fceRaw = Number(skuCont.get('fator_conversao_estoque'))
        const fcceRaw = Number(skuCont.get('fator_conversao_compra'))
        const uCont = String(skuCont.getString('unidade_contagem') || '')
          .trim()
          .toUpperCase()
        const uCons = String(skuCont.getString('unidade_consumo') || '')
          .trim()
          .toUpperCase()
        if (uCont && uCons && uCont !== uCons) {
          if (!isNaN(fceRaw) && fceRaw > 0 && fceRaw !== 1) fatorContagem = fceRaw
          else if (!isNaN(fcceRaw) && fcceRaw > 0) fatorContagem = fcceRaw
        }
      } catch (errFator) {
        console.warn('[contagens_ajuste] fator não resolvido para sku ' + skuId + ':', errFator)
      }

      let estoqueFisico = estoqueFisicoCru
      if (fatorContagem !== 1 && estoqueFisicoCru !== 0) {
        estoqueFisico = Math.round(estoqueFisicoCru * fatorContagem * 1000000) / 1000000
      }
      const diferenca = estoqueFisico - estoqueSistema
      const diffAbs = Math.round(Math.abs(diferenca) * 1000000) / 1000000
      if (diffAbs > 0.000001) comDivergencia++

      const docKey = contagemId + '_' + skuId
      try {
        const existentes = $app.findRecordsByFilter(
          'movimentacoes_estoque',
          'origem = "inventario" && documento = {:docKey}',
          '',
          1,
          0,
          { docKey: docKey },
        )
        if (existentes && existentes.length > 0) {
          jaExistiam++
          continue
        }
      } catch (_) {}

      try {
        const movRec = new Record(movCol)
        movRec.set('item_tipo', 'sku')
        movRec.set('item_sku', skuId)
        movRec.set('tipo', 'ajuste')
        movRec.set('origem', 'inventario')
        movRec.set('quantidade', diffAbs)
        movRec.set('saldo_resultante', estoqueFisico)
        movRec.set('filial', filialId)
        movRec.set('data', contagemData)
        movRec.set('documento', docKey)
        const uMedida = item.getString('unidade_medida') || ''
        if (uMedida) movRec.set('unidade', uMedida)
        movRec.set(
          'observacao',
          'Inventário: sistema anterior = ' +
            estoqueSistema +
            ', físico = ' +
            estoqueFisico +
            ', diferença = ' +
            (diferenca >= 0 ? '+' : '') +
            Math.round(diferenca * 1000) / 1000 +
            (fatorContagem !== 1
              ? ' [contado ' + estoqueFisicoCru + ' × fator ' + fatorContagem + ']'
              : '') +
            ' (contagem ' +
            contagemId +
            ')',
        )
        $app.save(movRec)
        criados++
      } catch (errSave) {
        falhas++
        console.error('[contagens_ajuste] erro ao salvar inventário do sku ' + skuId + ':', errSave)
      }
    }

    console.log(
      '[contagens_ajuste] inventário ' +
        contagemId +
        ' filial=' +
        filialId +
        ' itens=' +
        itens.length +
        ' criados=' +
        criados +
        ' ja_existiam=' +
        jaExistiam +
        ' com_divergencia=' +
        comDivergencia +
        ' falhas=' +
        falhas,
    )
  } catch (err) {
    console.error('[contagens_ajuste] erro inesperado:', err)
  } finally {
    e.next()
  }
}, 'contagens')
