// Serviço: Casos da DRE — drill-down da dedução 2101104 (Descontos e Cortesias)
// RÉGUA DO CONSOLIDADOR (vendas_consolidar.js, Fábio 06/11):
//   dedução do dia = desconto_ifood (subsídio, split) + desconto_loja (split)
//                    + linhas Desconto não-iFood cujo np NÃO tem split (guard splitNps)
//                    + cortesias
// A tela soma os CASOS e confere com o lançamento 2101104 do dia (trilha).

import pb from '@/lib/pocketbase/client'

export interface CasoDre {
  dia: string
  hora: string
  np: string
  cliente: string
  modalidade: 'Desconto' | 'Cortesia'
  origem: 'iFood' | 'Loja' | 'Sem origem'
  oQueFoi: string
  valor: number
}

export interface DiaDre {
  dia: string
  lancamento: number
  subs: number
  lojaIfood: number
  lojaCaixa: number
  cortesia: number
  casos: CasoDre[]
}

export interface MesDreAnalise {
  totalDre: number
  totalCasos: number
  contaNome: string
  dias: DiaDre[]
  diasDivergentes: number
}

interface VendaRec {
  id: string
  data: string
  hora?: string
  numero_pedido?: string
  cliente?: string
  modalidade?: string
  valor?: number
  desconto_loja?: number
  desconto_ifood?: number
  desconto_origem?: string
}

interface LancamentoRec {
  id: string
  data: string
  conta?: string
  valor?: number
  tipo?: string
}

const CONTA_CODIGO = '2101104'

async function paginar<T>(collection: string, filter: string, sort = 'id'): Promise<T[]> {
  const out: T[] = []
  let page = 1
  for (;;) {
    const res = await pb.collection(collection).getList<T>(page, 500, {
      filter,
      sort,
      requestKey: null,
    })
    out.push(...res.items)
    if (page >= res.totalPages) break
    page += 1
  }
  return out
}

function diaDe(data: string): string {
  return String(data || '').slice(0, 10)
}

function r2(v: number): number {
  return Math.round(v * 100) / 100
}

export async function fetchCasosDre(
  filialId: string,
  de: string,
  ate: string, // exclusivo
): Promise<MesDreAnalise> {
  // 1) conta pelo cadastro (nunca hardcoded — Hades Global/Cadastros)
  const contas = await paginar<{ id: string; codigo: string; nome: string }>(
    'plano_contas_itens',
    `codigo = '${CONTA_CODIGO}'`,
  )
  const contaId = contas[0]?.id || ''
  const contaNome = contas[0]?.nome || CONTA_CODIGO

  // 2) lançamentos da conta no mês (janela STRING, dia seguinte exclusivo)
  const lancs = await paginar<LancamentoRec>(
    'lancamentos',
    `conta = '${contaId}' && filial = '${filialId}' && data >= '${de}' && data < '${ate}' && ativo = true`,
    'data',
  )
  const lancPorDia = new Map<string, number>()
  for (const l of lancs) {
    const d = diaDe(l.data)
    lancPorDia.set(d, r2((lancPorDia.get(d) || 0) + Number(l.valor || 0)))
  }
  const totalDre = r2(lancs.reduce((a, l) => a + Number(l.valor || 0), 0))

  // 3) vendas do mês (todas — a régua usa Desconto/Cortesia/split)
  const vendas = await paginar<VendaRec>(
    'vendas',
    `filial = '${filialId}' && data >= '${de}' && data < '${ate}'`,
    'id',
  )

  // 4) RÉGUA — 1ª passada: nps com split (guard splitNps do consolidador)
  const splitNps = new Set<string>()
  for (const v of vendas) {
    if (Number(v.desconto_loja || 0) > 0 || Number(v.desconto_ifood || 0) > 0) {
      splitNps.add(String(v.numero_pedido || ''))
    }
  }

  // 5) 2ª passada: montar casos por dia
  const dias = new Map<string, DiaDre>()
  const getDia = (d: string): DiaDre => {
    let x = dias.get(d)
    if (!x) {
      x = {
        dia: d,
        lancamento: r2(lancPorDia.get(d) || 0),
        subs: 0,
        lojaIfood: 0,
        lojaCaixa: 0,
        cortesia: 0,
        casos: [],
      }
      dias.set(d, x)
    }
    return x
  }
  for (const l of lancs) getDia(diaDe(l.data)) // dias com lançamento entram mesmo sem caso

  for (const v of vendas) {
    const d = diaDe(v.data)
    const mod = String(v.modalidade || '')
    const val = Number(v.valor || 0)
    const np = String(v.numero_pedido || '')
    const hora = String(v.hora || '')
    const cli = String(v.cliente || '')
    const base = { dia: d, hora, np, cliente: cli }

    if (mod === 'Desconto') {
      const origemMogo = String(v.desconto_origem || '')
      if (origemMogo === 'IFood') continue // métrica do consolidador: dedução vem do split
      if (splitNps.has(np)) continue // guard splitNps — sem dupla contagem
      const dia = getDia(d)
      dia.lojaCaixa = r2(dia.lojaCaixa + val)
      dia.casos.push({
        ...base,
        modalidade: 'Desconto',
        origem: 'Loja',
        oQueFoi: 'Desconto em linha (não-iFood)',
        valor: r2(val),
      })
    } else if (mod === 'Cortesia') {
      const dia = getDia(d)
      dia.cortesia = r2(dia.cortesia + val)
      dia.casos.push({
        ...base,
        modalidade: 'Cortesia',
        origem: 'Loja',
        oQueFoi: 'Cortesia',
        valor: r2(val),
      })
    } else {
      const dl = Number(v.desconto_loja || 0)
      const di = Number(v.desconto_ifood || 0)
      const dia = getDia(d)
      if (dl > 0) {
        dia.lojaIfood = r2(dia.lojaIfood + dl)
        dia.casos.push({
          ...base,
          modalidade: 'Desconto',
          origem: 'Loja',
          oQueFoi: 'Desconto da loja no pedido iFood',
          valor: r2(dl),
        })
      }
      if (di > 0) {
        dia.subs = r2(dia.subs + di)
        dia.casos.push({
          ...base,
          modalidade: 'Desconto',
          origem: 'iFood',
          oQueFoi: 'Subsídio iFood (promoção)',
          valor: r2(di),
        })
      }
    }
  }

  // 6) trilha: Σ casos vs lançamento por dia
  const lista = [...dias.values()].sort((a, b) => a.dia.localeCompare(b.dia))
  let diasDivergentes = 0
  let totalCasos = 0
  for (const dia of lista) {
    const somaCasos = r2(dia.casos.reduce((a, c) => a + c.valor, 0))
    totalCasos = r2(totalCasos + somaCasos)
    if (Math.abs(somaCasos - dia.lancamento) >= 0.005) diasDivergentes += 1
  }

  return { totalDre, totalCasos, contaNome, dias: lista, diasDivergentes }
}
