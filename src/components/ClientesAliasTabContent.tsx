import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import pb from '@/lib/pocketbase/client'
import {
  Search,
  Plus,
  RefreshCw,
  Edit2,
  Trash2,
  CheckCircle2,
  AlertCircle,
  GitMerge,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  X,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  ArrowUpDown,
} from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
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
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { useToast } from '@/hooks/use-toast'
import { Users, CheckCircle, Link as LinkIcon, Zap } from 'lucide-react'
import { ClienteCombobox } from '@/components/ClienteCombobox'
import {
  ClienteAliasItem,
  ClientesAliasMetricas,
  listClientesAliases,
  createClienteAlias,
  updateClienteAlias,
  toggleClienteAliasAtivo,
  deleteClienteAlias,
  unificarCliente,
  listClientesCanonicosOptions,
  listCadastrosPonteParaUnificar,
  countCadastrosPonteAtivos,
  getClientesAliasMetricas,
  normalizarNomeCliente,
} from '@/services/clientesAlias'

type SortKey = 'alias' | 'alias_norm' | 'canonico' | 'filial' | 'origem'
type SortDir = 'asc' | 'desc'

interface OptionCanonico {
  id: string
  nome: string
  origem_crm?: string
  observacao?: string
  cnpj?: string
}

interface OptionPonte {
  id: string
  nome: string
  nome_norm: string
  observacao?: string
  ativo: boolean
}

export const ClientesAliasTabContent: React.FC<{ guia?: React.ReactNode }> = ({ guia }) => {
  const { toast } = useToast()

  // Lista de aliases
  const [items, setItems] = useState<ClienteAliasItem[]>([])
  const [totalItems, setTotalItems] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(20)
  const [search, setSearch] = useState('')
  const [filialFilter, setFilialFilter] = useState('Todas')
  const [statusFilter, setStatusFilter] = useState<'Todos' | 'Ativos' | 'Inativos'>('Todos')
  const [origemFilter, setOrigemFilter] = useState('Todas')
  const [loading, setLoading] = useState(false)

  // Ordenação dinâmica (client-side sobre a página já filtrada e carregada)
  const [sortKey, setSortKey] = useState<SortKey | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  // Métricas
  const [metricas, setMetricas] = useState<ClientesAliasMetricas>({
    totalAliases: 0,
    ativos: 0,
    inativos: 0,
    canonicosVinculados: 0,
    resolucoesPonte: 0,
  })
  const [loadingMetricas, setLoadingMetricas] = useState(false)

  // Options para seleção de cliente canônico
  const [canonicos, setCanonicos] = useState<OptionCanonico[]>([])
  const [loadingCanonicos, setLoadingCanonicos] = useState(false)

  // Cadastros da ponte para unificação
  const [cadastrosPonte, setCadastrosPonte] = useState<OptionPonte[]>([])
  const [loadingPonte, setLoadingPonte] = useState(false)
  const [duplicadosAtivosCount, setDuplicadosAtivosCount] = useState(0)

  // Modal Novo / Editar Alias
  const [modalOpen, setModalOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<ClienteAliasItem | null>(null)
  const [formAlias, setFormAlias] = useState('')
  const [formFavorecidoId, setFormFavorecidoId] = useState('')
  const [formFilial, setFormFilial] = useState<string>('Todas')
  const [formAtivo, setFormAtivo] = useState(true)
  const [savingAlias, setSavingAlias] = useState(false)

  // Modal Unificação
  const [unificarOpen, setUnificarOpen] = useState(false)
  const [unificarDuplicadoId, setUnificarDuplicadoId] = useState('')
  const [unificarCanonicoId, setUnificarCanonicoId] = useState('')
  const [unificarFilial, setUnificarFilial] = useState<string>('Todas')
  const [executingUnificacao, setExecutingUnificacao] = useState(false)

  // Modal Exclusão de Alias
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [itemParaExcluir, setItemParaExcluir] = useState<ClienteAliasItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const carregarMetricas = useCallback(async () => {
    try {
      setLoadingMetricas(true)
      const data = await getClientesAliasMetricas()
      setMetricas(data)
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao carregar métricas:', err)
    } finally {
      setLoadingMetricas(false)
    }
  }, [])

  const carregarAliases = useCallback(async () => {
    try {
      setLoading(true)
      const res = await listClientesAliases({
        page,
        perPage,
        search,
        filial: filialFilter,
        status: statusFilter,
        origem: origemFilter,
      })
      setItems(res.items)
      setTotalItems(res.totalItems)
      setTotalPages(res.totalPages)
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao carregar aliases:', err)
      toast({
        title: 'Erro ao carregar de-para',
        description: 'Não foi possível buscar a lista de aliases de clientes.',
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
  }, [page, perPage, search, filialFilter, statusFilter, origemFilter, toast])

  useEffect(() => {
    carregarAliases()
  }, [carregarAliases])

  useEffect(() => {
    carregarMetricas()
  }, [carregarMetricas])

  const carregarCanonicos = useCallback(async (termo = '') => {
    try {
      setLoadingCanonicos(true)
      const list = await listClientesCanonicosOptions(termo)
      setCanonicos(list)
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao carregar canônicos:', err)
    } finally {
      setLoadingCanonicos(false)
    }
  }, [])

  const carregarPonte = useCallback(async (termo?: string) => {
    try {
      setLoadingPonte(true)
      const list = await listCadastrosPonteParaUnificar(termo ?? '')
      setCadastrosPonte(list)
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao carregar ponte:', err)
    } finally {
      setLoadingPonte(false)
    }
  }, [])
  // A busca vai AO SERVIDOR (Fábio, 07/12). Antes o combobox filtrava sobre uma
  // lista fechada de 400 de 7.287 cadastros — e "Nenhum cliente encontrado"
  // aparecia para cadastros que existiam.
  const buscaPonteRef = useRef<number | undefined>(undefined)
  const buscarPonte = useCallback(
    (termo: string) => {
      window.clearTimeout(buscaPonteRef.current)
      buscaPonteRef.current = window.setTimeout(() => {
        void carregarPonte(termo)
      }, 300)
    },
    [carregarPonte],
  )

  useEffect(() => {
    carregarCanonicos()
    carregarPonte()
  }, [carregarCanonicos, carregarPonte])

  const handleOpenCreate = () => {
    setEditingItem(null)
    setFormAlias('')
    setFormFavorecidoId('')
    setFormFilial('Todas')
    setFormAtivo(true)
    setConflitoCadastro(null)
    setModalOpen(true)
  }

  const handleOpenEdit = (item: ClienteAliasItem) => {
    setEditingItem(item)
    setFormAlias(item.alias)
    setFormFavorecidoId(item.favorecido)
    setFormFilial(item.filial || 'Todas')
    setFormAtivo(item.ativo)
    setConflitoCadastro(null)
    setModalOpen(true)
  }

  // DETECÇÃO DE CADASTRO EXISTENTE (Fábio, 23/11/2026) — opção (ii).
  //
  // DEFEITO QUE ISTO FECHA: a aba Alias tem dois modais. O "Novo Alias" só faz
  // `create` em `clientes_alias` — ele NÃO migra lançamentos e NÃO inativa o
  // cadastro absorvido. Quem quer unificar precisa do "Unificar Duplicatas".
  //
  // Caso real (Vinicius Oliveira Ribeiro X): o Fábio digitou a grafia no "Novo
  // Alias", o alias foi criado, e a réplica continuou ativa com os lançamentos
  // nela. A migração nunca aconteceu.
  //
  // O QUE MUDA AQUI: se a grafia digitada corresponde a um cadastro que JÁ
  // EXISTE e é diferente do canônico escolhido, este modal deixa de ser o
  // caminho certo — avisamos e oferecemos abrir o "Unificar Duplicatas" já
  // pré-preenchido. O alias inerte nunca mais é criado por engano.
  const [conflitoCadastro, setConflitoCadastro] = useState<{
    id: string
    nome: string
  } | null>(null)

  const buscarCadastroDaGrafia = useCallback(
    async (texto: string, canId: string): Promise<{ id: string; nome: string } | null> => {
      const norm = normalizarNomeCliente(texto)
      if (!norm || !canId) return null
      try {
        const res = await pb.collection('fornecedores').getList(1, 5, {
          filter: `nome_norm = '${norm.replace(/'/g, "\\'")}' && ativo = true`,
          fields: 'id,nome',
          requestKey: null,
        })
        const outro = res.items.find((r) => String(r.id) !== String(canId))
        if (outro) return { id: String(outro.id), nome: String(outro.nome || '') }

        // fallback: grafia com sufixo ("... (Func)", "... X") — o nome_norm
        // guarda o sufixo, então comparamos o começo do nome normalizado.
        const prefixo = norm.split(' ').slice(0, 2).join(' ')
        if (prefixo.length >= 6) {
          const res2 = await pb.collection('fornecedores').getList(1, 10, {
            filter: `nome ~ '${prefixo.replace(/'/g, "\\'")}' && ativo = true`,
            fields: 'id,nome',
            requestKey: null,
          })
          const cand = res2.items.find(
            (r) =>
              String(r.id) !== String(canId) &&
              normalizarNomeCliente(String(r.nome || '')).indexOf(norm) === 0,
          )
          if (cand) return { id: String(cand.id), nome: String(cand.nome || '') }
        }
      } catch {
        // verificação é cortesia; se falhar, o fluxo antigo segue
      }
      return null
    },
    [],
  )

  const handleSaveAlias = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!formAlias.trim() || !formFavorecidoId) {
      toast({
        title: 'Campos obrigatórios',
        description: 'Preencha a grafia (alias) e selecione o cliente canônico.',
        variant: 'destructive',
      })
      return
    }

    // GUARDA (opção ii): só na CRIAÇÃO. Editando um alias existente, salvar
    // normalmente é o comportamento esperado.
    if (!editingItem) {
      const conflito = await buscarCadastroDaGrafia(formAlias, formFavorecidoId)
      if (conflito) {
        setConflitoCadastro(conflito)
        toast({
          title: 'Esta grafia é de um cadastro existente',
          description: `"${conflito.nome}" já existe. Use "Unificar Duplicatas" para migrar os lançamentos e inativá-lo — um alias sozinho não faz isso.`,
          variant: 'destructive',
        })
        return
      }
    }

    try {
      setSavingAlias(true)
      const filialVal =
        formFilial === 'Todas' ? '' : (formFilial as 'Santo Disco' | 'Spazio' | 'BSide')

      if (editingItem) {
        await updateClienteAlias(editingItem.id, {
          alias: formAlias,
          favorecido: formFavorecidoId,
          filial: filialVal,
          ativo: formAtivo,
        })
        toast({
          title: 'Alias atualizado',
          description: 'A regra de de-para foi atualizada com sucesso.',
        })
      } else {
        await createClienteAlias({
          alias: formAlias,
          favorecido: formFavorecidoId,
          filial: filialVal,
          origem: 'manual',
          ativo: formAtivo,
        })
        toast({
          title: 'Alias criado',
          description: 'Nova regra de de-para registrada com sucesso.',
        })
      }
      setModalOpen(false)
      carregarAliases()
      carregarMetricas()
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao salvar:', err)
      toast({
        title: 'Erro ao salvar alias',
        description: 'Verifique se esta grafia já não está cadastrada para o mesmo cliente.',
        variant: 'destructive',
      })
    } finally {
      setSavingAlias(false)
    }
  }

  const handleToggleAtivo = async (item: ClienteAliasItem, nextState: boolean) => {
    try {
      await toggleClienteAliasAtivo(item.id, nextState)
      setItems((prev) => prev.map((it) => (it.id === item.id ? { ...it, ativo: nextState } : it)))
      carregarMetricas()
      toast({
        title: nextState ? 'Alias ativado' : 'Alias desativado',
        description: `O de-para "${item.alias}" foi ${nextState ? 'ativado' : 'desativado'}.`,
      })
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao alternar status:', err)
      toast({
        title: 'Erro ao alterar status',
        description: 'Não foi possível alterar a ativação do alias.',
        variant: 'destructive',
      })
    }
  }

  const handleDeleteClick = (item: ClienteAliasItem) => {
    setItemParaExcluir(item)
    setDeleteConfirmOpen(true)
  }

  const handleConfirmDelete = async () => {
    if (!itemParaExcluir) return
    try {
      setDeleting(true)
      await deleteClienteAlias(itemParaExcluir.id)
      toast({
        title: 'Alias excluído',
        description: `O alias "${itemParaExcluir.alias}" foi removido do de-para.`,
      })
      setDeleteConfirmOpen(false)
      setItemParaExcluir(null)
      carregarAliases()
      carregarMetricas()
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao excluir:', err)
      toast({
        title: 'Erro ao excluir',
        description: 'Não foi possível excluir o alias.',
        variant: 'destructive',
      })
    } finally {
      setDeleting(false)
    }
  }

  const handleOpenUnificar = () => {
    setUnificarDuplicadoId('')
    setUnificarCanonicoId('')
    setUnificarFilial('Todas')
    setUnificarOpen(true)
  }

  const handleConfirmUnificar = async () => {
    if (!unificarDuplicadoId || !unificarCanonicoId) {
      toast({
        title: 'Selecione os clientes',
        description: 'Informe tanto o cadastro duplicado quanto o canônico.',
        variant: 'destructive',
      })
      return
    }

    if (unificarDuplicadoId === unificarCanonicoId) {
      toast({
        title: 'Cadastros idênticos',
        description: 'O duplicado e o canônico não podem ser o mesmo registro.',
        variant: 'destructive',
      })
      return
    }

    try {
      setExecutingUnificacao(true)
      const filialVal = unificarFilial === 'Todas' ? undefined : unificarFilial
      const res = await unificarCliente({
        duplicado_id: unificarDuplicadoId,
        canonico_id: unificarCanonicoId,
        filial: filialVal,
      })

      toast({
        title: 'Unificação concluída com sucesso!',
        description: `${res.lancamentos_remapeados} lançamento(s) remapeados para "${res.canonico_nome}". Alias criado e duplicado desativado.`,
      })

      setUnificarOpen(false)
      carregarAliases()
      carregarPonte()
      carregarCanonicos()
      carregarMetricas()
    } catch (err) {
      console.error('[ClientesAliasTab] Erro ao unificar:', err)
      toast({
        title: 'Erro na unificação',
        description: 'Ocorreu uma falha ao unificar os cadastros. Tente novamente.',
        variant: 'destructive',
      })
    } finally {
      setExecutingUnificacao(false)
    }
  }

  const selectedDuplicadoObj = useMemo(
    () => cadastrosPonte.find((p) => p.id === unificarDuplicadoId),
    [cadastrosPonte, unificarDuplicadoId],
  )

  const selectedCanonicoObj = useMemo(
    () => canonicos.find((c) => c.id === unificarCanonicoId),
    [canonicos, unificarCanonicoId],
  )

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(sortDir === 'asc' ? 'desc' : 'asc')
    } else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const sortedItems = useMemo(() => {
    if (!sortKey) return items
    const dirFactor = sortDir === 'asc' ? 1 : -1
    const valorDe = (item: ClienteAliasItem): string => {
      switch (sortKey) {
        case 'alias':
          return item.alias ?? ''
        case 'alias_norm':
          return item.alias_norm ?? ''
        case 'canonico':
          return item.expand?.favorecido?.nome ?? ''
        case 'filial':
          return item.filial || 'Todas'
        case 'origem':
          return item.origem || 'manual'
      }
    }
    return [...items].sort((a, b) => {
      const cmp = valorDe(a).localeCompare(valorDe(b), 'pt-BR', { sensitivity: 'base' })
      if (cmp !== 0) return cmp * dirFactor
      // Desempate estável pela grafia do alias
      return (a.alias ?? '').localeCompare(b.alias ?? '', 'pt-BR', { sensitivity: 'base' })
    })
  }, [items, sortKey, sortDir])

  const renderSortHeader = (key: SortKey, label: string) => {
    const isActive = sortKey === key
    return (
      <th
        className="px-4 py-3"
        aria-sort={isActive ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button
          type="button"
          onClick={() => toggleSort(key)}
          aria-label={`Ordenar por ${label}`}
          /* SEM cor propria: o thead e tinta e quem manda na cor e o
             `text-background` do <tr>. Antes o inativo saia `text-muted-foreground`
             (cinza 93,100,110) e o ativo `text-foreground` (tinta) — os dois
             ESCUROS sobre tinta, ilegiveis (queixa do Fabio, 21/11). A diferenca
             entre ativo e inativo passa a ser PESO, nao cor. O hover tambem
             herdava `text-foreground` (tinta sobre tinta); agora e por opacidade. */
          className={`inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider select-none cursor-pointer transition-opacity rounded-sm px-1 py-1 -mx-1 hover:opacity-100 ${
            isActive ? 'opacity-100' : 'opacity-80'
          }`}
        >
          {label}
          {isActive ? (
            sortDir === 'asc' ? (
              <ArrowUp className="w-3 h-3 shrink-0" />
            ) : (
              <ArrowDown className="w-3 h-3 shrink-0" />
            )
          ) : (
            <ArrowUpDown className="w-3 h-3 shrink-0 opacity-40" />
          )}
        </button>
      </th>
    )
  }

  return (
    <div className="space-y-6">
      {/* Resumo e Ações Topo */}
      {/* CABEÇALHO SÓ COM TÍTULO (Fábio, 21/11). O bloco de ações
          ("Unificar Duplicatas" + "Novo Alias") foi marcado com X e seta para
          baixo no print: ele saiu daqui e desceu para a linha dos filtros, onde
          as ações convivem com os controles que operam a mesma lista. */}
      <div className="bg-muted/40 p-4 rounded-xl border border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-foreground">
              De-Para de Clientes (Aliases de Vendas)
            </h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              Mapeia variações de texto vindas do Mogo (&quot;Evelin (Func)&quot;,
              &quot;(Funci)&quot;, etc.) para o cadastro canônico oficial do CRM.
            </p>
          </div>
          {guia ? <div className="shrink-0">{guia}</div> : null}
        </div>
      </div>

      {/* Cards de Métricas */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-card border border-border p-3.5 rounded-xl flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-lg bg-[#2e6073]/10 text-[#2e6073] flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-muted-foreground block font-medium">
              Total de Aliases
            </span>
            <span className="text-lg font-bold text-foreground">
              {loadingMetricas ? '—' : metricas.totalAliases}
            </span>
          </div>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-xl flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/10 text-emerald-600 flex items-center justify-center shrink-0">
            <CheckCircle className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-muted-foreground block font-medium">Ativos</span>
            <span className="text-lg font-bold text-foreground">
              {loadingMetricas ? '—' : metricas.ativos}
              <span className="text-xs text-muted-foreground font-normal ml-1">
                ({metricas.inativos} inativos)
              </span>
            </span>
          </div>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-xl flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-lg bg-indigo-500/10 text-indigo-600 flex items-center justify-center shrink-0">
            <LinkIcon className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-muted-foreground block font-medium">
              Canônicos Vinculados
            </span>
            <span className="text-lg font-bold text-foreground">
              {loadingMetricas ? '—' : metricas.canonicosVinculados}
            </span>
          </div>
        </div>

        <div className="bg-card border border-border p-3.5 rounded-xl flex items-center gap-3 shadow-xs">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 text-amber-600 flex items-center justify-center shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <div>
            <span className="text-xs text-muted-foreground block font-medium">
              Resoluções da Ponte
            </span>
            <span className="text-lg font-bold text-foreground">
              {loadingMetricas ? '—' : metricas.resolucoesPonte}
            </span>
          </div>
        </div>
      </div>

      {/* Toolbar / Filtros */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        {/* Busca por texto */}
        <div className="relative w-full sm:w-[320px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
            placeholder="Buscar por alias ou canônico..."
            className="h-10 pl-9 pr-9 text-sm"
          />
          {search && (
            <button
              onClick={() => {
                setSearch('')
                setPage(1)
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Filtro por Filial */}
        <Select
          value={filialFilter}
          onValueChange={(val) => {
            setFilialFilter(val)
            setPage(1)
          }}
        >
          <SelectTrigger className="h-10 w-[160px] text-sm">
            <SelectValue placeholder="Filial" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Todas">Todas as filiais</SelectItem>
            <SelectItem value="Santo Disco">Santo Disco</SelectItem>
            <SelectItem value="Spazio">Spazio</SelectItem>
            <SelectItem value="BSide">BSide</SelectItem>
          </SelectContent>
        </Select>

        {/* Filtro por Status */}
        <Select
          value={statusFilter}
          onValueChange={(val) => {
            setStatusFilter(val as 'Todos' | 'Ativos' | 'Inativos')
            setPage(1)
          }}
        >
          <SelectTrigger className="h-10 w-[140px] text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Todos">Todos</SelectItem>
            <SelectItem value="Ativos">Ativos</SelectItem>
            <SelectItem value="Inativos">Inativos</SelectItem>
          </SelectContent>
        </Select>

        {/* Filtro por Origem */}
        <Select
          value={origemFilter}
          onValueChange={(val) => {
            setOrigemFilter(val)
            setPage(1)
          }}
        >
          <SelectTrigger className="h-10 w-[150px] text-sm">
            <SelectValue placeholder="Origem" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="Todas">Todas as origens</SelectItem>
            <SelectItem value="manual">Manual</SelectItem>
            <SelectItem value="backfill">Backfill</SelectItem>
            <SelectItem value="unificacao-manual">Unificação manual</SelectItem>
          </SelectContent>
        </Select>

        {/* ACOES DO BLOCO, agora nesta linha (desceram do cabecalho por
            marcacao do Fabio no print). Ficam a direita, depois dos filtros,
            na mesma altura dos controles. */}
        <div className="flex items-center gap-2 sm:ml-auto shrink-0">
          <Button
            variant="outline"
            onClick={() => {
              carregarAliases()
              carregarMetricas()
            }}
            disabled={loading}
            className="h-10 px-3 border-border gap-2"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <Button
            onClick={handleOpenUnificar}
            variant="outline"
            className="h-10 rounded-sm gap-1.5 border-border bg-card hover:bg-muted/60 text-xs"
          >
            <GitMerge className="w-4 h-4" />
            Unificar Duplicatas
            {duplicadosAtivosCount > 0 && (
              <Badge variant="secondary" className="ml-1 text-xs">
                {duplicadosAtivosCount}
              </Badge>
            )}
          </Button>

          <Button
            onClick={handleOpenCreate}
            className="h-10 rounded-sm bg-foreground font-semibold text-background gap-2 hover:bg-foreground/90"
          >
            <Plus className="w-4 h-4" />
            Novo Alias
          </Button>
        </div>
      </div>

      {/* Tabela de Aliases */}
      <div className="bg-card rounded-xl border border-border overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="grafite-table grafite-head w-full text-left border-collapse">
            {/* `.grafite-head` (main.css) fixa tinta no thead e Papel nos th,
                e forca `color: inherit` em button/span/svg — e o que impede a
                tela de reintroduzir cor propria dentro do cabecalho. Sem ele,
                o botao de ordenacao trazia `text-muted-foreground` por cima. */}
            <thead>
              <tr className="select-none text-[10.5px] font-medium uppercase tracking-wide">
                {renderSortHeader('alias', 'Grafia / Alias (Mogo)')}
                {renderSortHeader('alias_norm', 'Normalização (Sistema)')}
                {renderSortHeader('canonico', 'Cliente Canônico (CRM)')}
                {renderSortHeader('filial', 'Filial')}
                {renderSortHeader('origem', 'Origem')}
                <th className="px-4 py-3 text-center">Ativo</th>
                <th className="px-4 py-3 text-center w-[100px]">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-sm">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#2e6073]" />
                    Carregando aliases...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    Nenhum alias de cliente encontrado.
                  </td>
                </tr>
              ) : (
                sortedItems.map((item) => {
                  const canonico = item.expand?.favorecido
                  return (
                    <tr key={item.id} className="hover:bg-[#eef3ff] transition-colors">
                      <td className="px-4 py-3 font-semibold text-foreground">{item.alias}</td>
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                        {item.alias_norm}
                      </td>
                      <td className="px-4 py-3">
                        {canonico ? (
                          <div>
                            <span className="font-medium text-foreground">{canonico.nome}</span>
                            {canonico.origem_crm && (
                              <Badge
                                variant="outline"
                                className="ml-2 text-[0.68rem] border-[#2e6073]/30 text-[#2e6073] bg-[#2e6073]/5"
                              >
                                {canonico.origem_crm}
                              </Badge>
                            )}
                          </div>
                        ) : (
                          <span className="text-destructive text-xs">
                            Favorecido não encontrado
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {item.filial || (
                          <span className="text-xs italic text-muted-foreground/60">Todas</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <Badge variant="secondary" className="capitalize">
                          {item.origem || 'manual'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <Switch
                          checked={item.ativo}
                          onCheckedChange={(next) => handleToggleAtivo(item, next)}
                          className="data-[state=checked]:bg-[#2e6073]"
                        />
                      </td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="p-1.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground"
                            title="Editar mapeamento"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteClick(item)}
                            className="p-1.5 rounded hover:bg-destructive/10 text-muted-foreground hover:text-destructive"
                            title="Excluir alias"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Paginação */}
        {totalItems > 0 && (
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 px-4 py-3 border-t border-border bg-card">
            <span className="text-xs text-muted-foreground">
              Mostrando {items.length} de {totalItems} aliases
              {sortKey && (
                <span className="text-muted-foreground/45">
                  {' '}
                  · ordenada por{' '}
                  {sortKey === 'alias'
                    ? 'grafia'
                    : sortKey === 'alias_norm'
                      ? 'normalização'
                      : sortKey === 'canonico'
                        ? 'cliente canônico'
                        : sortKey === 'filial'
                          ? 'filial'
                          : 'origem'}
                  {sortDir === 'asc' ? ' (A–Z)' : ' (Z–A)'}
                </span>
              )}
            </span>

            <div className="flex items-center gap-2 self-end sm:self-auto">
              <Select
                value={String(perPage)}
                onValueChange={(val) => {
                  setPerPage(Number(val))
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-8 w-[76px] text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">10</SelectItem>
                  <SelectItem value="20">20</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>

              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPage(1)}
                  disabled={page <= 1}
                >
                  <ChevronsLeft className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </Button>
                <span className="text-xs px-2 text-muted-foreground">
                  {page} / {totalPages || 1}
                </span>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => setPage(totalPages)}
                  disabled={page >= totalPages}
                >
                  <ChevronsRight className="w-3.5 h-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* DIALOG: NOVO / EDITAR ALIAS */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-[540px]">
          <DialogHeader>
            <DialogTitle>
              {editingItem ? 'Editar Regra de De-Para' : 'Novo Alias de Cliente'}
            </DialogTitle>
            <DialogDescription>
              Mapeie como o nome do cliente chega no texto de vendas para direcionar ao cadastro
              correto.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveAlias} className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label htmlFor="input-alias">Grafia como chega do Mogo (texto original) *</Label>
              <Input
                id="input-alias"
                value={formAlias}
                onChange={(e) => setFormAlias(e.target.value)}
                placeholder="Ex: Evelin Aparecida (Func)"
                required
              />
              {formAlias && (
                <p className="text-xs text-muted-foreground font-mono">
                  Normalização gerada: {normalizarNomeCliente(formAlias)}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="input-canonico">Cliente Canônico (Destino Oficial) *</Label>
                {loadingCanonicos && (
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Carregando...
                  </span>
                )}
              </div>
              <ClienteCombobox
                id="input-canonico"
                value={formFavorecidoId}
                onChange={setFormFavorecidoId}
                options={canonicos}
                loading={loadingCanonicos}
                placeholder="Selecione o cliente canônico..."
                ariaLabel="Cliente Canônico Oficial"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="input-filial">Filial Específica (opcional)</Label>
                <Select value={formFilial} onValueChange={setFormFilial}>
                  <SelectTrigger id="input-filial">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Todas">Todas as filiais</SelectItem>
                    <SelectItem value="Santo Disco">Santo Disco</SelectItem>
                    <SelectItem value="Spazio">Spazio</SelectItem>
                    <SelectItem value="BSide">BSide</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 flex flex-col justify-end">
                <div className="flex items-center justify-between border rounded-lg p-2.5 h-10">
                  <Label htmlFor="switch-ativo" className="text-sm cursor-pointer">
                    Ativo
                  </Label>
                  <Switch
                    id="switch-ativo"
                    checked={formAtivo}
                    onChange={() => {}}
                    onCheckedChange={setFormAtivo}
                  />
                </div>
              </div>
            </div>

            {conflitoCadastro && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
                <p className="font-semibold flex items-center gap-1.5 text-amber-900 dark:text-amber-200">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  Existe um cadastro com esta grafia
                </p>
                <p className="text-muted-foreground">
                  <strong>{conflitoCadastro.nome}</strong> já está ativo na base. Criar só o alias
                  não migra os lançamentos nem inativa esse cadastro — ele continuaria recebendo
                  vendas.
                </p>
                <p className="text-muted-foreground">
                  Para absorver esse cadastro no canônico escolhido, use{' '}
                  <strong>Unificar Duplicatas</strong>.
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#2e6073] hover:bg-[#2e6073]/90 text-white font-semibold gap-2"
                  onClick={() => {
                    setUnificarDuplicadoId(conflitoCadastro.id)
                    setUnificarCanonicoId(formFavorecidoId)
                    setUnificarFilial(formFilial)
                    setConflitoCadastro(null)
                    setModalOpen(false)
                    setUnificarOpen(true)
                  }}
                >
                  <GitMerge className="w-4 h-4" />
                  Abrir Unificar Duplicatas
                </Button>
              </div>
            )}

            <DialogFooter className="pt-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                disabled={savingAlias}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={savingAlias || Boolean(conflitoCadastro)}
                className="bg-[#2e6073] hover:bg-[#2e6073]/90 text-white font-semibold"
              >
                {savingAlias && <Loader2 className="w-4 h-4 animate-spin mr-2" />}
                {editingItem ? 'Salvar Alterações' : 'Criar Alias'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DIALOG: UNIFICAÇÃO DE DUPLICADOS */}
      <Dialog open={unificarOpen} onOpenChange={setUnificarOpen}>
        <DialogContent className="sm:max-w-[620px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <GitMerge className="w-5 h-5 text-[#2e6073]" />
              Unificar Cadastro Duplicado no Canônico
            </DialogTitle>
            <DialogDescription>
              Esta ação remapeia automaticamente todos os lançamentos financeiros do duplicado para
              o canônico, cria a regra de de-para e inativa o duplicado no histórico.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>1. Cadastro Duplicado (o que será absorvido) *</Label>
                {loadingPonte && (
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Carregando...
                  </span>
                )}
              </div>
              <ClienteCombobox
                value={unificarDuplicadoId}
                onChange={setUnificarDuplicadoId}
                options={cadastrosPonte.map((p) => ({
                  id: p.id,
                  nome: p.nome,
                  observacao: p.observacao,
                  ativo: p.ativo,
                }))}
                loading={loadingPonte}
                placeholder="Selecione ou busque o cadastro duplicado..."
                ariaLabel="Cadastro Duplicado da Ponte de Vendas"
                onSearchChange={buscarPonte}
              />
              {selectedDuplicadoObj && (
                <p className="text-xs text-muted-foreground">
                  ID: {selectedDuplicadoObj.id} | Normalizado: {selectedDuplicadoObj.nome_norm}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>2. Cadastro Canônico Oficial (CRM / Destino definitivo) *</Label>
                {loadingCanonicos && (
                  <span className="text-xs text-muted-foreground flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" /> Carregando...
                  </span>
                )}
              </div>
              <ClienteCombobox
                value={unificarCanonicoId}
                onChange={setUnificarCanonicoId}
                options={canonicos}
                loading={loadingCanonicos}
                placeholder="Selecione o cadastro canônico..."
                ariaLabel="Cadastro Canônico Oficial CRM"
              />
              {selectedCanonicoObj && (
                <p className="text-xs text-muted-foreground">
                  ID: {selectedCanonicoObj.id}
                  {selectedCanonicoObj.origem_crm
                    ? ` | Origem: ${selectedCanonicoObj.origem_crm}`
                    : ''}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>3. Filial para o novo Alias (opcional)</Label>
              <Select value={unificarFilial} onValueChange={setUnificarFilial}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas">Todas as filiais</SelectItem>
                  <SelectItem value="Santo Disco">Santo Disco</SelectItem>
                  <SelectItem value="Spazio">Spazio</SelectItem>
                  <SelectItem value="BSide">BSide</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Aviso de impacto */}
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                O que acontece ao confirmar:
              </p>
              <ul className="list-disc list-inside space-y-0.5 text-muted-foreground dark:text-amber-300/80">
                <li>Todos os lançamentos do duplicado passarão para o canônico</li>
                <li>Um novo alias de de-para será criado para registrar a grafia</li>
                <li>O cadastro duplicado será marcado como inativo (não excluído)</li>
              </ul>
            </div>
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setUnificarOpen(false)}
              disabled={executingUnificacao}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleConfirmUnificar}
              disabled={!unificarDuplicadoId || !unificarCanonicoId || executingUnificacao}
              className="bg-[#2e6073] hover:bg-[#2e6073]/90 text-white font-semibold gap-2"
            >
              {executingUnificacao ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Unificando...
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" /> Confirmar Unificação
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CONFIRMAÇÃO DE EXCLUSÃO */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Excluir Alias de Cliente</DialogTitle>
            <DialogDescription>
              Tem certeza que deseja excluir o alias "{itemParaExcluir?.alias}"? Futuras vendas com
              esta grafia não serão mais redirecionadas automaticamente por esta regra.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="pt-3">
            <Button
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            >
              Cancelar
            </Button>
            <Button variant="destructive" onClick={handleConfirmDelete} disabled={deleting}>
              {deleting ? 'Excluindo...' : 'Excluir'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
export default ClientesAliasTabContent
