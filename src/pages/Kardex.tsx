import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Check, ChevronsUpDown, Filter, Loader2, PackageSearch } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { PaginadorGrafite } from '@/components/ui/paginador-grafite'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { formatarDataHoraComSegundos } from '@/lib/data-hora'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'
import { fetchSaldoEstoque, type SaldoFilialResponse } from '@/services/movimentacoes-estoque'
import { MovimentoEstoque } from '@/components/estoque/MovimentoEstoque'
import { toast } from '@/components/ui/use-toast'
import { MovimentoGestorDialog } from '@/components/estoque/MovimentoGestorDialog'
import { useAuth } from '@/context/AuthContext'

interface ItemOpcao {
  id: string
  nome: string
  tipo: 'sku' | 'produto'
  estoqueAtual: number
  custo: number
  unidade: string
  filial: string
  /** FCCE — hoje é apenas INFORMATIVO (E3, Fábio, 17/11/2026).
   *  Não converte saldo, não calcula custo e não altera estoque. Fica no tipo
   *  apenas porque a tela o exibe como referência. */
  fatorConversao?: number
  /** Unidade de consumo do item (KG, Unid…). Se ausente, usa `unidade`. */
  unidadeConsumo?: string
}

interface MovRow {
  id: string
  data: string
  tipo: string
  origem: string
  documento: string
  quantidade: number
  unidade: string
  saldoResultante: number | null
  observacao: string
  usuario: string
  filial: string
  created: string
  /** Valor da movimentação (do lançamento de origem). null = sem origem. */
  valorMovimento?: number | null
  /** true quando o documento aponta para um lançamento que não existe. */
  semOrigem?: boolean
}

interface ItemPedidoRow {
  id: string
  produto: string
  sabores: string
  quantidade: number
  valor: number
}

function brl(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function num(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
}

/**
 * Sempre com 3 casas — para quantidades em kg.
 * `5.4` vira `5,400` (antes saía `5,4`, que parece unidade e não peso).
 */
function num3(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—'
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
}

function hojeISO(): string {
  const d = new Date()
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function diasAtrasISO(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function normalizeSearch(str: string): string {
  return (str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

const ORIGEM_LABEL: Record<string, string> = {
  nfe: 'NF-e (compra)',
  venda: 'Venda',
  inventario: 'Contagem',
  manual: 'Manual',
  venda_estorno: 'Estorno de venda',
  transferencia: 'Transferência',
  perda: 'Perda',
}

/** Quantidade com o efeito no saldo: baixa subtrai; correção e estorno trazem o sinal. */
function qtdComSinal(tipo: string, q: number): string {
  const efeito = tipo === 'baixa' ? -q : q
  return (efeito < 0 ? '−' : '+') + num3(Math.abs(efeito))
}

export default function Kardex() {
  // Aba: 'item' = Kardex de um item (história) · 'periodo' = Movimento do Estoque (balanço)
  const [aba, setAba] = useState<'item' | 'periodo'>('item')
  const [tipoItem, setTipoItem] = useState<'sku' | 'produto'>('sku')
  const [itemId, setItemId] = useState('')
  const [filial, setFilial] = useState(() => {
    try {
      const raw = localStorage.getItem('kardex_filial_default')
      return raw || 'Todas'
    } catch {
      return 'Todas'
    }
  })

  const mudarFilial = (novaFilial: string) => {
    setFilial(novaFilial)
    try {
      localStorage.setItem('kardex_filial_default', novaFilial)
    } catch {
      /* intentionally ignored */
    }
  }
  const [dataDe, setDataDe] = useState(diasAtrasISO(30))
  const [dataAte, setDataAte] = useState(hojeISO())
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [itemPopoverOpen, setItemPopoverOpen] = useState(false)
  const [itemSearchQuery, setItemSearchQuery] = useState('')
  const [opcoes, setOpcoes] = useState<ItemOpcao[]>([])
  const [selecionado, setSelecionado] = useState<ItemOpcao | null>(null)
  const [movs, setMovs] = useState<MovRow[]>([])
  const [modalMov, setModalMov] = useState<MovRow | null>(null)
  const [modalLoading, setModalLoading] = useState(false)
  const [modalVenda, setModalVenda] = useState<Record<string, unknown> | null>(null)
  const [modalLancamento, setModalLancamento] = useState<Record<string, unknown> | null>(null)
  const [itensPedido, setItensPedido] = useState<ItemPedidoRow[]>([])
  const [filiaisList, setFiliaisList] = useState<FilialListItem[]>([])
  const [filiaisLoading, setFiliaisLoading] = useState(false)
  const [filiaisMap, setFiliaisMap] = useState<Record<string, string>>({})
  const [pagina, setPagina] = useState(1)
  const [porPagina, setPorPagina] = useState(20)
  // Correção / Transferência / Perda (Hades "Vocabulário", 14/12/2026): Admin e Gestor
  const { role } = useAuth()
  const podeMovimentar = role === 'Admin' || role === 'Gestor'
  const [movGestorAberto, setMovGestorAberto] = useState(false)

  // Carregar lista e mapa de filiais (id -> nome)
  useEffect(() => {
    const carregarFiliais = async () => {
      setFiliaisLoading(true)
      try {
        const lista = await fetchFiliais()
        setFiliaisList(lista)
        const map: Record<string, string> = {}
        for (const f of lista) {
          if (f.id && f.nome) {
            map[f.id] = f.nome
          }
        }
        setFiliaisMap(map)

        // Se filial atual salva no localStorage for um nome legado (ex: "Spazio Santo Disco"),
        // migra para o ID correspondente da filial
        setFilial((cur) => {
          if (!cur || cur === 'Todas') return cur
          const achouId = lista.find((f) => f.id === cur)
          if (achouId) return cur
          const achouNome = lista.find(
            (f) => f.nome?.trim().toLowerCase() === cur.trim().toLowerCase(),
          )
          if (achouNome) {
            try {
              localStorage.setItem('kardex_filial_default', achouNome.id)
            } catch {
              /* intentionally ignored */
            }
            return achouNome.id
          }
          return cur
        })
      } catch (err) {
        console.error('[kardex] erro ao carregar filiais:', err)
        toast({
          title: 'Não foi possível carregar as filiais.',
          variant: 'destructive',
        })
      } finally {
        setFiliaisLoading(false)
      }
    }
    carregarFiliais()
  }, [])

  // Carregar opções de itens (skus ativos + produtos ativos)
  useEffect(() => {
    const carregarOpcoes = async () => {
      try {
        const skus = await pb.collection('skus').getFullList({
          filter: 'ativo = true',
          sort: 'item',
          fields:
            'id,item,estoque_atual,custo,unidade_contagem,unidade_consumo,fator_conversao_compra,filial_id',
          requestKey: null,
        })
        const produtos = await pb.collection('produtos').getFullList({
          filter: 'ativo = true',
          sort: 'nome',
          fields: 'id,nome,estoque_atual,custo_compra,filial_id',
          requestKey: null,
        })
        const ops: ItemOpcao[] = [
          ...skus.map((s: Record<string, unknown>) => ({
            id: String(s.id),
            nome: String(s.item || ''),
            tipo: 'sku' as const,
            estoqueAtual: Number(s.estoque_atual || 0),
            custo: Number(s.custo || 0),
            // O saldo vive na unidade de CONSUMO. Antes o Kardex rotulava com
            // `unidade_contagem` (Unid) e somava cru — no Ovo mostrava 125,4
            // "Unid" quando eram 10,800 kg (bug reportado 15/11/2026).
            unidade: String(s.unidade_consumo || s.unidade_contagem || ''),
            unidadeConsumo: String(s.unidade_consumo || ''),
            fatorConversao:
              typeof s.fator_conversao_compra === 'number' && s.fator_conversao_compra > 0
                ? s.fator_conversao_compra
                : 1,
            filial: String(s.filial_id || ''),
          })),
          ...produtos.map((p: Record<string, unknown>) => ({
            id: String(p.id),
            nome: String(p.nome || ''),
            tipo: 'produto' as const,
            estoqueAtual: Number(p.estoque_atual || 0),
            custo: Number(p.custo_compra || 0),
            unidade: '',
            filial: String(p.filial_id || ''),
          })),
        ]
        setOpcoes(ops)
      } catch (err) {
        console.error('[kardex] erro ao carregar itens:', err)
      }
    }
    carregarOpcoes()
  }, [])

  const opcoesFiltradas = useMemo(
    () => opcoes.filter((o) => o.tipo === tipoItem),
    [opcoes, tipoItem],
  )

  const opcoesBuscadas = useMemo(() => {
    const q = normalizeSearch(itemSearchQuery)
    if (!q) return opcoesFiltradas
    const tokens = q.split(/\s+/).filter(Boolean)
    return opcoesFiltradas.filter((o) => {
      const nomeNorm = normalizeSearch(o.nome)
      return tokens.every((token) => nomeNorm.includes(token))
    })
  }, [opcoesFiltradas, itemSearchQuery])

  const selecionarItem = (valor: string) => {
    const op = opcoesFiltradas.find((o) => o.id === valor) || null
    setItemId(valor)
    setSelecionado(op)
    setItemPopoverOpen(false)
    setItemSearchQuery('')
  }

  const carregar = async () => {
    if (!itemId || !selecionado) {
      setError('Selecione um item para ver o kardex.')
      return
    }
    setLoading(true)
    setError('')
    setPagina(1)
    try {
      const campo = selecionado.tipo === 'sku' ? 'item_sku' : 'item_produto'
      let filter = `${campo} = '${itemId}' && data <= '${dataAte} 23:59:59.999Z'`
      const filialParam =
        filial && filial !== 'Todas' && filiaisList.some((f) => f.id === filial) ? filial : 'todas'
      if (filialParam !== 'todas') filter += ` && filial = '${filialParam}'`
      const res = await pb.collection('movimentacoes_estoque').getList(1, 1000, {
        filter,
        sort: '-data,-created',
        requestKey: null,
      })
      // Disparar sincronização do saldo / cadeia do endpoint se selecionado e dataAte existirem
      fetchSaldoEstoque(selecionado.tipo, selecionado.id, filialParam, dataAte, true)
        .then((s) => setSaldoFilial(s))
        .catch((err) => console.error('[Kardex] erro ao atualizar saldoFilial em carregar:', err))

      // RELEITURA DO ITEM NO MOMENTO DE GERAR O KARDEX
      //
      // O "Custo médio" e o "Valor em estoque" vinham da lista de itens carregada
      // quando a PÁGINA abriu (useEffect de mount). Quem lança uma compra com a
      // página já aberta via valor defasado: o custo novo o motor grava em 1 ms,
      // mas a tela continuava mostrando o anterior — inclusive R$ 0,00 num item
      // recém-comprado (caso Massa de Lasanha, 12/11). Releitura direta na fonte
      // elimina a classe inteira de "mostra número velho", para custo E saldo.
      try {
        const colecao = selecionado.tipo === 'sku' ? 'skus' : 'produtos'
        const campos =
          selecionado.tipo === 'sku'
            ? 'id,item,estoque_atual,custo,unidade_contagem,filial_id'
            : 'id,nome,estoque_atual,custo_compra,filial_id'
        const fresco = (await pb.collection(colecao).getOne(selecionado.id, {
          fields: campos,
          requestKey: null,
        })) as Record<string, unknown>
        const custoFresco = Number(
          (selecionado.tipo === 'sku' ? fresco.custo : fresco.custo_compra) || 0,
        )
        const estoqueFresco = Number(fresco.estoque_atual || 0)
        // Só troca a referência quando algo mudou: evita re-disparar o efeito de saldo
        if (custoFresco !== selecionado.custo || estoqueFresco !== selecionado.estoqueAtual) {
          const atualizado: ItemOpcao = {
            ...selecionado,
            custo: custoFresco,
            estoqueAtual: estoqueFresco,
          }
          setSelecionado(atualizado)
          setOpcoes((prev) =>
            prev.map((o) =>
              o.id === atualizado.id && o.tipo === atualizado.tipo ? atualizado : o,
            ),
          )
        }
      } catch (err) {
        console.error('[Kardex] erro ao reler custo do item:', err)
      }

      // VALOR DA MOVIMENTAÇÃO (Fábio, 15/11/2026) — toda entrada em estoque
      // tem custo: o valor vem do lançamento de origem (documento).
      // Carregamos todos os lançamentos referenciados de uma vez e marcamos
      // as movimentações cujo documento não existe (sem origem) — estas são
      // sinalizadas em vermelho, nunca escondidas com "—".
      const docsMov = Array.from(
        new Set(
          res.items
            .map((r: Record<string, unknown>) => String(r.documento || ''))
            .filter((d: string) => d.length > 0),
        ),
      ) as string[]
      const valorPorDoc = new Map<string, number>()
      const vivos = new Set<string>()
      if (docsMov.length > 0) {
        try {
          const filtro = docsMov.map((d) => `id="${d}"`).join(' || ')
          const lista = await pb.collection('lancamentos').getFullList({
            filter: filtro,
            fields: 'id,valor',
            requestKey: null,
          })
          for (const l of lista) {
            vivos.add(String(l.id))
            valorPorDoc.set(String(l.id), Number(l.valor || 0))
          }
        } catch (errVal) {
          console.warn('[Kardex] falha ao carregar valores dos lançamentos:', errVal)
        }
      }

      setMovs(
        res.items.map((r: Record<string, unknown>) => ({
          id: String(r.id),
          data: String(r.data || ''),
          tipo: String(r.tipo || ''),
          origem: String(r.origem || ''),
          documento: String(r.documento || ''),
          valorMovimento: (() => {
            const doc = String(r.documento || '')
            return doc && valorPorDoc.has(doc) ? valorPorDoc.get(doc)! : null
          })(),
          semOrigem: (() => {
            const doc = String(r.documento || '')
            // só faz sentido cobrar origem de entrada de NF (o estorno aponta para o
            // movimento desfeito, não para um lançamento)
            if (String(r.origem || '') !== 'nfe' || String(r.tipo || '') === 'estorno') return false
            return doc.length > 0 && !vivos.has(doc)
          })(),
          quantidade: Number(r.quantidade || 0),
          unidade: String(r.unidade || ''),
          saldoResultante:
            r.saldo_resultante === null || r.saldo_resultante === undefined
              ? null
              : Number(r.saldo_resultante),
          observacao: String(r.observacao || ''),
          usuario: String(r.usuario || ''),
          filial: String(r.filial || ''),
          created: String(r.created || ''),
        })),
      )
    } catch (err) {
      setError(getErrorMessage(err))
      setMovs([])
    } finally {
      setLoading(false)
    }
  }

  // Drill-down da movimentação: venda (itens do pedido) ou lançamento (compra)
  const abrirModal = async (m: MovRow) => {
    setModalMov(m)
    setModalVenda(null)
    setModalLancamento(null)
    setItensPedido([])
    setModalLoading(true)
    try {
      const pedDoc = /^ped_([a-z0-9]+)_(\d{4}-\d{2}-\d{2})_(.+)$/.exec(String(m.documento || ''))
      if (m.origem === 'venda' && pedDoc) {
        // Baixa por pedido de itens (15/12/2026): documento = ped_<filial>_<dia>_<numero>
        const [, fil, dia, np] = pedDoc
        setModalVenda({ numero_pedido: np, data: dia, filial: fil } as Record<string, unknown>)
        const itens = await pb.collection('vendas_itens').getFullList({
          filter: pb.filter(
            'numero_pedido = {:np} && filial = {:fil} && data >= {:de} && data <= {:ate}',
            { np, fil, de: dia + ' 00:00:00.000Z', ate: dia + ' 23:59:59.999Z' },
          ),
          sort: 'id',
          requestKey: null,
        })
        setItensPedido(
          itens.map((r: Record<string, unknown>) => ({
            id: String(r.id),
            produto: String(r.produto || ''),
            sabores: String(r.sabores || ''),
            quantidade: Number(r.quantidade || 0),
            valor: Number(r.valor || 0),
          })),
        )
      } else if (m.origem === 'venda' && m.documento) {
        try {
          const venda = await pb.collection('vendas').getOne(m.documento, { requestKey: null })
          setModalVenda(venda as Record<string, unknown>)
          const np = String((venda as Record<string, unknown>).numero_pedido || '')
          const data = String((venda as Record<string, unknown>).data || '')
          const fil = String((venda as Record<string, unknown>).filial || '')
          if (np && data) {
            const itens = await pb.collection('vendas_itens').getFullList({
              filter: `numero_pedido = '${np}' && data = '${data}' && filial = '${fil}'`,
              sort: 'id',
              requestKey: null,
            })
            setItensPedido(
              itens.map((r: Record<string, unknown>) => ({
                id: String(r.id),
                produto: String(r.produto || ''),
                sabores: String(r.sabores || ''),
                quantidade: Number(r.quantidade || 0),
                valor: Number(r.valor || 0),
              })),
            )
          }
        } catch (_) {
          // venda pode ter sido removida — modal mostra só a mov
        }
      } else if (m.origem === 'nfe' && m.documento) {
        try {
          const lanc = await pb.collection('lancamentos').getOne(m.documento, { requestKey: null })
          setModalLancamento(lanc as Record<string, unknown>)
        } catch (_) {
          // lançamento pode não existir mais — modal mostra só a movimentação
        }
      }
    } finally {
      setModalLoading(false)
    }
  }

  // SEGMENTAÇÃO POR FILIAL (04/11, mig 0374): o saldo vem da rota server-side
  // /estoque/saldo — derivado do FILME por (item, filial), sem o cap de 500 linhas
  // e com quebra por filial quando o filtro é "Todas".
  const [saldoFilial, setSaldoFilial] = useState<SaldoFilialResponse | null>(null)
  const [saldoLoading, setSaldoLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function carregarSaldo() {
      if (!selecionado || !dataAte) {
        setSaldoFilial(null)
        return
      }
      setSaldoLoading(true)
      try {
        const filialParam =
          filial && filial !== 'Todas' && filiaisList.some((f) => f.id === filial)
            ? filial
            : 'todas'
        const res = await fetchSaldoEstoque(
          selecionado.tipo,
          selecionado.id,
          filialParam,
          dataAte,
          true,
        )
        if (!cancelled) setSaldoFilial(res)
      } catch (err) {
        console.error('[Kardex] erro ao buscar saldo por filial:', err)
        if (!cancelled) setSaldoFilial(null)
      } finally {
        if (!cancelled) setSaldoLoading(false)
      }
    }
    carregarSaldo()
    return () => {
      cancelled = true
    }
  }, [selecionado, filial, dataAte, filiaisList])

  const posicaoHistorica = saldoFilial ? saldoFilial.total : null
  const saldoPorFilial = saldoFilial && filial === 'Todas' ? saldoFilial.filiais : null

  // "Valor em estoque" distingue NÃO CALCULADO de ZERO.
  //
  // Antes: custo === 0 virava null, null virava "—", e o operador via um traço
  // num item que tinha dinheiro em estoque (R$ 204,97 na Massa de Lasanha).
  // Um traço parece "não se aplica" e esconde o problema real: o custo ainda
  // não foi calculado. Agora:
  //   - item sem custo e com saldo  -> mostra R$ 0,00 + aviso "custo não calculado"
  //   - item sem custo e sem saldo  -> R$ 0,00 com aviso
  //   - saldo indisponível (erro/loading) -> "—" (aí sim é dado ausente)
  const semCusto = selecionado ? selecionado.custo <= 0 : false
  // SEM CONVERSÃO NO KARDEX (Fábio, 15/11/2026 — correção do erro de dupla).
  //
  // A quantidade gravada em `movimentacoes_estoque` é EXATAMENTE o Qtd/Peso
  // digitado no lançamento — o FCCE não converte nada (E3, 17/11/2026).
  //
  // Eu havia multiplicado por FCCE aqui — e isso converte de novo:
  //   5,4 kg × 0,045 = 0,243 kg  (o que aparecia na tela)
  // O Kardex apenas EXIBE. Nada de fator no caminho de leitura.
  const saldoConvertido = posicaoHistorica

  const valorAgregado =
    selecionado && saldoConvertido !== null ? selecionado.custo * saldoConvertido : null

  // PAGINAÇÃO CLIENT-SIDE: o resumo (Saldo/Custo médio/Valor em estoque) é
  // calculado server-side sobre o período inteiro; aqui só fatiamos as linhas.
  // CADEIA CORRIDA FONTE ÚNICA DE VERDADE:
  // Se o endpoint retornou os saldos calculados de toda a cadeia histórica, usamos saldos_mov.
  // Caso contrário (fallback offline ou erro), calculamos a cadeia sobre todas as linhas
  // carregadas em ordem cronológica (data, created), garantindo que a coluna 'Saldo após'
  // seja sempre consistente e calculada, e nunca dependa de saldo_resultante armazenado defasado.
  //
  // 19/12/2026 — POR FILIAL: a cadeia era única e somava as filiais. O card mostra a
  // posição de UMA filial e o modal mostrava o acumulado das duas (Manteiga 3013111:
  // card 4,987 · Spazio 9,987 · modal 9,979). Agora cada movimento carrega o saldo
  // da SUA filial, e o endpoint também devolve saldos_mov por filial.
  const saldosCalculadosMap = useMemo(() => {
    if (saldoFilial?.saldos_mov && Object.keys(saldoFilial.saldos_mov).length > 0) {
      return saldoFilial.saldos_mov
    }
    // Fallback: calcular cronologicamente em movs, POR FILIAL
    const ordenadas = [...movs].sort((a, b) => {
      if (a.data < b.data) return -1
      if (a.data > b.data) return 1
      if (a.created < b.created) return -1
      if (a.created > b.created) return 1
      return 0
    })
    const map: Record<string, number> = {}
    const acumPorFilial: Record<string, number> = {}
    // Regra Hades "Corte do inventário" (14/12/2026): o inventário ancora a filial e
    // absorve o que tiver dia <= ao dele. Mesma régua da rota /estoque/saldo.
    const ancora: Record<string, string> = {}
    for (const m of ordenadas) {
      const f = m.filial || 'sem_filial'
      if (acumPorFilial[f] === undefined) acumPorFilial[f] = 0
      const dia = (m.data || '').slice(0, 10)
      if (m.tipo === 'ajuste' && m.origem === 'inventario') {
        acumPorFilial[f] = m.saldoResultante ?? 0
        ancora[f] = dia
      } else if (ancora[f] && dia && dia <= ancora[f]) {
        // absorvido pelo inventário: a linha aparece, o saldo não muda
      } else if (m.tipo === 'entrada' || m.tipo === 'estorno' || m.tipo === 'correcao') {
        acumPorFilial[f] += m.quantidade
      } else if (m.tipo === 'baixa') {
        acumPorFilial[f] -= m.quantidade
      } else if (m.tipo === 'ajuste') {
        if (m.saldoResultante !== null && m.saldoResultante !== undefined) {
          acumPorFilial[f] = m.saldoResultante
        } else {
          acumPorFilial[f] -= m.quantidade
        }
      }
      map[m.id] = Math.round(acumPorFilial[f] * 1000) / 1000
    }
    return map
  }, [saldoFilial, movs])

  const totalPaginas = Math.max(1, Math.ceil(movs.length / porPagina))
  const paginaSegura = Math.min(pagina, totalPaginas)
  const movsPagina = useMemo(
    () => movs.slice((paginaSegura - 1) * porPagina, paginaSegura * porPagina),
    [movs, paginaSegura, porPagina],
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Kardex</h1>
        <p className="text-xs text-muted-foreground">
          Movimentação de um item — entradas, baixas por venda, ajustes e saldos, com
          rastreabilidade até o pedido/compra (padrão eComanda).
        </p>
      </div>

      <div className="flex w-fit gap-1 rounded-sm border border-border bg-muted p-1">
        <button
          type="button"
          onClick={() => setAba('item')}
          className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
            aba === 'item'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Por item
        </button>
        <button
          type="button"
          onClick={() => setAba('periodo')}
          className={`rounded-md px-4 py-1.5 text-xs font-medium transition-colors ${
            aba === 'periodo'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Movimento do Estoque (período)
        </button>
      </div>

      {aba === 'periodo' ? <MovimentoEstoque /> : null}

      {aba === 'item' ? (
        <>
          <Card>
            <CardContent className="pt-4">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">Tipo</label>
                  <Select
                    value={tipoItem}
                    onValueChange={(v) => {
                      setTipoItem(v as 'sku' | 'produto')
                      setItemId('')
                      setSelecionado(null)
                      setItemSearchQuery('')
                    }}
                  >
                    <SelectTrigger className="w-[130px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="sku">Insumo (SKU)</SelectItem>
                      <SelectItem value="produto">Produto</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1 flex-1 min-w-[240px]">
                  <label className="text-xs font-medium text-muted-foreground">Item</label>
                  <Popover
                    open={itemPopoverOpen}
                    onOpenChange={(open) => {
                      setItemPopoverOpen(open)
                      if (!open) setItemSearchQuery('')
                    }}
                  >
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={itemPopoverOpen}
                        className="w-full justify-between px-2.5 font-normal"
                      >
                        <span className="truncate">
                          {selecionado ? (
                            selecionado.nome
                          ) : (
                            <span className="text-muted-foreground">
                              {tipoItem === 'sku'
                                ? 'Escolha o insumo (SKU)...'
                                : 'Escolha o produto...'}
                            </span>
                          )}
                        </span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-[var(--radix-popover-trigger-width)] min-w-[280px] p-0"
                      align="start"
                    >
                      <Command shouldFilter={false}>
                        <CommandInput
                          placeholder={
                            tipoItem === 'sku' ? 'Buscar insumo...' : 'Buscar produto...'
                          }
                          value={itemSearchQuery}
                          onValueChange={setItemSearchQuery}
                          autoFocus
                        />
                        <CommandList className="max-h-[320px] overflow-y-auto">
                          {opcoesBuscadas.length === 0 ? (
                            <CommandEmpty className="py-6 text-center text-xs text-muted-foreground">
                              {itemSearchQuery.trim()
                                ? `Nenhum item encontrado para "${itemSearchQuery.trim()}".`
                                : 'Nenhum item cadastrado.'}
                            </CommandEmpty>
                          ) : (
                            <CommandGroup>
                              {opcoesBuscadas.map((o) => {
                                const isSelected = o.id === itemId
                                return (
                                  <CommandItem
                                    key={o.id}
                                    value={o.id}
                                    onSelect={() => selecionarItem(o.id)}
                                    className="flex items-center justify-between text-xs py-2 px-2.5 cursor-pointer"
                                  >
                                    <span
                                      className={cn('truncate mr-2', isSelected && 'font-medium')}
                                    >
                                      {o.nome}
                                    </span>
                                    <Check
                                      className={cn(
                                        'h-4 w-4 shrink-0 text-primary',
                                        isSelected ? 'opacity-100' : 'opacity-0',
                                      )}
                                    />
                                  </CommandItem>
                                )
                              })}
                            </CommandGroup>
                          )}
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">Filial</label>
                  <Select value={filial} onValueChange={mudarFilial} disabled={filiaisLoading}>
                    <SelectTrigger className="w-[150px]">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Todas">Todas</SelectItem>
                      {filiaisList.map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">De</label>
                  <Input
                    type="date"
                    value={dataDe}
                    onChange={(e) => setDataDe(e.target.value)}
                    className="w-[150px]"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-muted-foreground">Até</label>
                  <Input
                    type="date"
                    value={dataAte}
                    onChange={(e) => setDataAte(e.target.value)}
                    className="w-[150px]"
                  />
                </div>
                <Button
                  onClick={carregar}
                  disabled={loading}
                  className="bg-foreground text-background hover:bg-foreground"
                >
                  {loading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Filter className="w-4 h-4" />
                  )}
                  Gerar kardex
                </Button>
                {podeMovimentar ? (
                  <Button
                    variant="outline"
                    onClick={() => setMovGestorAberto(true)}
                    disabled={!selecionado}
                    title="Correção, transferência entre filiais ou perda"
                  >
                    <ArrowLeftRight className="w-4 h-4" />
                    Movimentar
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {error ? (
            <Card>
              <CardContent className="pt-4 text-xs text-destructive">{error}</CardContent>
            </Card>
          ) : null}

          {selecionado ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <Card>
                <CardContent className="pt-4 pb-3">
                  <p className="text-xs text-muted-foreground">Item</p>
                  <p className="text-[13px] font-bold truncate" title={selecionado.nome}>
                    {selecionado.nome}
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 pb-3">
                  <p className="text-xs text-muted-foreground">
                    Saldo em {dataAte}{' '}
                    <span className="text-[10px]">
                      {filial === 'Todas' ? '(todas as filiais)' : '(posição histórica)'}
                    </span>
                  </p>
                  <p className="text-xl font-bold">
                    {saldoLoading && posicaoHistorica === null ? (
                      <Loader2 className="w-5 h-5 animate-spin inline" />
                    ) : posicaoHistorica === null ? (
                      '—'
                    ) : (
                      num3(saldoConvertido)
                    )}{' '}
                    {selecionado.unidade}
                    {posicaoHistorica !== null && posicaoHistorica < 0 ? (
                      <span className="ml-2 text-xs font-normal text-muted-foreground">
                        conta-corrente: vendas baixam mesmo sem saldo
                      </span>
                    ) : null}
                  </p>
                  {saldoPorFilial && saldoPorFilial.length > 1 ? (
                    <div className="mt-2 space-y-0.5">
                      {saldoPorFilial.map((sf) => {
                        const nomeFilial =
                          filiaisMap[sf.filial] ||
                          filiaisList.find((f) => f.id === sf.filial)?.nome ||
                          sf.filial
                        return (
                          <div key={sf.filial} className="flex justify-between text-xs">
                            <span className="text-muted-foreground">{nomeFilial}</span>
                            <span className="font-medium">
                              {num3(sf.saldo)} {selecionado.unidade}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : null}
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 pb-3">
                  <p className="text-xs text-muted-foreground">Custo médio</p>
                  {/* O custo é guardado com 4 casas (precisão), mas a TELA mostra 2.
                  Com 2 casas internas, 53,80/5,400 = 9,96 dava valor em estoque
                  R$ 53,78 em vez de R$ 53,80. */}
                  <p className="text-xl font-bold">{brl(selecionado.custo)}</p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="pt-4 pb-3">
                  <p className="text-xs text-muted-foreground">Valor em estoque</p>
                  <p className="text-xl font-bold">
                    {valorAgregado === null
                      ? '—'
                      : brl(Math.abs(valorAgregado) < 0.005 ? 0 : valorAgregado)}
                  </p>
                  {semCusto ? (
                    <p className="mt-1 text-[10px] leading-tight text-amber-700">
                      Custo médio não calculado — nenhuma compra válida deste item. O valor real em
                      estoque não é zero.
                    </p>
                  ) : null}
                </CardContent>
              </Card>
            </div>
          ) : null}

          {movs.length > 0 ? (
            <div className="rounded-md border max-h-[62vh] overflow-auto">
              <Table className="table-fixed w-full">
                <TableHeader className="sticky top-0 z-10">
                  <TableRow>
                    <TableHead className="w-[11%]">Filial</TableHead>
                    <TableHead className="w-[8%]">Data</TableHead>
                    <TableHead className="w-[6.5%]">Tipo</TableHead>
                    <TableHead className="w-[8.5%]">Origem</TableHead>
                    <TableHead className="w-[7.5%] text-right">Qtde</TableHead>
                    <TableHead className="w-[8%] text-right">$ Movimento</TableHead>
                    <TableHead className="w-[7.5%] text-right">Saldo após</TableHead>
                    <TableHead className="w-[8%] text-right">$ Total</TableHead>
                    <TableHead className="w-[25%]">Observação</TableHead>
                    <TableHead className="w-[10%]">Registro</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {movsPagina.map((m) => (
                    <TableRow
                      key={m.id}
                      className={
                        m.data.slice(0, 10) < dataDe
                          ? 'cursor-pointer hover:bg-[var(--table-row-selected-bg)] opacity-50'
                          : 'cursor-pointer hover:bg-[var(--table-row-selected-bg)]'
                      }
                      onClick={() => abrirModal(m)}
                    >
                      <TableCell
                        className="truncate text-muted-foreground"
                        title={
                          m.filial
                            ? filiaisMap[m.filial] ||
                              filiaisList.find((f) => f.id === m.filial)?.nome ||
                              m.filial
                            : undefined
                        }
                      >
                        {m.filial
                          ? filiaisMap[m.filial] ||
                            filiaisList.find((f) => f.id === m.filial)?.nome ||
                            m.filial
                          : '—'}
                      </TableCell>
                      <TableCell className="tabular-nums">{m.data.slice(0, 10)}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            m.tipo === 'entrada'
                              ? 'default'
                              : m.tipo === 'baixa'
                                ? 'destructive'
                                : 'secondary'
                          }
                        >
                          {m.tipo}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        {ORIGEM_LABEL[m.origem] || m.origem}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {qtdComSinal(m.tipo, m.quantidade)} {selecionado?.unidade || m.unidade}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'text-right tabular-nums',
                          m.semOrigem && 'text-destructive font-semibold',
                        )}
                        title={
                          m.semOrigem
                            ? 'Movimentação SEM ORIGEM: o lançamento deste documento não existe. O estoque conta uma compra que não está na base.'
                            : undefined
                        }
                      >
                        {m.semOrigem
                          ? 'SEM ORIGEM'
                          : m.valorMovimento !== null && m.valorMovimento !== undefined
                            ? brl(m.valorMovimento)
                            : '—'}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {num3(
                          saldosCalculadosMap[m.id] !== undefined
                            ? saldosCalculadosMap[m.id]
                            : m.saldoResultante,
                        )}{' '}
                        <span className="text-[10px] text-muted-foreground font-normal">
                          {selecionado?.unidade || ''}
                        </span>
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-medium">
                        {selecionado
                          ? brl(
                              (saldosCalculadosMap[m.id] !== undefined
                                ? saldosCalculadosMap[m.id]
                                : (m.saldoResultante ?? 0)) * selecionado.custo,
                            )
                          : '—'}
                      </TableCell>
                      <TableCell className="text-xs truncate" title={m.observacao}>
                        {m.observacao}
                      </TableCell>
                      <TableCell className="truncate text-muted-foreground">
                        {formatarDataHoraComSegundos(m.created)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}

          {movs.length > 0 ? (
            <PaginadorGrafite
              page={paginaSegura}
              totalPages={totalPaginas}
              totalItems={movs.length}
              shown={Math.min(movs.length - (paginaSegura - 1) * porPagina, porPagina)}
              perPage={porPagina}
              onPageChange={setPagina}
              onPerPageChange={(tamanho) => {
                setPorPagina(tamanho)
                setPagina(1)
              }}
              pageSizes={[20, 50, 100]}
              itemLabel={movs.length === 1 ? 'movimentação' : 'movimentações'}
              loading={loading}
              idSuffix="kardex"
            />
          ) : null}

          {movs.length === 0 && selecionado && !loading ? (
            <Card>
              <CardContent className="pt-6 pb-6 text-center text-xs text-muted-foreground">
                <PackageSearch className="w-8 h-8 mx-auto mb-2 opacity-50" />
                Nenhuma movimentação no período — ajuste as datas.
              </CardContent>
            </Card>
          ) : null}

          <MovimentoGestorDialog
            open={movGestorAberto}
            onOpenChange={setMovGestorAberto}
            item={
              selecionado
                ? {
                    tipo: selecionado.tipo,
                    id: selecionado.id,
                    nome: selecionado.nome,
                    unidade: selecionado.unidade,
                  }
                : null
            }
            filiais={filiaisList}
            filialInicial={filial}
            onLancado={() => {
              // o movimento é do dia do fato: garante que o período cobre hoje e regera
              if (dataAte < hojeISO()) setDataAte(hojeISO())
              carregar()
            }}
          />

          <Dialog open={!!modalMov} onOpenChange={(open) => !open && setModalMov(null)}>
            <DialogContent className="max-w-[640px]">
              <DialogHeader>
                <DialogTitle className="text-[13px]">
                  Movimentação de {modalMov?.data.slice(0, 10)} —{' '}
                  {ORIGEM_LABEL[modalMov?.origem || ''] || modalMov?.origem}
                </DialogTitle>
              </DialogHeader>
              {modalLoading ? (
                <div className="flex items-center justify-center py-6">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </div>
              ) : (
                <div className="flex flex-col gap-3 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Tipo</p>
                      <p className="font-medium">{modalMov?.tipo}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Quantidade</p>
                      <p className="font-medium">
                        {num(modalMov?.quantidade)} {modalMov?.unidade}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Saldo após</p>
                      <p className="font-medium">
                        {num(
                          modalMov && saldosCalculadosMap[modalMov.id] !== undefined
                            ? saldosCalculadosMap[modalMov.id]
                            : modalMov?.saldoResultante,
                        )}{' '}
                        <span className="text-[10px] text-muted-foreground font-normal">
                          {selecionado?.unidade || ''}
                        </span>
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Filial</p>
                      <p className="font-medium">
                        {modalMov?.filial ? filiaisMap[modalMov.filial] || modalMov.filial : '—'}
                      </p>
                    </div>
                  </div>
                  <div>
                    <p className="text-xs text-muted-foreground">Observação</p>
                    <p className="text-xs">{modalMov?.observacao || '—'}</p>
                  </div>

                  {modalVenda ? (
                    <div className="rounded-md border p-3">
                      <p className="text-xs font-semibold mb-2">
                        Pedido {String((modalVenda as Record<string, unknown>).numero_pedido || '')}{' '}
                        · {String((modalVenda as Record<string, unknown>).modalidade || '')} ·{' '}
                        {brl(Number((modalVenda as Record<string, unknown>).valor || 0))}
                      </p>
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="text-xs">Item</TableHead>
                            <TableHead className="text-xs">Sabores</TableHead>
                            <TableHead className="text-xs text-right">Qtde</TableHead>
                            <TableHead className="text-xs text-right">Valor</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {itensPedido.map((it) => (
                            <TableRow key={it.id}>
                              <TableCell className="text-xs">{it.produto}</TableCell>
                              <TableCell className="text-xs">{it.sabores || '—'}</TableCell>
                              <TableCell className="text-xs text-right">
                                {num(it.quantidade)}
                              </TableCell>
                              <TableCell className="text-xs text-right">{brl(it.valor)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : null}

                  {modalLancamento ? (
                    <div className="rounded-md border p-3 text-xs">
                      <p className="font-semibold mb-1">Compra vinculada</p>
                      <p>{String((modalLancamento as Record<string, unknown>).descricao || '')}</p>
                      <p className="text-muted-foreground mt-1">
                        {brl(Number((modalLancamento as Record<string, unknown>).valor || 0))} ·{' '}
                        {String((modalLancamento as Record<string, unknown>).data || '').slice(
                          0,
                          10,
                        )}
                      </p>
                    </div>
                  ) : null}
                </div>
              )}
            </DialogContent>
          </Dialog>
        </>
      ) : null}
    </div>
  )
}
