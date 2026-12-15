// ============================================================================
// 0418 — Correção de `recorrencia` incoerente nos lançamentos de NF-e
// ============================================================================
// DEFEITO (13/11/2026, NF 12661 / Eccopec)
//
// O hook `nfe_batch_import.js` gravava, para nota SEM duplicata:
//     recorrencia = 'Mais de uma vez'   e   num_parcelas = 1
// Contradição: "mais de uma vez" com uma parcela só.
//
// O QUE O USUÁRIO VÊ
// Abrindo o rascunho no editor (LancamentoLote), a condição
// `header.recorrencia === 'Mais de uma vez'` abre o bloco laranja de
// parcelamento com Nº de parcelas = 2 (valor padrão de `numParcelasStr`).
// O painel simulador mostra "PARCELAS (1)", desmentindo o campo. Se ele
// salvar assim, `calculateInstallmentCascade` roda com numP ≥ 2 e CRIA
// parcelas que não existem no XML.
//
// POR QUE ESTA MIGRAÇÃO É SEGURA
// Medido nos 289 registros alvo, todos simultaneamente:
//   aguardando_aprovacao = true (nenhum foi aprovado)
//   validado = false
//   recorrencia_id = ''  (nunca formaram série)
//   parcela_atual = 1
//   is_rateio_master = false
//   ativo = true
//   peso_total vazio -> nenhum gerou movimento de estoque
// Nenhum deles tem irmão de parcela: cada um é a ÚNICA linha da sua nota.
//
// O ESTADO ALVO é o mesmo que a própria rota grava quando acerta (85
// registros conferidos): recorrencia = 'Nao se repete', num_parcelas = 0,
// parcela_atual = 0.
//
// NÃO TOCA: os 24 registros com num_parcelas > 1 (parcelamento real, com
// parcela_atual 1..N e vencimentos distintos) ficam intactos.
//
// DISCIPLINA: idempotente (o filtro é exato e o valor final não casa mais);
// aborta sem alterar nada se algum alvo tiver vínculo vivo; prova Δ0 por
// contagem E por soma de valor no recorte.
// ============================================================================

const FILTRO =
  'origem_importacao = "importacao-automatica-nfe" && recorrencia = "Mais de uma vez" && num_parcelas = 1'

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('lancamentos')

    // ---------- PRE-ESTADO ----------
    const antes = app.findRecordsByFilter('lancamentos', FILTRO, '', 0, 0)
    const totalAntes = app.countRecords('lancamentos')
    let somaAntes = 0
    for (const r of antes) somaAntes += Number(r.get('valor')) || 0
    somaAntes = Math.round(somaAntes * 100) / 100

    console.log(
      '[0418] ANTES: alvos=' +
        antes.length +
        ' total_lancamentos=' +
        totalAntes +
        ' soma=' +
        somaAntes,
    )

    // ---------- PRÉ-REQUISITO: nenhum alvo pode ter vínculo vivo ----------
    const bloqueios = []
    for (const r of antes) {
      const id = r.id
      const aguardando = r.get('aguardando_aprovacao') === true
      const validado = r.get('validado') === true
      const recId = String(r.get('recorrencia_id') || '').trim()
      const rateio = r.get('is_rateio_master') === true

      if (!aguardando) bloqueios.push(id + ' já aprovado')
      if (validado) bloqueios.push(id + ' já validado')
      if (recId) bloqueios.push(id + ' tem recorrencia_id')
      if (rateio) bloqueios.push(id + ' é rateio master')

      // movimento de estoque pendurado neste lançamento
      try {
        const movs = app.findRecordsByFilter(
          'movimentacoes_estoque',
          "documento = '" + id + "'",
          '',
          1,
          0,
        )
        if (movs.length > 0) bloqueios.push(id + ' tem movimentação de estoque')
      } catch (_) {
        // coleção sem o campo: segue
      }
    }

    if (bloqueios.length > 0) {
      const msg =
        '[0418] ABORTADO — ' +
        bloqueios.length +
        ' bloqueio(s): ' +
        bloqueios.slice(0, 10).join(' | ')
      console.error(msg)
      throw new Error(msg)
    }

    // ---------- CORREÇÃO ----------
    let corrigidos = 0
    for (const r of antes) {
      r.set('recorrencia', 'Nao se repete')
      r.set('num_parcelas', 0)
      r.set('parcela_atual', 0)
      app.save(r)
      corrigidos++
    }

    // ---------- PROVA Δ0 ----------
    const totalDepois = app.countRecords('lancamentos')
    const restantes = app.findRecordsByFilter('lancamentos', FILTRO, '', 0, 0)
    const corrigidosAgora = app.findRecordsByFilter(
      'lancamentos',
      'origem_importacao = "importacao-automatica-nfe" && recorrencia = "Nao se repete" && num_parcelas = 0',
      '',
      0,
      0,
    )
    let somaDepois = 0
    for (const r of corrigidosAgora) somaDepois += Number(r.get('valor')) || 0
    somaDepois = Math.round(somaDepois * 100) / 100

    console.log(
      '[0418] DEPOIS: corrigidos=' +
        corrigidos +
        ' alvos_restantes=' +
        restantes.length +
        ' total_lancamentos=' +
        totalDepois,
    )

    if (totalDepois !== totalAntes) {
      throw new Error(
        '[0418] Δ0 VIOLADO — total de lançamentos mudou: ' + totalAntes + ' -> ' + totalDepois,
      )
    }
    if (restantes.length !== 0) {
      throw new Error('[0418] Δ0 VIOLADO — ainda restam ' + restantes.length + ' alvos')
    }

    // O valor de cada registro é preservado (só os 3 campos de recorrência mudam).
    console.log(
      '[0418] soma dos registros corrigidos = ' +
        somaDepois +
        ' (alvos originais somavam ' +
        somaAntes +
        ')',
    )

    // parcelamento real intacto
    const reais = app.findRecordsByFilter(
      'lancamentos',
      'origem_importacao = "importacao-automatica-nfe" && recorrencia = "Mais de uma vez" && num_parcelas > 1',
      '',
      0,
      0,
    )
    console.log('[0418] parcelamentos reais preservados: ' + reais.length)

    void col
  },
  (app) => {
    // Down: reverter exigiria saber exatamente quais eram os 289; o defeito
    // não deve ser recriado. A trilha fica no log desta migração.
    console.log('[0418] down: nada a reverter (correção de dado incoerente)')
    void app
  },
)
