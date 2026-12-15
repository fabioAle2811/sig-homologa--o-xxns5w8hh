import React, { useState, useEffect, useMemo } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  AlertCircle,
  Banknote,
  Loader2,
  UserCheck,
  Bike,
  Package,
  Lock,
  Pencil,
} from 'lucide-react'
import type {
  NovaMovimentacaoInput,
  PerfilCaixa,
  ContaCaixa,
  MovimentacaoCaixa,
} from '@/types/caixa'
import { CONTA_ADIANTAMENTO } from '@/types/caixa'
import { caixaService, hojeBRT, diaDeData } from '@/services/caixaService'

interface MovimentacaoModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (data: Omit<NovaMovimentacaoInput, 'caixa'>) => Promise<boolean>
  isLoading: boolean
  /** Data da sessao do caixa — a saida nasce e fica travada nela. */
  dataCaixa?: string
  /** Quando presente, o modal EDITA este lancamento em vez de criar. */
  movimentacao?: MovimentacaoCaixa | null
}

interface FavorecidoCaixa {
  id: string
  nome: string
  perfil: PerfilCaixa
  exclusivoCaixa: boolean
}

/** Mascara de moeda: centavos entram pela direita (1900 -> 19,00). */
const formatarMoeda = (digitos: string): string => {
  const limpos = digitos.replace(/\D/g, '').slice(0, 12)
  if (!limpos) return ''
  const centavos = Number(limpos)
  if (!centavos) return ''
  return (centavos / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

const valorParaNumero = (mascarado: string): number => {
  const limpos = mascarado.replace(/\./g, '').replace(',', '.')
  const n = parseFloat(limpos)
  return isNaN(n) ? 0 : n
}

const PERFIL_INFO: Record<
  PerfilCaixa,
  { titulo: string; desc: string; destino: string; icone: React.FC<{ className?: string }> }
> = {
  freelancer: {
    titulo: 'Freelancer',
    desc: 'Adiantamento da diária. Abate no fechamento dele.',
    destino: 'Apuração semanal',
    icone: Bike,
  },
  funcionario: {
    titulo: 'Funcionário',
    desc: 'Vale em dinheiro. Ocorrência marcada para a folha.',
    destino: 'Competência da folha',
    icone: UserCheck,
  },
  generico: {
    titulo: 'Genérico',
    desc: 'Despesa sem pessoa. A administração classifica depois.',
    destino: 'Validação da administração',
    icone: Package,
  },
}

export const MovimentacaoModal: React.FC<MovimentacaoModalProps> = ({
  open,
  onOpenChange,
  onSubmit,
  isLoading,
  dataCaixa,
  movimentacao,
}) => {
  const editando = Boolean(movimentacao)

  const [favorecidoId, setFavorecidoId] = useState<string>('')
  const [valorMascarado, setValorMascarado] = useState<string>('')
  const [descricao, setDescricao] = useState<string>('')
  const [contaId, setContaId] = useState<string>('')
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const [favorecidos, setFavorecidos] = useState<FavorecidoCaixa[]>([])
  const [contas, setContas] = useState<ContaCaixa[]>([])
  const [contaAdiantamentoId, setContaAdiantamentoId] = useState<string>('')
  const [loadingOptions, setLoadingOptions] = useState<boolean>(false)

  const dataSessao = diaDeData(dataCaixa) || hojeBRT()
  const dataFormatada = useMemo(() => {
    const [a, m, d] = dataSessao.split('-')
    return `${d}/${m}/${a}`
  }, [dataSessao])

  useEffect(() => {
    if (!open) return
    setErrorMessage(null)
    setLoadingOptions(true)

    Promise.all([
      caixaService.listFavorecidosCaixa(),
      caixaService.listContasCaixa(),
      caixaService.contaAdiantamento(),
    ])
      .then(([favs, contasCx, adiantamento]) => {
        setFavorecidos(favs)
        setContas(contasCx)
        setContaAdiantamentoId(adiantamento?.id || '')

        if (movimentacao) {
          // MODO EDIÇÃO: pré-carrega o lançamento
          setFavorecidoId(movimentacao.fornecedor || '')
          setValorMascarado(formatarMoeda(String(Math.round((movimentacao.valor || 0) * 100))))
          setDescricao(movimentacao.descricao || '')
          setContaId(movimentacao.plano_conta || '')
        } else {
          setFavorecidoId('')
          setValorMascarado('')
          setDescricao('')
          setContaId('')
        }
      })
      .catch((err) => console.error('[MovimentacaoModal load options]', err))
      .finally(() => setLoadingOptions(false))
  }, [open, movimentacao])

  const favorecido = useMemo(
    () => favorecidos.find((f) => f.id === favorecidoId) || null,
    [favorecidos, favorecidoId],
  )
  const perfil = favorecido?.perfil || null
  const info = perfil ? PERFIL_INFO[perfil] : null

  const exigeContaRestrita = perfil === 'generico'
  const contaResolvida = exigeContaRestrita ? contaId : contaAdiantamentoId

  const grupos = useMemo(() => {
    const g = new Map<string, ContaCaixa[]>()
    for (const c of contas) {
      const atual = g.get(c.grupo) || []
      atual.push(c)
      g.set(c.grupo, atual)
    }
    return Array.from(g.entries()).sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'))
  }, [contas])

  const handleValorChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setValorMascarado(formatarMoeda(e.target.value))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!favorecido) {
      setErrorMessage('Selecione o favorecido. A ocorrência é determinada pelo perfil dele.')
      return
    }
    const valorNum = valorParaNumero(valorMascarado)
    if (valorNum <= 0) {
      setErrorMessage('Informe um valor maior que zero.')
      return
    }
    if (!descricao.trim()) {
      setErrorMessage('Informe uma descrição para a saída.')
      return
    }
    if (exigeContaRestrita && !contaId) {
      setErrorMessage('Escolha a conta da despesa.')
      return
    }
    if (!contaResolvida) {
      setErrorMessage(
        `A conta ${CONTA_ADIANTAMENTO} (Adiantamento) não foi encontrada no plano. Avise a administração.`,
      )
      return
    }

    const ok = await onSubmit({
      tipo: 'pagamento_freelancer',
      valor: valorNum,
      descricao: descricao.trim(),
      data: dataSessao,
      plano_conta: contaResolvida,
      fornecedor: favorecido.id,
      perfil_destino: perfil || undefined,
    })
    if (ok) onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
              {editando ? <Pencil className="w-4 h-4" /> : <Banknote className="w-5 h-5" />}
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-[#1C1917]">
                {editando ? 'Editar saída do caixa' : 'Lançar saída do caixa'}
              </DialogTitle>
              <DialogDescription className="text-xs text-[#78716C]">
                A ocorrência é determinada pelo perfil do favorecido.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-3.5 pt-2">
          {/* 1. FAVORECIDO */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="mov-fav" className="text-xs font-semibold text-[#1C1917]">
                Favorecido *
              </Label>
              <span className="text-[11px] text-[#78716C]">habilitado no caixa</span>
            </div>
            <Select value={favorecidoId} onValueChange={setFavorecidoId} disabled={loadingOptions}>
              <SelectTrigger id="mov-fav" className="h-10 text-sm">
                <SelectValue
                  placeholder={loadingOptions ? 'Carregando favorecidos...' : 'Selecionar pessoa…'}
                />
              </SelectTrigger>
              <SelectContent className="max-h-64">
                {favorecidos.map((f) => (
                  <SelectItem key={f.id} value={f.id}>
                    <span className="inline-flex items-center gap-2">
                      <span className="text-[10px] uppercase tracking-wide font-semibold text-stone-500 w-12">
                        {PERFIL_INFO[f.perfil].titulo.slice(0, 4)}
                      </span>
                      <span>{f.nome}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!loadingOptions && favorecidos.length === 0 && (
              <p className="text-[11px] text-amber-700">
                Nenhum favorecido habilitado para o caixa. Ligue o toggle no cadastro.
              </p>
            )}
          </div>

          {/* 2. PERFIL -> DESTINO */}
          {info && (
            <div className="rounded-lg border border-stone-200 bg-stone-50/70 p-3 flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-md bg-white border border-stone-200 text-stone-600 flex items-center justify-center shrink-0">
                <info.icone className="w-4 h-4" />
              </div>
              <div className="text-xs leading-relaxed">
                <div className="font-semibold text-[#1C1917]">{info.titulo}</div>
                <div className="text-[#78716C]">{info.desc}</div>
                <div className="mt-1 inline-block rounded bg-stone-200/80 px-1.5 py-0.5 text-[10.5px] font-semibold text-stone-700">
                  → {info.destino}
                </div>
              </div>
            </div>
          )}

          {/* 3. CONTA */}
          {exigeContaRestrita && (
            <div className="space-y-1.5">
              <Label htmlFor="mov-conta" className="text-xs font-semibold text-[#1C1917]">
                Conta da despesa *
              </Label>
              <Select value={contaId} onValueChange={setContaId}>
                <SelectTrigger id="mov-conta" className="h-10 text-sm">
                  <SelectValue placeholder="Escolher a conta…" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {grupos.map(([grupo, lista]) => (
                    <React.Fragment key={grupo}>
                      <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                        {grupo}
                      </div>
                      {lista.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          <span className="font-mono text-[11px] text-stone-500 mr-2">
                            {c.codigo}
                          </span>
                          {c.nome}
                        </SelectItem>
                      ))}
                    </React.Fragment>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {perfil && !exigeContaRestrita && (
            <div className="text-[11px] text-[#78716C] px-1">
              Conta: <span className="font-mono">{CONTA_ADIANTAMENTO}</span> Adiantamento
            </div>
          )}

          {/* 4. VALOR + DATA travada */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="mov-valor" className="text-xs font-semibold text-[#1C1917]">
                Valor *
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-[#78716C]">
                  R$
                </span>
                <Input
                  id="mov-valor"
                  type="text"
                  inputMode="numeric"
                  placeholder="0,00"
                  value={valorMascarado}
                  onChange={handleValorChange}
                  className="h-10 pl-9 font-mono text-sm text-right"
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mov-data" className="text-xs font-semibold text-[#1C1917]">
                Data
              </Label>
              <div className="relative">
                <Input
                  id="mov-data"
                  type="text"
                  value={dataFormatada}
                  readOnly
                  disabled
                  className="h-10 text-sm bg-stone-50 text-stone-600 pr-9"
                />
                <Lock className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-stone-400" />
              </div>
              <p className="text-[10px] text-[#A8A29E] leading-tight">
                Travada na data do caixa — outra data distorce o total do dia.
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="mov-desc" className="text-xs font-semibold text-[#1C1917]">
              Descrição *
            </Label>
            <Input
              id="mov-desc"
              type="text"
              placeholder="Ex.: adiantamento sábado, compra de gelo"
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              className="h-10 text-sm"
              required
            />
          </div>

          {errorMessage && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isLoading}
              className="h-10 text-sm"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isLoading || !favorecido}
              className="h-10 bg-primary hover:bg-[#731e34] text-primary-foreground font-medium text-sm gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <span>{editando ? 'Salvar alteração' : 'Lançar saída'}</span>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export default MovimentacaoModal
