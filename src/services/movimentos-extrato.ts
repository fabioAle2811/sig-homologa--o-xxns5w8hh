import pb from '@/lib/pocketbase/client'
import type { RecordModel } from 'pocketbase'

export type MovimentoExtratoTipo = 'Credito' | 'Debito'
export type MovimentoExtratoOrigem = 'OFX' | 'CSV' | 'XLSX' | 'F360'
export type MovimentoExtratoStatus = 'pendente' | 'conciliado' | 'todos'
export type MovimentoExtratoConciliadoVia = 'auto' | 'manual'

export interface MovimentoExtrato {
  id: string
  conta: string
  data: string
  valor: number
  tipo: MovimentoExtratoTipo
  descricao: string
  num_documento?: string
  origem: MovimentoExtratoOrigem
  hash: string
  status?: string
  f360_status?: string
  conciliado_com?: string | null
  conciliado_recebivel?: string | null
  importado_em?: string
  import_batch_id?: string
  conciliado_via?: MovimentoExtratoConciliadoVia | null
  conciliado_por?: string
  created?: string
  updated?: string
  expand?: {
    conta?: {
      id: string
      nome: string
      tipo?: string
      [key: string]: unknown
    }
    conciliado_com?: {
      id: string
      descricao?: string
      documento?: string
      valor?: number
      data?: string
      favorecido_nome?: string
      [key: string]: unknown
    }
    conciliado_recebivel?: {
      id: string
      adquirente?: string
      modalidade?: string
      valor_liquido?: number
      vencimento?: string
      parcela_id_f360?: string
      [key: string]: unknown
    }
    [key: string]: unknown
  }
}

const COLLECTION = 'movimentos_extrato'

function normalizeMovimentoExtrato(record: RecordModel): MovimentoExtrato {
  const r = record as Record<string, unknown>
  const expand = (record.expand || {}) as Record<string, unknown>

  return {
    id: String(record.id || ''),
    conta: String(r.conta || ''),
    data: String(r.data || ''),
    valor: typeof r.valor === 'number' ? r.valor : Number(r.valor || 0),
    tipo: (r.tipo === 'Credito' ? 'Credito' : 'Debito') as MovimentoExtratoTipo,
    descricao: String(r.descricao || ''),
    num_documento: r.num_documento ? String(r.num_documento) : undefined,
    origem: (r.origem || 'OFX') as MovimentoExtratoOrigem,
    hash: String(r.hash || ''),
    status: r.status ? String(r.status) : undefined,
    f360_status: r.f360_status ? String(r.f360_status) : undefined,
    conciliado_com: r.conciliado_com ? String(r.conciliado_com) : null,
    importado_em: r.importado_em ? String(r.importado_em) : undefined,
    import_batch_id: r.import_batch_id ? String(r.import_batch_id) : undefined,
    conciliado_via:
      r.conciliado_via === 'auto' || r.conciliado_via === 'manual'
        ? (r.conciliado_via as MovimentoExtratoConciliadoVia)
        : null,
    conciliado_por: r.conciliado_por ? String(r.conciliado_por) : undefined,
    created: String(record.created || ''),
    updated: String(record.updated || ''),
    expand: expand as MovimentoExtrato['expand'],
  }
}

/**
 * Converte 'YYYY-MM-DD' em 'YYYY-MM-DD 00:00:00.000Z' para filtros de data.
 * O PocketBase compara datas como timestamps: 'data <= 2026-09-30' vira
 * 'data <= 2026-09-30T00:00:00Z' e EXCLUI o próprio dia 30 (registros gravados
 * como '2026-09-30 00:00:00.000Z' não são < dele). Enviando a hora explícita
 * (23:59:59.999 no limite superior) o dia final entra.
 */
function dateFilterValue(dateStr: string, edge: 'start' | 'end'): string {
  const clean = dateStr.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return dateStr.trim()
  return edge === 'start' ? `${clean} 00:00:00.000` : `${clean} 23:59:59.999`
}

export async function listMovimentosExtrato(
  contaId: string,
  dataDe?: string,
  dataAte?: string,
  status: MovimentoExtratoStatus = 'pendente',
): Promise<MovimentoExtrato[]> {
  try {
    const filterClauses: string[] = []

    if (contaId && contaId.trim()) {
      const escapedConta = contaId.trim().replace(/"/g, '\\"')
      filterClauses.push(`conta = "${escapedConta}"`)
    }

    if (dataDe && dataDe.trim()) {
      filterClauses.push(`data >= "${dateFilterValue(dataDe, 'start')}"`)
    }

    if (dataAte && dataAte.trim()) {
      filterClauses.push(`data <= "${dateFilterValue(dataAte, 'end')}"`)
    }

    // OPÇÃO C: conciliado = vínculo legado (lançamento) OU recebível direto
    if (status === 'pendente') {
      filterClauses.push(
        '(conciliado_com = "" || conciliado_com = null) && (conciliado_recebivel = "" || conciliado_recebivel = null)',
      )
    } else if (status === 'conciliado') {
      filterClauses.push('(conciliado_com != null || conciliado_recebivel != null)')
    }

    const filterString = filterClauses.join(' && ')

    const records = await pb.collection(COLLECTION).getFullList<RecordModel>({
      filter: filterString || undefined,
      sort: '-data',
      expand: 'conciliado_com,conciliado_recebivel,conta',
      requestKey: null,
    })

    return records.map(normalizeMovimentoExtrato)
  } catch (err) {
    console.error('[movimentosExtratoService] Erro ao listar movimentos de extrato:', err)
    throw new Error('Não foi possível carregar os movimentos de extrato bancário. Tente novamente.')
  }
}

export async function getMovimentoExtratoById(id: string): Promise<MovimentoExtrato> {
  try {
    const record = await pb.collection(COLLECTION).getOne<RecordModel>(id, {
      expand: 'conciliado_com,conciliado_recebivel,conta',
      requestKey: null,
    })

    return normalizeMovimentoExtrato(record)
  } catch (err) {
    console.error('[movimentosExtratoService] Erro ao buscar movimento de extrato:', id, err)
    throw new Error('Não foi possível carregar o movimento de extrato. Tente novamente.')
  }
}

export async function deleteMovimentoExtrato(id: string): Promise<void> {
  try {
    await pb.collection(COLLECTION).delete(id, {
      requestKey: null,
    })
  } catch (err) {
    console.error('[movimentosExtratoService] Erro ao excluir movimento de extrato:', id, err)
    throw new Error('Não foi possível remover o movimento de extrato. Tente novamente.')
  }
}
