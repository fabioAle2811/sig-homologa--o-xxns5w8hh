import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'
import { fetchFiliais } from '@/services/filiais'

export type PeriodoPreset =
  | 'acumulado_30'
  | 'ultimos_7'
  | 'este_mes'
  | 'mes_passado'
  | 'personalizado'

export interface PeriodoDates {
  preset: PeriodoPreset
  dataInicio: string // YYYY-MM-DD
  dataFim: string // YYYY-MM-DD
  label: string
}

export interface F360Filters {
  preset: PeriodoPreset
  dataInicio: string
  dataFim: string
  filial: string // '' = Todas
}

export interface PontoSerieVenda {
  data: string // YYYY-MM-DD
  dataLabel: string // DD/MM
  valor: number
  quantidade: number
  valorComparacao?: number
  dataComparacao?: string // data real do dia de comparação (pareamento por dia da semana)
}

export interface PainelVendasData {
  valorTotal: number
  quantidadeTotal: number
  ticketMedio: number
  vendasOntem: number
  dataOntem: string
  totalCartao: number
  pmrDias: number | null
  serie: PontoSerieVenda[]
  labelComparacao?: string
}

export interface HojeData {
  recebidoHoje: number
  aReceberHoje: number
  pagoHoje: number
  aPagarHoje: number
}

export interface LancamentoHojeItem {
  id?: string
  data?: string
  vencimento?: string
  data_liquidacao?: string
  valor?: number | string
  liquidado?: boolean
  tipo?: string
  natureza?: string
  filial?: string
  lote_id?: string
  modalidade?: string
  tipo_pgto?: string
  transferencia_id?: string
}

/**
 * Identifica se um lançamento é transferência entre contas.
 * Transferência entre contas não é receita nem despesa e deve ser excluída do card Hoje.
 */
export function isLancamentoTransferencia(l: LancamentoHojeItem): boolean {
  const tipoPgto = String(l.tipo_pgto || '')
    .trim()
    .toLowerCase()
  if (tipoPgto === 'transferencia' || tipoPgto === 'transferência') {
    return true
  }
  const transfId = String(l.transferencia_id || '').trim()
  if (transfId !== '') {
    return true
  }
  return false
}

/**
 * Calcula os quatro números do card Hoje (Recebido, A Receber, Pago, A Pagar)
 * excluindo rigorosamente lançamentos de transferência entre contas.
 */
export function calcularMetricasHoje(lancamentos: LancamentoHojeItem[], hoje: string): HojeData {
  let recebidoHoje = 0
  let aReceberHoje = 0
  let pagoHoje = 0
  let aPagarHoje = 0

  for (const l of lancamentos) {
    // Excluir transferências entre contas em TODOS os 4 números do card Hoje
    if (isLancamentoTransferencia(l)) {
      continue
    }

    // Excluir linhas DRE agregadas com modalidade Assinada:
    // a perna 1:1 de Assinada (lote assinada-vendas-*) já representa a cobrança a receber;
    // somar a linha DRE agregada duplicaria a projeção em "A receber hoje".
    const loteId = String(l.lote_id || '').trim()
    const modLanc = String(l.modalidade || '').trim()
    if (loteId.startsWith('dre-vendas-') && modLanc === 'Assinada') {
      continue
    }

    const tipo = String(l.tipo || l.natureza || '')
    const val = Number(l.valor) || 0
    const liq = Boolean(l.liquidado)
    const dtLiq = String(l.data_liquidacao || '').slice(0, 10)
    const dtVenc = String(l.vencimento || l.data || '').slice(0, 10)

    if (tipo === 'Credito') {
      if (liq && dtLiq === hoje) {
        recebidoHoje += val
      } else if (!liq && dtVenc === hoje) {
        aReceberHoje += val
      }
    } else if (tipo === 'Debito') {
      if (liq && dtLiq === hoje) {
        pagoHoje += val
      } else if (!liq && dtVenc === hoje) {
        aPagarHoje += val
      }
    }
  }

  return {
    recebidoHoje,
    aReceberHoje,
    pagoHoje,
    aPagarHoje,
  }
}

export interface ConciliacaoDonut {
  total: number
  conciliado: number
  percentual: number
}

export interface ConciliacaoData {
  cartoes: ConciliacaoDonut
  bancos: ConciliacaoDonut
}

export interface ModalidadeAnaliseItem {
  modalidade: string
  valor: number
  quantidade: number
  percentual: number
  cor: string
}

export interface F360DashboardData {
  janela: { dataInicio: string; dataFim: string }
  painelVendas: PainelVendasData
  hoje: HojeData
  conciliacao: ConciliacaoData
  analiseModalidades: ModalidadeAnaliseItem[]
}

// Utilitários de data
export function getHojeBRT(): string {
  const s = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })
  const [dd, mm, yyyy] = s.split('/')
  return `${yyyy}-${mm}-${dd}`
}

export function addDiasStr(dia: string, n: number): string {
  const d = new Date(`${dia}T12:00:00`)
  d.setDate(d.getDate() + n)
  const yyyy = d.getFullYear()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function formatarDataBR(dia: string): string {
  if (!dia || dia.length < 10) return ''
  const [yyyy, mm, dd] = dia.slice(0, 10).split('-')
  return `${dd}/${mm}/${yyyy}`
}

export function formatarDataDiaMes(dia: string): string {
  if (!dia || dia.length < 10) return ''
  const [, mm, dd] = dia.slice(0, 10).split('-')
  return `${dd}/${mm}`
}

/**
 * Janela D-1 (Fábio, 17/10/26): a captura de vendas roda em D+1 (cron Mogo),
 * então o dia corrente nunca tem dado — se entrar na janela, aparece zerado e
 * distorce a base (gráfico cai no fim, ticket médio dilui). Se o fim do
 * período for hoje ou futuro, o fim efetivo é ONTEM.
 */
export function fimEfetivoD1(dataFim: string): string {
  const ontem = addDiasStr(getHojeBRT(), -1)
  return dataFim > ontem ? ontem : dataFim
}

export function resolverIntervaloPreset(
  preset: PeriodoPreset,
  customDe?: string,
  customAte?: string,
): { dataInicio: string; dataFim: string } {
  const hoje = getHojeBRT()
  // Janela D-1 (Fábio 17/10/26): presets consideram DIAS FECHADOS — o dia
  // corrente não tem dado (cron captura D+1). "Acumulado 30 dias" = 30 dias
  // fechados terminando ONTEM (ex.: 17/09 a 16/10).
  const ontem = addDiasStr(hoje, -1)
  const d = new Date(`${hoje}T12:00:00`)

  switch (preset) {
    case 'ultimos_7':
      return {
        dataInicio: addDiasStr(ontem, -6),
        dataFim: ontem,
      }
    case 'este_mes': {
      const yyyy = d.getFullYear()
      const mm = String(d.getMonth() + 1).padStart(2, '0')
      const primeiroDia = `${yyyy}-${mm}-01`
      return {
        dataInicio: primeiroDia,
        dataFim: ontem,
      }
    }
    case 'mes_passado': {
      const primeiroDiaMesAtual = new Date(d.getFullYear(), d.getMonth(), 1)
      const ultimoDiaMesPassado = new Date(primeiroDiaMesAtual.getTime() - 86400000)
      const primeiroDiaMesPassado = new Date(
        ultimoDiaMesPassado.getFullYear(),
        ultimoDiaMesPassado.getMonth(),
        1,
      )
      const fmt = (dt: Date) => {
        const y = dt.getFullYear()
        const m = String(dt.getMonth() + 1).padStart(2, '0')
        const day = String(dt.getDate()).padStart(2, '0')
        return `${y}-${m}-${day}`
      }
      return {
        dataInicio: fmt(primeiroDiaMesPassado),
        dataFim: fmt(ultimoDiaMesPassado),
      }
    }
    case 'personalizado':
      return {
        dataInicio: customDe || addDiasStr(hoje, -29),
        dataFim: customAte || hoje,
      }
    case 'acumulado_30':
    default:
      return {
        dataInicio: addDiasStr(ontem, -29),
        dataFim: ontem,
      }
  }
}

/**
 * Retorna o período anterior equivalente de mesmo tamanho para comparação.
 * Espelho de resolverIntervaloPreset em estilo de assinatura.
 */
export function anteriorIntervaloPreset(
  preset: PeriodoPreset,
  customDe?: string,
  customAte?: string,
): { dataInicio: string; dataFim: string } {
  const hoje = getHojeBRT()
  const dHoje = new Date(`${hoje}T12:00:00`)

  const fmt = (dt: Date) => {
    const y = dt.getFullYear()
    const m = String(dt.getMonth() + 1).padStart(2, '0')
    const day = String(dt.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }

  let inicioRaw = ''
  let fimRaw = ''

  switch (preset) {
    case 'mes_passado': {
      // Retorna o mês ANTERIOR ao mês passado (ex.: se hoje é out/26, mês passado = set/26, anterior = ago/26).
      // Mês passado é dHoje.getMonth() - 1. O mês anterior ao mês passado é dHoje.getMonth() - 2.
      const primeiroDiaAnt = new Date(dHoje.getFullYear(), dHoje.getMonth() - 2, 1)
      const ultimoDiaAnt = new Date(dHoje.getFullYear(), dHoje.getMonth() - 1, 0)
      inicioRaw = fmt(primeiroDiaAnt)
      fimRaw = fmt(ultimoDiaAnt)
      break
    }
    case 'este_mes': {
      // Intervalo atual: do 1º dia do mês até ontem (fimEfetivoD1)
      const atual = resolverIntervaloPreset('este_mes')
      const fimAtualEfetivo = fimEfetivoD1(atual.dataFim)
      const dFimAtual = new Date(`${fimAtualEfetivo}T12:00:00`)
      const diaDoMesFim = dFimAtual.getDate()

      // Mês anterior: ano e mês
      const anoAtual = dHoje.getFullYear()
      const mesAtual = dHoje.getMonth() // 0-based
      const primeiroDiaMesAnt = new Date(anoAtual, mesAtual - 1, 1)
      const ultimoDiaMesAnt = new Date(anoAtual, mesAtual, 0) // dia 0 do mês atual = último dia do mês anterior
      const maxDiaAnt = ultimoDiaMesAnt.getDate()

      const diaFimClamped = Math.min(diaDoMesFim, maxDiaAnt)
      const dFimAnt = new Date(
        primeiroDiaMesAnt.getFullYear(),
        primeiroDiaMesAnt.getMonth(),
        diaFimClamped,
      )

      inicioRaw = fmt(primeiroDiaMesAnt)
      fimRaw = fmt(dFimAnt)
      break
    }
    case 'ultimos_7':
    case 'acumulado_30': {
      const atual = resolverIntervaloPreset(preset)
      const fimEfetivo = fimEfetivoD1(atual.dataFim)
      let inicioEfetivo = atual.dataInicio
      if (fimEfetivo < atual.dataFim) {
        const dias =
          Math.round(
            (new Date(`${atual.dataFim}T12:00:00`).getTime() -
              new Date(`${atual.dataInicio}T12:00:00`).getTime()) /
              86400000,
          ) + 1
        inicioEfetivo = addDiasStr(fimEfetivo, -(dias - 1))
      }
      const duracaoDias =
        Math.round(
          (new Date(`${fimEfetivo}T12:00:00`).getTime() -
            new Date(`${inicioEfetivo}T12:00:00`).getTime()) /
            86400000,
        ) + 1
      fimRaw = addDiasStr(inicioEfetivo, -1)
      inicioRaw = addDiasStr(fimRaw, -(duracaoDias - 1))
      break
    }
    case 'personalizado':
    default: {
      const atual = resolverIntervaloPreset('personalizado', customDe, customAte)
      const fimEfetivo = fimEfetivoD1(atual.dataFim)
      const inicioEfetivo = atual.dataInicio
      const duracaoDias = Math.max(
        1,
        Math.round(
          (new Date(`${fimEfetivo}T12:00:00`).getTime() -
            new Date(`${inicioEfetivo}T12:00:00`).getTime()) /
            86400000,
        ) + 1,
      )
      fimRaw = addDiasStr(inicioEfetivo, -1)
      inicioRaw = addDiasStr(fimRaw, -(duracaoDias - 1))
      break
    }
  }

  const fimEfetivo = fimEfetivoD1(fimRaw)
  return {
    dataInicio: inicioRaw,
    dataFim: fimEfetivo,
  }
}

/**
 * Retorna label amigável em PT-BR para o período de comparação: "versus <mês>/<ano>", ex.: "versus set/2026".
 */
export function formatarLabelComparacao(dataReferencia: string): string {
  if (!dataReferencia || dataReferencia.length < 7) return 'versus mês anterior'
  const [yyyyStr, mmStr] = dataReferencia.slice(0, 7).split('-')
  const mesesAbrev = [
    'jan',
    'fev',
    'mar',
    'abr',
    'mai',
    'jun',
    'jul',
    'ago',
    'set',
    'out',
    'nov',
    'dez',
  ]
  const idx = Math.max(0, Math.min(11, parseInt(mmStr, 10) - 1))
  return `versus ${mesesAbrev[idx]}/${yyyyStr}`
}

// Paleta harmônica Op6 (Plum / Teal / Mauve / Sage / Ocre / Slate / Rose / Gold)
export const PALETA_MODALIDADES = [
  '#6a1228', // Plum principal
  '#2e6073', // Teal petróleo
  '#912b45', // Vinho suave
  '#3b7a8c', // Teal claro
  '#c67d5a', // Terracota suave
  '#4a7c59', // Verde sage
  '#845ec2', // Roxo suave
  '#d9822b', // Âmbar
  '#708090', // Slate
  '#a7c5c9', // Água
]

export const formatarMoeda = (val: number, fraction = 2): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: fraction,
    maximumFractionDigits: fraction,
  }).format(val || 0)
}

export const formatarNumero = (val: number): string => {
  return new Intl.NumberFormat('pt-BR').format(val || 0)
}

/**
 * Carrega todos os dados do Dashboard F360 de forma consolidada e resiliente.
 */
export async function carregarDadosF360Dashboard(filters: F360Filters): Promise<F360DashboardData> {
  const { dataInicio, dataFim, filial } = filters
  const filialTrim = filial?.trim() || ''
  const temFilial = filialTrim !== '' && filialTrim !== 'Todas'
  let filialIdFiltro = ''
  if (temFilial) {
    filialIdFiltro = filialTrim
    try {
      const filiais = await fetchFiliais()
      const achouPorId = filiais.some((f) => f.id === filialTrim)
      if (!achouPorId) {
        const porNome = filiais.find(
          (f) =>
            f.nome.toLowerCase() === filialTrim.toLowerCase() ||
            f.nome.toLowerCase().startsWith(filialTrim.toLowerCase()),
        )
        if (porNome) {
          filialIdFiltro = porNome.id
        }
      }
    } catch (errFiliais) {
      console.warn('[F360Dashboard] Erro ao resolver filial por ID:', errFiliais)
    }
  }
  const hoje = getHojeBRT()
  const ontem = addDiasStr(hoje, -1)
  // Janela D-1: vendas só existem até ontem (cron captura D+1). O dia corrente
  // no fim da janela entraria zerado e distorceria total, gráfico e ticket médio.
  const dataFimEfetivo = fimEfetivoD1(dataFim)
  // 30 dias FECHADOS (Fábio, 17/10): em preset de janela móvel (acumulado_30/
  // ultimos_7), quando o fim encolhe p/ D-1 o início desliza junto — a janela
  // mantém a duração (ex.: 17/09 a 16/10) em vez de encurtar p/ 29 dias.
  let dataInicioEfetivo = dataInicio
  if (
    dataFimEfetivo < dataFim &&
    (filters.preset === 'acumulado_30' || filters.preset === 'ultimos_7')
  ) {
    const diasJanela =
      Math.round(
        (new Date(`${dataFim}T12:00:00`).getTime() - new Date(`${dataInicio}T12:00:00`).getTime()) /
          86400000,
      ) + 1
    dataInicioEfetivo = addDiasStr(dataFimEfetivo, -(diasJanela - 1))
  }

  // 1. Normalizar filtros de data PocketBase (UTC midnight gotcha)
  const dataDeUtc = `${dataInicioEfetivo} 00:00:00.000Z`
  const dataAteUtc = `${dataFimEfetivo} 23:59:59.999Z`

  // 2. Filtro PocketBase para vendas
  const vendasConds: string[] = [`ativo != false`, `data >= {:dataDe}`, `data <= {:dataAte}`]
  const vendasBind: Record<string, unknown> = {
    dataDe: dataDeUtc,
    dataAte: dataAteUtc,
  }

  if (temFilial) {
    vendasConds.push(`filial = {:filialId}`)
    vendasBind.filialId = filialIdFiltro
  }

  // 3. Filtro para lançamentos no período (para conciliação e PMR)
  const lancConds: string[] = [`ativo != false`, `data >= {:dataDe}`, `data <= {:dataAte}`]
  const lancBind: Record<string, unknown> = {
    dataDe: dataDeUtc,
    dataAte: dataAteUtc,
  }
  if (temFilial) {
    lancConds.push(`filial = {:filialId}`)
    lancBind.filialId = filialIdFiltro
  }

  // 4. Filtro para lançamentos "Hoje" (data = hoje ou vencimento = hoje ou data_liquidacao = hoje)
  const hojeDeUtc = `${hoje} 00:00:00.000Z`
  const hojeAteUtc = `${hoje} 23:59:59.999Z`
  const lancHojeConds: string[] = [
    `ativo != false`,
    `(data >= {:hojeDe} && data <= {:hojeAte} || vencimento >= {:hojeDe} && vencimento <= {:hojeAte} || data_liquidacao >= {:hojeDe} && data_liquidacao <= {:hojeAte})`,
  ]
  const lancHojeBind: Record<string, unknown> = {
    hojeDe: hojeDeUtc,
    hojeAte: hojeAteUtc,
  }
  if (temFilial) {
    lancHojeConds.push(`filial = {:filialId}`)
    lancHojeBind.filialId = filialIdFiltro
  }

  // Executar buscas em paralelo com fallback silencioso para erros
  const [vendasRes, lancPeriodoRes, lancHojeRes, contasRes, recebiveisRes] = await Promise.all([
    pb
      .collection('vendas')
      .getFullList<RecordModel>({
        filter: pb.filter(vendasConds.join(' && '), vendasBind),
        fields: 'id,data,valor,modalidade,filial,numero_pedido,tipo_operacao',
        sort: 'data',
        requestKey: null,
      })
      .catch((err) => {
        console.error('[F360Dashboard] Erro ao buscar vendas:', err)
        return []
      }),
    pb
      .collection('lancamentos')
      .getFullList<RecordModel>({
        filter: pb.filter(lancConds.join(' && '), lancBind),
        fields:
          'id,data,vencimento,data_liquidacao,valor,liquidado,conciliado,conta_liquidacao,conta_pagamento,tipo,natureza,tipo_pgto,filial',
        requestKey: null,
      })
      .catch((err) => {
        console.error('[F360Dashboard] Erro ao buscar lancamentos do periodo:', err)
        return []
      }),
    pb
      .collection('lancamentos')
      .getFullList<RecordModel>({
        filter: pb.filter(lancHojeConds.join(' && '), lancHojeBind),
        fields:
          'id,data,vencimento,data_liquidacao,valor,liquidado,tipo,natureza,filial,lote_id,modalidade,tipo_pgto,transferencia_id',
        requestKey: null,
      })
      .catch((err) => {
        console.error('[F360Dashboard] Erro ao buscar lancamentos hoje:', err)
        return []
      }),
    pb
      .collection('contas_pagamento')
      .getFullList<RecordModel>({
        fields: 'id,nome,tipo',
        requestKey: null,
      })
      .catch((err) => {
        console.error('[F360Dashboard] Erro ao buscar contas_pagamento:', err)
        return []
      }),
    // Opcional: recebíveis para PMR caso disponível
    pb
      .collection('recebiveis')
      .getFullList<RecordModel>({
        filter: pb.filter(
          temFilial
            ? `filial = {:filialId} && data_venda >= {:dataDe} && data_venda <= {:dataAte}`
            : `data_venda >= {:dataDe} && data_venda <= {:dataAte}`,
          {
            filialId: filialIdFiltro,
            dataDe: dataDeUtc,
            dataAte: dataAteUtc,
          },
        ),
        fields: 'data_venda,liquidacao,vencimento,valor_liquido,valor_bruto',
        requestKey: null,
      })
      .catch(() => [] as RecordModel[]),
  ])

  // Map de contas para tipo (Cartão vs Banco / Outros)
  const contasTipoMap = new Map<string, string>()
  const contasNomeMap = new Map<string, string>()
  for (const c of contasRes) {
    contasTipoMap.set(c.id, String(c.tipo || ''))
    contasNomeMap.set(c.id, String(c.nome || ''))
  }

  // Identificar se conta é Cartão ou Banco
  const isContaCartao = (contaId?: string, tipoPgto?: string): boolean => {
    if (
      tipoPgto &&
      (tipoPgto.includes('Cartão') || tipoPgto.includes('Credito') || tipoPgto.includes('Debito'))
    ) {
      return true
    }
    if (!contaId) return false
    const t = contasTipoMap.get(contaId) || ''
    const n = contasNomeMap.get(contaId) || ''
    return (
      t.includes('Cartao') ||
      t.includes('Crédito') ||
      t.includes('Débito') ||
      /visa|master|elo|amex|unique|sicredi 4321|sicredi 0116/i.test(n)
    )
  }

  // --- A. Processar Painel de Vendas e Série Diária ---
  let valorTotalVendas = 0
  let quantidadeTotal = 0
  let totalCartao = 0
  let vendasOntem = 0

  // Mapa diário para linha/área
  const mapaDias = new Map<string, { valor: number; qtd: number }>()

  // Criar todos os dias do intervalo no mapa para gráfico contínuo sem quebras
  // (janela efetiva: fim = D-1 e início deslizado — N dias fechados)
  for (let d = dataInicioEfetivo; d <= dataFimEfetivo; d = addDiasStr(d, 1)) {
    mapaDias.set(d, { valor: 0, qtd: 0 })
  }

  // Modalidades agregadas
  const modMap = new Map<string, { valor: number; qtd: number }>()

  for (const v of vendasRes) {
    const rawVal = Number(v.valor) || 0
    // Apenas valores positivos de venda/receita
    const val = rawVal > 0 ? rawVal : 0
    const dia = String(v.data || '').slice(0, 10)
    const modalidade = String(v.modalidade || 'Outras').trim() || 'Outras'

    // Linha "Desconto" = METADADO (regra do consolidador DRE): registra o
    // desconto concedido, não é receita. Excluída de total, transações,
    // ticket médio, ontem, cartão e série — o donut de modalidades fecha 100%.
    // Cortesia idem (Fábio 03/11: dedução na 2101104 — régua Mogo, fora do total).
    if (modalidade === 'Desconto') continue
    if (modalidade === 'Cortesia') continue

    valorTotalVendas += val
    quantidadeTotal += 1

    if (dia === ontem) {
      vendasOntem += val
    }

    // Identificar vendas em cartão
    const modLower = modalidade.toLowerCase()
    if (
      modLower.includes('crédito') ||
      modLower.includes('credito') ||
      modLower.includes('débito') ||
      modLower.includes('debito') ||
      modLower.includes('cartao') ||
      modLower.includes('cartão')
    ) {
      totalCartao += val
    }

    // Gráfico por dia
    if (mapaDias.has(dia)) {
      const cur = mapaDias.get(dia)!
      cur.valor += val
      cur.qtd += 1
    } else if (dia >= dataInicioEfetivo && dia <= dataFimEfetivo) {
      mapaDias.set(dia, { valor: val, qtd: 1 })
    }

    // Modalidade map
    const curMod = modMap.get(modalidade) || { valor: 0, qtd: 0 }
    curMod.valor += val
    curMod.qtd += 1
    modMap.set(modalidade, curMod)
  }

  const serieBase: PontoSerieVenda[] = Array.from(mapaDias.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([data, d]) => ({
      data,
      dataLabel: formatarDataDiaMes(data),
      valor: d.valor,
      quantidade: d.qtd,
    }))

  // Leitura e agregação do período anterior de comparação (Mudança 2)
  let labelComparacao: string | undefined
  let serie: PontoSerieVenda[] = serieBase

  try {
    const periodoAnt = anteriorIntervaloPreset(filters.preset, filters.dataInicio, filters.dataFim)
    labelComparacao = formatarLabelComparacao(periodoAnt.dataFim || periodoAnt.dataInicio)

    const antDeUtc = `${periodoAnt.dataInicio} 00:00:00.000Z`
    const antAteUtc = `${periodoAnt.dataFim} 23:59:59.999Z`

    const vendasAntConds: string[] = [`ativo != false`, `data >= {:dataDe}`, `data <= {:dataAte}`]
    const vendasAntBind: Record<string, unknown> = {
      dataDe: antDeUtc,
      dataAte: antAteUtc,
    }
    if (temFilial) {
      vendasAntConds.push(`filial = {:filialId}`)
      vendasAntBind.filialId = filialIdFiltro
    }

    const vendasAntRes = await pb
      .collection('vendas')
      .getFullList<RecordModel>({
        filter: pb.filter(vendasAntConds.join(' && '), vendasAntBind),
        fields: 'data,valor,modalidade',
        sort: 'data',
        requestKey: null,
      })
      .catch((err) => {
        console.warn('[F360Dashboard] Erro ao buscar vendas do período de comparação:', err)
        return []
      })

    // Mapa diário para o período anterior com pré-preenchimento
    const mapaDiasAnt = new Map<string, number>()
    for (let d = periodoAnt.dataInicio; d <= periodoAnt.dataFim; d = addDiasStr(d, 1)) {
      mapaDiasAnt.set(d, 0)
    }

    for (const v of vendasAntRes) {
      const rawVal = Number(v.valor) || 0
      const val = rawVal > 0 ? rawVal : 0
      const dia = String(v.data || '').slice(0, 10)
      const modalidade = String(v.modalidade || 'Outras').trim() || 'Outras'

      if (modalidade === 'Desconto') continue
      if (modalidade === 'Cortesia') continue

      if (mapaDiasAnt.has(dia)) {
        mapaDiasAnt.set(dia, (mapaDiasAnt.get(dia) || 0) + val)
      } else if (dia >= periodoAnt.dataInicio && dia <= periodoAnt.dataFim) {
        mapaDiasAnt.set(dia, val)
      }
    }

    // Pareamento por DIA DA SEMANA (Fábio 30/10): cada dia atual compara com o dia
    // do período anterior de MESMO weekday e MESMA posição no mês (2ª terça de out ×
    // 2ª terça de set — padrão de varejo; o pareamento posicional antigo casava
    // segunda vazia com domingo cheio e descasava as ondas).
    // Fallback: se o período anterior não tem o mesmo weekday (períodos curtos),
    // usa o dia mais próximo com o mesmo weekday.
    function weekdayDe(dia: string): number {
      return new Date(`${dia}T12:00:00`).getDay() // 0=dom ... 6=sáb
    }
    const diasAntOrdenados = Array.from(mapaDiasAnt.entries()).sort((a, b) =>
      a[0].localeCompare(b[0]),
    )
    const porWeekday = new Map<number, string[]>()
    for (const [dia] of diasAntOrdenados) {
      const w = weekdayDe(dia)
      const lista = porWeekday.get(w) || []
      lista.push(dia)
      porWeekday.set(w, lista)
    }
    // posição no mês (1ª, 2ª, 3ª... ocorrência do weekday dentro do próprio período)
    const ocorrenciasAnt = new Map<string, number>()
    const contadorAnt = new Map<number, number>()
    for (const [dia] of diasAntOrdenados) {
      const w = weekdayDe(dia)
      const n = (contadorAnt.get(w) || 0) + 1
      contadorAnt.set(w, n)
      ocorrenciasAnt.set(dia, n)
    }
    const contadorAtual = new Map<number, number>()
    serie = serieBase.map((ponto) => {
      const w = weekdayDe(ponto.data)
      const n = (contadorAtual.get(w) || 0) + 1
      contadorAtual.set(w, n)
      // 1) mesma posição no mês; 2) mesma posição dentro do período; 3) último dia disponível do weekday
      const lista = porWeekday.get(w) || []
      let diaAnt: string | undefined
      for (const cand of lista) {
        if (ocorrenciasAnt.get(cand) === n) {
          diaAnt = cand
          break
        }
      }
      if (!diaAnt && lista.length > 0) {
        diaAnt = lista[Math.min(n, lista.length) - 1]
      }
      const valorComparacao = diaAnt ? (mapaDiasAnt.get(diaAnt) ?? 0) : 0
      return {
        ...ponto,
        valorComparacao,
        ...(diaAnt ? { dataComparacao: diaAnt } : {}),
      }
    })
  } catch (errAnt) {
    console.warn('[F360Dashboard] Falha ao calcular série de comparação:', errAnt)
    serie = serieBase
    labelComparacao = undefined
  }

  const ticketMedio = quantidadeTotal > 0 ? valorTotalVendas / quantidadeTotal : 0

  // --- B. Cálculo do PMR (Prazo Médio de Recebimento em dias) ---
  // Fonte 1: recebiveis com data_venda e vencimento/liquidacao
  // Fonte 2: lancamentos liquidados do tipo Crédito com data e data_liquidacao
  let pmrDias: number | null = null
  let somaDiasPmr = 0
  let somaValorPmr = 0

  if (recebiveisRes.length > 0) {
    for (const r of recebiveisRes) {
      const dv = String(r.data_venda || '').slice(0, 10)
      const dl = String(r.liquidacao || r.vencimento || '').slice(0, 10)
      const val = Number(r.valor_liquido || r.valor_bruto || 0)
      if (dv && dl && val > 0 && dl >= dv) {
        const diffMs = new Date(dl).getTime() - new Date(dv).getTime()
        const dias = Math.round(diffMs / (1000 * 60 * 60 * 24))
        if (dias >= 0 && dias <= 180) {
          somaDiasPmr += dias * val
          somaValorPmr += val
        }
      }
    }
  }

  if (somaValorPmr === 0) {
    // Fallback para lançamentos do tipo Credito
    for (const l of lancPeriodoRes) {
      const tipo = String(l.tipo || l.natureza || '')
      if (tipo === 'Credito' && l.liquidado && l.data_liquidacao && l.data) {
        const d1 = String(l.data).slice(0, 10)
        const d2 = String(l.data_liquidacao).slice(0, 10)
        const val = Number(l.valor) || 0
        if (d1 && d2 && val > 0 && d2 >= d1) {
          const diffMs = new Date(d2).getTime() - new Date(d1).getTime()
          const dias = Math.round(diffMs / (1000 * 60 * 60 * 24))
          if (dias >= 0 && dias <= 180) {
            somaDiasPmr += dias * val
            somaValorPmr += val
          }
        }
      }
    }
  }

  if (somaValorPmr > 0) {
    pmrDias = Math.round(somaDiasPmr / somaValorPmr)
  }

  // --- C. Card "Hoje" ---
  // Recebido hoje: lançamentos Credito liquidados na data de hoje
  // A receber hoje: lançamentos Credito vencendo hoje e não liquidados (ou vendas pendentes de hoje)
  // Pago hoje: lançamentos Debito liquidados hoje
  // A pagar hoje: lançamentos Debito vencendo hoje e não liquidados
  // Regra: Transferências entre contas (tipo_pgto = 'Transferencia' OU transferencia_id preenchido)
  // NÃO são receitas nem despesas e NÃO devem ser somadas em nenhum dos 4 números do card.
  const {
    recebidoHoje,
    aReceberHoje: aReceberCalc,
    pagoHoje,
    aPagarHoje,
  } = calcularMetricasHoje(lancHojeRes as unknown as LancamentoHojeItem[], hoje)
  let aReceberHoje = aReceberCalc

  // Se aReceberHoje estiver zerado e tivermos vendas de hoje sem baixa, adiciona para representação fiel
  if (recebidoHoje === 0 && aReceberHoje === 0) {
    const vendasDeHoje = vendasRes.filter((v) => String(v.data || '').slice(0, 10) === hoje)
    const somaVendasHoje = vendasDeHoje.reduce((acc, v) => acc + (Number(v.valor) || 0), 0)
    if (somaVendasHoje > 0) {
      aReceberHoje = somaVendasHoje
    }
  }

  // --- D. Conciliação (Cartões vs Bancos) ---
  let totalCartoes = 0
  let concCartoes = 0
  let totalBancos = 0
  let concBancos = 0

  for (const l of lancPeriodoRes) {
    const val = Number(l.valor) || 0
    if (val <= 0) continue
    const isConc = Boolean(l.conciliado)
    const contaId = String(l.conta_liquidacao || l.conta_pagamento || '')
    const tipoPgto = String(l.tipo_pgto || '')

    if (isContaCartao(contaId, tipoPgto)) {
      totalCartoes += val
      if (isConc) concCartoes += val
    } else {
      totalBancos += val
      if (isConc) concBancos += val
    }
  }

  const pctCartoes = totalCartoes > 0 ? Math.round((concCartoes / totalCartoes) * 100) : 0
  const pctBancos = totalBancos > 0 ? Math.round((concBancos / totalBancos) * 100) : 0

  // --- E. Análise de Vendas (Modalidades) ---
  // De-para pelo catálogo modalidades_pgto (Fábio 17/10/26): o PDV grava o TEXTO
  // cru do rel 58 do Mogo ("Cartão Crédito - Getnet", "Voucher", "Vouchers",
  // "Ticket Alimentação"...), e o catálogo oficial já define os aliases
  // (textos_pdv). Agrupar pelo texto cru fatia a mesma forma de pagamento em
  // várias fatias do donut (Crédito à Vista ≠ Cartão Crédito - Getnet).
  // Linhas "Desconto" são METADADO (não receita — o consolidador DRE também as
  // exclui); incluí-las infla o total e o ticket médio.
  let modAliasMap: Record<string, string> = {}
  try {
    const modsRes = await pb
      .collection('modalidades_pgto')
      .getFullList<RecordModel>({ fields: 'nome,textos_pdv', requestKey: null })
    for (const m of modsRes) {
      const nome = String(m.nome || '').trim()
      if (!nome) continue
      modAliasMap[nome] = nome
      const textos = Array.isArray(m.textos_pdv) ? m.textos_pdv : []
      for (const t of textos) {
        const tk = String(t || '').trim()
        if (tk) modAliasMap[tk] = nome
      }
    }
  } catch (errMods) {
    console.error('[F360Dashboard] Erro ao ler modalidades_pgto:', errMods)
  }

  const modAgregado = Array.from(modMap.entries())
    .filter(([modalidade]) => modalidade !== 'Desconto' && modalidade !== 'Cortesia')
    .map(([modalidade, d]) => {
      const nome = modAliasMap[modalidade] || modAliasMap[modalidade.toLowerCase()] || modalidade
      return { nome, valor: d.valor, quantidade: d.qtd }
    })
    .reduce<Record<string, { valor: number; quantidade: number }>>((acc, it) => {
      const cur = acc[it.nome] || { valor: 0, quantidade: 0 }
      cur.valor += it.valor
      cur.quantidade += it.quantidade
      acc[it.nome] = cur
      return acc
    }, {})
  const modalidadeAgregada = Object.entries(modAgregado).map(([modalidade, d]) => ({
    modalidade,
    valor: d.valor,
    quantidade: d.quantidade,
    percentual: valorTotalVendas > 0 ? (d.valor / valorTotalVendas) * 100 : 0,
  }))

  modalidadeAgregada.sort((a, b) => b.valor - a.valor)

  const analiseModalidades: ModalidadeAnaliseItem[] = modalidadeAgregada.map((item, idx) => ({
    ...item,
    cor: PALETA_MODALIDADES[idx % PALETA_MODALIDADES.length],
  }))

  return {
    janela: { dataInicio: dataInicioEfetivo, dataFim: dataFimEfetivo },
    painelVendas: {
      valorTotal: valorTotalVendas,
      quantidadeTotal,
      ticketMedio,
      vendasOntem,
      dataOntem: ontem,
      totalCartao,
      pmrDias,
      serie,
      labelComparacao,
    },
    hoje: {
      recebidoHoje,
      aReceberHoje,
      pagoHoje,
      aPagarHoje,
    },
    conciliacao: {
      cartoes: {
        total: totalCartoes,
        conciliado: concCartoes,
        percentual: pctCartoes,
      },
      bancos: {
        total: totalBancos,
        conciliado: concBancos,
        percentual: pctBancos,
      },
    },
    analiseModalidades,
  }
}
