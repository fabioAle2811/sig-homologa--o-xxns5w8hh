/**
 * Formatação de data e hora do SIGGSD.
 *
 * REGRA DA CASA (Hades, módulo Integridade): o PocketBase grava timestamp em
 * UTC, sempre com o `Z` no fim. A tela de São Paulo precisa converter — e a
 * conversão é SEMPRE por aqui, nunca por `slice()` na string.
 *
 * Por que um helper e não `slice()`:
 *   `created.slice(0, 16)` descarta justamente o `Z`, que é a única marca de
 *   que o instante está em UTC. Sobra `2026-11-21 21:20` e a tela exibe 21:20
 *   para um fato que aconteceu às 18:20 em Brasília — 3 horas à frente, e em
 *   49 dos 11.863 registros de estoque a DATA também muda (00:00–02:59 UTC cai
 *   no dia anterior em São Paulo). Não é só feiúra: é registro não auditável.
 *
 * Por que `timeZone` fixo e não o fuso do navegador:
 *   `toLocaleString()` sem `timeZone` usa o fuso de quem está olhando. Um
 *   notebook com fuso errado — ou um acesso de fora do país — mudaria o valor
 *   do mesmo registro. O fuso da operação é São Paulo; o dado é o mesmo para
 *   todo mundo.
 *
 * Por que `formatToParts` e não `format`:
 *   O `pt-BR` do `Intl` separa data e hora com VÍRGULA por padrão
 *   (`11/11/2026, 07:00`). O dono padronizou sem vírgula em 21/11/2026
 *   ("sim, sem vírgula, vamos padronizar dessa forma"). Montar a string a
 *   partir das partes dá controle do separador sem depender do que o locale
 *   resolve fazer — e sem `replace(',', '')`, que quebraria no dia em que um
 *   número de 4 dígitos trouxesse vírgula de milhar.
 *
 * O que NÃO converter: campo `date` (date-only). `data`, `data_competencia`,
 * `data_liquidacao`, `data_movimento` são gravados à meia-noite UTC
 * (`2026-11-18 00:00:00.000Z`) justamente para o dia não deslocar. Converter
 * esses com `formatarDataHora` devolveria o dia ANTERIOR às 21h — por isso
 * existe `formatarDataSemHora`, que fatia os 10 primeiros caracteres.
 */

const TZ = 'America/Sao_Paulo'

/** Aceita o que o PocketBase devolve (`2026-11-21 21:20:44.172Z`), ISO com `T`,
 *  ou um Date. Devolve null para vazio/lixo — quem chama decide o que exibir. */
function toDate(valor: string | Date | null | undefined): Date | null {
  if (!valor) return null
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor
  const s = String(valor).trim()
  if (!s) return null
  // PocketBase usa ESPAÇO no lugar do T. Sem esta troca, `new Date()` devolve
  // Invalid Date em alguns motores (e o Safari é o mais sensível).
  const normalizado = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) ? s.replace(' ', 'T') : s
  const d = new Date(normalizado)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Peças já no fuso de São Paulo. `hora24` evita o "24:00" que o `pt-BR` usa à
 *  meia-noite em algumas versões do ICU — o dono quer 00:00. */
function partes(valor: string | Date | null | undefined, comSegundos: boolean) {
  const d = toDate(valor)
  if (!d) return null
  const fmt = new Intl.DateTimeFormat('pt-BR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    ...(comSegundos ? { second: '2-digit' } : {}),
    hourCycle: 'h23',
  })
  const p: Record<string, string> = {}
  for (const parte of fmt.formatToParts(d)) p[parte.type] = parte.value
  return {
    dia: p.day || '',
    mes: p.month || '',
    ano: p.year || '',
    hora: p.hour || '',
    minuto: p.minute || '',
    segundo: p.second || '',
  }
}

/** `21/11/2026 18:20` — data e hora, sem vírgula, no fuso de São Paulo. */
export function formatarDataHora(valor: string | Date | null | undefined): string {
  const p = partes(valor, false)
  if (!p) return ''
  return `${p.dia}/${p.mes}/${p.ano} ${p.hora}:${p.minuto}`
}

/** `21/11/2026 18:20:44` — para log de auditoria, onde o segundo desempata duas
 *  movimentações do mesmo minuto (coluna REGISTRO do Kardex). */
export function formatarDataHoraComSegundos(valor: string | Date | null | undefined): string {
  const p = partes(valor, true)
  if (!p) return ''
  return `${p.dia}/${p.mes}/${p.ano} ${p.hora}:${p.minuto}:${p.segundo}`
}

/** `21/11/2026` — só o dia, de um TIMESTAMP (converte o fuso). */
export function formatarData(valor: string | Date | null | undefined): string {
  const p = partes(valor, false)
  if (!p) return ''
  return `${p.dia}/${p.mes}/${p.ano}`
}

/** `2026-11-21` — formato de `input type="date"` e de comparação de janela. */
export function formatarDataISO(valor: string | Date | null | undefined): string {
  const p = partes(valor, false)
  if (!p) return ''
  return `${p.ano}-${p.mes}-${p.dia}`
}

/**
 * Campo DATE-ONLY do PocketBase (`2026-11-18 00:00:00.000Z`).
 * Fatia os 10 primeiros caracteres SEM converter: a meia-noite UTC é
 * intencional e representa o dia 18, não o 17 às 21h.
 */
export function formatarDataSemHora(valor: string | null | undefined): string {
  const s = String(valor || '').trim()
  if (s.length < 10) return ''
  const [ano, mes, dia] = s.slice(0, 10).split('-')
  if (!ano || !mes || !dia) return ''
  return `${dia}/${mes}/${ano}`
}

/** `AAAA-MM-DD` do dia de HOJE em São Paulo (não o de UTC). */
export function hojeISO(): string {
  return formatarDataISO(new Date())
}

/** Hora sozinha: `18:20`. Para coluna que já tem a data ao lado. */
export function formatarHora(valor: string | Date | null | undefined): string {
  const p = partes(valor, false)
  if (!p) return ''
  return `${p.hora}:${p.minuto}`
}
