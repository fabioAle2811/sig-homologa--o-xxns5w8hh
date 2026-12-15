import { useState, useMemo, useEffect } from 'react'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Loader2,
  ShoppingCart,
  Trash2,
  Send,
  UtensilsCrossed,
  Package,
  Minus,
  Plus,
} from 'lucide-react'
import {
  listarItensConsumo,
  ingestConsumoEquipe,
  listarConsumosEquipe,
  type ItemElegivelConsumo,
  type ConsumoEquipe,
} from '@/services/consumos-equipe'
import { getErrorMessage } from '@/lib/pocketbase/errors'

function hojeISO(): string {
  const d = new Date()
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

interface CarrinhoItem {
  id: string
  tipo: 'sku' | 'produto'
  nome: string
  unidade: string
  quantidade: number
  /** Texto em edicao. Existe enquanto o usuario digita, para que "1," e ""
   *  sobrevivam ao re-render — com `value` numerico o React reescrevia o campo
   *  a cada tecla e era impossivel digitar decimal. */
  qtdTexto?: string
}

/** Unidades que representam coisa contavel: ganham seletor +/- (passo 1).
 *  Tudo o mais (KG, L, PCT) aceita decimal livre na mesma mascara de 3 casas. */
const UNIDADES_UNITARIAS = ['UN', 'UND', 'UNID', 'UNIDADE', 'PC', 'PÇ', 'PCT']

function ehUnitario(unidade: string): boolean {
  return UNIDADES_UNITARIAS.includes(
    String(unidade || '')
      .trim()
      .toUpperCase(),
  )
}

/** MASCARA DE DIGITACAO DA DIREITA PARA A ESQUERDA (padrao de campo de moeda).
 *
 *  Cada digito entra como se empurrasse os anteriores para a esquerda, na
 *  grandeza de milésimos: digitar 1,0,3 num campo de KG produz 0,103 -> 1,03 ->
 *  10,3. E o mesmo comportamento de um campo de R$ e evita a ambiguidade de
 *  "100" significar 100 ou 1,00.
 *
 *  A virgula NAO precisa ser digitada: ela e posicional (3 casas). Por isso o
 *  campo nunca fica em estado intermediario invalido — nao existe "10," nem
 *  "0,", o que resolve a edicao que quebrava antes.
 */
const ESCALA_QTD = 1000

/** Extrai os digitos e devolve a quantidade em milesimos. */
function milesimosDigitados(bruto: string): number {
  const digitos = String(bruto).replace(/\D/g, '')
  if (!digitos) return 0
  // 9 digitos em milesimos = 999.999,999 — acima disso o campo nao cresce.
  const cortado = digitos.slice(0, 9)
  return Number(cortado)
}

/** Milesimos -> texto com as 3 casas SEMPRE. */
function formatarMilesimos(m: number): string {
  const n = Math.max(0, Math.round(m)) / ESCALA_QTD
  // SEMPRE 3 casas. Parece vaidade, mas e o que faz a mascara funcionar: o texto
  // exibido tem de conter TODOS os digitos do valor. Com "0,01" (2 casas) os
  // digitos do texto sao "001" e reler dava 1 em vez de 10 — a tecla seguinte
  // caia no valor errado e 1,09 virava 0,019.
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })
}

/** Texto ja formatado -> milesimos (para quando o valor vem do estado). */
function milesimosDeTexto(texto: string): number {
  const n = Number(String(texto).replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? Math.round(n * ESCALA_QTD) : 0
}

/** Colunas do catalogo (opcao A, aprovada em 19/11/2026). Somam 100% e a MESMA
 *  string alimenta o cabecalho e a linha — por isso o rotulo cai exatamente
 *  sobre o dado. Codigo 10% (7 digitos + respiro), Item 32%, Tipo 12% (cabe
 *  "PRODUTO" sem cortar), Saldo 19%, Custo 19%, Carrinho 8%. A primeira versao
 *  (8,5/35,5/10/20/20/6) cortava o codigo e o tipo em tela de 582px. */
const GRADE_CATALOGO = '10% 32% 12% 19% 19% 8%'

const CABECALHO_CATALOGO: { rotulo: string; direita?: boolean }[] = [
  { rotulo: 'Código' },
  { rotulo: 'Item' },
  { rotulo: 'Tipo' },
  { rotulo: 'Saldo atual', direita: true },
  { rotulo: 'Custo médio', direita: true },
  { rotulo: '' },
]

export default function ConsumoEquipePage() {
  const { user, getNivelModulo } = useAuth()
  const { toast } = useToast()
  const nivel = getNivelModulo('consumo_diario')
  const podeEditar = nivel === 'edicao' || nivel === 'admin'

  const [itens, setItens] = useState<ItemElegivelConsumo[]>([])
  const [loadingItens, setLoadingItens] = useState(true)
  const [aba, setAba] = useState<'todos' | 'produto' | 'sku'>('todos')
  const [busca, setBusca] = useState('')
  const [carrinho, setCarrinho] = useState<CarrinhoItem[]>([])
  const [data, setData] = useState(hojeISO())
  const [qtdPessoas, setQtdPessoas] = useState<string>('')
  const [observacao, setObservacao] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [historico, setHistorico] = useState<ConsumoEquipe[]>([])
  const [loadingHist, setLoadingHist] = useState(false)

  const carregarItens = async () => {
    setLoadingItens(true)
    try {
      const lista = await listarItensConsumo()
      setItens(lista)
    } catch (err) {
      toast({
        title: 'Erro ao carregar itens',
        description: getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setLoadingItens(false)
    }
  }

  const carregarHistorico = async () => {
    setLoadingHist(true)
    try {
      const res = await listarConsumosEquipe({ perPage: 15 })
      setHistorico(res.items)
    } catch (err) {
      console.error('[ConsumoEquipe] erro ao carregar histórico:', err)
    } finally {
      setLoadingHist(false)
    }
  }

  useEffect(() => {
    carregarItens()
    carregarHistorico()
  }, [])

  const itensFiltrados = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return itens.filter((i) => {
      if (aba !== 'todos' && i.tipo !== aba) return false
      if (!termo) return true
      return i.nome.toLowerCase().includes(termo) || String(i.codigo || '').includes(termo)
    })
  }, [itens, aba, busca])

  const adicionarAoCarrinho = (item: ItemElegivelConsumo) => {
    if (!podeEditar) return
    setCarrinho((prev) => {
      const existente = prev.find((c) => c.id === item.id)
      if (existente) {
        return prev.map((c) => (c.id === item.id ? { ...c, quantidade: c.quantidade + 1 } : c))
      }
      return [
        ...prev,
        { id: item.id, tipo: item.tipo, nome: item.nome, unidade: item.unidade, quantidade: 1 },
      ]
    })
  }

  /** Edicao da quantidade pela mascara de moeda (direita para a esquerda).
   *
   *  O item NUNCA sai do carrinho por aqui: zerar so leva a quantidade a 0 — a
   *  saida e exclusivamente pela lixeira.
   *
   *  O texto exibido SEMPRE tem as 3 casas, entao os digitos dele sao exatamente
   *  os milesimos do valor. Cada tecla so concatena: "1" -> 0,001; "10" -> 0,010;
   *  "109" -> 0,109; "1090" -> 1,090. Apagar um digito divide por 10. */
  const alterarQuantidade = (id: string, texto: string) => {
    // Campo VAZIO e permitido enquanto o usuario edita (senao ele nao consegue
    // limpar para digitar de novo). Ao sair, o onBlur repoe "0,000".
    if (String(texto).trim() === '') {
      setCarrinho((prev) =>
        prev.map((c) => (c.id === id ? { ...c, qtdTexto: '', quantidade: 0 } : c)),
      )
      return
    }
    const m = milesimosDigitados(texto)
    setCarrinho((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, qtdTexto: formatarMilesimos(m), quantidade: m / ESCALA_QTD } : c,
      ),
    )
  }

  /** Ao sair do campo: garante "0" visivel quando ficou vazio, para o campo nao
   *  parecer quebrado. O item continua no carrinho esperando o valor. */
  const finalizarQuantidade = (id: string) => {
    setCarrinho((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c
        const m = milesimosDeTexto(c.qtdTexto ?? '')
        return { ...c, quantidade: m / ESCALA_QTD, qtdTexto: formatarMilesimos(m) }
      }),
    )
  }

  /** Passo do seletor +/- (so itens unitarios). Nunca desce abaixo de 0 e nunca
   *  remove a linha. */
  const passoQuantidade = (id: string, delta: number) => {
    setCarrinho((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c
        const m = Math.max(0, milesimosDeTexto(c.qtdTexto ?? '') + delta * ESCALA_QTD)
        return { ...c, quantidade: m / ESCALA_QTD, qtdTexto: formatarMilesimos(m) }
      }),
    )
  }

  const removerDoCarrinho = (id: string) => {
    setCarrinho((prev) => prev.filter((c) => c.id !== id))
  }

  const enviar = async () => {
    const comQtd = carrinho.filter((c) => c.quantidade > 0)
    if (comQtd.length === 0) {
      toast({
        title: carrinho.length === 0 ? 'Carrinho vazio' : 'Nenhum item com quantidade',
        description:
          carrinho.length === 0
            ? 'Adicione itens antes de enviar o consumo.'
            : 'Informe a quantidade dos itens ou remova os que estão em zero.',
        variant: 'destructive',
      })
      return
    }
    setEnviando(true)
    try {
      const res = await ingestConsumoEquipe({
        data,
        qtd_pessoas: Number(qtdPessoas) || undefined,
        observacao: observacao.trim() || undefined,
        /* So vao para a baixa os itens com quantidade > 0. Como o item deixa de
           ser removido ao zerar (agora a saida e a lixeira), um item em zero pode
           estar no carrinho esperando o valor — e nao pode gerar baixa de zero. */
        itens: carrinho
          .filter((c) => c.quantidade > 0)
          .map((c) => ({
            item_tipo: c.tipo,
            item_id: c.id,
            quantidade: c.quantidade,
          })),
      })
      toast({
        title: 'Consumo registrado',
        description: `${res.baixas} baixa(s) no estoque · valor gerencial R$ ${(res.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · cobertura ${res.cobertura_custo}%`,
      })
      setCarrinho([])
      setObservacao('')
      setQtdPessoas('')
      carregarHistorico()
    } catch (err) {
      toast({
        title: 'Erro ao registrar consumo',
        description: getErrorMessage(err),
        variant: 'destructive',
      })
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Consumo da Equipe</h1>
        <p className="text-sm text-muted-foreground">
          Refeição da equipe — baixa no estoque com a mesma mecânica de venda. Não entra no
          faturamento.
        </p>
      </div>

      {!podeEditar && (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            Seu nível no módulo Consumo Diário é <strong>{nivel}</strong> — somente consulta.
          </CardContent>
        </Card>
      )}

      {podeEditar && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Catálogo */}
          <Card className="lg:col-span-3">
            <CardContent className="pt-4 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Tabs value={aba} onValueChange={(v) => setAba(v as typeof aba)}>
                  <TabsList>
                    <TabsTrigger value="todos">Todos</TabsTrigger>
                    <TabsTrigger value="produto">
                      <UtensilsCrossed className="w-4 h-4 mr-1" /> Produtos
                    </TabsTrigger>
                    <TabsTrigger value="sku">
                      <Package className="w-4 h-4 mr-1" /> Insumos
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <Input
                  placeholder="Buscar item..."
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  className="flex-1"
                />
              </div>
              {/* Grafite (opcao A aprovada 19/11): a linha virou GRADE de 32px e o
                  cabecalho fica preso no topo da rolagem. Antes cada item era um
                  bloco de 58px — nome em cima, saldo embaixo — e um cabecalho de
                  colunas sobre ele ficaria pairando sobre conteudo desalinhado.
                  As 6 colunas somam 100% e batem com as do cabecalho. */}
              <div className="border rounded-md max-h-[420px] overflow-y-auto">
                <div
                  className="sticky top-0 z-10 grid bg-foreground"
                  style={{ gridTemplateColumns: GRADE_CATALOGO }}
                >
                  {CABECALHO_CATALOGO.map((col) => (
                    <span
                      key={col.rotulo}
                      className={`flex h-7 items-center overflow-hidden whitespace-nowrap px-1.5 text-[10px] font-medium uppercase tracking-[0.02em] text-background ${
                        col.direita ? 'justify-end' : ''
                      }`}
                    >
                      {col.rotulo}
                    </span>
                  ))}
                </div>
                {loadingItens ? (
                  <div className="flex items-center justify-center py-10">
                    <Loader2 className="w-5 h-5 animate-spin" />
                  </div>
                ) : itensFiltrados.length === 0 ? (
                  <div className="py-10 text-center text-sm text-muted-foreground">
                    Nenhum item encontrado.
                  </div>
                ) : (
                  itensFiltrados.map((item) => (
                    <button
                      key={`${item.tipo}:${item.id}`}
                      onClick={() => adicionarAoCarrinho(item)}
                      className="grid h-8 w-full items-center border-b border-[#eceef1] text-left text-xs transition-colors last:border-b-0 hover:bg-[var(--table-row-selected-bg)]"
                      style={{ gridTemplateColumns: GRADE_CATALOGO }}
                      title={`${item.nome}${item.custo > 0 ? ` — custo médio R$ ${item.custo.toFixed(2)}` : ''}`}
                    >
                      <span className="truncate px-1.5 text-[11px] tabular-nums text-muted-foreground">
                        {item.codigo ?? '—'}
                      </span>
                      <span className="truncate px-1.5">{item.nome}</span>
                      <span className="truncate px-1.5 text-[10px] uppercase tracking-[0.03em] text-muted-foreground">
                        {item.tipo === 'sku' ? 'Insumo' : 'Produto'}
                      </span>
                      {/* Saldo negativo em vermelho: antes -21,99 UN parecia um
                          saldo normal e o furo passava despercebido na lista. */}
                      <span
                        className={`truncate px-1.5 text-right tabular-nums ${
                          item.saldoAtual < 0 ? 'text-destructive' : ''
                        }`}
                      >
                        {item.saldoAtual.toLocaleString('pt-BR', { maximumFractionDigits: 3 })}{' '}
                        {item.unidade}
                      </span>
                      {/* Custo em coluna propria: antes sumia quando era zero e
                          nao dava para distinguir "sem custo" de "custo zero". */}
                      <span className="truncate px-1.5 text-right tabular-nums">
                        {item.custo > 0 ? `R$ ${item.custo.toFixed(2)}` : '—'}
                      </span>
                      <span className="flex justify-center">
                        <ShoppingCart className="h-3.5 w-3.5 text-muted-foreground" />
                      </span>
                    </button>
                  ))
                )}
              </div>
            </CardContent>
          </Card>

          {/* Carrinho */}
          <Card className="lg:col-span-2">
            <CardContent className="pt-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm">Carrinho ({carrinho.length})</span>
                {carrinho.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={() => setCarrinho([])}>
                    Limpar
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-muted-foreground">Data</label>
                  <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground">Qtd. pessoas</label>
                  <Input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={qtdPessoas}
                    onChange={(e) => setQtdPessoas(e.target.value)}
                  />
                </div>
              </div>
              <div className="border rounded-md max-h-[260px] overflow-y-auto divide-y">
                {carrinho.length === 0 ? (
                  <div className="py-8 text-center text-sm text-muted-foreground">
                    Clique nos itens para adicionar.
                  </div>
                ) : (
                  carrinho.map((c) => {
                    const unitario = ehUnitario(c.unidade)
                    return (
                      <div key={c.id} className="flex items-center gap-2 px-3 py-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-sm truncate" title={c.nome}>
                            {c.nome}
                          </div>
                          <div className="text-xs text-muted-foreground">{c.unidade}</div>
                        </div>
                        {unitario ? (
                          /* Item contavel: seletor +/- com passo 1. O campo no meio
                             continua editavel com a mesma mascara, para quem prefere
                             digitar 12 de uma vez em vez de clicar 12 vezes. */
                          <div className="flex items-center gap-0.5">
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`Diminuir ${c.nome}`}
                              onClick={() => passoQuantidade(c.id, -1)}
                            >
                              <Minus className="h-3 w-3" />
                            </Button>
                            <Input
                              inputMode="numeric"
                              className="h-7 w-16 px-1 text-center text-xs tabular-nums"
                              value={
                                c.qtdTexto ??
                                formatarMilesimos(milesimosDeTexto(String(c.quantidade)))
                              }
                              onChange={(e) => alterarQuantidade(c.id, e.target.value)}
                              onBlur={() => finalizarQuantidade(c.id)}
                              aria-label={`Quantidade de ${c.nome}`}
                            />
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-7 w-7"
                              aria-label={`Aumentar ${c.nome}`}
                              onClick={() => passoQuantidade(c.id, 1)}
                            >
                              <Plus className="h-3 w-3" />
                            </Button>
                          </div>
                        ) : (
                          /* Item por peso/medida: digitacao livre com ate 3 casas. */
                          <Input
                            inputMode="numeric"
                            className="h-7 w-20 px-1.5 text-right text-xs tabular-nums"
                            value={
                              c.qtdTexto ??
                              formatarMilesimos(milesimosDeTexto(String(c.quantidade)))
                            }
                            onChange={(e) => alterarQuantidade(c.id, e.target.value)}
                            onBlur={() => finalizarQuantidade(c.id)}
                            aria-label={`Quantidade de ${c.nome}`}
                          />
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          aria-label={`Remover ${c.nome} do carrinho`}
                          title="Remover do carrinho"
                          onClick={() => removerDoCarrinho(c.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    )
                  })
                )}
              </div>
              <Input
                placeholder="Observação (ex.: almoço sexta — 6 pessoas)"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
                maxLength={500}
              />
              {/* Um item em zero NAO e excluido no envio em silencio: o aviso
                  abaixo diz quantos estao assim, para nao parecer que a baixa
                  "comeu" uma linha do carrinho. */}
              {carrinho.some((c) => c.quantidade <= 0) ? (
                <p className="text-[11px] leading-tight text-amber-700">
                  {carrinho.filter((c) => c.quantidade <= 0).length} item(ns) com quantidade zero
                  não será(ão) enviado(s). Ajuste a quantidade ou remova com a lixeira.
                </p>
              ) : null}
              <Button onClick={enviar} disabled={enviando || carrinho.length === 0}>
                {enviando ? (
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                ) : (
                  <Send className="w-4 h-4 mr-2" />
                )}
                Enviar consumo
              </Button>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Histórico */}
      <Card>
        <CardContent className="pt-4">
          <div className="font-semibold text-sm mb-2">Últimos consumos</div>
          {loadingHist ? (
            <div className="flex items-center justify-center py-6">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : historico.length === 0 ? (
            <div className="py-6 text-center text-sm text-muted-foreground">
              Nenhum consumo registrado ainda.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Filial</TableHead>
                  <TableHead>Usuário</TableHead>
                  <TableHead>Pessoas</TableHead>
                  <TableHead>Itens</TableHead>
                  <TableHead className="text-right">Valor gerencial</TableHead>
                  <TableHead className="text-right">Cobertura</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {historico.map((c) => {
                  const itensArr = Array.isArray(c.itens)
                    ? c.itens
                    : (() => {
                        try {
                          return JSON.parse(String(c.itens || '[]'))
                        } catch {
                          return []
                        }
                      })()
                  return (
                    <TableRow key={c.id}>
                      <TableCell>{String(c.data).slice(0, 10)}</TableCell>
                      <TableCell>{c.expand?.filial?.nome || '—'}</TableCell>
                      <TableCell>{c.expand?.usuario?.name || '—'}</TableCell>
                      <TableCell>{c.qtd_pessoas || '—'}</TableCell>
                      <TableCell>{itensArr.length}</TableCell>
                      <TableCell className="text-right">
                        R${' '}
                        {(c.valor_total || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
                      </TableCell>
                      <TableCell className="text-right">{c.cobertura_custo ?? 0}%</TableCell>
                      <TableCell>
                        <Badge variant={c.status === 'Baixado' ? 'secondary' : 'outline'}>
                          {c.status}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
