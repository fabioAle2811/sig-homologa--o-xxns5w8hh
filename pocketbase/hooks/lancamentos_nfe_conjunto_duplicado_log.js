// pocketbase/hooks/lancamentos_nfe_conjunto_duplicado_log.js
//
// OBSERVADOR — NÃO ESCREVE NADA (Fábio, 21/11/2026).
//
// CONTEXTO
// A NF 242926 ficou com DOIS conjuntos ativos de linhas: 6 do rascunho de 19/11
// (Transitória 99991010, aguardando_aprovacao=true) e 5 da grade de 21/11
// (classificadas, validadas e liquidadas), somando os mesmos R$ 367,93. A causa
// foi corrigida no front (v0.0.2192: `isLoteDraftCommit` apaga o lote inteiro na
// edição de rascunho; v0.0.2195: a linha nova preserva o `lote_id`).
//
// O QUE ESTE HOOK FAZ
// Depois de qualquer escrita em `lancamentos` de origem NF-e, verifica na MESMA
// NOTA se existem dois conjuntos ativos de ITENS (`qtd > 0`) com o mesmo total.
// Se existirem, grava um `console.log` com o diagnóstico completo.
//
// ELE NÃO INATIVA NADA. Essa é a decisão central: inativar item por heurística é
// risco alto — duas linhas legítimas de mesmo total existem (rateio, item
// duplicado real do fornecedor). Primeiro medimos com log por alguns dias; se os
// números confirmarem que só aparece o caso do rascunho, aí sim virá o P3b.
//
// O guard existente (`lancamentos_nfe_orfao_inativa.js`) é CEGO para este caso
// por desenho: ele só inativa linhas com `qtd <= 0` (resumo do fallback), e as
// linhas duplicadas aqui têm `qtd = 1`. Este observador cobre o buraco sem o
// risco de apagar dado de ninguém.
//
// Regras da casa respeitadas:
// - Roda em AFTER (create/update), nunca no BEFORE.
// - Corpo inteiro em try/catch: observador NUNCA derruba a gravação.
// - Só LÊ a base, nunca grava.
// - JSVM (Goja): nada top-level referenciado dentro dos callbacks.

onRecordAfterCreateSuccess((e) => {
  try {
    var rec = e.record
    if (!rec) return e.next()

    var origem = ''
    try {
      origem = String(rec.getString('origem_importacao') || '').trim()
    } catch (_) {
      origem = ''
    }
    if (origem === 'importacao-automatica-nfe') {
      var chave = ''
      try {
        chave = String(rec.getString('chave_acesso') || '').trim()
      } catch (_) {
        chave = ''
      }
      var doc = ''
      try {
        doc = String(rec.getString('documento') || '').trim()
      } catch (_) {
        doc = ''
      }

      var campo = ''
      var valor = ''
      if (chave !== '') {
        campo = 'chave_acesso'
        valor = chave
      } else if (doc !== '') {
        campo = 'documento'
        valor = doc
      }

      if (campo !== '') {
        var linhas = []
        try {
          linhas = $app.findRecordsByFilter(
            'lancamentos',
            campo + ' = {:v} && ativo = true && qtd > 0',
            '-created',
            200,
            0,
            { v: valor },
          )
        } catch (errBusca) {
          linhas = []
        }

        if (linhas && linhas.length >= 2) {
          var porDia = {}
          var totalGeral = 0
          for (var i = 0; i < linhas.length; i++) {
            var dia = ''
            var valorLn = 0
            try {
              dia = String(linhas[i].getString('created') || '').slice(0, 10)
            } catch (_) {
              dia = ''
            }
            try {
              valorLn = Number(linhas[i].get('valor') || 0)
            } catch (_) {
              valorLn = 0
            }
            totalGeral += valorLn
            if (!porDia[dia]) {
              porDia[dia] = { qtd: 0, soma: 0 }
            }
            porDia[dia].qtd = porDia[dia].qtd + 1
            porDia[dia].soma = porDia[dia].soma + valorLn
          }

          var dias = Object.keys(porDia)
          if (dias.length >= 2) {
            for (var a = 0; a < dias.length; a++) {
              for (var b = a + 1; b < dias.length; b++) {
                var A = porDia[dias[a]]
                var B = porDia[dias[b]]
                var dif = A.soma - B.soma
                if (dif < 0) dif = -dif
                if (dif <= 0.05) {
                  console.log(
                    '[nfe_conjunto_duplicado] SUSPEITA nf=' +
                      valor +
                      ' dias=' +
                      dias[a] +
                      '(' +
                      A.qtd +
                      ' linhas/R$' +
                      A.soma.toFixed(2) +
                      ') vs ' +
                      dias[b] +
                      '(' +
                      B.qtd +
                      ' linhas/R$' +
                      B.soma.toFixed(2) +
                      ') total_geral=R$' +
                      totalGeral.toFixed(2),
                  )
                  a = dias.length
                  break
                }
              }
            }
          }
        }
      }
    }
  } catch (errObs) {
    // observador nunca derruba a gravação
  }
  return e.next()
}, 'lancamentos')

onRecordAfterUpdateSuccess((e) => {
  try {
    var rec = e.record
    if (!rec) return e.next()

    var origem = ''
    try {
      origem = String(rec.getString('origem_importacao') || '').trim()
    } catch (_) {
      origem = ''
    }
    if (origem === 'importacao-automatica-nfe') {
      var chave = ''
      try {
        chave = String(rec.getString('chave_acesso') || '').trim()
      } catch (_) {
        chave = ''
      }
      var doc = ''
      try {
        doc = String(rec.getString('documento') || '').trim()
      } catch (_) {
        doc = ''
      }

      var campo = ''
      var valor = ''
      if (chave !== '') {
        campo = 'chave_acesso'
        valor = chave
      } else if (doc !== '') {
        campo = 'documento'
        valor = doc
      }

      if (campo !== '') {
        var linhas = []
        try {
          linhas = $app.findRecordsByFilter(
            'lancamentos',
            campo + ' = {:v} && ativo = true && qtd > 0',
            '-created',
            200,
            0,
            { v: valor },
          )
        } catch (errBusca2) {
          linhas = []
        }

        if (linhas && linhas.length >= 2) {
          var porDia2 = {}
          var totalGeral2 = 0
          for (var j = 0; j < linhas.length; j++) {
            var dia2 = ''
            var valorLn2 = 0
            try {
              dia2 = String(linhas[j].getString('created') || '').slice(0, 10)
            } catch (_) {
              dia2 = ''
            }
            try {
              valorLn2 = Number(linhas[j].get('valor') || 0)
            } catch (_) {
              valorLn2 = 0
            }
            totalGeral2 += valorLn2
            if (!porDia2[dia2]) {
              porDia2[dia2] = { qtd: 0, soma: 0 }
            }
            porDia2[dia2].qtd = porDia2[dia2].qtd + 1
            porDia2[dia2].soma = porDia2[dia2].soma + valorLn2
          }

          var dias2 = Object.keys(porDia2)
          if (dias2.length >= 2) {
            for (var c = 0; c < dias2.length; c++) {
              for (var d = c + 1; d < dias2.length; d++) {
                var C = porDia2[dias2[c]]
                var D = porDia2[dias2[d]]
                var dif2 = C.soma - D.soma
                if (dif2 < 0) dif2 = -dif2
                if (dif2 <= 0.05) {
                  console.log(
                    '[nfe_conjunto_duplicado] SUSPEITA nf=' +
                      valor +
                      ' dias=' +
                      dias2[c] +
                      '(' +
                      C.qtd +
                      ' linhas/R$' +
                      C.soma.toFixed(2) +
                      ') vs ' +
                      dias2[d] +
                      '(' +
                      D.qtd +
                      ' linhas/R$' +
                      D.soma.toFixed(2) +
                      ') total_geral=R$' +
                      totalGeral2.toFixed(2),
                  )
                  c = dias2.length
                  break
                }
              }
            }
          }
        }
      }
    }
  } catch (errObs2) {
    // observador nunca derruba a gravação
  }
  return e.next()
}, 'lancamentos')
