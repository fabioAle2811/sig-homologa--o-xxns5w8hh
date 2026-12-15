/**
 * Serviço da tela /faturas — agregação client-side de lançamentos por fatura.
 *
 * Cenário 1 (decisão do Fábio, 31/10/2026): a fatura é uma LENTE sobre /lancamentos.
 * Nada se duplica: os lançamentos nascem uma vez só (criação exclusiva em
 * /lancamentos + hooks server-side) e esta tela os agrupa por
 * conta_pagamento (o cartão) × competência do vencimento.
 *
 * Zero migração, zero coleção nova.
 *
 * PERFORMANCE (13/12/2026): a tela levava ~10s. Causa medida nos logs: cada
 * carga trazia a coleção de lançamentos inteira (7.686 registros, em páginas de
 * 1000) com QUATRO relações expandidas por linha — das quais a tela lê duas.
 * Correção: `expand: 'conta,favorecido'`.
 *
 * NÃO recortar o período nesta função: o hero "Falta pagar" soma as faturas de
 * TODOS os meses (é o saldo devedor real). Filtrar o fetch por 3 meses esconderia
 * parcela antiga em aberto — trocaria lentidão por dívida invisível. O recorte
 * certo é um endpoint de agregação server-side, que devolve o total já calculado
 * sem trafegar as linhas.
 */
import pb from '@/lib/pocketbase/client'
import type { Lancamento } from '@/types/lancamentos'

export interface ContaCartao {
  id: string
  nome: string
  tipo: string
  dia_vencimento?: number | null
  dia_fechamento?: number | null
  limite?: number | null
}

export interface FaturaCompetencia {
  /** chave estável: ${contaId}|${competencia} (competencia = YYYY-MM) */
  key: string
  contaId: string
  contaNome: string
  dia_vencimento: number | null
  dia_fechamento: number | null
  /** YYYY-MM */
  competencia: string
  /** vencimento teórico da fatura (dia_vencimento da conta na competência) */
  vencimentoIso: string | null
  total: number
  totalLiquidado: number
  saldoAberto: number
  qtdItens: number
  qtdAbertos: number
  estado: FaturaEstado
  /** id do par de transferência que pagou a fatura, quando pago */
  transferenciaId: string | null
  /** data da transferência de pagamento, quando pago */
  dataPagamento: string | null
}

export type FaturaEstado = 'Aberta' | 'Fechada' | 'Parcial' | 'Paga'

export interface FaturasFiltro {
  /** ID da conta de cartão; vazio = todos os cartões */
  contaCartaoId?: string
  /** YYYY-MM; vazio = todas as competências */
  competencia?: string
  /** estado desejado; vazio = todos */
  estado?: FaturaEstado
}

const COMPETENCIA_RE = /^\d{4}-\d{2}$/

/** Extrai YYYY-MM de uma data ISO (YYYY-MM-DD…). */
export function competenciaDeData(iso: string | null | undefined): string {
  const s = (iso || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''
  return s.slice(0, 7)
}

/** Último dia do mês YYYY-MM, como YYYY-MM-DD. */
function ultimoDia(competencia: string): string {
  const [y, m] = competencia.split('-').map((p) => parseInt(p, 10))
  const d = new Date(y, m, 0).getDate()
  return `${competencia}-${String(d).padStart(2, '0')}`
}

/**
 * Lista as contas de cartão de crédito ativas (as "colunas" da tela).
 */
export async function fetchContasCartao(): Promise<ContaCartao[]> {
  const records = await pb.collection('contas_pagamento').getFullList({
    filter: "tipo = 'Cartao Credito' && ativo = true",
    sort: 'nome',
    requestKey: null,
  })
  return records.map((r) => ({
    id: r.id,
    nome: String(r.nome || ''),
    tipo: String(r.tipo || ''),
    dia_vencimento: typeof r.dia_vencimento === 'number' ? r.dia_vencimento : null,
    dia_fechamento: typeof r.dia_fechamento === 'number' ? r.dia_fechamento : null,
    limite: typeof r.limite === 'number' ? r.limite : null,
  }))
}

/**
 * Puxa os lançamentos de cartão (a matéria-prima da lente).
 * Filtros server-side que já existem no serviço de lançamentos.
 */
export async function fetchLancamentosFaturas(contaCartaoId?: string): Promise<Lancamento[]> {
  // transferencia_id = "" exclui os pares de transferência (débito/crédito do
  // pagamento da fatura) — eles NÃO são despesas da fatura (refinamento 01/11).
  const clauses: string[] = ['conta_pagamento != ""', 'transferencia_id = ""']
  if (contaCartaoId) {
    clauses.push(`conta_pagamento = "${contaCartaoId.replace(/"/g, '\\"')}"`)
  }
  const records = await pb.collection('lancamentos').getFullList({
    filter: clauses.join(' && '),
    sort: '-vencimento,-data,-created',
    // Só conta e favorecido são LIDOS pela tela (rubricaNome / favorecidoNome).
    // conta_pagamento e conta_liquidacao vinham expandidas e eram descartadas:
    // duas relações a menos por linha, sem mudar um único número.
    expand: 'conta,favorecido',
    requestKey: null,
  })
  return records as unknown as Lancamento[]
}

/**
 * Agrega os lançamentos em faturas por cartão × competência do vencimento.
 * Estado derivado — nada é digitado aqui.
 */
export function agregarFaturas(
  lancamentos: Lancamento[],
  contas: ContaCartao[],
  filtro?: FaturasFiltro,
): FaturaCompetencia[] {
  const contasById = new Map(contas.map((c) => [c.id, c]))
  const grupos = new Map<
    string,
    {
      contaId: string
      competencia: string
      total: number
      totalLiquidado: number
      qtdItens: number
      qtdAbertos: number
      transferenciaIds: Set<string>
      dataPagamento: string | null
    }
  >()

  for (const l of lancamentos) {
    const rawContaPag = typeof l.conta_pagamento === 'string' ? l.conta_pagamento : ''
    if (!rawContaPag) continue
    const conta = contasById.get(rawContaPag)
    if (!conta) continue // só contas de cartão entram na lente

    const venc = (l.vencimento || l.data || '').slice(0, 10)
    const comp = competenciaDeData(venc)
    if (!comp) continue

    if (filtro?.contaCartaoId && filtro.contaCartaoId !== rawContaPag) continue
    if (filtro?.competencia && filtro.competencia !== comp) continue

    const key = `${rawContaPag}|${comp}`
    let g = grupos.get(key)
    if (!g) {
      g = {
        contaId: rawContaPag,
        competencia: comp,
        total: 0,
        totalLiquidado: 0,
        qtdItens: 0,
        qtdAbertos: 0,
        transferenciaIds: new Set(),
        dataPagamento: null,
      }
      grupos.set(key, g)
    }

    const valor = Math.abs(Number(l.valor || 0)) || 0
    g.total += valor
    g.qtdItens += 1
    if (l.liquidado) {
      g.totalLiquidado += valor
      // par de transferência que pagou (o crédito na conta cartão carrega transferencia_id)
      const tid = String((l as unknown as Record<string, unknown>).transferencia_id || '').trim()
      if (tid) g.transferenciaIds.add(tid)
      const dl = String((l as unknown as Record<string, unknown>).data_liquidacao || '').slice(
        0,
        10,
      )
      if (dl && (!g.dataPagamento || dl > g.dataPagamento)) g.dataPagamento = dl
    } else {
      g.qtdAbertos += 1
    }
  }

  const hoje = new Date().toISOString().slice(0, 10)
  const result: FaturaCompetencia[] = []
  for (const [, g] of grupos) {
    const conta = contasById.get(g.contaId)
    const saldoAberto = Math.round((g.total - g.totalLiquidado) * 100) / 100

    let estado: FaturaEstado
    if (g.qtdAbertos === 0 && g.qtdItens > 0) {
      estado = 'Paga'
    } else if (g.totalLiquidado > 0 && g.qtdAbertos > 0) {
      estado = 'Parcial'
    } else {
      const fechamento = conta?.dia_fechamento
      const diaCorte = fechamento && fechamento > 0 ? ultimoDia(g.competencia).slice(8, 10) : ''
      // Fechada: competência já passou do fechamento e nada foi pago
      const fimCompetencia = ultimoDia(g.competencia)
      estado = diaCorte && fimCompetencia < hoje ? 'Fechada' : 'Aberta'
    }

    // vencimento teórico: dia_vencimento da conta dentro da competência (clamp)
    let vencimentoIso: string | null = null
    const dv = conta?.dia_vencimento
    if (dv && dv > 0) {
      const [y, m] = g.competencia.split('-').map((p) => parseInt(p, 10))
      const maxDia = new Date(y, m, 0).getDate()
      vencimentoIso = `${g.competencia}-${String(Math.min(dv, maxDia)).padStart(2, '0')}`
    }

    result.push({
      key: `${g.contaId}|${g.competencia}`,
      contaId: g.contaId,
      contaNome: conta?.nome || g.contaId,
      dia_vencimento: conta?.dia_vencimento ?? null,
      dia_fechamento: conta?.dia_fechamento ?? null,
      competencia: g.competencia,
      vencimentoIso,
      total: Math.round(g.total * 100) / 100,
      totalLiquidado: Math.round(g.totalLiquidado * 100) / 100,
      saldoAberto,
      qtdItens: g.qtdItens,
      qtdAbertos: g.qtdAbertos,
      estado,
      transferenciaId: g.transferenciaIds.size > 0 ? Array.from(g.transferenciaIds)[0] : null,
      dataPagamento: g.dataPagamento,
    })
  }

  // Filtro de estado pós-agregação
  const filtradas = filtro?.estado ? result.filter((f) => f.estado === filtro.estado) : result
  // Ordenação: competência desc, depois cartão
  filtradas.sort((a, b) =>
    a.competencia === b.competencia
      ? a.contaNome.localeCompare(b.contaNome)
      : a.competencia < b.competencia
        ? 1
        : -1,
  )
  return filtradas
}

/**
 * Lançamentos de uma fatura específica (grid de itens).
 */
export function lancamentosDaFatura(
  lancamentos: Lancamento[],
  contas: ContaCartao[],
  fatura: FaturaCompetencia,
): Lancamento[] {
  const conta = contas.find((c) => c.id === fatura.contaId)
  if (!conta) return []
  return lancamentos
    .filter((l) => {
      const rawContaPag = typeof l.conta_pagamento === 'string' ? l.conta_pagamento : ''
      if (rawContaPag !== fatura.contaId) return false
      const comp = competenciaDeData((l.vencimento || l.data || '').slice(0, 10))
      return comp === fatura.competencia
    })
    .sort((a, b) => {
      const va = (a.vencimento || a.data || '').slice(0, 10)
      const vb = (b.vencimento || b.data || '').slice(0, 10)
      if (va === vb) {
        const pa = a.parcela_atual || 0
        const pb = b.parcela_atual || 0
        return pa - pb
      }
      return va < vb ? -1 : 1
    })
}

/** Formata YYYY-MM como "out/26". */
export function competenciaLabel(comp: string): string {
  if (!COMPETENCIA_RE.test(comp)) return comp
  const meses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
  const [y, m] = comp.split('-').map((p) => parseInt(p, 10))
  return `${meses[m - 1]}/${String(y).slice(2)}`
}
