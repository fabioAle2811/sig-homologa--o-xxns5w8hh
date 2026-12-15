import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EyeOff, Eye, Link2Off, Loader2, Plus, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Textarea } from '@/components/ui/textarea'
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
import { toast } from '@/hooks/use-toast'
import { useAuth } from '@/context/AuthContext'
import { getFriendlyErrorMessage } from '@/lib/pocketbase/error-labels'
import { ContaVendaCombobox, limparCacheContasVenda } from '@/components/ContaVendaCombobox'
import {
  APRESENTACOES,
  alternarOcultoNoCardapio,
  confirmarSugestao,
  criarItemCardapio,
  criarVinculo,
  fetchCardapioDePara,
  fetchSugestoesVinculo,
  inativarVinculo,
  situacaoNoCardapio,
  textoPrecoCanal,
  type Apresentacao,
  type CardapioDeParaResposta,
  type CardapioItemDePara,
  type CardapioModelo,
  type CardapioSecao,
  type CardapioVinculo,
  type SituacaoNoCardapio,
  type SugestaoVinculo,
  type ContaVenda,
} from '@/services/cardapio'

/* ============================================================
   DE-PARA DO CARDÁPIO (Vendas › Cardápios › De-Para) — 13/12/2026
   Catálogo único de itens; cada cardápio (filial + formato) filtra pela
   filial do cadastro do item e lê o preço do canal do formato.
   O vínculo é SEMPRE pelo código da conta N4 Destinado a venda.
   Vínculo errado: Desvincular (inativa com motivo) e vincular de novo.
   ============================================================ */

type Status = { nivel: 'ok' | 'aviso' | 'erro'; texto: string }

const GERAL = 'geral'

function statusDoItem(item: CardapioItemDePara, canais: { id: string; nome: string }[]): Status {
  if (item.vinculos.length === 0) return { nivel: 'erro', texto: 'Sem vínculo' }
  const semVenda = item.vinculos.find((v) => !v.conta_destinado_venda)
  if (semVenda)
    return {
      nivel: 'erro',
      texto: `Conta ${semVenda.codigo} sem Destinado a venda: desvincule`,
    }
  const semVivo = item.vinculos.find((v) => !v.item_vivo)
  if (semVivo) return { nivel: 'erro', texto: `Código ${semVivo.codigo} sem item ativo` }
  for (const c of canais) {
    const t = textoPrecoCanal(item.vinculos, c.id)
    if (t.algum && !t.completo)
      return { nivel: 'erro', texto: `Apresentação sem preço em ${c.nome}` }
  }
  const mesa = canais.find((c) => c.nome.toLowerCase() === 'mesa')
  if (mesa && textoPrecoCanal(item.vinculos, mesa.id).algum) {
    const fora = canais.filter(
      (c) => c.id !== mesa.id && !textoPrecoCanal(item.vinculos, c.id).algum,
    )
    if (fora.length > 0)
      return {
        nivel: 'aviso',
        texto: `Fora de ${fora.map((c) => c.nome).join(', ')}`,
      }
  }
  if (
    !item.vinculos.some((v) => Object.values(v.precos).some((p) => p.habilitado && p.preco > 0))
  ) {
    return { nivel: 'aviso', texto: 'Sem preço em nenhum canal' }
  }
  return { nivel: 'ok', texto: 'Vinculado' }
}

const COR_STATUS: Record<Status['nivel'], string> = {
  ok: 'text-success',
  aviso: 'text-warning',
  erro: 'text-destructive font-medium',
}

function rotuloSecao(s: CardapioSecao, porId: Record<string, CardapioSecao>): string {
  const pai = s.secao_pai ? porId[s.secao_pai] : null
  return pai ? `${pai.nome} › ${s.nome}` : s.nome
}

function pendenteNoCardapio(s: SituacaoNoCardapio): boolean {
  return !s.entra || s.nivel !== 'ok'
}

export default function CardapioDePara() {
  const { role } = useAuth()
  const podeEditar = role === 'Admin' || role === 'Gestor'

  const [dados, setDados] = useState<CardapioDeParaResposta | null>(null)
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [abaRaiz, setAbaRaiz] = useState<string>('todas')
  const [cardapioSel, setCardapioSel] = useState<string>(GERAL)
  const [soPendentes, setSoPendentes] = useState(false)
  const [sugestoesAberto, setSugestoesAberto] = useState(false)
  const [novoAberto, setNovoAberto] = useState(false)
  const [desvincular, setDesvincular] = useState<{
    item: CardapioItemDePara
    v: CardapioVinculo
  } | null>(null)
  const [vincularEm, setVincularEm] = useState<CardapioItemDePara | null>(null)
  const [alternando, setAlternando] = useState<string | null>(null)

  const carregar = useCallback(async (silencioso = false) => {
    if (!silencioso) setStatus('loading')
    try {
      const r = await fetchCardapioDePara()
      setDados(r)
      setStatus('ready')
    } catch {
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const secoesPorId = useMemo(() => {
    const m: Record<string, CardapioSecao> = {}
    for (const s of dados?.secoes || []) m[s.id] = s
    return m
  }, [dados])

  const raizes = useMemo(
    () => (dados?.secoes || []).filter((s) => !s.secao_pai).sort((a, b) => a.ordem - b.ordem),
    [dados],
  )

  // Seções na ordem de leitura: cada raiz seguida das filhas
  const secoesOrdenadas = useMemo(() => {
    const todas = dados?.secoes || []
    const out: CardapioSecao[] = []
    for (const r of raizes) {
      out.push(r)
      todas
        .filter((s) => s.secao_pai === r.id)
        .sort((a, b) => a.ordem - b.ordem)
        .forEach((f) => out.push(f))
    }
    return out
  }, [dados, raizes])

  const canais = useMemo(() => dados?.canais || [], [dados])
  const codigosVinculados = useMemo(() => {
    const set = new Set<number>()
    for (const it of dados?.itens || []) for (const v of it.vinculos) set.add(v.codigo)
    return set
  }, [dados])
  const cardapios = useMemo(() => dados?.cardapios || [], [dados])
  const cardapio: CardapioModelo | null = useMemo(
    () => cardapios.find((c) => c.id === cardapioSel) || null,
    [cardapios, cardapioSel],
  )
  const nomeCanalCardapio = useMemo(
    () => (cardapio ? canais.find((c) => c.id === cardapio.canal_id)?.nome || 'canal' : ''),
    [cardapio, canais],
  )

  const blocos = useMemo(() => {
    if (!dados) return []
    return secoesOrdenadas
      .filter((s) => abaRaiz === 'todas' || s.id === abaRaiz || s.secao_pai === abaRaiz)
      .map((s) => {
        const itens = dados.itens
          .filter((it) => it.secao_id === s.id)
          .map((it) => ({
            it,
            st: statusDoItem(it, canais),
            sit: cardapio ? situacaoNoCardapio(it, cardapio, nomeCanalCardapio) : null,
          }))
          .filter((x) => {
            if (!soPendentes) return true
            return x.sit ? pendenteNoCardapio(x.sit) : x.st.nivel !== 'ok'
          })
          .sort(
            (a, b) =>
              (a.it.ordem || 0) - (b.it.ordem || 0) ||
              a.it.nome_cardapio.localeCompare(b.it.nome_cardapio, 'pt-BR'),
          )
        return { secao: s, itens }
      })
      .filter((b) => b.itens.length > 0)
  }, [dados, secoesOrdenadas, abaRaiz, soPendentes, canais, cardapio, nomeCanalCardapio])

  const totalItens = dados?.itens.length || 0
  const resumo = useMemo(() => {
    if (!dados) return ''
    if (cardapio) {
      const sits = dados.itens.map((it) => situacaoNoCardapio(it, cardapio, nomeCanalCardapio))
      const entram = sits.filter((s) => s.entra).length
      return `${entram} entram · ${sits.length - entram} fora`
    }
    const pend = dados.itens.filter((it) => statusDoItem(it, canais).nivel !== 'ok').length
    return `${totalItens} itens · ${pend} com pendência`
  }, [dados, cardapio, nomeCanalCardapio, canais, totalItens])

  const alternarOculto = async (item: CardapioItemDePara, ocultar: boolean) => {
    if (!cardapio) return
    setAlternando(item.id)
    try {
      await alternarOcultoNoCardapio(cardapio.id, item.id, ocultar)
      await carregar(true)
    } catch (err) {
      toast({
        title: 'Não foi possível alterar o item neste cardápio',
        description: getFriendlyErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setAlternando(null)
    }
  }

  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">Vendas › Cardápios</p>
          <h1 className="text-2xl font-semibold">De-Para · Cardápio ↔ Plano de Contas</h1>
          <p className="text-sm text-muted-foreground max-w-3xl">
            Um catálogo de itens para todos os cardápios. O vínculo é sempre pelo código da conta N4
            marcada como Destinado a venda; o preço vem do item ativo desse código. Cada cardápio
            filtra pela filial do cadastro do item e lê o preço do seu canal. Esta tela não altera
            preço.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => void carregar()} disabled={status === 'loading'}>
            <RefreshCw className="w-4 h-4 mr-2" aria-hidden="true" />
            Atualizar
          </Button>
          {podeEditar && (
            <>
              <Button
                variant="outline"
                onClick={() => setNovoAberto(true)}
                disabled={status !== 'ready'}
              >
                <Plus className="w-4 h-4 mr-2" aria-hidden="true" />
                Novo item
              </Button>
              <Button onClick={() => setSugestoesAberto(true)} disabled={status !== 'ready'}>
                <Sparkles className="w-4 h-4 mr-2" aria-hidden="true" />
                Sugerir vínculos
              </Button>
            </>
          )}
        </div>
      </header>

      {status === 'ready' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="sel-cardapio" className="text-sm">
              Ver como
            </Label>
            <Select value={cardapioSel} onValueChange={setCardapioSel}>
              <SelectTrigger id="sel-cardapio" className="w-[300px]" aria-label="Cardápio">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={GERAL}>De-Para geral (todos os canais)</SelectItem>
                {cardapios.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {cardapio && (
              <span className="text-sm text-muted-foreground">
                Filial {cardapio.filial_nome || '—'} · preço do canal {nomeCanalCardapio}
              </span>
            )}
            {cardapios.length === 0 && (
              <span className="text-sm text-warning">
                Nenhum cardápio por filial cadastrado ainda.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="tablist" aria-label="Seções do cardápio" className="flex flex-wrap gap-1">
              {[{ id: 'todas', nome: 'Todas' }, ...raizes].map((s) => (
                <Button
                  key={s.id}
                  role="tab"
                  aria-selected={abaRaiz === s.id}
                  size="sm"
                  variant={abaRaiz === s.id ? 'default' : 'outline'}
                  onClick={() => setAbaRaiz(s.id)}
                >
                  {s.nome}
                </Button>
              ))}
            </div>
            <label className="ml-auto flex items-center gap-2 text-sm">
              <Checkbox checked={soPendentes} onCheckedChange={(v) => setSoPendentes(v === true)} />
              {cardapio ? 'Só fora ou com pendência' : 'Só pendentes'}
            </label>
            <span className="text-sm text-muted-foreground">{resumo}</span>
          </div>
        </div>
      )}

      {status === 'loading' && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-12 justify-center">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Carregando o De-Para do cardápio…
        </div>
      )}

      {status === 'error' && (
        <div className="border border-destructive bg-card p-6 text-center space-y-2">
          <p className="text-sm font-medium text-destructive">
            Não foi possível carregar o De-Para do cardápio.
          </p>
          <Button variant="outline" size="sm" onClick={() => void carregar()}>
            Tentar novamente
          </Button>
        </div>
      )}

      {status === 'ready' && totalItens === 0 && (
        <div className="border border-dashed bg-card p-8 text-center space-y-2 max-w-2xl mx-auto">
          <p className="text-sm font-medium">Nenhum item de cardápio cadastrado ainda.</p>
          <p className="text-sm text-muted-foreground">
            Comece por <strong>Sugerir vínculos</strong>: o sistema propõe só pares com nome
            idêntico (ex.: Caprese e Caprese Individual) entre contas Destinado a venda, e nada é
            gravado sem a sua confirmação. O resto se vincula em <strong>Novo item</strong>, pelo
            código da conta N4.
          </p>
        </div>
      )}

      {status === 'ready' && totalItens > 0 && blocos.length === 0 && (
        <p className="text-sm text-muted-foreground text-center py-8">
          Nenhum item pendente nesta seção. Desmarque o filtro para ver todos.
        </p>
      )}

      {status === 'ready' &&
        blocos.map(({ secao, itens }) => (
          <section key={secao.id} aria-labelledby={`sec-${secao.id}`} className="space-y-2">
            <h2 id={`sec-${secao.id}`} className="text-base font-semibold">
              {rotuloSecao(secao, secoesPorId)}
            </h2>
            <div className="overflow-x-auto border bg-card">
              <table className="grafite-head w-full min-w-[860px] text-sm">
                <thead>
                  <tr>
                    <th scope="col" className="text-left px-3 py-2 w-[18%]">
                      Item do cardápio
                    </th>
                    <th scope="col" className="text-left px-3 py-2 w-[32%]">
                      Apresentações (código · item ativo)
                    </th>
                    {cardapio ? (
                      <th scope="col" className="text-right px-3 py-2">
                        {nomeCanalCardapio}
                      </th>
                    ) : (
                      canais.map((c) => (
                        <th key={c.id} scope="col" className="text-right px-3 py-2">
                          {c.nome}
                        </th>
                      ))
                    )}
                    <th scope="col" className="text-left px-3 py-2 w-[18%]">
                      {cardapio ? 'Neste cardápio' : 'Status'}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {itens.map(({ it, st, sit }) => {
                    const oculto = cardapio ? cardapio.itens_ocultos.includes(it.id) : false
                    return (
                      <tr key={it.id} className="border-t">
                        <th scope="row" className="text-left font-medium px-3 py-2 align-top">
                          {it.nome_cardapio}
                          {!it.exibir && (
                            <span className="block text-xs text-muted-foreground">
                              fora do impresso
                            </span>
                          )}
                          {podeEditar && it.vinculos.length < APRESENTACOES.length && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="mt-1 h-7 px-2 text-xs"
                              onClick={() => setVincularEm(it)}
                            >
                              <Plus className="w-3 h-3 mr-1" aria-hidden="true" />
                              código
                            </Button>
                          )}
                        </th>
                        <td className="px-3 py-2 align-top">
                          {it.vinculos.length === 0 && (
                            <span className="text-muted-foreground">—</span>
                          )}
                          {[...it.vinculos]
                            .sort((a, b) => a.ordem_preco - b.ordem_preco)
                            .map((v) => (
                              <div key={v.id} className="flex items-start gap-1 leading-6">
                                <div className="flex-1">
                                  <span className="font-medium">{v.apresentacao}</span>{' '}
                                  <span className="font-mono text-xs">{v.codigo}</span>{' '}
                                  {v.item_vivo ? (
                                    <span className="text-muted-foreground">
                                      · {v.item_vivo.nome}
                                      {v.item_vivo.colecao === 'skus' ? ' (insumo)' : ''}
                                    </span>
                                  ) : (
                                    <span className="text-destructive">· sem item ativo</span>
                                  )}
                                  {!v.conta_destinado_venda && (
                                    <span className="block text-xs text-destructive">
                                      conta sem Destinado a venda
                                    </span>
                                  )}
                                </div>
                                {podeEditar && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-1 text-xs text-muted-foreground"
                                    aria-label={`Desvincular ${v.apresentacao} ${v.codigo} de ${it.nome_cardapio}`}
                                    title="Desvincular"
                                    onClick={() => setDesvincular({ item: it, v })}
                                  >
                                    <Link2Off className="w-3 h-3" aria-hidden="true" />
                                  </Button>
                                )}
                              </div>
                            ))}
                        </td>
                        {cardapio && sit ? (
                          <td className="px-3 py-2 text-right align-top font-mono tabular-nums">
                            {sit.entra ? (
                              <span className={sit.nivel === 'erro' ? 'text-destructive' : ''}>
                                {sit.preco}
                              </span>
                            ) : (
                              <span className="text-muted-foreground font-sans text-xs">—</span>
                            )}
                          </td>
                        ) : (
                          canais.map((c) => {
                            const t = textoPrecoCanal(it.vinculos, c.id)
                            return (
                              <td
                                key={c.id}
                                className="px-3 py-2 text-right align-top font-mono tabular-nums"
                              >
                                {t.algum ? (
                                  <span className={t.completo ? '' : 'text-destructive'}>
                                    {t.texto}
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground font-sans text-xs">
                                    não habilitado
                                  </span>
                                )}
                              </td>
                            )
                          })
                        )}
                        {cardapio && sit ? (
                          <td className="px-3 py-2 align-top">
                            <span
                              className={
                                sit.entra ? COR_STATUS[sit.nivel] : 'text-muted-foreground'
                              }
                            >
                              {sit.entra ? sit.texto : `Fora: ${sit.texto}`}
                            </span>
                            {podeEditar && (
                              <Button
                                variant="ghost"
                                size="sm"
                                className="mt-1 h-7 px-2 text-xs block"
                                disabled={alternando === it.id}
                                onClick={() => void alternarOculto(it, !oculto)}
                              >
                                {oculto ? (
                                  <>
                                    <Eye className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                                    Mostrar aqui
                                  </>
                                ) : (
                                  <>
                                    <EyeOff className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                                    Ocultar aqui
                                  </>
                                )}
                              </Button>
                            )}
                          </td>
                        ) : (
                          <td className={`px-3 py-2 align-top ${COR_STATUS[st.nivel]}`}>
                            {st.texto}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}

      {dados && (
        <SugestoesDialog
          open={sugestoesAberto}
          onOpenChange={(v) => {
            setSugestoesAberto(v)
            if (!v) void carregar(true)
          }}
          secoes={secoesOrdenadas}
          secoesPorId={secoesPorId}
        />
      )}
      {dados && (
        <NovoItemDialog
          open={novoAberto}
          onOpenChange={(v) => {
            setNovoAberto(v)
            if (!v) {
              limparCacheContasVenda()
              void carregar(true)
            }
          }}
          secoes={secoesOrdenadas}
          secoesPorId={secoesPorId}
          codigosVinculados={codigosVinculados}
        />
      )}
      <DesvincularDialog
        alvo={desvincular}
        onClose={(gravou) => {
          setDesvincular(null)
          if (gravou) void carregar(true)
        }}
      />
      <VincularCodigoDialog
        item={vincularEm}
        codigosVinculados={codigosVinculados}
        onClose={(gravou) => {
          setVincularEm(null)
          if (gravou) void carregar(true)
        }}
      />

      <p className="text-xs text-muted-foreground">
        Preço, canal e filiais se editam no cadastro:{' '}
        <Link to="/produtos" className="underline">
          Produtos
        </Link>{' '}
        e{' '}
        <Link to="/insumos" className="underline">
          Insumos
        </Link>
        . Destinado a venda se marca no Plano Gerencial de Contas.
      </p>
    </div>
  )
}

/* ---------------- Desvincular (inativa com motivo; nunca deleta) ---------------- */

function DesvincularDialog({
  alvo,
  onClose,
}: {
  alvo: { item: CardapioItemDePara; v: CardapioVinculo } | null
  onClose: (gravou: boolean) => void
}) {
  const [motivo, setMotivo] = useState('')
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (alvo) setMotivo('')
  }, [alvo])

  const confirmar = async () => {
    if (!alvo || motivo.trim().length < 5) return
    setSalvando(true)
    try {
      await inativarVinculo(alvo.v.id, `Desvinculado: ${motivo.trim()}`)
      toast({
        title: `Código ${alvo.v.codigo} desvinculado de ${alvo.item.nome_cardapio}`,
      })
      onClose(true)
    } catch (err) {
      toast({
        title: 'Não foi possível desvincular',
        description: getFriendlyErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!alvo} onOpenChange={(v) => !v && onClose(false)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Desvincular</DialogTitle>
          <DialogDescription>
            {alvo
              ? `${alvo.v.apresentacao} · código ${alvo.v.codigo} sai de “${alvo.item.nome_cardapio}”. O registro fica inativo com o motivo, e a conta fica livre para ser vinculada de novo.`
              : ''}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="motivo-desv">Motivo</Label>
          <Textarea
            id="motivo-desv"
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Vinculado ao item errado"
            rows={2}
          />
          <p className="text-xs text-muted-foreground">Mínimo de 5 caracteres.</p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(false)}>
            Cancelar
          </Button>
          <Button
            variant="destructive"
            onClick={() => void confirmar()}
            disabled={salvando || motivo.trim().length < 5}
          >
            {salvando && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />}
            Desvincular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- Vincular código a item existente ---------------- */

function VincularCodigoDialog({
  item,
  codigosVinculados,
  onClose,
}: {
  item: CardapioItemDePara | null
  codigosVinculados: Set<number>
  onClose: (gravou: boolean) => void
}) {
  const livres = useMemo(
    () =>
      item ? APRESENTACOES.filter((a) => !item.vinculos.some((v) => v.apresentacao === a)) : [],
    [item],
  )
  const [apres, setApres] = useState<Apresentacao>('Única')
  const [conta, setConta] = useState<ContaVenda | null>(null)
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (item) {
      setApres(livres[0] || 'Única')
      setConta(null)
    }
  }, [item, livres])

  const salvar = async () => {
    if (!item || !conta) return
    setSalvando(true)
    try {
      await criarVinculo(item.id, conta.id, apres)
      limparCacheContasVenda()
      toast({
        title: `${apres} · ${conta.codigo} vinculado a ${item.nome_cardapio}`,
      })
      onClose(true)
    } catch (err) {
      toast({
        title: 'Não foi possível vincular',
        description: getFriendlyErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={!!item} onOpenChange={(v) => !v && onClose(false)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Vincular a {item?.nome_cardapio}</DialogTitle>
          <DialogDescription>
            Escolha o item do sistema pelo nome. O vínculo grava o código da conta N4. Só aparecem
            contas Destinado a venda ainda sem vínculo.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-[150px] space-y-1">
            <Label>Apresentação</Label>
            <Select value={apres} onValueChange={(v) => setApres(v as Apresentacao)}>
              <SelectTrigger aria-label="Apresentação">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {livres.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex-1 min-w-[260px] space-y-1">
            <Label>Item do sistema</Label>
            <ContaVendaCombobox
              value={conta}
              onChange={setConta}
              codigosVinculados={codigosVinculados}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void salvar()} disabled={!conta || salvando}>
            {salvando && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />}
            Vincular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- Sugestões (só leitura até confirmar) ---------------- */

function SugestoesDialog({
  open,
  onOpenChange,
  secoes,
  secoesPorId,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  secoes: CardapioSecao[]
  secoesPorId: Record<string, CardapioSecao>
}) {
  const [lista, setLista] = useState<SugestaoVinculo[] | null>(null)
  const [semVivo, setSemVivo] = useState(0)
  const [erro, setErro] = useState(false)
  const [nomes, setNomes] = useState<Record<string, string>>({})
  const [secaoDe, setSecaoDe] = useState<Record<string, string>>({})
  const [salvando, setSalvando] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setLista(null)
    setErro(false)
    fetchSugestoesVinculo()
      .then((r) => {
        setLista(r.sugestoes)
        setSemVivo(r.contas_sem_item_vivo)
        const n: Record<string, string> = {}
        r.sugestoes.forEach((s) => (n[s.chave] = s.nome_sugerido))
        setNomes(n)
      })
      .catch(() => setErro(true))
  }, [open])

  const confirmar = async (s: SugestaoVinculo) => {
    const secaoId = secaoDe[s.chave]
    const nome = (nomes[s.chave] || '').trim()
    if (!secaoId || !nome) {
      toast({
        title: 'Escolha a seção e confirme o nome do item.',
        variant: 'destructive',
      })
      return
    }
    setSalvando(s.chave)
    try {
      await confirmarSugestao(s, nome, secaoId)
      setLista((l) => (l ? l.filter((x) => x.chave !== s.chave) : l))
      toast({ title: `${nome} vinculado pelo código da conta N4` })
    } catch (err) {
      toast({
        title: 'Não foi possível gravar o vínculo',
        description: getFriendlyErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Sugestões de vínculo</DialogTitle>
          <DialogDescription>
            Só aparecem pares de contas Destinado a venda com nome idêntico depois de retirar
            “Individual”, “Taça” ou “330/600 ml”. Item sem par não é sugerido. Nada é gravado até
            você confirmar; o vínculo é sempre pelo código da conta N4.
          </DialogDescription>
        </DialogHeader>

        {!lista && !erro && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Buscando sugestões…
          </div>
        )}
        {erro && <p className="text-sm text-destructive">Não foi possível buscar as sugestões.</p>}
        {lista && lista.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhuma sugestão com alta confiança. Ficar sem sugestão é resultado legítimo: vincule em
            “Novo item”, pelo código.
          </p>
        )}
        {lista && semVivo > 0 && (
          <p className="text-xs text-muted-foreground">
            {semVivo} contas de venda sem item ativo de mesmo código ficaram fora das sugestões.
          </p>
        )}

        <div className="space-y-3">
          {(lista || []).map((s) => (
            <div key={s.chave} className="border p-3 space-y-2">
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-[220px] space-y-1">
                  <Label htmlFor={`nome-${s.chave}`}>Nome no cardápio</Label>
                  <Input
                    id={`nome-${s.chave}`}
                    value={nomes[s.chave] || ''}
                    onChange={(e) => setNomes((n) => ({ ...n, [s.chave]: e.target.value }))}
                  />
                </div>
                <div className="w-[240px] space-y-1">
                  <Label>Seção</Label>
                  <Select
                    value={secaoDe[s.chave] || ''}
                    onValueChange={(v) => setSecaoDe((m) => ({ ...m, [s.chave]: v }))}
                  >
                    <SelectTrigger aria-label="Seção do item">
                      <SelectValue placeholder="Escolha a seção" />
                    </SelectTrigger>
                    <SelectContent>
                      {secoes.map((sec) => (
                        <SelectItem key={sec.id} value={sec.id}>
                          {rotuloSecao(sec, secoesPorId)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button onClick={() => void confirmar(s)} disabled={salvando === s.chave}>
                  {salvando === s.chave && (
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />
                  )}
                  Confirmar
                </Button>
              </div>
              <ul className="text-sm space-y-0.5">
                {s.vinculos.map((m) => (
                  <li key={m.conta_id}>
                    <span className="font-medium">{m.apresentacao}</span> ·{' '}
                    <span className="font-mono text-xs">{m.codigo}</span> · {m.nome}
                    {m.colecao === 'skus' ? ' (insumo)' : ''}
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                {s.evidencia}
                {s.deslocamento_codigo != null
                  ? ` · diferença de código ${s.deslocamento_codigo}`
                  : ''}
              </p>
            </div>
          ))}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/* ---------------- Novo item: escolhe pelo nome, grava pelo código ---------------- */

interface LinhaVinculo {
  apresentacao: Apresentacao
  conta: ContaVenda | null
}

function NovoItemDialog({
  open,
  onOpenChange,
  secoes,
  secoesPorId,
  codigosVinculados,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  secoes: CardapioSecao[]
  secoesPorId: Record<string, CardapioSecao>
  codigosVinculados: Set<number>
}) {
  const [nome, setNome] = useState('')
  const [nomeEditado, setNomeEditado] = useState(false)
  const [secaoId, setSecaoId] = useState('')
  const [linhas, setLinhas] = useState<LinhaVinculo[]>([{ apresentacao: 'Única', conta: null }])
  const [salvando, setSalvando] = useState(false)

  useEffect(() => {
    if (open) {
      setNome('')
      setNomeEditado(false)
      setSecaoId('')
      setLinhas([{ apresentacao: 'Única', conta: null }])
    }
  }, [open])

  const atualizar = (i: number, patch: Partial<LinhaVinculo>) =>
    setLinhas((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)))

  const escolher = (i: number, conta: ContaVenda | null) => {
    atualizar(i, { conta })
    // o nome do cardápio replica o do sistema até a pessoa editar
    if (i === 0 && conta && !nomeEditado) setNome(conta.nome)
  }

  const prontas = linhas.filter((l) => l.conta)
  const podeSalvar =
    nome.trim() && secaoId && prontas.length > 0 && prontas.length === linhas.length

  const salvar = async () => {
    if (!podeSalvar) return
    setSalvando(true)
    try {
      const itemId = await criarItemCardapio(nome, secaoId)
      for (const l of prontas) await criarVinculo(itemId, l.conta!.id, l.apresentacao)
      toast({ title: `${nome.trim()} criado e vinculado pelo código` })
      onOpenChange(false)
    } catch (err) {
      toast({
        title: 'Não foi possível criar o item',
        description: getFriendlyErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setSalvando(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo item de cardápio</DialogTitle>
          <DialogDescription>
            Escolha o item do sistema pelo nome; o vínculo grava o código da conta N4. O nome no
            cardápio vem do sistema e pode ser encurtado.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {linhas.map((l, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2">
              <div className="w-[150px] space-y-1">
                <Label>Apresentação</Label>
                <Select
                  value={l.apresentacao}
                  onValueChange={(v) => atualizar(i, { apresentacao: v as Apresentacao })}
                >
                  <SelectTrigger aria-label="Apresentação">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APRESENTACOES.map((a) => (
                      <SelectItem key={a} value={a}>
                        {a}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 min-w-[280px] space-y-1">
                <Label>Item do sistema</Label>
                <ContaVendaCombobox
                  value={l.conta}
                  onChange={(c) => escolher(i, c)}
                  codigosVinculados={codigosVinculados}
                  reservados={linhas
                    .filter((_, k) => k !== i)
                    .map((x) => x.conta?.codigo)
                    .filter((c): c is number => typeof c === 'number')}
                />
              </div>
            </div>
          ))}
          {linhas.length < 2 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                setLinhas((ls) => [...ls, { apresentacao: 'Individual', conta: null }])
              }
            >
              <Plus className="w-4 h-4 mr-1" aria-hidden="true" /> Segunda apresentação
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="novo-nome">Nome no cardápio</Label>
            <Input
              id="novo-nome"
              value={nome}
              onChange={(e) => {
                setNome(e.target.value)
                setNomeEditado(true)
              }}
              placeholder="Vem do item escolhido"
            />
          </div>
          <div className="space-y-1">
            <Label>Seção</Label>
            <Select value={secaoId} onValueChange={setSecaoId}>
              <SelectTrigger aria-label="Seção do item">
                <SelectValue placeholder="Escolha a seção" />
              </SelectTrigger>
              <SelectContent>
                {secoes.map((sec) => (
                  <SelectItem key={sec.id} value={sec.id}>
                    {rotuloSecao(sec, secoesPorId)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void salvar()} disabled={!podeSalvar || salvando}>
            {salvando && <Loader2 className="w-4 h-4 mr-2 animate-spin" aria-hidden="true" />}
            Criar e vincular
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
