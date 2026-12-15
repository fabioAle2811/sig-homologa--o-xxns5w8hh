/// <reference path="../pb_data/types.d.ts" />
/**
 * 0434_seed_hades_timestamp_utc_so_sai_convertido
 *
 * Uma lei que nasceu de um defeito medido em 21/11/2026, e que veio completar
 * a v0.0.1652 ("Data de hoje usa America/Sao_Paulo").
 *
 * A v0.0.1652 governa o BACKEND: hook, endpoint ou cron que calcula o dia de
 * hoje subtrai 3h antes de ler componentes UTC. Ela acertou o alvo — o Mulder
 * provou, nesta data, que a base está limpa: 11.400 lançamentos com
 * `data`/`data_competencia`/`data_liquidacao` todos em `00:00:00.000Z` e
 * 40.450 vendas idem, e 172 hooks varridos sem uma única atribuição manual a
 * `created`/`updated`.
 *
 * O que a v0.0.1652 NÃO dizia é o que a TELA faz com esse UTC. E ela termina
 * com a frase que abriu a lacuna: "timestamps de autodate (created/updated)
 * permanecem em UTC e nao sao regravados". Verdade — e ninguém disse que a
 * tela precisava converter antes de exibir.
 *
 * O caso medido: Kardex, coluna REGISTRO, `src/pages/Kardex.tsx`:
 *     {m.created.slice(0, 16).replace('T', ' ')}
 * O `slice(0,16)` corta a string ANTES do `Z` — joga fora a marca de que o
 * instante é UTC — e a tela exibe `2026-11-21 21:20` para um fato gravado às
 * `18:20:44` em São Paulo. O dono viu 3 horas de diferença contra o relógio.
 *
 * O alcance medido (Scully, 21/11): 1 tela — o Kardex. As outras 6 telas que
 * mostram hora já passavam por `new Date`/`Intl`. Mas 49 das 11.863 linhas
 * (0,4%) caem entre 00:00 e 02:59 UTC, e nelas o defeito não é a hora: é a
 * DATA, que aparece como o dia anterior.
 *
 * A segunda metade da lei é o que evita o erro seguinte: quem ler "converter
 * sempre" vai passar a converter campo `date` (date-only) e aí a data de
 * negócio salta um dia para trás. `data`, `data_competencia`, `data_liquidacao`
 * são gravados à meia-noite UTC de propósito.
 *
 * Idempotente: busca por modulo+titulo; se existe, NÃO toca.
 * Down: remove exatamente o que o up criou (por modulo+titulo).
 */
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('regras_negocio')

    const seeds = [
      {
        modulo: 'Integridade',
        titulo: 'Timestamp UTC só chega à tela convertido para America/Sao_Paulo',
        regra:
          "DADO um campo com HORA vindo do PocketBase (`created`, `updated`, `data_recebimento` — sempre em UTC, com `Z`), QUANDO a tela for exibir, ENTÃO converter para America/Sao_Paulo usando `formatarDataHora` / `formatarDataHoraComSegundos` de `src/lib/data-hora.ts`, NUNCA `slice()` na string ISO: o corte descarta o `Z`, que é a única marca de UTC, e a tela passa a mostrar 3 horas a mais — e, entre 00:00 e 02:59 UTC, a DATA do dia anterior. E DADO um campo DATE-ONLY (`data`, `data_competencia`, `data_liquidacao`, `data_movimento`, gravados em `00:00:00.000Z`), QUANDO exibir, ENTÃO usar `formatarDataSemHora` (ou `slice(0,10)`), que fatia sem converter — esse meia-noite é intencional e representa o dia certo; converter com `formatarDataHora` devolveria o dia anterior às 21h. E DADO um componente que formata data por conta própria (`Intl.DateTimeFormat`, `toLocaleDateString`), ENTÃO declarar `timeZone: 'America/Sao_Paulo'` explicitamente: sem ele o fuso é o do navegador de quem olha, e o mesmo registro muda de valor conforme o computador. Caso medido em 21/11/2026: Kardex coluna REGISTRO exibia `2026-11-21 21:20` para o `created` `2026-11-21 21:20:44.172Z`, que em São Paulo é `18:20`; 49 das 11.863 movimentações (0,4%) mostravam a data errada. Origem: v0.0.2190.",
        status: 'Ativa',
        origem: 'v0.0.2190',
        filial: '',
      },
      {
        modulo: 'Integridade',
        titulo: 'Formatação de data e hora só pelo helper src/lib/data-hora.ts',
        regra:
          "DADO que uma tela precisa exibir data, hora ou as duas, QUANDO escrever a formatação, ENTÃO importar de `src/lib/data-hora.ts` (`formatarData`, `formatarDataHora`, `formatarDataHoraComSegundos`, `formatarDataSemHora`, `formatarDataISO`, `hojeISO`) em vez de criar uma conversão local. Motivo medido em 21/11/2026: existiam 5 implementações privadas do mesmo `dd/mm/aaaa hh:mm` espalhadas pelo `src/`, e o Kardex — a única tela que não fez nenhuma — ficou exibindo UTC cru. Enquanto cada tela formata do seu jeito, o padrão não tem onde morar e o defeito volta pela tela que ninguém lembrou de corrigir. O helper fixa `timeZone: 'America/Sao_Paulo'` num lugar só; corrigir o fuso passa a ser uma edição, não uma varredura.",
        status: 'Ativa',
        origem: 'v0.0.2190',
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
      if (!existing) {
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
    const seeds = [
      {
        modulo: 'Integridade',
        titulo: 'Timestamp UTC só chega à tela convertido para America/Sao_Paulo',
      },
      {
        modulo: 'Integridade',
        titulo: 'Formatação de data e hora só pelo helper src/lib/data-hora.ts',
      },
    ]
    for (const seed of seeds) {
      try {
        const record = app.findFirstRecordByFilter(
          'regras_negocio',
          'modulo = {:modulo} && titulo = {:titulo}',
          { modulo: seed.modulo, titulo: seed.titulo },
        )
        if (record) app.delete(record)
      } catch (_) {
        /* já não existe */
      }
    }
  },
)
