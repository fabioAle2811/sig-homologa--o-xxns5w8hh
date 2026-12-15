import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { digitsToQuantity3Decimals, parseQuantity3Decimals } from '@/lib/mascara-moeda'
import { toast } from '@/components/ui/use-toast'
import type { FilialListItem } from '@/services/filiais'
import {
  fetchSaldoEstoque,
  lancarMovimentoGestor,
  type AcaoMovimentoGestor,
} from '@/services/movimentacoes-estoque'

/**
 * CORREÇÃO · TRANSFERÊNCIA · PERDA — movimentos do gestor pelo Kardex (14/12/2026).
 *
 * Regra Hades "Vocabulário de movimentos de estoque":
 *   - Correção: soma ou subtrai (nunca fixa saldo). Só o Inventário fixa.
 *   - Transferência: saída na origem + entrada no destino, mesmo documento.
 *   - Perda: descarte declarado (vencido, queda, erro de preparo).
 * Motivo obrigatório nos três. Filial sempre pelo id; Matriz (sem estoque) não aparece.
 * A validação de verdade é do servidor (/estoque/movimento-gestor); aqui só orienta.
 */

export interface ItemMovimentoGestor {
  tipo: 'sku' | 'produto'
  id: string
  nome: string
  unidade: string
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: ItemMovimentoGestor | null
  filiais: FilialListItem[]
  /** id da filial já escolhida no Kardex ('Todas' = nenhuma) */
  filialInicial: string
  onLancado: () => void
}

const ACOES: { valor: AcaoMovimentoGestor; rotulo: string; ajuda: string }[] = [
  {
    valor: 'correcao',
    rotulo: 'Correção',
    ajuda: 'Acerta uma distorção conhecida somando ou subtraindo. Não substitui o inventário.',
  },
  {
    valor: 'transferencia',
    rotulo: 'Transferência',
    ajuda: 'Item que saiu de uma filial e chegou em outra. Lança a saída e a entrada juntas.',
  },
  {
    valor: 'perda',
    rotulo: 'Perda',
    ajuda: 'Descarte declarado: vencido, queda, erro de preparo. Entra no indicador de perda.',
  },
]

function hojeISO(): string {
  const d = new Date()
  const pad = (x: number) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function num3(n: number): string {
  return n.toLocaleString('pt-BR', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3,
  })
}

function mensagemDeErro(err: unknown): string {
  const resp = (err as { response?: { erro?: unknown; message?: unknown } } | null)?.response
  if (resp && typeof resp.erro === 'string' && resp.erro) return resp.erro
  if (resp && typeof resp.message === 'string' && resp.message) return resp.message
  return err instanceof Error ? err.message : 'Não foi possível lançar o movimento.'
}

export function MovimentoGestorDialog({
  open,
  onOpenChange,
  item,
  filiais,
  filialInicial,
  onLancado,
}: Props) {
  const filiaisComEstoque = useMemo(
    () => filiais.filter((f) => f.ativa && !f.sem_estoque_proprio),
    [filiais],
  )
  const [acao, setAcao] = useState<AcaoMovimentoGestor>('correcao')
  const [filial, setFilial] = useState('')
  const [destino, setDestino] = useState('')
  const [sinal, setSinal] = useState<1 | -1>(1)
  const [quantidade, setQuantidade] = useState('')
  const [data, setData] = useState(hojeISO())
  const [motivo, setMotivo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [saldos, setSaldos] = useState<Record<string, number>>({})

  // Ao abrir: limpa o formulário e herda a filial do Kardex (se tiver estoque próprio)
  useEffect(() => {
    if (!open) return
    setAcao('correcao')
    setSinal(1)
    setQuantidade('')
    setData(hojeISO())
    setMotivo('')
    setDestino('')
    setFilial(filiaisComEstoque.some((f) => f.id === filialInicial) ? filialInicial : '')
  }, [open, filialInicial, filiaisComEstoque])

  // Saldo atual por filial, para o gestor ver o efeito antes de lançar
  const itemTipo = item?.tipo
  const itemId = item?.id
  useEffect(() => {
    if (!open || !itemTipo || !itemId) return
    let cancelado = false
    fetchSaldoEstoque(itemTipo, itemId, 'todas', hojeISO())
      .then((r) => {
        if (cancelado) return
        const m: Record<string, number> = {}
        for (const f of r.filiais || []) m[f.filial] = f.saldo
        setSaldos(m)
      })
      .catch(() => !cancelado && setSaldos({}))
    return () => {
      cancelado = true
    }
  }, [open, itemTipo, itemId])

  // quantidade vem MASCARADA ("2.315,000" / "2,315") — parse pt-BR, nunca Number() cru
  const qtd = parseQuantity3Decimals(quantidade) ?? NaN
  const qtdValida = Number.isFinite(qtd) && qtd > 0
  const motivoValido = motivo.trim().length >= 5
  const destinoValido = acao !== 'transferencia' || (!!destino && destino !== filial)
  const podeLancar = !!item && !!filial && qtdValida && motivoValido && destinoValido && !!data
  // Botão desabilitado sem explicação confundia (14/12/2026): lista o que falta.
  const faltas: string[] = []
  if (!filial) faltas.push(acao === 'transferencia' ? 'filial de origem' : 'filial')
  if (acao === 'transferencia' && !destino) faltas.push('filial de destino')
  if (!qtdValida) faltas.push('quantidade')
  if (!data) faltas.push('data')
  if (!motivoValido) faltas.push('motivo (mínimo 5 letras)')

  const saldoDe = (id: string) => saldos[id] ?? 0
  const efeitoOrigem = acao === 'correcao' ? sinal * (qtdValida ? qtd : 0) : -(qtdValida ? qtd : 0)
  const nomeFilial = (id: string) => filiais.find((f) => f.id === id)?.nome || ''
  const un = item?.unidade || ''

  const lancar = async () => {
    if (!item || !podeLancar) return
    setEnviando(true)
    try {
      const res = await lancarMovimentoGestor({
        acao,
        item_tipo: item.tipo,
        item_id: item.id,
        filial,
        filial_destino: acao === 'transferencia' ? destino : undefined,
        quantidade: acao === 'correcao' ? sinal * qtd : qtd,
        data,
        motivo: motivo.trim(),
      })
      toast({ title: res.mensagem || 'Movimento lançado.' })
      onOpenChange(false)
      onLancado()
    } catch (err) {
      toast({ title: mensagemDeErro(err), variant: 'destructive' })
    } finally {
      setEnviando(false)
    }
  }

  const ajuda = ACOES.find((a) => a.valor === acao)?.ajuda

  return (
    <Dialog open={open} onOpenChange={(o) => !enviando && onOpenChange(o)}>
      <DialogContent className="max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="text-[13px]">Movimentar estoque — {item?.nome}</DialogTitle>
          <DialogDescription className="text-xs">{ajuda}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 text-xs">
          <div className="flex w-fit gap-1 rounded-sm border border-border bg-muted p-1">
            {ACOES.map((a) => (
              <button
                key={a.valor}
                type="button"
                onClick={() => setAcao(a.valor)}
                className={cn(
                  'rounded-md px-4 py-1.5 text-xs font-medium transition-colors',
                  acao === a.valor
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {a.rotulo}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">
                {acao === 'transferencia' ? 'Sai de' : 'Filial'}
              </label>
              <Select value={filial} onValueChange={setFilial}>
                <SelectTrigger>
                  <SelectValue placeholder="Escolha a filial" />
                </SelectTrigger>
                <SelectContent>
                  {filiaisComEstoque.map((f) => (
                    <SelectItem key={f.id} value={f.id}>
                      {f.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {filial ? (
                <span className="text-[11px] text-muted-foreground">
                  Saldo hoje: {num3(saldoDe(filial))} {un}
                </span>
              ) : null}
            </div>

            {acao === 'transferencia' ? (
              <div className="flex flex-col gap-1">
                <label className="font-medium text-muted-foreground">Entra em</label>
                <Select value={destino} onValueChange={setDestino}>
                  <SelectTrigger>
                    <SelectValue placeholder="Escolha o destino" />
                  </SelectTrigger>
                  <SelectContent>
                    {filiaisComEstoque
                      .filter((f) => f.id !== filial)
                      .map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                {destino ? (
                  <span className="text-[11px] text-muted-foreground">
                    Saldo hoje: {num3(saldoDe(destino))} {un}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-col gap-1">
                <label className="font-medium text-muted-foreground">Data do fato</label>
                <Input
                  type="date"
                  value={data}
                  max={hojeISO()}
                  onChange={(e) => setData(e.target.value)}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1">
              <label className="font-medium text-muted-foreground">Quantidade ({un || 'un'})</label>
              <div className="flex gap-1">
                {acao === 'correcao' ? (
                  <div className="flex gap-1 rounded-sm border border-border bg-muted p-1">
                    {([1, -1] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSinal(s)}
                        className={cn(
                          'rounded-md px-3 text-xs font-semibold',
                          sinal === s
                            ? 'bg-background text-foreground shadow-sm'
                            : 'text-muted-foreground',
                        )}
                        title={s === 1 ? 'Somar ao saldo' : 'Subtrair do saldo'}
                      >
                        {s === 1 ? '+ Somar' : '− Subtrair'}
                      </button>
                    ))}
                  </div>
                ) : null}
                {/* Máscara de quantidade pt-BR (3 casas, igual Ficha Técnica): a
                    digitação entra como dígitos e formata da direita p/ esquerda
                    — "2315" vira "2,315". Parse pelo parseQuantity3Decimals. */}
                <Input
                  type="text"
                  inputMode="numeric"
                  value={quantidade}
                  onChange={(e) =>
                    setQuantidade(digitsToQuantity3Decimals(e.target.value).formatted)
                  }
                  placeholder="0,000"
                  className="tabular-nums placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                />
              </div>
            </div>
            {acao === 'transferencia' ? (
              <div className="flex flex-col gap-1">
                <label className="font-medium text-muted-foreground">Data do fato</label>
                <Input
                  type="date"
                  value={data}
                  max={hojeISO()}
                  onChange={(e) => setData(e.target.value)}
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-medium text-muted-foreground">Motivo (obrigatório)</label>
            <Textarea
              rows={2}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder={
                acao === 'perda'
                  ? 'Ex.: 2 kg vencidos descartados no fechamento'
                  : acao === 'transferencia'
                    ? 'Ex.: pedido do grupo de WhatsApp, levado pelo motoboy'
                    : 'Ex.: NF lançada em duplicidade na semana 49'
              }
            />
          </div>

          {filial && qtdValida ? (
            <div className="rounded-md border p-2 text-[11px]">
              <span className="font-medium">Efeito: </span>
              {nomeFilial(filial)} {num3(saldoDe(filial))} → {num3(saldoDe(filial) + efeitoOrigem)}{' '}
              {un}
              {acao === 'transferencia' && destino ? (
                <>
                  {' · '}
                  {nomeFilial(destino)} {num3(saldoDe(destino))} → {num3(saldoDe(destino) + qtd)}{' '}
                  {un}
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="items-center">
          {faltas.length > 0 ? (
            <span className="mr-auto text-[11px] text-amber-700">Falta: {faltas.join(', ')}</span>
          ) : null}
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={enviando}>
            Cancelar
          </Button>
          <Button
            onClick={lancar}
            disabled={!podeLancar || enviando}
            className="bg-foreground text-background hover:bg-foreground"
          >
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Lançar {ACOES.find((a) => a.valor === acao)?.rotulo.toLowerCase()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
