// LancamentosModalLiquidacao — modal de liquidação (F360 style) da tela /lancamentos
// (Onda 2b, 16/12/2026). Extraído de src/pages/Lancamentos.tsx SEM mudança de
// comportamento: mesmo JSX; o estado do modal e a gravação (handleConfirmLiquidar /
// executeLiquidar) continuam na página — aqui só chegam valores, setters e a ação.
import type React from 'react'
import { Banknote, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { digitsToCurrencyString, parseCurrencyInput } from '@/lib/mascara-moeda'
import type { ComboboxOption } from '@/components/LancamentoLote'
import type { Lancamento } from '@/types/lancamentos'

type Setter<T> = React.Dispatch<React.SetStateAction<T>>

export interface LancamentosModalLiquidacaoProps {
  filiaisMap: Record<string, string>
  formatCurrency: (val: number) => string
  formatDate: (dateStr: unknown) => string
  safeNormalizeDateString: (val: unknown) => string
  handleConfirmLiquidar: () => Promise<void>
  liquidandoLancamento: boolean
  liquidarBulkTargets: Lancamento[]
  liquidarContaId: string
  liquidarDataQuitacao: string
  liquidarDesconto: string
  liquidarJuros: string
  liquidarModalOpen: boolean
  liquidarModo: 'taxas' | 'total'
  liquidarMulta: string
  liquidarObs: string
  liquidarOutrasTaxas: string
  liquidarTarget: Lancamento | null
  liquidarValorTotal: string
  rawContasPagamento: ComboboxOption[]
  setLiquidarBulkTargets: Setter<Lancamento[]>
  setLiquidarContaId: Setter<string>
  setLiquidarDataQuitacao: Setter<string>
  setLiquidarDesconto: Setter<string>
  setLiquidarJuros: Setter<string>
  setLiquidarModalOpen: Setter<boolean>
  setLiquidarModo: Setter<'taxas' | 'total'>
  setLiquidarMulta: Setter<string>
  setLiquidarObs: Setter<string>
  setLiquidarOutrasTaxas: Setter<string>
  setLiquidarTarget: Setter<Lancamento | null>
  setLiquidarValorTotal: Setter<string>
}

export function LancamentosModalLiquidacao({
  filiaisMap,
  formatCurrency,
  formatDate,
  safeNormalizeDateString,
  handleConfirmLiquidar,
  liquidandoLancamento,
  liquidarBulkTargets,
  liquidarContaId,
  liquidarDataQuitacao,
  liquidarDesconto,
  liquidarJuros,
  liquidarModalOpen,
  liquidarModo,
  liquidarMulta,
  liquidarObs,
  liquidarOutrasTaxas,
  liquidarTarget,
  liquidarValorTotal,
  rawContasPagamento,
  setLiquidarBulkTargets,
  setLiquidarContaId,
  setLiquidarDataQuitacao,
  setLiquidarDesconto,
  setLiquidarJuros,
  setLiquidarModalOpen,
  setLiquidarModo,
  setLiquidarMulta,
  setLiquidarObs,
  setLiquidarOutrasTaxas,
  setLiquidarTarget,
  setLiquidarValorTotal,
}: LancamentosModalLiquidacaoProps) {
  return (
    <Dialog
      open={liquidarModalOpen}
      onOpenChange={(open) => {
        if (!open && !liquidandoLancamento) {
          setLiquidarModalOpen(false)
          setLiquidarTarget(null)
          setLiquidarBulkTargets(null)
        }
      }}
    >
      <DialogContent
        className="max-w-2xl w-full p-6 text-stone-900"
        aria-describedby="liquidar-dialog-description"
      >
        <DialogHeader className="space-y-1">
          <DialogTitle className="text-lg font-semibold text-stone-900 flex items-center gap-2">
            <Banknote className="w-5 h-5 text-[#C2410C]" />
            {liquidarBulkTargets && liquidarBulkTargets.length > 0
              ? 'Liquidar Lançamentos'
              : 'Liquidar Parcela'}
          </DialogTitle>
          {liquidarBulkTargets && liquidarBulkTargets.length > 0 ? (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[#C2410C]">
                Liquidando {liquidarBulkTargets.length} lançamentos
              </p>
              <DialogDescription
                id="liquidar-dialog-description"
                className="text-xs text-stone-500"
              >
                Defina a data de quitação e a conta para liquidar os {liquidarBulkTargets.length}{' '}
                lançamentos selecionados.
              </DialogDescription>
            </div>
          ) : (
            <DialogDescription id="liquidar-dialog-description" className="text-xs text-stone-500">
              Confira os dados do lançamento e informe a data de quitação e a conta utilizada para a
              liquidação.
            </DialogDescription>
          )}
        </DialogHeader>

        {/* Renderização em Modo em Lote ou Modo Individual */}
        {(() => {
          const isBulk = Boolean(liquidarBulkTargets && liquidarBulkTargets.length > 0)
          if (!isBulk && !liquidarTarget) return null

          // Cálculos para o painel esquerdo e direito
          const bulkItems = isBulk ? liquidarBulkTargets || [] : []
          // O total do lote considera o SINAL por natureza (crédito soma, débito subtrai),
          // igual à barra inferior de seleção e igual à lista de itens do modal —
          // antes somava valores brutos (absolutos) e o total do modal contradizia
          // a barra ("R$ 1.788,37" vs "-R$ 1.505,57").
          const bulkTotalValor = isBulk
            ? bulkItems.reduce((acc, cur) => {
                const val = typeof cur.valor === 'number' ? cur.valor : Number(cur.valor || 0)
                if (isNaN(val)) return acc
                const nat = String(cur.natureza ?? '')
                  .trim()
                  .toLowerCase()
                const norm = nat.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
                const isCredito =
                  norm === 'credito' ||
                  (norm !== 'debito' && String(cur.tipo ?? '').trim() === 'Credito')
                return acc + (isCredito ? val : -val)
              }, 0)
            : 0

          const safeExpand =
            !isBulk &&
            liquidarTarget &&
            typeof (liquidarTarget as any).expand === 'object' &&
            (liquidarTarget as any).expand !== null
              ? (liquidarTarget as any).expand
              : {}

          const targetDesc =
            !isBulk && liquidarTarget?.descricao ? String(liquidarTarget.descricao).trim() : ''
          const targetDoc =
            !isBulk && liquidarTarget?.documento ? String(liquidarTarget.documento).trim() : ''
          const displayDescricao = targetDesc || targetDoc || '—'

          let favorecidoNome = ''
          if (!isBulk && liquidarTarget) {
            if (
              typeof liquidarTarget.favorecido_nome === 'string' &&
              liquidarTarget.favorecido_nome.trim()
            ) {
              favorecidoNome = liquidarTarget.favorecido_nome.trim()
            } else if (
              safeExpand?.favorecido &&
              typeof safeExpand?.favorecido === 'object' &&
              'nome' in safeExpand.favorecido
            ) {
              favorecidoNome = String(safeExpand?.favorecido?.nome || '').trim()
            } else if (
              safeExpand?.fornecedor &&
              typeof safeExpand?.fornecedor === 'object' &&
              'nome' in safeExpand.fornecedor
            ) {
              favorecidoNome = String(safeExpand?.fornecedor?.nome || '').trim()
            } else if (
              typeof liquidarTarget.favorecido === 'object' &&
              liquidarTarget.favorecido !== null &&
              'nome' in (liquidarTarget.favorecido as Record<string, unknown>)
            ) {
              favorecidoNome = String(
                (liquidarTarget.favorecido as { nome?: unknown })?.nome || '',
              ).trim()
            } else if (
              typeof liquidarTarget.favorecido === 'string' &&
              liquidarTarget.favorecido.trim()
            ) {
              favorecidoNome = liquidarTarget.favorecido.trim()
            }
          }

          const targetVcto =
            !isBulk && liquidarTarget ? safeNormalizeDateString(liquidarTarget.vencimento) : ''
          const displayVcto = targetVcto ? formatDate(targetVcto) : '—'

          const rawVal = isBulk
            ? bulkTotalValor
            : liquidarTarget
              ? typeof liquidarTarget.valor === 'number'
                ? liquidarTarget.valor
                : Number(liquidarTarget.valor || 0)
              : 0
          const displayValor = formatCurrency(!isNaN(rawVal) ? rawVal : 0)

          const targetMeioPgto =
            !isBulk && liquidarTarget?.tipo_pgto ? String(liquidarTarget.tipo_pgto).trim() : '—'

          const rawTargetFilial =
            !isBulk && liquidarTarget?.filial ? String(liquidarTarget.filial).trim() : ''
          const targetFilial = rawTargetFilial
            ? filiaisMap[rawTargetFilial] || rawTargetFilial
            : '—'

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {/* Coluna Esquerda: Resumo (Bulk lista compacta ou Individual completo) */}
              <div className="rounded-lg border border-stone-200 bg-stone-50/60 p-4 space-y-3 flex flex-col justify-between">
                <div className="space-y-3">
                  <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wider border-b border-stone-200 pb-2">
                    {isBulk ? `Itens Selecionados (${bulkItems.length})` : 'Resumo do Lançamento'}
                  </h4>

                  {isBulk ? (
                    <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                      {bulkItems.map((bItem, idx) => {
                        const bDesc = bItem.descricao || bItem.documento || `Item ${idx + 1}`
                        const bRawVal =
                          typeof bItem.valor === 'number' ? bItem.valor : Number(bItem.valor || 0)
                        const bVal = !isNaN(bRawVal) ? bRawVal : 0
                        return (
                          <div
                            key={bItem.id || idx}
                            className="flex items-center justify-between text-xs py-1.5 px-2 rounded-md bg-white border border-stone-200/70"
                          >
                            <span
                              className="font-medium text-stone-800 truncate mr-2"
                              title={String(bDesc)}
                            >
                              {String(bDesc)}
                            </span>
                            <span className="font-semibold text-stone-900 shrink-0">
                              {formatCurrency(bVal)}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2 text-xs">
                      <div>
                        <span className="text-stone-500 block text-[11px]">Descrição</span>
                        <span className="font-medium text-stone-900 break-words">
                          {displayDescricao}
                        </span>
                      </div>

                      <div>
                        <span className="text-stone-500 block text-[11px]">Favorecido</span>
                        <span className="font-medium text-stone-900 break-words">
                          {favorecidoNome || '—'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <span className="text-stone-500 block text-[11px]">Vencimento</span>
                          <span className="font-medium text-stone-900">{displayVcto}</span>
                        </div>
                        <div>
                          <span className="text-stone-500 block text-[11px]">Valor</span>
                          <span className="font-bold text-stone-900">{displayValor}</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <div>
                          <span className="text-stone-500 block text-[11px]">Documento</span>
                          <span className="font-medium text-stone-900">{targetDoc || '—'}</span>
                        </div>
                        <div>
                          <span className="text-stone-500 block text-[11px]">Filial</span>
                          <span className="font-medium text-stone-900">{targetFilial}</span>
                        </div>
                      </div>

                      <div className="pt-1">
                        <span className="text-stone-500 block text-[11px]">Meio de Pagamento</span>
                        <span className="font-medium text-stone-900">{targetMeioPgto}</span>
                      </div>
                    </div>
                  )}
                </div>

                {isBulk && (
                  <div className="pt-3 border-t border-stone-200 flex items-center justify-between text-xs">
                    <span className="font-semibold text-stone-600">Total dos Itens</span>
                    <span className="font-bold text-sm text-stone-900">
                      {formatCurrency(bulkTotalValor)}
                    </span>
                  </div>
                )}
              </div>

              {/* Coluna Direita: Campos Editáveis */}
              <div className="space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="data_quitacao" className="text-xs font-medium text-stone-800">
                      Data de Quitação <span className="text-rose-500">*</span>
                    </Label>
                    <Input
                      id="data_quitacao"
                      type="date"
                      value={liquidarDataQuitacao}
                      onChange={(e) => setLiquidarDataQuitacao(e.target.value)}
                      disabled={liquidandoLancamento}
                      required
                      className="h-10 text-sm bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                    />
                  </div>

                  {(() => {
                    // STEP 1: Restringe contas no modal de liquidação a não-cartão
                    // (somente Conta Corrente, PIX, Dinheiro).
                    // Mantém a conta atualmente selecionada caso já seja de cartão, exibindo aviso.
                    const modalContas = rawContasPagamento.filter((c) => {
                      const isCard =
                        c.sublabel === 'Cartao Credito' || c.sublabel === 'Cartao Debito'
                      return !isCard || c.value === liquidarContaId
                    })
                    const selectedContaObj = rawContasPagamento.find(
                      (c) => c.value === liquidarContaId,
                    )
                    const isSelectedCard =
                      selectedContaObj?.sublabel === 'Cartao Credito' ||
                      selectedContaObj?.sublabel === 'Cartao Debito'

                    return (
                      <div className="space-y-1.5">
                        <Label
                          htmlFor="conta_liquidacao"
                          className="text-xs font-medium text-stone-800"
                        >
                          Conta de liquidação <span className="text-rose-500">*</span>
                        </Label>
                        {modalContas.length === 0 ? (
                          <div className="text-xs text-stone-500 p-2.5 rounded-md border border-dashed border-stone-200 bg-stone-50">
                            Nenhuma conta cadastrada
                          </div>
                        ) : (
                          <Select
                            value={liquidarContaId}
                            onValueChange={setLiquidarContaId}
                            disabled={liquidandoLancamento}
                          >
                            <SelectTrigger
                              id="conta_liquidacao"
                              className="h-10 text-sm bg-white border-stone-200 text-stone-900 focus:ring-[#C2410C]"
                            >
                              <SelectValue placeholder="Selecione a conta" />
                            </SelectTrigger>
                            <SelectContent>
                              {modalContas.map((c) => (
                                <SelectItem key={c.value} value={c.value}>
                                  {c.label} {c.sublabel ? `(${c.sublabel})` : ''}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                        {isSelectedCard && (
                          <p className="text-[11px] text-amber-600 font-medium pt-0.5">
                            Conta de cartão não pode ser usada em novas liquidações
                          </p>
                        )}
                      </div>
                    )
                  })()}

                  {/* STEP 3: Observação da liquidação (opcional) com contador ao vivo de caracteres (máx 200) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label
                        htmlFor="obs_liquidacao"
                        className="text-xs font-medium text-stone-800"
                      >
                        Observação da liquidação (opcional)
                      </Label>
                      <span className="text-[11px] text-stone-500 font-mono">
                        {liquidarObs.length}/200
                      </span>
                    </div>
                    <Textarea
                      id="obs_liquidacao"
                      value={liquidarObs}
                      onChange={(e) => setLiquidarObs(e.target.value.slice(0, 200))}
                      maxLength={200}
                      rows={2}
                      disabled={liquidandoLancamento}
                      placeholder="Adicione uma observação sobre esta liquidação..."
                      className="text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C] resize-none placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
                    />
                  </div>

                  {/* Bloco Valor da Liquidação */}
                  {(() => {
                    const origVal = !isNaN(rawVal) ? rawVal : 0
                    const numMulta = parseCurrencyInput(liquidarMulta) ?? 0
                    const numJuros = parseCurrencyInput(liquidarJuros) ?? 0
                    const numOutrasTaxas = parseCurrencyInput(liquidarOutrasTaxas) ?? 0
                    const numDesconto = parseCurrencyInput(liquidarDesconto) ?? 0
                    const numTotal = parseFloat(liquidarValorTotal.replace(',', '.')) || 0

                    const hasNegativeError =
                      numMulta < 0 || numJuros < 0 || numOutrasTaxas < 0 || numDesconto < 0

                    let calculatedTotal = 0
                    let totalError = ''

                    if (liquidarModo === 'taxas') {
                      // Encargos (multa/juros/outras taxas) aumentam o valor pago e desconto diminui.
                      // A base do lote é assinada (débito = negativo), então o delta das taxas
                      // segue o sinal do fluxo: em um pagamento, juros aumentam a magnitude paga.
                      const feeDelta = numMulta + numJuros + numOutrasTaxas - numDesconto
                      const flowSign = origVal < 0 ? -1 : 1
                      calculatedTotal = Math.round((origVal + flowSign * feeDelta) * 100) / 100
                      if (hasNegativeError) {
                        totalError = 'Taxas e desconto não podem ser negativos.'
                      } else if (calculatedTotal < 0) {
                        totalError = isBulk ? '' : 'O total liquidado não pode ser negativo.'
                      }
                    } else {
                      calculatedTotal = Math.round(numTotal * 100) / 100
                      if (numTotal <= 0 && liquidarValorTotal.trim() !== '') {
                        totalError = 'O valor de liquidação deve ser maior que zero.'
                      }
                    }

                    return (
                      <div className="rounded-lg border border-stone-200 bg-stone-50/40 p-3.5 space-y-3">
                        <h4 className="text-xs font-semibold text-stone-700 uppercase tracking-wider">
                          Valor da Liquidação
                        </h4>

                        <RadioGroup
                          value={liquidarModo}
                          onValueChange={(v) => {
                            const nextModo = v as 'taxas' | 'total'
                            setLiquidarModo(nextModo)
                            if (nextModo === 'total' && !liquidarValorTotal) {
                              // O total informado é a magnitude paga (valor_liquidacao é
                              // gravado positivo), nunca o fluxo líquido assinado.
                              setLiquidarValorTotal(String(Math.abs(origVal)))
                            }
                          }}
                          className="flex items-center gap-6 pt-0.5"
                          disabled={liquidandoLancamento}
                        >
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem
                              value="taxas"
                              id="modo-taxas"
                              className="text-[#C2410C] focus-visible:ring-[#C2410C]"
                            />
                            <Label
                              htmlFor="modo-taxas"
                              className="text-xs font-medium text-stone-800 cursor-pointer"
                            >
                              Informar taxas
                            </Label>
                          </div>
                          <div className="flex items-center space-x-2">
                            <RadioGroupItem
                              value="total"
                              id="modo-total"
                              className="text-[#C2410C] focus-visible:ring-[#C2410C]"
                            />
                            <Label
                              htmlFor="modo-total"
                              className="text-xs font-medium text-stone-800 cursor-pointer"
                            >
                              Informar total
                            </Label>
                          </div>
                        </RadioGroup>

                        {liquidarModo === 'taxas' ? (
                          <div className="grid grid-cols-2 gap-2.5 pt-1">
                            <div className="space-y-1">
                              <Label
                                htmlFor="input-multa"
                                className="text-[11px] font-medium text-stone-700"
                              >
                                Multa
                              </Label>
                              <Input
                                id="input-multa"
                                type="text"
                                inputMode="numeric"
                                value={liquidarMulta}
                                onChange={(e) =>
                                  setLiquidarMulta(digitsToCurrencyString(e.target.value))
                                }
                                disabled={liquidandoLancamento}
                                className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                placeholder="0,00"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor="input-juros"
                                className="text-[11px] font-medium text-stone-700"
                              >
                                Juros
                              </Label>
                              <Input
                                id="input-juros"
                                type="text"
                                inputMode="numeric"
                                value={liquidarJuros}
                                onChange={(e) =>
                                  setLiquidarJuros(digitsToCurrencyString(e.target.value))
                                }
                                disabled={liquidandoLancamento}
                                className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                placeholder="0,00"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor="input-outras-taxas"
                                className="text-[11px] font-medium text-stone-700"
                              >
                                Outras taxas
                              </Label>
                              <Input
                                id="input-outras-taxas"
                                type="text"
                                inputMode="numeric"
                                value={liquidarOutrasTaxas}
                                onChange={(e) =>
                                  setLiquidarOutrasTaxas(digitsToCurrencyString(e.target.value))
                                }
                                disabled={liquidandoLancamento}
                                className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                placeholder="0,00"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor="input-desconto"
                                className="text-[11px] font-medium text-stone-700"
                              >
                                Desconto
                              </Label>
                              <Input
                                id="input-desconto"
                                type="text"
                                inputMode="numeric"
                                value={liquidarDesconto}
                                onChange={(e) =>
                                  setLiquidarDesconto(digitsToCurrencyString(e.target.value))
                                }
                                disabled={liquidandoLancamento}
                                className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                                placeholder="0,00"
                              />
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1 pt-1">
                            <Label
                              htmlFor="input-valor-liquidacao"
                              className="text-[11px] font-medium text-stone-700"
                            >
                              Valor de Liquidação
                            </Label>
                            <Input
                              id="input-valor-liquidacao"
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={liquidarValorTotal}
                              onChange={(e) => setLiquidarValorTotal(e.target.value)}
                              disabled={liquidandoLancamento}
                              className="h-9 text-xs bg-white border-stone-200 text-stone-900 focus-visible:ring-[#C2410C]"
                              placeholder="0,00"
                            />
                          </div>
                        )}

                        {/* Linha Total (somente leitura) */}
                        <div className="pt-2 border-t border-stone-200 flex items-center justify-between text-xs">
                          <span className="font-semibold text-stone-700">Total</span>
                          <span
                            className={cn(
                              'font-bold text-sm',
                              totalError ? 'text-rose-600' : 'text-stone-900',
                            )}
                          >
                            {formatCurrency(!isNaN(calculatedTotal) ? calculatedTotal : 0)}
                          </span>
                        </div>

                        {totalError && (
                          <p className="text-[11px] text-rose-600 font-medium">{totalError}</p>
                        )}
                      </div>
                    )
                  })()}
                </div>

                <DialogFooter className="gap-2 sm:gap-0 pt-4 border-t border-stone-100">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={liquidandoLancamento}
                    onClick={() => {
                      setLiquidarModalOpen(false)
                      setLiquidarTarget(null)
                      setLiquidarBulkTargets(null)
                    }}
                    className="h-11 min-h-[44px] px-4 font-medium text-stone-700"
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="button"
                    disabled={
                      liquidandoLancamento ||
                      !liquidarDataQuitacao ||
                      !liquidarContaId ||
                      (() => {
                        const sel = rawContasPagamento.find((c) => c.value === liquidarContaId)
                        return (
                          sel?.sublabel === 'Cartao Credito' || sel?.sublabel === 'Cartao Debito'
                        )
                      })() ||
                      rawContasPagamento.length === 0 ||
                      (liquidarModo === 'taxas' &&
                        ((parseCurrencyInput(liquidarMulta) ?? 0) < 0 ||
                          (parseCurrencyInput(liquidarJuros) ?? 0) < 0 ||
                          (parseCurrencyInput(liquidarOutrasTaxas) ?? 0) < 0 ||
                          (parseCurrencyInput(liquidarDesconto) ?? 0) < 0 ||
                          (!isBulk &&
                            (!isNaN(rawVal) ? rawVal : 0) +
                              (parseCurrencyInput(liquidarMulta) ?? 0) +
                              (parseCurrencyInput(liquidarJuros) ?? 0) +
                              (parseCurrencyInput(liquidarOutrasTaxas) ?? 0) -
                              (parseCurrencyInput(liquidarDesconto) ?? 0) <
                              0))) ||
                      (liquidarModo === 'total' &&
                        (parseFloat(liquidarValorTotal) <= 0 ||
                          isNaN(parseFloat(liquidarValorTotal))))
                    }
                    onClick={() => {
                      void handleConfirmLiquidar()
                    }}
                    className="h-11 min-h-[44px] px-5 font-semibold bg-[#C2410C] hover:bg-[#9A3412] text-white gap-2"
                  >
                    {liquidandoLancamento ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Liquidando...</span>
                      </>
                    ) : (
                      <>
                        <Banknote className="w-4 h-4" />
                        <span>Liquidar</span>
                      </>
                    )}
                  </Button>
                </DialogFooter>
              </div>
            </div>
          )
        })()}
      </DialogContent>
    </Dialog>
  )
}
