import React, { useState, useMemo } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ArrowDownLeft, ArrowUpRight, Inbox, Search, Clock, Pencil, Trash2 } from 'lucide-react'
import type { MovimentacaoCaixa, TipoMovimentacaoCaixa } from '@/types/caixa'
import { TIPO_MOVIMENTACAO_LABELS, TIPO_MOVIMENTACAO_OPTIONS, isEntradaType } from '@/types/caixa'
import { diaDeData } from '@/services/caixaService'

interface MovimentacoesListProps {
  movimentacoes: MovimentacaoCaixa[]
  isAberto: boolean
  onEditar?: (mov: MovimentacaoCaixa) => void
  onExcluir?: (mov: MovimentacaoCaixa) => void
}

const formatCurrency = (val: number): string =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(val || 0)

/**
 * Data de um lançamento do caixa em DD/MM/AAAA.
 * O PocketBase devolve "2026-12-08 00:00:00.000Z" (ESPACO, nao "T"):
 * cortar por "T" deixava a string inteira e a lista imprimia
 * "08 00:00:00.000Z/12/2026".
 */
const formatData = (dataStr?: string): string => {
  const iso = diaDeData(dataStr)
  if (!iso) return ''
  const parts = iso.split('-')
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso
}

export const MovimentacoesList: React.FC<MovimentacoesListProps> = ({
  movimentacoes,
  isAberto,
  onEditar,
  onExcluir,
}) => {
  const [filtroTipo, setFiltroTipo] = useState<string>('todos')
  const [buscaTexto, setBuscaTexto] = useState<string>('')

  const movimentacoesFiltradas = useMemo(() => {
    const q = buscaTexto.trim().toLowerCase()
    return movimentacoes.filter((item) => {
      if (filtroTipo !== 'todos' && item.tipo !== filtroTipo) return false
      if (!q) return true
      const conta = item.expand?.plano_conta
        ? `${item.expand.plano_conta.codigo} ${item.expand.plano_conta.nome}`
        : ''
      const favorecido = item.expand?.fornecedor?.nome || ''
      const alvo = [
        item.descricao,
        conta,
        favorecido,
        item.codigo_pedido || '',
        TIPO_MOVIMENTACAO_LABELS[item.tipo as TipoMovimentacaoCaixa] || '',
      ]
        .join(' ')
        .toLowerCase()
      return alvo.includes(q)
    })
  }, [movimentacoes, filtroTipo, buscaTexto])

  /** Registro de login: quem lançou e em que data/hora. */
  const registroLogin = (mov: MovimentacaoCaixa): string => {
    const quem = mov.expand?.criado_por?.name || mov.expand?.criado_por?.email || 'operador'
    const quando = new Date(mov.created)
    if (isNaN(quando.getTime())) return quem
    const bruto = new Date(quando.getTime() - 3 * 60 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 16)
    const [d, h] = bruto.split(' ')
    const [a, m, dia] = d.split('-')
    return `${quem} · ${dia}/${m}/${a} ${h}`
  }

  return (
    <div className="space-y-3">
      {/* Filtros */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#A8A29E]" />
          <Input
            placeholder="Buscar por favorecido, conta ou descrição…"
            value={buscaTexto}
            onChange={(e) => setBuscaTexto(e.target.value)}
            className="h-9 pl-9 text-sm"
          />
        </div>
        <Select value={filtroTipo} onValueChange={setFiltroTipo}>
          <SelectTrigger className="h-9 w-full sm:w-56 text-sm">
            <SelectValue placeholder="Todos os tipos" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os tipos</SelectItem>
            {TIPO_MOVIMENTACAO_OPTIONS.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {movimentacoesFiltradas.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-12 px-4 text-center rounded-xl border border-dashed border-[#E7E5E4] bg-white">
          <div className="w-12 h-12 rounded-full bg-stone-100 text-stone-400 flex items-center justify-center mb-3">
            <Inbox className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#1C1917]">Nenhuma movimentação encontrada</p>
          <p className="text-xs text-[#78716C] mt-1 max-w-sm">
            {movimentacoes.length === 0
              ? 'Este caixa ainda não possui movimentações lançadas hoje.'
              : 'Tente alterar os filtros de busca acima.'}
          </p>
        </div>
      ) : (
        <>
          {/* Tabela desktop */}
          <div className="hidden md:block rounded-xl border border-[#E7E5E4] bg-white shadow-2xs overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-[#F5F5F4] border-b border-[#E7E5E4] text-[11px] font-semibold text-[#78716C] uppercase tracking-wider text-left">
                  <th className="py-2.5 px-3">Favorecido</th>
                  <th className="py-2.5 px-3">Conta Gerencial</th>
                  <th className="py-2.5 px-3">Descrição</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3 text-right">Valor</th>
                  <th className="py-2.5 px-2 text-right w-[86px]">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E5E4]">
                {movimentacoesFiltradas.map((mov) => {
                  const isEntrada = isEntradaType(mov.tipo)
                  const conta = mov.expand?.plano_conta
                  const favorecido = mov.expand?.fornecedor?.nome

                  return (
                    <tr
                      key={mov.id}
                      className={`transition-colors ${
                        isAberto && onEditar
                          ? 'hover:bg-stone-50 cursor-pointer group'
                          : 'hover:bg-stone-50/50'
                      }`}
                      onClick={() => {
                        if (isAberto && onEditar) onEditar(mov)
                      }}
                      title={isAberto ? 'Clique para editar' : undefined}
                    >
                      {/* Favorecido */}
                      <td className="py-2.5 px-3 align-top">
                        <div className="flex items-start gap-2">
                          <div
                            className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                              isEntrada
                                ? 'bg-emerald-50 text-emerald-600'
                                : 'bg-rose-50 text-rose-600'
                            }`}
                          >
                            {isEntrada ? (
                              <ArrowDownLeft className="w-3 h-3" />
                            ) : (
                              <ArrowUpRight className="w-3 h-3" />
                            )}
                          </div>
                          <span className="font-medium text-[#1C1917] leading-tight">
                            {favorecido || <span className="text-stone-400 italic">—</span>}
                          </span>
                        </div>
                      </td>

                      {/* Conta Gerencial */}
                      <td className="py-2.5 px-3 align-top">
                        {conta ? (
                          <div className="leading-tight">
                            <span className="font-mono text-[11px] text-stone-500 block">
                              {conta.codigo}
                            </span>
                            <span className="text-[12.5px] text-stone-700">{conta.nome}</span>
                          </div>
                        ) : (
                          <span className="text-stone-400 italic text-xs">—</span>
                        )}
                      </td>

                      {/* Descrição + tipo/data/login */}
                      <td className="py-2.5 px-3 align-top">
                        <p className="font-medium text-[#1C1917] line-clamp-2 leading-tight">
                          {mov.descricao}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[10.5px] text-[#78716C]">
                          <span>
                            {TIPO_MOVIMENTACAO_LABELS[mov.tipo as TipoMovimentacaoCaixa] ||
                              mov.tipo}
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-2.5 h-2.5" />
                            {formatData(mov.data)}
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="truncate">{registroLogin(mov)}</span>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="py-2.5 px-3 align-top text-center">
                        <Badge
                          variant="outline"
                          className={
                            mov.status === 'aprovado'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 font-medium'
                              : mov.status === 'rejeitado'
                                ? 'bg-red-50 text-red-700 border-red-300 font-medium'
                                : 'bg-amber-50 text-amber-800 border-amber-300 font-medium'
                          }
                        >
                          {mov.status === 'aprovado'
                            ? 'Aprovado'
                            : mov.status === 'rejeitado'
                              ? 'Rejeitado'
                              : 'Pendente'}
                        </Badge>
                      </td>

                      {/* Valor */}
                      <td className="py-2.5 px-3 align-top text-right">
                        <span
                          className={`font-mono font-bold text-[15px] whitespace-nowrap ${
                            isEntrada ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {isEntrada ? '+' : '-'} {formatCurrency(mov.valor)}
                        </span>
                      </td>

                      {/* Ações — lixeira à direita, após o valor */}
                      <td className="py-2.5 px-2 align-top text-right">
                        {isAberto && onExcluir && (
                          <button
                            type="button"
                            aria-label="Excluir movimentação"
                            title="Excluir movimentação"
                            onClick={(e) => {
                              e.stopPropagation()
                              onExcluir(mov)
                            }}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile */}
          <div className="md:hidden space-y-3">
            {movimentacoesFiltradas.map((mov) => {
              const isEntrada = isEntradaType(mov.tipo)
              const conta = mov.expand?.plano_conta
              const favorecido = mov.expand?.fornecedor?.nome
              return (
                <Card key={mov.id} className="border-[#E7E5E4] shadow-2xs bg-white">
                  <CardContent
                    className={`p-4 space-y-2 ${isAberto && onEditar ? 'cursor-pointer' : ''}`}
                    onClick={() => {
                      if (isAberto && onEditar) onEditar(mov)
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                            isEntrada
                              ? 'bg-emerald-50 text-emerald-600'
                              : 'bg-rose-50 text-rose-600'
                          }`}
                        >
                          {isEntrada ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <p className="font-semibold text-sm text-[#1C1917] truncate">
                          {favorecido || '—'}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Badge variant="outline" className="text-[10px]">
                          {mov.status === 'aprovado'
                            ? 'Aprovado'
                            : mov.status === 'rejeitado'
                              ? 'Rejeitado'
                              : 'Pendente'}
                        </Badge>
                        {isAberto && onExcluir && (
                          <button
                            type="button"
                            aria-label="Excluir movimentação"
                            onClick={(e) => {
                              e.stopPropagation()
                              onExcluir(mov)
                            }}
                            className="w-8 h-8 inline-flex items-center justify-center rounded-md text-stone-400 hover:text-rose-600 hover:bg-rose-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {conta && (
                      <p className="text-xs text-[#78716C]">
                        <span className="text-stone-400">Conta: </span>
                        {conta.codigo} - {conta.nome}
                      </p>
                    )}
                    <p className="text-sm text-[#1C1917]">{mov.descricao}</p>
                    <p className="text-[10.5px] text-[#78716C]">{registroLogin(mov)}</p>

                    <div className="pt-2 border-t border-[#E7E5E4] flex items-center justify-between">
                      <span className="text-[10.5px] text-[#78716C]">
                        {TIPO_MOVIMENTACAO_LABELS[mov.tipo as TipoMovimentacaoCaixa] || mov.tipo} ·{' '}
                        {formatData(mov.data)}
                      </span>
                      <span
                        className={`font-mono font-bold text-base ${
                          isEntrada ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {isEntrada ? '+' : '-'} {formatCurrency(mov.valor)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}
export default MovimentacoesList
