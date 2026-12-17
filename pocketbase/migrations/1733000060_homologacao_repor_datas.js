/// <reference path="../pb_data/types.d.ts" />
// 1733000060_homologacao_repor_datas.js — SOMENTE HOMOLOGAÇÃO (17/12/2026)
//
// CONSERTA O DEFEITO DA CARGA: `created` e `updated` dos registros COPIADOS de produção
// ficaram vazios (1.990 de 2.034 lançamentos; todas as coleções de cadastro).
//
// CAUSA RAIZ (lida no código-fonte do PocketBase, core/field_autodate.go):
//   func (f *AutodateField) FindSetter(key string) SetterFunc {
//     case f.Name: return noopSetter   // "disallow updating the value with record.Set()"
//   }
// O campo autodate DESCARTA `record.set('created', ...)`. As cargas usavam `rec.load(dado)`,
// que por dentro chama Set -> o valor foi jogado fora em SILENCIO, sem erro nenhum.
// O proprio codigo aponta a saida: "manually set with SetRaw". Este arquivo vai pela via
// direta em SQL, que o projeto ja usa (contagens_delete.js, discard_erros.js) e que nao
// passa pelo setter nenhum: AutodateField nao implementa DriverValue, entao a coluna
// recebe o valor cru.
//
// FONTE DAS DATAS: rota somente leitura GET /backend/v1/sonda/copia (mesmos ids;
// publicExport() inclui created/updated porque sao campos da colecao, nao sao hidden).
//
// REGRAS
//  1. WHERE id = {:id} AND created = '' — a propria condicao garante: nao cria, nao apaga,
//     nao sobrescreve data existente e nao mexe em registro que nao exista aqui.
//     IDEMPOTENTE POR CONSTRUCAO: rodar 2x nao muda nada.
//  2. Nada de hooks: e SQL puro, nao dispara movimento de estoque, recorrencia nem CMV.
//  3. Em producao nao faz nada (la nenhum registro esta sem data) e sai limpa, sem segredo.
//  4. Se houver trabalho e a chave da sonda faltar, ABORTA antes do primeiro UPDATE.
//  5. Ao final, MEDE: quantos ficaram com data em cada colecao.

migrate(
  (app) => {
    const BASE = 'https://gestao-de-insumos-f9832.shrd03.internal.goskip.dev/backend/v1/sonda/copia'

    // As mesmas colecoes das cargas 0202/0203.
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
      'fornecedores',
      'conferentes',
      'lancamentos',
    ]

    // ---- Ha trabalho? (em producao nao ha, e ai a migracao sai sem pedir segredo) ----
    const AMOSTRA = ['lancamentos', 'fornecedores', 'skus', 'produtos', 'plano_contas_itens']
    let haTrabalho = false
    for (let i = 0; i < AMOSTRA.length; i++) {
      try {
        if (app.findRecordsByFilter(AMOSTRA[i], "created = ''", 'id', 1, 0).length > 0) {
          haTrabalho = true
          break
        }
      } catch (_) {}
    }
    if (!haTrabalho) {
      console.log('[1733000060] nada a fazer: nenhum registro sem data nesta base.')
      return
    }

    const chave = String($secrets.get('COPIA_PRODUCAO_CHAVE') || '')
    if (!chave) {
      throw new Error(
        'Segredo COPIA_PRODUCAO_CHAVE ausente e ha registros sem data: nada foi alterado.',
      )
    }

    const db = app.db()
    const resumo = []

    for (let c = 0; c < COLECOES.length; c++) {
      const nome = COLECOES[c]
      let pagina = 1
      let corrigidos = 0
      let semDataNaOrigem = 0
      let falhas = 0

      for (;;) {
        // lancamentos foram copiados com recorte de competencia: repetir o MESMO recorte.
        let url = BASE + '?colecao=' + nome + '&limite=500&pagina=' + pagina
        if (nome === 'lancamentos') url += '&desde=2026-12-01'

        const res = $http.send({
          url: url,
          method: 'GET',
          headers: { 'X-Copia-Chave': chave },
          timeout: 60,
        })
        if (res.statusCode !== 200 || !res.json || !res.json.sucesso) {
          throw new Error(
            'Sonda recusou ' +
              nome +
              ' pagina ' +
              pagina +
              ': HTTP ' +
              res.statusCode +
              ' ' +
              String(res.raw).slice(0, 200),
          )
        }

        const itens = res.json.itens || []
        for (let i = 0; i < itens.length; i++) {
          const dado = itens[i]
          const criado = String(dado.created || '')
          const atualizado = String(dado.updated || '')
          if (!criado) {
            semDataNaOrigem++ // origem sem data: nao inventa
            continue
          }
          try {
            db.newQuery(
              'UPDATE ' +
                nome +
                " SET created = {:c}, updated = {:u} WHERE id = {:id} AND created = ''",
            )
              .bind({ c: criado, u: atualizado || criado, id: dado.id })
              .execute()
            corrigidos++
          } catch (err) {
            falhas++
            if (falhas <= 3) {
              console.log('[1733000060] falha em ' + nome + '/' + dado.id + ': ' + String(err))
            }
          }
        }

        if (itens.length < 500) break
        pagina++
      }

      if (corrigidos || semDataNaOrigem || falhas) {
        resumo.push(
          nome +
            '=' +
            corrigidos +
            (falhas ? ' [falhas:' + falhas + ']' : '') +
            (semDataNaOrigem ? ' [sem data na origem:' + semDataNaOrigem + ']' : ''),
        )
      }
    }
    console.log('[1733000060] ' + resumo.join(' '))

    // ---- PROVA FINAL: medido no banco, nao no objeto em memoria ----
    const prova = []
    let semDataTotal = 0
    for (let c = 0; c < COLECOES.length; c++) {
      const nome = COLECOES[c]
      try {
        const total = Number(app.countRecords(nome))
        let semData = 0
        let p = 1
        for (;;) {
          const lote = app.findRecordsByFilter(nome, "created = ''", 'id', 500, (p - 1) * 500)
          semData += lote.length
          if (lote.length < 500) break
          p++
        }
        semDataTotal += semData
        prova.push(nome + '=' + (total - semData) + '/' + total)
      } catch (_) {
        prova.push(nome + '=?')
      }
    }
    console.log('[1733000060] COM DATA / TOTAL -> ' + prova.join(' '))
    console.log('[1733000060] registros ainda sem data em toda a copia: ' + semDataTotal)
  },
  (app) => {},
)
