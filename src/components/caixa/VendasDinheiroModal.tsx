import React from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Banknote, Info } from 'lucide-react'
import type { VendaDinheiroDia } from '@/types/caixa'

interface VendasDinheiroModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  vendas: VendaDinheiroDia | null
}

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)

const formatDia = (iso?: string | null): string => {
  if (!iso) return ''
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

export const VendasDinheiroModal: React.FC<VendasDinheiroModalProps> = ({
  open,
  onOpenChange,
  vendas,
}) => {
  const itens = vendas?.itens || []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-[#1C1917]">
                Vendas em dinheiro — analítico
              </DialogTitle>
              <DialogDescription className="text-xs text-[#78716C]">
                {formatDia(vendas?.data)} · {vendas?.quantidade || 0} venda
                {vendas?.quantidade === 1 ? '' : 's'} · PDV (Mogo)
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 shrink-0">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          <span>
            Este valor <strong>não é somado ao saldo do caixa</strong>: o dinheiro já está dentro da
            contagem de abertura. Aqui é conferência analítica, paliativo até a API de vendas.
          </span>
        </div>

        <div className="overflow-auto flex-1 mt-2 border border-stone-200 rounded-lg">
          <table className="w-full text-xs">
            <thead className="bg-stone-50 sticky top-0 z-10">
              <tr className="text-left text-[10px] uppercase tracking-wider text-stone-500">
                <th className="px-3 py-2 font-semibold">Pedido</th>
                <th className="px-3 py-2 font-semibold">Hora</th>
                <th className="px-3 py-2 font-semibold">Canal</th>
                <th className="px-3 py-2 font-semibold">Cliente</th>
                <th className="px-3 py-2 font-semibold text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((v) => (
                <tr key={v.id} className="border-t border-stone-100 hover:bg-stone-50/70">
                  <td className="px-3 py-1.5 font-mono text-[11px] text-stone-700">
                    {v.numero_pedido || '—'}
                  </td>
                  <td className="px-3 py-1.5 text-stone-600">{v.hora || '—'}</td>
                  <td className="px-3 py-1.5 text-stone-600">{v.canal || '—'}</td>
                  <td className="px-3 py-1.5 text-stone-600 truncate max-w-[160px]">
                    {v.cliente || '—'}
                  </td>
                  <td className="px-3 py-1.5 text-right font-mono font-semibold text-emerald-700">
                    {formatCurrency(v.valor)}
                  </td>
                </tr>
              ))}
              {itens.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-stone-500">
                    Nenhuma venda em dinheiro neste dia.
                  </td>
                </tr>
              )}
            </tbody>
            {itens.length > 0 && (
              <tfoot className="bg-stone-50 border-t-2 border-stone-200">
                <tr>
                  <td
                    colSpan={4}
                    className="px-3 py-2 text-right text-[11px] font-semibold text-stone-600"
                  >
                    Total ({itens.length})
                  </td>
                  <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">
                    {formatCurrency(vendas?.total || 0)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </DialogContent>
    </Dialog>
  )
}

export default VendasDinheiroModal
