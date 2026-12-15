/**
 * Tela /faturas — Cenário 1 (decisão do Fábio, 31/10/2026).
 *
 * A fatura é uma LENTE sobre /lancamentos: agrupa lançamentos por
 * conta_pagamento (cartão) × competência do vencimento. CRUD quase completo:
 * editar/excluir/liquidar/pagar/estornar — SEM criação (criar é exclusividade
 * de /lancamentos; automações criam server-side).
 *
 * Componente NOVO — não toca em Lancamentos.tsx nem Conciliacao.tsx.
 *
 * Refinamentos L Vinci (07/11): A2 sort clicável alinhado ao que exibe ·
 * A3 botões mortos escondidos · A4 hero saldo em aberto + tabular-nums ·
 * A5 empty state com "Limpar filtros" · A7 tooltips nos badges/botões ·
 * A9 sort por Valor + max-h/sticky na tabela. A1/A8 já aplicados (07/11).
 *
 * FIX 08/11 (bug "Cannot read properties of undefined"): o serviço faturas.ts
 * exige (lancamentos, contas, filtro?) e não devolve filiais/totalBruto —
 * a tela usava parcelasEmAberto (agora qtdAbertos) e totalBruto (removido).
 * A tela chamava agregarFaturas(lancamentos) e lancamentosDaFatura(lancamentos, f)
 * sem o `contas`; o agregador fazia contas.map sobre undefined e a tela caía
 * no ErrorBoundary. E o agregador novo não devolve `filiais` — a tela derivava
 * a filial do badge de f.filiais (undefined → reading '0'). Fix: passar
 * `contas` nas duas chamadas e derivar as filiais do badge/tint dos ITENS
 * da fatura (lancamentosDaFatura).
 *
 * Recalcular (pedido do Fábio): a fatura é derivada — total/composição/estado
 * são recalculados a cada loadData; se a tela ficar dessincronizada (edições
 * feitas fora, valores corrigidos), o botão "Recalcular" do grupo refaz o
 * fetch da fonte da verdade (lancamentos) e re-agrega — idempotente.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  CreditCard,
  Plus,
  Pencil,
  Trash2,
  Banknote,
  ArrowDownToLine,
  Undo2,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Calendar,
  ArrowUp,
  ArrowDown,
  CheckCircle2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { ToastAction } from '@/components/ui/toast'
import { cn } from '@/lib/utils'
import { parseCurrencyInput } from '@/lib/mascara-moeda'
import { extrairMensagemErro } from '@/lib/mensagem-erro'
import type { Lancamento } from '@/types/lancamentos'
import { updateLancamento, deleteLancamento } from '@/services/lancamentos'
import { liquidarLancamentosBatch } from '@/services/liquidacao'
import { conciliarFatura } from '@/services/conciliar-fatura'
import {
  fetchContasCartao,
  fetchLancamentosFaturas,
  agregarFaturas,
  lancamentosDaFatura,
  competenciaLabel,
  type ContaCartao,
  type FaturaCompetencia,
  type FaturaEstado,
} from '@/services/faturas'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { fetchFiliais } from '@/services/filiais'
import type { Filial } from '@/types/inventory'

const ESTADO_BADGE: Record<FaturaEstado, { label: string; className: string; title: string }> = {
  Aberta: {
    label: 'Aberta',
    className: 'bg-amber-50 border-amber-300 text-amber-800',
    title: 'Fatura aberta — itens em aberto, fechamento ainda não rodou',
  },
  Fechada: {
    label: 'Fechada',
    className: 'bg-stone-100 border-stone-300 text-stone-600',
    title: 'Fechamento rodou — itens fechados, pagamento pendente',
  },
  Parcial: {
    label: 'Parcial (rotativo)',
    className: 'bg-red-50 border-red-300 text-red-800',
    title: 'Pagou menos que o total — o resto financia no rotativo do cartão',
  },
  Paga: {
    label: 'Paga',
    className: 'bg-emerald-50 border-emerald-300 text-emerald-800',
    title:
      'Fatura paga — Liquidar = baixa no item · Pagar = transfere o dinheiro do banco para o cartão',
  },
}

function formatBRL(v: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v || 0)
}

function formatDateBR(iso: string | null | undefined): string {
  const s = (iso || '').slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '—'
  const [y, m, d] = s.split('-')
  return `${d}/${m}/${y}`
}

function parcelaLabel(l: Lancamento): string {
  const n = Number(l.num_parcelas || 0)
  const p = Number(l.parcela_atual || 0)
  if (n > 1 && p > 0) return `${p}/${n}`
  return '—'
}

function favorecidoNome(l: Lancamento): string {
  const exp = (l.expand || {}) as { favorecido?: { nome?: string } | null }
  if (exp.favorecido?.nome) return exp.favorecido.nome
  if (l.favorecido_nome) return l.favorecido_nome
  const f = l.favorecido as { nome?: string } | undefined
  return (f && typeof f === 'object' ? f.nome : undefined) || '—'
}

function rubricaNome(l: Lancamento): string {
  const c = (l.expand?.conta ?? null) as { nome?: string } | null
  return l.conta_nome || c?.nome || '—'
}

/** Tinta discreta da filial: fundo 12% + texto/borda na cor cheia. */
function filialTint(cor: string | undefined): { bg: string; fg: string; bd: string } {
  const c = (cor || '').trim()
  if (!/^#[0-9a-fA-F]{6}$/.test(c)) {
    return { bg: 'transparent', fg: '#78716c', bd: '#d6d3d1' }
  }
  const r = parseInt(c.slice(1, 3), 16)
  const g = parseInt(c.slice(3, 5), 16)
  const b = parseInt(c.slice(5, 7), 16)
  const bg = `rgba(${r}, ${g}, ${b}, 0.12)`
  return { bg, fg: c, bd: c }
}

/** Ordena os itens do grid pelo campo/direção escolhidos. */
function ordenarItens(
  itens: Lancamento[],
  campo: 'vencimento' | 'favorecido' | 'filial' | 'competencia' | 'valor',
  dir: 'asc' | 'desc',
): Lancamento[] {
  const arr = [...itens]
  const mult = dir === 'asc' ? 1 : -1
  arr.sort((a, b) => {
    let cmp = 0
    if (campo === 'vencimento') {
      const va = (a.vencimento || a.data || '').slice(0, 10)
      const vb = (b.vencimento || b.data || '').slice(0, 10)
      cmp = va === vb ? (a.parcela_atual || 0) - (b.parcela_atual || 0) : va < vb ? -1 : 1
    } else if (campo === 'favorecido') {
      cmp = favorecidoNome(a).localeCompare(favorecidoNome(b), 'pt-BR')
    } else if (campo === 'filial') {
      cmp = String(a.filial || '').localeCompare(String(b.filial || ''), 'pt-BR')
    } else if (campo === 'valor') {
      cmp = Number(a.valor || 0) - Number(b.valor || 0)
    } else {
      const ca = (a.data_competencia || a.data || '').slice(0, 10)
      const cb = (b.data_competencia || b.data || '').slice(0, 10)
      cmp = ca === cb ? 0 : ca < cb ? -1 : 1
    }
    return cmp * mult
  })
  return arr
}

export default function Faturas() {
  const { toast } = useToast()
  const navigate = useNavigate()

  const [contas, setContas] = useState<ContaCartao[]>([])
  const [lancamentos, setLancamentos] = useState<Lancamento[]>([])
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [paresPagamento, setParesPagamento] = useState<
    Array<{ transferenciaId: string; contaId: string; data: string; conciliado?: boolean }>
  >([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  const [filtroCartao, setFiltroCartao] = useState<string>('todas')
  const [filtroCompetencia, setFiltroCompetencia] = useState<string>('todas')
  const [filtroEstado, setFiltroEstado] = useState<string>('todos')
  const [filtroFilial, setFiltroFilial] = useState<string>('todas')

  /* JANELA DE MESES — o que mantem a tela rapida (pedido do Fabio, 20/11).
     São 116 faturas hoje e o numero cresce ~12 por mes; renderizar tudo
     custa caro e vai piorar. O padrao passa a ser SO a janela relevante para
     quem opera: mes atual, o anterior e o proximo (-1 / atual / +1). Qualquer
     outro mes continua acessivel pelo filtro de Competencia, que ao ser usado
     vira "janela = todos".
     `janela: 'auto'` = segue a janela de 3 meses; `'todos'` = mostra tudo. */
  const [janela, setJanela] = useState<'auto' | 'todos'>('auto')

  // Paginacao: 20 por pagina, como as outras telas do sistema.
  const [pagina, setPagina] = useState(1)
  const [porPagina, setPorPagina] = useState(20)

  const [faturaAbertaKey, setFaturaAbertaKey] = useState<string | null>(null)

  /* RECOLHIMENTO POR MES (pedido do Fabio, 20/11/2026): a barra do mes vira
     um botao que recolhe/abre o bloco daquela competencia. O padrao e o mes
     ATUAL aberto e os demais recolhidos — a tela abre mostrando o que interessa
     hoje e esconde o resto atras de um clique.
     Estado = SET das competencias FECHADAS. Guardar as fechadas (e nao as
     abertas) resolve o caso de o mes virar durante a sessao: um mes novo que
     apareca nao esta no set e entra aberto, que e o comportamento desejado. */
  const [mesesFechados, setMesesFechados] = useState<Set<string>>(() => new Set())

  const alternarMes = useCallback((comp: string) => {
    setMesesFechados((prev) => {
      const next = new Set(prev)
      if (next.has(comp)) {
        next.delete(comp)
      } else {
        next.add(comp)
      }
      return next
    })
  }, [])

  // Seleção de itens (dentro da fatura aberta) + totalização
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set())

  // Data de quitação agora vive no MODAL de liquidação (liquidarData) — a
  // toolbar não pede mais data (refinamento Fábio 01/11: liquidava direto
  // com hoje pré-preenchido).

  // Ordenação do grid de itens
  const [sortCampo, setSortCampo] = useState<
    'vencimento' | 'favorecido' | 'filial' | 'competencia' | 'valor'
  >('vencimento')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')

  // Modal de edição
  const [editOpen, setEditOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Lancamento | null>(null)
  const [editValor, setEditValor] = useState('')
  const [editVencimento, setEditVencimento] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Modal de exclusão
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Lancamento | null>(null)
  const [deleteSerie, setDeleteSerie] = useState(false)
  const [deleteIds, setDeleteIds] = useState<string[]>([])
  const [savingDelete, setSavingDelete] = useState(false)

  // Modal de pagamento (transferência)
  const [pagarOpen, setPagarOpen] = useState(false)
  const [pagarFatura, setPagarFatura] = useState<FaturaCompetencia | null>(null)
  const [contasCorrentes, setContasCorrentes] = useState<Array<{ id: string; nome: string }>>([])
  const [pagarOrigem, setPagarOrigem] = useState('')
  const [pagarValor, setPagarValor] = useState('')
  const [pagarData, setPagarData] = useState('')
  const [savingPagar, setSavingPagar] = useState(false)

  // Modal de liquidação (fatura inteira ou seleção) — a data de quitação é
  // escolhida NO MODAL (refinamento Fábio 01/11: liquidou direto sem pedir
  // data porque a toolbar vinha preenchida com hoje).
  const [liquidarOpen, setLiquidarOpen] = useState(false)
  const [liquidarFatura, setLiquidarFatura] = useState<FaturaCompetencia | null>(null)
  const [liquidarModo, setLiquidarModo] = useState<'fatura' | 'selecao'>('fatura')
  const [liquidarData, setLiquidarData] = useState('')
  const [savingLiquidar, setSavingLiquidar] = useState(false)

  // Modal de estorno
  const [estornarOpen, setEstornarOpen] = useState(false)
  const [estornarFatura, setEstornarFatura] = useState<FaturaCompetencia | null>(null)
  const [savingEstornar, setSavingEstornar] = useState(false)

  // Conciliação interna da fatura (Caminho A)
  const [savingConciliar, setSavingConciliar] = useState(false)

  // Recalcular fatura: key da fatura em recálculo (spinner + anti duplo clique)
  const [recalcKey, setRecalcKey] = useState<string | null>(null)

  const loadData = useCallback(async () => {
    setLoading(true)
    setLoadError(false)
    try {
      const [cartoes, lans, correntes, fls, paresPgto] = await Promise.all([
        fetchContasCartao(),
        fetchLancamentosFaturas(),
        pb.collection('contas_pagamento').getFullList({
          filter: "tipo = 'Conta Corrente' && ativo = true",
          sort: 'nome',
          requestKey: null,
        }),
        fetchFiliais(),
        pb.collection('lancamentos').getFullList({
          filter:
            'transferencia_id != "" && natureza = "Credito" && conta_pagamento != "" && conta_pagamento != null',
          sort: '-data',
          // A tela lê só transferencia_id, conta_pagamento, data e conciliado
          // deste fetch (monta `paresPagamento`). Trazer o registro inteiro era
          // 75 campos × N linhas para descartar 71.
          fields: 'id,transferencia_id,conta_pagamento,data,conciliado',
          requestKey: null,
        }),
      ])
      setContas(cartoes)
      setLancamentos(lans)
      setFiliais(fls)
      setContasCorrentes(correntes.map((c) => ({ id: c.id, nome: c.nome })))
      setParesPagamento(
        paresPgto.map((l) => ({
          transferenciaId: String(l.transferencia_id || ''),
          contaId: String(l.conta_pagamento || ''),
          data: String(l.data || ''),
          conciliado: Boolean(l.conciliado),
        })),
      )
    } catch (err) {
      console.error('[Faturas] loadData:', err)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData()
  }, [loadData])

  /* RECORTE DE FILIAL (pedido do dono): filtra a matéria-prima ANTES da
     agregação — cada fatura (cartão × competência) passa a somar só as
     parcelas da filial escolhida, e o cabeçalho (FALTA PAGAR / JÁ PAGO /
     TOTAL DO PERÍODO) recalcula junto, porque deriva de `faturas`.
     'todas' = sem recorte (comportamento de hoje, preservado). */
  const lancamentosRecorte = useMemo(() => {
    if (filtroFilial === 'todas') return lancamentos
    return lancamentos.filter((l) => String(l.filial || '') === filtroFilial)
  }, [lancamentos, filtroFilial])

  const faturas = useMemo(
    () => agregarFaturas(lancamentosRecorte, contas),
    [lancamentosRecorte, contas],
  )

  /*--------- janela de 3 meses (-1 / atual / +1) ---------
    Competencia no formato "AAAAMM" (ex.: "202611").
    A janela e calculada a partir do MES CORRENTE em America/Sao_Paulo, nao do
    fuso do servidor: um deploy em UTC adiantaria o mes na virada e esconderia
    a fatura do mes certo (mesma licao da regra de data do Hades). */
  const janelaMeses = useMemo(() => {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    })
    const [anoStr, mesStr] = fmt.format(new Date()).split('-')
    const ano = Number(anoStr)
    const mes = Number(mesStr) // 1..12
    const meses: string[] = []
    for (const delta of [-1, 0, 1]) {
      const d = new Date(ano, mes - 1 + delta, 1)
      // FORMato do dominio: YYYY-MM (com hifen), o mesmo de
      // `competenciaDeData` em services/faturas. Ja errei aqui gerando YYYYMM,
      // que nao casa com nenhuma fatura e esconde a tela inteira.
      meses.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
    }
    return meses
  }, [])

  // Mes atual no formato do dominio (YYYY-MM), para a regra "atual aberto".
  const mesAtual = useMemo(() => {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
    })
    return fmt.format(new Date()) // "2026-11"
  }, [])

  const naJanela = (competencia: string) => janelaMeses.includes(competencia)

  const faturasNaJanela = useMemo(() => {
    if (janela === 'todos' || filtroCompetencia !== 'todas') return faturas
    return faturas.filter((f) => naJanela(f.competencia))
  }, [faturas, janela, filtroCompetencia, janelaMeses])

  const faturasFiltradas = useMemo(() => {
    return faturasNaJanela.filter((f) => {
      if (filtroCartao !== 'todas' && f.contaId !== filtroCartao) return false
      if (filtroCompetencia !== 'todas' && f.competencia !== filtroCompetencia) return false
      if (filtroEstado !== 'todos' && f.estado !== filtroEstado) return false
      return true
    })
  }, [faturasNaJanela, filtroCartao, filtroCompetencia, filtroEstado])

  /* Paginacao da lista. O agrupamento por competencia acontece DEPOIS do
     recorte da pagina: paginar por fatura (20) mantem a pagina previsivel,
     e um grupo que atravessa a fronteira simplesmente aparece nos dois lugares
     com o total do MES INTEIRO — que e o numero correto a exibir. */
  const totalPaginas = Math.max(1, Math.ceil(faturasFiltradas.length / porPagina))
  const paginaAtual = Math.min(Math.max(1, pagina), totalPaginas)
  const inicioPagina = (paginaAtual - 1) * porPagina
  const faturasDaPagina = faturasFiltradas.slice(inicioPagina, inicioPagina + porPagina)

  // Volta para a pagina 1 sempre que o recorte muda.
  useEffect(() => {
    setPagina(1)
  }, [filtroCartao, filtroCompetencia, filtroEstado, filtroFilial, janela, porPagina])

  const filiaisById = useMemo(() => {
    const map = new Map<string, Filial>()
    for (const f of filiais) map.set(f.id, f)
    return map
  }, [filiais])

  function filialDe(l: Lancamento): { nome: string; cor: string } {
    const raw = l.filial ? String(l.filial) : ''
    const f = filiaisById.get(raw)
    return { nome: f?.nome || raw || '—', cor: String(f?.cor_identificacao || '') }
  }
  // Total da seleção corrente (itens marcados na fatura aberta)
  const totalSelecao = useMemo(() => {
    let soma = 0
    for (const id of selecionados) {
      const l = lancamentos.find((x) => x.id === id)
      if (l) soma += Number(l.valor || 0)
    }
    return soma
  }, [selecionados, lancamentos])

  /* Agrupamento por competencia DENTRO DA PAGINA.
     O total do cabecalho e sempre o do MES INTEIRO no recorte filtrado (nao so
     o da pagina): o cabecalho responde "quanto saiu em outubro", e esse numero
     nao pode mudar ao trocar de pagina. */
  const totaisPorCompetencia = useMemo(() => {
    const mapa = new Map<string, { total: number; qtd: number }>()
    for (const f of faturasFiltradas) {
      const g = mapa.get(f.competencia)
      if (g) {
        g.total += f.total
        g.qtd += 1
      } else {
        mapa.set(f.competencia, { total: f.total, qtd: 1 })
      }
    }
    return mapa
  }, [faturasFiltradas])

  /* Padrao de recolhimento: SO o mes atual aberto.
     Roda quando a lista de meses visiveis muda (troca de janela, filtro ou
     pagina). Zera o estado manual e fecha tudo, menos o mes corrente — assim o
     padrao vale a cada troca de recorte e o usuario nao herda um recolhimento
     aleatorio de uma consulta anterior. */
  const chaveMeses = useMemo(
    () =>
      Array.from(new Set(faturasFiltradas.map((f) => f.competencia)))
        .sort()
        .join(','),
    [faturasFiltradas],
  )

  useEffect(() => {
    const todos = chaveMeses ? chaveMeses.split(',') : []
    setMesesFechados(new Set(todos.filter((c) => c !== mesAtual)))
  }, [chaveMeses, mesAtual])

  const gruposPorCompetencia = useMemo(() => {
    const mapa = new Map<
      string,
      { competencia: string; faturas: FaturaCompetencia[]; total: number; qtd: number }
    >()
    for (const f of faturasDaPagina) {
      const mes = totaisPorCompetencia.get(f.competencia) || { total: f.total, qtd: 1 }
      const g = mapa.get(f.competencia)
      if (g) {
        g.faturas.push(f)
      } else {
        mapa.set(f.competencia, {
          competencia: f.competencia,
          faturas: [f],
          total: mes.total,
          qtd: mes.qtd,
        })
      }
    }
    return Array.from(mapa.values())
  }, [faturasDaPagina, totaisPorCompetencia])

  // Resumo: saldo em aberto é o número que paga a conta (hero, A4 L Vinci)
  const resumo = useMemo(() => {
    const abertas = faturas.filter((f) => f.estado !== 'Paga')
    return {
      qtdFaturas: faturas.length,
      qtdAbertas: abertas.length,
      saldoTotal: abertas.reduce((acc, f) => acc + f.saldoAberto, 0),
      totalGeral: faturas.reduce((acc, f) => acc + f.total, 0),
    }
  }, [faturas])

  const paresPorFatura = useMemo(() => {
    const map = new Map<
      string,
      Array<{ transferenciaId: string; data: string; conciliado: boolean }>
    >()
    for (const f of faturasFiltradas) {
      const pares = paresPagamento
        .filter((p) => p.contaId === f.contaId && (p.data || '').slice(0, 7) === f.competencia)
        .map((p) => ({
          transferenciaId: p.transferenciaId,
          data: p.data,
          conciliado: !!p.conciliado,
        }))
      map.set(f.key, pares)
    }
    return map
  }, [faturasFiltradas, paresPagamento])

  const faturaConciliada = (key: string): boolean => {
    const pares = paresPorFatura.get(key) || []
    return pares.length > 0 && pares.every((p) => p.conciliado)
  }

  const itensDaFatura = (f: FaturaCompetencia): Lancamento[] =>
    ordenarItens(lancamentosDaFatura(lancamentosRecorte, contas, f), sortCampo, sortDir)

  /**
   * Renderiza UMA linha de item da fatura. Extraído para ser reusado tanto na
   * linha avulsa quanto dentro de um grupo de lote (Fábio, 16/11/2026).
   */
  const renderLinhaItem = (l: Lancamento, indentado: boolean, itensDoContexto: Lancamento[]) => {
    const fil = filialDe(l)
    const ft = filialTint(fil.cor)
    return (
      // Linhas DENSAS (Fábio, 16/11/2026): py-1 e text-xs para caber mais
      // lançamentos por tela. Antes o padding padrão do TableCell (p-4) dava
      // ~56px por linha; com py-1 + h-8 fica ~32px — quase o dobro na tela.
      <TableRow key={l.id} className={cn('h-8 [&>td]:py-1 [&>td]:px-2', indentado && 'bg-white')}>
        <TableCell className={indentado ? 'pl-6' : 'w-8'}>
          <Checkbox
            checked={selecionados.has(l.id)}
            onCheckedChange={() => toggleItem(l.id)}
            disabled={l.liquidado}
            aria-label={`Selecionar ${l.id}`}
            className="h-3.5 w-3.5"
          />
        </TableCell>
        <TableCell className="tabular-nums whitespace-nowrap text-xs">
          {formatDateBR(l.vencimento || l.data)}
        </TableCell>
        <TableCell className="tabular-nums text-xs">{parcelaLabel(l)}</TableCell>
        <TableCell className="max-w-64 truncate text-xs">{favorecidoNome(l)}</TableCell>
        <TableCell className="max-w-56 truncate text-xs">{rubricaNome(l)}</TableCell>
        <TableCell>
          <span
            className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium"
            style={{ background: ft.bg, color: ft.fg, border: `1px solid ${ft.bd}` }}
          >
            {fil.nome}
          </span>
        </TableCell>
        <TableCell className="tabular-nums whitespace-nowrap text-xs">
          {formatDateBR(l.data_competencia || l.data)}
        </TableCell>
        <TableCell className="text-right font-medium tabular-nums text-xs whitespace-nowrap">
          {formatBRL(l.valor)}
        </TableCell>
        <TableCell>
          {l.liquidado ? (
            <Badge
              variant="outline"
              className="bg-emerald-50 border-emerald-300 text-emerald-700 h-5 px-1.5 text-[10px]"
            >
              Liq.
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="bg-amber-50 border-amber-300 text-amber-700 h-5 px-1.5 text-[10px]"
            >
              Aberto
            </Badge>
          )}
        </TableCell>
        <TableCell className="text-right">
          <div className="flex gap-0 justify-end">
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              onClick={() => {
                setEditTarget(l)
                setEditValor(formatBRL(l.valor).replace('R$', '').trim())
                setEditVencimento((l.vencimento || l.data || '').slice(0, 10))
                setEditOpen(true)
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="h-6 w-6"
              onClick={() => {
                setDeleteTarget(l)
                setDeleteSerie(false)
                setDeleteIds(
                  itensDoContexto
                    .filter((x) => x.lote_id && x.lote_id === l.lote_id)
                    .map((x) => x.id),
                )
                setDeleteOpen(true)
              }}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        </TableCell>
      </TableRow>
    )
  }

  /**
   * Agrupa os itens da fatura por `lote_id` (Fábio, 16/11/2026).
   *
   * ANTES cada lançamento era uma linha: uma NF com 15 itens (Assaí 147194)
   * aparecia como 15 linhas soltas na fatura do cartão, sem nada que as unisse.
   *
   * AGORA os itens do mesmo lote saem num grupo expansível — a nota inteira numa
   * linha, os itens ao expandir. Lançamento sem lote (manual, avulso) continua
   * como linha própria, que é o correto para ele.
   */
  type GrupoFatura =
    | { tipo: 'item'; item: Lancamento }
    | { tipo: 'lote'; lote: string; itens: Lancamento[]; total: number; liquidados: number }

  // Estado dos grupos expandidos da fatura (lote -> aberto).
  const [gruposAbertos, setGruposAbertos] = useState<Set<string>>(new Set())
  const toggleGrupo = (lote: string) => {
    setGruposAbertos((prev) => {
      const next = new Set(prev)
      if (next.has(lote)) next.delete(lote)
      else next.add(lote)
      return next
    })
  }

  const agruparPorLote = (itens: Lancamento[]): GrupoFatura[] => {
    const grupos = new Map<string, { itens: Lancamento[]; total: number; liquidados: number }>()
    const soltos: GrupoFatura[] = []
    for (const it of itens) {
      const lote = String(it.lote_id || '').trim()
      if (!lote) {
        soltos.push({ tipo: 'item', item: it })
        continue
      }
      if (!grupos.has(lote)) grupos.set(lote, { itens: [], total: 0, liquidados: 0 })
      const g = grupos.get(lote)!
      g.itens.push(it)
      g.total += Math.abs(Number(it.valor || 0)) || 0
      if (it.liquidado) g.liquidados++
    }

    const saida: GrupoFatura[] = []
    grupos.forEach((g, lote) => {
      if (g.itens.length === 1) {
        // lote de 1 item não vale agrupar: mostra como linha simples
        saida.push({ tipo: 'item', item: g.itens[0] })
      } else {
        saida.push({ tipo: 'lote', lote, itens: g.itens, total: g.total, liquidados: g.liquidados })
      }
    })
    saida.push(...soltos)

    // ordena pelo primeiro item de cada grupo, mantendo o critério da tabela
    const referencia = (g: GrupoFatura): Lancamento => (g.tipo === 'item' ? g.item : g.itens[0])
    saida.sort((a, b) => {
      const ia = referencia(a)
      const ib = referencia(b)
      const da = String(ia.vencimento || ia.data || '').slice(0, 10)
      const db = String(ib.vencimento || ib.data || '').slice(0, 10)
      if (da !== db) return da < db ? -1 : 1
      return favorecidoNome(ia).localeCompare(favorecidoNome(ib), 'pt-BR')
    })
    return saida
  }

  const abrirLiquidarFatura = (f: FaturaCompetencia) => {
    setLiquidarModo('fatura')
    setLiquidarFatura(f)
    setLiquidarData('')
    setLiquidarOpen(true)
  }

  const abrirLiquidarSelecao = (f: FaturaCompetencia) => {
    setLiquidarModo('selecao')
    setLiquidarFatura(f)
    setLiquidarData('')
    setLiquidarOpen(true)
  }

  const abrirPagar = (f: FaturaCompetencia) => {
    setPagarFatura(f)
    setPagarOrigem('')
    setPagarValor(formatBRL(f.saldoAberto).replace('R$', '').trim())
    setPagarData('')
    setPagarOpen(true)
  }

  const abrirEstornar = (f: FaturaCompetencia) => {
    setEstornarFatura(f)
    setEstornarOpen(true)
  }

  const salvarEdicao = async () => {
    if (!editTarget) return
    const valorNovo = parseCurrencyInput(editValor)
    if (!(valorNovo > 0)) {
      toast({ title: 'Informe um valor válido', variant: 'destructive' })
      return
    }
    setSavingEdit(true)
    try {
      await updateLancamento(editTarget.id, {
        valor: valorNovo,
        vencimento: editVencimento || undefined,
      })
      toast({ title: 'Lançamento atualizado' })
      setEditOpen(false)
      setEditTarget(null)
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao atualizar',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingEdit(false)
    }
  }

  const confirmarExclusao = async () => {
    if (!deleteTarget) return
    setSavingDelete(true)
    try {
      const ids = deleteSerie && deleteIds.length > 0 ? deleteIds : [deleteTarget.id]
      for (const id of ids) {
        await deleteLancamento(id)
      }
      toast({ title: ids.length > 1 ? 'Série excluída' : 'Lançamento excluído' })
      setDeleteOpen(false)
      setDeleteTarget(null)
      setSelecionados(new Set())
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao excluir',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingDelete(false)
    }
  }

  const salvarPagar = async () => {
    if (!pagarFatura) return
    const valor = parseCurrencyInput(pagarValor)
    if (!(valor > 0)) {
      toast({ title: 'Informe um valor válido', variant: 'destructive' })
      return
    }
    if (!pagarOrigem) {
      toast({ title: 'Selecione a conta de origem', variant: 'destructive' })
      return
    }
    if (!pagarData) {
      toast({ title: 'Informe a data do pagamento', variant: 'destructive' })
      return
    }
    setSavingPagar(true)
    try {
      await pb.send('/backend/v1/transferencia-conta', {
        method: 'POST',
        body: JSON.stringify({
          origem: pagarOrigem,
          destino: pagarFatura.contaId,
          valor,
          data: pagarData,
        }),
      })
      toast({ title: 'Transferência criada' })
      setPagarOpen(false)
      setPagarFatura(null)
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao pagar fatura',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingPagar(false)
    }
  }

  const salvarLiquidar = async () => {
    if (!liquidarFatura) return
    if (!liquidarData) {
      toast({ title: 'Informe a data de quitação', variant: 'destructive' })
      return
    }
    setSavingLiquidar(true)
    try {
      const itens = itensDaFatura(liquidarFatura)
      const alvos =
        liquidarModo === 'selecao'
          ? itens.filter((l) => !l.liquidado && selecionados.has(l.id))
          : itens.filter((l) => !l.liquidado)
      if (alvos.length === 0) {
        toast({ title: 'Nenhum item em aberto para liquidar' })
        setLiquidarOpen(false)
        return
      }
      // A conta de liquidação é o PRÓPRIO cartão da fatura (cenário 1, v0.0.1510):
      // a fatura é a dívida e a quitação é registrada nela; o caixa só se move na
      // transferência banco→cartão. Sem este campo o backend recusa com
      // "Conta de liquidação não informada." (regressão da refatoração de 16/11).
      await liquidarLancamentosBatch(
        alvos.map((l) => l.id),
        {
          liquidado: true,
          data_liquidacao: liquidarData,
          conta_liquidacao: liquidarFatura.contaId,
        },
      )
      toast({ title: `${alvos.length} item(ns) liquidado(s)` })
      setLiquidarOpen(false)
      setSelecionados(new Set())
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao liquidar',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingLiquidar(false)
    }
  }

  const confirmarEstorno = async () => {
    if (!estornarFatura) return
    setSavingEstornar(true)
    try {
      const pares = paresPorFatura.get(estornarFatura.key) || []
      if (pares.length === 0) {
        toast({ title: 'Nenhum pagamento de fatura para estornar', variant: 'destructive' })
        setEstornarOpen(false)
        return
      }
      for (const p of pares) {
        await pb.send('/backend/v1/estornar-transferencia', {
          method: 'POST',
          body: JSON.stringify({ transferencia_id: p.transferenciaId }),
        })
      }
      toast({ title: 'Estorno concluído — itens reabertos' })
      setEstornarOpen(false)
      setEstornarFatura(null)
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao estornar',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingEstornar(false)
    }
  }

  const conciliarFaturaClick = async (f: FaturaCompetencia) => {
    setSavingConciliar(true)
    try {
      const res = await conciliarFatura(f.contaId, f.competencia)
      toast({ title: res.message || 'Fatura conciliada' })
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao conciliar',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingConciliar(false)
    }
  }

  const desconciliarFaturaClick = async (f: FaturaCompetencia) => {
    setSavingConciliar(true)
    try {
      const res = await conciliarFatura(f.contaId, f.competencia, 'desconciliar')
      toast({ title: res.message || 'Fatura desconciliada' })
      await loadData()
    } catch (err) {
      toast({
        title: 'Erro ao desconciliar',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setSavingConciliar(false)
    }
  }

  // Recalcular fatura (pedido do Fábio): refaz o fetch da fonte da verdade
  // (lancamentos de cartão) e re-agrega — a fatura é derivada, não armazenada.
  // Idempotente: só recarrega, não toca em conciliação nem em fluxos existentes.
  const recalcularFatura = async (f: FaturaCompetencia) => {
    if (recalcKey) return // anti duplo clique
    setRecalcKey(f.key)
    try {
      // Recalcula a fatura alvo + a tela inteira (cartões e lançamentos
      // vigentes), reconstruindo total, composição, estado e cards do topo.
      const [cartoes, lans] = await Promise.all([fetchContasCartao(), fetchLancamentosFaturas()])
      setContas(cartoes)
      setLancamentos(lans)
      const novaFatura = agregarFaturas(lans, cartoes).find((x) => x.key === f.key)
      if (!novaFatura) {
        toast({ title: 'Fatura sem lançamentos — a lista foi atualizada' })
      } else {
        toast({
          title: 'Fatura recalculada',
          description: `${novaFatura.qtdItens} lançamento(s) · ${formatBRL(novaFatura.total)}`,
        })
      }
      setSelecionados(new Set())
    } catch (err) {
      toast({
        title: 'Erro ao recalcular fatura',
        description: extrairMensagemErro(err),
        variant: 'destructive',
      })
    } finally {
      setRecalcKey(null)
    }
  }

  const alternarSort = (
    campo: 'vencimento' | 'favorecido' | 'filial' | 'competencia' | 'valor',
  ) => {
    if (sortCampo === campo) setSortDir(sortDir === 'asc' ? 'desc' : 'asc')
    else {
      setSortCampo(campo)
      setSortDir('asc')
    }
  }

  const toggleItem = (id: string) => {
    const next = new Set(selecionados)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelecionados(next)
  }

  const toggleTodos = (itens: Lancamento[]) => {
    const abertos = itens.filter((l) => !l.liquidado)
    const todosSelecionados = itens.length > 0 && itens.every((l) => selecionados.has(l.id))
    if (todosSelecionados) {
      setSelecionados(new Set())
    } else {
      const next = new Set(selecionados)
      for (const l of abertos) next.add(l.id)
      setSelecionados(next)
    }
  }

  const faturaAberta = faturasFiltradas.find((f) => f.key === faturaAbertaKey) || null

  return (
    /* Padding horizontal ZERO: com `p-4 md:p-6` o botao de acao ficava 24px
       para dentro da borda do conteudo, enquanto nas outras telas ele encosta
       na mesma linha que o titulo. Padding vertical continua. */
    <div className="w-full space-y-4 py-4 md:py-6 px-0">
      {/* Cabeçalho */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Faturas de Cartão</h1>
          <p className="text-xs text-muted-foreground mt-1">
            Lente sobre /lancamentos — agrupa por conta cartão × competência do vencimento. A
            criação é exclusividade de /lancamentos.
          </p>
        </div>
        {/* ACAO PRINCIPAL EM TINTA SOLIDA. Aqui estava `variant="outline"`, que
            e a forma de acao SECUNDARIA — era este o desvio de padrao. Segue o
            mesmo tratamento de "Novo Compromisso", "Nova Conta", "Novo Template"
            e "Novo Ambiente": bg-primary, texto Papel, 32px, canto reto. */}
        <Button
          onClick={() => navigate('/lancamentos')}
          className="h-8 shrink-0 gap-1.5 rounded-sm text-xs font-medium"
        >
          <Plus className="h-3.5 w-3.5" /> Ir para Lançamentos
        </Button>
      </div>

      {/* Resumo. "Total geral" era ambiguo: parecia dizer que o total do periodo
          e 125.503,16, quando na verdade a soma inclui faturas JA PAGAS. Os dois
          numeros sao coisas diferentes e agora dizem isso: o que falta pagar e
          quanto o periodo somou. A diferenca entre eles e exatamente o que ja
          foi quitado. */}
      {/* RESUMO EM UMA FAIXA (nao 3 cartoes). Três Cards de 100px de altura cada
          para três números curtos era o principal responsável pela tela
          "esparramada": ~330px de altura antes de o usuário ver a primeira
          fatura. Numa faixa, o mesmo dado ocupa ~60px e o número hero mantém
          o tamanho grande que o destaca. */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-sm border border-border bg-card px-4 py-2.5">
        <div className="flex items-baseline gap-2">
          <span className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
            Falta pagar
          </span>
          <span className="text-xl font-bold text-amber-700 tabular-nums">
            {formatBRL(resumo.saldoTotal)}
          </span>
          <span className="text-[11px] text-muted-foreground">{resumo.qtdAbertas} em aberto</span>
        </div>
        <div className="h-6 w-px bg-border hidden sm:block" />
        <div className="flex items-baseline gap-2">
          <span className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
            Já pago
          </span>
          <span className="text-sm font-semibold text-emerald-700 tabular-nums">
            {formatBRL(resumo.totalGeral - resumo.saldoTotal)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            {resumo.qtdFaturas - resumo.qtdAbertas} paga(s)
          </span>
        </div>
        <div className="h-6 w-px bg-border hidden sm:block" />
        <div className="flex items-baseline gap-2">
          <span className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
            Total do período
          </span>
          <span className="text-sm font-semibold tabular-nums">{formatBRL(resumo.totalGeral)}</span>
          <span className="text-[11px] text-muted-foreground">{resumo.qtdFaturas} fatura(s)</span>
        </div>
      </div>

      {/* FILTROS — uma linha, controles em 32px (padrao Grafite).
          Antes era um Card com 3 campos rotulados empilhados (~110px). */}
      <div className="bg-card flex flex-wrap items-center gap-2 px-3 py-2 rounded-sm border border-border">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.05em] text-muted-foreground">
          Janela
        </span>
        <Select
          value={janela}
          onValueChange={(v) => {
            setJanela(v as 'auto' | 'todos')
            setFiltroCompetencia('todas')
          }}
        >
          <SelectTrigger
            className="h-8 w-[210px] rounded-sm border-border bg-card text-xs"
            aria-label="Janela de meses"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="auto">
              3 meses ({janelaMeses.map((m) => competenciaLabel(m)).join(' · ')})
            </SelectItem>
            <SelectItem value="todos">Todos os meses</SelectItem>
          </SelectContent>
        </Select>

        <Select value={filtroCartao} onValueChange={setFiltroCartao}>
          <SelectTrigger
            className="h-8 w-[170px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por cartão"
          >
            <SelectValue placeholder="Todas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todos os cartões</SelectItem>
            {contas.map((c) => (
              <SelectItem key={c.id} value={c.id}>
                {c.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={filtroCompetencia} onValueChange={setFiltroCompetencia}>
          <SelectTrigger
            className="h-8 w-[150px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por competência"
          >
            <SelectValue placeholder="Todas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Toda competência</SelectItem>
            {Array.from(new Set(faturas.map((f) => f.competencia)))
              .sort()
              .reverse()
              .map((comp) => (
                <SelectItem key={comp} value={comp}>
                  {competenciaLabel(comp)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>

        <Select value={filtroEstado} onValueChange={setFiltroEstado}>
          <SelectTrigger
            className="h-8 w-[130px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por estado"
          >
            <SelectValue placeholder="Todos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todo estado</SelectItem>
            {Object.entries(ESTADO_BADGE).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* FILIAL — espaço ao lado de "Todo estado" circulado pelo dono.
            Mesmo padrão visual dos demais (Select 32px); opções vêm de
            fetchFiliais (já carregadas em loadData p/ os badges). */}
        <Select value={filtroFilial} onValueChange={setFiltroFilial}>
          <SelectTrigger
            className="h-8 w-[170px] rounded-sm border-border bg-card text-xs"
            aria-label="Filtrar por filial"
          >
            <SelectValue placeholder="Todas" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todas">Todas as filiais</SelectItem>
            {filiais.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.nome}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <span className="ml-auto text-[11px] text-muted-foreground tabular-nums">
          {faturasFiltradas.length} de {faturas.length} fatura(s)
        </span>
      </div>

      {loading && (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            Carregando…
          </CardContent>
        </Card>
      )}
      {!loading && loadError && (
        <Card>
          <CardContent className="p-8 text-center">
            <p className="text-sm text-red-600">Erro ao carregar dados.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => loadData()}>
              <RefreshCw className="mr-2 h-4 w-4" /> Tentar novamente
            </Button>
          </CardContent>
        </Card>
      )}

      {!loading && !loadError && faturasFiltradas.length === 0 && (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 p-8 text-center">
            <CreditCard className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-medium">Nenhuma fatura com esses filtros</p>
            <p className="text-xs text-muted-foreground">
              Ajuste os filtros ou limpe-os para ver todas as faturas.
            </p>
            <Button
              variant="outline"
              size="sm"
              className="mt-2"
              onClick={() => {
                setFiltroCartao('todas')
                setFiltroCompetencia('todas')
                setFiltroEstado('todos')
                setFiltroFilial('todas')
              }}
            >
              Limpar filtros
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Lista de faturas — AGRUPADA POR COMPETENCIA (aprovado 20/11).
          As faturas ja vinham ordenadas por competencia; o cabecalho de mes
          responde "quanto saiu em outubro" antes de o usuario somar de cabeca,
          e da uma ancora visual para rolar numa lista longa. */}
      {!loading && !loadError && (
        <div className="rounded-sm border border-border bg-card overflow-hidden">
          {gruposPorCompetencia.map((g) => (
            <div key={g.competencia}>
              {/* BARRA DO MES = BOTAO (20/11/2026). Recolhe/abre o bloco da
                  competencia. Padrao: mes atual aberto, demais recolhidos.
                  `bg-muted/50` nao existe no CSS gerado (opacidade sobre token
                  de cor solida nao vira classe) — cinza-literal. */}
              {(() => {
                const mesFechado = mesesFechados.has(g.competencia)
                const eMesAtual = g.competencia === mesAtual
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => alternarMes(g.competencia)}
                      aria-expanded={!mesFechado}
                      aria-label={`${mesFechado ? 'Abrir' : 'Recolher'} ${competenciaLabel(g.competencia)}`}
                      className={cn(
                        'w-full flex items-center justify-between gap-2 bg-[#f2f3f5] border-b border-border px-3 py-1.5 cursor-pointer hover:bg-[#e9ebee] transition-colors text-left',
                        eMesAtual && 'bg-[#e4e7ea]',
                      )}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        {mesFechado ? (
                          <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" />
                        )}
                        <span
                          className={cn(
                            'text-[10.5px] font-semibold uppercase tracking-[0.05em]',
                            eMesAtual ? 'text-foreground' : 'text-muted-foreground',
                          )}
                        >
                          {competenciaLabel(g.competencia)}
                        </span>
                        {eMesAtual && (
                          <span className="text-[9.5px] uppercase tracking-[0.04em] text-muted-foreground border border-border px-1 py-0 leading-[14px]">
                            atual
                          </span>
                        )}
                      </span>
                      <span className="text-[10.5px] text-muted-foreground tabular-nums shrink-0">
                        {g.qtd} fatura(s) · {formatBRL(g.total)}
                        {g.faturas.length < g.qtd && (
                          <span className="ml-1 opacity-70">({g.faturas.length} nesta página)</span>
                        )}
                      </span>
                    </button>
                    {!mesFechado &&
                      g.faturas.map((f) => {
                        const itens = itensDaFatura(f)
                        const isOpen = faturaAbertaKey === f.key
                        const badge = ESTADO_BADGE[f.estado]
                        const pares = paresPorFatura.get(f.key) || []
                        const conciliada = faturaConciliada(f.key)
                        const filiaisIds = Array.from(
                          new Set(itens.map((l) => String(l.filial || '')).filter(Boolean)),
                        )
                        const tint = filialTint(
                          filiaisIds[0]
                            ? filiaisById.get(filiaisIds[0])?.cor_identificacao
                            : undefined,
                        )
                        return (
                          <div
                            key={f.key}
                            className={cn(
                              'border-b border-[#eceef1] last:border-b-0',
                              /* EMPILHAMENTO (Fábio, 20/11): ao expandir, os lancamentos
                         pareciam "quase empilhados na fatura abaixo" porque a
                         fatura aberta nao tinha moldura propria — o bloco de
                         itens encostava no topo da proxima fatura e as duas
                         liam como uma coisa so.
                         Agora: fundo cinza-literal + barra de 2px a esquerda.
                         NAO usar `bg-muted/20` nem `border-l-foreground/40`:
                         opacidade sobre token de cor SOLIDA nao gera classe no
                         CSS (mesmo defeito de text-background/70 e bg-muted/60)
                         — a classe existia no markup e nao pintava nada. */
                              /* `.fatura-aberta` vive no main.css com !important: valor
                         arbitrario do Tailwind depende do JIT gerar a classe e
                         ja vimos `bg-muted/20` existir no markup e NAO no CSS.
                         A regra tambem da o respiro no pe do bloco. */
                              isOpen && 'fatura-aberta',
                            )}
                          >
                            {/* LINHA COMPACTA (44px). Antes cada fatura era um Card com 5
                    botoes de texto empilhados ao lado do valor — em 116 linhas
                    isso virava 700 botoes e 11.184px de rolagem. Agora o dado
                    vem primeiro (cartao · competencia · estado · valor) e as
                    acoes existem como icones de 24px com title, no hover. */}
                            <div className="flex items-center gap-2 px-3 py-2 min-h-[44px] group hover:bg-[#f7f8fa] transition-colors">
                              <button
                                type="button"
                                className="flex items-center gap-2 text-left flex-1 min-w-0"
                                aria-expanded={isOpen}
                                onClick={() => {
                                  setSelecionados(new Set())
                                  setFaturaAbertaKey(isOpen ? null : f.key)
                                }}
                              >
                                {isOpen ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                )}
                                <span
                                  className="rounded px-1.5 py-0.5 text-[11px] font-medium shrink-0 whitespace-nowrap"
                                  style={{
                                    background: tint.bg,
                                    color: tint.fg,
                                    border: `1px solid ${tint.bd}`,
                                  }}
                                >
                                  {filiaisIds
                                    .map((id) => filiaisById.get(id)?.nome || id)
                                    .join(' + ')}
                                </span>
                                <CardTitle className="text-base">
                                  {competenciaLabel(f.competencia)}
                                </CardTitle>
                                <Badge
                                  variant="outline"
                                  className={cn('shrink-0', badge.className)}
                                  title={badge.title}
                                >
                                  {badge.label}
                                </Badge>
                                {f.qtdAbertos > 0 && (
                                  <span className="text-xs text-muted-foreground">
                                    {f.qtdAbertos} em aberto
                                  </span>
                                )}
                              </button>
                              {/* LARGURAS FIXAS (Fabio, 20/11/2026): o valor e o
                                  bloco de acoes eram dimensionados pelo CONTEUDO.
                                  Como "Liquidar" so aparece quando ha item em
                                  aberto, o bloco de acoes media 4 ou 5 icones
                                  conforme a fatura — e o valor, ancorado nele,
                                  bailava entre 1017 e 1046px (29px de variacao).
                                  Agora o valor tem largura fixa e o bloco de
                                  acoes tem largura fixa para 5 icones; a coluna
                                  fica alinhada em todas as linhas, pagas ou nao. */}
                              <div className="flex items-center gap-2 shrink-0">
                                <span className="text-sm font-semibold tabular-nums whitespace-nowrap text-right w-[110px]">
                                  {formatBRL(f.total)}
                                </span>
                                {/* ACOES como icones de 24px, aparecendo no hover da linha.
                          Cada uma mantem `title` explicando o efeito — a
                          diferenca entre Pagar e Liquidar e sutil e precisa
                          continuar dita. */}
                                {/* w-[130px] = 5 icones de 24px + 4 gaps de 2px
                                    + o Conciliar fora deste grupo. Largura FIXA
                                    para o valor nao bailar quando "Liquidar"
                                    nao existe (fatura paga). */}
                                <div className="flex items-center gap-0.5 w-[130px] justify-end opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => abrirPagar(f)}
                                    disabled={f.estado === 'Paga'}
                                    title="Pagar = transfere o dinheiro do banco para o cartão"
                                    aria-label={`Pagar fatura ${competenciaLabel(f.competencia)}`}
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  >
                                    <Banknote className="h-3.5 w-3.5" />
                                  </Button>
                                  {f.qtdAbertos > 0 && (
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      onClick={() => abrirLiquidarFatura(f)}
                                      title={`Liquidar = dá baixa nos ${f.qtdAbertos} item(ns) em aberto`}
                                      aria-label={`Liquidar fatura ${competenciaLabel(f.competencia)}`}
                                      className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                    >
                                      <ArrowDownToLine className="h-3.5 w-3.5" />
                                    </Button>
                                  )}
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => recalcularFatura(f)}
                                    disabled={recalcKey !== null}
                                    title="Recalcular = refaz a composição e o total a partir dos lançamentos vigentes"
                                    aria-label={`Recalcular fatura ${competenciaLabel(f.competencia)}`}
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  >
                                    <RefreshCw
                                      className={cn(
                                        'h-3.5 w-3.5',
                                        recalcKey === f.key && 'animate-spin',
                                      )}
                                    />
                                  </Button>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => abrirEstornar(f)}
                                    disabled={pares.length === 0}
                                    title="Estornar = desfaz o pagamento desta fatura"
                                    aria-label={`Estornar fatura ${competenciaLabel(f.competencia)}`}
                                    className="h-6 w-6 text-muted-foreground hover:text-destructive"
                                  >
                                    <Undo2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                                {/* Conciliar fica SEMPRE visivel (nao no hover): e o
                          indicador de estado da fatura — verde quando ja esta
                          conciliada. Esconder estado no hover seria esconder
                          informacao, nao acao. */}
                                {conciliada ? (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => desconciliarFaturaClick(f)}
                                    disabled={savingConciliar}
                                    title="Conciliada — clique para desconciliar"
                                    aria-label={`Fatura ${competenciaLabel(f.competencia)} conciliada`}
                                    className="h-6 w-6 text-emerald-600 hover:text-emerald-700"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  </Button>
                                ) : (
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => conciliarFaturaClick(f)}
                                    disabled={savingConciliar || pares.length === 0}
                                    title="Conciliar fatura = vincular os pagamentos do cartão a esta fatura"
                                    aria-label={`Conciliar fatura ${competenciaLabel(f.competencia)}`}
                                    className="h-6 w-6 text-muted-foreground hover:text-foreground"
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </div>
                            {isOpen && (
                              /* pb-2 = respiro no pe do bloco. Sem ele os ultimos
                         lancamentos encostavam na linha da fatura seguinte e as
                         duas liam como um bloco so (queixa do Fabio, 20/11). */
                              <div className="border-t border-[#eceef1] pb-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
                                  <div className="flex items-center gap-2 text-sm">
                                    <Checkbox
                                      checked={
                                        itens.length > 0 &&
                                        itens.every((l) => selecionados.has(l.id))
                                      }
                                      onCheckedChange={() => toggleTodos(itens)}
                                      aria-label="Selecionar todos"
                                    />
                                    {selecionados.size > 0 && (
                                      <span className="text-muted-foreground">
                                        {selecionados.size} selecionado(s) ·{' '}
                                        {formatBRL(totalSelecao)}
                                      </span>
                                    )}
                                  </div>
                                  {selecionados.size > 0 && (
                                    <Button
                                      size="sm"
                                      onClick={() => abrirLiquidarSelecao(f)}
                                      title="Dá baixa nos itens selecionados (marca como liquidado)"
                                    >
                                      Liquidar seleção ({selecionados.size})
                                    </Button>
                                  )}
                                </div>
                                <div className="overflow-x-auto">
                                  {/* Cabecalho no padrao Grafite. O `bg-background` aqui
                              vencia o `bg-foreground` do ui/table e deixava o
                              thead em Papel com texto Papel — invisivel (mesmo
                              defeito do Kardex). `.grafite-head` fixa tinta +
                              Papel no <table>. Larguras em % com table-fixed
                              (lei do design system), no lugar de min-w-[900px]. */}
                                  <Table className="itens-fatura-tabela grafite-head">
                                    <TableHeader className="sticky top-0 z-10">
                                      <TableRow>
                                        <TableHead className="w-10"></TableHead>
                                        <TableHead className="w-24">
                                          <button
                                            type="button"
                                            className="flex items-center gap-1 hover:text-foreground"
                                            onClick={() => alternarSort('vencimento')}
                                          >
                                            Venc.{' '}
                                            {sortCampo === 'vencimento' &&
                                              (sortDir === 'asc' ? (
                                                <ArrowUp className="h-3 w-3" />
                                              ) : (
                                                <ArrowDown className="h-3 w-3" />
                                              ))}
                                          </button>
                                        </TableHead>
                                        <TableHead className="w-16">Parc.</TableHead>
                                        <TableHead className="w-64">
                                          <button
                                            type="button"
                                            className="flex items-center gap-1 hover:text-foreground"
                                            onClick={() => alternarSort('favorecido')}
                                          >
                                            Favorecido{' '}
                                            {sortCampo === 'favorecido' &&
                                              (sortDir === 'asc' ? (
                                                <ArrowUp className="h-3 w-3" />
                                              ) : (
                                                <ArrowDown className="h-3 w-3" />
                                              ))}
                                          </button>
                                        </TableHead>
                                        <TableHead className="w-56">Rubrica</TableHead>
                                        <TableHead className="w-40">
                                          <button
                                            type="button"
                                            className="flex items-center gap-1 hover:text-foreground"
                                            onClick={() => alternarSort('filial')}
                                          >
                                            Filial{' '}
                                            {sortCampo === 'filial' &&
                                              (sortDir === 'asc' ? (
                                                <ArrowUp className="h-3 w-3" />
                                              ) : (
                                                <ArrowDown className="h-3 w-3" />
                                              ))}
                                          </button>
                                        </TableHead>
                                        <TableHead className="w-24">
                                          <button
                                            type="button"
                                            className="flex items-center gap-1 hover:text-foreground"
                                            onClick={() => alternarSort('competencia')}
                                          >
                                            Comp.{' '}
                                            {sortCampo === 'competencia' &&
                                              (sortDir === 'asc' ? (
                                                <ArrowUp className="h-3 w-3" />
                                              ) : (
                                                <ArrowDown className="h-3 w-3" />
                                              ))}
                                          </button>
                                        </TableHead>
                                        <TableHead className="text-right">
                                          <button
                                            type="button"
                                            className="ml-auto flex items-center gap-1 hover:text-foreground"
                                            onClick={() => alternarSort('valor')}
                                          >
                                            Valor{' '}
                                            {sortCampo === 'valor' &&
                                              (sortDir === 'asc' ? (
                                                <ArrowUp className="h-3 w-3" />
                                              ) : (
                                                <ArrowDown className="h-3 w-3" />
                                              ))}
                                          </button>
                                        </TableHead>
                                        <TableHead className="w-24">Estado</TableHead>
                                        <TableHead className="w-16"></TableHead>
                                      </TableRow>
                                    </TableHeader>
                                    <TableBody>
                                      {agruparPorLote(itens).map((g) => {
                                        // GRUPO POR LOTE (Fábio, 16/11/2026): uma NF com vários
                                        // itens vira UMA linha expansível; os itens aparecem ao
                                        // clicar. Lançamento sem lote segue como linha simples.
                                        if (g.tipo === 'lote') {
                                          const aberto = gruposAbertos.has(g.lote)
                                          return (
                                            <>
                                              <TableRow
                                                key={`lote-${g.lote}`}
                                                className="bg-stone-50/60 h-8 [&>td]:py-1 [&>td]:px-2 cursor-pointer hover:bg-stone-100/70"
                                              >
                                                <TableCell>
                                                  <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    className="h-6 w-6"
                                                    onClick={() => toggleGrupo(g.lote)}
                                                    aria-label={
                                                      aberto ? 'Recolher nota' : 'Expandir nota'
                                                    }
                                                  >
                                                    {aberto ? (
                                                      <ChevronDown className="h-3.5 w-3.5" />
                                                    ) : (
                                                      <ChevronRight className="h-3.5 w-3.5" />
                                                    )}
                                                  </Button>
                                                </TableCell>
                                                <TableCell className="tabular-nums">
                                                  {formatDateBR(
                                                    g.itens[0].vencimento || g.itens[0].data,
                                                  )}
                                                </TableCell>
                                                <TableCell className="tabular-nums">
                                                  {parcelaLabel(g.itens[0])}
                                                </TableCell>
                                                <TableCell className="max-w-64 truncate font-medium">
                                                  {favorecidoNome(g.itens[0])}
                                                </TableCell>
                                                <TableCell className="max-w-56 truncate text-muted-foreground">
                                                  {g.itens.length} itens
                                                </TableCell>
                                                <TableCell>
                                                  {(() => {
                                                    const fil = filialDe(g.itens[0])
                                                    const ft = filialTint(fil.cor)
                                                    return (
                                                      <span
                                                        className="whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium"
                                                        style={{
                                                          background: ft.bg,
                                                          color: ft.fg,
                                                          border: `1px solid ${ft.bd}`,
                                                        }}
                                                      >
                                                        {fil.nome}
                                                      </span>
                                                    )
                                                  })()}
                                                </TableCell>
                                                <TableCell className="tabular-nums">
                                                  {formatDateBR(
                                                    g.itens[0].data_competencia || g.itens[0].data,
                                                  )}
                                                </TableCell>
                                                <TableCell className="text-right font-semibold tabular-nums">
                                                  {formatBRL(g.total)}
                                                </TableCell>
                                                <TableCell>
                                                  {g.liquidados === g.itens.length ? (
                                                    <Badge
                                                      variant="outline"
                                                      className="bg-emerald-50 border-emerald-300 text-emerald-700"
                                                    >
                                                      Liq.
                                                    </Badge>
                                                  ) : g.liquidados > 0 ? (
                                                    <Badge
                                                      variant="outline"
                                                      className="bg-amber-50 border-amber-300 text-amber-700"
                                                    >
                                                      {g.liquidados}/{g.itens.length}
                                                    </Badge>
                                                  ) : (
                                                    <Badge
                                                      variant="outline"
                                                      className="bg-amber-50 border-amber-300 text-amber-700"
                                                    >
                                                      Aberto
                                                    </Badge>
                                                  )}
                                                </TableCell>
                                                <TableCell />
                                              </TableRow>
                                              {aberto &&
                                                g.itens.map((l) => renderLinhaItem(l, true, itens))}
                                            </>
                                          )
                                        }
                                        return renderLinhaItem(g.item, false, itens)
                                      })}
                                      {/*
                            BLOCO ANTIGO REMOVIDO (Fábio, 16/11/2026).
                            Era o `.map` que renderizava cada lançamento como uma
                            linha solta. A renderização passou a ser por GRUPO DE
                            LOTE (`agruparPorLote` + `renderLinhaItem`), que reusa
                            exatamente este markup — daí ele não ser mais necessário.
                          */}
                                    </TableBody>
                                  </Table>
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                  </>
                )
              })()}
            </div>
          ))}

          {/* Paginador do sistema. Fica DENTRO do cartao da lista porque
              pertence a ela — e mostra o recorte atual ("20 de 8") que muda
              quando a janela de 3 meses esta ativa. */}
          <PaginadorGrafite
            page={paginaAtual}
            totalPages={totalPaginas}
            totalItems={faturasFiltradas.length}
            shown={faturasDaPagina.length}
            perPage={porPagina}
            onPageChange={setPagina}
            onPerPageChange={setPorPagina}
            itemLabel="faturas"
            idSuffix="faturas"
          />
        </div>
      )}

      {/* Modal de edição */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Editar lançamento</DialogTitle>
            <DialogDescription>
              {editTarget ? favorecidoNome(editTarget) : ''} —{' '}
              {rubricaNome(editTarget || ({} as Lancamento))}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Valor</Label>
              <Input value={editValor} onChange={(e) => setEditValor(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Vencimento</Label>
              <Input
                type="date"
                value={editVencimento}
                onChange={(e) => setEditVencimento(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarEdicao} disabled={savingEdit}>
              {savingEdit ? 'Salvando…' : 'Salvar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de exclusão */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Excluir lançamento</DialogTitle>
            <DialogDescription>
              {deleteTarget
                ? `${favorecidoNome(deleteTarget)} — ${rubricaNome(deleteTarget)} — ${formatBRL(deleteTarget.valor)}`
                : ''}
            </DialogDescription>
          </DialogHeader>
          {deleteTarget && deleteTarget.lote_id && deleteIds.length > 1 && (
            <div className="flex items-center gap-2">
              <Checkbox
                checked={deleteSerie}
                onCheckedChange={(v) => setDeleteSerie(Boolean(v))}
                id="delete-serie"
              />
              <Label htmlFor="delete-serie" className="text-sm">
                Excluir a série inteira ({deleteIds.length} parcelas)
              </Label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteOpen(false)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={confirmarExclusao} disabled={savingDelete}>
              {savingDelete ? 'Excluindo…' : 'Excluir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de pagamento */}
      <Dialog open={pagarOpen} onOpenChange={setPagarOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pagar fatura</DialogTitle>
            <DialogDescription>
              {pagarFatura
                ? `${competenciaLabel(pagarFatura.competencia)} — ${formatBRL(pagarFatura.saldoAberto)} em aberto`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Conta de origem</Label>
              <Select value={pagarOrigem} onValueChange={setPagarOrigem}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione…" />
                </SelectTrigger>
                <SelectContent>
                  {contasCorrentes.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Valor</Label>
              <Input value={pagarValor} onChange={(e) => setPagarValor(e.target.value)} />
            </div>
            <div className="space-y-1">
              <Label>Data do pagamento</Label>
              <Input type="date" value={pagarData} onChange={(e) => setPagarData(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPagarOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarPagar} disabled={savingPagar}>
              {savingPagar ? 'Processando…' : 'Pagar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de liquidação */}
      <Dialog open={liquidarOpen} onOpenChange={setLiquidarOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Liquidar</DialogTitle>
            <DialogDescription>
              {liquidarModo === 'selecao'
                ? `${selecionados.size} item(ns) selecionado(s)`
                : liquidarFatura
                  ? `Fatura inteira — ${liquidarFatura.qtdAbertos} em aberto`
                  : ''}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1">
            <Label>Data de quitação</Label>
            <Input
              type="date"
              value={liquidarData}
              onChange={(e) => setLiquidarData(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLiquidarOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarLiquidar} disabled={savingLiquidar}>
              {savingLiquidar ? 'Liquidando…' : 'Liquidar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal de estorno */}
      <Dialog open={estornarOpen} onOpenChange={setEstornarOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Estornar pagamento da fatura</DialogTitle>
            <DialogDescription>
              O estorno reabre todos os itens liquidados da fatura e apaga o par de transferência —
              nessa ordem. Ação reversível recriando o pagamento.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEstornarOpen(false)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={confirmarEstorno} disabled={savingEstornar}>
              {savingEstornar ? 'Estornando…' : 'Estornar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
