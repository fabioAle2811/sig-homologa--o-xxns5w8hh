import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react'
import {
  Loader2,
  Save,
  AlertTriangle,
  FileText,
  Calendar,
  Building2,
  Hash,
  DollarSign,
} from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import type { Lancamento } from '@/types/lancamentos'
import { updateLancamento, getCachedPlanoContas } from '@/services/lancamentos'
import { fetchContasPagamento } from '@/services/contas-pagamento'
import { fetchFiliais } from '@/services/filiais'
import { fetchFornecedores } from '@/services/fornecedores'
import { buildPlanoContaCaminho } from '@/services/compromissos'
import {
  SimpleCombobox,
  filterContasPagamento,
  extractRelationId,
  type ComboboxOption,
  type RawContaPagamentoItem,
  type RawFilialItem,
} from '@/components/LancamentoLote'
import { calculateCreditCardVencimento } from '@/lib/cartao-vencimento'
import { fetchFormasPgto } from '@/services/formas-pgto'
import type { FormaPgto } from '@/types/cadastros'
import type { PlanoContaItem } from '@/types/compromissos'

export interface NfeCorrecaoModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  lancamento: Lancamento | null
  onSuccess?: (updated: Lancamento) => void
}

interface FormState {
  id: string
  descricao: string
  conta: string
  conta_pagamento: string
  vencimento: string
  favorecido_id: string
  favorecido_nome: string
  // Resumo somente leitura
  documento: string
  data: string
  valor: number
  filial: string
  chave_acesso: string
}

function formatCurrencyBR(val: number): string {
  return (val || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  })
}

function formatDateBR(isoStr?: string | null): string {
  if (!isoStr) return '—'
  const clean = isoStr.slice(0, 10)
  const parts = clean.split('-')
  if (parts.length === 3) {
    return `${parts[2]}/${parts[1]}/${parts[0]}`
  }
  return clean
}

export function NfeCorrecaoModal({
  open,
  onOpenChange,
  lancamento,
  onSuccess,
}: NfeCorrecaoModalProps) {
  const { toast } = useToast()

  // Form local
  const [form, setForm] = useState<FormState | null>(null)
  const [saving, setSaving] = useState(false)

  // Opções de classificação
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [planoContasItems, setPlanoContasItems] = useState<PlanoContaItem[]>([])
  const [planoContasComboboxOptions, setPlanoContasComboboxOptions] = useState<ComboboxOption[]>([])
  const [rawContasPagamento, setRawContasPagamento] = useState<RawContaPagamentoItem[]>([])
  const [rawFiliais, setRawFiliais] = useState<RawFilialItem[]>([])

  // Favorecido (fornecedores) combobox com busca debounced
  const [fornecedoresOptions, setFornecedoresOptions] = useState<ComboboxOption[]>([])
  const defaultFornecedoresRef = useRef<ComboboxOption[]>([])
  const [loadingFavorecidos, setLoadingFavorecidos] = useState(false)

  // Formas de pagamento para fallback de dias_fechamento
  const [formasPgtoList, setFormasPgtoList] = useState<FormaPgto[]>([])

  // Tracking de edição manual do campo vencimento e exibição da dica de cálculo automático
  const [vencimentoEditadoManual, setVencimentoEditadoManual] = useState(false)
  const [showVencimentoCardHint, setShowVencimentoCardHint] = useState(false)

  // Carrega opções de cadastro no mount
  useEffect(() => {
    let isMounted = true
    async function loadOptions() {
      setLoadingOptions(true)
      try {
        const [planos, contasPgto, filiaisList, fornecedoresList, formasList] = await Promise.all([
          getCachedPlanoContas().catch((e) => {
            console.warn('[NfeCorrecaoModal] Erro ao carregar plano de contas:', e)
            return []
          }),
          fetchContasPagamento().catch((e) => {
            console.warn('[NfeCorrecaoModal] Erro ao carregar contas de pagamento:', e)
            return []
          }),
          fetchFiliais().catch((e) => {
            console.warn('[NfeCorrecaoModal] Erro ao carregar filiais:', e)
            return []
          }),
          fetchFornecedores().catch((e) => {
            console.warn('[NfeCorrecaoModal] Erro ao carregar fornecedores:', e)
            return []
          }),
          fetchFormasPgto().catch((e) => {
            console.warn('[NfeCorrecaoModal] Erro ao carregar formas de pagamento:', e)
            return []
          }),
        ])
        if (formasList) {
          setFormasPgtoList(formasList)
        }

        if (!isMounted) return

        const itens: PlanoContaItem[] = (planos || []).map((r: any) => ({
          id: r.id,
          codigo: typeof r.codigo === 'number' ? r.codigo : Number(r.codigo || 0),
          nome: typeof r.nome === 'string' ? r.nome : '',
          nivel: typeof r.nivel === 'number' ? r.nivel : Number(r.nivel || 1),
          tipo: typeof r.tipo === 'string' ? r.tipo : '',
          natureza: typeof r.natureza === 'string' ? r.natureza : '',
          grupo: typeof r.grupo === 'string' ? r.grupo : '',
          conta_pai: typeof r.conta_pai === 'string' && r.conta_pai ? r.conta_pai : null,
          conta_pai_codigo:
            typeof r.conta_pai_codigo === 'number'
              ? r.conta_pai_codigo
              : r.conta_pai_codigo
                ? Number(r.conta_pai_codigo)
                : null,
          conta_pai_nome:
            typeof r.conta_pai_nome === 'string' && r.conta_pai_nome ? r.conta_pai_nome : null,
          ativo: r.ativo !== false,
          habilita_compromissos: Boolean(r.habilita_compromissos),
          origem_tipo: typeof r.origem_tipo === 'string' ? r.origem_tipo : null,
          origem_id: typeof r.origem_id === 'string' ? r.origem_id : null,
        }))
        setPlanoContasItems(itens)

        // REGRA DE FOLHA (LEAF RULE):
        // Uma conta é totalizadora quando possui FILHOS ATIVOS no cadastro (parentIdsComFilhosAtivos).
        // Contas totalizadoras NÃO podem receber lançamentos.
        // Contas sem filhos ativos (folhas) PODEM receber valores.
        const parentIdsComFilhosAtivos = new Set<string>()
        for (const item of itens) {
          if (item.ativo) {
            const pId = extractRelationId(item.conta_pai)
            if (pId) {
              parentIdsComFilhosAtivos.add(pId)
            }
          }
        }

        const opts: ComboboxOption[] = itens
          .filter((item) => {
            const isAtivo = Boolean(item.ativo)
            const isTotalizadora = parentIdsComFilhosAtivos.has(item.id)
            return isAtivo && !isTotalizadora
          })
          .map((item) => {
            const itemNome = String(item.nome || '').trim()
            const itemCodigo =
              typeof item.codigo === 'number' ? item.codigo : Number(item.codigo || 0)
            const caminho = buildPlanoContaCaminho(itens, item.id)
            return {
              value: item.id,
              label: itemNome,
              sublabel: caminho || itemNome,
              searchText: `${itemCodigo} ${itemNome}`.trim(),
              badge: itemCodigo > 0 ? String(itemCodigo) : undefined,
            }
          })
          .filter((o) => Boolean(o.value && o.label))

        opts.sort((a, b) => (a.sublabel || a.label).localeCompare(b.sublabel || b.label, 'pt-BR'))
        setPlanoContasComboboxOptions(opts)

        // Contas de pagamento mapeadas
        const rawCpList: RawContaPagamentoItem[] = (contasPgto || [])
          .filter((cp: any) => cp.ativo !== false)
          .map((cp: any) => ({
            id: cp.id,
            nome: cp.nome || '',
            tipo: cp.tipo || '',
            dia_vencimento: cp.dia_vencimento,
            dia_fechamento: cp.dia_fechamento,
            filiais: Array.isArray(cp.filiais)
              ? cp.filiais.map((f: unknown) => extractRelationId(f)).filter(Boolean)
              : cp.filial
                ? [extractRelationId(cp.filial)].filter(Boolean)
                : [],
          }))
        setRawContasPagamento(rawCpList)

        // Filiais mapeadas
        const rawFilList: RawFilialItem[] = (filiaisList || []).map((f: any) => ({
          id: f.id,
          nome: f.nome || '',
          conta_padrao: extractRelationId(f.conta_padrao) || undefined,
        }))
        setRawFiliais(rawFilList)

        // Fornecedores para Favorecido
        const fOpts: ComboboxOption[] = (fornecedoresList || [])
          .filter((f: any) => f.ativo !== false)
          .map((f: any) => {
            const nome = String(f.nome || '').trim()
            const cnpj = String(f.cnpj || '').trim()
            return {
              value: f.id,
              label: nome,
              sublabel: cnpj || undefined,
              searchText: `${nome} ${cnpj}`.trim(),
            }
          })
          .filter((o) => Boolean(o.value && o.label))
        defaultFornecedoresRef.current = fOpts
        setFornecedoresOptions(fOpts)
      } catch (err) {
        console.warn('[NfeCorrecaoModal] Erro ao carregar opções:', err)
      } finally {
        if (isMounted) setLoadingOptions(false)
      }
    }

    if (open) {
      loadOptions()
    }
    return () => {
      isMounted = false
    }
  }, [open])

  // CRITICAL BUG FIX: preenchimento correto quando o modal abre:
  // - Numero da Nota lê documento (ex: "38446")
  // - Data de Emissao lê data aplicando slice(0, 10) (ex: "2026-09-08 00:00:00.000Z" -> "2026-09-08")
  // - Vencimento lê vencimento aplicando slice(0, 10)
  useEffect(() => {
    if (!lancamento || !open) {
      setForm(null)
      setVencimentoEditadoManual(false)
      setShowVencimentoCardHint(false)
      return
    }

    setVencimentoEditadoManual(false)
    setShowVencimentoCardHint(false)

    const rawFavorecidoId =
      typeof lancamento.favorecido === 'string'
        ? lancamento.favorecido
        : (lancamento.favorecido as any)?.id || ''

    const rawFavorecidoNome =
      lancamento.favorecido_nome ||
      (lancamento.expand as any)?.favorecido?.nome ||
      (lancamento.expand as any)?.favorecido?.razao_social ||
      (typeof lancamento.favorecido === 'string' && lancamento.favorecido.length !== 15
        ? lancamento.favorecido
        : '')

    const rawConta =
      typeof lancamento.conta === 'string' ? lancamento.conta : (lancamento.conta as any)?.id || ''

    const rawContaPagamento =
      typeof lancamento.conta_pagamento === 'string'
        ? lancamento.conta_pagamento
        : (lancamento.conta_pagamento as any)?.id || ''

    const safeData = lancamento.data ? String(lancamento.data).slice(0, 10) : ''
    const safeVencimento = lancamento.vencimento ? String(lancamento.vencimento).slice(0, 10) : ''
    const safeDocumento = lancamento.documento ? String(lancamento.documento) : ''
    const safeChave = (lancamento as any).chave_acesso || ''

    setForm({
      id: lancamento.id,
      descricao: lancamento.descricao || '',
      conta: rawConta,
      conta_pagamento: rawContaPagamento,
      vencimento: safeVencimento,
      favorecido_id: rawFavorecidoId,
      favorecido_nome: rawFavorecidoNome,
      documento: safeDocumento,
      data: safeData,
      valor:
        typeof lancamento.valor === 'number' ? lancamento.valor : Number(lancamento.valor || 0),
      filial: lancamento.filial || 'Santo Disco',
      chave_acesso: safeChave,
    })
  }, [lancamento, open])

  // Busca debounced para fornecedores no combobox de Favorecido
  const handleFavorecidoSearch = useCallback(async (searchTerm: string) => {
    const term = searchTerm.trim()
    if (!term) {
      if (defaultFornecedoresRef.current.length > 0) {
        setFornecedoresOptions(defaultFornecedoresRef.current)
      }
      return
    }

    setLoadingFavorecidos(true)
    try {
      const escaped = term.replace(/"/g, '\\"')
      const filter = `ativo = true && (nome ~ "${escaped}" || cnpj ~ "${escaped}")`

      const res = await pb.collection('fornecedores').getList(1, 50, {
        filter,
        sort: 'nome',
        fields: 'id,nome,cnpj',
        requestKey: null,
      })

      const opts: ComboboxOption[] = (Array.isArray(res.items) ? res.items : [])
        .map((r: any) => {
          const nome = String(r?.nome || '').trim()
          const cnpj = String(r?.cnpj || '').trim()
          return {
            value: r.id,
            label: nome,
            sublabel: cnpj || undefined,
            searchText: `${nome} ${cnpj}`.trim(),
          }
        })
        .filter((o) => Boolean(o.value && o.label))

      setFornecedoresOptions(opts)
    } catch (err) {
      console.warn('[NfeCorrecaoModal] Erro ao buscar fornecedores:', err)
    } finally {
      setLoadingFavorecidos(false)
    }
  }, [])

  const handleFavorecidoResetSearch = useCallback(() => {
    if (defaultFornecedoresRef.current.length > 0) {
      setFornecedoresOptions(defaultFornecedoresRef.current)
    }
  }, [])

  // Opções de Conta no modal: leaf rule + forced first option caso a conta atual (ex: 9999 transitória) não esteja na lista de folhas
  const modalPlanoContasOptions = useMemo(() => {
    const base = [...planoContasComboboxOptions]
    const currentContaId = form?.conta?.trim()
    if (!currentContaId) return base

    const exists = base.some((o) => o.value === currentContaId)
    if (exists) return base

    const itemMatch = planoContasItems.find((p) => p.id === currentContaId)
    const label = itemMatch ? itemMatch.nome : 'Conta Selecionada'
    const caminho = itemMatch ? buildPlanoContaCaminho(planoContasItems, currentContaId) : label
    const codigo = itemMatch ? String(itemMatch.codigo || '') : ''

    const forcedOption: ComboboxOption = {
      value: currentContaId,
      label,
      sublabel: caminho || label,
      searchText: `${codigo} ${label}`.trim(),
      badge: codigo || undefined,
    }

    return [forcedOption, ...base]
  }, [planoContasComboboxOptions, planoContasItems, form?.conta])

  // Contas de Pagamento filtradas por filial com aviso de mismatch PT-BR
  const { modalContasPagamentoOptions, contaPagamentoMismatch } = useMemo(() => {
    if (!form) {
      return { modalContasPagamentoOptions: [], contaPagamentoMismatch: false }
    }

    const { filteredContas, selectedFilialId } = filterContasPagamento(
      rawContasPagamento,
      form.filial,
      rawFiliais,
      '',
      [],
    )

    const opts: ComboboxOption[] = filteredContas
      .filter((r) => r && r.id)
      .map((r) => ({
        value: String(r.id),
        label: String(r.nome || '').trim(),
        sublabel: r.tipo ? String(r.tipo).trim() : undefined,
        searchText: `${r.nome || ''} ${r.tipo || ''}`.trim(),
      }))
      .filter((o) => Boolean(o.value && o.label))

    const currentCpId = form.conta_pagamento?.trim()
    let mismatch = false

    if (currentCpId) {
      const existsInFiltered = opts.some((o) => o.value === currentCpId)
      const rawMatch = rawContasPagamento.find((c) => c.id === currentCpId)
      const belongsToFilial =
        !selectedFilialId ||
        (rawMatch && Array.isArray(rawMatch.filiais) && rawMatch.filiais.includes(selectedFilialId))

      if (!belongsToFilial) {
        mismatch = true
      }

      if (!existsInFiltered && rawMatch) {
        opts.unshift({
          value: rawMatch.id,
          label: rawMatch.nome,
          sublabel: rawMatch.tipo || undefined,
          searchText: `${rawMatch.nome} ${rawMatch.tipo || ''}`.trim(),
        })
      }
    }

    return {
      modalContasPagamentoOptions: opts,
      contaPagamentoMismatch: mismatch,
    }
  }, [form?.filial, form?.conta_pagamento, rawContasPagamento, rawFiliais])

  // Recalcula vencimento quando a conta de pagamento muda para uma conta 'Cartao Credito' com dia_vencimento > 0
  const handleContaPagamentoChange = useCallback(
    (newContaId: string) => {
      setForm((prev) => {
        if (!prev) return null
        const updated = { ...prev, conta_pagamento: newContaId }

        const matchedConta = rawContasPagamento.find((c) => c.id === newContaId)
        const diaVencNum = Number(matchedConta?.dia_vencimento) || 0
        const isCartaoCredito = matchedConta?.tipo === 'Cartao Credito' && diaVencNum > 0

        if (isCartaoCredito && !vencimentoEditadoManual) {
          // Fallback de dia_fechamento: conta.dia_fechamento ?? matchedForma.dias_fechamento ?? 0
          const matchedForma = formasPgtoList.find(
            (f) =>
              Array.isArray(f.contas_compativeis) &&
              f.contas_compativeis.some(
                (cid) => cid === newContaId || (cid as any)?.id === newContaId,
              ),
          )
          const fallbackFechamento =
            matchedConta?.dia_fechamento ?? matchedForma?.dias_fechamento ?? 0
          const diaFechNum = Number(fallbackFechamento) || 0

          // Usar data_competencia do registro ou safeData do form
          const dataCompetencia = (lancamento as any)?.data_competencia || prev.data || ''

          const calc = calculateCreditCardVencimento(dataCompetencia, diaVencNum, diaFechNum)
          if (calc && calc.iso) {
            updated.vencimento = calc.iso
            setShowVencimentoCardHint(true)
            setVencimentoEditadoManual(false)
          }
        }

        return updated
      })
    },
    [rawContasPagamento, formasPgtoList, lancamento, vencimentoEditadoManual],
  )

  // Opções de Favorecido com opção forçada se o id atual não estiver nas opções carregadas
  const modalFavorecidosOptions = useMemo(() => {
    const base = [...fornecedoresOptions]
    const currentFavId = form?.favorecido_id?.trim()
    const currentFavNome = form?.favorecido_nome?.trim()

    if (currentFavId && !base.some((o) => o.value === currentFavId)) {
      base.unshift({
        value: currentFavId,
        label: currentFavNome || 'Fornecedor Atual',
        searchText: (currentFavNome || '').trim(),
      })
    }

    return base
  }, [fornecedoresOptions, form?.favorecido_id, form?.favorecido_nome])

  // Salvar alterações: atualiza descricao, conta, conta_pagamento, vencimento, favorecido
  // Se lancamento já estava validado, preserva validado: true e aguardando_aprovacao: false.
  // Resolve sku pelo espelho N4 (origem_tipo === 'insumo' && origem_id) e preserva tipo_mov.
  const handleSave = async () => {
    if (!form) return
    if (!form.conta) {
      toast({
        variant: 'destructive',
        title: 'Conta obrigatória',
        description:
          'Por favor, selecione uma conta do plano de contas para classificar o rascunho.',
      })
      return
    }

    setSaving(true)
    try {
      const isJaValidado = lancamento?.validado === true

      // Resolver o vínculo de sku a partir do espelho da conta selecionada
      const contaSelecionada = planoContasItems.find((p) => p.id === form.conta)
      const skuResolvido =
        contaSelecionada?.origem_tipo === 'insumo' && contaSelecionada.origem_id
          ? contaSelecionada.origem_id
          : undefined

      const payload: Record<string, any> = {
        descricao: form.descricao.trim(),
        conta: form.conta,
        conta_pagamento: form.conta_pagamento || null,
        vencimento: form.vencimento ? `${form.vencimento} 00:00:00.000Z` : null,
        vencimento_editado: vencimentoEditadoManual,
        favorecido: form.favorecido_id || null,
        validado: isJaValidado ? true : (lancamento?.validado ?? false),
        aguardando_aprovacao: isJaValidado ? false : true,
      }

      if (skuResolvido) {
        payload.sku = skuResolvido
      }

      // Preservar tipo_mov: se o lançamento já validado era de XML, manter 'Gera XML'
      if (lancamento?.tipo_mov) {
        payload.tipo_mov = lancamento.tipo_mov
      } else if (isJaValidado) {
        payload.tipo_mov = 'Gera XML'
      }

      const updated = await updateLancamento(form.id, payload)

      toast({
        title: 'Alterações salvas',
        description: 'Os dados de classificação do rascunho foram atualizados com sucesso.',
      })

      onOpenChange(false)
      if (onSuccess) {
        onSuccess(updated)
      }
    } catch (err: any) {
      console.error('[NfeCorrecaoModal] Erro ao salvar:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível salvar as alterações',
        description: 'Por favor, tente novamente.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleSave}
            className="border-white/30 text-white hover:bg-white/10 text-xs min-h-[32px] px-2.5"
          >
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-[#6a1228]">
            Corrigir Lançamento de Importação
          </DialogTitle>
        </DialogHeader>

        {form && (
          <div className="space-y-4 py-1">
            {/* Resumo somente leitura: Número da Nota, Data de Emissão, Valor Total, Filial, Chave de Acesso */}
            <div className="rounded-xl border border-stone-200/90 bg-stone-50/70 p-3.5 space-y-2.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-stone-500 block">
                Resumo da Nota Fiscal (Somente Leitura)
              </span>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="space-y-0.5">
                  <span className="text-[10px] text-stone-500 font-medium block">Nº da Nota</span>
                  <span className="font-mono font-bold text-stone-900 block truncate">
                    {form.documento || 'S/N'}
                  </span>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[10px] text-stone-500 font-medium block">Emissão</span>
                  <span className="font-mono font-medium text-stone-800 block">
                    {formatDateBR(form.data)}
                  </span>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[10px] text-stone-500 font-medium block">Valor Total</span>
                  <span className="font-mono font-bold text-primary block">
                    {formatCurrencyBR(form.valor)}
                  </span>
                </div>

                <div className="space-y-0.5">
                  <span className="text-[10px] text-stone-500 font-medium block">Filial</span>
                  <Badge variant="outline" className="text-[10px] font-semibold">
                    {form.filial || 'Santo Disco'}
                  </Badge>
                </div>
              </div>

              {form.chave_acesso && (
                <div className="pt-1 border-t border-stone-200/60">
                  <span className="text-[10px] text-stone-500 font-medium block">
                    Chave de Acesso
                  </span>
                  <span className="font-mono text-[10px] text-stone-700 break-all select-all block">
                    {form.chave_acesso}
                  </span>
                </div>
              )}
            </div>

            {/* Campos Editáveis */}

            {/* Descrição (texto) */}
            <div className="space-y-1.5">
              <label
                htmlFor="modal-correcao-descricao"
                className="text-xs font-bold text-[#6a1228]"
              >
                Descrição
              </label>
              <Input
                id="modal-correcao-descricao"
                value={form.descricao}
                onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                className="text-xs min-h-[44px]"
                aria-label="Descrição do lançamento"
              />
            </div>

            {/* Conta (Obrigatório, Combobox com leaf rule, sublabel e badge) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="modal-correcao-conta" className="text-xs font-bold text-[#6a1228]">
                  Conta (Plano de Contas) <span className="text-rose-500">*</span>
                </label>
                {loadingOptions && (
                  <span className="text-[11px] text-[#2e6073] flex items-center gap-1">
                    {' '}
                    <Loader2 className="w-3 h-3 animate-spin" /> Carregando contas...
                  </span>
                )}
              </div>
              <SimpleCombobox
                id="modal-correcao-conta"
                value={form.conta || ''}
                onChange={(val) => setForm({ ...form, conta: val })}
                options={modalPlanoContasOptions}
                placeholder="Selecione a conta analítica..."
                loading={loadingOptions}
                loadingMessage="Carregando plano de contas..."
                emptyStateMessage="Nenhuma conta analítica disponível"
                noResultsMessage="Nenhuma conta encontrada"
                ariaLabel="Conta"
                triggerClassName="min-h-[44px] text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              />
            </div>

            {/* Conta de Pagamento (Opcional, filtrada por filial com aviso mismatch PT-BR) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="modal-correcao-conta-pagamento"
                  className="text-xs font-bold text-[#6a1228]"
                >
                  Conta de Pagamento
                </label>
                {contaPagamentoMismatch && (
                  <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200 flex items-center gap-1">
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    Conta não autorizada para esta filial
                  </span>
                )}
              </div>
              <SimpleCombobox
                id="modal-correcao-conta-pagamento"
                value={form.conta_pagamento || ''}
                onChange={handleContaPagamentoChange}
                options={modalContasPagamentoOptions}
                placeholder="Selecione conta de pagamento..."
                loading={loadingOptions}
                loadingMessage="Carregando contas de pagamento..."
                emptyStateMessage={
                  form.filial
                    ? 'Nenhuma conta de pagamento para esta filial'
                    : 'Nenhuma conta de pagamento disponível'
                }
                noResultsMessage="Nenhuma conta encontrada"
                clearable
                ariaLabel="Conta de Pagamento"
                triggerClassName={`min-h-[44px] text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                  contaPagamentoMismatch
                    ? 'border-amber-500 focus:border-amber-600 focus:ring-amber-400 ring-1 ring-amber-400/40 bg-amber-50/20'
                    : ''
                }`}
              />
            </div>

            {/* Vencimento (date) */}
            <div className="space-y-1.5">
              <label
                htmlFor="modal-correcao-vencimento"
                className="text-xs font-bold text-[#6a1228]"
              >
                Data de Vencimento
              </label>
              <Input
                id="modal-correcao-vencimento"
                type="date"
                value={form.vencimento}
                onChange={(e) => {
                  setVencimentoEditadoManual(true)
                  setShowVencimentoCardHint(false)
                  setForm({ ...form, vencimento: e.target.value })
                }}
                className="text-xs min-h-[44px]"
                aria-label="Data de vencimento"
              />
              {showVencimentoCardHint && (
                <p className="text-[11px] text-muted-foreground/45 dark:text-muted-foreground/40 font-medium">
                  Vencimento calculado pelo ciclo do cartão
                </p>
              )}
            </div>

            {/* Favorecido (Combobox debounced sobre fornecedores por nome e CNPJ) */}
            <div className="space-y-1.5">
              <label
                htmlFor="modal-correcao-favorecido"
                className="text-xs font-bold text-[#6a1228]"
              >
                Favorecido (Fornecedor)
              </label>
              <SimpleCombobox
                id="modal-correcao-favorecido"
                value={form.favorecido_id || ''}
                onChange={(val) => {
                  const matched = modalFavorecidosOptions.find((o) => o.value === val)
                  setForm((prev) =>
                    prev
                      ? {
                          ...prev,
                          favorecido_id: val,
                          favorecido_nome: matched ? matched.label : prev.favorecido_nome,
                        }
                      : null,
                  )
                }}
                options={modalFavorecidosOptions}
                placeholder="Selecione ou busque o fornecedor..."
                loading={loadingFavorecidos}
                loadingMessage="Buscando fornecedores..."
                emptyStateMessage="Nenhum fornecedor cadastrado"
                noResultsMessage="Nenhum fornecedor encontrado"
                searchDebounceMs={300}
                onSearchChange={handleFavorecidoSearch}
                onResetSearch={handleFavorecidoResetSearch}
                clearable
                ariaLabel="Favorecido ou Fornecedor"
                triggerClassName="min-h-[44px] text-xs focus-visible:ring-2 focus-visible:ring-[#2563EB]"
              />
            </div>
          </div>
        )}

        <DialogFooter className="pt-2 gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={saving}
            className="text-xs min-h-[44px]"
          >
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleSave}
            disabled={saving || !form}
            className="bg-[#2563EB] hover:bg-[#1D4ED8] text-white font-bold text-xs min-h-[44px] focus-visible:ring-2 focus-visible:ring-[#2563EB]"
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Salvando...
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 mr-1.5" /> Salvar Alterações
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
