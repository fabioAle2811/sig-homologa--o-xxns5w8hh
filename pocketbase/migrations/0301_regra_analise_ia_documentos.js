/// <reference path="../pb_data/types.d.ts" />

// mig 0301 — Reino de Hades: regra da análise IA de documentos em /compromissos.
// Contexto: hook documents_analyze.js reescrito (2026-10-23) — a versão anterior
// respondia com new Response() e a JSVM devolvia 200 com corpo vazio em TODOS os
// caminhos (bug provado E2E). Regra registrada para blindar o contrato da rota.

migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Compromissos',
        titulo: 'Análise IA de documento — contrato da rota',
        regra:
          'DADO o upload de um documento (PDF, PNG ou JPG, máx. 10 MB) em /compromissos/new, QUANDO o usuário aciona "Analisar com IA", ENTÃO o frontend envia {mimeType, base64Data} ao POST /backend/v1/documents/analyze e o hook responde SEMPRE com e.json (nunca new Response, que a JSVM devolve como 200 com corpo vazio): 200 com o objeto extraído (documento_tipo, documento_numero, documento_emissor, documento_data_emissao, data_vencimento, titulo_sugerido, tipo_sugerido, descricao_sugerida) ou 4xx/5xx com {message} em PT-BR; PDF protegido por senha responde 422 com orientação para remover a proteção ou preencher manualmente; a chave da API é lida de $secrets.get(GEMINI_API_KEY_AGENDADORSKIP) com fallback $os.getenv; os campos sugeridos só preenchem o formulário quando vazios e recebem badge de IA, que some se o campo for editado manualmente.',
        status: 'Ativa',
        origem: 'v0.0.1309 (reescrita do documents_analyze.js)',
        filial: '',
      },
    ]

    for (const seed of seeds) {
      let existing = null
      try {
        existing = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
      } catch (_) {
        existing = null
      }

      if (existing) {
        existing.set('regra', seed.regra)
        existing.set('status', seed.status)
        existing.set('origem', seed.origem)
        app.save(existing)
      } else {
        const record = new Record(col, {
          modulo: seed.modulo,
          titulo: seed.titulo,
          regra: seed.regra,
          status: seed.status,
          origem: seed.origem,
          filial: seed.filial,
        })
        app.save(record)
      }
    }
  },
  (app) => {
    try {
      const record = app.findFirstRecordByFilter(
        'regras_negocio',
        'modulo = "Compromissos" && titulo = "Análise IA de documento — contrato da rota"',
        {},
      )
      if (record) {
        app.delete(record)
      }
    } catch (_) {}
  },
)
