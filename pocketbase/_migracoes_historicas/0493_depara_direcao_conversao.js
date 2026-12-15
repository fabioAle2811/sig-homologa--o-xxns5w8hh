// pocketbase/migrations/0493_depara_direcao_conversao.js
//
// =============================================================================
// DIREÇÃO DA CONVERSÃO NO DE-PARA (Fábio, 12/12/2026)
//
// Base: prática de mercado apurada em Conta Azul, TotalERP, ABC71, Senior e NEX.
//
// O QUE ESTAVA ERRADO
// O de-para guardava só `fator_conversao` (um número). Um fator `12` produz duas
// contas opostas:
//   1 CX x 12 = 12 UN     (fornecedor vende caixa, estoque em unidade)
//   12 UN / 12 = 1 CX     (fornecedor vende unidade, estoque em caixa)
// Sem a direção, o sistema tem que ADIVINHAR qual das duas — e adivinha errado
// toda vez que o fornecedor vende em unidade e o estoque é em caixa.
//
// ABC71 e Senior resolveram guardando a operação junto do número
// ("Multiplica pelo Valor" / "Divide pelo Valor"). É o que se faz aqui.
//
// A REGRA
//   fator    -> SEMPRE >= 1 (normalizado; 12 em vez de 0,0833)
//   direcao  -> 'multiplicar' | 'dividir'  (carrega a inversão)
// Assim o número na tela é legível e a inversão fica explícita em vez de virar
// dízima periódica no banco.
//
// CAMPOS ADICIONADOS
//   unidade_estoque   — unidade de DESTINO (UN, KG, CX). Sem ela o fator não
//                       tem significado: 12 o quê para quê?
//   direcao           — a operação, conforme acima.
//   fator_origem      — 'nota' (sugerido pela NF-e), 'manual' (digitado) ou
//                       'importado' (carga). Auditoria: de onde veio o número.
//   vigencia_inicio   — desde quando vale.
//   vigencia_fim      — até quando vale. Embalagem muda; não se sobrescreve o
//                       histórico, encerra-se a vigência e cria-se outra linha.
//   divergencia_xml   — último fator visto na nota. Serve para ALERTAR quando o
//                       cadastro e a nota discordam.
//   revisar           — marca os registros herdados que precisam de conferência
//                       humana antes de converter qualquer coisa.
//
// BACKFILL — NÃO ADIVINHA
// Os registros existentes recebem direcao='multiplicar' (que é exatamente o
// comportamento legado: o código só multiplicava) e fator_origem='manual'.
// Quem tem fator diferente de 1 é marcado com revisar=true, porque pode ser
// justamente o caso invertido que nunca funcionou.
//
// NUNCA inverter um fator existente na migração: um fator 0,2 legado
// reinterpretado como "divide por 5" mudaria o estoque de notas já fechadas.
// =============================================================================

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('depara_itens')
    if (!col) {
      throw new Error('Coleção depara_itens não encontrada — abortando sem alterar nada.')
    }

    // --- Campos novos ---------------------------------------------------------

    if (!col.fields.getByName('unidade_estoque')) {
      col.fields.add(
        new TextField({
          name: 'unidade_estoque',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('direcao')) {
      col.fields.add(
        new SelectField({
          name: 'direcao',
          required: false,
          maxSelect: 1,
          values: ['multiplicar', 'dividir'],
        }),
      )
    }

    if (!col.fields.getByName('fator_origem')) {
      col.fields.add(
        new SelectField({
          name: 'fator_origem',
          required: false,
          maxSelect: 1,
          values: ['nota', 'manual', 'importado'],
        }),
      )
    }

    if (!col.fields.getByName('vigencia_inicio')) {
      col.fields.add(
        new DateField({
          name: 'vigencia_inicio',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('vigencia_fim')) {
      col.fields.add(
        new DateField({
          name: 'vigencia_fim',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('divergencia_xml')) {
      col.fields.add(
        new NumberField({
          name: 'divergencia_xml',
          required: false,
        }),
      )
    }

    if (!col.fields.getByName('revisar')) {
      col.fields.add(
        new BoolField({
          name: 'revisar',
          required: false,
        }),
      )
    }

    app.save(col)

    // --- Índices --------------------------------------------------------------

    // Busca do par fornecedor + código do item, que é a chave de mercado.
    // Não é UNIQUE porque um mesmo par pode ter mais de uma linha ao longo do
    // tempo (vigências diferentes); a unicidade do par ATIVO é garantida em
    // código, no save do de-para.
    try {
      app
        .db()
        .newQuery(
          'CREATE INDEX IF NOT EXISTS idx_depara_par_fornecedor_codigo ON depara_itens (fornecedor, codigo_xml)',
        )
        .execute()
    } catch (errIdx) {
      console.warn('[migration 0493] Índice do par fornecedor+codigo não criado: ' + errIdx)
    }

    try {
      app
        .db()
        .newQuery('CREATE INDEX IF NOT EXISTS idx_depara_revisar ON depara_itens (revisar)')
        .execute()
    } catch (errIdx2) {
      console.warn('[migration 0493] Índice de revisar não criado: ' + errIdx2)
    }

    // --- Backfill idempotente -------------------------------------------------

    let total = 0
    let marcadosRevisar = 0
    let comFatorDiferenteDeUm = 0

    try {
      const registros = app.findRecordsByFilter('depara_itens', '', '', 0, 0)
      total = registros.length

      for (let i = 0; i < total; i++) {
        const rec = registros[i]

        // Só preenche o que está vazio: rodar a migration duas vezes não
        // sobrescreve nada que o usuário tenha ajustado depois.
        const direcaoAtual = String(rec.getString('direcao') || '').trim()
        if (!direcaoAtual) {
          rec.set('direcao', 'multiplicar')
        }

        const origemAtual = String(rec.getString('fator_origem') || '').trim()
        if (!origemAtual) {
          rec.set('fator_origem', 'manual')
        }

        // Confere o fator herdado. Fator ausente, zero ou negativo vira 1 —
        // mesma regra que o resto do sistema já aplica.
        let fatorNum = 1
        try {
          const raw = rec.get('fator_conversao')
          const n = raw === null || raw === undefined || raw === '' ? NaN : Number(raw)
          if (!isNaN(n) && n > 0) {
            fatorNum = n
          } else {
            rec.set('fator_conversao', 1)
          }
        } catch (_) {
          rec.set('fator_conversao', 1)
        }

        // Fator fracionário herdado (< 1) é sinal de conversão invertida que
        // nunca funcionou direito. Não se mexe no número: marca para revisão.
        let precisaRevisar = false
        if (fatorNum !== 1) {
          precisaRevisar = true
          comFatorDiferenteDeUm++
        }
        if (fatorNum > 0 && fatorNum < 1) {
          precisaRevisar = true
        }

        if (precisaRevisar && !rec.get('revisar')) {
          rec.set('revisar', true)
          marcadosRevisar++
        }

        app.save(rec)
      }
    } catch (errBackfill) {
      console.warn('[migration 0493] Falha no backfill: ' + errBackfill)
    }

    console.log(
      '[migration 0493] depara_itens processados=' +
        total +
        ', com fator diferente de 1=' +
        comFatorDiferenteDeUm +
        ', marcados para revisão=' +
        marcadosRevisar,
    )
  },
  (app) => {
    // Rollback: remove só os campos novos. `fator_conversao` fica como estava —
    // nenhum dado de negócio se perde ao voltar.
    try {
      const col = app.findCollectionByNameOrId('depara_itens')
      if (col) {
        ;[
          'unidade_estoque',
          'direcao',
          'fator_origem',
          'vigencia_inicio',
          'vigencia_fim',
          'divergencia_xml',
          'revisar',
        ].forEach((nome) => {
          if (col.fields.getByName(nome)) col.fields.removeByName(nome)
        })
        app.save(col)
      }
    } catch (_) {
      // coleção já pode não existir num restore
    }
  },
)
