import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, RefreshCw, Search } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useToast } from '@/hooks/use-toast'
import {
  buscarCanonicosAtivos,
  listarPendenciasRH,
  resolverPendenciaRH,
  type PendenciaRH,
  type PendenciaRHResultado,
} from '@/services/pendenciasRH'

const SITUACAO: Record<PendenciaRH['situacao'], { rotulo: string; cor: string; dica: string }> = {
  'sem-canonico': {
    rotulo: 'SEM CADASTRO',
    cor: 'hsl(0 84% 60%)',
    dica: 'Não existe cadastro com este nome. Escolha a pessoa certa para ligar a grafia.',
  },
  'canonico-inativo': {
    rotulo: 'CADASTRO INATIVO',
    cor: 'hsl(38 92% 50%)',
    dica: 'O cadastro encontrado está inativo. Ligue a grafia a um cadastro ativo.',
  },
  resolver: {
    rotulo: 'A RESOLVER',
    cor: 'hsl(215 90% 50%)',
    dica: 'Há um cadastro ativo. Um clique cria o alias e as vendas migram.',
  },
}

export function PendenciasRHTabContent({ guia }: { guia?: React.ReactNode } = {}) {
  const { toast } = useToast()
  const [dados, setDados] = useState<PendenciaRHResultado | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [resolvendo, setResolvendo] = useState<string | null>(null)

  const [escolhendo, setEscolhendo] = useState<PendenciaRH | null>(null)
  const [termo, setTermo] = useState('')
  const [opcoes, setOpcoes] = useState<Array<{ id: string; nome: string; isFuncionario: boolean }>>(
    [],
  )
  const [buscando, setBuscando] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      setDados(await listarPendenciasRH())
    } catch (e) {
      console.error('[PendenciasRH carregar]', e)
      setErro('Não foi possível carregar as pendências. Tente novamente.')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const resolver = useCallback(
    async (p: PendenciaRH, canonicoId?: string) => {
      setResolvendo(p.id)
      try {
        const r = await resolverPendenciaRH(p, canonicoId)
        if (r.falhas.length > 0) {
          toast({
            title: 'Resolveu com pendências',
            description: `${r.aliasesCriados} alias criado(s). ${r.falhas.length} falha(s): ${r.falhas[0]}`,
            variant: 'destructive',
          })
        } else {
          toast({
            title: 'Grafia ligada',
            description: `${r.aliasesCriados} alias criado(s). As vendas migram em seguida.`,
          })
        }
        setEscolhendo(null)
        setTermo('')
        setOpcoes([])
        await carregar()
      } catch (e) {
        console.error('[PendenciasRH resolver]', e)
        toast({
          title: 'Erro ao resolver',
          description: e instanceof Error ? e.message : 'Erro desconhecido',
          variant: 'destructive',
        })
      } finally {
        setResolvendo(null)
      }
    },
    [carregar, toast],
  )

  const buscar = useCallback(async (t: string) => {
    setTermo(t)
    if (t.trim().length < 2) {
      setOpcoes([])
      return
    }
    setBuscando(true)
    try {
      setOpcoes(await buscarCanonicosAtivos(t))
    } catch (e) {
      console.error('[PendenciasRH buscar]', e)
      setOpcoes([])
    } finally {
      setBuscando(false)
    }
  }, [])

  if (carregando) {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" /> Analisando pendências de RH…
        </div>
        {guia}
      </div>
    )
  }

  if (erro) {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">{guia}</div>
        <Card>
          <CardContent className="py-8 flex flex-col items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-destructive" />
            <p className="text-sm text-muted-foreground">{erro}</p>
            <Button size="sm" variant="outline" onClick={carregar}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Tentar novamente
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const pendencias = dados?.pendencias ?? []

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap text-sm text-muted-foreground">
          <span>
            <strong className="text-foreground">{pendencias.length}</strong> pessoa(s) ·{' '}
            <strong className="text-foreground">{dados?.totalGrafias ?? 0}</strong> grafia(s) ·{' '}
            <strong className="text-foreground">{dados?.totalVendas ?? 0}</strong> venda(s) presa(s)
          </span>
          <Badge variant="outline" className="text-[10px]">
            Só o que bloqueia folha e consumo
          </Badge>
          {(dados?.cosmeticas.vendas ?? 0) > 0 && (
            <span className="text-[11px] text-muted-foreground">
              + {dados?.cosmeticas.vendas} vendas com grafia feia, mas já apontando para o cadastro
              certo
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={carregar}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Atualizar
          </Button>
          {guia}
        </div>
      </div>

      {pendencias.length === 0 && (
        <Card>
          <CardContent className="py-10 flex flex-col items-center gap-2">
            <CheckCircle2 className="w-6 h-6" style={{ color: 'hsl(152 62% 38%)' }} />
            <p className="text-sm font-medium">Nenhuma pendência de RH</p>
            <p className="text-xs text-muted-foreground">
              Toda grafia que o import trouxe já aponta para uma pessoa.
            </p>
          </CardContent>
        </Card>
      )}

      {pendencias.map((p) => {
        const info = SITUACAO[p.situacao]
        return (
          <Card key={p.id}>
            <CardContent className="py-3 px-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold text-white"
                      style={{ background: info.cor }}
                    >
                      {info.rotulo}
                    </span>
                    <span className="text-sm font-medium truncate">{p.pessoaNome}</span>
                    {p.isFuncionario && (
                      <Badge variant="outline" className="text-[10px]">
                        Funcionário
                      </Badge>
                    )}
                  </div>

                  <div className="mt-2 space-y-1">
                    {p.grafias.map((g) => (
                      <div
                        key={g.grafia}
                        className="flex items-center gap-2 text-xs text-muted-foreground"
                      >
                        <span className="font-mono truncate max-w-[360px]">{g.grafia}</span>
                        <span className="shrink-0">· {g.vendas} venda(s)</span>
                      </div>
                    ))}
                  </div>

                  <p className="mt-2 text-[11px] text-muted-foreground">{info.dica}</p>

                  {p.sugestao && (
                    <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                      <span className="text-[11px] text-muted-foreground">
                        Sugestão: <strong className="text-foreground">{p.sugestao.nome}</strong>
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 px-2 text-[11px]"
                        disabled={resolvendo === p.id}
                        onClick={() => void resolver(p, p.sugestao?.id)}
                      >
                        Aceitar sugestão
                      </Button>
                    </div>
                  )}
                </div>

                <div className="flex flex-col items-end gap-1 shrink-0">
                  <span className="text-lg font-semibold tabular-nums">{p.totalVendas}</span>
                  <span className="text-[10px] text-muted-foreground -mt-1">vendas presas</span>
                  <Button
                    size="sm"
                    className="mt-1"
                    variant={p.situacao === 'resolver' ? 'default' : 'outline'}
                    disabled={resolvendo === p.id}
                    onClick={() =>
                      p.situacao === 'resolver' ? void resolver(p) : setEscolhendo(p)
                    }
                  >
                    {resolvendo === p.id ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Consolidando…
                      </>
                    ) : p.situacao === 'resolver' ? (
                      'Consolidar'
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5 mr-1.5" /> Escolher cadastro
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )
      })}

      <Dialog open={!!escolhendo} onOpenChange={(o) => !o && setEscolhendo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ligar a grafia a um cadastro</DialogTitle>
            <DialogDescription>
              {escolhendo?.grafias.map((g) => g.grafia).join(' · ')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <Input
              placeholder="Buscar pelo nome do cadastro…"
              value={termo}
              onChange={(e) => void buscar(e.target.value)}
            />
            {buscando && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-3 h-3 animate-spin" /> Buscando…
              </div>
            )}
            <div className="max-h-64 overflow-auto space-y-1">
              {opcoes.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className="w-full text-left px-2 py-1.5 rounded-sm hover:bg-muted/60 text-sm flex items-center justify-between gap-2"
                  onClick={() => escolhendo && void resolver(escolhendo, o.id)}
                >
                  <span className="truncate">{o.nome}</span>
                  {o.isFuncionario && (
                    <Badge variant="outline" className="text-[10px] shrink-0">
                      Funcionário
                    </Badge>
                  )}
                </button>
              ))}
              {!buscando && termo.trim().length >= 2 && opcoes.length === 0 && (
                <p className="text-xs text-muted-foreground px-2 py-3">
                  Nenhum cadastro ativo com esse nome. Crie a pessoa em /favorecidos.
                </p>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setEscolhendo(null)}>
              Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

export default PendenciasRHTabContent
