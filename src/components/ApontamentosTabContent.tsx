import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, ChevronDown, ChevronRight, Loader2, RefreshCw, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  competenciaDeApuracao,
  lerLivroApontamentos,
  rotuloCompetencia,
  type DestinoApontamento,
  type LivroApontamentos,
  type NaturezaFato,
} from '@/services/apontamentos'
import pb from '@/lib/pocketbase/client'

function brl(v: number): string {
  return v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

function dataBR(iso: string): string {
  if (!iso || iso.length < 10) return '—'
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

const NATUREZA: Record<NaturezaFato, { rotulo: string; cor: string; fundo: string }> = {
  consumo: { rotulo: 'Consumo', cor: 'hsl(24 95% 40%)', fundo: 'hsl(24 95% 40% / 0.12)' },
  fiado: { rotulo: 'Fiado', cor: 'hsl(348 80% 45%)', fundo: 'hsl(348 80% 45% / 0.12)' },
  vale: { rotulo: 'Vale', cor: 'hsl(215 90% 45%)', fundo: 'hsl(215 90% 45% / 0.12)' },
  premio: { rotulo: 'Prêmio', cor: 'hsl(152 62% 32%)', fundo: 'hsl(152 62% 32% / 0.12)' },
  vt: { rotulo: 'VT', cor: 'hsl(262 60% 50%)', fundo: 'hsl(262 60% 50% / 0.12)' },
  outro: { rotulo: 'Outro', cor: 'hsl(0 0% 45%)', fundo: 'hsl(0 0% 45% / 0.10)' },
}

const ORDEM_NATUREZA: NaturezaFato[] = ['consumo', 'fiado', 'vale', 'vt', 'premio', 'outro']

/**
 * EDITOR DA COMPETÊNCIA DA FOLHA (Fábio, 07/12/2026).
 *
 * Regra: a competência do fato (`data_competencia`) é imutável; o que se
 * edita é EM QUAL FOLHA o fato entra. Texto livre AAAA-MM, aplicado ao sair
 * do campo. Vazio = volta a valer o mês do fato.
 */
function EditarCompetencia({
  fato,
  onSalvar,
  disabled,
}: {
  fato: FatoApontamento
  onSalvar: (id: string, competencia: string) => void | Promise<void>
  disabled?: boolean
}) {
  const [valor, setValor] = useState(fato.competencia_apuracao)
  const [salvando, setSalvando] = useState(false)

  // Se a lista recarregar, o campo acompanha o dado do servidor — a menos que
  // o usuário esteja digitando (o valor local difere do persistido).
  useEffect(() => {
    setValor(fato.competencia_apuracao)
  }, [fato.competencia_apuracao])

  const aplicar = useCallback(async () => {
    const limpo = valor.trim()
    if (limpo === fato.competencia_apuracao) return
    if (limpo !== '' && !/^\d{4}-\d{2}$/.test(limpo)) return
    setSalvando(true)
    try {
      await onSalvar(fato.id, limpo)
    } finally {
      setSalvando(false)
    }
  }, [valor, fato.competencia_apuracao, fato.id, onSalvar])

  const invalido = valor.trim() !== '' && !/^\d{4}-\d{2}$/.test(valor.trim())

  return (
    <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
      <Input
        value={valor}
        onChange={(e) => setValor(e.target.value)}
        onBlur={aplicar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') setValor(fato.competencia_apuracao)
        }}
        placeholder={fato.competencia_fato}
        disabled={disabled || salvando}
        aria-label="Competência da folha para este fato"
        title="Competência em que este fato entra na folha (AAAA-MM). Vazio = mês do fato."
        className={`h-6 w-[82px] text-[11px] tabular-nums px-1.5 ${
          invalido ? 'border-destructive text-destructive' : ''
        } ${fato.competencia_editada ? 'border-amber-400 bg-amber-50' : ''}`}
      />
      {salvando && <Loader2 className="w-3 h-3 animate-spin text-muted-foreground" />}
    </span>
  )
}

export function ApontamentosTabContent({ guia }: { guia?: React.ReactNode } = {}) {
  const [livro, setLivro] = useState<LivroApontamentos | null>(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  // ABRE NA COMPETÊNCIA DE APURAÇÃO: o mês que se manda para a contabilidade.
  const [competencia, setCompetencia] = useState<string>(() => competenciaDeApuracao())
  const [destino, setDestino] = useState<DestinoApontamento | 'todos'>('todos')
  const [abertos, setAbertos] = useState<Set<string>>(new Set())

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro(null)
    try {
      const novo = await lerLivroApontamentos({ competencia, destino })
      setLivro(novo)
      // A filial abre expandida: a síntese útil é a pessoa, não a loja.
      setAbertos(new Set(novo.filiais.map((f) => `fil:${f.filial_nome}`)))
    } catch (e) {
      console.error('[Apontamentos]', e)
      setErro('Não foi possível ler os apontamentos.')
    } finally {
      setCarregando(false)
    }
  }, [competencia, destino])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const alternar = useCallback((chave: string) => {
    setAbertos((prev) => {
      const next = new Set(prev)
      if (next.has(chave)) next.delete(chave)
      else next.add(chave)
      return next
    })
  }, [])

  /* EDITA A COMPETÊNCIA DA FOLHA de um fato e recarrega o livro. */
  const salvarCompetencia = useCallback(
    async (id: string, nova: string) => {
      try {
        await pb.collection('lancamentos').update(id, {
          competencia_apuracao: nova || '',
        })
        await carregar()
      } catch (e) {
        console.error('[Apontamentos] salvar competência:', e)
        setErro('Não foi possível salvar a competência da folha.')
      }
    },
    [carregar],
  )

  const competencias = livro?.competencias ?? []
  const naLista = competencias.includes(competencia)

  if (carregando) {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" /> Lendo os apontamentos…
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

  const vazio = !livro || livro.filiais.length === 0

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap">
          <Select value={competencia} onValueChange={setCompetencia}>
            <SelectTrigger className="h-8 w-[168px] text-xs font-medium">
              <SelectValue placeholder="Competência" />
            </SelectTrigger>
            <SelectContent>
              {!naLista && (
                <SelectItem value={competencia}>
                  {rotuloCompetencia(competencia)} — sem apontamento
                </SelectItem>
              )}
              {competencias.map((c) => (
                <SelectItem key={c} value={c}>
                  {rotuloCompetencia(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={destino}
            onValueChange={(v) => setDestino(v as DestinoApontamento | 'todos')}
          >
            <SelectTrigger className="h-8 w-[178px] text-xs">
              <SelectValue placeholder="Destino" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os destinos</SelectItem>
              <SelectItem value="funcionario">Apontamento de RH</SelectItem>
              <SelectItem value="freelancer">Apuração Freelancer</SelectItem>
            </SelectContent>
          </Select>

          <span className="text-sm text-muted-foreground">
            <strong className="text-foreground">{livro?.totalPessoas ?? 0}</strong> pessoa(s) ·{' '}
            <strong className="text-foreground">{livro?.totalFatos ?? 0}</strong> fato(s) ·{' '}
            <strong className="text-foreground">{brl(livro?.total ?? 0)}</strong>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={carregar}>
            <RefreshCw className="w-3.5 h-3.5 mr-1.5" /> Atualizar
          </Button>
          {guia}
        </div>
      </div>

      {vazio && (
        <Card>
          <CardContent className="py-10 flex flex-col items-center gap-2">
            <Users className="w-6 h-6 text-muted-foreground" />
            <p className="text-sm font-medium">
              Nenhum apontamento em {rotuloCompetencia(competencia)}
            </p>
            <p className="text-xs text-muted-foreground max-w-lg text-center">
              O livro é o que tem a flag ativa na competência. Ligue o seletor de apontamento, na
              linha da ocorrência, no form de Lançamentos — com a competência do mês que se apura.
            </p>
          </CardContent>
        </Card>
      )}

      {livro?.filiais.map((fil) => {
        const chaveFilial = `fil:${fil.filial_nome}`
        const filialAberta = abertos.has(chaveFilial)
        return (
          <Card key={chaveFilial} className="overflow-hidden">
            <button
              type="button"
              aria-expanded={filialAberta}
              onClick={() => alternar(chaveFilial)}
              className="w-full flex items-center gap-2 px-3 py-2.5 bg-stone-50/80 hover:bg-stone-100/80 transition-colors text-left"
            >
              {filialAberta ? (
                <ChevronDown className="h-4 w-4 shrink-0 text-stone-500" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-stone-500" />
              )}
              <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-700">
                {fil.filial_nome}
              </span>
              <span className="text-[11px] text-stone-500">
                {fil.funcionarios.length} pessoa(s)
              </span>
              <span className="ml-auto tabular-nums text-sm font-semibold">{brl(fil.total)}</span>
            </button>

            {filialAberta && (
              <div className="divide-y divide-stone-100">
                {fil.funcionarios.map((g) => {
                  const chaveFunc = `${chaveFilial}::${g.favorecido_id || g.favorecido_nome}`
                  const funcAberto = abertos.has(chaveFunc)
                  const naturezas = ORDEM_NATUREZA.filter((n) => g.porNatureza[n] > 0)
                  return (
                    <div key={chaveFunc}>
                      <button
                        type="button"
                        aria-expanded={funcAberto}
                        onClick={() => alternar(chaveFunc)}
                        className="w-full flex items-center gap-2 px-3 py-2 pl-7 hover:bg-[#f7f8fa] transition-colors text-left"
                      >
                        {funcAberto ? (
                          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        )}
                        <span className="text-sm font-medium truncate">{g.favorecido_nome}</span>
                        <span className="text-[10px] text-muted-foreground shrink-0">
                          {g.destino === 'funcionario'
                            ? 'RH'
                            : g.destino === 'freelancer'
                              ? 'Freelancer'
                              : ''}
                        </span>

                        <span className="ml-auto flex items-center gap-2 shrink-0">
                          {naturezas.map((n) => (
                            <span
                              key={n}
                              className="text-[10px] tabular-nums px-1.5 py-0.5 rounded hidden sm:inline"
                              style={{ color: NATUREZA[n].cor, background: NATUREZA[n].fundo }}
                              title={NATUREZA[n].rotulo}
                            >
                              {NATUREZA[n].rotulo} {brl(g.porNatureza[n])}
                            </span>
                          ))}
                          <span className="tabular-nums text-sm font-semibold w-[92px] text-right">
                            {brl(g.total)}
                          </span>
                        </span>
                      </button>

                      {funcAberto && (
                        <div className="bg-stone-50/60 border-t border-stone-100">
                          {g.fatos.map((f) => (
                            <div
                              key={f.id}
                              className="flex items-center gap-2 pl-12 pr-3 py-1.5 text-xs border-b border-stone-100/70 last:border-0"
                            >
                              <span className="tabular-nums text-muted-foreground w-[74px] shrink-0">
                                {dataBR(f.data)}
                              </span>
                              <span
                                className="text-[10px] px-1.5 py-0.5 rounded shrink-0 w-[62px] text-center"
                                style={{
                                  color: NATUREZA[f.natureza].cor,
                                  background: NATUREZA[f.natureza].fundo,
                                }}
                              >
                                {NATUREZA[f.natureza].rotulo}
                              </span>
                              <span className="text-muted-foreground w-[104px] shrink-0 tabular-nums">
                                {f.conta_codigo ?? '—'}
                              </span>
                              <span className="truncate flex-1" title={f.descricao}>
                                {f.descricao || f.conta_nome}
                              </span>
                              <EditarCompetencia fato={f} onSalvar={salvarCompetencia} />
                              <span className="tabular-nums shrink-0 w-[92px] text-right">
                                {brl(f.valor)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        )
      })}

      {!vazio && (
        <p className="text-[11px] text-muted-foreground pl-1">
          Competência <strong>{rotuloCompetencia(competencia)}</strong> — o mês que se manda para a
          contabilidade (paga no 5º dia útil do mês seguinte). Aqui está o que DESCONTA e o que
          COMPÕE; o extrato de pagamento é a etapa seguinte.
        </p>
      )}
    </div>
  )
}

export default ApontamentosTabContent
