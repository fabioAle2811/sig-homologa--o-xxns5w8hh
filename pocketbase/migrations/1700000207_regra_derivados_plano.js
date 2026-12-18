/// <reference path="../pb_data/types.d.ts" />

// 1700000207_regra_derivados_plano.js — ESPELHO NA HOMOLOGAÇÃO da 1733000061 da produção
//
// CATEGORIA E GRUPO VÊM DO PLANO — decisão do dono, 18/12/2026.
//
// Desde 08/12 as fichas de Produto e Insumo mostram a conta N3 do Plano e não gravam
// mais `produtos.categoria` / `skus.grupo`. As colunas ficaram sem quem as preenchesse:
// cadastro novo aparecia vazio na grade e na contagem, e a grade de Insumos ainda
// deixava digitar grupo livre. A partir de agora:
//   - hook derivado_do_plano.js espelha o texto da N3 no create/update e propaga o
//     renome de uma N3 aos cadastros ligados a ela;
//   - rota POST /backend/v1/plano/derivados-backfill acerta o que já está gravado;
//   - a grade de Insumos mostra o grupo só para leitura e usa o cadastro de
//     sub-naturezas filtrado pela natureza do item.
// Esta migração só registra a regra no Hades (CERBERO RULES SYNC). Não mexe em dado
// nem em esquema; idempotente; roda em banco vazio. Down inativa a regra.

migrate(
  (app) => {
    const regras = app.findCollectionByNameOrId('regras_negocio')
    const T = 'Categoria e grupo vêm do Plano de Contas'
    let rec = null
    try {
      rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Cadastros',
        t: T,
      })
    } catch (_) {
      rec = new Record(regras)
      rec.set('modulo', 'Cadastros')
      rec.set('titulo', T)
      rec.set('filial', '')
    }
    rec.set(
      'regra',
      'DADO um produto ou insumo com conta no Plano (plano_conta_pai), QUANDO ele é criado ou alterado, ' +
        'ENTÃO o texto de categoria (produtos.categoria) e de grupo (skus.grupo, com skus.cod_grupo) é o NOME e o CÓDIGO da conta N3 do Plano ' +
        '(a própria conta, se for N3; a conta-pai, se for N4). Ninguém digita esses textos: grade, ficha, importação e edição em massa não os escolhem. ' +
        'QUANDO uma conta N3 (ou N4) do Plano é renomeada ou re-pendurada, ENTÃO os produtos e insumos ligados a ela recebem o novo texto. ' +
        'Sem conta no Plano, o texto fica como está (nada é inventado). ' +
        'Sub-natureza: a escolha vem do cadastro sub_naturezas, filtrado pela natureza do item, em todas as telas (ficha, célula da grade, filtro e edição em massa); ' +
        'a edição em massa recusa aplicar sub-natureza a item de outra natureza. ' +
        'Cadastros gravados antes de 18/12/2026 são acertados pela rota POST /backend/v1/plano/derivados-backfill (simulação por padrão, exec=1 grava).',
    )
    rec.set('status', 'Ativa')
    rec.set(
      'origem',
      'decisão do dono 18/12/2026 — grades de Produtos e Insumos alinhadas aos cadastros (categoria/grupo espelho do Plano; sub-natureza pelo cadastro)',
    )
    app.save(rec)
  },
  (app) => {
    try {
      const rec = app.findFirstRecordByFilter('regras_negocio', 'modulo = {:m} && titulo = {:t}', {
        m: 'Cadastros',
        t: 'Categoria e grupo vêm do Plano de Contas',
      })
      rec.set('status', 'Inativa')
      app.save(rec)
    } catch (_) {}
  },
)
