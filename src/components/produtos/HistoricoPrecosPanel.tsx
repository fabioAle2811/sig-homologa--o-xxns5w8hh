import { useEffect, useMemo, useRef, useState } from 'react'
import {
  History,
  Loader2,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Minus,
  Plus,
} from 'lucide-react'
import {
  fetchHistoricoPrecos,
  fetchCanaisVenda,
  reajusteDaSerie,
  diaCurto,
  brl,
  pctComSinal,
  type PrecoVigencia,
  type CanalNome,
} from '@/services/produtoPrecos'
import {
  fetchIpcaSerie,
  ipca12Meses,
  ipcaEntre,
  mesDaData,
  mesLegivel,
  type IpcaSerie,
} from '@/services/ipca'
import type { Produto } from '@/types/produtos'
import { AlterarPrecoModal } from './AlterarPrecoModal'

/**
 * Aba "Histórico de Preços" do cadastro do produto.
 *
 * MODELO (decidido pelo Fábio em 06/12/2026 — opção A):
 *   O preço atual É a vigência que cobre HOJE. Uma fonte só.
 *
 * Regras de honestidade:
 *  · Só o que está REGISTRADO vira ponto e linha da tabela. Nada sintético.
 *  · Produto sem vigência mostra "—": o sistema não tem registro de preço.
 *  · Reajuste da primeira vigência é travessão, nunca 0%.
 *  · IPCA vem da coleção `ipca_mensal` (base local, série de 2016).
 *  · COR DO REAJUSTE (06/12/2026): acima do IPCA do período é VERDE, abaixo é
 *    VERMELHO. É a leitura de negócio: repassar mais que a inflação preserva
 *    margem; repassar menos comprime.
 */
export function HistoricoPrecosPanel({
  produto,
  onPrecoAlterado,
}: {
  produto: Produto | null
  /** Avisa o editor que um canal mudou de preço, para atualizar o grid. */
  onPrecoAlterado?: (canalId: string, preco: number) => void
}) {
  const [linhas, setLinhas] = useState<PrecoVigencia[]>([])
  const [canais, setCanais] = useState<CanalNome[]>([])
  const [ipca, setIpca] = useState<IpcaSerie>({})
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [canalFiltro, setCanalFiltro] = useState<string>('todos')
  const [modalAberto, setModalAberto] = useState(false)
  const [recarga, setRecarga] = useState(0)

  useEffect(() => {
    let ativo = true
    if (!produto?.id) {
      setCarregando(false)
      return
    }
    setCarregando(true)
    setErro(null)
    Promise.all([fetchHistoricoPrecos(produto.id), fetchCanaisVenda(), fetchIpcaSerie()])
      .then(([historico, listaCanais, serieIpca]) => {
        if (!ativo) return
        setLinhas(historico)
        setCanais(listaCanais)
        setIpca(serieIpca)
      })
      .catch((e: unknown) => {
        if (!ativo) return
        setErro(e instanceof Error ? e.message : 'Não foi possível carregar o histórico.')
      })
      .finally(() => {
        if (ativo) setCarregando(false)
      })

    return () => {
      ativo = false
    }
  }, [produto?.id, recarga])

  /**
   * Recarrega a série depois de gravar uma vigência nova E avisa o pai para
   * refletir o preço no grid "Venda por Canal".
   *
   * POR QUE O AVISO EXISTE (pergunta do Fábio, 06/12/2026): o modal grava a
   * VIGÊNCIA (coleção produto_precos) e não toca em `produtos.venda_canais`.
   * Sem avisar o editor, o grid continuaria mostrando o preço velho — e ao
   * salvar o cadastro, ele regravaria o valor velho por cima. Com o aviso, o
   * formulário recebe o preço novo só naquele canal.
   */
  function recarregarSerie(canal?: string, preco?: number) {
    setModalAberto(false)
    setRecarga((n) => n + 1)
    if (onPrecoAlterado && canal && typeof preco === 'number') {
      onPrecoAlterado(canal, preco)
    }
  }

  const nomeCanal = useMemo(
    () => (id?: string) => (id ? canais.find((c) => c.id === id)?.nome || '' : ''),
    [canais],
  )

  const disponiveis = useMemo(() => {
    const ids = new Set(linhas.map((l) => l.canal_id || ''))
    return canais.filter((c) => ids.has(c.id))
  }, [linhas, canais])

  /** A série em ordem crescente (a mais antiga primeiro). */
  const cronologico = useMemo(() => {
    const base =
      canalFiltro === 'todos' ? linhas : linhas.filter((l) => (l.canal_id || '') === canalFiltro)
    return base.slice().sort((a, b) => (a.vigencia_inicio < b.vigencia_inicio ? -1 : 1))
  }, [linhas, canalFiltro])

  /** Ordem decrescente para a tabela: preço de hoje em cima. */
  const decrescente = useMemo(() => cronologico.slice().reverse(), [cronologico])

  const primeira = cronologico.length > 0 ? cronologico[0] : null
  const ultima = cronologico.length > 0 ? cronologico[cronologico.length - 1] : null

  /**
   * PREÇO QUE VALE HOJE.
   *
   * Não é simplesmente "a última linha": se alguém registrar uma vigência com
   * data FUTURA, a última da lista é o preço do futuro, não o de hoje. Usa a
   * vigência que cobre o instante atual; se nenhuma cobrir, cai para a última.
   */
  const precoAtual = useMemo(() => {
    const agora = Date.now()
    let v: PrecoVigencia | null = null
    for (const item of cronologico) {
      const ini = new Date(String(item.vigencia_inicio).slice(0, 10)).getTime()
      const fim = item.vigencia_fim
        ? new Date(String(item.vigencia_fim).slice(0, 10)).getTime()
        : null
      if (ini <= agora && (fim === null || fim > agora)) v = item
    }
    if (!v) v = ultima
    if (!v) return null
    const valor = Number(v.preco)
    if (!valor || valor <= 0) return null
    // "fechada" só quando o fim JÁ passou; fim no futuro ainda está em vigor
    const fimGravado = v.vigencia_fim
      ? new Date(String(v.vigencia_fim).slice(0, 10)).getTime()
      : null
    const encerrada = fimGravado !== null && fimGravado <= agora
    return {
      preco: valor,
      canal: nomeCanal(v.canal_id) || 'padrão',
      desde: String(v.vigencia_inicio).slice(0, 10),
      aberta: !encerrada,
    }
  }, [cronologico, ultima, nomeCanal])

  /** Variação da série: do PRIMEIRO registro ao preço que vale hoje. */
  const variacaoSerie = useMemo(() => {
    if (cronologico.length < 2 || !precoAtual) return null
    const de = Number(primeira?.preco || 0)
    if (!de || de <= 0) return null
    return {
      de,
      para: precoAtual.preco,
      pct: ((precoAtual.preco - de) / de) * 100,
      deData: String(primeira?.vigencia_inicio || ''),
      paraData: precoAtual.desde,
    }
  }, [cronologico, primeira, precoAtual])

  /** A vigência ANTERIOR ao preço que vale hoje (a que foi substituída por ele). */
  const anteriorDoAtual = useMemo(() => {
    if (!precoAtual) return null
    const tAtual = new Date(precoAtual.desde).getTime()
    let anterior: PrecoVigencia | null = null
    for (const v of cronologico) {
      const ini = new Date(String(v.vigencia_inicio).slice(0, 10)).getTime()
      if (ini < tAtual) anterior = v
    }
    return anterior
  }, [cronologico, precoAtual])

  /** Reajuste da vigência anterior para o preço que vale hoje. */
  const reajusteAtual = useMemo(() => {
    if (!precoAtual || !anteriorDoAtual) return null
    const base = Number(anteriorDoAtual.preco)
    if (!base || base <= 0) return null
    return ((precoAtual.preco - base) / base) * 100
  }, [precoAtual, anteriorDoAtual])

  /** IPCA do mesmo intervalo do reajuste mais recente. */
  const ipcaPeriodo = useMemo(() => {
    if (!anteriorDoAtual || !precoAtual) return null
    const de = mesDaData(String(anteriorDoAtual.vigencia_inicio))
    const ate = mesDaData(precoAtual.desde)
    const v = ipcaEntre(ipca, de, ate)
    return v === null ? null : { pct: v, de, ate }
  }, [ipca, anteriorDoAtual, precoAtual])

  const ipca12 = useMemo(() => ipca12Meses(ipca), [ipca])

  if (carregando) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        Carregando histórico de preços…
      </div>
    )
  }

  if (erro) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-destructive">
        <AlertTriangle className="h-4 w-4" />
        {erro}
      </div>
    )
  }

  if (linhas.length === 0) {
    return (
      <div className="flex flex-col items-start gap-2 p-6">
        <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <History className="h-4 w-4" />
          Histórico de Preços
        </div>
        <p className="text-xs text-muted-foreground">
          Nenhuma vigência de preço registrada para este produto.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold text-foreground">Histórico de Preços</h3>
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {linhas.length} {linhas.length === 1 ? 'vigência' : 'vigências'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {disponiveis.length > 0 && (
            <select
              value={canalFiltro}
              onChange={(ev) => setCanalFiltro(ev.target.value)}
              className="h-9 rounded-md border border-border bg-background px-2 text-xs text-foreground"
            >
              <option value="todos">Todos os canais</option>
              {disponiveis.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setModalAberto(true)}
            title="Registra uma nova vigência de preço para o canal escolhido."
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
          >
            <Plus className="h-3.5 w-3.5" />
            Alterar preço
          </button>
        </div>
      </div>

      {/* ---------- 3 cards ---------- */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card
          titulo="Preço atual"
          valor={precoAtual ? brl(precoAtual.preco) : '—'}
          detalhe={
            precoAtual
              ? `${precoAtual.canal} · desde ${diaCurto(precoAtual.desde)}${precoAtual.aberta ? '' : ' · vigência fechada'}`
              : 'sem vigência de preço'
          }
          tone="ok"
        />

        <Card
          titulo="Variação na série"
          valor={variacaoSerie ? pctComSinal(variacaoSerie.pct) : '—'}
          detalhe={
            variacaoSerie
              ? `${brl(variacaoSerie.de)} (${diaCurto(variacaoSerie.deData)}) → ${brl(variacaoSerie.para)} (${diaCurto(variacaoSerie.paraData)})`
              : 'série com um único ponto'
          }
          tone="neutro"
          icone={
            variacaoSerie ? (
              variacaoSerie.pct > 0 ? (
                <TrendingUp className="h-3.5 w-3.5" />
              ) : variacaoSerie.pct < 0 ? (
                <TrendingDown className="h-3.5 w-3.5" />
              ) : (
                <Minus className="h-3.5 w-3.5" />
              )
            ) : undefined
          }
        />

        <Card
          titulo="IPCA 12 meses"
          valor={ipca12 ? pctComSinal(ipca12.pct) : '—'}
          detalhe={
            ipca12
              ? `${mesLegivel(ipca12.de)} → ${mesLegivel(ipca12.ate)} · IBGE`
              : 'série de IPCA não carregada'
          }
          tone="neutro"
        />
      </div>

      {/* ---------- reajuste real ---------- */}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
          Reajuste real — descontada a inflação do período
        </div>
        {reajusteAtual !== null && ipcaPeriodo ? (
          <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <div>
              <div
                className={`font-mono text-lg tabular-nums ${
                  reajusteAtual - ipcaPeriodo.pct >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                {pctComSinal(reajusteAtual - ipcaPeriodo.pct)}
              </div>
              <div className="text-[11px] text-muted-foreground">
                reajuste {pctComSinal(reajusteAtual)} − IPCA {pctComSinal(ipcaPeriodo.pct)} (
                {mesLegivel(ipcaPeriodo.de)} → {mesLegivel(ipcaPeriodo.ate)})
              </div>
            </div>
            <div className="text-[11px] text-muted-foreground">
              {brl(Number(anteriorDoAtual?.preco || 0))} (
              {diaCurto(anteriorDoAtual?.vigencia_inicio)}) → {brl(precoAtual?.preco || 0)} (
              {diaCurto(precoAtual?.desde)})
            </div>
          </div>
        ) : (
          <div className="mt-1 text-[11px] text-muted-foreground">
            Indisponível: falta o índice do IPCA no intervalo, ou a série tem um único registro.
          </div>
        )}
      </div>

      {/* ---------- gráfico ---------- */}
      <GraficoEvolucao
        pontos={cronologico}
        canalRotulo={canalFiltro === 'todos' ? 'iFood' : nomeCanal(canalFiltro) || 'canal'}
      />

      {/* ---------- tabela: vigências, decrescente ---------- */}
      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-muted/40 text-muted-foreground">
              <th className="px-3 py-2 text-left font-medium">De</th>
              <th className="px-3 py-2 text-left font-medium">Até</th>
              <th className="px-3 py-2 text-left font-medium">Canal</th>
              <th className="px-3 py-2 text-right font-medium">Preço</th>
              <th className="px-3 py-2 text-right font-medium">Reajuste</th>
              <th className="px-3 py-2 text-right font-medium">IPCA</th>
              <th className="px-3 py-2 text-right font-medium">Real</th>
              <th className="px-3 py-2 text-left font-medium">Origem</th>
            </tr>
          </thead>
          <tbody>
            {decrescente.map((linha, idx) => {
              // na ordem decrescente, o anterior cronológico é o item SEGUINTE
              const anterior = idx < decrescente.length - 1 ? decrescente[idx + 1] : null
              const mesmoCanal =
                anterior && (anterior.canal_id || '') === (linha.canal_id || '') ? anterior : null
              const reaj = reajusteDaSerie(linha, mesmoCanal)

              let ipcaTrecho: number | null = null
              let real: number | null = null
              if (mesmoCanal) {
                const de = mesDaData(String(mesmoCanal.vigencia_inicio))
                const ate = mesDaData(String(linha.vigencia_inicio))
                ipcaTrecho = ipcaEntre(ipca, de, ate)
                if (reaj !== null && ipcaTrecho !== null) real = reaj - ipcaTrecho
              }

              const aberta = !linha.vigencia_fim
              const futura =
                new Date(String(linha.vigencia_inicio).slice(0, 10)).getTime() > Date.now()
              const vigente = aberta && !futura

              return (
                <tr
                  key={linha.id}
                  className={`border-b border-border/50 last:border-0 hover:bg-muted/20 ${
                    vigente ? 'bg-emerald-500/5' : ''
                  }`}
                >
                  <td className="px-3 py-2 whitespace-nowrap font-medium text-foreground">
                    {diaCurto(linha.vigencia_inicio)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {vigente ? (
                      <span className="font-medium text-emerald-600">vigente</span>
                    ) : futura ? (
                      <span className="text-sky-600">
                        a partir de {diaCurto(linha.vigencia_inicio)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">{diaCurto(linha.vigencia_fim)}</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {nomeCanal(linha.canal_id) || 'padrão'}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-medium text-foreground">
                    {brl(linha.preco)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {reaj === null ? (
                      <span
                        className="text-muted-foreground/60"
                        title="Primeira vigência da série: não há preço anterior"
                      >
                        —
                      </span>
                    ) : (
                      <span
                        className={
                          // Cor pela regra do reajuste real (pedido do Fábio,
                          // 06/12/2026): acima do IPCA do período é verde, abaixo
                          // é vermelho. Sem IPCA no trecho, fica neutro — não se
                          // pinta um número que não tem com o que comparar.
                          ipcaTrecho === null
                            ? 'text-muted-foreground'
                            : reaj >= ipcaTrecho
                              ? 'text-emerald-600'
                              : 'text-red-600'
                        }
                      >
                        {pctComSinal(reaj)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                    {ipcaTrecho === null ? '—' : pctComSinal(ipcaTrecho)}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums">
                    {real === null ? (
                      <span className="text-muted-foreground/60">—</span>
                    ) : (
                      <span
                        className={
                          real >= 0 ? 'text-emerald-600 font-medium' : 'text-red-600 font-medium'
                        }
                      >
                        {pctComSinal(real)}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">
                    {linha.origem === 'IMPORTACAO_EXCEL'
                      ? 'planilha'
                      : linha.origem === 'MANUAL'
                        ? 'manual'
                        : linha.origem || '—'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-[11px] leading-snug text-muted-foreground">
        Cada linha é uma vigência registrada; a marcada <strong>vigente</strong> é o preço de hoje.
        IPCA: série oficial do IBGE guardada na base (coleção <code>ipca_mensal</code>, 2016 em
        diante). O <strong>Real</strong> é o reajuste menos a inflação do mesmo intervalo —{' '}
        <span className="text-emerald-600">verde</span> quando o preço subiu acima da inflação,{' '}
        <span className="text-red-600">vermelho</span> quando ficou abaixo.
      </p>

      <AlterarPrecoModal
        aberto={modalAberto}
        produtoId={produto?.id || ''}
        produtoNome={produto?.nome || ''}
        vigencias={linhas}
        canais={disponiveis.length > 0 ? disponiveis : canais}
        canalInicial={canalFiltro !== 'todos' ? canalFiltro : undefined}
        ipcaPeriodo={ipcaPeriodo ? ipcaPeriodo.pct : null}
        onFechar={() => setModalAberto(false)}
        onSalvo={(canal, preco) => recarregarSerie(canal, preco)}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ */

function Card(props: {
  titulo: string
  valor: string
  detalhe: string
  tone: 'ok' | 'warn' | 'neutro'
  icone?: React.ReactNode
}) {
  const cor =
    props.tone === 'ok'
      ? 'border-emerald-500/30 bg-emerald-500/5'
      : props.tone === 'warn'
        ? 'border-amber-500/40 bg-amber-500/5'
        : 'border-border bg-card'
  return (
    <div className={`rounded-xl border p-4 ${cor}`}>
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
        {props.icone}
        {props.titulo}
      </div>
      <div className="mt-1 font-mono text-lg tabular-nums text-foreground">{props.valor}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{props.detalhe}</div>
    </div>
  )
}

/**
 * Gráfico de linha em SVG, eixo do tempo em escala REAL.
 *
 * Desenha SÓ os pontos registrados, ligados por linha. O último ponto (a
 * vigência aberta, isto é, o preço de hoje) vem destacado.
 *
 * NÃO há área sombreada nem marca entre o fim da série e o preço atual: a série
 * termina onde o último registro está, e o intervalo até hoje não tem dado.
 * Desenhar algo ali seria INFERIR alteração que os dados não mostram
 * (correção do Fábio, 06/12/2026).
 */
function GraficoEvolucao({
  pontos,
  canalRotulo,
}: {
  pontos: PrecoVigencia[]
  canalRotulo: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [largura, setLargura] = useState(640)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect?.width
      if (w && w > 0) setLargura(Math.max(320, Math.floor(w)))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const alt = 220
  const pad = { top: 16, right: 18, bottom: 30, left: 46 }

  const eixo = useMemo(() => {
    if (pontos.length === 0) return null
    const datas = pontos.map((p) => new Date(String(p.vigencia_inicio).slice(0, 10)).getTime())
    const precos = pontos.map((p) => Number(p.preco))
    if (precos.length === 0) return null
    const pMin = Math.min(...precos)
    const pMax = Math.max(...precos)
    const folga = Math.max(2, (pMax - pMin) * 0.15)
    return {
      tMin: Math.min(...datas),
      tMax: Math.max(...datas),
      pMin: Math.max(0, pMin - folga),
      pMax: pMax + folga,
    }
  }, [pontos])

  if (!eixo) {
    return (
      <div className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
        Sem pontos para desenhar a evolução.
      </div>
    )
  }

  const larg = largura
  const largUtil = larg - pad.left - pad.right
  const altUtil = alt - pad.top - pad.bottom
  const x = (t: number) =>
    pad.left + ((t - eixo.tMin) / Math.max(1, eixo.tMax - eixo.tMin)) * largUtil
  const y = (v: number) =>
    pad.top + altUtil - ((v - eixo.pMin) / Math.max(1, eixo.pMax - eixo.pMin)) * altUtil

  const coords = pontos.map((p) => ({
    x: x(new Date(String(p.vigencia_inicio).slice(0, 10)).getTime()),
    y: y(Number(p.preco)),
    preco: Number(p.preco),
    data: String(p.vigencia_inicio).slice(0, 10),
  }))

  const linha = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(' ')

  const anos: number[] = []
  const anoIni = new Date(eixo.tMin).getFullYear()
  const anoFim = new Date(eixo.tMax).getFullYear()
  const passo = Math.max(1, Math.ceil((anoFim - anoIni) / 6))
  for (let a = anoIni; a <= anoFim; a += passo) anos.push(a)

  const ultimo = coords.length ? coords[coords.length - 1] : null

  return (
    <div className="rounded-xl border border-border bg-card p-4" ref={ref}>
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[11px] uppercase tracking-wide text-muted-foreground">
          Evolução do preço
        </span>
        <span className="text-[11px] text-muted-foreground">
          R$ por unidade · {canalRotulo} · eixo do tempo em escala real
        </span>
      </div>

      <svg
        width="100%"
        height={alt}
        viewBox={`0 0 ${larg} ${alt}`}
        role="img"
        aria-label="Evolução do preço"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const v = eixo.pMin + (eixo.pMax - eixo.pMin) * (1 - f)
          const yy = pad.top + altUtil * f
          return (
            <g key={f}>
              <line
                x1={pad.left}
                y1={yy}
                x2={larg - pad.right}
                y2={yy}
                stroke="currentColor"
                strokeOpacity="0.08"
              />
              <text
                x={pad.left - 6}
                y={yy + 3}
                textAnchor="end"
                fontSize="9"
                fill="currentColor"
                fillOpacity="0.45"
              >
                {Math.round(v)}
              </text>
            </g>
          )
        })}

        {anos.map((a) => {
          const t = new Date(`${a}-01-01`).getTime()
          if (t < eixo.tMin || t > eixo.tMax) return null
          return (
            <text
              key={a}
              x={x(t)}
              y={alt - 8}
              textAnchor="middle"
              fontSize="9"
              fill="currentColor"
              fillOpacity="0.45"
            >
              {a}
            </text>
          )
        })}

        {coords.length > 1 && (
          <path d={linha} fill="none" stroke="currentColor" strokeOpacity="0.75" strokeWidth="2" />
        )}

        {coords.map((c, i) => (
          <circle
            key={i}
            cx={c.x}
            cy={c.y}
            r={i === coords.length - 1 ? 3.5 : 2.5}
            fill="currentColor"
            fillOpacity={i === coords.length - 1 ? 0.9 : 0.6}
          />
        ))}

        {ultimo && (
          <g>
            <circle cx={ultimo.x} cy={ultimo.y} r="4" fill="#16A34A" />
            <text
              x={ultimo.x - 6}
              y={ultimo.y - 8}
              textAnchor="end"
              fontSize="9"
              fill="#16A34A"
              fontWeight="600"
            >
              {diaCurto(ultimo.data)}
            </text>
          </g>
        )}
      </svg>

      <p className="mt-1 text-[11px] leading-snug text-muted-foreground">
        Cada ponto é uma vigência registrada; o ponto verde é a vigência aberta — o preço de hoje.
      </p>
    </div>
  )
}
