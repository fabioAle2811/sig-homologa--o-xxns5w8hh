/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0389 (backfill da fonte do split): split > 0 sem fonte → 'xlsx'
 * quando o registro tem display_id_ifood preenchido (casado com o relatório
 * iFood — a fonte dele é o XLSX), senão 'local' (derivação do Mogo/backfill E2).
 *
 * Resolve o Risco 1 do Mulder (guard inerte até a fonte existir): 1.180 regs
 * com split>0 e fonte vazia (991 out/26 + 189 nov E2). Idempotente: só toca
 * fonte vazia. DOWN: nada a fazer (o campo permanece).
 */

migrate(
  (app) => {
    const LOG_PREFIX = '[mig_0389_fonte_backfill]'

    let xlsx = 0
    let local = 0
    let page = 0
    while (true) {
      const regs = app.findRecordsByFilter(
        'vendas',
        'desconto_ifood > 0 || desconto_loja > 0',
        'id',
        500,
        page * 500,
      )
      if (!regs.length) break
      for (const r of regs) {
        if (String(r.get('desconto_split_fonte') || '') !== '') continue
        const display = String(r.get('display_id_ifood') || '').trim()
        r.set('desconto_split_fonte', display ? 'xlsx' : 'local')
        app.save(r)
        if (display) xlsx++
        else local++
      }
      page++
      if (page > 50) break // trava de segurança
    }

    console.log(LOG_PREFIX + ' backfill concluído: xlsx=' + xlsx + ' local=' + local)
  },
  (app) => {
    // DOWN: nada a fazer — o campo permanece (fonte vazia volta a ficar vazia
    // só se alguém zerar; não há reversão de dado aqui)
    console.log('[mig_0389_fonte_backfill] down: nada a fazer')
  },
)
