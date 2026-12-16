/// <reference path="../pb_data/types.d.ts" />
// 1700000202_homologacao_carga_cadastros.js — SOMENTE HOMOLOGAÇÃO (15/12/2026)
//
// Carga 1 de 3: copia de produção os CADASTROS (menos favorecidos, que vêm na carga 2),
// pela rota somente leitura GET /backend/v1/sonda/copia (chave COPIA_PRODUCAO_CHAVE).
// Grava com os MESMOS ids e SEM hooks (unsafeWithoutHooks + saveNoValidate): o banco fica
// como em produção, sem gerar movimentos de estoque, recorrências ou CMV. Registro que já
// existe é pulado (idempotente). Decisão do dono 15/12/2026.

migrate(
  (app) => {
    const COLECOES = [
      'filiais',
      'filial_cnaes',
      'naturezas',
      'sub_naturezas',
      'categorias',
      'subgrupos',
      'grupos',
      'marcas',
      'unidades_medida',
      'mogo_tabela',
      'tipos_favorecido',
      'cargos',
      'contas_pagamento',
      'formas_pgto',
      'modalidades_pgto',
      'tipo_documento_conta',
      'documentos_padrao',
      'cadastros',
      'plano_contas_itens',
      'skus',
      'produtos',
      'produto_insumos',
      'produto_precos',
      'ambientes',
      'templates',
      'template_itens',
      'parametros_reposicao',
      'regras_negocio',
      'tipos_lancamento',
      'depara_itens',
      'cardapios',
      'cardapio_secoes',
      'cardapio_itens',
      'cardapio_item_vinculos',
    ]
    const BASE = 'https://gestao-de-insumos-f9832.shrd03.internal.goskip.dev/backend/v1/sonda/copia'
    const chave = String($secrets.get('COPIA_PRODUCAO_CHAVE') || '')
    if (!chave) throw new Error('Segredo COPIA_PRODUCAO_CHAVE ausente.')
    const semHooks = app.unsafeWithoutHooks()
    const resumo = []
    for (let c = 0; c < COLECOES.length; c++) {
      const nome = COLECOES[c]
      const col = app.findCollectionByNameOrId(nome)
      let pagina = 1
      let gravados = 0
      let pulados = 0
      for (;;) {
        const res = $http.send({
          url: BASE + '?colecao=' + nome + '&limite=500&pagina=' + pagina,
          method: 'GET',
          headers: { 'X-Copia-Chave': chave },
          timeout: 60,
        })
        if (res.statusCode !== 200 || !res.json || !res.json.sucesso) {
          throw new Error(
            'Cópia de ' +
              nome +
              ' falhou: HTTP ' +
              res.statusCode +
              ' ' +
              String(res.raw).slice(0, 200),
          )
        }
        const itens = res.json.itens || []
        for (let i = 0; i < itens.length; i++) {
          const dado = itens[i]
          try {
            app.findRecordById(nome, dado.id)
            pulados++
            continue
          } catch (_) {}
          delete dado.collectionId
          delete dado.collectionName
          delete dado.expand
          const rec = new Record(col)
          rec.load(dado)
          rec.set('id', dado.id)
          semHooks.saveNoValidate(rec)
          gravados++
        }
        if (itens.length < 500) break
        pagina++
      }
      resumo.push(nome + '=' + gravados + (pulados ? '(+' + pulados + ' ja existiam)' : ''))
    }
    console.log('[1700000202] ' + resumo.join(' '))
  },
  (app) => {},
)
