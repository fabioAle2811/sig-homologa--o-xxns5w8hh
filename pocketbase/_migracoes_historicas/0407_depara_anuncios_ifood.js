/// <reference path="../pb_data/types.d.ts" />

/**
 * Migração 0407: DE-PARA da conta 2101117 "Anúncios iFood" (INATIVA) -> 4900024.
 *
 * PROBLEMA (medido 11/11/2026 no DRE de set+out):
 *   Os anúncios do canal iFood estavam caindo no galho
 *   2101010 iFood -> 2.00.00.00 (-) DEDUÇÕES DA RECEITA, onde eram SUBTRAÍDOS
 *   do resultado operacional. A conta 2101117 foi desativada em 07/11 pela mig
 *   0381, que criou a 4900024 sob 4900018 Mídia Paga Digital -> 4900001
 *   MARKETING (galho 7.00.00.00 INVESTIMENTO, lido FORA do resultado).
 *   O de-para existia só no ifood_ingest.js (compilação manual); nem o
 *   ifood_conc_import.js nem o ifood_consolidar.js o aplicavam.
 *
 *   Os dois hooks foram corrigidos antes desta migração. O que sobra é o
 *   HISTÓRICO já gravado com o código antigo:
 *     (a) 167 linhas em `ifood_conc` com conta_codigo = '2101117';
 *     (b) 4 lançamentos ativos de `ifood-regua-*` na conta 2101117,
 *         competências 09 e 10/26, total R$ 5.148,09.
 *
 * O QUE ESTA MIGRAÇÃO FAZ:
 *   1. Reaponta os lançamentos ativos de ifood-regua-* da conta 2101117 para
 *      4900024, preservando id, valor, data, tipo, filial e lote.
 *   2. Reaponta as linhas de ifood_conc de '2101117' para '4900024', para que
 *      uma re-consolidação futura leia a conta vigente.
 *
 * SEGURANÇA (todas as cercas):
 *   - Só mexe em lançamentos de lote iniciado por 'ifood-regua'.
 *   - NUNCA toca em conciliado / liquidado / editado.
 *   - NUNCA deleta: só troca a relação `conta`.
 *   - Não altera valores, datas nem a contagem de registros — o líquido do
 *     canal não muda; muda o GALHO em que ele é lido.
 *   - Idempotente: segunda execução encontra 0 registros na conta antiga e é
 *     no-op (regra CERBERO, mig 0359).
 *   - Se a conta 4900024 não existir ou estiver inativa, aborta sem gravar.
 */

migrate(
  (app) => {
    var LOG = '[mig 0407_depara_anuncios_ifood]'
    var COD_ANTIGO = '2101117'
    var COD_NOVO = '4900024'

    // ---- localiza as duas contas ----
    var contaNova = null
    try {
      contaNova = app.findFirstRecordByData('plano_contas_itens', 'codigo', 4900024)
    } catch (_) {
      contaNova = null
    }
    if (!contaNova) {
      throw new Error(LOG + ' ABORTA: conta destino ' + COD_NOVO + ' nao existe no plano')
    }
    if (!contaNova.getBool('ativo')) {
      throw new Error(LOG + ' ABORTA: conta destino ' + COD_NOVO + ' esta inativa')
    }

    var contaAntiga = null
    try {
      contaAntiga = app.findFirstRecordByData('plano_contas_itens', 'codigo', 2101117)
    } catch (_) {
      contaAntiga = null
    }
    if (!contaAntiga) {
      console.log(LOG + ' conta ' + COD_ANTIGO + ' nao existe — nada a fazer')
      return
    }

    // ---- 1) lançamentos da régua na conta antiga ----
    var lancs = []
    try {
      lancs =
        app.findRecordsByFilter(
          'lancamentos',
          'conta = {:c} && lote_id ~ "ifood-regua"',
          'data_competencia',
          500,
          0,
          { c: contaAntiga.id },
        ) || []
    } catch (errL) {
      throw new Error(LOG + ' falha ao buscar lancamentos: ' + String(errL))
    }

    var movidos = 0
    var preservados = 0
    var valorTotal = 0
    for (var i = 0; i < lancs.length; i++) {
      var rec = lancs[i]
      // cerca: nunca toca em registro com vínculo de conciliação/liquidação/edição
      if (rec.getBool('conciliado') || rec.getBool('liquidado') || rec.getBool('editado')) {
        preservados++
        console.log(LOG + ' PRESERVADO lancamento ' + rec.id + ' (conciliado/liquidado/editado)')
        continue
      }
      var v = Number(rec.get('valor') || 0)
      rec.set('conta', contaNova.id)
      rec.set(
        'observacao',
        (
          String(rec.get('observacao') || '') +
          ' | conta reapontada 2101117 -> 4900024 (mig 0407: anuncios sao INVESTIMENTO, nao DEDUCAO)'
        ).trim(),
      )
      app.save(rec)
      movidos++
      valorTotal = Math.round((valorTotal + v) * 100) / 100
      console.log(
        LOG +
          ' lancamento ' +
          rec.id +
          ' ' +
          String(rec.get('data_competencia') || '').substring(0, 10) +
          ' valor=' +
          v +
          ' -> 4900024',
      )
    }

    // ---- 2) linhas do CONC com o código antigo ----
    var linhasConc = []
    try {
      linhasConc =
        app.findRecordsByFilter('ifood_conc', 'conta_codigo = {:c}', '', 2000, 0, {
          c: COD_ANTIGO,
        }) || []
    } catch (errC) {
      throw new Error(LOG + ' falha ao buscar ifood_conc: ' + String(errC))
    }
    var concMovidas = 0
    for (var j = 0; j < linhasConc.length; j++) {
      var c = linhasConc[j]
      c.set('conta_codigo', COD_NOVO)
      app.save(c)
      concMovidas++
    }

    console.log(
      LOG +
        ' CONCLUIDO: lancamentos movidos=' +
        movidos +
        ', preservados=' +
        preservados +
        ', valor=' +
        valorTotal +
        ', linhas_conc=' +
        concMovidas,
    )

    // ---- cerca CERBERO: espelhos N4 válidos antes de encerrar ----
    var espelhos =
      app.findRecordsByFilter(
        'plano_contas_itens',
        'origem_tipo != "" && origem_tipo != null',
        '',
        500,
        0,
      ) || []
    for (var k = 0; k < espelhos.length; k++) {
      var oTipo = String(espelhos[k].get('origem_tipo') || '').trim()
      if (oTipo !== 'produto' && oTipo !== 'insumo' && oTipo !== 'manual') {
        throw new Error(
          '[CERBERO] Espelho N4 invalido id=' +
            espelhos[k].id +
            ' origem_tipo=' +
            oTipo +
            ' (deve ser produto|insumo|manual)',
        )
      }
    }
  },
  (app) => {
    // down: no-op — o de-para é semântico e não é revertido automaticamente
    var LOG = '[mig 0407_depara_anuncios_ifood]'
    console.log(LOG + ' down: no-op')
    return
  },
)
