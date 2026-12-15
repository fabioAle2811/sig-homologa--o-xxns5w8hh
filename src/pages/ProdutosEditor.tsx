import { useEffect, useState, useCallback, useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Checkbox } from '@/components/ui/checkbox'
import { ChevronDown } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import pb from '@/lib/pocketbase/client'
import { produtosService } from '@/services/produtos'
import { fichaTecnicaService } from '@/services/ficha-tecnica'
import { fetchFiliais } from '@/services/filiais'
import { planoContasService } from '@/services/plano-contas'
import {
  fetchUnidadesMedidaOptions,
  fetchUnidadePadraoByPlanoContaId,
  type UnidadeMedidaOption,
} from '@/services/produtos-service'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import type { Produto, ProdutoOrigem, ProdutoTipo } from '@/types/produtos'
import type { Filial } from '@/types/inventory'
import type { PlanoContasItem } from '@/types/plano-contas'

export default function ProdutosEditor() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const { toast } = useToast()

  const [produto, setProduto] = useState<Produto | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [filiais, setFiliais] = useState<Filial[]>([])
  const [planoContas, setPlanoContas] = useState<PlanoContasItem[]>([])
  const [unidadesMedidaOptions, setUnidadesMedidaOptions] = useState<UnidadeMedidaOption[]>([])
  const [fichaLinhasCount, setFichaLinhasCount] = useState<number | null>(null)

  const [form, setForm] = useState<{
    codigo: string
    tipo: ProdutoTipo
    nome: string
    categoria: string
    preco_venda: string
    custo_compra: string
    origem: ProdutoOrigem
    plano_conta_pai: string
    filial_id: string
    filiais: string[]
    filial_origem_id: string
    descricao: string
    fornecedor: string
    unidade_compra: string
  }>({
    codigo: '',
    tipo: 'Producao',
    nome: '',
    categoria: '',
    preco_venda: '',
    custo_compra: '',
    origem: 'Interno',
    plano_conta_pai: '',
    filial_id: '',
    filiais: [],
    filial_origem_id: '',
    descricao: '',
    fornecedor: '',
    unidade_compra: '',
  })

  // Load auxiliary data and product
  useEffect(() => {
    let isMounted = true

    async function loadData() {
      try {
        setLoading(true)
        const [filiaisList, planoList, unidadesList] = await Promise.all([
          fetchFiliais(),
          planoContasService.listAtivos(),
          fetchUnidadesMedidaOptions(),
        ])

        if (!isMounted) return
        setFiliais(filiaisList)
        setPlanoContas(planoList.filter((p) => p.nivel === 3))
        setUnidadesMedidaOptions(unidadesList)

        if (id && id !== 'new') {
          const record = await pb.collection('produtos').getOne<Produto>(id, {
            expand: 'filial_id,filiais,plano_conta_pai,fornecedor,filial_origem_id',
          })
          if (!isMounted) return
          setProduto(record)

          if (record.tipo === 'Producao') {
            try {
              const fichaItens = await fichaTecnicaService.listByProdutoId(id)
              if (isMounted) {
                setFichaLinhasCount(fichaItens.length)
              }
            } catch (errFicha) {
              console.error('Erro ao verificar ficha técnica do produto:', errFicha)
              if (isMounted) {
                setFichaLinhasCount(0)
              }
            }
          } else {
            setFichaLinhasCount(null)
          }

          const loadedFiliais: string[] =
            Array.isArray(record.filiais) && record.filiais.length > 0
              ? record.filiais
              : record.filial_id
                ? [record.filial_id]
                : []

          setForm({
            codigo:
              record.codigo !== null && record.codigo !== undefined ? String(record.codigo) : '',
            tipo: record.tipo || 'Producao',
            nome: record.nome || '',
            categoria: record.categoria || '',
            preco_venda:
              record.preco_venda !== null && record.preco_venda !== undefined
                ? String(record.preco_venda).replace('.', ',')
                : '',
            custo_compra:
              record.custo_compra !== null && record.custo_compra !== undefined
                ? String(record.custo_compra).replace('.', ',')
                : '',
            origem: (record.origem as ProdutoOrigem) || 'Interno',
            plano_conta_pai: record.plano_conta_pai || '',
            filial_id: record.filial_id || loadedFiliais[0] || '',
            filiais: loadedFiliais,
            filial_origem_id: record.filial_origem_id || '',
            descricao: record.descricao || '',
            fornecedor: record.fornecedor || '',
            unidade_compra: record.unidade_compra || '',
          })
        }
      } catch (err) {
        console.error('Erro ao carregar dados do produto:', err)
        toast({
          title: 'Erro ao carregar dados',
          description: 'Não foi possível carregar as informações do produto.',
          variant: 'destructive',
        })
      } finally {
        if (isMounted) setLoading(false)
      }
    }

    loadData()
    return () => {
      isMounted = false
    }
  }, [id, toast])

  const handleCancel = useCallback(() => {
    navigate('/produtos')
  }, [navigate])

  const handleSave = async () => {
    if (!form.nome.trim()) {
      toast({
        title: 'Nome obrigatório',
        description: 'Por favor, informe o nome do produto.',
        variant: 'destructive',
      })
      return
    }

    if (form.filiais.length === 0 && !form.filial_id) {
      toast({
        title: 'Filial obrigatória',
        description: 'Selecione pelo menos uma filial.',
        variant: 'destructive',
      })
      return
    }

    const rawPrecoVenda = form.preco_venda ? form.preco_venda.replace(',', '.') : ''
    const precoVendaNum = rawPrecoVenda ? Number(rawPrecoVenda) : 0
    if (rawPrecoVenda && (isNaN(precoVendaNum) || precoVendaNum < 0)) {
      toast({
        title: 'Preço de venda inválido',
        description: 'O preço de venda não pode ser negativo.',
        variant: 'destructive',
      })
      return
    }

    try {
      setSaving(true)
      const selectedFiliais =
        form.filiais.length > 0 ? form.filiais : form.filial_id ? [form.filial_id] : []
      const primaryFilialId = selectedFiliais[0] || form.filial_id

      const payload: any = {
        nome: form.nome.trim(),
        categoria: form.categoria.trim() || null,
        preco_venda: precoVendaNum,
        descricao: form.descricao.trim() || null,
        origem: form.origem || null,
        filiais: selectedFiliais,
        filial_id: primaryFilialId,
      }

      if (form.tipo === 'Revenda') {
        if (form.custo_compra) {
          const custoNum = Number(form.custo_compra.replace(',', '.'))
          if (!isNaN(custoNum)) {
            payload.custo_compra = custoNum
          }
        }
        if (form.fornecedor) {
          payload.fornecedor = form.fornecedor
        }
        if (form.unidade_compra) {
          payload.unidade_compra = form.unidade_compra.trim() || null
        }
      } else if (form.unidade_compra) {
        payload.unidade_compra = form.unidade_compra.trim() || null
      }

      if (form.origem === 'Transferencia') {
        payload.filial_origem_id = form.filial_origem_id || null
      } else {
        payload.filial_origem_id = null
      }

      if (id && id !== 'new') {
        await produtosService.update(id, payload)
        toast({
          title: 'Produto atualizado com sucesso',
          description: `O produto "${payload.nome}" foi atualizado.`,
        })
      } else {
        payload.codigo = Number(form.codigo)
        payload.tipo = form.tipo
        payload.filial_id = form.filial_id
        payload.plano_conta_pai = form.plano_conta_pai
        payload.ativo = true
        await produtosService.create(payload)
        toast({
          title: 'Produto criado com sucesso',
          description: `O produto "${payload.nome}" foi cadastrado.`,
        })
      }

      navigate('/produtos')
    } catch (err: any) {
      console.error('Erro ao salvar produto:', err)
      const errorMsg = getErrorMessage(err) || 'Não foi possível salvar o produto.'
      toast({
        title: 'Erro ao salvar produto',
        description: errorMsg,
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  const filialNomeMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of filiais) map.set(f.id, f.nome)
    return map
  }, [filiais])

  const planoNomeMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of planoContas) map.set(p.id, `${p.codigo} — ${p.nome}`)
    return map
  }, [planoContas])

  if (loading) {
    return (
      <div className="space-y-6 animate-in fade-in duration-300">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div className="flex flex-col gap-1 min-w-0">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-4 w-48" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="h-10 w-24" />
            <Skeleton className="h-10 w-24" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300 max-w-4xl mx-auto pb-12">
      {/* STYLE 1 — EDITOR LAYOUT */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex flex-col gap-1 min-w-0">
          <h1 className="text-2xl font-semibold text-foreground truncate">
            {produto?.nome || 'Editor de Produto'}
          </h1>
          <p className="text-sm text-muted-foreground">Edicao do cadastro do produto</p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={handleCancel} disabled={saving} className="h-10">
            Cancelar
          </Button>
          <Button variant="default" onClick={handleSave} disabled={saving} className="h-10">
            {saving ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </span>
            ) : (
              'Salvar'
            )}
          </Button>
        </div>
      </div>

      {/* FORM SECTIONS & GROUPING */}
      <div className="space-y-6">
        {/* Seção Dados Principais */}
        <section>
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2 mb-4">
            Dados Principais
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Codigo */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-codigo" className="text-sm font-medium text-foreground">
                Código
              </Label>
              <Input
                id="prod-codigo"
                type="text"
                value={form.codigo ? `#${form.codigo}` : ''}
                readOnly
                disabled
                className="h-11 rounded-md font-mono bg-muted/50 cursor-not-allowed text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            {/* Tipo */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-tipo" className="text-sm font-medium text-foreground">
                Tipo
              </Label>
              <Input
                id="prod-tipo"
                type="text"
                value={form.tipo}
                readOnly
                disabled
                className="h-11 rounded-md bg-muted/50 cursor-not-allowed text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            {/* Nome do Produto */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-nome" className="text-sm font-medium text-foreground">
                Nome do Produto <span className="text-destructive">*</span>
              </Label>
              <Input
                id="prod-nome"
                type="text"
                value={form.nome}
                onChange={(e) => setForm((prev) => ({ ...prev, nome: e.target.value }))}
                placeholder="Ex: Suco de Laranja 300ml"
                disabled={saving}
                className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>

            {/* Categoria */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-categoria" className="text-sm font-medium text-foreground">
                Categoria
              </Label>
              <Input
                id="prod-categoria"
                type="text"
                value={form.categoria}
                onChange={(e) => setForm((prev) => ({ ...prev, categoria: e.target.value }))}
                placeholder="Ex: Bebidas"
                disabled={saving}
                className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>
          </div>
        </section>

        {/* Seção Precos */}
        <section className="mt-6">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2 mb-4">
            Preços
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Preco de Venda */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-preco-venda" className="text-sm font-medium text-foreground">
                Preço de Venda
              </Label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm pointer-events-none">
                  R$
                </span>
                <Input
                  id="prod-preco-venda"
                  type="text"
                  inputMode="decimal"
                  value={form.preco_venda}
                  onChange={(e) => setForm((prev) => ({ ...prev, preco_venda: e.target.value }))}
                  placeholder="0,00"
                  disabled={saving}
                  className="h-11 rounded-md pl-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              </div>
            </div>
            {/* Custo de Compra (visível apenas para Revenda) */}
            {form.tipo === 'Revenda' && (
              <div className="space-y-1.5">
                <Label htmlFor="prod-custo-compra" className="text-sm font-medium text-foreground">
                  Custo médio (4 meses)
                </Label>
                <div className="relative">
                  <Input
                    id="prod-custo-compra"
                    type="text"
                    readOnly
                    tabIndex={-1}
                    value={(() => {
                      const raw = produto?.custo_compra
                      if (
                        raw === null ||
                        raw === undefined ||
                        isNaN(Number(raw)) ||
                        Number(raw) === 0
                      ) {
                        return 'R$ 0,00'
                      }
                      return new Intl.NumberFormat('pt-BR', {
                        style: 'currency',
                        currency: 'BRL',
                      }).format(Number(raw))
                    })()}
                    disabled={saving}
                    className="h-11 rounded-md bg-muted/30 border-dashed cursor-default text-muted-foreground font-medium focus-visible:ring-0 focus-visible:ring-offset-0"
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Calculado automaticamente pelas compras vinculadas — média móvel de 4 meses
                </p>
              </div>
            )}
            {/* Bloco de Custo para Produção: Nota ou Alerta suave */}
            {form.tipo === 'Producao' && (
              <div className="space-y-1.5 flex flex-col justify-end">
                {(!id || id === 'new') && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                    Este produto não possui ficha técnica. O custo ficará zerado até que uma ficha
                    seja criada.
                  </div>
                )}
                {id && id !== 'new' && fichaLinhasCount !== null && fichaLinhasCount > 0 && (
                  <p className="text-xs text-muted-foreground/45">
                    O custo deste produto vem da ficha técnica e é recalculado automaticamente.
                  </p>
                )}
                {id && id !== 'new' && fichaLinhasCount !== null && fichaLinhasCount === 0 && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                    Este produto não possui ficha técnica. O custo ficará zerado até que uma ficha
                    seja criada.
                  </div>
                )}
              </div>
            )}{' '}
          </div>
        </section>

        {/* Seção Classificacao */}
        <section className="mt-6">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2 mb-4">
            Classificação
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Origem */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-origem" className="text-sm font-medium text-foreground">
                Origem
              </Label>
              <Select
                value={form.origem}
                onValueChange={(val: ProdutoOrigem) =>
                  setForm((prev) => ({ ...prev, origem: val }))
                }
                disabled={saving}
              >
                <SelectTrigger
                  id="prod-origem"
                  className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <SelectValue placeholder="Selecione a origem" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Interno">Interno</SelectItem>
                  <SelectItem value="Externo">Externo</SelectItem>
                  <SelectItem value="Transferencia">Transferência</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Filial Origem condicional */}
            {form.origem === 'Transferencia' && (
              <div className="space-y-1.5">
                <Label htmlFor="prod-filial-origem" className="text-sm font-medium text-foreground">
                  Filial de Origem
                </Label>
                <Select
                  value={form.filial_origem_id || undefined}
                  onValueChange={(val) => setForm((prev) => ({ ...prev, filial_origem_id: val }))}
                  disabled={saving}
                >
                  <SelectTrigger
                    id="prod-filial-origem"
                    className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <SelectValue placeholder="Selecione a filial de origem" />
                  </SelectTrigger>
                  <SelectContent>
                    {filiais
                      .filter((f) => f.id !== form.filial_id)
                      .map((f) => (
                        <SelectItem key={f.id} value={f.id}>
                          {f.nome}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Conta Sintética */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-conta-sintetica" className="text-sm font-medium text-foreground">
                Conta Sintética
              </Label>
              {id && id !== 'new' ? (
                <Input
                  id="prod-conta-sintetica"
                  type="text"
                  value={planoNomeMap.get(form.plano_conta_pai) || form.plano_conta_pai || '—'}
                  readOnly
                  disabled
                  className="h-11 rounded-md bg-muted/50 cursor-not-allowed text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
              ) : (
                <Select
                  value={form.plano_conta_pai || undefined}
                  onValueChange={(val) => {
                    setForm((prev) => ({ ...prev, plano_conta_pai: val }))
                    if (val) {
                      fetchUnidadePadraoByPlanoContaId(val)
                        .then((sigla) => {
                          if (sigla) {
                            setForm((prev) => ({ ...prev, unidade_compra: sigla }))
                          }
                        })
                        .catch((err) => {
                          console.error('Erro ao buscar unidade padrão do plano:', err)
                        })
                    }
                  }}
                  disabled={saving}
                >
                  <SelectTrigger
                    id="prod-conta-sintetica"
                    className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    <SelectValue placeholder="Selecione a conta sintética" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {planoContas.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.codigo} — {p.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Unidade de Compra */}
            <div className="space-y-1.5">
              <Label htmlFor="prod-unidade-compra" className="text-sm font-medium text-foreground">
                Unidade de Compra
              </Label>
              <Select
                value={form.unidade_compra || undefined}
                onValueChange={(val) => setForm((prev) => ({ ...prev, unidade_compra: val }))}
                disabled={saving}
              >
                <SelectTrigger
                  id="prod-unidade-compra"
                  className="h-11 rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  <SelectValue placeholder="Selecione a unidade" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {unidadesMedidaOptions.map((u) => (
                    <SelectItem key={u.id} value={u.sigla}>
                      {u.sigla} — {u.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Filiais (Multiselect) */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-foreground">
                Filiais <span className="text-destructive">*</span>
              </Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full justify-between text-sm font-normal rounded-md border border-input bg-background px-3 hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    disabled={saving}
                  >
                    <span className="truncate">
                      {form.filiais.length === 0
                        ? 'Selecione uma ou mais filiais...'
                        : form.filiais.length === 1
                          ? filialNomeMap.get(form.filiais[0]) || '1 filial'
                          : `${form.filiais.length} filiais selecionadas`}
                    </span>
                    <ChevronDown className="w-4 h-4 opacity-50 shrink-0" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  className="w-72 p-2 bg-popover border border-border rounded-lg shadow-lg"
                  align="start"
                >
                  <div className="max-h-56 overflow-y-auto space-y-1">
                    {filiais.length === 0 ? (
                      <p className="text-xs text-muted-foreground p-2">
                        Nenhuma filial encontrada.
                      </p>
                    ) : (
                      filiais.map((f) => {
                        const checked = form.filiais.includes(f.id)
                        return (
                          <label
                            key={f.id}
                            className="flex items-center gap-2 px-2 py-2 rounded hover:bg-muted cursor-pointer min-h-[40px] text-xs text-foreground select-none"
                          >
                            <Checkbox
                              checked={checked}
                              aria-label={f.nome}
                              onCheckedChange={() => {
                                setForm((prev) => {
                                  const next = prev.filiais.includes(f.id)
                                    ? prev.filiais.filter((id) => id !== f.id)
                                    : [...prev.filiais, f.id]
                                  return {
                                    ...prev,
                                    filiais: next,
                                    filial_id: next[0] || '',
                                  }
                                })
                              }}
                            />
                            <span className="truncate">{f.nome}</span>
                          </label>
                        )
                      })
                    )}
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </div>
        </section>

        {/* Seção Descricao */}
        <section className="mt-6">
          <h3 className="text-sm font-semibold text-foreground border-b border-border pb-2 mb-4">
            Descrição
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Descricao textarea full-width (col-span-2) */}
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="prod-descricao" className="text-sm font-medium text-foreground">
                Descrição
              </Label>
              <Textarea
                id="prod-descricao"
                rows={3}
                value={form.descricao}
                onChange={(e) => setForm((prev) => ({ ...prev, descricao: e.target.value }))}
                placeholder="Observações ou descrição detalhada do produto..."
                disabled={saving}
                className="min-h-[80px] rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
