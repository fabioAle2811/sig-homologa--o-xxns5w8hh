import React from 'react'
import { Check, X, ShieldAlert, Store, Calendar, FileText, User, CreditCard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { MovimentacaoCaixa } from '@/types/caixa'
import { TIPO_MOVIMENTACAO_LABELS } from '@/types/caixa'

interface ValidacaoListaProps {
  movimentacoes: MovimentacaoCaixa[]
  onAprovarClick: (mov: MovimentacaoCaixa) => void
  onRejeitarClick: (mov: MovimentacaoCaixa) => void
  actionLoadingId: string | null
}

const formatCurrency = (val: number): string => {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(val)
}

const formatDate = (dateStr: string): string => {
  if (!dateStr) return '-'
  const [year, month, day] = dateStr.slice(0, 10).split('-')
  if (!year || !month || !day) return dateStr
  return `${day}/${month}/${year}`
}

export const ValidacaoLista: React.FC<ValidacaoListaProps> = ({
  movimentacoes,
  onAprovarClick,
  onRejeitarClick,
  actionLoadingId,
}) => {
  return (
    <>
      {/* Visualização Desktop (Tabela) */}
      <div className="hidden md:block bg-white rounded-xl border border-[#a7c5c9] shadow-2xs overflow-hidden">
        <Table>
          <TableHeader className="bg-[#f6f1ea]">
            <TableRow>
              <TableHead className="w-[100px] text-xs font-semibold text-[#44403C]">Data</TableHead>
              <TableHead className="min-w-[170px] text-xs font-semibold text-[#44403C]">
                Tipo
              </TableHead>
              <TableHead className="min-w-[200px] text-xs font-semibold text-[#44403C]">
                Descrição
              </TableHead>
              <TableHead className="w-[120px] text-xs font-semibold text-[#44403C] text-right">
                Valor
              </TableHead>
              <TableHead className="w-[110px] text-xs font-semibold text-[#44403C]">
                Filial
              </TableHead>
              <TableHead className="min-w-[150px] text-xs font-semibold text-[#44403C]">
                Plano de Contas
              </TableHead>
              <TableHead className="min-w-[140px] text-xs font-semibold text-[#44403C]">
                Favorecido
              </TableHead>
              <TableHead className="min-w-[140px] text-xs font-semibold text-[#44403C]">
                Conta Pgto
              </TableHead>
              <TableHead className="w-[110px] text-xs font-semibold text-[#44403C]">
                Pedido
              </TableHead>
              <TableHead className="w-[170px] text-xs font-semibold text-[#44403C] text-right">
                Ações
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {movimentacoes.map((mov) => {
              const isPendente = mov.status === 'pendente'
              const isLoadingThis = actionLoadingId === mov.id
              const caixaObj = mov.expand?.caixa as
                | {
                    filial?: string | { id: string; nome: string }
                    expand?: { filial?: { id: string; nome: string } }
                  }
                | undefined
              const filialNome =
                caixaObj?.expand?.filial?.nome ||
                (typeof caixaObj?.filial === 'object' && caixaObj.filial?.nome) ||
                (typeof caixaObj?.filial === 'string' ? caixaObj.filial : '') ||
                '-'
              const planoContaNome = mov.expand?.plano_conta?.nome || '-'
              const fornecedorNome = mov.expand?.fornecedor?.nome || '-'
              const contaPgtoNome = mov.expand?.conta_pagamento?.nome || '-'
              const tipoLabel = TIPO_MOVIMENTACAO_LABELS[mov.tipo] || mov.tipo

              return (
                <TableRow
                  key={mov.id}
                  className="hover:bg-[#f6f1ea] transition-colors border-b border-[#a7c5c9]"
                >
                  <TableCell className="text-xs font-medium text-[#6a1228] whitespace-nowrap">
                    {formatDate(mov.data)}
                  </TableCell>
                  <TableCell className="text-xs text-[#6a1228]">
                    <span className="font-medium">{tipoLabel}</span>
                  </TableCell>
                  <TableCell
                    className="text-xs text-[#2e6073] max-w-[240px] truncate"
                    title={mov.descricao}
                  >
                    {mov.descricao}
                  </TableCell>
                  <TableCell className="text-xs font-bold text-[#6a1228] text-right whitespace-nowrap">
                    {formatCurrency(mov.valor)}
                  </TableCell>
                  <TableCell className="text-xs text-[#2e6073] whitespace-nowrap">
                    <Badge variant="outline" className="text-[11px] font-normal border-[#a7c5c9]">
                      {filialNome}
                    </Badge>
                  </TableCell>
                  <TableCell
                    className="text-xs text-[#2e6073] max-w-[160px] truncate"
                    title={planoContaNome}
                  >
                    {planoContaNome}
                  </TableCell>
                  <TableCell
                    className="text-xs text-[#2e6073] max-w-[150px] truncate"
                    title={fornecedorNome}
                  >
                    {fornecedorNome}
                  </TableCell>
                  <TableCell
                    className="text-xs text-[#2e6073] max-w-[150px] truncate"
                    title={contaPgtoNome}
                  >
                    {contaPgtoNome}
                  </TableCell>
                  <TableCell className="text-xs text-[#2e6073] whitespace-nowrap">
                    {mov.codigo_pedido ? (
                      <span className="font-mono text-[11px] bg-[#f6f1ea] px-1.5 py-0.5 rounded border border-[#a7c5c9]">
                        {mov.codigo_pedido}
                      </span>
                    ) : (
                      <span className="text-[#a7c5c9]">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {isPendente ? (
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => onAprovarClick(mov)}
                          disabled={isLoadingThis || Boolean(actionLoadingId)}
                          className="h-8 px-2.5 text-xs bg-[#059669] hover:bg-[#047857] text-white focus-visible:ring-2 focus-visible:ring-[#059669]"
                        >
                          <Check className="w-3.5 h-3.5 mr-1" />
                          Aprovar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onRejeitarClick(mov)}
                          disabled={isLoadingThis || Boolean(actionLoadingId)}
                          className="h-8 px-2.5 text-xs text-[#DC2626] border-[#DC2626]/30 hover:bg-[#FEF2F2] hover:text-[#B91C1C] focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                        >
                          <X className="w-3.5 h-3.5 mr-1" />
                          Rejeitar
                        </Button>
                      </div>
                    ) : (
                      <Badge
                        variant="secondary"
                        className={
                          mov.status === 'aprovado'
                            ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0]'
                            : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                        }
                      >
                        {mov.status === 'aprovado' ? 'Aprovado' : 'Rejeitado'}
                      </Badge>
                    )}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>

      {/* Visualização Mobile (Cards) */}
      <div className="md:hidden space-y-3">
        {movimentacoes.map((mov) => {
          const isPendente = mov.status === 'pendente'
          const isLoadingThis = actionLoadingId === mov.id
          const caixaObj = mov.expand?.caixa as
            | {
                filial?: string | { id: string; nome: string }
                expand?: { filial?: { id: string; nome: string } }
              }
            | undefined
          const filialNome =
            caixaObj?.expand?.filial?.nome ||
            (typeof caixaObj?.filial === 'object' && caixaObj.filial?.nome) ||
            (typeof caixaObj?.filial === 'string' ? caixaObj.filial : '') ||
            '-'
          const planoContaNome = mov.expand?.plano_conta?.nome
          const fornecedorNome = mov.expand?.fornecedor?.nome
          const contaPgtoNome = mov.expand?.conta_pagamento?.nome
          const tipoLabel = TIPO_MOVIMENTACAO_LABELS[mov.tipo] || mov.tipo

          return (
            <div
              key={mov.id}
              className="bg-white rounded-xl border border-[#a7c5c9] p-4 shadow-2xs space-y-3"
            >
              {/* Header do Card */}
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2e6073]">
                    {tipoLabel}
                  </span>
                  <div className="text-base font-bold text-[#6a1228]">
                    {formatCurrency(mov.valor)}
                  </div>
                </div>

                {isPendente ? (
                  <Badge
                    variant="outline"
                    className="bg-primary/10 text-primary border-primary/30 text-[11px]"
                  >
                    Pendente
                  </Badge>
                ) : (
                  <Badge
                    variant="secondary"
                    className={
                      mov.status === 'aprovado'
                        ? 'bg-[#ECFDF5] text-[#059669] border border-[#A7F3D0] text-[11px]'
                        : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA] text-[11px]'
                    }
                  >
                    {mov.status === 'aprovado' ? 'Aprovado' : 'Rejeitado'}
                  </Badge>
                )}
              </div>

              {/* Descrição */}
              <p className="text-xs text-[#2e6073] font-medium leading-relaxed">{mov.descricao}</p>

              {/* Informações detalhadas */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#a7c5c9] text-xs text-[#2e6073]">
                <div className="flex items-center gap-1.5 truncate">
                  <Calendar className="w-3.5 h-3.5 shrink-0 text-[#2e6073]" />
                  <span>{formatDate(mov.data)}</span>
                </div>

                <div className="flex items-center gap-1.5 truncate">
                  <Store className="w-3.5 h-3.5 shrink-0 text-[#2e6073]" />
                  <span className="truncate">{filialNome}</span>
                </div>

                {planoContaNome && (
                  <div className="col-span-2 flex items-center gap-1.5 truncate">
                    <FileText className="w-3.5 h-3.5 shrink-0 text-[#2e6073]" />
                    <span className="truncate font-medium text-[#6a1228]">{planoContaNome}</span>
                  </div>
                )}

                {fornecedorNome && (
                  <div className="col-span-2 flex items-center gap-1.5 truncate">
                    <User className="w-3.5 h-3.5 shrink-0 text-[#2e6073]" />
                    <span className="truncate">Favorecido: {fornecedorNome}</span>
                  </div>
                )}

                {contaPgtoNome && (
                  <div className="col-span-2 flex items-center gap-1.5 truncate">
                    <CreditCard className="w-3.5 h-3.5 shrink-0 text-[#2e6073]" />
                    <span className="truncate">Pgto: {contaPgtoNome}</span>
                  </div>
                )}

                {mov.codigo_pedido && (
                  <div className="col-span-2 flex items-center gap-1.5 text-[11px]">
                    <span className="text-[#2e6073]">Pedido:</span>
                    <span className="font-mono bg-[#f6f1ea] px-1.5 py-0.5 rounded border border-[#a7c5c9]">
                      {mov.codigo_pedido}
                    </span>
                  </div>
                )}

                {mov.motivo_rejeicao && (
                  <div className="col-span-2 p-2 bg-[#FEF2F2] rounded text-[11px] text-[#B91C1C] flex items-start gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>Motivo da rejeição: {mov.motivo_rejeicao}</span>
                  </div>
                )}
              </div>

              {/* Botões de Ação no Mobile (com alvo mínimo 44px) */}
              {isPendente && (
                <div className="pt-2 flex items-center gap-2">
                  <Button
                    type="button"
                    onClick={() => onAprovarClick(mov)}
                    disabled={isLoadingThis || Boolean(actionLoadingId)}
                    className="flex-1 min-h-[44px] bg-[#059669] hover:bg-[#047857] text-white text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#059669]"
                  >
                    <Check className="w-4 h-4 mr-1.5" />
                    Aprovar
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => onRejeitarClick(mov)}
                    disabled={isLoadingThis || Boolean(actionLoadingId)}
                    className="flex-1 min-h-[44px] text-[#DC2626] border-[#DC2626]/40 hover:bg-[#FEF2F2] hover:text-[#B91C1C] text-xs font-semibold focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                  >
                    <X className="w-4 h-4 mr-1.5" />
                    Rejeitar
                  </Button>
                </div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
