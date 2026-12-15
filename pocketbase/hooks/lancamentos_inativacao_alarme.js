// pocketbase/hooks/lancamentos_inativacao_alarme.js
//
// ROTA: GET /backend/v1/lancamentos/alarme-inativacao?de=AAAA-MM-DD&ate=AAAA-MM-DD
//
// POR QUE EXISTE (Fábio, 14/12/2026 — "se houver falha no processo, deve haver um alarme"):
//
// Em 13/12 apareceram 1.814 inativos de uma vez (R$ 250.064,85) e o Fábio só
// descobriu olhando a tela e estranhando. Não havia — e não há — nenhum lugar que
// diga "hoje N lançamentos foram inativados, R$ X, por causa Y".
//
// O número que importa não é o estoque de inativos: é a TAXA de inativação por dia
// e por lote. Inativação em massa é sempre sintoma de um consolidador ou de uma
// régua rodando errado; inativação pontual é trabalho humano legítimo.
//
// COMO FUNCIONA: lê a própria coleção `lancamentos`. Nenhuma coleção nova, nenhuma
// escrita, nenhum hook em fluxo de gravação. Se ninguém inativou, responde zero.
//
// ANOMALIA — DUAS CONDIÇÕES INDEPENDENTES, uma basta para apitar:
//
//   1) VOLUME em REGISTROS: o dia passou do limite, que é o maior entre
//      50 registros e 5x a mediana dos dias COM inativação no período.
//   2) VALOR: o dia inativou mais de R$ 15.000,00.
//
// POR QUE DUAS (medido, 14/12/2026): a regra só por mediana FALHA quando o
// período tem poucos dias com inativação. No cenário do desastre de 13/12
// (1.814 registros num dia), a mediana de [6, 1814] vira 910 e o limite 4.550 —
// ou seja, o próprio desastre elevaria o limite e passaria em silêncio.
// Testado: com só a contagem, o alarme NÃO apitava no caso que o originou.
// A condição de VALOR cobre esse buraco: R$ 250.064 > R$ 15.000 apita sempre.
// Ela também pega o caso oposto (poucos registros, valor alto: 12 registros e
// R$ 40.000 apitam), que a contagem nunca pegaria.
//
// Custo de errar ligado = um aviso a mais. Custo de errar desligado = 1.814
// inativos descobertos na mão duas semanas depois. A balança é óbvia.
//
// Auth: sessão de usuário (e.auth) OU ?token= com ALARME_TOKEN.
// Só leitura: não altera nada.

routerAdd(
  'GET',
  '/backend/v1/lancamentos/alarme-inativacao',
  (e) => {
    // ---------- auth ----------
    let autenticado = false
    try {
      autenticado = !!e.requestInfo().auth
    } catch (_) {
      autenticado = false
    }
    if (!autenticado) {
      let esperado = ''
      try {
        esperado = $secrets.get('ALARME_TOKEN') || ''
      } catch (_) {
        esperado = ''
      }
      let recebido = ''
      try {
        const q = e.requestInfo().query || {}
        recebido = String(q.token || '')
      } catch (_) {
        recebido = ''
      }
      if (!esperado || recebido !== esperado) {
        return e.json(401, { error: 'Nao autenticado' })
      }
    }

    // ---------- periodo ----------
    function pad2(n) {
      return n < 10 ? '0' + n : '' + n
    }
    function iso(d) {
      return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate())
    }
    let de = ''
    let ate = ''
    try {
      const q = e.requestInfo().query || {}
      de = String(q.de || '')
      ate = String(q.ate || '')
    } catch (_) {}
    const hoje = new Date()
    if (!ate) ate = iso(hoje)
    if (!de) {
      const d30 = new Date(hoje.getTime() - 29 * 24 * 3600 * 1000)
      de = iso(d30)
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) {
      return e.json(400, { error: 'de e ate no formato AAAA-MM-DD' })
    }
    // ate é INCLUSIVO: o filtro do PocketBase compara string, então vai até 23:59:59.999
    const ateFim = ate + ' 23:59:59.999Z'
    const deIni = de + ' 00:00:00.000Z'

    // ---------- coleta (só inativos do período, por updated) ----------
    const filtro = 'ativo = false && updated >= {:de} && updated <= {:ate}'
    const coletados = []
    let page = 1
    while (true) {
      let rows = []
      try {
        rows = $app.findRecordsByFilter('lancamentos', filtro, 'updated', 500, (page - 1) * 500, {
          de: deIni,
          ate: ateFim,
        })
      } catch (errQ) {
        return e.json(500, { error: 'falha na busca: ' + String(errQ) })
      }
      if (!rows || rows.length === 0) break
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        let valores = {}
        try {
          valores = {
            lote: String(r.getString('lote_id') || ''),
            conta: String(r.getString('conta') || ''),
            valor: Math.round(Number(r.get('valor') || 0) * 100) / 100,
            descricao: String(r.getString('descricao') || '').slice(0, 80),
            criado: String(r.getString('created') || ''),
            conciliado: r.get('conciliado') === true,
            liquidado: r.get('liquidado') === true,
            editado: r.get('editado') === true,
          }
        } catch (_) {
          continue
        }
        const diaUpd = String(r.getString('updated') || '').slice(0, 10)
        const diaCri = String(r.getString('created') || '').slice(0, 10)
        coletados.push({
          id: r.id,
          dia: diaUpd,
          // criado e inativado no MESMO dia = reescrita em massa (consolidador / régua).
          // criado antes e inativado hoje = decisão sobre dado histórico (humano).
          reescrita: diaCri === diaUpd,
          v: valores,
        })
      }
      page++
      if (page > 200) break
    }

    // ---------- agregação por dia ----------
    const porDia = {}
    for (let i = 0; i < coletados.length; i++) {
      const c = coletados[i]
      const d = c.dia
      if (!porDia[d]) {
        porDia[d] = { dia: d, n: 0, valor: 0, reescrita: 0, humano: 0, lotes: {} }
      }
      const g = porDia[d]
      g.n++
      g.valor = Math.round((g.valor + c.v.valor) * 100) / 100
      if (c.reescrita) g.reescrita++
      else g.humano++
      const chave = c.v.lote || '(sem lote)'
      if (!g.lotes[chave]) g.lotes[chave] = { lote: chave, n: 0, valor: 0 }
      g.lotes[chave].n++
      g.lotes[chave].valor = Math.round((g.lotes[chave].valor + c.v.valor) * 100) / 100
    }

    const dias = []
    const chavesDia = Object.keys(porDia).sort()
    for (let i = 0; i < chavesDia.length; i++) {
      const g = porDia[chavesDia[i]]
      const top = []
      const ks = Object.keys(g.lotes)
      for (let j = 0; j < ks.length; j++) top.push(g.lotes[ks[j]])
      top.sort((a, b) => b.n - a.n)
      dias.push({
        dia: g.dia,
        n: g.n,
        valor: g.valor,
        reescrita: g.reescrita,
        humano: g.humano,
        lotes_distintos: ks.length,
        maior_lote: top.length ? top[0] : null,
        lotes: top.slice(0, 5),
      })
    }

    // ---------- mediana para calibrar o limite de registros ----------
    const contagens = []
    for (let i = 0; i < dias.length; i++) contagens.push(dias[i].n)
    contagens.sort((a, b) => a - b)
    let mediana = 0
    if (contagens.length > 0) {
      const meio = Math.floor(contagens.length / 2)
      mediana =
        contagens.length % 2 === 0
          ? Math.round((contagens[meio - 1] + contagens[meio]) / 2)
          : contagens[meio]
    }
    const limite = Math.max(50, mediana * 5)
    const TETO_VALOR = 15000

    // ---------- anomalias (duas condições independentes) ----------
    const anomalias = []
    for (let i = 0; i < dias.length; i++) {
      const d = dias[i]
      const porVolume = d.n > limite
      const porValor = d.valor > TETO_VALOR
      if (porVolume || porValor) {
        anomalias.push({
          dia: d.dia,
          n: d.n,
          valor: d.valor,
          limite_registros: limite,
          teto_valor: TETO_VALOR,
          disparou_por: porVolume && porValor ? 'volume e valor' : porVolume ? 'volume' : 'valor',
          motivo:
            d.reescrita > d.humano
              ? 'reescrita em massa (registros criados e inativados no mesmo dia)'
              : 'inativacao sobre dado historico',
          maior_lote: d.maior_lote,
        })
      }
    }

    // ---------- resumo ----------
    let totalN = 0
    let totalV = 0
    let totalReescrita = 0
    for (let i = 0; i < coletados.length; i++) {
      totalN++
      totalV = Math.round((totalV + coletados[i].v.valor) * 100) / 100
      if (coletados[i].reescrita) totalReescrita++
    }

    const resposta = {
      periodo: { de: de, ate: ate },
      total_inativados: totalN,
      valor_inativado: totalV,
      reescrita_em_massa: totalReescrita,
      decisao_humana: totalN - totalReescrita,
      dias_com_inativacao: dias.length,
      mediana_por_dia: mediana,
      limite_registros: limite,
      teto_valor: TETO_VALOR,
      anomalias: anomalias,
      tem_anomalia: anomalias.length > 0,
      dias: dias,
    }

    console.log(
      '[alarme_inativacao] ' +
        de +
        '..' +
        ate +
        ' n=' +
        totalN +
        ' valor=' +
        totalV +
        ' anomalias=' +
        anomalias.length,
    )

    return e.json(200, resposta)
  },
  $apis.requireAuth(),
)
