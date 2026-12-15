// lib/exportarDreAnalitico.ts
//
// Monta o XLSX do analítico da DRE. Duas abas:
//   "Linhas"  — uma linha por lançamento, com a coluna Entra na DRE? (SIM/NÃO)
//   "Resumo"  — a árvore da DRE e a conferência (Σ das linhas SIM = resultado)
//
// Regra do arquivo: quem abre o Excel tem de conseguir CONFERIR, não só ler.
// Por isso o Resumo traz a soma das linhas marcadas SIM ao lado de cada raiz —
// se um dia divergir, a divergência aparece no próprio arquivo.

import * as XLSX from 'xlsx'
import type { DreAnaliticoResponse, LinhaDreAnalitico } from '@/services/dreAnalitico'

function dataBR(iso: string): string {
  const s = String(iso || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const [a, m, d] = s.split('-')
  return `${d}/${m}/${a}`
}

function montarLinhas(resp: DreAnaliticoResponse): Record<string, string | number>[] {
  return resp.linhas.map((l: LinhaDreAnalitico) => ({
    Competência: dataBR(l.competencia),
    Vencimento: dataBR(l.vencimento),
    Filial: l.filial,
    'Raiz DRE': l.raiz_dre,
    'Entra na DRE?': l.entra_na_dre,
    Grupo: l.grupo,
    Código: l.codigo,
    Conta: l.conta,
    Nível: l.nivel,
    Tipo: l.tipo === 'Credito' ? 'Crédito' : l.tipo === 'Debito' ? 'Débito' : l.tipo,
    Valor: l.valor,
    Descrição: l.descricao,
    Documento: l.documento,
    Favorecido: l.favorecido,
    Origem: l.origem,
    Lote: l.lote,
    Liquidado: l.liquidado,
    Validado: l.validado,
    ID: l.id,
  }))
}

/** Soma das linhas que entram na DRE, agrupada pela raiz. */
function somasPorRaiz(resp: DreAnaliticoResponse): Record<string, number> {
  const out: Record<string, number> = {}
  for (const l of resp.linhas) {
    if (l.entra_na_dre !== 'SIM') continue
    const k = l.raiz_dre
    out[k] = (out[k] || 0) + Number(l.valor || 0)
  }
  return out
}

export function exportarDreAnalitico(resp: DreAnaliticoResponse): void {
  const wb = XLSX.utils.book_new()

  // ---------- Aba 1: Linhas ----------
  const linhas = montarLinhas(resp)
  const wsLinhas = XLSX.utils.json_to_sheet(linhas, {
    header: [
      'Competência',
      'Vencimento',
      'Filial',
      'Raiz DRE',
      'Entra na DRE?',
      'Grupo',
      'Código',
      'Conta',
      'Nível',
      'Tipo',
      'Valor',
      'Descrição',
      'Documento',
      'Favorecido',
      'Origem',
      'Lote',
      'Liquidado',
      'Validado',
      'ID',
    ],
  })

  // Larguras (o Excel respeita; sem isso o arquivo abre com tudo espremido)
  wsLinhas['!cols'] = [
    { wch: 12 },
    { wch: 12 },
    { wch: 18 },
    { wch: 32 },
    { wch: 13 },
    { wch: 16 },
    { wch: 11 },
    { wch: 38 },
    { wch: 7 },
    { wch: 9 },
    { wch: 14 },
    { wch: 44 },
    { wch: 16 },
    { wch: 30 },
    { wch: 24 },
    { wch: 34 },
    { wch: 10 },
    { wch: 9 },
    { wch: 22 },
  ]
  // Valor como número de verdade (não texto) para o Excel somar
  const range = XLSX.utils.decode_range(wsLinhas['!ref'] || 'A1')
  for (let r = range.s.r + 1; r <= range.e.r; r++) {
    const cell = wsLinhas[XLSX.utils.encode_cell({ r, c: 10 })]
    if (cell) cell.z = '#,##0.00'
  }
  XLSX.utils.book_append_sheet(wb, wsLinhas, 'Linhas')

  // ---------- Aba 2: Resumo + conferência ----------
  const somaRaiz = somasPorRaiz(resp)
  const linha = (rotulo: string, a: string | number, b: string | number) => ({
    Item: rotulo,
    DRE: a,
    'Soma das linhas (aba Linhas)': b,
  })

  const conf: Record<string, string | number>[] = []
  conf.push({
    Item: 'PERÍODO',
    DRE: `${dataBR(resp.periodo.de)} a ${dataBR(resp.periodo.ate)} (${resp.periodo.regime})`,
    'Soma das linhas (aba Linhas)': '',
  })
  conf.push({
    Item: 'FILIAL',
    DRE: resp.filial,
    'Soma das linhas (aba Linhas)': '',
  })
  conf.push(linha('', '', ''))
  conf.push(linha('Linhas exportadas', resp.total_linhas, ''))
  conf.push(linha('Linhas que entram na DRE', resp.linhas_na_dre, ''))
  conf.push(linha('Linhas fora da DRE', resp.linhas_fora, ''))
  conf.push(linha('', '', ''))

  for (const r of resp.resumo) {
    const raizLimpa = r.raiz.replace('(-) ', '').replace('(+) ', '').replace('= ', '').trim()
    const soma =
      somaRaiz[raizLimpa] !== undefined
        ? Math.round(somaRaiz[raizLimpa] * 100) / 100
        : r.raiz.startsWith('=') || r.raiz.startsWith('(memória)')
          ? ''
          : 0
    conf.push(linha(r.raiz, r.valor, soma))
  }

  const wsResumo = XLSX.utils.json_to_sheet(conf, {
    header: ['Item', 'DRE', 'Soma das linhas (aba Linhas)'],
  })
  wsResumo['!cols'] = [{ wch: 34 }, { wch: 24 }, { wch: 28 }]
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo')

  // ---------- nome do arquivo ----------
  const de = String(resp.periodo.de).slice(0, 7)
  const ate = String(resp.periodo.ate).slice(0, 7)
  const filialSlug = String(resp.filial || 'todas')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .toLowerCase()
    .replace(/^-|-$/g, '')
  const periodo = de === ate ? de : `${de}_a_${ate}`
  const nome = `DRE-analitico_${periodo}_${filialSlug}.xlsx`

  XLSX.writeFile(wb, nome)
}
