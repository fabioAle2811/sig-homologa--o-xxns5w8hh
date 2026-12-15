import React from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { RefreshCw, Lock, Unlock, Plus, History, Eye, ArrowRight } from 'lucide-react'
import type { Caixa, CaixaFilial, BranchOption } from '@/types/caixa'
import { fetchActiveBranches } from '@/services/branch'

interface CaixaHeaderProps {
  filialSelecionada: CaixaFilial
  filiais?: BranchOption[]
  onSelectFilial: (f: CaixaFilial) => void
  sessao: Caixa | null
  /** Sessão ABERTA da filial, independente de qual está sendo exibida. */
  caixaAberto?: Caixa | null
  /** Histórico de sessões da filial (abertas e fechadas). */
  sessoes?: Caixa[]
  /** Sessão escolhida no seletor (null = automática). */
  sessaoEscolhidaId?: string | null
  onSelectSessao?: (id: string | null) => void
  onRefresh: () => void
  onOpenNovaMovimentacao: () => void
  onOpenFecharCaixa: () => void
  onOpenAbrirCaixa: () => void
}

const formatData = (dataStr?: string) => {
  if (!dataStr) return ''
  // PocketBase devolve "2026-12-08 00:00:00.000Z" (espaco, nao "T").
  const iso = String(dataStr).split(/[T ]/)[0]
  const parts = iso.split('-')
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso
}

export const CaixaHeader: React.FC<CaixaHeaderProps> = ({
  filialSelecionada,
  filiais: filiaisProp,
  onSelectFilial,
  sessao,
  caixaAberto = null,
  sessoes = [],
  sessaoEscolhidaId = null,
  onSelectSessao,
  onRefresh,
  onOpenNovaMovimentacao,
  onOpenFecharCaixa,
  onOpenAbrirCaixa,
}) => {
  const [internalFiliais, setInternalFiliais] = React.useState<BranchOption[]>([])

  React.useEffect(() => {
    if (filiaisProp && filiaisProp.length > 0) {
      setInternalFiliais(filiaisProp)
      return
    }
    let active = true
    fetchActiveBranches()
      .then((list) => {
        if (active) setInternalFiliais(list)
      })
      .catch((err) => {
        console.error('[CaixaHeader] Erro ao carregar filiais:', err)
      })
    return () => {
      active = false
    }
  }, [filiaisProp])

  const filiaisList = filiaisProp && filiaisProp.length > 0 ? filiaisProp : internalFiliais
  const currentBranch = filiaisList.find((f) => f.id === filialSelecionada)
  const displayFilialNome =
    currentBranch?.nome || sessao?.filialNome || filialSelecionada || 'Filial'

  const isAberto = sessao?.status === 'aberto'
  const visualizandoHistorico = Boolean(sessao && !isAberto)
  // Existe caixa aberto, mas estou olhando OUTRO (fechado): não posso "abrir" de novo.
  const outroDiaComCaixaAberto = Boolean(visualizandoHistorico && caixaAberto)

  const rotuloSessao = (s: Caixa) => {
    const data = formatData(s.data)
    const situacao = s.status === 'aberto' ? 'Aberto' : 'Fechado'
    const contado =
      s.status !== 'aberto' && typeof s.saldo_contado === 'number' && s.saldo_contado > 0
        ? ` · R$ ${Number(s.saldo_contado).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`
        : ''
    return `${data} · ${situacao}${contado}`
  }

  return (
    <div className="flex flex-col gap-4 pb-6 border-b border-[#E7E5E4] md:flex-row md:items-center md:justify-between">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-[#1C1917]">Caixa</h1>
          {sessao ? (
            <Badge
              variant="outline"
              className={
                isAberto
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-medium px-2.5 py-0.5'
                  : 'bg-stone-100 text-stone-700 border-stone-300 font-medium px-2.5 py-0.5'
              }
            >
              {isAberto ? (
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                  Aberto
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-stone-500" />
                  Fechado
                </span>
              )}
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className="bg-amber-50 text-amber-700 border-amber-300 font-medium px-2.5 py-0.5"
            >
              Nenhum aberto
            </Badge>
          )}
          {visualizandoHistorico && (
            <Badge
              variant="outline"
              className="bg-amber-50 text-amber-800 border-amber-300 font-medium px-2.5 py-0.5"
            >
              <span className="flex items-center gap-1.5">
                <Eye className="w-3 h-3" />
                Somente leitura
              </span>
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-[#78716C]">
          <span>Filial atual:</span>
          <span className="font-semibold text-[#1C1917]">{displayFilialNome}</span>
          {sessao && (
            <>
              <span>•</span>
              <span>Data da sessão:</span>
              <span className="font-medium text-[#1C1917]">{formatData(sessao.data)}</span>
              {sessao.expand?.operador && (
                <>
                  <span>•</span>
                  <span>Operador:</span>
                  <span className="font-medium text-[#1C1917]">
                    {sessao.expand.operador.name || sessao.expand.operador.email}
                  </span>
                </>
              )}
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="w-[170px]">
          <Select value={filialSelecionada} onValueChange={(v) => onSelectFilial(v)}>
            <SelectTrigger
              aria-label="Selecionar Filial"
              className="h-10 bg-white border-border text-foreground text-sm font-medium focus-visible:ring-1 focus-visible:ring-primary"
            >
              <SelectValue placeholder="Filial" />
            </SelectTrigger>
            <SelectContent>
              {filiaisList.map((f) => (
                <SelectItem key={f.id} value={f.id}>
                  {f.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Seletor de sessão: permite consultar um caixa de outro dia.
            Antes a tela só sabia mostrar a sessão aberta (ou a última fechada). */}
        {sessoes.length > 0 && onSelectSessao && (
          <div className="w-[240px]">
            <Select value={sessao?.id || ''} onValueChange={(v) => onSelectSessao(v)}>
              <SelectTrigger
                aria-label="Selecionar sessão de caixa"
                className="h-10 bg-white border-border text-foreground text-sm font-medium focus-visible:ring-1 focus-visible:ring-primary"
              >
                <span className="flex items-center gap-1.5 truncate">
                  <History className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                  <SelectValue placeholder="Sessão" />
                </span>
              </SelectTrigger>
              <SelectContent className="max-h-72">
                {sessoes.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {rotuloSessao(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        <Button
          variant="outline"
          size="icon"
          onClick={onRefresh}
          title="Recarregar dados do caixa"
          aria-label="Atualizar dados do caixa"
          className="h-10 w-10 text-muted-foreground hover:text-foreground border-border"
        >
          <RefreshCw className="w-4 h-4" />
        </Button>

        {isAberto ? (
          <>
            <Button
              onClick={onOpenNovaMovimentacao}
              className="h-10 bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs gap-1.5 text-sm font-medium focus-visible:ring-2"
            >
              <Plus className="w-4 h-4" />
              <span>Nova Movimentação</span>
            </Button>
            <Button
              variant="outline"
              onClick={onOpenFecharCaixa}
              className="h-10 border-[#DC2626] text-[#DC2626] hover:bg-red-50 hover:text-[#B91C1C] gap-1.5 text-sm font-medium focus-visible:ring-2"
            >
              <Lock className="w-4 h-4" />
              <span>Fechar Caixa</span>
            </Button>
          </>
        ) : outroDiaComCaixaAberto ? (
          /* Visualizando um dia fechado com o caixa de hoje aberto:
             "Abrir Caixa" aqui daria erro. O certo é voltar para o aberto. */
          <Button
            onClick={() => onSelectSessao?.(caixaAberto!.id)}
            className="h-10 bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs gap-1.5 text-sm font-medium focus-visible:ring-2"
          >
            <ArrowRight className="w-4 h-4" />
            <span>Ir para o caixa aberto</span>
          </Button>
        ) : (
          <Button
            onClick={onOpenAbrirCaixa}
            className="h-10 bg-primary hover:bg-[#731e34] text-primary-foreground shadow-xs gap-1.5 text-sm font-medium focus-visible:ring-2"
          >
            <Unlock className="w-4 h-4" />
            <span>Abrir Caixa</span>
          </Button>
        )}
      </div>
    </div>
  )
}
export default CaixaHeader
