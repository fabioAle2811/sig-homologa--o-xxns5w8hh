import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, AlertTriangle, Loader2, Filter, Download } from 'lucide-react'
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
import { Badge } from '@/components/ui/badge'
import pb from '@/lib/pocketbase/client'
import { fetchFiliais, type FilialListItem } from '@/services/filiais'

/**
 * MovimentoEstoque — aba "Período" do Kardex.
 *
 * Balanço por item no período: abertura, entradas e saídas DECOMPOSTAS por origem
 * e fechamento, tudo valorizado em R$.
 *
 * Nasceu do benchmark Mogo x SIG (rel 94 — Análise do Movimento de Estoque Sintético).
 * O Kardex conta a HISTÓRIA de um item; esta tela é o BALANÇO de muitos itens.
 *
 * A conferência (abertura + entradas − saídas vs estoque_atual) é APENAS ALERTA,
 * nunca bloqueia — decisão do Fábio em 16/11/2026.
 */

type Linha = {
  item_tipo: 'sku' | 'produto'
  item_id: string
  codigo: string
  nome: string
  grupo: string
  unidade: string
  ativo: boolean
  abertura: number
  ent_compra: number
  ent_ajuste: number
  ent_producao: number
  ent_outras: number
  sai_venda: number
  sai_manual: number
  sai_perda: number
  sai_equipe: number
  sai_outras: number
  fechamento: number
  custo: number
  valor: number
  estoque_atual: number
  desvio: number
  alerta: boolean
  minimo: number
  abaixo_minimo: boolean
  qtd_movs: number
  tem_movimento: boolean
}

type Resposta = {
  sucesso: boolean
  de: string
  ate: string
  filial: string
  modo: string
  total_itens: number
  itens_com_movimento: number
  itens_com_alerta: number
  totais: {
    abertura_qtd: number
    entradas_qtd: number
    saidas_qtd: number
    fechamento_qtd: number
    abertura_valor: number
    entradas_valor: number
    saidas_valor: number
    fechamento_valor: number
    valor_total: number
  }
  linhas: Linha[]
}

function hojeISO(): string {
  return new Date().toISOString().slice(0, 10)
}

function diasAtrasISO(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d.toISOString().slice(0, 10)
}

const brl = (n: number | null | undefined): string =>
  (n ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

const qtd = (n: number | null | undefined, casas = 3): string =>
  (n ?? 0).toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: casas,
  })

/** Rotulo completo de cada coluna — o cabecalho mostra a forma curta (a coluna
 *  tem 7-8% de largura) e o title entrega o nome inteiro ao passar o mouse. */
const TITULOS: Partial<Record<keyof Linha, string>> = {
  codigo: 'Código do item',
  nome: 'Item',
  item_tipo: 'Tipo de item',
  abertura: 'Saldo inicial',
  ent_compra: 'Entradas por compra',
  ent_ajuste: 'Entradas por ajuste',
  sai_venda: 'Saídas por venda',
  sai_manual: 'Saídas manuais',
  sai_perda: 'Saídas por perda',
  fechamento: 'Saldo final',
  custo: 'Custo médio',
  valor: 'Valor em estoque',
  desvio: 'Desvio entre o filme e o estoque do cadastro',
}

function celulaValor(v: number) {
  if (Math.abs(v) < 0.005)
    return <td className="px-1.5 py-1 text-right text-xs text-muted-foreground">—</td>
  return (
    <td
      className={`px-1.5 py-1 text-right text-xs tabular-nums ${v < 0 ? 'text-red-600' : 'text-foreground'}`}
    >
      {brl(v)}
    </td>
  )
}

export function MovimentoEstoque() {
  const [de, setDe] = useState(diasAtrasISO(30))
  const [ate, setAte] = useState(hojeISO())
  const [filial, setFilial] = useState<string>(() => {
    try {
      return localStorage.getItem('kardex_filial_default') || 'todas'
    } catch {
      return 'todas'
    }
  })
  const [modo, setModo] = useState<'movimento' | 'saldo'>('movimento')
  const [filiais, setFiliais] = useState<FilialListItem[]>([])
  const [dados, setDados] = useState<Resposta | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [ordem, setOrdem] = useState<{ campo: keyof Linha; dir: 'asc' | 'desc' }>({
    campo: 'valor',
    dir: 'desc',
  })
  const [pagina, setPagina] = useState(1)
  /** Filtro por divergencia: mostra os itens cujo |desvio| >= este valor.
   *  Vazio = sem filtro. O desvio tem SINAL (fechamento - estoque_atual) e está
   *  na unidade do proprio item, entao o corte é por modulo: senao um desvio de
   *  -144 (produziu mais do que o cadastro diz) ficaria de fora de ">= 100". */
  const [desvioMin, setDesvioMin] = useState('')
  const porPagina = 40

  useEffect(() => {
    fetchFiliais()
      .then(setFiliais)
      .catch((err) => console.error('[movimento] filiais:', err))
  }, [])

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    try {
      const params = new URLSearchParams({ de, ate, filial, modo })
      const resp = await pb.send<Resposta>(`/backend/v1/estoque/movimento?${params.toString()}`, {
        method: 'GET',
      })
      if (!resp?.sucesso) {
        setErro('Não foi possível calcular o movimento do estoque.')
        setDados(null)
      } else {
        setDados(resp)
        setPagina(1)
      }
    } catch (err) {
      console.error('[movimento] erro:', err)
      setErro(
        'Não foi possível calcular o movimento do estoque. Verifique o período e tente novamente.',
      )
      setDados(null)
    } finally {
      setCarregando(false)
    }
  }, [de, ate, filial, modo])

  useEffect(() => {
    carregar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const mudarFilial = (nova: string) => {
    setFilial(nova)
    try {
      localStorage.setItem('kardex_filial_default', nova)
    } catch {
      /* ignorado */
    }
  }

  /** Aplicado ANTES da ordenacao e da paginacao: o rodape (contagem e total de
   *  paginas) passa a refletir o recorte, e o filtro nunca esconde linha de
   *  outra pagina. */
  const filtradas = useMemo(() => {
    if (!dados) return []
    const corte = Number(String(desvioMin).replace(',', '.'))
    const usarCorte = String(desvioMin).trim() !== '' && Number.isFinite(corte)
    let arr = dados.linhas
    if (usarCorte) {
      const limite = Math.max(0, corte)
      arr = arr.filter((l) => Math.abs(l.desvio) >= limite)
    }
    return arr
  }, [dados, desvioMin])

  const ordenadas = useMemo(() => {
    if (!dados) return []
    const arr = [...filtradas]
    const { campo, dir } = ordem
    arr.sort((a, b) => {
      const va = a[campo]
      const vb = b[campo]
      if (typeof va === 'number' && typeof vb === 'number') {
        return dir === 'asc' ? va - vb : vb - va
      }
      const sa = String(va ?? '')
      const sb = String(vb ?? '')
      return dir === 'asc' ? sa.localeCompare(sb, 'pt-BR') : sb.localeCompare(sa, 'pt-BR')
    })
    return arr
  }, [filtradas, ordem, dados])

  const totalPaginas = Math.max(1, Math.ceil(ordenadas.length / porPagina))
  const paginaAtual = Math.min(pagina, totalPaginas)
  const visiveis = ordenadas.slice((paginaAtual - 1) * porPagina, paginaAtual * porPagina)

  const ordenarPor = (campo: keyof Linha) => {
    setOrdem((o) =>
      o.campo === campo ? { campo, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { campo, dir: 'desc' },
    )
  }

  const Th = ({
    campo,
    children,
    alinharDireita,
    largura,
  }: {
    campo: keyof Linha
    children: React.ReactNode
    alinharDireita?: boolean
    largura?: string
  }) => (
    <th
      onClick={() => ordenarPor(campo)}
      className={`cursor-pointer select-none whitespace-nowrap overflow-hidden px-1 py-1 text-[10px] font-medium uppercase tracking-[0.01em] hover:opacity-100 ${
        alinharDireita ? 'text-right' : 'text-left'
      } ${largura || ''}`}
      title={`${TITULOS[campo] || ''} — clique para ordenar`}
    >
      {children}
      {ordem.campo === campo ? (ordem.dir === 'asc' ? ' ↑' : ' ↓') : ''}
    </th>
  )

  const exportarCSV = () => {
    if (!dados) return
    const cab = [
      'Código',
      'Item',
      'Tipo',
      'Grupo',
      'Saldo inicial',
      'Entradas compra',
      'Entradas ajuste',
      'Entradas produção',
      'Saídas venda',
      'Saídas manual',
      'Saídas perda',
      'Saldo final',
      'Custo médio',
      'Valor',
      'Qtd final',
      'Estoque atual',
      'Desvio',
    ]
    const linhas = ordenadas.map((l) => [
      l.codigo,
      l.nome,
      l.item_tipo,
      l.grupo,
      l.abertura,
      l.ent_compra,
      l.ent_ajuste,
      l.ent_producao,
      l.sai_venda,
      l.sai_manual,
      l.sai_perda,
      l.fechamento,
      l.custo,
      l.valor,
      l.fechamento,
      l.estoque_atual,
      l.desvio,
    ])
    const csv = [cab, ...linhas]
      .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';'))
      .join('\n')
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `movimento-estoque_${de}_a_${ate}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const t = dados?.totais

  return (
    <div className="flex flex-col gap-3">
      {/* Filtros */}
      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 pt-4 pb-3">
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">Modo</label>
            <Select value={modo} onValueChange={(v) => setModo(v as 'movimento' | 'saldo')}>
              <SelectTrigger className="w-[190px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="movimento">Só com movimento</SelectItem>
                <SelectItem value="saldo">Todos com saldo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">Filial</label>
            <Select value={filial} onValueChange={mudarFilial}>
              <SelectTrigger className="w-[170px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todas">Todas</SelectItem>
                {filiais.map((f) => (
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
              value={de}
              onChange={(e) => setDe(e.target.value)}
              className="w-[150px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-muted-foreground">Até</label>
            <Input
              type="date"
              value={ate}
              onChange={(e) => setAte(e.target.value)}
              className="w-[150px]"
            />
          </div>
          {/* Filtro por desvio — recorta a TABELA, nao refaz o calculo. Fica do
              lado dos demais controles para manter a linha de 32px. */}
          <div className="flex flex-col gap-1">
            <label
              className="text-xs font-medium text-muted-foreground"
              title="Mostra os itens cujo desvio (em módulo) é maior ou igual a este valor. Desvio = saldo do filme − estoque atual do cadastro, na unidade do item."
            >
              Desvio ≥
            </label>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.001"
              placeholder="qualquer"
              value={desvioMin}
              onChange={(e) => {
                setDesvioMin(e.target.value)
                setPagina(1)
              }}
              className="w-[104px]"
              aria-label="Desvio maior ou igual a"
            />
          </div>
          <Button
            onClick={carregar}
            disabled={carregando}
            className="bg-foreground text-background hover:bg-foreground/90"
          >
            {carregando ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" />
            ) : (
              <Filter className="mr-1 h-4 w-4" />
            )}
            Calcular
          </Button>
          <Button variant="outline" onClick={exportarCSV} disabled={!dados || !dados.linhas.length}>
            <Download className="mr-1 h-4 w-4" />
            CSV
          </Button>
        </CardContent>
      </Card>

      {erro ? (
        <Card>
          <CardContent className="pt-4 text-sm text-destructive">{erro}</CardContent>
        </Card>
      ) : null}

      {/* Cards em R$ */}
      {t ? (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">Saldo inicial</p>
              <p className="text-lg font-bold">{brl(t.abertura_valor)}</p>
              <p className="text-[10px] text-muted-foreground">posição antes de {de}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowDownLeft className="h-3 w-3" /> Entradas
              </p>
              <p className="text-lg font-bold text-emerald-600">{brl(t.entradas_valor)}</p>
              <p className="text-[10px] text-muted-foreground">compra + ajuste + produção</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowUpRight className="h-3 w-3" /> Saídas
              </p>
              <p className="text-lg font-bold text-red-600">{brl(t.saidas_valor)}</p>
              <p className="text-[10px] text-muted-foreground">venda + manual + perda</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">Saldo final</p>
              <p className="text-lg font-bold">{brl(t.fechamento_valor)}</p>
              <p className="text-[10px] text-muted-foreground">posição em {ate}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4 pb-3">
              <p className="text-xs text-muted-foreground">Valor total do estoque</p>
              <p className="text-lg font-bold">{brl(t.valor_total)}</p>
              <p className="text-[10px] text-muted-foreground">
                {dados?.itens_com_movimento ?? 0} itens com movimento
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Alerta de conferência (nunca bloqueia) */}
      {dados && dados.itens_com_alerta > 0 ? (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            <strong>{dados.itens_com_alerta}</strong> de {dados.total_itens} itens com divergência
            entre o saldo calculado do filme e o <code>estoque_atual</code> do cadastro. É
            <strong> alerta informativo</strong> — não bloqueia nada.{' '}
            <button
              type="button"
              onClick={() => {
                setDesvioMin('0.011')
                setPagina(1)
              }}
              className="font-medium underline underline-offset-2 hover:text-amber-900"
            >
              Mostrar só os divergentes
            </button>
          </span>
        </div>
      ) : null}

      {/* Tabela */}
      <Card>
        <div className="overflow-x-auto">
          {/* Grafite: table-fixed + larguras em % (soma 100). Antes a tabela era
              auto: media 1593px num container de 1038px (555px de rolagem) e o
              thead usava bg-muted/40, classe que NAO existe no CSS gerado — o
              fundo ficava transparente. */}
          <table className="grafite-table w-full table-fixed">
            <thead>
              <tr>
                <Th campo="codigo" largura="w-[5%]">
                  Código
                </Th>
                <Th campo="nome" largura="w-[16%]">
                  Item
                </Th>
                <Th campo="item_tipo" largura="w-[4.5%]">
                  Tipo
                </Th>
                <Th campo="abertura" alinharDireita largura="w-[7.5%]">
                  S. inicial
                </Th>
                <Th campo="ent_compra" alinharDireita largura="w-[8%]">
                  E. compra
                </Th>
                <Th campo="ent_ajuste" alinharDireita largura="w-[8%]">
                  E. ajuste
                </Th>
                <Th campo="sai_venda" alinharDireita largura="w-[7.5%]">
                  S. venda
                </Th>
                <Th campo="sai_manual" alinharDireita largura="w-[7.5%]">
                  S. manual
                </Th>
                <Th campo="sai_perda" alinharDireita largura="w-[7.5%]">
                  S. perda
                </Th>
                <Th campo="fechamento" alinharDireita largura="w-[8%]">
                  S. final
                </Th>
                <Th campo="custo" alinharDireita largura="w-[7%]">
                  C. médio
                </Th>
                <Th campo="valor" alinharDireita largura="w-[8%]">
                  Valor
                </Th>
                <Th campo="desvio" alinharDireita largura="w-[5.5%]">
                  Desvio
                </Th>
              </tr>
            </thead>
            <tbody>
              {visiveis.map((l) => (
                <tr key={`${l.item_tipo}-${l.item_id}`} className="hover:bg-muted/30">
                  <td className="truncate px-1.5 py-1 text-xs tabular-nums text-muted-foreground">
                    {l.codigo || '—'}
                  </td>
                  <td className="truncate px-1.5 py-1 text-xs" title={l.nome}>
                    {l.nome}
                    {l.abaixo_minimo ? (
                      <Badge
                        variant="outline"
                        className="ml-2 border-amber-500/50 text-[10px] text-amber-600"
                      >
                        abaixo mín.
                      </Badge>
                    ) : null}
                  </td>
                  <td className="truncate px-1.5 py-1">
                    <span className="text-[10px] uppercase text-muted-foreground">
                      {l.item_tipo}
                    </span>
                  </td>
                  {celulaValor(l.abertura * l.custo)}
                  {celulaValor(l.ent_compra * l.custo)}
                  {celulaValor(l.ent_ajuste * l.custo)}
                  {celulaValor(-l.sai_venda * l.custo)}
                  {celulaValor(-l.sai_manual * l.custo)}
                  {celulaValor(-l.sai_perda * l.custo)}
                  <td
                    className={`px-1.5 py-1 text-right text-xs font-semibold tabular-nums ${
                      l.fechamento < 0 ? 'text-red-600' : ''
                    }`}
                    title={`${qtd(l.fechamento)} ${l.unidade}`}
                  >
                    {brl(l.valor)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-xs tabular-nums text-muted-foreground">
                    {brl(l.custo)}
                  </td>
                  <td className="px-1.5 py-1 text-right text-xs font-semibold tabular-nums">
                    {brl(l.valor)}
                  </td>
                  {/* DESVIO: antes 314 de 321 linhas diziam "ok" — texto igual
                      repetido nao informa nada. Agora o valor só aparece quando
                      ha divergencia (> 0,011, a mesma regra do backend); no resto
                      fica um traco, que e a convencao de "sem dado" ja usada nas
                      colunas de valor. */}
                  <td className="px-1.5 py-1 text-right text-xs tabular-nums">
                    {l.alerta ? (
                      <span
                        className="font-medium text-amber-700"
                        title={`Estoque no cadastro: ${qtd(l.estoque_atual)} ${l.unidade} · diferença de ${qtd(l.desvio)} ${l.unidade}`}
                      >
                        {l.desvio > 0 ? '+' : ''}
                        {qtd(l.desvio)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {!visiveis.length && !carregando ? (
                <tr>
                  <td colSpan={13} className="px-3 py-8 text-center text-sm text-muted-foreground">
                    Nenhum item com movimento no período.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t bg-muted/30 px-4 py-2 text-xs text-muted-foreground">
          <span>
            {ordenadas.length} itens · página {paginaAtual} de {totalPaginas}
          </span>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={paginaAtual <= 1}
              onClick={() => setPagina((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={paginaAtual >= totalPaginas}
              onClick={() => setPagina((p) => Math.min(totalPaginas, p + 1))}
            >
              Próxima
            </Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

export default MovimentoEstoque
