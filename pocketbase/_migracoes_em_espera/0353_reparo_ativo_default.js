/// <reference path="../pb_data/types.d.ts" />

/**
 * Migration 0353:
 * Reparo único e idempotente da flag `ativo` em coleções-base cobertas.
 *
 * Contexto:
 * Registros criados sem o campo `ativo` nasciam com valor vazio/NULL
 * (pois o campo é bool opcional sem default explícito no schema).
 *
 * Regras:
 * 1. Para CADA coleção coberta: busca registros onde `ativo = null || ativo = ''`
 *    e atualiza para `ativo = true`.
 * 2. NÃO toca em registros com `ativo` explicitamente true (1) nem com `ativo` explicitamente
 *    false (0) — false é desativação deliberada do usuário e deve permanecer false.
 * 3. Preserva todos os demais campos e valores intactos.
 * 4. Idempotente: executar de novo é no-op (encontra 0 registros).
 * 5. Registra via console.log quantos registros foram atualizados POR coleção.
 * 6. Erros: try/catch com mensagens em português brasileiro, sem stack trace exposto.
 */

migrate(
  (app) => {
    const PREFIX = '[0353_reparo_ativo_default]'

    const colecoes = [
      'fornecedores',
      'plano_contas_itens',
      'skus',
      'produtos',
      'categorias',
      'subgrupos',
      'unidades_medida',
      'marcas',
      'tipos_favorecido',
      'users',
      'ambientes',
      'templates',
      'tipos_lancamento',
      'documentos_padrao',
      'modalidades_pgto',
      'ifood_fin_events',
    ]

    console.log(
      PREFIX +
        ' Iniciando reparo único da flag ativo nas ' +
        colecoes.length +
        ' coleções cobertas...',
    )

    try {
      for (let i = 0; i < colecoes.length; i++) {
        const nomeCol = colecoes[i]

        try {
          const filter = "ativo = null || ativo = ''"
          const records = app.findRecordsByFilter(nomeCol, filter, '', 10000, 0) || []
          const totalElegiveis = records.length

          if (totalElegiveis > 0) {
            for (let j = 0; j < totalElegiveis; j++) {
              const rec = records[j]
              rec.set('ativo', true)
              app.save(rec)
            }

            console.log(
              PREFIX +
                ' [' +
                nomeCol +
                '] ' +
                totalElegiveis +
                ' registro(s) atualizado(s) com sucesso para ativo = true.',
            )
          } else {
            console.log(
              PREFIX +
                ' [' +
                nomeCol +
                '] 0 registros com flag vazia encontrados. Nenhum registro alterado (idempotente/no-op).',
            )
          }
        } catch (colErr) {
          const msg = colErr && colErr.message ? colErr.message : String(colErr)
          console.error(PREFIX + ' [' + nomeCol + '] Erro ao processar coleção: ' + msg)
          throw new Error('Falha no reparo da coleção ' + nomeCol + ': ' + msg)
        }
      }

      console.log(PREFIX + ' Reparo concluído com sucesso em todas as coleções cobertas.')
    } catch (err) {
      const errMsg = err && err.message ? err.message : String(err)
      console.error(PREFIX + ' Erro durante o reparo da flag ativo: ' + errMsg)
      throw new Error('Erro ao executar o reparo da flag ativo: ' + errMsg)
    }
  },
  (_app) => {
    // Migration de reparo de dados idempotente; rollback no-op não destrutivo.
    console.log('[0353_reparo_ativo_default] Rollback executado (no-op).')
  },
)
