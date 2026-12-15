import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Search,
  Plus,
  X,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FolderTree,
  Scale,
  Layers,
  FileSpreadsheet,
  Tag,
  Bookmark,
  Loader2,
  RefreshCw,
  Building2,
  Copy,
  FilterX,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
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
  DialogOverlay,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from '@/components/ui/alert-dialog'
import { useToast } from '@/hooks/use-toast'
import { useCadastros, type CadastroTab } from '@/hooks/use-cadastros'
import { Checkbox } from '@/components/ui/checkbox'
import type {
  UnidadeMedida,
  TipoUnidadeMedida,
  Grupo,
  Natureza,
  SubNatureza,
  SubgrupoCadastros,
  Marca,
  ContaPagamento,
  TipoContaPagamento,
  Conferente,
  DocumentoPadrao,
  Cargo,
} from '@/types/cadastros'
import type { Filial, TipoFilial } from '@/types/inventory'
import { validarDocumento } from '@/lib/validacao-documento'
import ErrorBoundary from '@/components/ErrorBoundary'
import TipoFavorecidoTabContent, { COR_DOT } from '@/components/TipoFavorecidoTabContent'
import { useTiposFavorecido } from '@/hooks/use-tipos-favorecido'
import { useCadastrosGerais } from '@/hooks/use-cadastros-gerais'
import CadastrosGeraisTabContent from '@/components/CadastrosGeraisTabContent'
import type { TipoFavorecido, CorFavorecido } from '@/types/tiposFavorecido'
import { COR_FAVORECIDO_OPTIONS } from '@/types/tiposFavorecido'
import {
  CreditCard,
  Users,
  Receipt,
  Wallet,
  Info,
  GripVertical,
  FileText,
  Briefcase,
} from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ChevronDown } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import type {
  BandeiraFormaPgto,
  FormaPgto,
  ChavePixItem,
  IntegracaoBancariaTipo,
} from '@/types/cadastros'
import { EntityCombobox, type EntityComboboxOption } from '@/components/EntityCombobox'
import {
  FilialFormPanel,
  FilialStatusPill,
  type FilialFormSubmitData,
} from '@/components/FilialFormPanel'
import { FiliaisMigrationBanner } from '@/components/FiliaisMigrationBanner'
import pb from '@/lib/pocketbase/client'
import { getFriendlyErrorMessage } from '@/services/errors'

const PRIMARY = 'hsl(152 62% 38%)'
const DESTRUCTIVE = 'hsl(0 84% 60%)'

function styledToast(
  toastFn: ReturnType<typeof useToast>['toast'],
  kind: 'success' | 'error',
  title: string,
  action?: React.ReactNode,
) {
  const isError = kind === 'error'
  const icon = isError ? (
    <AlertCircle className="w-4 h-4 shrink-0" />
  ) : (
    <CheckCircle2 className="w-4 h-4 shrink-0" />
  )
  const bg = isError ? DESTRUCTIVE : PRIMARY
  toastFn({
    title: (
      <div className="flex items-center justify-between w-full gap-3">
        <span className="flex items-center gap-2 text-white text-sm font-medium">
          {icon}
          {title}
        </span>
        {action}
      </div>
    ),
    className: 'border-0 rounded-lg px-4 py-3 text-sm shadow-md text-white',
    style: { background: bg },
    variant: isError ? 'destructive' : 'default',
  } as unknown as Parameters<typeof toastFn>[0])
}

const TIPO_UNIDADE_OPTIONS: TipoUnidadeMedida[] = ['Peso', 'Volume', 'Unidade', 'Comprimento']
const TIPO_FILIAL_OPTIONS: TipoFilial[] = ['Pizzaria', 'Restaurante', 'Bar', 'Misto']
const TIPO_CONTA_PGTO_OPTIONS: TipoContaPagamento[] = [
  'Conta Corrente',
  'Cartao Credito',
  'Cartao Debito',
  'PIX',
  'Dinheiro',
  'Conta Poupanca',
  'Caixa Dinheiro',
  'Conta Aplicacao',
]

const BANDEIRA_FORMA_PGTO_OPTIONS: BandeiraFormaPgto[] = [
  'Visa',
  'Mastercard',
  'Elo',
  'Amex',
  'Hipercard',
  'Outros',
]

const TAB_VALUES: CadastroTab[] = [
  'filiais',
  'unidades',
  'grupos',
  'naturezas',
  'sub_naturezas',
  'subgrupos',
  'marcas',
  'tipos_favorecido',
  'contas-pgto',
  'formas-pgto',
  'documentos-padrao',
  'cargos',
  'conferentes',
  'tipo_operacao',
  'modalidade',
  'bandeira',
  'canal',
]

function isValidTab(tab: string | null): tab is CadastroTab {
  return !!tab && (TAB_VALUES as string[]).includes(tab)
}

/* ---- CNPJ mask helper (PJ only) ---- */
function onlyDigits(s: string): string {
  return s.replace(/\D/g, '')
}
function maskCNPJ(value: string): string {
  const d = onlyDigits(value).slice(0, 14)
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}

/* ---- Currency helpers (BRL right-to-left financial calculator pattern) ---- */
export interface BancoItem {
  codigo: string
  nome: string
}

const FALLBACK_BANCOS_LIST: BancoItem[] = [
  { codigo: '001', nome: 'Banco do Brasil' },
  { codigo: '004', nome: 'Banco do Nordeste' },
  { codigo: '021', nome: 'Banestes' },
  { codigo: '033', nome: 'Santander' },
  { codigo: '041', nome: 'Banrisul' },
  { codigo: '070', nome: 'BRB' },
  { codigo: '076', nome: 'Banco Inter' },
  { codigo: '094', nome: 'Itau BBA' },
  { codigo: '208', nome: 'BTG Pactual' },
  { codigo: '212', nome: 'Banco Original' },
  { codigo: '237', nome: 'Bradesco' },
  { codigo: '246', nome: 'Banco ABC' },
  { codigo: '260', nome: 'Nu Pagamentos (Nubank)' },
  { codigo: '290', nome: 'PagBank' },
  { codigo: '323', nome: 'Mercado Pago' },
  { codigo: '336', nome: 'Banco C6' },
  { codigo: '341', nome: 'Itau Unibanco' },
  { codigo: '364', nome: 'Caixa Economica Federal' },
  { codigo: '380', nome: 'PicPay' },
  { codigo: '748', nome: 'Sicredi' },
]

function formatCurrencyBR(value: number | null | undefined): string {
  if (value == null || isNaN(value)) {
    return ''
  }
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function parseCurrencyBR(formattedStr: string): number | null {
  if (!formattedStr || typeof formattedStr !== 'string') return null
  const cleaned = formattedStr
    .replace(/[^\d,.-]/g, '')
    .replace(/\./g, '')
    .replace(',', '.')
    .trim()
  if (!cleaned) return null
  const num = parseFloat(cleaned)
  return isNaN(num) ? null : num
}

function digitsToCurrencyString(digitsStr: string): string {
  const digits = digitsStr.replace(/\D/g, '')
  if (!digits) return ''
  const padded = digits.padStart(3, '0')
  const cents = padded.slice(-2)
  const integerPartRaw = padded.slice(0, -2).replace(/^0+(?=\d)/, '') || '0'
  const integerWithDots = integerPartRaw.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `R$ ${integerWithDots},${cents}`
}

export default function CadastrosPage() {
  const { toast } = useToast()
  const [searchParams, setSearchParams] = useSearchParams()
  const tabParam = searchParams.get('tab')
  const [activeTab, setActiveTab] = useState<CadastroTab>(
    isValidTab(tabParam) ? tabParam : 'filiais',
  )

  useEffect(() => {
    if (isValidTab(tabParam)) {
      setActiveTab(tabParam)
    }
  }, [tabParam])

  // Debounced search
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')

  // Filial expanded form dialog state
  const [filialDialogOpen, setFilialDialogOpen] = useState(false)
  const [editingFilial, setEditingFilial] = useState<Filial | null>(null)

  // Migration banner state
  const [pendingEmpresasCount, setPendingEmpresasCount] = useState(0)

  const checkPendingEmpresas = async (currentFiliais: Filial[]) => {
    try {
      const empresas = await pb.collection('empresas').getFullList({
        fields: 'id,cnpj,razao_social,nome_fantasia',
        requestKey: null,
      })
      const filialCnpjs = new Set(
        currentFiliais.map((f) => (f.cnpj || '').replace(/\D/g, '')).filter(Boolean),
      )
      let pending = 0
      for (const emp of empresas) {
        const cleanEmpCnpj = (emp.cnpj || '').replace(/\D/g, '')
        if (cleanEmpCnpj && !filialCnpjs.has(cleanEmpCnpj)) {
          pending++
        }
      }
      setPendingEmpresasCount(pending)
    } catch (err) {
      console.warn('Erro ao verificar empresas pendentes para filiais:', err)
    }
  }

  useEffect(() => {
    const handler = setTimeout(() => setSearch(searchInput.trim()), 300)
    return () => clearTimeout(handler)
  }, [searchInput])

  // Clear search on tab switch and update search params
  const handleTabChange = (val: string) => {
    const tab = val as CadastroTab
    setActiveTab(tab)
    setSearchParams({ tab })
    setSearchInput('')
    setSearch('')
    setParentFilter('Todos')
  }

  // Parent filter for Sub-naturezas (natureza_id) and Subgrupos (grupo_id)
  const [parentFilter, setParentFilter] = useState<string>('Todos')

  const {
    filiais,
    unidades,
    grupos,
    naturezas,
    subNaturezas,
    subgrupos,
    marcas,
    contasPagamento,
    formasPgto,
    documentosPadrao,
    cargos,
    conferentes,
    usage,
    loading,
    error,
    refetch,
    createFilial,
    updateFilial,
    deleteFilial,
    createUnidade,
    updateUnidade,
    deleteUnidade,
    createGrupo,
    updateGrupo,
    deleteGrupo,
    createNatureza,
    updateNatureza,
    deleteNatureza,
    createSubNatureza,
    updateSubNatureza,
    deleteSubNatureza,
    createSubgrupo,
    updateSubgrupo,
    deleteSubgrupo,
    createMarca,
    updateMarca,
    deleteMarca,
    createContaPagamento,
    updateContaPagamento,
    deleteContaPagamento,
    createFormaPgto,
    updateFormaPgto,
    deleteFormaPgto,
    reorderFormasPgto,
    createDocumentoPadrao,
    updateDocumentoPadrao,
    deleteDocumentoPadrao,
    reorderDocumentosPadrao,
    createCargo,
    updateCargo,
    deleteCargo,
    reorderCargos,
    updateConferente,
  } = useCadastros(activeTab)

  const handleReorderFormasPgto = async (newOrder: FormaPgto[]) => {
    try {
      await reorderFormasPgto(newOrder)
    } catch (err) {
      console.error('Erro ao salvar a nova ordem das formas de pgto:', err)
      styledToast(toast, 'error', 'Erro ao salvar a nova ordem')
    }
  }

  // Tipos de Favorecido (aba adicional — integrada aos cadastros)
  const tiposFavorecido = useTiposFavorecido(search)

  // Cadastros Gerais (Tipo de Operação, Modalidade, Bandeira)
  const cadastrosGerais = useCadastrosGerais()
  const [cadastrosGeraisModalOpen, setCadastrosGeraisModalOpen] = useState(false)

  // Dialog state
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<any | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Delete state
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Form Fields (general cadastros)
  const [formSigla, setFormSigla] = useState('')
  const [formNome, setFormNome] = useState('')
  const [formDescricao, setFormDescricao] = useState('')
  const [formTipo, setFormTipo] = useState<TipoUnidadeMedida>('Unidade')
  const [formAtivo, setFormAtivo] = useState(true)
  const [formParentId, setFormParentId] = useState('')

  // Form Fields (tipo favorecido)
  const [formTfCor, setFormTfCor] = useState<CorFavorecido | ''>('')
  const [formTfOrdem, setFormTfOrdem] = useState('')

  // Form Fields (contas_pagamento)
  const [formCpTipo, setFormCpTipo] = useState<TipoContaPagamento>('Conta Corrente')
  const [formCpBanco, setFormCpBanco] = useState('')
  const [formCpAgencia, setFormCpAgencia] = useState('')
  const [formCpDigito, setFormCpDigito] = useState('')
  const [formCpConta, setFormCpConta] = useState('')
  const [formCpLimite, setFormCpLimite] = useState<number | null>(null)
  const [formCpLimiteDisplay, setFormCpLimiteDisplay] = useState('')
  const [formCpDiaVencimento, setFormCpDiaVencimento] = useState('')
  const [formCpDiaFechamento, setFormCpDiaFechamento] = useState('')
  const [formCpFiliais, setFormCpFiliais] = useState<string[]>([])
  const [formCpSaldoInicial, setFormCpSaldoInicial] = useState<number | null>(null)
  const [formCpSaldoInicialDisplay, setFormCpSaldoInicialDisplay] = useState('')
  const [formCpDataSaldoInicial, setFormCpDataSaldoInicial] = useState('')
  const [formCpCodigoExterno, setFormCpCodigoExterno] = useState('')
  const [formCpTitular, setFormCpTitular] = useState('')
  const [formCpIntegracaoBancaria, setFormCpIntegracaoBancaria] =
    useState<IntegracaoBancariaTipo>('Nenhuma')
  const [formCpChavesPix, setFormCpChavesPix] = useState<ChavePixItem[]>([])
  const [pixValidationError, setPixValidationError] = useState<string | null>(null)

  // Form Fields (formas_pgto)
  const [formFpCor, setFormFpCor] = useState('#3B82F6')
  const [formFpOrdem, setFormFpOrdem] = useState('1')
  const [formFpBandeira, setFormFpBandeira] = useState<BandeiraFormaPgto | ''>('')
  const [formFpDiasFechamento, setFormFpDiasFechamento] = useState('')
  const [formFpContasCompativeis, setFormFpContasCompativeis] = useState<string[]>([])

  // Form Fields (documentos_padrao)
  const [formDpOrdem, setFormDpOrdem] = useState('1')

  // Form Fields (cargos)
  const [formCargoOrdem, setFormCargoOrdem] = useState('1')

  const handleReorderDocumentosPadrao = async (newOrder: DocumentoPadrao[]) => {
    try {
      await reorderDocumentosPadrao(newOrder)
    } catch (err) {
      console.error('Erro ao salvar a nova ordem dos documentos padrão:', err)
      styledToast(toast, 'error', 'Erro ao salvar a nova ordem')
    }
  }

  const handleReorderCargos = async (newOrder: Cargo[]) => {
    try {
      await reorderCargos(newOrder)
    } catch (err) {
      console.error('Erro ao salvar a nova ordem dos cargos:', err)
      styledToast(toast, 'error', 'Erro ao salvar a nova ordem')
    }
  }

  // Duplicating state for Contas de Pgto
  const [duplicatingCpId, setDuplicatingCpId] = useState<string | null>(null)

  const handleDuplicateContaPagamento = async (original: ContaPagamento) => {
    if (duplicatingCpId) return
    setDuplicatingCpId(original.id)
    try {
      // Calcular novo nome: "{nome original} (Cópia)", ou com sufixo numérico "(Cópia 2)", "(Cópia 3)"...
      const existingNames = new Set(contasPagamento.map((c) => c.nome.trim()))
      const baseCopyName = `${original.nome.trim()} (Cópia)`
      let newName = baseCopyName

      if (existingNames.has(newName)) {
        let suffix = 2
        while (existingNames.has(`${original.nome.trim()} (Cópia ${suffix})`)) {
          suffix++
        }
        newName = `${original.nome.trim()} (Cópia ${suffix})`
      }

      await createContaPagamento({
        nome: newName,
        tipo: original.tipo,
        banco: original.banco || undefined,
        agencia: original.agencia || undefined,
        digito: original.digito || undefined,
        conta: original.conta || undefined,
        limite: original.limite != null ? original.limite : null,
        dia_vencimento: original.dia_vencimento != null ? original.dia_vencimento : null,
        dia_fechamento: original.dia_fechamento != null ? original.dia_fechamento : null,
        saldo_inicial: original.saldo_inicial != null ? original.saldo_inicial : null,
        data_saldo_inicial: original.data_saldo_inicial || null,
        codigo_externo: original.codigo_externo || undefined,
        titular: original.titular || undefined,
        integracao_bancaria: original.integracao_bancaria || 'Nenhuma',
        chaves_pix: Array.isArray(original.chaves_pix) ? original.chaves_pix : [],
        filiais: Array.isArray(original.filiais) ? original.filiais : [],
        ativo: original.ativo ?? true,
      })
      styledToast(toast, 'success', 'Conta duplicada com sucesso')
    } catch (err) {
      console.error('Erro ao duplicar conta de pagamento:', err)
      styledToast(toast, 'error', 'Erro ao duplicar conta')
    } finally {
      setDuplicatingCpId(null)
    }
  }

  // Bancos list state (aba Contas de Pgto)
  const [bancosList, setBancosList] = useState<BancoItem[]>([])
  const [bancosLoading, setBancosLoading] = useState(false)
  const [bancosError, setBancosError] = useState(false)

  const carregarBancos = useCallback(async () => {
    setBancosLoading(true)
    setBancosError(false)
    try {
      const data = await pb.send<{ total: number; bancos: BancoItem[] }>(
        '/backend/v1/bancos/listar',
        {
          method: 'GET',
        },
      )
      if (data && Array.isArray(data.bancos) && data.bancos.length > 0) {
        setBancosList(data.bancos)
      } else {
        setBancosList(FALLBACK_BANCOS_LIST)
      }
    } catch (err) {
      console.warn('Erro ao carregar lista de bancos, usando fallback:', err)
      setBancosError(true)
      setBancosList(FALLBACK_BANCOS_LIST)
      styledToast(
        toast,
        'error',
        'Não foi possível carregar os bancos',
        <button
          type="button"
          onClick={() => carregarBancos()}
          className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
        >
          Tentar novamente
        </button>,
      )
    } finally {
      setBancosLoading(false)
    }
  }, [toast])

  useEffect(() => {
    if (dialogOpen && activeTab === 'contas-pgto' && bancosList.length === 0 && !bancosLoading) {
      carregarBancos()
    }
  }, [dialogOpen, activeTab, bancosList.length, bancosLoading, carregarBancos])

  const bancosComboboxOptions: EntityComboboxOption[] = useMemo(() => {
    const list = bancosList.length > 0 ? bancosList : FALLBACK_BANCOS_LIST
    const opts: EntityComboboxOption[] = [
      {
        id: '__NONE__',
        label: '(Nenhum banco)',
        searchText: 'nenhum limpar remover sem banco',
      },
    ]

    list.forEach((b) => {
      const codeLabel = b.codigo ? `${b.codigo} - ${b.nome}` : b.nome
      opts.push({
        id: b.nome,
        label: codeLabel,
        sublabel: b.codigo ? `Código ${b.codigo}` : undefined,
        searchText: `${b.codigo} ${b.nome}`.toLowerCase(),
      })
    })

    opts.push({
      id: '__CUSTOM__',
      label: 'Outro (digitar nome personalizado)...',
      searchText: 'outro customizado personalizado digitar',
    })

    return opts
  }, [bancosList])

  const isCustomBanco = useMemo(() => {
    if (!formCpBanco.trim()) return false
    const list = bancosList.length > 0 ? bancosList : FALLBACK_BANCOS_LIST
    const match = list.some((b) => b.nome.toLowerCase() === formCpBanco.trim().toLowerCase())
    return !match
  }, [formCpBanco, bancosList])

  const bancosSelectedOptionValue = useMemo(() => {
    if (!formCpBanco.trim()) return ''
    const list = bancosList.length > 0 ? bancosList : FALLBACK_BANCOS_LIST
    const matched = list.find((b) => b.nome.toLowerCase() === formCpBanco.trim().toLowerCase())
    if (matched) return matched.nome
    return '__CUSTOM__'
  }, [formCpBanco, bancosList])

  const handleSelectBanco = (id: string) => {
    if (id === '__NONE__') {
      setFormCpBanco('')
    } else if (id === '__CUSTOM__') {
      if (!isCustomBanco) {
        setFormCpBanco('')
      }
    } else {
      setFormCpBanco(id)
    }
  }

  const resetGeneralForm = () => {
    setFormSigla('')
    setFormNome('')
    setFormDescricao('')
    setFormTipo('Unidade')
    setFormAtivo(true)
    setFormParentId('')
    setFormTfCor('')
    setFormTfOrdem('')
    setFormCpTipo('Conta Corrente')
    setFormCpBanco('')
    setFormCpAgencia('')
    setFormCpDigito('')
    setFormCpConta('')
    setFormCpLimite(null)
    setFormCpLimiteDisplay('')
    setFormCpDiaVencimento('')
    setFormCpDiaFechamento('')
    setFormCpFiliais([])
    setFormCpSaldoInicial(null)
    setFormCpSaldoInicialDisplay('')
    setFormCpDataSaldoInicial('')
    setFormCpCodigoExterno('')
    setFormCpTitular('')
    setFormCpIntegracaoBancaria('Nenhuma')
    setFormCpChavesPix([])
    setPixValidationError(null)
    setFormFpCor('#3B82F6')
    setFormFpOrdem('1')
    setFormFpBandeira('')
    setFormFpDiasFechamento('')
    setFormFpContasCompativeis([])
    setFormDpOrdem('1')
    setFormCargoOrdem('1')
  }

  useEffect(() => {
    if (activeTab === 'filiais') {
      checkPendingEmpresas(filiais)
    }
  }, [activeTab, filiais])

  const openNewDialog = () => {
    if (activeTab === 'filiais') {
      setEditingFilial(null)
      setFilialDialogOpen(true)
      return
    }
    if (
      activeTab === 'tipo_operacao' ||
      activeTab === 'modalidade' ||
      activeTab === 'bandeira' ||
      activeTab === 'canal'
    ) {
      setCadastrosGeraisModalOpen(true)
      return
    }
    setEditingItem(null)
    resetGeneralForm()
    setDialogOpen(true)
  }

  const openEditDialog = (item: any) => {
    if (activeTab === 'filiais') {
      setEditingFilial(item as Filial)
      setFilialDialogOpen(true)
      return
    }
    setEditingItem(item)
    if (activeTab === 'tipos_favorecido') {
      const tf = item as TipoFavorecido
      setFormNome(tf.nome || '')
      setFormDescricao(tf.descricao || '')
      setFormTfCor(tf.cor || '')
      setFormTfOrdem(tf.ordem != null ? String(tf.ordem) : '')
      setFormAtivo(tf.ativo !== false)
    } else if (activeTab === 'contas-pgto') {
      const cp = item as ContaPagamento
      setFormNome(cp.nome || '')
      setFormCpTipo(cp.tipo || 'Conta Corrente')
      setFormCpBanco(cp.banco || '')
      setFormCpAgencia(cp.agencia || '')
      setFormCpDigito(cp.digito || '')
      setFormCpConta(cp.conta || '')
      setFormCpLimite(cp.limite != null ? Number(cp.limite) : null)
      setFormCpLimiteDisplay(cp.limite != null ? formatCurrencyBR(Number(cp.limite)) : '')
      setFormCpDiaVencimento(cp.dia_vencimento != null ? String(cp.dia_vencimento) : '')
      setFormCpDiaFechamento(cp.dia_fechamento != null ? String(cp.dia_fechamento) : '')
      setFormCpFiliais(Array.isArray(cp.filiais) ? cp.filiais : [])
      setFormCpSaldoInicial(cp.saldo_inicial != null ? Number(cp.saldo_inicial) : null)
      setFormCpSaldoInicialDisplay(
        cp.saldo_inicial != null ? formatCurrencyBR(Number(cp.saldo_inicial)) : '',
      )
      setFormCpDataSaldoInicial(cp.data_saldo_inicial ? cp.data_saldo_inicial.slice(0, 10) : '')
      setFormCpCodigoExterno(cp.codigo_externo || '')
      setFormCpTitular(cp.titular || '')
      setFormCpIntegracaoBancaria(cp.integracao_bancaria || 'Nenhuma')
      const initialPix = Array.isArray(cp.chaves_pix)
        ? cp.chaves_pix.map((k: any) => ({
            tipo: k.tipo || 'CPF',
            chave: k.chave || '',
          }))
        : []
      setFormCpChavesPix(initialPix)
      setPixValidationError(null)
      setFormAtivo(cp.ativo !== false)
    } else if (activeTab === 'formas-pgto') {
      const fp = item as FormaPgto
      setFormNome(fp.nome || '')
      setFormFpCor(fp.cor || '#3B82F6')
      setFormFpOrdem(fp.ordem != null ? String(fp.ordem) : '1')
      setFormFpBandeira((fp.bandeira as BandeiraFormaPgto) || '')
      setFormFpDiasFechamento(fp.dias_fechamento != null ? String(fp.dias_fechamento) : '')
      setFormFpContasCompativeis(Array.isArray(fp.contas_compativeis) ? fp.contas_compativeis : [])
      setFormAtivo(fp.ativo !== false)
    } else if (activeTab === 'documentos-padrao') {
      const dp = item as DocumentoPadrao
      setFormNome(dp.nome || '')
      setFormDpOrdem(dp.ordem != null ? String(dp.ordem) : '1')
      setFormAtivo(dp.ativo !== false)
    } else if (activeTab === 'cargos') {
      const cg = item as Cargo
      setFormNome(cg.nome || '')
      setFormCargoOrdem(cg.ordem != null ? String(cg.ordem) : '1')
      setFormAtivo(cg.ativo !== false)
    } else {
      setFormSigla(item.sigla || '')
      setFormNome(item.nome || '')
      setFormDescricao(item.descricao || '')
      setFormTipo(item.tipo || 'Unidade')
      setFormAtivo(item.ativo ?? true)
      if (activeTab === 'sub_naturezas') {
        setFormParentId(item.natureza_id || '')
      } else if (activeTab === 'subgrupos') {
        setFormParentId(item.grupo_id || '')
      }
    }
    setDialogOpen(true)
  }

  const handleSaveFilialExpanded = async (data: FilialFormSubmitData) => {
    let payload: any
    if (data.logoFile) {
      const formData = new FormData()
      formData.append('nome', data.nome)
      formData.append('tipo', data.tipo)
      formData.append('status', data.status)
      formData.append('ativa', String(data.ativa))
      formData.append('razao_social', data.razao_social)
      formData.append('cnpj', data.cnpj)
      if (data.cor_identificacao) formData.append('cor_identificacao', data.cor_identificacao)
      if (data.conta_padrao) formData.append('conta_padrao', data.conta_padrao)
      if (data.nome_fantasia) formData.append('nome_fantasia', data.nome_fantasia)
      if (data.inscricao_estadual) formData.append('inscricao_estadual', data.inscricao_estadual)
      if (data.inscricao_municipal) formData.append('inscricao_municipal', data.inscricao_municipal)
      if (data.data_fundacao) formData.append('data_fundacao', data.data_fundacao)
      if (data.endereco_logradouro) formData.append('endereco_logradouro', data.endereco_logradouro)
      if (data.endereco_numero) formData.append('endereco_numero', data.endereco_numero)
      if (data.endereco_complemento)
        formData.append('endereco_complemento', data.endereco_complemento)
      if (data.endereco_bairro) formData.append('endereco_bairro', data.endereco_bairro)
      if (data.endereco_cidade) formData.append('endereco_cidade', data.endereco_cidade)
      if (data.endereco_uf) formData.append('endereco_uf', data.endereco_uf)
      if (data.endereco_cep) formData.append('endereco_cep', data.endereco_cep)
      if (data.email) formData.append('email', data.email)
      if (data.telefone) formData.append('telefone', data.telefone)
      if (data.telefone_fixo) formData.append('telefone_fixo', data.telefone_fixo)
      if (data.celular) formData.append('celular', data.celular)
      if (data.whatsapp) formData.append('whatsapp', data.whatsapp)
      if (data.website) formData.append('website', data.website)
      if (data.instagram) formData.append('instagram', data.instagram)
      if (data.facebook) formData.append('facebook', data.facebook)
      if (data.formatos_atendimento) {
        formData.append('formatos_atendimento', JSON.stringify(data.formatos_atendimento))
      }
      if (data.regime_tributario) {
        formData.append('regime_tributario', data.regime_tributario)
      }
      if (data.participacao_societaria) {
        formData.append('participacao_societaria', JSON.stringify(data.participacao_societaria))
      }
      if (data.observacoes) formData.append('observacoes', data.observacoes)
      if (data.grupo_economico) formData.append('grupo_economico', data.grupo_economico)
      if (data.filial_pai) formData.append('filial_pai', data.filial_pai)
      formData.append('logo', data.logoFile)
      payload = formData
    } else {
      payload = {
        nome: data.nome,
        tipo: data.tipo,
        status: data.status,
        ativa: data.ativa,
        razao_social: data.razao_social,
        cnpj: data.cnpj,
        cor_identificacao: data.cor_identificacao || undefined,
        conta_padrao: data.conta_padrao || undefined,
        nome_fantasia: data.nome_fantasia || undefined,
        inscricao_estadual: data.inscricao_estadual || undefined,
        inscricao_municipal: data.inscricao_municipal || undefined,
        data_fundacao: data.data_fundacao || undefined,
        endereco_logradouro: data.endereco_logradouro || undefined,
        endereco_numero: data.endereco_numero || undefined,
        endereco_complemento: data.endereco_complemento || undefined,
        endereco_bairro: data.endereco_bairro || undefined,
        endereco_cidade: data.endereco_cidade || undefined,
        endereco_uf: data.endereco_uf || undefined,
        endereco_cep: data.endereco_cep || undefined,
        email: data.email || undefined,
        telefone: data.telefone || undefined,
        telefone_fixo: data.telefone_fixo || undefined,
        celular: data.celular || undefined,
        whatsapp: data.whatsapp || undefined,
        website: data.website || undefined,
        instagram: data.instagram || undefined,
        facebook: data.facebook || undefined,
        formatos_atendimento: data.formatos_atendimento || [],
        regime_tributario: data.regime_tributario || undefined,
        participacao_societaria: data.participacao_societaria || [],
        observacoes: data.observacoes || undefined,
        grupo_economico: data.grupo_economico || undefined,
        filial_pai: data.filial_pai || undefined,
        ...(data.removeLogo ? { logo: null } : {}),
      }
    }

    let savedFilial: Filial
    if (editingFilial) {
      savedFilial = await updateFilial(editingFilial.id, payload)
    } else {
      savedFilial = await createFilial(payload)
    }

    // Sync bank accounts (contas_pagamento.filiais)
    const filialId = savedFilial.id
    const targetContaIds = new Set(data.linkedContaIds)
    const currentLinkedRecords = await pb
      .collection('contas_pagamento')
      .getFullList<ContaPagamento>({
        filter: `filiais ~ "${filialId}"`,
        requestKey: null,
      })
    const currentLinkedIds = new Set(currentLinkedRecords.map((r) => r.id))

    // Accounts to link
    for (const contaId of targetContaIds) {
      if (!currentLinkedIds.has(contaId)) {
        const fullConta = contasPagamento.find((c) => c.id === contaId)
        const existing = Array.isArray(fullConta?.filiais) ? fullConta.filiais : []
        if (!existing.includes(filialId)) {
          await pb.collection('contas_pagamento').update(contaId, {
            filiais: [...existing, filialId],
          })
        }
      }
    }

    // Accounts to unlink
    for (const contaRec of currentLinkedRecords) {
      if (!targetContaIds.has(contaRec.id)) {
        const remaining = (contaRec.filiais || []).filter((id) => id !== filialId)
        await pb.collection('contas_pagamento').update(contaRec.id, {
          filiais: remaining,
        })
      }
    }

    styledToast(toast, 'success', 'Filial salva com sucesso')
    await refetch()
  }

  const handleToggleAtivo = async (item: any, currentVal: boolean) => {
    try {
      if (activeTab === 'filiais') {
        const nextAtiva = !currentVal
        await updateFilial(item.id, {
          ativa: nextAtiva,
          status: nextAtiva ? 'Ativa' : 'Inativa',
        })
      } else if (activeTab === 'unidades') {
        await updateUnidade(item.id, { ativo: !currentVal })
      } else if (activeTab === 'grupos') {
        await updateGrupo(item.id, { ativo: !currentVal })
      } else if (activeTab === 'naturezas') {
        await updateNatureza(item.id, { ativo: !currentVal })
      } else if (activeTab === 'sub_naturezas') {
        await updateSubNatureza(item.id, { ativo: !currentVal })
      } else if (activeTab === 'subgrupos') {
        await updateSubgrupo(item.id, { ativo: !currentVal })
      } else if (activeTab === 'marcas') {
        await updateMarca(item.id, { ativo: !currentVal })
      } else if (activeTab === 'tipos_favorecido') {
        await tiposFavorecido.updateTipo(item.id, { ativo: !currentVal })
      } else if (activeTab === 'contas-pgto') {
        await updateContaPagamento(item.id, { ativo: !currentVal })
      } else if (activeTab === 'formas-pgto') {
        await updateFormaPgto(item.id, { ativo: !currentVal })
      } else if (activeTab === 'documentos-padrao') {
        await updateDocumentoPadrao(item.id, { ativo: !currentVal })
      } else if (activeTab === 'cargos') {
        await updateCargo(item.id, { ...item, ativo: !currentVal })
      }
      styledToast(toast, 'success', 'Status atualizado com sucesso')
    } catch (err) {
      console.error(err)
      styledToast(toast, 'error', 'Não foi possível atualizar o status.')
    }
  }

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      if (activeTab === 'unidades') {
        if (editingItem) {
          await updateUnidade(editingItem.id, {
            sigla: formSigla.trim(),
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            tipo: formTipo,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Unidade de medida atualizada')
        } else {
          await createUnidade({
            sigla: formSigla.trim(),
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            tipo: formTipo,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Unidade de medida criada')
        }
      } else if (activeTab === 'grupos') {
        if (editingItem) {
          await updateGrupo(editingItem.id, {
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Grupo atualizado')
        } else {
          await createGrupo({
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Grupo criado')
        }
      } else if (activeTab === 'naturezas') {
        if (editingItem) {
          await updateNatureza(editingItem.id, {
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Natureza atualizada')
        } else {
          await createNatureza({
            nome: formNome.trim(),
            descricao: formDescricao.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Natureza criada')
        }
      } else if (activeTab === 'sub_naturezas') {
        if (!formParentId) {
          styledToast(toast, 'error', 'Selecione uma natureza pai.')
          setSubmitting(false)
          return
        }
        if (editingItem) {
          await updateSubNatureza(editingItem.id, {
            nome: formNome.trim(),
            natureza_id: formParentId,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Sub-natureza atualizada')
        } else {
          await createSubNatureza({
            nome: formNome.trim(),
            natureza_id: formParentId,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Sub-natureza criada')
        }
      } else if (activeTab === 'subgrupos') {
        if (!formParentId) {
          styledToast(toast, 'error', 'Selecione um grupo pai.')
          setSubmitting(false)
          return
        }
        if (editingItem) {
          await updateSubgrupo(editingItem.id, {
            nome: formNome.trim(),
            grupo_id: formParentId,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Subgrupo atualizado')
        } else {
          await createSubgrupo({
            nome: formNome.trim(),
            grupo_id: formParentId,
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Subgrupo criado')
        }
      } else if (activeTab === 'marcas') {
        if (editingItem) {
          await updateMarca(editingItem.id, {
            nome: formNome.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Marca atualizada')
        } else {
          await createMarca({
            nome: formNome.trim(),
            ativo: formAtivo,
          })
          styledToast(toast, 'success', 'Marca criada')
        }
      } else if (activeTab === 'tipos_favorecido') {
        if (!formTfCor) {
          styledToast(toast, 'error', 'Selecione uma cor para o tipo.')
          setSubmitting(false)
          return
        }
        const ordemNum = formTfOrdem.trim() === '' ? null : Number(formTfOrdem)
        const payload = {
          nome: formNome.trim(),
          descricao: formDescricao.trim(),
          cor: formTfCor as CorFavorecido,
          ordem: ordemNum,
          ativo: formAtivo,
        }
        if (editingItem) {
          await tiposFavorecido.updateTipo(editingItem.id, payload)
          styledToast(toast, 'success', 'Tipo de Favorecido atualizado com sucesso')
        } else {
          await tiposFavorecido.createTipo(payload)
          styledToast(toast, 'success', 'Tipo de Favorecido criado com sucesso')
        }
      } else if (activeTab === 'contas-pgto') {
        // Validate Chaves PIX
        if (formCpChavesPix.length > 0) {
          const hasIncomplete = formCpChavesPix.some(
            (k) => !k.tipo || !k.tipo.trim() || !k.chave || !k.chave.trim(),
          )
          if (hasIncomplete) {
            setPixValidationError('Informe o tipo e a chave de cada PIX')
            styledToast(toast, 'error', 'Informe o tipo e a chave de cada PIX')
            setSubmitting(false)
            return
          }
        }
        setPixValidationError(null)

        const isCartaoCredito = formCpTipo === 'Cartao Credito'
        const cpItem = editingItem as Partial<ContaPagamento> | null

        let limiteVal: number | null | undefined
        let diaVencVal: number | null | undefined
        let diaFechVal: number | null | undefined

        if (isCartaoCredito) {
          limiteVal = formCpLimite != null && !isNaN(formCpLimite) ? formCpLimite : null
          diaVencVal = formCpDiaVencimento.trim() === '' ? null : Number(formCpDiaVencimento)
          diaFechVal = formCpDiaFechamento.trim() === '' ? null : Number(formCpDiaFechamento)
        } else if (editingItem) {
          // Preserve existing card values when fields are hidden for non-credit-card tipo
          limiteVal = cpItem?.limite != null ? cpItem.limite : undefined
          diaVencVal = cpItem?.dia_vencimento != null ? cpItem.dia_vencimento : undefined
          diaFechVal = cpItem?.dia_fechamento != null ? cpItem.dia_fechamento : undefined
        } else {
          limiteVal = undefined
          diaVencVal = undefined
          diaFechVal = undefined
        }

        const saldoInicialVal =
          formCpSaldoInicial != null && !isNaN(formCpSaldoInicial) ? formCpSaldoInicial : 0

        const filiaisArray = Array.isArray(formCpFiliais)
          ? formCpFiliais.filter((id) => typeof id === 'string' && id.trim().length > 0)
          : []

        const cleanedChavesPix = formCpChavesPix.map((k) => ({
          tipo: k.tipo.trim(),
          chave: k.chave.trim(),
        }))

        const payload: Record<string, any> = {
          nome: formNome.trim(),
          tipo: formCpTipo,
          banco: formCpBanco.trim() || '',
          agencia: formCpAgencia.trim() || '',
          digito: formCpDigito.trim() || '',
          conta: formCpConta.trim() || '',
          ativo: formAtivo,
          filiais: filiaisArray,
          saldo_inicial: saldoInicialVal,
          data_saldo_inicial: formCpDataSaldoInicial ? formCpDataSaldoInicial.trim() : '',
          codigo_externo: formCpCodigoExterno.trim() || '',
          titular: formCpTitular.trim() || '',
          integracao_bancaria: formCpIntegracaoBancaria || 'Nenhuma',
          chaves_pix: cleanedChavesPix,
        }

        if (limiteVal !== undefined) {
          payload.limite = limiteVal
        }
        if (diaVencVal !== undefined) {
          payload.dia_vencimento = diaVencVal
        }
        if (diaFechVal !== undefined) {
          payload.dia_fechamento = diaFechVal
        }

        if (editingItem) {
          await updateContaPagamento(editingItem.id, payload)
          styledToast(toast, 'success', 'Conta de pagamento salva com sucesso')
        } else {
          await createContaPagamento(payload as any)
          styledToast(toast, 'success', 'Conta de pagamento salva com sucesso')
        }
      } else if (activeTab === 'formas-pgto') {
        const ordemVal = formFpOrdem.trim() === '' ? 1 : Number(formFpOrdem)
        const diasFechVal = formFpDiasFechamento.trim() === '' ? null : Number(formFpDiasFechamento)
        const isCreditoOrDebito = /credito|debito/i.test(formNome)
        const isCredito = /credito/i.test(formNome)
        const payload = {
          nome: formNome.trim(),
          cor: formFpCor || '#3B82F6',
          ordem: isNaN(ordemVal) ? 1 : ordemVal,
          bandeira: isCreditoOrDebito ? formFpBandeira || undefined : undefined,
          dias_fechamento: isCredito ? diasFechVal : null,
          contas_compativeis: formFpContasCompativeis,
          ativo: formAtivo,
        }
        if (editingItem) {
          await updateFormaPgto(editingItem.id, payload)
          styledToast(toast, 'success', 'Forma de pagamento atualizada com sucesso')
        } else {
          await createFormaPgto(payload)
          styledToast(toast, 'success', 'Forma de pagamento criada com sucesso')
        }
      } else if (activeTab === 'documentos-padrao') {
        const ordemVal = formDpOrdem.trim() === '' ? 1 : Number(formDpOrdem)
        const payload = {
          nome: formNome.trim(),
          ordem: isNaN(ordemVal) ? 1 : ordemVal,
          ativo: formAtivo,
        }
        if (editingItem) {
          await updateDocumentoPadrao(editingItem.id, payload)
          styledToast(toast, 'success', 'Documento padrão salvo com sucesso')
        } else {
          await createDocumentoPadrao(payload)
          styledToast(toast, 'success', 'Documento padrão salvo com sucesso')
        }
      } else if (activeTab === 'cargos') {
        const ordemVal = formCargoOrdem.trim() === '' ? 1 : Number(formCargoOrdem)
        const payload = {
          nome: formNome.trim(),
          ordem: isNaN(ordemVal) ? 1 : ordemVal,
          ativo: formAtivo,
        }
        if (editingItem) {
          await updateCargo(editingItem.id, payload)
          styledToast(toast, 'success', 'Cargo salvo com sucesso')
        } else {
          await createCargo(payload)
          styledToast(toast, 'success', 'Cargo salvo com sucesso')
        }
      }
      setDialogOpen(false)
    } catch (err) {
      console.error(err)
      if (activeTab === 'contas-pgto') {
        styledToast(
          toast,
          'error',
          'Não foi possível salvar a conta de pagamento',
          <button
            type="button"
            onClick={(ev) => {
              ev.preventDefault()
              handleSaveForm(ev as any)
            }}
            className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
          >
            Tentar novamente
          </button>,
        )
      } else {
        styledToast(
          toast,
          'error',
          getFriendlyErrorMessage(err, 'Não foi possível salvar o cadastro.'),
        )
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return
    setDeleting(true)
    try {
      if (activeTab === 'filiais') {
        await deleteFilial(deleteTarget.id)
      } else if (activeTab === 'unidades') {
        await deleteUnidade(deleteTarget.id)
      } else if (activeTab === 'grupos') {
        await deleteGrupo(deleteTarget.id)
      } else if (activeTab === 'naturezas') {
        await deleteNatureza(deleteTarget.id)
      } else if (activeTab === 'sub_naturezas') {
        await deleteSubNatureza(deleteTarget.id)
      } else if (activeTab === 'subgrupos') {
        await deleteSubgrupo(deleteTarget.id)
      } else if (activeTab === 'marcas') {
        await deleteMarca(deleteTarget.id)
      } else if (activeTab === 'tipos_favorecido') {
        await tiposFavorecido.deleteTipo(deleteTarget.id)
      } else if (activeTab === 'contas-pgto') {
        await deleteContaPagamento(deleteTarget.id)
      } else if (activeTab === 'formas-pgto') {
        await deleteFormaPgto(deleteTarget.id)
      } else if (activeTab === 'documentos-padrao') {
        await deleteDocumentoPadrao(deleteTarget.id)
      } else if (activeTab === 'cargos') {
        await deleteCargo(deleteTarget.id)
      }
      styledToast(
        toast,
        'success',
        activeTab === 'documentos-padrao'
          ? 'Documento padrão excluído com sucesso'
          : activeTab === 'cargos'
            ? 'Cargo excluído com sucesso'
            : activeTab === 'contas-pgto' || activeTab === 'formas-pgto'
              ? 'Registro excluído com sucesso'
              : 'Item excluído com sucesso',
      )
      setDeleteTarget(null)
    } catch (err) {
      console.error(err)
      styledToast(toast, 'error', 'Não foi possível excluir o item.')
    } finally {
      setDeleting(false)
    }
  }

  // Filtered lists per tab
  const filteredFiliais = useMemo(() => {
    const term = search.toLowerCase()
    return filiais.filter(
      (f: any) =>
        !term ||
        (f.nome || '').toLowerCase().includes(term) ||
        (f.razao_social || '').toLowerCase().includes(term) ||
        (f.nome_fantasia || '').toLowerCase().includes(term) ||
        (f.cnpj || '').toLowerCase().includes(term) ||
        (f.tipo || '').toLowerCase().includes(term) ||
        (f.grupo_economico || '').toLowerCase().includes(term) ||
        (f.status || '').toLowerCase().includes(term),
    )
  }, [filiais, search])

  const filteredUnidades = useMemo(() => {
    const term = search.toLowerCase()
    return unidades.filter(
      (u) =>
        !term ||
        (u.sigla || '').toLowerCase().includes(term) ||
        (u.nome || '').toLowerCase().includes(term) ||
        (u.descricao || '').toLowerCase().includes(term) ||
        (u.tipo || '').toLowerCase().includes(term),
    )
  }, [unidades, search])

  const filteredGrupos = useMemo(() => {
    const term = search.toLowerCase()
    return grupos.filter(
      (g) =>
        !term ||
        (g.nome || '').toLowerCase().includes(term) ||
        (g.descricao || '').toLowerCase().includes(term),
    )
  }, [grupos, search])

  const filteredNaturezas = useMemo(() => {
    const term = search.toLowerCase()
    return naturezas.filter(
      (n) =>
        !term ||
        (n.nome || '').toLowerCase().includes(term) ||
        (n.descricao || '').toLowerCase().includes(term),
    )
  }, [naturezas, search])

  const filteredSubNaturezas = useMemo(() => {
    const term = search.toLowerCase()
    return subNaturezas.filter((sn) => {
      const matchesSearch =
        !term ||
        (sn.nome || '').toLowerCase().includes(term) ||
        (sn.expand?.natureza_id?.nome || '').toLowerCase().includes(term)
      const matchesParent = parentFilter === 'Todos' || sn.natureza_id === parentFilter
      return matchesSearch && matchesParent
    })
  }, [subNaturezas, search, parentFilter])

  const filteredSubgrupos = useMemo(() => {
    const term = search.toLowerCase()
    return subgrupos.filter((sg) => {
      const matchesSearch =
        !term ||
        (sg.nome || '').toLowerCase().includes(term) ||
        (sg.expand?.grupo_id?.nome || '').toLowerCase().includes(term)
      const matchesParent = parentFilter === 'Todos' || sg.grupo_id === parentFilter
      return matchesSearch && matchesParent
    })
  }, [subgrupos, search, parentFilter])

  const filteredMarcas = useMemo(() => {
    const term = search.toLowerCase()
    return marcas.filter((m) => !term || (m.nome || '').toLowerCase().includes(term))
  }, [marcas, search])

  const filteredContasPgto = useMemo(() => {
    const term = search.toLowerCase()
    return contasPagamento
      .filter((cp) => !term || (cp.nome || '').toLowerCase().includes(term))
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
  }, [contasPagamento, search])

  const filteredFormasPgto = useMemo(() => {
    const term = search.toLowerCase()
    return formasPgto
      .filter(
        (fp) =>
          !term ||
          (fp.nome || '').toLowerCase().includes(term) ||
          (fp.bandeira || '').toLowerCase().includes(term),
      )
      .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [formasPgto, search])

  const filteredDocumentosPadrao = useMemo(() => {
    const term = search.toLowerCase()
    return documentosPadrao
      .filter((dp) => !term || (dp.nome || '').toLowerCase().includes(term))
      .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [documentosPadrao, search])

  const filteredCargos = useMemo(() => {
    const term = search.toLowerCase()
    return cargos
      .filter((cg) => !term || (cg.nome || '').toLowerCase().includes(term))
      .sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome, 'pt-BR'))
  }, [cargos, search])

  const filteredConferentes = useMemo(() => {
    const term = search.toLowerCase()
    return conferentes
      .filter((c) => !term || (c.nome || '').toLowerCase().includes(term))
      .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
  }, [conferentes, search])

  // Get count per tab
  const getTabCount = (tab: CadastroTab) => {
    if (tab === 'filiais') return filiais.length
    if (tab === 'unidades') return unidades.length
    if (tab === 'grupos') return grupos.length
    if (tab === 'naturezas') return naturezas.length
    if (tab === 'sub_naturezas') return subNaturezas.length
    if (tab === 'subgrupos') return subgrupos.length
    if (tab === 'marcas') return marcas.length
    if (tab === 'contas-pgto') return contasPagamento.length
    if (tab === 'formas-pgto') return formasPgto.length
    if (tab === 'documentos-padrao') return documentosPadrao.length
    if (tab === 'cargos') return cargos.length
    if (tab === 'conferentes') return conferentes.length
    if (tab === 'tipos_favorecido') return tiposFavorecido.count
    if (tab === 'tipo_operacao') return cadastrosGerais.counts.tipo_operacao
    if (tab === 'modalidade') return cadastrosGerais.counts.modalidade
    if (tab === 'bandeira') return cadastrosGerais.counts.bandeira
    if (tab === 'canal') return cadastrosGerais.counts.canal
    return 0
  }

  const TAB_LABELS: Record<CadastroTab, string> = {
    filiais: 'Filiais',
    unidades: 'Unidades de Medida',
    grupos: 'Grupos',
    naturezas: 'Naturezas',
    sub_naturezas: 'Sub-naturezas',
    subgrupos: 'Subgrupos',
    marcas: 'Marcas',
    tipos_favorecido: 'Tipos de Favorecido',
    'contas-pgto': 'Contas de Pagamento',
    'formas-pgto': 'Formas de Pagamento',
    'documentos-padrao': 'Documentos Padrão',
    cargos: 'Cargos',
    conferentes: 'Conferentes',
    tipo_operacao: 'Tipos de Operação',
    modalidade: 'Modalidades',
    bandeira: 'Bandeiras',
    canal: 'Canais de Vendas',
  }

  const focusCls =
    'focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2'

  return (
    <main className="cadastros-grafite space-y-6 animate-in fade-in duration-300">
      {/* Header — Padrão Insumos */}
      <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border pb-4 mb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-foreground">Gestão de Cadastros</h1>
            <Badge
              variant="secondary"
              className="bg-secondary text-secondary-foreground border border-border font-mono tabular-nums"
            >
              {loading
                ? '…'
                : `${getTabCount(activeTab)} ${TAB_LABELS[activeTab]?.toLowerCase() || 'itens'}`}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Central de controle: filiais, unidades, categorias, financeiro e cadastros operacionais.
          </p>
        </div>
        <div>
          {activeTab !== 'conferentes' && (
            <Button
              onClick={openNewDialog}
              aria-label="Criar novo cadastro"
              className="gap-2 min-h-[44px] h-11 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
            >
              <Plus className="w-4 h-4" /> Novo Cadastro
            </Button>
          )}
        </div>
      </header>

      <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
        {/* Abas com visual clean / design system de Insumos */}
        <div>
          <TabsList className="bg-card border border-border p-1.5 rounded-xl flex flex-wrap h-auto gap-1 shadow-xs w-full justify-start">
            <TabsTrigger
              value="filiais"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5" />
              Filiais
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('filiais')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="unidades"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Scale className="w-3.5 h-3.5" />
              Unidades
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('unidades')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="grupos"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Grupos
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('grupos')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="naturezas"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Tag className="w-3.5 h-3.5" />
              Naturezas
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('naturezas')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="sub_naturezas"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <FolderTree className="w-3.5 h-3.5" />
              Sub-naturezas
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('sub_naturezas')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="subgrupos"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Subgrupos
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('subgrupos')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="marcas"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Bookmark className="w-3.5 h-3.5" />
              Marcas
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('marcas')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="tipos_favorecido"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Bookmark className="w-3.5 h-3.5" />
              Tipo de Favorecido
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({tiposFavorecido.count})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="contas-pgto"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Contas de Pgto
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('contas-pgto')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="formas-pgto"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Wallet className="w-3.5 h-3.5" />
              Formas de Pgto
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('formas-pgto')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="documentos-padrao"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Documentos Padrão
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('documentos-padrao')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="cargos"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Briefcase className="w-3.5 h-3.5" />
              Cargos
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('cargos')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="conferentes"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Users className="w-3.5 h-3.5" />
              Conferentes
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({getTabCount('conferentes')})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="tipo_operacao"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Receipt className="w-3.5 h-3.5" />
              Tipo de Operação
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({cadastrosGerais.counts.tipo_operacao})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="modalidade"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <FolderTree className="w-3.5 h-3.5" />
              Modalidade
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({cadastrosGerais.counts.modalidade})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="bandeira"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <CreditCard className="w-3.5 h-3.5" />
              Bandeira
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({cadastrosGerais.counts.bandeira})
              </span>
            </TabsTrigger>
            <TabsTrigger
              value="canal"
              className="rounded-lg text-xs font-medium px-3 py-2 text-muted-foreground hover:text-foreground data-[state=active]:bg-primary data-[state=active]:text-primary-foreground data-[state=active]:font-semibold data-[state=active]:shadow-xs flex items-center gap-1.5 min-h-[38px] transition-all focus-visible:outline-2 focus-visible:outline-ring whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              Canal de Vendas
              <span className="tabular-nums font-mono text-[11px] opacity-80">
                ({cadastrosGerais.counts.canal})
              </span>
            </TabsTrigger>
          </TabsList>
        </div>
        {/* Toolbar no formato e estilização exatos de Insumos */}
        <div className="bg-card border border-border sticky top-16 z-[5] p-3.5 space-y-2.5 rounded-xl shadow-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5 items-end">
            {/* search */}
            <div className="space-y-1">
              <Label
                htmlFor="toolbar-search-cadastros"
                className="text-[11px] text-muted-foreground font-medium"
              >
                Buscar
              </Label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="toolbar-search-cadastros"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Buscar por nome, sigla..."
                  disabled={loading}
                  aria-label="Buscar por nome ou sigla"
                  className="h-11 min-h-[44px] pl-8 pr-10 text-xs rounded-md border-border bg-card placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => setSearchInput('')}
                    aria-label="Limpar busca"
                    className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground min-w-[36px] min-h-[36px] w-9 h-9 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Parent filter for Sub-naturezas */}
            {activeTab === 'sub_naturezas' && (
              <div className="space-y-1">
                <Label
                  htmlFor="toolbar-filter-natureza"
                  className="text-[11px] text-muted-foreground font-medium"
                >
                  Natureza Pai
                </Label>
                <Select value={parentFilter} onValueChange={setParentFilter} disabled={loading}>
                  <SelectTrigger
                    id="toolbar-filter-natureza"
                    className="h-11 min-h-[44px] w-full rounded-md border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                    aria-label="Filtrar por natureza pai"
                  >
                    <SelectValue placeholder="Todas as Naturezas" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Todos">Todas as Naturezas</SelectItem>
                    {naturezas.map((n) => (
                      <SelectItem key={n.id} value={n.id}>
                        {n.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Parent filter for Subgrupos */}
            {activeTab === 'subgrupos' && (
              <div className="space-y-1">
                <Label
                  htmlFor="toolbar-filter-grupo"
                  className="text-[11px] text-muted-foreground font-medium"
                >
                  Grupo Pai
                </Label>
                <Select value={parentFilter} onValueChange={setParentFilter} disabled={loading}>
                  <SelectTrigger
                    id="toolbar-filter-grupo"
                    className="h-11 min-h-[44px] w-full rounded-md border-border bg-card pr-8 text-xs focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 focus-visible:rounded-md"
                    aria-label="Filtrar por grupo pai"
                  >
                    <SelectValue placeholder="Todos os Grupos" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Todos">Todos os Grupos</SelectItem>
                    {grupos.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {/* Botão de limpar filtros se busca ou filtro ativo */}
          {(Boolean(searchInput) || parentFilter !== 'Todos') && (
            <div className="flex items-center gap-2 pt-1 border-t border-border/60">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchInput('')
                  setSearch('')
                  setParentFilter('Todos')
                }}
                className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1.5 px-2.5 focus-visible:outline-2 focus-visible:outline-ring"
                aria-label="Limpar filtros"
              >
                <FilterX className="w-3.5 h-3.5" />
                Limpar filtros
              </Button>
            </div>
          )}
        </div>
        {/* TAB: FILIAIS */}
        <TabsContent value="filiais" className="m-0 space-y-4">
          <FiliaisMigrationBanner
            pendingCount={pendingEmpresasCount}
            onSuccess={async () => {
              await refetch()
              await checkPendingEmpresas(filiais)
            }}
          />
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredFiliais.length === 0 ? (
            <EmptyState
              title="Nenhuma filial encontrada"
              desc="Cadastre filiais para gerenciar os destinos dos insumos."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderFiliaisTable
              items={filteredFiliais}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: UNIDADES */}
        <TabsContent value="unidades" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredUnidades.length === 0 ? (
            <EmptyState
              title="Nenhuma unidade de medida encontrada"
              desc="Crie a primeira unidade de medida para gerenciar insumos."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderUnidadesTable
              items={filteredUnidades}
              usage={usage.unidades}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: GRUPOS */}
        <TabsContent value="grupos" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredGrupos.length === 0 ? (
            <EmptyState
              title="Nenhum grupo encontrado"
              desc="Cadastre novos grupos para categorizar os insumos."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderGruposTable
              items={filteredGrupos}
              usage={usage.grupos}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: NATUREZAS */}
        <TabsContent value="naturezas" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredNaturezas.length === 0 ? (
            <EmptyState
              title="Nenhuma natureza encontrada"
              desc="Cadastre as naturezas para classificar itens de estoque."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderNaturezasTable
              items={filteredNaturezas}
              usage={usage.naturezas}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: SUB-NATUREZAS */}
        <TabsContent value="sub_naturezas" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredSubNaturezas.length === 0 ? (
            <EmptyState
              title="Nenhuma sub-natureza encontrada"
              desc="Crie sub-naturezas vinculadas às naturezas já existentes."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderSubNaturezasTable
              items={filteredSubNaturezas}
              usage={usage.sub_naturezas}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: SUBGRUPOS */}
        <TabsContent value="subgrupos" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredSubgrupos.length === 0 ? (
            <EmptyState
              title="Nenhum subgrupo encontrado"
              desc="Crie subgrupos vinculados aos grupos cadastrados."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderSubgruposTable
              items={filteredSubgrupos}
              usage={usage.subgrupos}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: MARCAS */}
        <TabsContent value="marcas" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} />
          ) : filteredMarcas.length === 0 ? (
            <EmptyState
              title="Nenhuma marca encontrada"
              desc="Cadastre marcas para classificar os fabricantes dos insumos."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderMarcasTable
              items={filteredMarcas}
              usage={usage.marcas}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: TIPOS DE FAVORECIDO */}
        <TabsContent value="tipos_favorecido" className="m-0 space-y-4">
          <ErrorBoundary>
            <TipoFavorecidoTabContent
              tipos={tiposFavorecido.tipos}
              loading={tiposFavorecido.loading}
              error={tiposFavorecido.error}
              searchQuery={searchInput}
              onRefetch={tiposFavorecido.refetch}
              onClearSearch={() => {
                setSearchInput('')
                setSearch('')
              }}
              onCreate={openNewDialog}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={async (id, newAtivo) => {
                try {
                  await tiposFavorecido.updateTipo(id, { ativo: newAtivo })
                  styledToast(toast, 'success', 'Status atualizado com sucesso')
                } catch (err) {
                  console.error(err)
                  styledToast(toast, 'error', 'Não foi possível atualizar o status.')
                }
              }}
            />
          </ErrorBoundary>
        </TabsContent>
        {/* TAB: CONTAS DE PGTO */}
        <TabsContent value="contas-pgto" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} tabName="Contas de Pgto" />
          ) : filteredContasPgto.length === 0 ? (
            <EmptyState
              title="Nenhum registro encontrado"
              desc="Cadastre contas de pagamento para gerenciar seus lançamentos."
              onAdd={openNewDialog}
            />
          ) : (
            <RenderContasPagamentoTable
              items={filteredContasPgto}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onDuplicate={handleDuplicateContaPagamento}
              duplicatingId={duplicatingCpId}
              onToggleAtivo={handleToggleAtivo}
            />
          )}
        </TabsContent>
        {/* TAB: FORMAS DE PGTO */}
        <TabsContent value="formas-pgto" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} tabName="Formas de Pagamento" />
          ) : filteredFormasPgto.length === 0 ? (
            <EmptyState
              title="Nenhuma forma de pagamento cadastrada"
              desc="Cadastre formas de pagamento para organizar seus recebimentos e faturas."
              onAdd={openNewDialog}
              actionLabel="Cadastrar"
            />
          ) : (
            <RenderFormasPgtoTable
              items={filteredFormasPgto}
              allItems={formasPgto}
              isSearching={!!search}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
              onReorder={handleReorderFormasPgto}
            />
          )}
        </TabsContent>
        {/* TAB: DOCUMENTOS PADRAO */}
        <TabsContent value="documentos-padrao" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} tabName="Documentos Padrão" />
          ) : filteredDocumentosPadrao.length === 0 ? (
            <EmptyState
              title="Nenhum documento padrão cadastrado"
              desc="Cadastre documentos padrão para padronizar os registros de fornecedores."
              onAdd={openNewDialog}
              actionLabel="Cadastrar"
            />
          ) : (
            <RenderDocumentosPadraoTable
              items={filteredDocumentosPadrao}
              allItems={documentosPadrao}
              isSearching={!!search}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
              onReorder={handleReorderDocumentosPadrao}
            />
          )}
        </TabsContent>
        {/* TAB: CARGOS */}
        <TabsContent value="cargos" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} tabName="Cargos" />
          ) : filteredCargos.length === 0 ? (
            <EmptyState
              title="Nenhum cargo cadastrado"
              desc="Cadastre cargos para organizar a função dos funcionários."
              onAdd={openNewDialog}
              actionLabel="Cadastrar"
            />
          ) : (
            <RenderCargosTable
              items={filteredCargos}
              allItems={cargos}
              isSearching={!!search}
              onEdit={openEditDialog}
              onDelete={setDeleteTarget}
              onToggleAtivo={handleToggleAtivo}
              onReorder={handleReorderCargos}
            />
          )}
        </TabsContent>
        {/* TAB: CONFERENTES */}{' '}
        <TabsContent value="conferentes" className="m-0 space-y-4">
          {loading ? (
            <SkeletonList />
          ) : error ? (
            <ErrorState refetch={refetch} tabName="Conferentes" />
          ) : filteredConferentes.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 bg-card rounded-xl border border-border text-center">
              <FolderTree className="w-10 h-10 text-muted-foreground" />
              <h3 className="text-base font-semibold text-foreground">
                Nenhum conferente encontrado
              </h3>
              <p className="text-xs text-muted-foreground max-w-sm">
                Conferentes são espelhados automaticamente a partir de favorecidos ativos com perfil
                de Funcionário.
              </p>
            </div>
          ) : (
            <RenderConferentesTable
              items={filteredConferentes}
              onToggleHabilitado={async (conferente) => {
                const novoHabilitado = conferente.habilitado === false ? true : false
                try {
                  await updateConferente(conferente.id, { habilitado: novoHabilitado })
                } catch (err) {
                  console.error('Erro ao atualizar conferente:', err)
                  styledToast(
                    toast,
                    'error',
                    'Não foi possível atualizar o conferente',
                    <button
                      type="button"
                      onClick={() => {
                        updateConferente(conferente.id, { habilitado: novoHabilitado }).catch(
                          () => {
                            styledToast(toast, 'error', 'Não foi possível atualizar o conferente')
                          },
                        )
                      }}
                      className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
                    >
                      Tentar novamente
                    </button>,
                  )
                  throw err
                }
              }}
            />
          )}
        </TabsContent>
        {/* TAB: TIPO DE OPERACAO */}
        <TabsContent value="tipo_operacao" className="m-0 space-y-4">
          <ErrorBoundary>
            <CadastrosGeraisTabContent
              tipo="tipo_operacao"
              tituloAba="Tipo de Operação"
              items={cadastrosGerais.tiposOperacao}
              loading={cadastrosGerais.loading}
              error={cadastrosGerais.error}
              searchQuery={searchInput}
              onRefetch={cadastrosGerais.refetch}
              onCreate={async (nome) => {
                await cadastrosGerais.createItem({ tipo: 'tipo_operacao', nome })
              }}
              onToggleAtivo={async (item) => {
                await cadastrosGerais.toggleAtivo(item)
              }}
              isModalOpen={activeTab === 'tipo_operacao' ? cadastrosGeraisModalOpen : false}
              onCloseModal={() => setCadastrosGeraisModalOpen(false)}
              onOpenModal={() => setCadastrosGeraisModalOpen(true)}
            />
          </ErrorBoundary>
        </TabsContent>
        {/* TAB: MODALIDADE */}
        <TabsContent value="modalidade" className="m-0 space-y-4">
          <ErrorBoundary>
            <CadastrosGeraisTabContent
              tipo="modalidade"
              tituloAba="Modalidade"
              items={cadastrosGerais.modalidades}
              loading={cadastrosGerais.loading}
              error={cadastrosGerais.error}
              searchQuery={searchInput}
              onRefetch={cadastrosGerais.refetch}
              onCreate={async (nome) => {
                await cadastrosGerais.createItem({ tipo: 'modalidade', nome })
              }}
              onToggleAtivo={async (item) => {
                await cadastrosGerais.toggleAtivo(item)
              }}
              isModalOpen={activeTab === 'modalidade' ? cadastrosGeraisModalOpen : false}
              onCloseModal={() => setCadastrosGeraisModalOpen(false)}
              onOpenModal={() => setCadastrosGeraisModalOpen(true)}
            />
          </ErrorBoundary>
        </TabsContent>
        {/* TAB: BANDEIRA */}
        <TabsContent value="bandeira" className="m-0 space-y-4">
          <ErrorBoundary>
            <CadastrosGeraisTabContent
              tipo="bandeira"
              tituloAba="Bandeira"
              items={cadastrosGerais.bandeiras}
              loading={cadastrosGerais.loading}
              error={cadastrosGerais.error}
              searchQuery={searchInput}
              onRefetch={cadastrosGerais.refetch}
              onCreate={async (nome) => {
                await cadastrosGerais.createItem({ tipo: 'bandeira', nome })
              }}
              onToggleAtivo={async (item) => {
                await cadastrosGerais.toggleAtivo(item)
              }}
              isModalOpen={activeTab === 'bandeira' ? cadastrosGeraisModalOpen : false}
              onCloseModal={() => setCadastrosGeraisModalOpen(false)}
              onOpenModal={() => setCadastrosGeraisModalOpen(true)}
            />
          </ErrorBoundary>
        </TabsContent>
        {/* TAB: CANAL DE VENDAS */}
        <TabsContent value="canal" className="m-0 space-y-4">
          <ErrorBoundary>
            <CadastrosGeraisTabContent
              tipo="canal"
              tituloAba="Canal de Vendas"
              items={cadastrosGerais.canais}
              loading={cadastrosGerais.loading}
              error={cadastrosGerais.error}
              searchQuery={searchInput}
              onRefetch={cadastrosGerais.refetch}
              onCreate={async (nome) => {
                await cadastrosGerais.createItem({ tipo: 'canal', nome })
              }}
              onToggleAtivo={async (item) => {
                await cadastrosGerais.toggleAtivo(item)
              }}
              isModalOpen={activeTab === 'canal' ? cadastrosGeraisModalOpen : false}
              onCloseModal={() => setCadastrosGeraisModalOpen(false)}
              onOpenModal={() => setCadastrosGeraisModalOpen(true)}
            />
          </ErrorBoundary>
        </TabsContent>
      </Tabs>

      {/* FILIAIS EXPANDED FORM PANEL */}
      <FilialFormPanel
        open={filialDialogOpen}
        onOpenChange={setFilialDialogOpen}
        filial={editingFilial}
        filiaisList={filiais}
        allContas={contasPagamento}
        loading={loading}
        onSave={handleSaveFilialExpanded}
      />

      {/* CREATE / EDIT DIALOG */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
        <DialogContent
          className={`${
            activeTab === 'contas-pgto'
              ? 'sm:max-w-4xl max-h-[90vh] overflow-y-auto'
              : 'sm:max-w-[480px]'
          } bg-card rounded-xl shadow-2xl p-6 border border-border animate-in fade-in duration-200`}
        >
          <DialogHeader className="pb-3 border-b border-border">
            <DialogTitle className="text-lg font-bold text-foreground">
              {editingItem ? 'Editar' : 'Novo'}{' '}
              {activeTab === 'filiais'
                ? 'Filial'
                : activeTab === 'unidades'
                  ? 'Unidade de Medida'
                  : activeTab === 'grupos'
                    ? 'Grupo'
                    : activeTab === 'naturezas'
                      ? 'Natureza'
                      : activeTab === 'sub_naturezas'
                        ? 'Sub-natureza'
                        : activeTab === 'subgrupos'
                          ? 'Subgrupo'
                          : activeTab === 'marcas'
                            ? 'Marca'
                            : activeTab === 'tipos_favorecido'
                              ? 'Tipo de Favorecido'
                              : activeTab === 'contas-pgto'
                                ? 'Conta de Pagamento'
                                : activeTab === 'formas-pgto'
                                  ? 'Forma de Pagamento'
                                  : activeTab === 'documentos-padrao'
                                    ? 'Documento Padrao'
                                    : activeTab === 'cargos'
                                      ? 'Cargo'
                                      : 'Conferente'}{' '}
            </DialogTitle>{' '}
          </DialogHeader>

          <form onSubmit={handleSaveForm} className="space-y-4 pt-3">
            {activeTab === 'unidades' && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="sigla" className="text-xs font-semibold">
                      Sigla * (max 5)
                    </Label>
                    <Input
                      id="sigla"
                      maxLength={5}
                      required
                      value={formSigla}
                      onChange={(e) => setFormSigla(e.target.value.toUpperCase())}
                      placeholder="Ex: KG, UN"
                      className={`h-10 text-sm font-mono uppercase ${focusCls}`}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tipo" className="text-xs font-semibold">
                      Tipo
                    </Label>
                    <Select
                      value={formTipo}
                      onValueChange={(val) => setFormTipo(val as TipoUnidadeMedida)}
                    >
                      <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TIPO_UNIDADE_OPTIONS.map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Quilograma"
                    className={`h-10 text-sm ${focusCls}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="desc" className="text-xs font-semibold">
                    Descrição
                  </Label>
                  <Textarea
                    id="desc"
                    rows={2}
                    value={formDescricao}
                    onChange={(e) => setFormDescricao(e.target.value)}
                    placeholder="Observações adicionais..."
                    className={`text-sm ${focusCls}`}
                  />
                </div>
              </>
            )}

            {(activeTab === 'grupos' || activeTab === 'naturezas') && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Laticínios, Alimentos..."
                    className={`h-10 text-sm ${focusCls}`}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="desc" className="text-xs font-semibold">
                    Descrição
                  </Label>
                  <Textarea
                    id="desc"
                    rows={3}
                    value={formDescricao}
                    onChange={(e) => setFormDescricao(e.target.value)}
                    placeholder="Descrição opcional..."
                    className={`text-sm ${focusCls}`}
                  />
                </div>
              </>
            )}

            {activeTab === 'sub_naturezas' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="parentNat" className="text-xs font-semibold">
                    Natureza Pai *
                  </Label>
                  <Select value={formParentId} onValueChange={setFormParentId}>
                    <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                      <SelectValue placeholder="Selecione a Natureza" />
                    </SelectTrigger>
                    <SelectContent>
                      {naturezas.map((n) => (
                        <SelectItem key={n.id} value={n.id}>
                          {n.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nome" className="text-xs font-semibold">
                    Nome da Sub-natureza *
                  </Label>
                  <Input
                    id="nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Matéria-prima"
                    className={`h-10 text-sm ${focusCls}`}
                  />
                </div>
              </>
            )}

            {activeTab === 'subgrupos' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="parentGrp" className="text-xs font-semibold">
                    Grupo Pai *
                  </Label>
                  <Select value={formParentId} onValueChange={setFormParentId}>
                    <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                      <SelectValue placeholder="Selecione o Grupo" />
                    </SelectTrigger>
                    <SelectContent>
                      {grupos.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nome" className="text-xs font-semibold">
                    Nome do Subgrupo *
                  </Label>
                  <Input
                    id="nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Queijos Especiais"
                    className={`h-10 text-sm ${focusCls}`}
                  />
                </div>
              </>
            )}

            {activeTab === 'marcas' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="nome" className="text-xs font-semibold">
                    Nome da Marca *
                  </Label>
                  <Input
                    id="nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Nestlé, Barilla, Piracanjuba..."
                    className={`h-10 text-sm ${focusCls}`}
                  />
                </div>
              </>
            )}

            {/* CONTAS PGTO FORM */}
            {activeTab === 'contas-pgto' && (
              <div className="space-y-4">
                {submitting && (
                  <div className="space-y-4 animate-pulse">
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-3 w-56" />
                      <div className="grid grid-cols-12 gap-3 pt-2">
                        <Skeleton className="col-span-6 h-10" />
                        <Skeleton className="col-span-6 h-10" />
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 01: Dados da conta */}
                <div className="space-y-3">
                  <div className="border-b border-border pb-2 flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-foreground">01. Dados da conta</h3>
                      <p className="text-xs text-muted-foreground">
                        Identificação e numeração bancária
                      </p>
                    </div>
                    <div className="flex items-center space-x-2 shrink-0 pt-0.5">
                      <Checkbox
                        id="cp-ativo"
                        checked={formAtivo}
                        onCheckedChange={(checked) => setFormAtivo(checked === true)}
                        aria-label="Status Ativo"
                        disabled={submitting}
                        className="focus-visible:ring-[hsl(152_62%_38%_/_0.15)] min-h-[20px] min-w-[20px]"
                      />
                      <Label
                        htmlFor="cp-ativo"
                        aria-label="Status Ativo"
                        className="text-xs font-semibold cursor-pointer select-none"
                      >
                        Status Ativo
                      </Label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    {/* Line A: Nome (6) e Tipo (6) */}
                    <div className="col-span-1 md:col-span-6 space-y-1.5">
                      <Label htmlFor="cp-nome" aria-label="Nome" className="text-xs font-semibold">
                        Nome *
                      </Label>
                      <Input
                        id="cp-nome"
                        aria-label="Nome"
                        required
                        value={formNome}
                        onChange={(e) => setFormNome(e.target.value)}
                        placeholder="Ex: Santander CC"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-6 space-y-1.5">
                      <Label htmlFor="cp-tipo" aria-label="Tipo" className="text-xs font-semibold">
                        Tipo *
                      </Label>
                      <Select
                        value={formCpTipo}
                        onValueChange={(v) => setFormCpTipo(v as TipoContaPagamento)}
                        disabled={submitting}
                      >
                        <SelectTrigger
                          id="cp-tipo"
                          aria-label="Tipo"
                          className={`h-10 text-sm ${focusCls}`}
                        >
                          <SelectValue placeholder="Selecione o Tipo" />
                        </SelectTrigger>
                        <SelectContent>
                          {TIPO_CONTA_PGTO_OPTIONS.map((t) => (
                            <SelectItem key={t} value={t}>
                              {t}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Line B: Banco (6), Agencia (3), Digito (3) */}
                    <div className="col-span-1 md:col-span-6 space-y-1.5">
                      <Label
                        htmlFor="cp-banco"
                        aria-label="Banco"
                        className="text-xs font-semibold"
                      >
                        Banco
                      </Label>
                      <EntityCombobox
                        options={bancosComboboxOptions}
                        value={bancosSelectedOptionValue}
                        onChange={handleSelectBanco}
                        placeholder="Selecione um banco..."
                        loading={bancosLoading}
                        disabled={submitting}
                        ariaLabel="Banco"
                      />
                      {isCustomBanco && (
                        <div className="pt-1">
                          <Input
                            id="cp-banco-custom"
                            aria-label="Banco personalizado"
                            value={formCpBanco}
                            onChange={(e) => setFormCpBanco(e.target.value)}
                            placeholder="Digite o nome do banco..."
                            className={`h-10 text-sm ${focusCls}`}
                            disabled={submitting}
                          />
                        </div>
                      )}
                    </div>

                    <div className="col-span-1 md:col-span-3 space-y-1.5">
                      <Label
                        htmlFor="cp-agencia"
                        aria-label="Agência"
                        className="text-xs font-semibold"
                      >
                        Agência
                      </Label>
                      <Input
                        id="cp-agencia"
                        aria-label="Agência"
                        value={formCpAgencia}
                        onChange={(e) => setFormCpAgencia(e.target.value)}
                        placeholder="Ex: 1234"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-3 space-y-1.5">
                      <Label
                        htmlFor="cp-digito"
                        aria-label="Dígito"
                        className="text-xs font-semibold"
                      >
                        Dígito
                      </Label>
                      <Input
                        id="cp-digito"
                        aria-label="Dígito"
                        value={formCpDigito}
                        onChange={(e) => setFormCpDigito(e.target.value)}
                        placeholder="Ex: 0 ou X"
                        maxLength={5}
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    {/* Line C: Conta (6), Saldo inicial (3), Data saldo inicial (3) */}
                    <div className="col-span-1 md:col-span-6 space-y-1.5">
                      <Label
                        htmlFor="cp-conta"
                        aria-label="Conta"
                        className="text-xs font-semibold"
                      >
                        Conta
                      </Label>
                      <Input
                        id="cp-conta"
                        aria-label="Conta"
                        value={formCpConta}
                        onChange={(e) => setFormCpConta(e.target.value)}
                        placeholder="Ex: 56789"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-3 space-y-1.5">
                      <Label
                        htmlFor="cp-saldo-inicial"
                        aria-label="Saldo Inicial"
                        className="text-xs font-semibold"
                      >
                        Saldo inicial
                      </Label>
                      <Input
                        id="cp-saldo-inicial"
                        type="text"
                        inputMode="numeric"
                        aria-label="Saldo Inicial"
                        value={formCpSaldoInicialDisplay}
                        onChange={(e) => {
                          const rawDigits = e.target.value.replace(/\D/g, '')
                          if (!rawDigits) {
                            setFormCpSaldoInicial(null)
                            setFormCpSaldoInicialDisplay('')
                            return
                          }
                          const formatted = digitsToCurrencyString(rawDigits)
                          setFormCpSaldoInicialDisplay(formatted)
                          const parsed = parseCurrencyBR(formatted)
                          setFormCpSaldoInicial(parsed)
                        }}
                        onFocus={(e) => e.target.select()}
                        onBlur={() => {
                          if (formCpSaldoInicial != null && !isNaN(formCpSaldoInicial)) {
                            setFormCpSaldoInicialDisplay(formatCurrencyBR(formCpSaldoInicial))
                          } else {
                            setFormCpSaldoInicialDisplay('')
                          }
                        }}
                        placeholder="R$ 0,00"
                        className={`h-10 text-sm text-right ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-3 space-y-1.5">
                      <Label
                        htmlFor="cp-data-saldo-inicial"
                        aria-label="Data saldo inicial"
                        className="text-xs font-semibold"
                      >
                        Data saldo inicial
                      </Label>
                      <Input
                        id="cp-data-saldo-inicial"
                        type="date"
                        aria-label="Data saldo inicial"
                        value={formCpDataSaldoInicial}
                        onChange={(e) => setFormCpDataSaldoInicial(e.target.value)}
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    {/* Line D: Limite (4), Dia de vencimento (2), Dia de fechamento (2), Codigo externo (4) */}
                    <div className="col-span-1 md:col-span-4 space-y-1.5">
                      <Label
                        htmlFor="cp-limite"
                        aria-label="Limite em Reais"
                        className="text-xs font-semibold"
                      >
                        Limite
                      </Label>
                      <Input
                        id="cp-limite"
                        type="text"
                        inputMode="numeric"
                        aria-label="Limite em Reais"
                        value={formCpLimiteDisplay}
                        onChange={(e) => {
                          const rawDigits = e.target.value.replace(/\D/g, '')
                          if (!rawDigits) {
                            setFormCpLimite(null)
                            setFormCpLimiteDisplay('')
                            return
                          }
                          const formatted = digitsToCurrencyString(rawDigits)
                          setFormCpLimiteDisplay(formatted)
                          const parsed = parseCurrencyBR(formatted)
                          setFormCpLimite(parsed)
                        }}
                        onFocus={(e) => e.target.select()}
                        onBlur={() => {
                          if (formCpLimite != null && !isNaN(formCpLimite)) {
                            setFormCpLimiteDisplay(formatCurrencyBR(formCpLimite))
                          } else {
                            setFormCpLimiteDisplay('')
                          }
                        }}
                        placeholder="R$ 0,00"
                        className={`h-10 text-sm text-right ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-2 space-y-1.5">
                      <Label
                        htmlFor="cp-dia-venc"
                        aria-label="Dia de vencimento"
                        className="text-xs font-semibold"
                      >
                        Dia vencimento
                      </Label>
                      <Input
                        id="cp-dia-venc"
                        type="number"
                        min={1}
                        max={31}
                        aria-label="Dia de vencimento"
                        value={formCpDiaVencimento}
                        onChange={(e) => setFormCpDiaVencimento(e.target.value)}
                        placeholder="1 a 31"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-2 space-y-1.5">
                      <Label
                        htmlFor="cp-dia-fech"
                        aria-label="Dia de fechamento"
                        className="text-xs font-semibold"
                      >
                        Dia fechamento
                      </Label>
                      <Input
                        id="cp-dia-fech"
                        type="number"
                        min={1}
                        max={31}
                        aria-label="Dia de fechamento"
                        value={formCpDiaFechamento}
                        onChange={(e) => setFormCpDiaFechamento(e.target.value)}
                        placeholder="1 a 31"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-4 space-y-1.5">
                      <Label
                        htmlFor="cp-cod-externo"
                        aria-label="Código externo"
                        className="text-xs font-semibold"
                      >
                        Código externo
                      </Label>
                      <Input
                        id="cp-cod-externo"
                        aria-label="Código externo"
                        value={formCpCodigoExterno}
                        onChange={(e) => setFormCpCodigoExterno(e.target.value)}
                        placeholder="Ex: 101"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 02: Titular e recebimento */}
                <div className="space-y-3">
                  <div className="border-b border-border pb-2">
                    <h3 className="text-sm font-bold text-foreground">02. Titular e recebimento</h3>
                    <p className="text-xs text-muted-foreground">Titular, chaves e integração</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    {/* Line A: Titular (8) e Integracao bancaria (4) */}
                    <div className="col-span-1 md:col-span-8 space-y-1.5">
                      <Label
                        htmlFor="cp-titular"
                        aria-label="Titular"
                        className="text-xs font-semibold"
                      >
                        Titular
                      </Label>
                      <Input
                        id="cp-titular"
                        aria-label="Titular"
                        value={formCpTitular}
                        onChange={(e) => setFormCpTitular(e.target.value)}
                        placeholder="Ex: Razão Social ou Nome do Titular"
                        className={`h-10 text-sm ${focusCls}`}
                        disabled={submitting}
                      />
                    </div>

                    <div className="col-span-1 md:col-span-4 space-y-1.5">
                      <Label
                        htmlFor="cp-integracao"
                        aria-label="Integração bancária"
                        className="text-xs font-semibold"
                      >
                        Integração bancária
                      </Label>
                      <Select
                        value={formCpIntegracaoBancaria}
                        onValueChange={(v) =>
                          setFormCpIntegracaoBancaria(v as IntegracaoBancariaTipo)
                        }
                        disabled={submitting}
                      >
                        <SelectTrigger
                          id="cp-integracao"
                          aria-label="Integração bancária"
                          className={`h-10 text-sm ${focusCls}`}
                        >
                          <SelectValue placeholder="Selecione a integração" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="Nenhuma">Nenhuma</SelectItem>
                          <SelectItem value="F360">F360</SelectItem>
                          <SelectItem value="Mogo">Mogo</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Line B: Chaves PIX block (12) */}
                    <div className="col-span-1 md:col-span-12 space-y-2">
                      <Label aria-label="Chaves PIX" className="text-xs font-semibold">
                        Chaves PIX
                      </Label>

                      {pixValidationError && (
                        <p className="text-xs text-destructive font-medium flex items-center gap-1.5">
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                          {pixValidationError}
                        </p>
                      )}

                      <div className="flex items-center gap-2">
                        {formCpChavesPix.length === 0 ? (
                          <div className="flex-1 rounded-lg border border-dashed border-border bg-muted/30 p-3 text-center">
                            <p className="text-xs text-muted-foreground">
                              Nenhuma chave PIX cadastrada
                            </p>
                          </div>
                        ) : (
                          <div className="flex-1 min-w-0 space-y-2">
                            {formCpChavesPix.map((item, idx) => (
                              <div
                                key={idx}
                                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-2 rounded-lg bg-muted/20 border border-border"
                              >
                                <div className="w-full sm:w-40 shrink-0">
                                  <Select
                                    value={item.tipo}
                                    disabled={submitting}
                                    onValueChange={(val) => {
                                      setFormCpChavesPix((prev) =>
                                        prev.map((k, i) => (i === idx ? { ...k, tipo: val } : k)),
                                      )
                                      setPixValidationError(null)
                                    }}
                                  >
                                    <SelectTrigger
                                      aria-label={`Tipo da chave PIX ${idx + 1}`}
                                      className={`h-10 text-xs ${focusCls}`}
                                    >
                                      <SelectValue placeholder="Tipo de Chave" />
                                    </SelectTrigger>
                                    <SelectContent>
                                      <SelectItem value="CPF">CPF</SelectItem>
                                      <SelectItem value="CNPJ">CNPJ</SelectItem>
                                      <SelectItem value="Email">Email</SelectItem>
                                      <SelectItem value="Telefone">Telefone</SelectItem>
                                      <SelectItem value="Aleatoria">Aleatória</SelectItem>
                                    </SelectContent>
                                  </Select>
                                </div>

                                <div className="flex-1 min-w-0 max-w-md">
                                  <Input
                                    aria-label={`Valor da chave PIX ${idx + 1}`}
                                    value={item.chave}
                                    disabled={submitting}
                                    placeholder={
                                      item.tipo === 'CPF'
                                        ? '000.000.000-00'
                                        : item.tipo === 'CNPJ'
                                          ? '00.000.000/0000-00'
                                          : item.tipo === 'Email'
                                            ? 'exemplo@dominio.com'
                                            : item.tipo === 'Telefone'
                                              ? '+55 11 99999-9999'
                                              : 'Chave aleatória EVP'
                                    }
                                    onChange={(e) => {
                                      const nextVal = e.target.value
                                      setFormCpChavesPix((prev) =>
                                        prev.map((k, i) =>
                                          i === idx ? { ...k, chave: nextVal } : k,
                                        ),
                                      )
                                      setPixValidationError(null)
                                    }}
                                    className={`h-10 text-xs ${focusCls}`}
                                  />
                                </div>

                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  disabled={submitting}
                                  aria-label={`Remover chave PIX ${idx + 1}`}
                                  onClick={() => {
                                    setFormCpChavesPix((prev) => prev.filter((_, i) => i !== idx))
                                    setPixValidationError(null)
                                  }}
                                  className="min-h-[44px] min-w-[44px] h-10 w-10 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 shrink-0 self-end sm:self-center"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        )}

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={submitting}
                          onClick={() => {
                            setFormCpChavesPix((prev) => [...prev, { tipo: 'CPF', chave: '' }])
                            setPixValidationError(null)
                          }}
                          className="h-8 text-xs font-semibold gap-1.5 border-dashed border-border hover:bg-muted shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Adicionar chave PIX
                        </Button>
                      </div>
                    </div>

                    {/* Line B cont.: Filiais que usam esta conta select (12) */}
                    <div className="col-span-1 md:col-span-12 space-y-1.5">
                      <Label
                        aria-label="Filiais que usam esta conta"
                        className="text-xs font-semibold"
                      >
                        Filiais que usam esta conta
                      </Label>
                      <Popover>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            aria-label="Filiais que usam esta conta"
                            className={`h-10 w-full justify-between text-sm font-normal ${focusCls}`}
                            disabled={submitting}
                          >
                            <span className="truncate">
                              {formCpFiliais.length === 0
                                ? 'Nenhuma filial selecionada'
                                : formCpFiliais.length === 1
                                  ? filiais.find((f) => f.id === formCpFiliais[0])?.nome ||
                                    '1 filial'
                                  : `${formCpFiliais.length} filiais selecionadas`}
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
                                Nenhuma filial cadastrada.
                              </p>
                            ) : (
                              filiais.map((f) => {
                                const checked = formCpFiliais.includes(f.id)
                                return (
                                  <label
                                    key={f.id}
                                    className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px] text-xs text-foreground select-none"
                                  >
                                    <Checkbox
                                      checked={checked}
                                      aria-label={f.nome}
                                      onCheckedChange={() => {
                                        setFormCpFiliais((prev) =>
                                          prev.includes(f.id)
                                            ? prev.filter((id) => id !== f.id)
                                            : [...prev, f.id],
                                        )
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
                </div>
              </div>
            )}

            {/* FORMAS DE PGTO FORM */}
            {activeTab === 'formas-pgto' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="fp-nome" aria-label="Nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="fp-nome"
                    aria-label="Nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Cartao Credito Visa"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Cor */}
                <div className="space-y-1.5">
                  <Label htmlFor="fp-cor" aria-label="Cor" className="text-xs font-semibold">
                    Cor *
                  </Label>
                  <div className="flex items-center gap-3">
                    <div
                      className="w-10 h-10 rounded-lg border border-border shadow-xs shrink-0 transition-colors"
                      style={{ backgroundColor: formFpCor || '#3B82F6' }}
                      aria-hidden="true"
                    />
                    <input
                      id="fp-cor"
                      type="color"
                      aria-label="Cor"
                      required
                      value={formFpCor || '#3B82F6'}
                      onChange={(e) => setFormFpCor(e.target.value)}
                      disabled={submitting}
                      className="h-10 w-16 p-1 rounded-lg border border-border bg-card cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                    />
                    <span className="text-xs font-mono text-muted-foreground">
                      {formFpCor || '#3B82F6'}
                    </span>
                  </div>
                </div>

                {/* Ordem */}
                <div className="space-y-1.5">
                  <Label htmlFor="fp-ordem" aria-label="Ordem" className="text-xs font-semibold">
                    Ordem *
                  </Label>
                  <Input
                    id="fp-ordem"
                    type="number"
                    aria-label="Ordem"
                    required
                    value={formFpOrdem}
                    onChange={(e) => setFormFpOrdem(e.target.value)}
                    placeholder="Ex: 1"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Bandeira: SÓ aparece quando o Nome contém "Credito" ou "Debito" (case-insensitive) */}
                {/credito|debito/i.test(formNome) && (
                  <div className="space-y-1.5">
                    <Label
                      htmlFor="fp-bandeira"
                      aria-label="Bandeira"
                      className="text-xs font-semibold"
                    >
                      Bandeira
                    </Label>
                    <Select
                      value={formFpBandeira || '__NONE__'}
                      onValueChange={(v) =>
                        setFormFpBandeira(v === '__NONE__' ? '' : (v as BandeiraFormaPgto))
                      }
                      disabled={submitting}
                    >
                      <SelectTrigger
                        id="fp-bandeira"
                        aria-label="Bandeira"
                        className={`h-10 text-sm ${focusCls}`}
                      >
                        <SelectValue placeholder="Selecione a Bandeira" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__NONE__">(Nenhuma)</SelectItem>
                        {BANDEIRA_FORMA_PGTO_OPTIONS.map((b) => (
                          <SelectItem key={b} value={b}>
                            {b}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}

                {/* Dias Fechamento: SÓ aparece quando o Nome contém "Credito" (case-insensitive) */}
                {/credito/i.test(formNome) && (
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <Label
                        htmlFor="fp-dias-fech"
                        aria-label="Dias antes do Vcto"
                        className="text-xs font-semibold"
                      >
                        Dias antes do Vcto
                      </Label>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              aria-label="Info sobre dias antes do vencimento"
                              className="text-muted-foreground hover:text-foreground inline-flex items-center"
                            >
                              <Info className="w-3.5 h-3.5" />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            <p className="text-xs max-w-xs">
                              Numero de dias antes do vencimento que o ciclo de faturamento fecha
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <Input
                      id="fp-dias-fech"
                      type="number"
                      aria-label="Dias antes do Vcto"
                      value={formFpDiasFechamento}
                      onChange={(e) => setFormFpDiasFechamento(e.target.value)}
                      placeholder="Ex: 7"
                      className={`h-10 text-sm ${focusCls}`}
                      disabled={submitting}
                    />
                  </div>
                )}

                {/* Contas Compativeis: multi-select relation para contas_pagamento */}
                <div className="space-y-1.5">
                  <Label aria-label="Contas Compativeis" className="text-xs font-semibold">
                    Contas Compativeis
                  </Label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        aria-label="Contas Compativeis"
                        className={`h-10 w-full justify-between text-sm font-normal ${focusCls}`}
                        disabled={submitting}
                      >
                        <span className="truncate">
                          {formFpContasCompativeis.length === 0
                            ? 'Todas as contas (compatível com todas)'
                            : formFpContasCompativeis.length === 1
                              ? contasPagamento.find((cp) => cp.id === formFpContasCompativeis[0])
                                  ?.nome || '1 conta selecionada'
                              : `${formFpContasCompativeis.length} contas selecionadas`}
                        </span>
                        <ChevronDown className="w-4 h-4 opacity-50 shrink-0" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-80 p-2 bg-popover border border-border rounded-lg shadow-lg"
                      align="start"
                    >
                      <div className="max-h-56 overflow-y-auto space-y-1">
                        {contasPagamento.filter((cp) => cp.ativo).length === 0 ? (
                          <p className="text-xs text-muted-foreground p-2">
                            Nenhuma conta de pagamento ativa.
                          </p>
                        ) : (
                          contasPagamento
                            .filter((cp) => cp.ativo)
                            .map((cp) => {
                              const checked = formFpContasCompativeis.includes(cp.id)
                              return (
                                <label
                                  key={cp.id}
                                  className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-muted cursor-pointer min-h-[44px] text-xs text-foreground select-none"
                                >
                                  <Checkbox
                                    checked={checked}
                                    aria-label={cp.nome}
                                    onCheckedChange={() => {
                                      setFormFpContasCompativeis((prev) =>
                                        prev.includes(cp.id)
                                          ? prev.filter((id) => id !== cp.id)
                                          : [...prev, cp.id],
                                      )
                                    }}
                                  />
                                  <div className="truncate flex flex-col">
                                    <span className="font-medium text-foreground">{cp.nome}</span>
                                    <span className="text-[10px] text-muted-foreground">
                                      {cp.tipo} {cp.banco ? `· ${cp.banco}` : ''}
                                    </span>
                                  </div>
                                </label>
                              )
                            })
                        )}
                      </div>
                    </PopoverContent>
                  </Popover>
                </div>

                {/* Ativo: toggle, obrigatório, default true */}
                <div className="flex items-center space-x-2 pt-2">
                  <Checkbox
                    id="fp-ativo"
                    checked={formAtivo}
                    onCheckedChange={(checked) => setFormAtivo(checked === true)}
                    aria-label="Ativo"
                    className="focus-visible:ring-[hsl(152_62%_38%_/_0.15)]"
                  />
                  <Label
                    htmlFor="fp-ativo"
                    aria-label="Ativo"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Ativo
                  </Label>
                </div>
              </>
            )}

            {/* DOCUMENTOS PADRAO FORM */}
            {activeTab === 'documentos-padrao' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="dp-nome" aria-label="Nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="dp-nome"
                    aria-label="Nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Nota Fiscal"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Ordem */}
                <div className="space-y-1.5">
                  <Label htmlFor="dp-ordem" aria-label="Ordem" className="text-xs font-semibold">
                    Ordem *
                  </Label>
                  <Input
                    id="dp-ordem"
                    type="number"
                    aria-label="Ordem"
                    required
                    value={formDpOrdem}
                    onChange={(e) => setFormDpOrdem(e.target.value)}
                    placeholder="Ex: 1"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Ativo: switch */}
                <div className="flex items-center space-x-2 pt-2">
                  <Switch
                    id="dp-ativo"
                    checked={formAtivo}
                    onCheckedChange={(checked) => setFormAtivo(checked)}
                    aria-label="Ativo"
                    disabled={submitting}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                  />
                  <Label
                    htmlFor="dp-ativo"
                    aria-label="Ativo"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Ativo
                  </Label>
                </div>
              </>
            )}

            {/* CARGOS FORM */}
            {activeTab === 'cargos' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="cg-nome" aria-label="Nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="cg-nome"
                    aria-label="Nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Cozinheiro"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Ordem */}
                <div className="space-y-1.5">
                  <Label htmlFor="cg-ordem" aria-label="Ordem" className="text-xs font-semibold">
                    Ordem *
                  </Label>
                  <Input
                    id="cg-ordem"
                    type="number"
                    aria-label="Ordem"
                    required
                    value={formCargoOrdem}
                    onChange={(e) => setFormCargoOrdem(e.target.value)}
                    placeholder="Ex: 1"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                {/* Ativo: switch */}
                <div className="flex items-center space-x-2 pt-2">
                  <Switch
                    id="cg-ativo"
                    checked={formAtivo}
                    onCheckedChange={(checked) => setFormAtivo(checked)}
                    aria-label="Ativo"
                    disabled={submitting}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                  />
                  <Label
                    htmlFor="cg-ativo"
                    aria-label="Ativo"
                    className="text-xs font-semibold cursor-pointer"
                  >
                    Ativo
                  </Label>
                </div>
              </>
            )}

            {activeTab === 'tipos_favorecido' && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="tf-nome" className="text-xs font-semibold">
                    Nome *
                  </Label>
                  <Input
                    id="tf-nome"
                    required
                    value={formNome}
                    onChange={(e) => setFormNome(e.target.value)}
                    placeholder="Ex: Transportador"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tf-desc" className="text-xs font-semibold">
                    Descrição
                  </Label>
                  <Input
                    id="tf-desc"
                    value={formDescricao}
                    onChange={(e) => setFormDescricao(e.target.value)}
                    placeholder="Ex: Prestador de serviços de logística"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Cor *</Label>
                  <Select
                    value={formTfCor || undefined}
                    onValueChange={(v) => setFormTfCor(v as CorFavorecido | '')}
                    disabled={submitting}
                  >
                    <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                      <span className="flex items-center gap-2">
                        {formTfCor && (
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${COR_DOT[formTfCor]}`}
                            aria-hidden="true"
                          />
                        )}
                        <span className={formTfCor ? '' : 'text-muted-foreground'}>
                          {formTfCor || 'Selecione uma cor'}
                        </span>
                      </span>
                    </SelectTrigger>
                    <SelectContent>
                      {COR_FAVORECIDO_OPTIONS.map((c) => (
                        <SelectItem key={c} value={c}>
                          <span className="flex items-center gap-2">
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${COR_DOT[c]}`}
                              aria-hidden="true"
                            />
                            {c}
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tf-ordem" className="text-xs font-semibold">
                    Ordem
                  </Label>
                  <Input
                    id="tf-ordem"
                    type="number"
                    value={formTfOrdem}
                    onChange={(e) => setFormTfOrdem(e.target.value)}
                    placeholder="Ex: 4"
                    className={`h-10 text-sm ${focusCls}`}
                    disabled={submitting}
                  />
                </div>
              </>
            )}

            {activeTab !== 'contas-pgto' &&
              activeTab !== 'formas-pgto' &&
              activeTab !== 'conferentes' && (
                <div className="flex items-center justify-between pt-2">
                  <Label htmlFor="ativo" className="text-xs font-semibold cursor-pointer">
                    Ativo
                  </Label>
                  <Switch id="ativo" checked={formAtivo} onCheckedChange={(v) => setFormAtivo(v)} />
                </div>
              )}

            <DialogFooter className="pt-4 border-t border-border gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={submitting}
                className="h-10 rounded-lg border-border"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  activeTab === 'unidades'
                    ? formSigla.trim() === '' || formNome.trim() === '' || submitting
                    : activeTab === 'tipos_favorecido'
                      ? formNome.trim() === '' || !formTfCor || submitting
                      : activeTab === 'contas-pgto' ||
                          activeTab === 'formas-pgto' ||
                          activeTab === 'documentos-padrao' ||
                          activeTab === 'cargos' ||
                          activeTab === 'conferentes'
                        ? formNome.trim() === '' || submitting
                        : submitting
                }
                className="h-10 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* DELETE CONFIRMATION DIALOG */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent className="bg-card border border-border rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-foreground">
              Excluir cadastro?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground">
              Esta ação removerá permanentemente o item &quot;
              {deleteTarget?.nome || deleteTarget?.sigla}&quot;. Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel disabled={deleting} className="h-10 rounded-lg border-border">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteConfirm}
              disabled={deleting}
              className="h-10 rounded-lg bg-destructive text-white hover:bg-destructive/90 font-semibold gap-2"
            >
              {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </main>
  )
}

function RenderFormasPgtoTable({
  items,
  allItems,
  isSearching,
  onEdit,
  onDelete,
  onToggleAtivo,
  onReorder,
}: {
  items: FormaPgto[]
  allItems: FormaPgto[]
  isSearching: boolean
  onEdit: (item: FormaPgto) => void
  onDelete: (item: FormaPgto) => void
  onToggleAtivo: (item: FormaPgto, val: boolean) => void
  onReorder: (newOrder: FormaPgto[]) => Promise<void>
}) {
  // Estado local para reordenação com feedback em tempo real
  const [localItems, setLocalItems] = useState<FormaPgto[]>(items)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<'above' | 'below' | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  // Sincronizar localItems quando items mudarem externamente (e não estiver arrastando)
  useEffect(() => {
    if (!draggedId) {
      setLocalItems(items)
    }
  }, [items, draggedId])

  // Refs para touch drag
  const tableContainerRef = useRef<HTMLDivElement | null>(null)
  const touchStateRef = useRef<{
    activeId: string | null
    isMobile: boolean
    initialY: number
  }>({ activeId: null, isMobile: false, initialY: 0 })

  const isDragging = draggedId !== null

  // Reordena localmente e dispara onReorder ao soltar
  const executeReorder = async (
    sourceId: string,
    targetId: string,
    position: 'above' | 'below',
  ) => {
    if (sourceId === targetId) return

    const sourceIndex = localItems.findIndex((it) => it.id === sourceId)
    const targetIndex = localItems.findIndex((it) => it.id === targetId)
    if (sourceIndex === -1 || targetIndex === -1) return

    const list = [...localItems]
    const [moved] = list.splice(sourceIndex, 1)
    if (!moved) return

    let insertIndex = targetIndex
    if (sourceIndex < targetIndex) {
      insertIndex = position === 'above' ? targetIndex - 1 : targetIndex
    } else {
      insertIndex = position === 'below' ? targetIndex + 1 : targetIndex
    }
    insertIndex = Math.max(0, Math.min(insertIndex, list.length))
    list.splice(insertIndex, 0, moved)

    // Recalcular campo ordem sequencial (1..N)
    const reordered = list.map((it, idx) => ({
      ...it,
      ordem: idx + 1,
    }))

    // Se estiver filtrando/buscando, reflita a nova ordem relativa em allItems
    let finalFullList = reordered
    if (isSearching) {
      const remaining = allItems.filter((it) => !reordered.some((r) => r.id === it.id))
      finalFullList = [...reordered, ...remaining].map((it, idx) => ({
        ...it,
        ordem: idx + 1,
      }))
    }

    setLocalItems(reordered)
    setIsSaving(true)
    try {
      await onReorder(finalFullList)
    } finally {
      setIsSaving(false)
    }
  }

  // Teclado: mover item para cima ou para baixo (Alt+ArrowUp / Alt+ArrowDown)
  const handleKeyDownMove = async (
    e: React.KeyboardEvent,
    item: FormaPgto,
    currentIndex: number,
  ) => {
    if (isSaving) return
    const isUp = (e.altKey && e.key === 'ArrowUp') || e.key === 'PageUp'
    const isDown = (e.altKey && e.key === 'ArrowDown') || e.key === 'PageDown'
    if (!isUp && !isDown) return

    e.preventDefault()
    const targetIndex = isUp ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= localItems.length) return

    const targetItem = localItems[targetIndex]
    await executeReorder(item.id, targetItem.id, isUp ? 'above' : 'below')
  }

  // HTML5 Drag handlers para desktop
  const handleDragStart = (e: React.DragEvent<HTMLElement>, id: string) => {
    if (isSaving) {
      e.preventDefault()
      return
    }
    setDraggedId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }

  const handleDragOver = (e: React.DragEvent<HTMLElement>, id: string) => {
    e.preventDefault()
    if (!draggedId || draggedId === id) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const relativeY = e.clientY - rect.top
    const isAbove = relativeY < rect.height / 2
    setDragOverId(id)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleDrop = async (e: React.DragEvent<HTMLElement>, targetId: string) => {
    e.preventDefault()
    const currentDragged = draggedId
    const currentPos = dropPosition || 'below'
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (currentDragged && currentDragged !== targetId) {
      await executeReorder(currentDragged, targetId, currentPos)
    }
  }

  const handleDragEnd = () => {
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)
  }

  // Touch handlers para suporte completo a dispositivos móveis
  const handleTouchStart = (
    e: React.TouchEvent<HTMLElement>,
    id: string,
    isMobileCard: boolean,
  ) => {
    if (isSaving) return
    const touch = e.touches[0]
    if (!touch) return
    touchStateRef.current = {
      activeId: id,
      isMobile: isMobileCard,
      initialY: touch.clientY,
    }
    setDraggedId(id)
  }

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!touchStateRef.current.activeId) return
    const touch = e.touches[0]
    if (!touch) return

    // Prevenir scrolling da página enquanto arrasta pela alça
    if (e.cancelable) {
      e.preventDefault()
    }

    const currentX = touch.clientX
    const currentY = touch.clientY

    // Achar o elemento que está sob o dedo
    const elementUnderTouch = document.elementFromPoint(currentX, currentY)
    if (!elementUnderTouch) return

    // Procurar a linha ou card com data-row-id
    const rowEl = elementUnderTouch.closest<HTMLElement>('[data-row-id]')
    if (!rowEl) return

    const targetId = rowEl.getAttribute('data-row-id')
    if (!targetId || targetId === touchStateRef.current.activeId) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }

    const rect = rowEl.getBoundingClientRect()
    const relativeY = currentY - rect.top
    const isAbove = relativeY < rect.height / 2

    setDragOverId(targetId)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleTouchEnd = async () => {
    const active = touchStateRef.current.activeId
    const target = dragOverId
    const pos = dropPosition || 'below'

    touchStateRef.current = { activeId: null, isMobile: false, initialY: 0 }
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (active && target && active !== target) {
      await executeReorder(active, target, pos)
    }
  }

  return (
    <div
      ref={tableContainerRef}
      className="bg-card rounded-xl border border-border overflow-hidden select-none"
    >
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={`${thCls} w-[56px] text-center`}>
                <span className="sr-only">Alça de Reordenação</span>
              </th>
              <th scope="col" className={thCls}>
                Nome
              </th>
              <th scope="col" className={`${thCls} w-[90px]`}>
                Cor
              </th>
              <th scope="col" className={`${thCls} w-[80px] text-center`}>
                Ordem
              </th>
              <th scope="col" className={`${thCls} w-[130px]`}>
                Bandeira
              </th>
              <th scope="col" className={`${thCls} text-center`}>
                Dias Fechamento
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-center`}>
                Ativo
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-right`}>
                Ações
              </th>
            </tr>
          </thead>
          <tbody>
            {localItems.map((it, idx) => {
              const isDragged = draggedId === it.id
              const isOver = dragOverId === it.id
              const showDropAbove = isOver && dropPosition === 'above' && !isDragged
              const showDropBelow = isOver && dropPosition === 'below' && !isDragged

              return (
                <tr
                  key={it.id}
                  data-row-id={it.id}
                  onDragOver={(e) => handleDragOver(e, it.id)}
                  onDrop={(e) => handleDrop(e, it.id)}
                  className={`border-b border-border transition-all duration-150 ${
                    isDragged ? 'opacity-40 bg-muted/60 shadow-inner' : 'hover:bg-muted/30'
                  } ${
                    showDropAbove
                      ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  } ${
                    showDropBelow
                      ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  }`}
                >
                  {/* Alça de Arraste (Grip) */}
                  <td className={`${cellCls} text-center w-[56px] p-0`}>
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        draggable={!isSaving}
                        onDragStart={(e) => handleDragStart(e, it.id)}
                        onDragEnd={handleDragEnd}
                        onTouchStart={(e) => handleTouchStart(e, it.id, false)}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleTouchEnd}
                        onTouchCancel={handleTouchEnd}
                        onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                        aria-label="Reordenar"
                        title="Segurar para arrastar ou usar Alt+Seta cima/baixo para reordenar"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] focus-visible:ring-offset-1 hover:bg-muted/80 touch-none"
                      >
                        <GripVertical className="w-4 h-4 pointer-events-none" />
                      </button>
                    </div>
                  </td>

                  <td className={`${cellCls} font-medium`}>
                    <button
                      type="button"
                      disabled={isDragging || isSaving}
                      onClick={() => onEdit(it)}
                      aria-label={`Editar forma de pagamento ${it.nome}`}
                      className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                    >
                      {it.nome}
                    </button>
                  </td>
                  <td className={cellCls}>
                    <div className="flex items-center gap-1.5">
                      <span
                        className="w-4 h-4 rounded-full border border-black/10 shrink-0"
                        style={{ backgroundColor: it.cor || '#3B82F6' }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-mono text-muted-foreground">{it.cor}</span>
                    </div>
                  </td>
                  <td className={`${cellCls} text-center font-mono text-xs font-semibold`}>
                    {it.ordem}
                  </td>
                  <td className={`${cellCls} text-muted-foreground`}>{it.bandeira || '—'}</td>
                  <td className={`${cellCls} text-center font-mono text-xs`}>
                    {it.dias_fechamento != null ? it.dias_fechamento : '—'}
                  </td>
                  <td className={`${cellCls} text-center`}>
                    <Switch
                      checked={it.ativo}
                      disabled={isDragging || isSaving}
                      aria-label={`Toggle ativo ${it.nome}`}
                      className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                      onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                    />
                  </td>
                  <td className={`${cellCls} text-right`}>
                    <RowActions onDelete={() => onDelete(it)} disabled={isDragging || isSaving} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {localItems.map((it, idx) => {
          const isDragged = draggedId === it.id
          const isOver = dragOverId === it.id
          const showDropAbove = isOver && dropPosition === 'above' && !isDragged
          const showDropBelow = isOver && dropPosition === 'below' && !isDragged

          return (
            <div
              key={it.id}
              data-row-id={it.id}
              onDragOver={(e) => handleDragOver(e, it.id)}
              onDrop={(e) => handleDrop(e, it.id)}
              className={`p-4 space-y-2 transition-all duration-150 ${
                isDragged ? 'opacity-40 bg-muted/60 shadow-md scale-[0.99]' : 'hover:bg-muted/10'
              } ${
                showDropAbove
                  ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              } ${
                showDropBelow
                  ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {/* Grip Handle Touch / Pointer para Mobile */}
                  <button
                    type="button"
                    draggable={!isSaving}
                    onDragStart={(e) => handleDragStart(e, it.id)}
                    onDragEnd={handleDragEnd}
                    onTouchStart={(e) => handleTouchStart(e, it.id, true)}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchEnd}
                    onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                    aria-label="Reordenar"
                    title="Segurar para reordenar ou usar Alt+Seta cima/baixo"
                    className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] hover:bg-muted/80 touch-none shrink-0"
                  >
                    <GripVertical className="w-4 h-4 pointer-events-none" />
                  </button>

                  <span
                    className="w-3.5 h-3.5 rounded-full border border-black/10 shrink-0"
                    style={{ backgroundColor: it.cor || '#3B82F6' }}
                    aria-hidden="true"
                  />
                  <button
                    type="button"
                    disabled={isDragging || isSaving}
                    onClick={() => onEdit(it)}
                    aria-label={`Editar forma de pagamento ${it.nome}`}
                    className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                  >
                    {it.nome}
                  </button>
                  {it.bandeira && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                      {it.bandeira}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={it.ativo}
                    disabled={isDragging || isSaving}
                    aria-label={`Toggle ativo ${it.nome}`}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                    onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Excluir"
                    disabled={isDragging || isSaving}
                    onClick={() => onDelete(it)}
                    className="h-11 w-11 text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground pl-9">
                <span>
                  Ordem: <span className="font-mono font-semibold text-foreground">{it.ordem}</span>
                </span>
                {it.dias_fechamento != null && (
                  <span>
                    Dias antes vcto:{' '}
                    <span className="font-mono text-foreground">{it.dias_fechamento}</span>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RenderCargosTable({
  items,
  allItems,
  isSearching,
  onEdit,
  onDelete,
  onToggleAtivo,
  onReorder,
}: {
  items: Cargo[]
  allItems: Cargo[]
  isSearching: boolean
  onEdit: (item: Cargo) => void
  onDelete: (item: Cargo) => void
  onToggleAtivo: (item: Cargo, val: boolean) => void
  onReorder: (newOrder: Cargo[]) => Promise<void>
}) {
  const [localItems, setLocalItems] = useState<Cargo[]>(items)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<'above' | 'below' | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!draggedId) {
      setLocalItems(items)
    }
  }, [items, draggedId])

  const tableContainerRef = useRef<HTMLDivElement | null>(null)
  const touchStateRef = useRef<{
    activeId: string | null
    isMobile: boolean
    initialY: number
  }>({ activeId: null, isMobile: false, initialY: 0 })

  const isDragging = draggedId !== null

  const executeReorder = async (
    sourceId: string,
    targetId: string,
    position: 'above' | 'below',
  ) => {
    if (sourceId === targetId) return

    const sourceIndex = localItems.findIndex((it) => it.id === sourceId)
    const targetIndex = localItems.findIndex((it) => it.id === targetId)
    if (sourceIndex === -1 || targetIndex === -1) return

    const list = [...localItems]
    const [moved] = list.splice(sourceIndex, 1)
    if (!moved) return

    let insertIndex = targetIndex
    if (sourceIndex < targetIndex) {
      insertIndex = position === 'above' ? targetIndex - 1 : targetIndex
    } else {
      insertIndex = position === 'below' ? targetIndex + 1 : targetIndex
    }
    insertIndex = Math.max(0, Math.min(insertIndex, list.length))
    list.splice(insertIndex, 0, moved)

    const reordered = list.map((it, idx) => ({
      ...it,
      ordem: idx + 1,
    }))

    let finalFullList = reordered
    if (isSearching) {
      const remaining = allItems.filter((it) => !reordered.some((r) => r.id === it.id))
      finalFullList = [...reordered, ...remaining].map((it, idx) => ({
        ...it,
        ordem: idx + 1,
      }))
    }

    setLocalItems(reordered)
    setIsSaving(true)
    try {
      await onReorder(finalFullList)
    } finally {
      setIsSaving(false)
    }
  }

  const handleKeyDownMove = async (e: React.KeyboardEvent, item: Cargo, currentIndex: number) => {
    if (isSaving) return
    const isUp = (e.altKey && e.key === 'ArrowUp') || e.key === 'PageUp'
    const isDown = (e.altKey && e.key === 'ArrowDown') || e.key === 'PageDown'
    if (!isUp && !isDown) return

    e.preventDefault()
    const targetIndex = isUp ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= localItems.length) return

    const targetItem = localItems[targetIndex]
    await executeReorder(item.id, targetItem.id, isUp ? 'above' : 'below')
  }

  const handleDragStart = (e: React.DragEvent<HTMLElement>, id: string) => {
    if (isSaving) {
      e.preventDefault()
      return
    }
    setDraggedId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }

  const handleDragOver = (e: React.DragEvent<HTMLElement>, id: string) => {
    e.preventDefault()
    if (!draggedId || draggedId === id) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const relativeY = e.clientY - rect.top
    const isAbove = relativeY < rect.height / 2
    setDragOverId(id)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleDrop = async (e: React.DragEvent<HTMLElement>, targetId: string) => {
    e.preventDefault()
    const currentDragged = draggedId
    const currentPos = dropPosition || 'below'
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (currentDragged && currentDragged !== targetId) {
      await executeReorder(currentDragged, targetId, currentPos)
    }
  }

  const handleDragEnd = () => {
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)
  }

  const handleTouchStart = (
    e: React.TouchEvent<HTMLElement>,
    id: string,
    isMobileCard: boolean,
  ) => {
    if (isSaving) return
    const touch = e.touches[0]
    if (!touch) return
    touchStateRef.current = {
      activeId: id,
      isMobile: isMobileCard,
      initialY: touch.clientY,
    }
    setDraggedId(id)
  }

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!touchStateRef.current.activeId) return
    const touch = e.touches[0]
    if (!touch) return

    if (e.cancelable) {
      e.preventDefault()
    }

    const currentX = touch.clientX
    const currentY = touch.clientY
    const elementUnderTouch = document.elementFromPoint(currentX, currentY)
    if (!elementUnderTouch) return

    const rowEl = elementUnderTouch.closest<HTMLElement>('[data-row-id]')
    if (!rowEl) return

    const targetId = rowEl.getAttribute('data-row-id')
    if (!targetId || targetId === touchStateRef.current.activeId) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }

    const rect = rowEl.getBoundingClientRect()
    const relativeY = currentY - rect.top
    const isAbove = relativeY < rect.height / 2

    setDragOverId(targetId)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleTouchEnd = async () => {
    const active = touchStateRef.current.activeId
    const target = dragOverId
    const pos = dropPosition || 'below'

    touchStateRef.current = { activeId: null, isMobile: false, initialY: 0 }
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (active && target && active !== target) {
      await executeReorder(active, target, pos)
    }
  }

  return (
    <div
      ref={tableContainerRef}
      className="bg-card rounded-xl border border-border overflow-hidden select-none"
    >
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={`${thCls} w-[56px] text-center`}>
                <span className="sr-only">Alça de Reordenação</span>
              </th>
              <th scope="col" className={thCls}>
                Nome
              </th>
              <th scope="col" className={`${thCls} w-[80px] text-center`}>
                Ordem
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-center`}>
                Ativo
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-right`}>
                Ações
              </th>
            </tr>
          </thead>
          <tbody>
            {localItems.map((it, idx) => {
              const isDragged = draggedId === it.id
              const isOver = dragOverId === it.id
              const showDropAbove = isOver && dropPosition === 'above' && !isDragged
              const showDropBelow = isOver && dropPosition === 'below' && !isDragged

              return (
                <tr
                  key={it.id}
                  data-row-id={it.id}
                  onDragOver={(e) => handleDragOver(e, it.id)}
                  onDrop={(e) => handleDrop(e, it.id)}
                  className={`border-b border-border transition-all duration-150 ${
                    isDragged ? 'opacity-40 bg-muted/60 shadow-inner' : 'hover:bg-muted/30'
                  } ${
                    showDropAbove
                      ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  } ${
                    showDropBelow
                      ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  }`}
                >
                  <td className={`${cellCls} text-center w-[56px] p-0`}>
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        draggable={!isSaving}
                        onDragStart={(e) => handleDragStart(e, it.id)}
                        onDragEnd={handleDragEnd}
                        onTouchStart={(e) => handleTouchStart(e, it.id, false)}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleTouchEnd}
                        onTouchCancel={handleTouchEnd}
                        onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                        aria-label="Reordenar"
                        title="Segurar para arrastar ou usar Alt+Seta cima/baixo para reordenar"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] focus-visible:ring-offset-1 hover:bg-muted/80 touch-none"
                      >
                        <GripVertical className="w-4 h-4 pointer-events-none" />
                      </button>
                    </div>
                  </td>

                  <td className={`${cellCls} font-medium`}>
                    <button
                      type="button"
                      disabled={isDragging || isSaving}
                      onClick={() => onEdit(it)}
                      aria-label={`Editar cargo ${it.nome}`}
                      className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                    >
                      {it.nome}
                    </button>
                  </td>
                  <td className={`${cellCls} text-center font-mono text-xs font-semibold`}>
                    {it.ordem}
                  </td>
                  <td className={`${cellCls} text-center`}>
                    <Switch
                      checked={it.ativo}
                      disabled={isDragging || isSaving}
                      aria-label={`Toggle ativo ${it.nome}`}
                      className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                      onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                    />
                  </td>
                  <td className={`${cellCls} text-right`}>
                    <RowActions onDelete={() => onDelete(it)} disabled={isDragging || isSaving} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {localItems.map((it, idx) => {
          const isDragged = draggedId === it.id
          const isOver = dragOverId === it.id
          const showDropAbove = isOver && dropPosition === 'above' && !isDragged
          const showDropBelow = isOver && dropPosition === 'below' && !isDragged

          return (
            <div
              key={it.id}
              data-row-id={it.id}
              onDragOver={(e) => handleDragOver(e, it.id)}
              onDrop={(e) => handleDrop(e, it.id)}
              className={`p-4 space-y-2 transition-all duration-150 ${
                isDragged ? 'opacity-40 bg-muted/60 shadow-md scale-[0.99]' : 'hover:bg-muted/10'
              } ${
                showDropAbove
                  ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              } ${
                showDropBelow
                  ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    draggable={!isSaving}
                    onDragStart={(e) => handleDragStart(e, it.id)}
                    onDragEnd={handleDragEnd}
                    onTouchStart={(e) => handleTouchStart(e, it.id, true)}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchEnd}
                    onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                    aria-label="Reordenar"
                    title="Segurar para reordenar ou usar Alt+Seta cima/baixo"
                    className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] hover:bg-muted/80 touch-none shrink-0"
                  >
                    <GripVertical className="w-4 h-4 pointer-events-none" />
                  </button>

                  <button
                    type="button"
                    disabled={isDragging || isSaving}
                    onClick={() => onEdit(it)}
                    aria-label={`Editar cargo ${it.nome}`}
                    className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                  >
                    {it.nome}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={it.ativo}
                    disabled={isDragging || isSaving}
                    aria-label={`Toggle ativo ${it.nome}`}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                    onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Excluir"
                    disabled={isDragging || isSaving}
                    onClick={() => onDelete(it)}
                    className="h-11 w-11 text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground pl-9">
                <span>
                  Ordem: <span className="font-mono font-semibold text-foreground">{it.ordem}</span>
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RenderDocumentosPadraoTable({
  items,
  allItems,
  isSearching,
  onEdit,
  onDelete,
  onToggleAtivo,
  onReorder,
}: {
  items: DocumentoPadrao[]
  allItems: DocumentoPadrao[]
  isSearching: boolean
  onEdit: (item: DocumentoPadrao) => void
  onDelete: (item: DocumentoPadrao) => void
  onToggleAtivo: (item: DocumentoPadrao, val: boolean) => void
  onReorder: (newOrder: DocumentoPadrao[]) => Promise<void>
}) {
  const [localItems, setLocalItems] = useState<DocumentoPadrao[]>(items)
  const [draggedId, setDraggedId] = useState<string | null>(null)
  const [dragOverId, setDragOverId] = useState<string | null>(null)
  const [dropPosition, setDropPosition] = useState<'above' | 'below' | null>(null)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    if (!draggedId) {
      setLocalItems(items)
    }
  }, [items, draggedId])

  const tableContainerRef = useRef<HTMLDivElement | null>(null)
  const touchStateRef = useRef<{
    activeId: string | null
    isMobile: boolean
    initialY: number
  }>({ activeId: null, isMobile: false, initialY: 0 })

  const isDragging = draggedId !== null

  const executeReorder = async (
    sourceId: string,
    targetId: string,
    position: 'above' | 'below',
  ) => {
    if (sourceId === targetId) return

    const sourceIndex = localItems.findIndex((it) => it.id === sourceId)
    const targetIndex = localItems.findIndex((it) => it.id === targetId)
    if (sourceIndex === -1 || targetIndex === -1) return

    const list = [...localItems]
    const [moved] = list.splice(sourceIndex, 1)
    if (!moved) return

    let insertIndex = targetIndex
    if (sourceIndex < targetIndex) {
      insertIndex = position === 'above' ? targetIndex - 1 : targetIndex
    } else {
      insertIndex = position === 'below' ? targetIndex + 1 : targetIndex
    }
    insertIndex = Math.max(0, Math.min(insertIndex, list.length))
    list.splice(insertIndex, 0, moved)

    const reordered = list.map((it, idx) => ({
      ...it,
      ordem: idx + 1,
    }))

    let finalFullList = reordered
    if (isSearching) {
      const remaining = allItems.filter((it) => !reordered.some((r) => r.id === it.id))
      finalFullList = [...reordered, ...remaining].map((it, idx) => ({
        ...it,
        ordem: idx + 1,
      }))
    }

    setLocalItems(reordered)
    setIsSaving(true)
    try {
      await onReorder(finalFullList)
    } finally {
      setIsSaving(false)
    }
  }

  const handleKeyDownMove = async (
    e: React.KeyboardEvent,
    item: DocumentoPadrao,
    currentIndex: number,
  ) => {
    if (isSaving) return
    const isUp = (e.altKey && e.key === 'ArrowUp') || e.key === 'PageUp'
    const isDown = (e.altKey && e.key === 'ArrowDown') || e.key === 'PageDown'
    if (!isUp && !isDown) return

    e.preventDefault()
    const targetIndex = isUp ? currentIndex - 1 : currentIndex + 1
    if (targetIndex < 0 || targetIndex >= localItems.length) return

    const targetItem = localItems[targetIndex]
    await executeReorder(item.id, targetItem.id, isUp ? 'above' : 'below')
  }

  const handleDragStart = (e: React.DragEvent<HTMLElement>, id: string) => {
    if (isSaving) {
      e.preventDefault()
      return
    }
    setDraggedId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', id)
  }

  const handleDragOver = (e: React.DragEvent<HTMLElement>, id: string) => {
    e.preventDefault()
    if (!draggedId || draggedId === id) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const relativeY = e.clientY - rect.top
    const isAbove = relativeY < rect.height / 2
    setDragOverId(id)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleDrop = async (e: React.DragEvent<HTMLElement>, targetId: string) => {
    e.preventDefault()
    const currentDragged = draggedId
    const currentPos = dropPosition || 'below'
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (currentDragged && currentDragged !== targetId) {
      await executeReorder(currentDragged, targetId, currentPos)
    }
  }

  const handleDragEnd = () => {
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)
  }

  const handleTouchStart = (
    e: React.TouchEvent<HTMLElement>,
    id: string,
    isMobileCard: boolean,
  ) => {
    if (isSaving) return
    const touch = e.touches[0]
    if (!touch) return
    touchStateRef.current = {
      activeId: id,
      isMobile: isMobileCard,
      initialY: touch.clientY,
    }
    setDraggedId(id)
  }

  const handleTouchMove = (e: React.TouchEvent<HTMLElement>) => {
    if (!touchStateRef.current.activeId) return
    const touch = e.touches[0]
    if (!touch) return

    if (e.cancelable) {
      e.preventDefault()
    }

    const currentX = touch.clientX
    const currentY = touch.clientY
    const elementUnderTouch = document.elementFromPoint(currentX, currentY)
    if (!elementUnderTouch) return

    const rowEl = elementUnderTouch.closest<HTMLElement>('[data-row-id]')
    if (!rowEl) return

    const targetId = rowEl.getAttribute('data-row-id')
    if (!targetId || targetId === touchStateRef.current.activeId) {
      setDragOverId(null)
      setDropPosition(null)
      return
    }

    const rect = rowEl.getBoundingClientRect()
    const relativeY = currentY - rect.top
    const isAbove = relativeY < rect.height / 2

    setDragOverId(targetId)
    setDropPosition(isAbove ? 'above' : 'below')
  }

  const handleTouchEnd = async () => {
    const active = touchStateRef.current.activeId
    const target = dragOverId
    const pos = dropPosition || 'below'

    touchStateRef.current = { activeId: null, isMobile: false, initialY: 0 }
    setDraggedId(null)
    setDragOverId(null)
    setDropPosition(null)

    if (active && target && active !== target) {
      await executeReorder(active, target, pos)
    }
  }

  return (
    <div
      ref={tableContainerRef}
      className="bg-card rounded-xl border border-border overflow-hidden select-none"
    >
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={`${thCls} w-[56px] text-center`}>
                <span className="sr-only">Alça de Reordenação</span>
              </th>
              <th scope="col" className={thCls}>
                Nome
              </th>
              <th scope="col" className={`${thCls} w-[80px] text-center`}>
                Ordem
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-center`}>
                Ativo
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-right`}>
                Ações
              </th>
            </tr>
          </thead>
          <tbody>
            {localItems.map((it, idx) => {
              const isDragged = draggedId === it.id
              const isOver = dragOverId === it.id
              const showDropAbove = isOver && dropPosition === 'above' && !isDragged
              const showDropBelow = isOver && dropPosition === 'below' && !isDragged

              return (
                <tr
                  key={it.id}
                  data-row-id={it.id}
                  onDragOver={(e) => handleDragOver(e, it.id)}
                  onDrop={(e) => handleDrop(e, it.id)}
                  className={`border-b border-border transition-all duration-150 ${
                    isDragged ? 'opacity-40 bg-muted/60 shadow-inner' : 'hover:bg-muted/30'
                  } ${
                    showDropAbove
                      ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  } ${
                    showDropBelow
                      ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                      : ''
                  }`}
                >
                  <td className={`${cellCls} text-center w-[56px] p-0`}>
                    <div className="flex items-center justify-center">
                      <button
                        type="button"
                        draggable={!isSaving}
                        onDragStart={(e) => handleDragStart(e, it.id)}
                        onDragEnd={handleDragEnd}
                        onTouchStart={(e) => handleTouchStart(e, it.id, false)}
                        onTouchMove={handleTouchMove}
                        onTouchEnd={handleTouchEnd}
                        onTouchCancel={handleTouchEnd}
                        onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                        aria-label="Reordenar"
                        title="Segurar para arrastar ou usar Alt+Seta cima/baixo para reordenar"
                        className="min-h-[44px] min-w-[44px] flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] focus-visible:ring-offset-1 hover:bg-muted/80 touch-none"
                      >
                        <GripVertical className="w-4 h-4 pointer-events-none" />
                      </button>
                    </div>
                  </td>

                  <td className={`${cellCls} font-medium`}>
                    <button
                      type="button"
                      disabled={isDragging || isSaving}
                      onClick={() => onEdit(it)}
                      aria-label={`Editar documento padrão ${it.nome}`}
                      className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                    >
                      {it.nome}
                    </button>
                  </td>
                  <td className={`${cellCls} text-center font-mono text-xs font-semibold`}>
                    {it.ordem}
                  </td>
                  <td className={`${cellCls} text-center`}>
                    <Switch
                      checked={it.ativo}
                      disabled={isDragging || isSaving}
                      aria-label={`Toggle ativo ${it.nome}`}
                      className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                      onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                    />
                  </td>
                  <td className={`${cellCls} text-right`}>
                    <RowActions onDelete={() => onDelete(it)} disabled={isDragging || isSaving} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {localItems.map((it, idx) => {
          const isDragged = draggedId === it.id
          const isOver = dragOverId === it.id
          const showDropAbove = isOver && dropPosition === 'above' && !isDragged
          const showDropBelow = isOver && dropPosition === 'below' && !isDragged

          return (
            <div
              key={it.id}
              data-row-id={it.id}
              onDragOver={(e) => handleDragOver(e, it.id)}
              onDrop={(e) => handleDrop(e, it.id)}
              className={`p-4 space-y-2 transition-all duration-150 ${
                isDragged ? 'opacity-40 bg-muted/60 shadow-md scale-[0.99]' : 'hover:bg-muted/10'
              } ${
                showDropAbove
                  ? 'border-t-2 border-t-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              } ${
                showDropBelow
                  ? 'border-b-2 border-b-[hsl(152_62%_38%)] bg-[hsl(152_62%_38%_/_0.06)]'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    draggable={!isSaving}
                    onDragStart={(e) => handleDragStart(e, it.id)}
                    onDragEnd={handleDragEnd}
                    onTouchStart={(e) => handleTouchStart(e, it.id, true)}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    onTouchCancel={handleTouchEnd}
                    onKeyDown={(e) => handleKeyDownMove(e, it, idx)}
                    aria-label="Reordenar"
                    title="Segurar para reordenar ou usar Alt+Seta cima/baixo"
                    className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center text-muted-foreground hover:text-foreground cursor-grab active:cursor-grabbing rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] hover:bg-muted/80 touch-none shrink-0"
                  >
                    <GripVertical className="w-4 h-4 pointer-events-none" />
                  </button>

                  <button
                    type="button"
                    disabled={isDragging || isSaving}
                    onClick={() => onEdit(it)}
                    aria-label={`Editar documento padrão ${it.nome}`}
                    className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                  >
                    {it.nome}
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={it.ativo}
                    disabled={isDragging || isSaving}
                    aria-label={`Toggle ativo ${it.nome}`}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                    onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Excluir"
                    disabled={isDragging || isSaving}
                    onClick={() => onDelete(it)}
                    className="h-11 w-11 text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground pl-9">
                <span>
                  Ordem: <span className="font-mono font-semibold text-foreground">{it.ordem}</span>
                </span>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RenderContasPagamentoTable({
  items,
  onEdit,
  onDelete,
  onDuplicate,
  duplicatingId,
  onToggleAtivo,
}: {
  items: ContaPagamento[]
  onEdit: (item: ContaPagamento) => void
  onDelete: (item: ContaPagamento) => void
  onDuplicate: (item: ContaPagamento) => void
  duplicatingId: string | null
  onToggleAtivo: (item: ContaPagamento, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={thCls}>
                Nome
              </th>
              <th scope="col" className={`${thCls} w-[130px]`}>
                Tipo
              </th>
              <th scope="col" className={thCls}>
                Banco
              </th>
              <th scope="col" className={thCls}>
                Agencia
              </th>
              <th scope="col" className={thCls}>
                Conta
              </th>
              <th scope="col" className={thCls}>
                Limite
              </th>
              <th scope="col" className={`${thCls} text-center`}>
                Dia Vencimento
              </th>
              <th scope="col" className={`${thCls} text-center`}>
                Dia Fechamento
              </th>
              <th scope="col" className={`${thCls} w-[100px] text-center`}>
                Ativo
              </th>
              <th scope="col" className={`${thCls} w-[140px] text-right`}>
                Ações
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const isDuplicating = duplicatingId === it.id
              return (
                <tr
                  key={it.id}
                  className="border-b border-border hover:bg-muted/30 transition-colors"
                >
                  <td className={`${cellCls} font-medium`}>
                    <button
                      type="button"
                      onClick={() => onEdit(it)}
                      aria-label={`Editar conta ${it.nome}`}
                      className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                    >
                      {it.nome}
                    </button>
                  </td>
                  <td className={cellCls}>{it.tipo || '—'}</td>
                  <td className={`${cellCls} text-muted-foreground`}>{it.banco || '—'}</td>
                  <td className={`${cellCls} font-mono text-xs`}>{it.agencia || '—'}</td>
                  <td className={`${cellCls} font-mono text-xs`}>{it.conta || '—'}</td>
                  <td className={`${cellCls} font-mono text-xs`}>
                    {it.limite != null
                      ? it.limite.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                      : '—'}
                  </td>
                  <td className={`${cellCls} text-center font-mono text-xs`}>
                    {it.dia_vencimento != null ? it.dia_vencimento : '—'}
                  </td>
                  <td className={`${cellCls} text-center font-mono text-xs`}>
                    {it.dia_fechamento != null ? it.dia_fechamento : '—'}
                  </td>
                  <td className={`${cellCls} text-center`}>
                    <Switch
                      checked={it.ativo}
                      aria-label={`Toggle ativo ${it.nome}`}
                      className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                      onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                    />
                  </td>
                  <td className={`${cellCls} text-right`}>
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Duplicar conta ${it.nome}`}
                        title="Duplicar"
                        disabled={isDuplicating || duplicatingId != null}
                        onClick={() => onDuplicate(it)}
                        className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                      >
                        {isDuplicating ? (
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Excluir"
                        onClick={() => onDelete(it)}
                        className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {items.map((it) => {
          const isDuplicating = duplicatingId === it.id
          return (
            <div key={it.id} className="p-4 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar conta ${it.nome}`}
                    className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                  >
                    {it.nome}
                  </button>
                  <span className="ml-2 text-xs px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                    {it.tipo}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <Switch
                    checked={it.ativo}
                    aria-label={`Toggle ativo ${it.nome}`}
                    className="focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] mr-1"
                    onCheckedChange={() => onToggleAtivo(it, it.ativo)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Duplicar conta ${it.nome}`}
                    title="Duplicar"
                    disabled={isDuplicating || duplicatingId != null}
                    onClick={() => onDuplicate(it)}
                    className="h-11 w-11 text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
                  >
                    {isDuplicating ? (
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Excluir"
                    onClick={() => onDelete(it)}
                    className="h-11 w-11 text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
                <div>
                  Banco: <span className="text-foreground">{it.banco || '—'}</span>
                </div>
                <div>
                  Ag/Conta:{' '}
                  <span className="text-foreground font-mono">
                    {it.agencia ? `${it.agencia} / ${it.conta || '—'}` : it.conta || '—'}
                  </span>
                </div>
                <div>
                  Limite:{' '}
                  <span className="text-foreground font-mono">
                    {it.limite != null
                      ? it.limite.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
                      : '—'}
                  </span>
                </div>
                <div>
                  Venc/Fech:{' '}
                  <span className="text-foreground font-mono">
                    {it.dia_vencimento || '—'} / {it.dia_fechamento || '—'}
                  </span>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function RenderConferentesTable({
  items,
  onToggleHabilitado,
}: {
  items: Conferente[]
  onToggleHabilitado: (item: Conferente) => Promise<void>
}) {
  const [savingIds, setSavingIds] = useState<Record<string, boolean>>({})

  const handleToggle = async (conferente: Conferente) => {
    if (savingIds[conferente.id]) return
    setSavingIds((prev) => ({ ...prev, [conferente.id]: true }))
    try {
      await onToggleHabilitado(conferente)
    } finally {
      setSavingIds((prev) => {
        const next = { ...prev }
        delete next[conferente.id]
        return next
      })
    }
  }

  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th scope="col" className={thCls}>
                Nome
              </th>
              <th scope="col" className={`${thCls} w-[120px] text-center`}>
                Status
              </th>
              <th scope="col" className={`${thCls} w-[150px] text-center`}>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex items-center justify-center gap-1 cursor-help">
                        <span>Conferente</span>
                        <Info className="w-3.5 h-3.5 text-muted-foreground" />
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="top">
                      <p className="text-xs">Pode ser escolhido em Lançamentos</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const isHabilitado = it.habilitado !== false
              const isSaving = Boolean(savingIds[it.id])
              return (
                <tr
                  key={it.id}
                  className="border-b border-border hover:bg-muted/30 transition-colors"
                >
                  <td className={`${cellCls} font-medium text-foreground`}>{it.nome}</td>
                  <td className={`${cellCls} text-center`}>
                    <Badge
                      variant="outline"
                      className={`inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                        it.ativo
                          ? 'bg-[hsl(152_62%_38%_/_0.12)] text-[hsl(152_62%_38%)] border-[hsl(152_62%_38%_/_0.3)]'
                          : 'bg-muted text-muted-foreground border-border'
                      }`}
                    >
                      {it.ativo ? 'Ativo' : 'Inativo'}
                    </Badge>
                  </td>
                  <td className={`${cellCls} text-center`}>
                    <div className="inline-flex items-center justify-center gap-2">
                      <Switch
                        id={`switch-conferente-${it.id}`}
                        checked={isHabilitado}
                        disabled={isSaving}
                        onCheckedChange={() => handleToggle(it)}
                        aria-label={`Habilitar conferente ${it.nome}`}
                      />
                      <span className="text-xs font-medium text-foreground min-w-[28px] text-left">
                        {isHabilitado ? 'Sim' : 'Não'}
                      </span>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {items.map((it) => {
          const isHabilitado = it.habilitado !== false
          const isSaving = Boolean(savingIds[it.id])
          return (
            <div key={it.id} className="p-4 flex items-center justify-between gap-3">
              <div className="flex flex-col gap-1 min-w-0">
                <span className="font-semibold text-sm text-foreground truncate">{it.nome}</span>
                <div>
                  <Badge
                    variant="outline"
                    className={`inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                      it.ativo
                        ? 'bg-[hsl(152_62%_38%_/_0.12)] text-[hsl(152_62%_38%)] border-[hsl(152_62%_38%_/_0.3)]'
                        : 'bg-muted text-muted-foreground border-border'
                    }`}
                  >
                    {it.ativo ? 'Ativo' : 'Inativo'}
                  </Badge>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex flex-col items-end gap-1">
                  <span className="text-[11px] text-muted-foreground">Conferente</span>
                  <div className="inline-flex items-center gap-2">
                    <Switch
                      id={`switch-mobile-conferente-${it.id}`}
                      checked={isHabilitado}
                      disabled={isSaving}
                      onCheckedChange={() => handleToggle(it)}
                      aria-label={`Habilitar conferente ${it.nome}`}
                    />
                    <span className="text-xs font-medium text-foreground min-w-[24px]">
                      {isHabilitado ? 'Sim' : 'Não'}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/* Helper Components */

function SkeletonList() {
  return (
    <div className="space-y-3">
      {Array.from({ length: 5 }).map((_, i) => (
        <div key={i} className="insumos-skeleton h-14 rounded-xl border border-border bg-card" />
      ))}
    </div>
  )
}

function ErrorState({ refetch, tabName }: { refetch: () => void; tabName?: string }) {
  const { toast } = useToast()
  useEffect(() => {
    if (tabName === 'Documentos Padrão') {
      styledToast(toast, 'error', 'Não foi possível carregar os documentos padrão')
    } else if (tabName === 'Conferentes') {
      styledToast(
        toast,
        'error',
        'Não foi possível carregar os conferentes',
        <button
          type="button"
          onClick={() => refetch()}
          className="text-xs font-semibold underline text-white hover:text-white/80 shrink-0 px-2 py-1 rounded bg-white/20 hover:bg-white/30 transition-colors"
        >
          Tentar novamente
        </button>,
      )
    } else if (tabName) {
      styledToast(toast, 'error', `Erro ao carregar ${tabName}`)
    }
  }, [tabName, toast, refetch])

  return (
    <div className="flex flex-col items-center justify-center gap-3 py-12 px-4 bg-card rounded-xl border border-border text-center">
      <AlertCircle className="w-10 h-10 text-destructive" />
      <h3 className="text-base font-semibold text-foreground">
        Não foi possível carregar {tabName ? tabName.toLowerCase() : 'os cadastros'}.
      </h3>
      <Button variant="outline" onClick={refetch} className="border-border gap-2">
        <RefreshCw className="w-4 h-4" /> Tentar novamente
      </Button>
    </div>
  )
}

function EmptyState({
  title,
  desc,
  onAdd,
  actionLabel = 'Adicionar Novo',
}: {
  title: string
  desc: string
  onAdd: () => void
  actionLabel?: string
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-16 px-4 bg-card rounded-xl border border-border text-center shadow-xs">
      <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground">
        <FolderTree className="w-6 h-6" />
      </div>
      <h3 className="text-base font-semibold text-foreground">{title}</h3>
      <p className="text-xs text-muted-foreground max-w-sm">{desc}</p>
      <Button
        onClick={onAdd}
        className="mt-2 h-10 rounded-md font-semibold gap-2 text-xs min-h-[44px] focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Plus className="w-4 h-4" /> {actionLabel}
      </Button>
    </div>
  )
}

/* Count badge for insumos usage */
function UsageCount({ count }: { count: number }) {
  if (!count) {
    return <span className="text-muted-foreground text-xs font-mono">0</span>
  }
  return (
    <Badge
      variant="secondary"
      className="inline-flex items-center whitespace-nowrap rounded-md border border-border bg-secondary text-secondary-foreground px-2 py-0.5 text-xs font-mono font-medium"
    >
      {count} {count === 1 ? 'insumo' : 'insumos'}
    </Badge>
  )
}

/* TABLES & MOBILE CARDS PER TAB — Padrão Insumos */

/* CABECALHO NO PADRAO GRAFITE (Fabio, 21/11). Antes: `bg-muted/50` — que NAO
   existe no CSS gerado (mesma familia de `text-background/70`, `bg-muted/40`),
   entao o thead saia TRANSPARENTE — e `text-muted-foreground`, um cinza que
   sobre o fundo claro do cartao ficava quase ilegivel. Agora o th herda a
   tinta + Papel do `.grafite-head`, como as outras tabelas do sistema.
   `h-8` (era h-10): 40px de cabecalho contra os 32px do padrao. */
const thCls =
  'h-8 px-4 text-left align-middle text-xs font-medium uppercase tracking-wider border-b border-border select-none'
const cellCls = 'px-4 py-3 align-middle text-sm text-foreground'

function RowActions({ onDelete, disabled }: { onDelete: () => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label="Excluir"
        disabled={disabled}
        onClick={onDelete}
        className="h-8 w-8 min-h-[44px] min-w-[44px] sm:min-h-8 sm:min-w-8 text-muted-foreground hover:text-destructive focus-visible:ring-2 focus-visible:ring-destructive"
      >
        <Trash2 className="w-4 h-4" />
      </Button>
    </div>
  )
}

function RenderFiliaisTable({
  items,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: Filial[]
  onEdit: (item: Filial) => void
  onDelete: (item: Filial) => void
  onToggleAtivo: (item: Filial, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={`${thCls} w-[90px]`}>Cor</th>
              <th className={thCls}>Razão Social</th>
              <th className={thCls}>CNPJ</th>
              <th className={`${thCls} w-[100px]`}>Tipo</th>
              <th className={`${thCls} w-[110px] text-center`}>Status</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar filial ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome || '—'}
                  </button>
                </td>
                <td className={cellCls}>
                  {it.cor_identificacao ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-3.5 rounded-md border border-black/10 shrink-0"
                        style={{ backgroundColor: it.cor_identificacao }}
                        aria-hidden="true"
                      />
                      <span className="text-xs font-mono text-muted-foreground">
                        {it.cor_identificacao}
                      </span>
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className={`${cellCls} text-muted-foreground text-xs`}>
                  {it.razao_social || '—'}
                </td>
                <td className={`${cellCls} font-mono text-xs`}>
                  {it.cnpj ? maskCNPJ(it.cnpj) : '—'}
                </td>
                <td className={cellCls}>{it.tipo || '—'}</td>
                <td className={`${cellCls} text-center`}>
                  <FilialStatusPill status={it.status || (it.ativa ? 'Ativa' : 'Inativa')} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {it.cor_identificacao && (
                  <span
                    className="w-3 h-3 rounded-md border border-black/10 shrink-0"
                    style={{ backgroundColor: it.cor_identificacao }}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  onClick={() => onEdit(it)}
                  aria-label={`Editar filial ${it.nome}`}
                  className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
                >
                  {it.nome || '—'}
                </button>
              </div>
              <div className="flex items-center gap-2">
                <FilialStatusPill status={it.status || (it.ativa ? 'Ativa' : 'Inativa')} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {it.razao_social && (
              <div className="text-xs text-muted-foreground">{it.razao_social}</div>
            )}
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {it.cnpj && <span className="font-mono">{maskCNPJ(it.cnpj)}</span>}
              {it.tipo && <span>· {it.tipo}</span>}
              {it.cor_identificacao && <span className="font-mono">{it.cor_identificacao}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderUnidadesTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: UnidadeMedida[]
  usage: Record<string, number>
  onEdit: (item: UnidadeMedida) => void
  onDelete: (item: UnidadeMedida) => void
  onToggleAtivo: (item: UnidadeMedida, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={`${thCls} w-[100px]`}>Sigla</th>
              <th className={thCls}>Nome</th>
              <th className={`${thCls} w-[140px]`}>Tipo</th>
              <th className={thCls}>Descrição</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-mono font-bold text-xs`}>{it.sigla}</td>
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar unidade ${it.nome || it.sigla}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome || '—'}
                  </button>
                </td>
                <td className={cellCls}>{it.tipo || '—'}</td>
                <td className={`${cellCls} text-muted-foreground text-xs`}>
                  {it.descricao || '—'}
                </td>
                <td className={cellCls}>
                  <UsageCount
                    count={usage[it.sigla?.trim().toLowerCase()] ?? usage[it.sigla] ?? 0}
                  />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-sm bg-secondary px-2 py-0.5 rounded text-secondary-foreground">
                {it.sigla}
              </span>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar unidade ${it.nome || it.sigla}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome || '—'}
              </button>
            </div>
            {it.tipo && <div className="text-xs text-muted-foreground">Tipo: {it.tipo}</div>}
            {it.descricao && <div className="text-xs text-muted-foreground">{it.descricao}</div>}
            <div className="text-xs">
              <UsageCount count={usage[it.sigla?.trim().toLowerCase()] ?? usage[it.sigla] ?? 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderGruposTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: Grupo[]
  usage: Record<string, number>
  onEdit: (item: Grupo) => void
  onDelete: (item: Grupo) => void
  onToggleAtivo: (item: Grupo, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={thCls}>Descrição</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar grupo ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome}
                  </button>
                </td>
                <td className={`${cellCls} text-muted-foreground text-xs`}>
                  {it.descricao || '—'}
                </td>
                <td className={cellCls}>
                  <UsageCount count={usage[it.nome] || 0} />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar grupo ${it.nome}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome}
              </button>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {it.descricao && <div className="text-xs text-muted-foreground">{it.descricao}</div>}
            <div className="text-xs">
              <UsageCount count={usage[it.nome] || 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderNaturezasTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: Natureza[]
  usage: Record<string, number>
  onEdit: (item: Natureza) => void
  onDelete: (item: Natureza) => void
  onToggleAtivo: (item: Natureza, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={thCls}>Descrição</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar natureza ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome}
                  </button>
                </td>
                <td className={`${cellCls} text-muted-foreground text-xs`}>
                  {it.descricao || '—'}
                </td>
                <td className={cellCls}>
                  <UsageCount count={usage[it.id] || 0} />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar natureza ${it.nome}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome}
              </button>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {it.descricao && <div className="text-xs text-muted-foreground">{it.descricao}</div>}
            <div className="text-xs">
              <UsageCount count={usage[it.id] || 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderSubNaturezasTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: SubNatureza[]
  usage: Record<string, number>
  onEdit: (item: SubNatureza) => void
  onDelete: (item: SubNatureza) => void
  onToggleAtivo: (item: SubNatureza, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={thCls}>Natureza Pai</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar sub-natureza ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome}
                  </button>
                </td>
                <td className={`${cellCls} text-muted-foreground`}>
                  {it.expand?.natureza_id?.nome || '—'}
                </td>
                <td className={cellCls}>
                  <UsageCount count={usage[it.id] || 0} />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar sub-natureza ${it.nome}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome}
              </button>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div className="text-xs text-muted-foreground">
              Natureza: {it.expand?.natureza_id?.nome || '—'}
            </div>
            <div className="text-xs">
              <UsageCount count={usage[it.id] || 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderSubgruposTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: SubgrupoCadastros[]
  usage: Record<string, number>
  onEdit: (item: SubgrupoCadastros) => void
  onDelete: (item: SubgrupoCadastros) => void
  onToggleAtivo: (item: SubgrupoCadastros, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={thCls}>Grupo Pai</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar subgrupo ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome}
                  </button>
                </td>
                <td className={`${cellCls} text-muted-foreground`}>
                  {it.expand?.grupo_id?.nome || '—'}
                </td>
                <td className={cellCls}>
                  <UsageCount count={usage[it.nome] || 0} />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar subgrupo ${it.nome}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome}
              </button>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div className="text-xs text-muted-foreground">
              Grupo: {it.expand?.grupo_id?.nome || '—'}
            </div>
            <div className="text-xs">
              <UsageCount count={usage[it.nome] || 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function RenderMarcasTable({
  items,
  usage,
  onEdit,
  onDelete,
  onToggleAtivo,
}: {
  items: Marca[]
  usage: Record<string, number>
  onEdit: (item: Marca) => void
  onDelete: (item: Marca) => void
  onToggleAtivo: (item: Marca, val: boolean) => void
}) {
  return (
    <div className="bg-card rounded-xl border border-border overflow-hidden">
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr>
              <th className={thCls}>Nome</th>
              <th className={`${thCls} w-[120px]`}>Insumos</th>
              <th className={`${thCls} w-[100px] text-center`}>Ativo</th>
              <th className={`${thCls} w-[100px] text-right`}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr
                key={it.id}
                className="border-b border-border hover:bg-muted/30 transition-colors"
              >
                <td className={`${cellCls} font-medium`}>
                  <button
                    type="button"
                    onClick={() => onEdit(it)}
                    aria-label={`Editar marca ${it.nome}`}
                    className="text-left font-medium text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm transition-colors"
                  >
                    {it.nome}
                  </button>
                </td>
                <td className={cellCls}>
                  <UsageCount count={usage[it.id] || 0} />
                </td>
                <td className={`${cellCls} text-center`}>
                  <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                </td>
                <td className={`${cellCls} text-right`}>
                  <RowActions onDelete={() => onDelete(it)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="md:hidden divide-y divide-border">
        {items.map((it) => (
          <div key={it.id} className="p-4 space-y-2">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => onEdit(it)}
                aria-label={`Editar marca ${it.nome}`}
                className="font-semibold text-sm text-primary hover:underline text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)] rounded-sm"
              >
                {it.nome}
              </button>
              <div className="flex items-center gap-2">
                <Switch checked={it.ativo} onCheckedChange={() => onToggleAtivo(it, it.ativo)} />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Excluir"
                  onClick={() => onDelete(it)}
                  className="h-8 w-8 text-destructive"
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              </div>
            </div>
            <div className="text-xs">
              <UsageCount count={usage[it.id] || 0} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
