/// <reference path="../pb_data/types.d.ts" />

// 0383 — Backfill da competência nas séries "Sempre" (decisão do Fábio 07/11/2026)
//
// PROBLEMA: lançamentos de recorrência "Sempre" nascidos antes do fix 03/11 (commit 398b61b)
// gravavam data_competencia = VENCIMENTO (a régua antiga das regras 1/2/3 do formulário).
// O motor (recorrencia_cron/lancamentos_recorrencia) clona a semente fielmente — então cada
// série com semente corrupta espalhou o erro mês a mês. Medido 07/11: 49 registros em 18 séries
// (36 pré-fix + 13 clones pós-fix). A régua do Fábio: data_competencia = DATA da ocorrência
// (o que ele digitou no cabeçalho; ex.: DAS venc 20/10 com competência 30/09).
//
// CORREÇÃO: para todo lançamento com recorrencia_id preenchido, ativo, com data preenchida,
// data_competencia != data E data_competencia == vencimento → data_competencia = data.
// Assinatura exata do defeito: não toca em nada fora dele (os 445 regulares ficam intocados).
// Idempotente: reexecução é no-op. DOWN: sem reversão (valores anteriores ficam no log;
// é correção de dado de negócio, padrão da 0377).
//
// PREVENÇÃO (já no ar desde 03/11, commit 398b61b): o formulário grava
// data_competencia = Data do Cabeçalho nos caminhos "Sempre"/edição de série/parcelas —
// "nunca vencimento". O motor clona a semente correta e avança cada data a partir dela mesma.
//
// NOTA: o ordinal 0382 já foi ocupado pela plataforma (a migração dos Anúncios foi aplicada
// como "0382_anuncios_ifood_marketing"), por isso este backfill é 0383.

migrate(
  (app) => {
    const MIG = '[0383_backfill_competencia_recorrencia]'

    const alvos = app.findRecordsByFilter('lancamentos', "recorrencia_id != ''", '', 0, 0)

    let corrigidos = 0
    const detalhes = []

    for (let i = 0; i < alvos.length; i++) {
      const l = alvos[i]
      const data = (l.getString('data') || '').trim()
      const dc = (l.getString('data_competencia') || '').trim()
      const venc = (l.getString('vencimento') || '').trim()
      const ativo = l.getBool('ativo')

      if (!data || !dc || !venc) continue
      if (ativo === false) continue

      const dataDia = data.split(' ')[0].split('T')[0]
      const dcDia = dc.split(' ')[0].split('T')[0]
      const vencDia = venc.split(' ')[0].split('T')[0]

      // assinatura exata do defeito: dc aponta o vencimento em vez da data
      if (dcDia === dataDia || dcDia !== vencDia) continue

      l.set('data_competencia', data)
      app.save(l)
      corrigidos++
      detalhes.push(
        l.id +
          ' dc ' +
          dcDia +
          '→' +
          dataDia +
          ' (venc ' +
          vencDia +
          ', rec ' +
          String(l.getString('recorrencia_id') || '').slice(0, 8) +
          ')',
      )
    }

    console.log(
      MIG +
        ' concluído: ' +
        corrigidos +
        ' lançamento(s) corrigido(s) (data_competencia = data)' +
        (detalhes.length > 0 ? ' · ' + detalhes.join(' | ') : ''),
    )
  },
  (app) => {
    // Sem reversão: correção de dado de negócio (padrão 0377). Valores anteriores no log do apply.
  },
)
