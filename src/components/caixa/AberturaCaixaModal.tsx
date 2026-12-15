import React, { useState, useMemo } from 'react'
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
import { Textarea } from '@/components/ui/textarea'
import { AlertCircle, Banknote, Loader2 } from 'lucide-react'
import type { BranchOption, DenominacaoNota } from '@/types/caixa'
import { DENOMINACOES_NOTAS } from '@/types/caixa'
import { fetchActiveBranches } from '@/services/branch'
import { useAuth } from '@/context/AuthContext'

interface AberturaCaixaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  filialPadrao: string
  onSubmit: (data: {
    filial: string
    filialNome?: string
    data: string
    notas: Record<DenominacaoNota, number>
    observacao?: string
  }) => Promise<boolean>
  isLoading: boolean
}

const getTodayString = (): string => {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val || 0)
}

export const AberturaCaixaModal: React.FC<AberturaCaixaModalProps> = ({
  open,
  onOpenChange,
  filialPadrao,
  onSubmit,
  isLoading,
}) => {
  const { user } = useAuth()
  const [filiais, setFiliais] = useState<BranchOption[]>([])
  const [loadingFiliais, setLoadingFiliais] = useState<boolean>(false)
  const [filiaisError, setFiliaisError] = useState<string | null>(null)
  const [filial, setFilial] = useState<string>(filialPadrao)
  const [data, setData] = useState<string>(getTodayString)
  const [observacao, setObservacao] = useState<string>('')
  const [quantidades, setQuantidades] = useState<Record<DenominacaoNota, string>>({
    '2': '0',
    '5': '0',
    '10': '0',
    '20': '0',
    '50': '0',
    '100': '0',
    '200': '0',
  })
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  // Busca filiais ativas do helper compartilhado sempre que a modal é aberta
  React.useEffect(() => {
    if (!open) return
    let active = true

    async function loadBranches() {
      setLoadingFiliais(true)
      setFiliaisError(null)
      try {
        const list = await fetchActiveBranches()
        if (!active) return
        setFiliais(list)

        // Se filialPadrao já for válida, usa-a
        if (filialPadrao && list.some((b) => b.id === filialPadrao)) {
          setFilial(filialPadrao)
          return
        }

        // Pré-selecionar se users.filial corresponder ao nome de uma filial
        const rawUserFilial = (user as { filial?: string | string[] | null } | null)?.filial
        let matched: BranchOption | undefined

        if (Array.isArray(rawUserFilial) && rawUserFilial.length > 0) {
          matched = list.find((b) =>
            rawUserFilial.some(
              (rf) =>
                rf &&
                (b.nome === rf ||
                  b.nome.toLowerCase().includes(rf.toLowerCase()) ||
                  rf.toLowerCase().includes(b.nome.toLowerCase())),
            ),
          )
        } else if (typeof rawUserFilial === 'string' && rawUserFilial.trim()) {
          const rf = rawUserFilial.trim()
          matched = list.find(
            (b) =>
              b.nome === rf ||
              b.nome.toLowerCase().includes(rf.toLowerCase()) ||
              rf.toLowerCase().includes(b.nome.toLowerCase()),
          )
        }

        if (matched) {
          setFilial(matched.id)
        } else if (list.length > 0) {
          setFilial(list[0].id)
        }
      } catch (err) {
        console.error('[AberturaCaixaModal] Erro ao carregar filiais:', err)
        if (!active) return
        setFiliaisError(
          err instanceof Error ? err.message : 'Não foi possível carregar as filiais ativas.',
        )
      } finally {
        if (active) setLoadingFiliais(false)
      }
    }

    loadBranches()
    setData(getTodayString())
    setObservacao('')
    setQuantidades({
      '2': '0',
      '5': '0',
      '10': '0',
      '20': '0',
      '50': '0',
      '100': '0',
      '200': '0',
    })
    setErrorMessage(null)

    return () => {
      active = false
    }
  }, [open, filialPadrao, user])

  /* QUANTIDADE: so inteiros (Fabio, 21/11). Tres decisoes que parecem detalhe:
     - o campo nasce com '0'; ao FOCAR o texto inteiro e selecionado, entao o
       primeiro digito SUBSTITUI o zero em vez de virar '05' ou '050';
     - `\\D` descarta virgula, ponto, sinal e qualquer nao-digito na digitacao,
       e `^0+(?=\\d)` impede zero a esquerda ('050' vira '50');
     - ao sair do campo vazio repoe '0', entao nunca fica em branco.
     `quantidades` guarda STRING para permitir o vazio DURANTE a edicao; quem
     converte para numero e o calculo, com `|| 0`. */
  const handleQtyChange = (denominacao: DenominacaoNota, value: string) => {
    const clean = value.replace(/[^0-9]/g, '').replace(/^0+(?=[0-9])/, '')
    setQuantidades((prev) => ({
      ...prev,
      [denominacao]: clean,
    }))
    setErrorMessage(null)
  }

  /* Selecionar tudo no foco e o que faz o zero "desaparecer ao digitar": sem
     isso o cursor cai ao lado do 0 e a tecla vira segundo digito. */
  const handleQtyFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.select()
  }

  const handleQtyBlur = (denominacao: DenominacaoNota) => {
    setQuantidades((prev) => (prev[denominacao] === '' ? { ...prev, [denominacao]: '0' } : prev))
  }

  // Cálculos de totais por linha e grand total
  const linhaTotais = useMemo(() => {
    const totais: Record<DenominacaoNota, number> = {
      '2': 0,
      '5': 0,
      '10': 0,
      '20': 0,
      '50': 0,
      '100': 0,
      '200': 0,
    }
    for (const d of DENOMINACOES_NOTAS) {
      const q = parseInt(quantidades[d] || '0', 10) || 0
      totais[d] = Number(d) * q
    }
    return totais
  }, [quantidades])

  const grandTotal = useMemo(() => {
    return Object.values(linhaTotais).reduce((sum, current) => sum + current, 0)
  }, [linhaTotais])

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)

    if (!data) {
      setErrorMessage('Informe a data da sessão.')
      return
    }

    // Validação de notas: inteiro >= 0
    const notasParsed: Record<DenominacaoNota, number> = {
      '2': 0,
      '5': 0,
      '10': 0,
      '20': 0,
      '50': 0,
      '100': 0,
      '200': 0,
    }

    for (const d of DENOMINACOES_NOTAS) {
      const valStr = quantidades[d]?.trim() || '0'
      const parsed = Number(valStr)
      if (!Number.isInteger(parsed) || parsed < 0) {
        setErrorMessage(
          'Todas as quantidades de notas devem ser números inteiros maiores ou iguais a zero.',
        )
        return
      }
      notasParsed[d] = parsed
    }

    if (grandTotal <= 0) {
      setErrorMessage('O total da contagem inicial deve ser maior que zero (R$ 0,00).')
      return
    }

    if (!filial) {
      setErrorMessage('Selecione uma filial para abrir o caixa.')
      return
    }

    const selectedBranch = filiais.find((b) => b.id === filial)

    const success = await onSubmit({
      filial,
      filialNome: selectedBranch?.nome,
      data,
      notas: notasParsed,
      observacao: observacao.trim() || undefined,
    })

    if (success) {
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-[#6a1228]">
                Abertura de Caixa
              </DialogTitle>
              <DialogDescription className="text-xs text-[#2e6073]">
                Informe a contagem física das cédulas para registrar o saldo inicial do turno.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4 pt-2">
          {/* Filial e Data */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="abertura-filial" className="text-xs font-semibold text-[#6a1228]">
                Filial *
              </Label>
              {filiais.length === 0 && !loadingFiliais ? (
                <div className="p-3 text-center border border-dashed border-[#a7c5c9] rounded-md bg-[#f6f1ea] text-xs text-[#2e6073]">
                  Nenhuma filial ativa cadastrada
                </div>
              ) : (
                <Select
                  value={filial}
                  onValueChange={(v) => setFilial(v)}
                  disabled={loadingFiliais || filiais.length === 0}
                >
                  <SelectTrigger id="abertura-filial" className="h-10 text-sm">
                    <SelectValue
                      placeholder={loadingFiliais ? 'Carregando filiais...' : 'Selecione a filial'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {filiais.map((f) => (
                      <SelectItem key={f.id} value={f.id}>
                        {f.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="abertura-data" className="text-xs font-semibold text-[#6a1228]">
                Data da Sessão *
              </Label>
              <Input
                id="abertura-data"
                type="date"
                value={data}
                onChange={(e) => setData(e.target.value)}
                className="h-10 text-sm"
                required
              />
            </div>
          </div>

          {/* Tabela de contagem de cédulas */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-semibold text-[#6a1228]">
                Contagem de Cédulas (Abertura) *
              </Label>
              <span className="text-[11px] text-[#2e6073]">Denominações em R$</span>
            </div>

            <div className="border border-[#a7c5c9] rounded-lg overflow-hidden bg-white shadow-2xs">
              {/* Cabecalho no padrao Grafite (21/11). Antes: `bg-[#f6f1ea]` (bege)
                  com `text-[#2e6073]` (petroleo) — a paleta ANTIGA, anterior ao
                  Grafite, e as duas cores declaradas no proprio <tr>. Agora a
                  cor vem do `.grafite-head` (tinta + Papel) e o <tr> nao declara
                  mais nada. */}
              {/* COLUNA QUANTIDADE FIXA (Fabio, 21/11). O defeito: sem largura
                  definida, a coluna era dimensionada pelo CONTEUDO — quando o
                  subtotal crescia ("R$ 1.000,00"), o navegador roubava espaco da
                  coluna do meio e o campo de quantidade andava para a esquerda.
                  `table-fixed` + larguras em % tiram a largura do conteudo:
                  Cedula 40% · Quantidade 24% · Subtotal 36%. O `w-24` do input
                  continua centrado na celula dentro desses 24%. */}
              <table className="grafite-head w-full text-sm table-fixed">
                <thead>
                  <tr className="text-[11px] font-semibold uppercase tracking-wider text-left">
                    <th className="py-2 px-3 w-[40%]">Cédula</th>
                    <th className="py-2 px-3 w-[24%] text-center">Quantidade</th>
                    <th className="py-2 px-3 w-[36%] text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#a7c5c9]">
                  {DENOMINACOES_NOTAS.map((d) => (
                    <tr key={d} className="hover:bg-stone-50/50">
                      <td className="py-2 px-3 font-medium text-[#6a1228]">R$ {d},00</td>
                      <td className="py-1 px-3 text-center">
                        <Input
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={5}
                          aria-label={`Quantidade de notas de R$ ${d},00`}
                          value={quantidades[d]}
                          onChange={(e) => handleQtyChange(d, e.target.value)}
                          onFocus={handleQtyFocus}
                          onBlur={() => handleQtyBlur(d)}
                          className="h-9 w-24 mx-auto text-center font-mono text-sm focus-visible:ring-1 focus-visible:ring-primary"
                        />
                      </td>
                      {/* `tabular-nums`: todo digito ocupa a mesma largura, entao
                          o valor nao "anda" a cada tecla (1 e 8 tem larguras
                          diferentes na fonte proporcional). */}
                      <td className="py-2 px-3 text-right font-mono font-medium tabular-nums text-foreground">
                        {formatCurrency(linhaTotais[d])}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-muted/60 border-t-2 border-border font-bold text-sm">
                    <td colSpan={2} className="py-3 px-3 text-foreground">
                      Total em Dinheiro Informado:
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-base tabular-nums text-foreground">
                      {formatCurrency(grandTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Observação opcional */}
          <div className="space-y-1.5">
            <Label htmlFor="abertura-obs" className="text-xs font-semibold text-[#6a1228]">
              Observação (opcional)
            </Label>
            <Textarea
              id="abertura-obs"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              placeholder="Ex.: Troco inicial conferido por atendente..."
              rows={2}
              className="text-sm"
            />
          </div>

          {/* Mensagem de Erro */}
          {(errorMessage || filiaisError) && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage || filiaisError}</span>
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
              disabled={isLoading || grandTotal <= 0 || filiais.length === 0 || !filial}
              className="h-10 bg-primary hover:bg-[#731e34] text-primary-foreground font-medium text-sm gap-2"
            >
              {isLoading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Abrindo Caixa...</span>
                </>
              ) : (
                <span>Confirmar Abertura ({formatCurrency(grandTotal)})</span>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
export default AberturaCaixaModal
