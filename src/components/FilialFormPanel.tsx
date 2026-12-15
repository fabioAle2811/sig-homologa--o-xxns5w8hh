import { useState, useEffect, useMemo, useRef, type ChangeEvent } from 'react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogOverlay,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import {
  Building2,
  Calendar,
  Clock,
  CreditCard,
  FileCheck,
  FileText,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  Users,
  X,
  Instagram,
  Facebook,
} from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { buscarCep, buscarCnae } from '@/services/filiais'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { validarDocumento } from '@/lib/validacao-documento'
import { aplicarMascaraTelefone } from '@/lib/mascara-telefone'
import { useToast } from '@/hooks/use-toast'
import type { Filial, StatusFilial, TipoFilial } from '@/types/inventory'
import type { ContaPagamento, FilialCnae, ClassificacaoCnae } from '@/types/cadastros'
import { listFilialCnaes, createFilialCnae, deleteFilialCnae } from '@/services/filial-cnaes'
import pb from '@/lib/pocketbase/client'

const TIPO_FILIAL_OPTIONS: TipoFilial[] = ['Pizzaria', 'Restaurante', 'Bar', 'Misto']
const STATUS_OPTIONS: StatusFilial[] = ['Ativa', 'Rascunho', 'Inativa']

export function formatFilialDate(dateStr?: string | null): string {
  if (!dateStr) return '—'
  const d = new Date(dateStr)
  if (isNaN(d.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function maskCNPJ(value: string): string {
  const d = (value || '').replace(/\D/g, '').slice(0, 14)
  return d
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2')
}

export function maskCEP(value: string): string {
  const d = (value || '').replace(/\D/g, '').slice(0, 8)
  if (d.length <= 5) return d
  return `${d.slice(0, 5)}-${d.slice(5)}`
}

export function FilialStatusPill({ status }: { status?: StatusFilial | string | null }) {
  const s: StatusFilial =
    status === 'Rascunho' ? 'Rascunho' : status === 'Inativa' ? 'Inativa' : 'Ativa'

  if (s === 'Ativa') {
    return (
      <Badge
        variant="outline"
        className="bg-[#2e6073]/10 text-[#2e6073] border-[#2e6073]/30 text-xs px-2.5 py-0.5 font-medium"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#2e6073] mr-1.5 inline-block" />
        Ativa
      </Badge>
    )
  }
  if (s === 'Rascunho') {
    return (
      <Badge
        variant="outline"
        className="bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800 text-xs px-2.5 py-0.5 font-medium"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mr-1.5 inline-block" />
        Rascunho
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      className="bg-gray-100 text-gray-700 border-gray-300 dark:bg-gray-800/60 dark:text-gray-300 dark:border-gray-700 text-xs px-2.5 py-0.5 font-medium"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-gray-400 mr-1.5 inline-block" />
      Inativa
    </Badge>
  )
}

export type RegimeTributario =
  | 'Simples Nacional'
  | 'Lucro Presumido'
  | 'Lucro Real'
  | 'MEI'
  | 'Isento'

export const REGIME_TRIBUTARIO_OPTIONS: RegimeTributario[] = [
  'Simples Nacional',
  'Lucro Presumido',
  'Lucro Real',
  'MEI',
  'Isento',
]

export function maskInscricaoMunicipal(val: string): string {
  if (!val) return ''
  const digits = val.replace(/\D/g, '').slice(0, 8)
  if (digits.length <= 3) return digits
  if (digits.length <= 6) {
    const rem = digits.length % 3 || 3
    return `${digits.slice(0, rem)}.${digits.slice(rem)}`
  }
  const rem = digits.length - 6
  return `${digits.slice(0, rem)}.${digits.slice(rem, rem + 3)}.${digits.slice(rem + 3)}`
}

export function maskInscricaoEstadual(val: string): string {
  if (!val) return ''
  const trimmed = val.trim()
  if (trimmed.toUpperCase() === 'ISENTO' || 'ISENTO'.startsWith(trimmed.toUpperCase())) {
    return trimmed.toUpperCase().slice(0, 6)
  }
  const digits = val.replace(/\D/g, '').slice(0, 12)
  if (digits.length <= 3) return digits
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}.${digits.slice(9)}`
}

export interface SocioParticipacaoItem {
  id: string
  nome: string
  percentual: number | ''
}

export interface FilialFormSubmitData {
  nome: string
  tipo: TipoFilial
  status: StatusFilial
  ativa: boolean
  razao_social: string
  cnpj: string
  cor_identificacao?: string
  conta_padrao?: string
  nome_fantasia?: string
  inscricao_estadual?: string
  inscricao_municipal?: string
  regime_tributario?: string
  data_fundacao?: string
  endereco_logradouro?: string
  endereco_numero?: string
  endereco_complemento?: string
  endereco_bairro?: string
  endereco_cidade?: string
  endereco_uf?: string
  endereco_cep?: string
  email?: string
  telefone?: string
  telefone_fixo?: string
  celular?: string
  whatsapp?: string
  website?: string
  instagram?: string
  facebook?: string
  formatos_atendimento?: string[]
  participacao_societaria?: { nome: string; percentual: number }[]
  observacoes?: string
  grupo_economico?: string
  filial_pai?: string
  logoFile?: File | null
  removeLogo?: boolean
  linkedContaIds: string[]
}

interface FilialFormPanelProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  filial: Filial | null
  filiaisList: Filial[]
  allContas: ContaPagamento[]
  loading?: boolean
  onSave: (data: FilialFormSubmitData) => Promise<void>
}

export function FilialFormPanel({
  open,
  onOpenChange,
  filial,
  filiaisList,
  allContas,
  loading: parentLoading = false,
  onSave,
}: FilialFormPanelProps) {
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [cnpjTouched, setCnpjTouched] = useState(false)
  const [logoError, setLogoError] = useState<string | null>(null)

  // Form state
  const [nome, setNome] = useState('')
  const [razaoSocial, setRazaoSocial] = useState('')
  const [cnpj, setCnpj] = useState('')
  const [nomeFantasia, setNomeFantasia] = useState('')
  const [inscricaoEstadual, setInscricaoEstadual] = useState('')
  const [inscricaoMunicipal, setInscricaoMunicipal] = useState('')
  const [regimeTributario, setRegimeTributario] = useState<string>('')
  const [dataFundacao, setDataFundacao] = useState('')
  const [email, setEmail] = useState('')
  const [telefoneFixo, setTelefoneFixo] = useState('')
  const [celular, setCelular] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [cep, setCep] = useState('')
  const [logradouro, setLogradouro] = useState('')
  const [numero, setNumero] = useState('')
  const [complemento, setComplemento] = useState('')
  const [bairro, setBairro] = useState('')
  const [cidade, setCidade] = useState('')
  const [uf, setUf] = useState('')
  const [website, setWebsite] = useState('')
  const [instagram, setInstagram] = useState('')
  const [facebook, setFacebook] = useState('')
  const [formatosAtendimento, setFormatosAtendimento] = useState<string[]>([])
  const [corIdentificacao, setCorIdentificacao] = useState('#DC2626')
  const [observacoes, setObservacoes] = useState('')
  const [tipo, setTipo] = useState<TipoFilial>('Pizzaria')
  const [filialPai, setFilialPai] = useState<string>('')
  const [grupoEconomico, setGrupoEconomico] = useState('')
  const [status, setStatus] = useState<StatusFilial>('Ativa')

  // Shareholder participation state (Section 02 - Participação societária)
  const [formFilSocios, setFormFilSocios] = useState<SocioParticipacaoItem[]>([])
  const [sociosErrorInline, setSociosErrorInline] = useState<string | null>(null)

  // Logo state
  const [logoFile, setLogoFile] = useState<File | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [removeLogo, setRemoveLogo] = useState(false)

  // Accounts state (Section 03)
  const [linkedAccountIds, setLinkedAccountIds] = useState<string[]>([])
  const [contaPadraoId, setContaPadraoId] = useState<string>('')
  const [selectedAddContaId, setSelectedAddContaId] = useState<string>('')
  const [loadingAccounts, setLoadingAccounts] = useState(false)
  const [accountsError, setAccountsError] = useState(false)

  // CNAE state (Sub-bloco CNAE da unidade)
  const [cnaes, setCnaes] = useState<FilialCnae[]>([])
  const [loadingCnaes, setLoadingCnaes] = useState(false)
  const [cnaesError, setCnaesError] = useState(false)
  const [addingCnae, setAddingCnae] = useState(false)
  const [showAddCnaeForm, setShowAddCnaeForm] = useState(false)
  const [newCnaeClassificacao, setNewCnaeClassificacao] = useState<ClassificacaoCnae>('Secundario')
  const [newCnaeCodigo, setNewCnaeCodigo] = useState('')
  const [newCnaeDescricao, setNewCnaeDescricao] = useState('')
  const [cnaeErrorInline, setCnaeErrorInline] = useState<string | null>(null)
  const [cnaeDeleteTarget, setCnaeDeleteTarget] = useState<FilialCnae | null>(null)
  const [deletingCnaeId, setDeletingCnaeId] = useState<string | null>(null)
  const [loadingCnaeLookup, setLoadingCnaeLookup] = useState(false)
  const [lastSearchedCnae, setLastSearchedCnae] = useState<string | null>(null)
  const [cnaeDescricaoHighlight, setCnaeDescricaoHighlight] = useState(false)

  // Available parent filiais: all filiais except the current one
  const parentOptions = useMemo(() => {
    return filiaisList.filter((f) => !filial || f.id !== filial.id)
  }, [filiaisList, filial])

  // CEP lookup states
  const [loadingCep, setLoadingCep] = useState(false)
  const [cepInlineError, setCepInlineError] = useState<string | null>(null)
  const [lastSearchedCep, setLastSearchedCep] = useState<string | null>(null)
  const [addressHighlight, setAddressHighlight] = useState(false)

  // Reset / Populate form when filial or open changes
  useEffect(() => {
    if (!open) {
      setLoadingCep(false)
      setCepInlineError(null)
      setLastSearchedCep(null)
      setAddressHighlight(false)
      setLoadingCnaeLookup(false)
      setLastSearchedCnae(null)
      setCnaeDescricaoHighlight(false)
      setLogoFile(null)
      setLogoPreview(null)
      setRemoveLogo(false)
      setLogoError(null)
      setCnpjTouched(false)
      setSelectedAddContaId('')
      setCnaes([])
      setCnaesError(false)
      setShowAddCnaeForm(false)
      setNewCnaeCodigo('')
      setNewCnaeDescricao('')
      setCnaeErrorInline(null)
      setCnaeDeleteTarget(null)
      setDeletingCnaeId(null)
      setFormFilSocios([])
      setSociosErrorInline(null)
      return
    }

    if (filial) {
      setNome(filial.nome || '')
      setRazaoSocial(filial.razao_social || '')
      setCnpj(filial.cnpj ? maskCNPJ(filial.cnpj) : '')
      setNomeFantasia(filial.nome_fantasia || '')
      setInscricaoEstadual(
        filial.inscricao_estadual ? maskInscricaoEstadual(filial.inscricao_estadual) : '',
      )
      setInscricaoMunicipal(
        filial.inscricao_municipal ? maskInscricaoMunicipal(filial.inscricao_municipal) : '',
      )
      setRegimeTributario(filial.regime_tributario || '')
      setDataFundacao(filial.data_fundacao ? filial.data_fundacao.slice(0, 10) : '')
      setEmail(filial.email || '')
      setTelefoneFixo(filial.telefone_fixo ? aplicarMascaraTelefone(filial.telefone_fixo) : '')
      setCelular(filial.celular ? aplicarMascaraTelefone(filial.celular) : '')
      setWhatsapp(filial.whatsapp ? aplicarMascaraTelefone(filial.whatsapp) : '')
      setCep(filial.endereco_cep ? maskCEP(filial.endereco_cep) : '')
      setLogradouro(filial.endereco_logradouro || '')
      setNumero(filial.endereco_numero || '')
      setComplemento(filial.endereco_complemento || '')
      setBairro(filial.endereco_bairro || '')
      setCidade(filial.endereco_cidade || '')
      setUf((filial.endereco_uf || '').toUpperCase().slice(0, 2))
      setWebsite(filial.website || '')
      setInstagram(filial.instagram || '')
      setFacebook(filial.facebook || '')
      setFormatosAtendimento(
        Array.isArray(filial.formatos_atendimento) ? filial.formatos_atendimento : [],
      )
      const rawSocios = filial.participacao_societaria
      if (Array.isArray(rawSocios)) {
        setFormFilSocios(
          rawSocios.map((s, idx) => ({
            id: `socio-${idx}-${Date.now()}-${Math.random()}`,
            nome: s.nome || '',
            percentual:
              typeof s.percentual === 'number' ? s.percentual : Number(s.percentual) || '',
          })),
        )
      } else {
        setFormFilSocios([])
      }
      setSociosErrorInline(null)
      setCorIdentificacao(filial.cor_identificacao || '#DC2626')
      setObservacoes(filial.observacoes || '')
      setTipo(filial.tipo || 'Pizzaria')
      setFilialPai(filial.filial_pai || '')
      setGrupoEconomico(filial.grupo_economico || '')
      const initialStatus: StatusFilial = filial.status
        ? filial.status
        : filial.ativa === false
          ? 'Inativa'
          : 'Ativa'
      setStatus(initialStatus)
      setContaPadraoId(filial.conta_padrao || '')

      const initialCepDigits = (filial.endereco_cep || '').replace(/\D/g, '')
      setLastSearchedCep(initialCepDigits.length === 8 ? initialCepDigits : null)
      setCepInlineError(null)
      setLoadingCep(false)
      setAddressHighlight(false)

      if (filial.logo) {
        const fileUrl = pb.files.getURL(filial, filial.logo)
        setLogoPreview(fileUrl)
      } else {
        setLogoPreview(null)
      }
    } else {
      setNome('')
      setRazaoSocial('')
      setCnpj('')
      setNomeFantasia('')
      setInscricaoEstadual('')
      setInscricaoMunicipal('')
      setRegimeTributario('')
      setDataFundacao('')
      setEmail('')
      setTelefoneFixo('')
      setCelular('')
      setWhatsapp('')
      setCep('')
      setLogradouro('')
      setNumero('')
      setComplemento('')
      setBairro('')
      setCidade('')
      setUf('')
      setWebsite('')
      setInstagram('')
      setFacebook('')
      setFormatosAtendimento([])
      setFormFilSocios([])
      setSociosErrorInline(null)
      setCorIdentificacao('#DC2626')
      setObservacoes('')
      setTipo('Pizzaria')
      setFilialPai('')
      setGrupoEconomico('')
      setStatus('Ativa')
      setContaPadraoId('')
      setLogoPreview(null)
      setLastSearchedCep(null)
      setCepInlineError(null)
      setLoadingCep(false)
      setAddressHighlight(false)
    }

    setLogoFile(null)
    setRemoveLogo(false)
    setLogoError(null)
    setCnpjTouched(false)
    setSelectedAddContaId('')
    setShowAddCnaeForm(false)
    setNewCnaeCodigo('')
    setNewCnaeDescricao('')
    setCnaeErrorInline(null)
    setLoadingCnaeLookup(false)
    setLastSearchedCnae(null)
    setCnaeDescricaoHighlight(false)
    setCnaeDeleteTarget(null)
    setDeletingCnaeId(null)
  }, [open, filial])

  // Auto-busca de CEP quando máscara atinge 8 dígitos
  const handleCepSearch = async (targetCepClean: string) => {
    if (targetCepClean.length !== 8) return
    if (lastSearchedCep === targetCepClean) return

    setLoadingCep(true)
    setCepInlineError(null)

    try {
      const res = await buscarCep(targetCepClean)
      setLogradouro(res.logradouro || '')
      setBairro(res.bairro || '')
      setCidade(res.cidade || '')
      setUf((res.uf || '').toUpperCase().slice(0, 2))
      setLastSearchedCep(targetCepClean)
      setCepInlineError(null)

      // Trigger subtle fade-in animation
      setAddressHighlight(true)
      setTimeout(() => {
        setAddressHighlight(false)
      }, 1000)
    } catch (err: any) {
      const status = err?.status || err?.response?.status || err?.statusCode
      const msg = err?.response?.message || err?.data?.message || err?.message || ''
      const isNotFound =
        status === 404 ||
        msg.toLowerCase().includes('nao encontrado') ||
        msg.toLowerCase().includes('não encontrado')

      if (isNotFound) {
        setCepInlineError('CEP nao encontrado')
      } else {
        toast({
          variant: 'destructive',
          title: 'Nao foi possivel consultar o CEP',
          action: (
            <button
              type="button"
              onClick={() => handleCepSearch(targetCepClean)}
              className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Tentar novamente
            </button>
          ),
        })
      }
    } finally {
      setLoadingCep(false)
    }
  }

  const handleCepChange = (val: string) => {
    const masked = maskCEP(val)
    setCep(masked)
    const cleanDigits = masked.replace(/\D/g, '')

    if (cleanDigits !== lastSearchedCep) {
      setCepInlineError(null)
    }

    if (cleanDigits.length === 8) {
      handleCepSearch(cleanDigits)
    }
  }

  // Auto-busca de descrição de CNAE quando código atinge 7 dígitos
  const handleCnaeSearch = async (cleanCodigo: string) => {
    if (cleanCodigo.length !== 7) return
    if (lastSearchedCnae === cleanCodigo) return

    setLoadingCnaeLookup(true)
    setCnaeErrorInline(null)

    try {
      const res = await buscarCnae(cleanCodigo)
      if (res && res.descricao) {
        setNewCnaeDescricao(res.descricao)
        setLastSearchedCnae(cleanCodigo)
        setCnaeErrorInline(null)

        // Fade-in sutil
        setCnaeDescricaoHighlight(true)
        setTimeout(() => {
          setCnaeDescricaoHighlight(false)
        }, 1000)
      }
    } catch (err: any) {
      const status = err?.status || err?.response?.status || err?.statusCode
      const msg = err?.response?.message || err?.data?.message || err?.message || ''
      const isNotFound =
        status === 404 ||
        msg.toLowerCase().includes('nao encontrado') ||
        msg.toLowerCase().includes('não encontrado')

      if (isNotFound) {
        setCnaeErrorInline('Codigo CNAE nao encontrado')
      } else {
        toast({
          variant: 'destructive',
          title: 'Nao foi possivel consultar o CNAE',
          action: (
            <button
              type="button"
              onClick={() => handleCnaeSearch(cleanCodigo)}
              className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium ring-offset-background transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              Tentar novamente
            </button>
          ),
        })
      }
    } finally {
      setLoadingCnaeLookup(false)
    }
  }

  const handleCnaeCodigoChange = (val: string) => {
    const digitsOnly = val.replace(/\D/g, '').slice(0, 7)
    setNewCnaeCodigo(digitsOnly)

    if (digitsOnly !== lastSearchedCnae) {
      if (cnaeErrorInline === 'Codigo CNAE nao encontrado') {
        setCnaeErrorInline(null)
      }
    }

    if (digitsOnly.length === 7) {
      handleCnaeSearch(digitsOnly)
    }
  }

  // Load CNAEs for current filial
  const fetchFilialCnaesList = async (filialId: string) => {
    setLoadingCnaes(true)
    setCnaesError(false)
    try {
      const records = await listFilialCnaes(filialId)
      setCnaes(records)
    } catch (err) {
      console.error('Erro ao buscar CNAEs:', err)
      setCnaesError(true)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar os CNAEs',
      })
    } finally {
      setLoadingCnaes(false)
    }
  }

  useEffect(() => {
    if (!open) return
    if (filial?.id) {
      fetchFilialCnaesList(filial.id)
    } else {
      setCnaes([])
      setLoadingCnaes(false)
      setCnaesError(false)
    }
  }, [open, filial?.id])

  // Has primary CNAE
  const hasPrimarioCnae = useMemo(() => {
    return cnaes.some((c) => c.classificacao === 'Primario')
  }, [cnaes])

  // Options for adding CNAE: exclude 'Primario' if one already exists
  const availableClassificacoes = useMemo<ClassificacaoCnae[]>(() => {
    const all: ClassificacaoCnae[] = [
      'Primario',
      'Secundario',
      'Terciario',
      'Quarto',
      'Quinto',
      'Sexto',
      'Outros',
    ]
    if (hasPrimarioCnae) {
      return all.filter((c) => c !== 'Primario')
    }
    return all
  }, [hasPrimarioCnae])

  // Keep default classification synchronized
  useEffect(() => {
    if (!availableClassificacoes.includes(newCnaeClassificacao)) {
      setNewCnaeClassificacao(availableClassificacoes[0] || 'Secundario')
    }
  }, [availableClassificacoes, newCnaeClassificacao])

  // Add CNAE action
  const handleAddCnae = async () => {
    if (!filial?.id) {
      setCnaeErrorInline('Salve a filial antes de adicionar CNAEs.')
      return
    }

    const cleanCodigo = newCnaeCodigo.replace(/\D/g, '')
    if (cleanCodigo.length !== 7) {
      setCnaeErrorInline('O código CNAE deve conter exatamente 7 dígitos numéricos.')
      return
    }

    const cleanDescricao = newCnaeDescricao.trim()
    if (!cleanDescricao) {
      setCnaeErrorInline('Informe a descrição da atividade econômica.')
      return
    }

    // Bloquear código duplicado na mesma filial
    const duplicate = cnaes.some((c) => c.codigo.replace(/\D/g, '') === cleanCodigo)
    if (duplicate) {
      setCnaeErrorInline('Este código CNAE já está cadastrado para esta filial.')
      return
    }

    setCnaeErrorInline(null)
    setAddingCnae(true)
    try {
      await createFilialCnae({
        filial: filial.id,
        codigo: cleanCodigo,
        descricao: cleanDescricao,
        classificacao: newCnaeClassificacao,
      })
      // Refresh list
      const updated = await listFilialCnaes(filial.id)
      setCnaes(updated)
      setNewCnaeCodigo('')
      setNewCnaeDescricao('')
      setShowAddCnaeForm(false)
      toast({
        title: 'CNAE adicionado com sucesso.',
      })
    } catch (err) {
      console.error('Erro ao adicionar CNAE:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível adicionar o CNAE',
      })
    } finally {
      setAddingCnae(false)
    }
  }

  // Delete CNAE action
  const handleConfirmDeleteCnae = async () => {
    if (!cnaeDeleteTarget) return
    const target = cnaeDeleteTarget
    setDeletingCnaeId(target.id)
    try {
      await deleteFilialCnae(target.id)
      if (filial?.id) {
        const updated = await listFilialCnaes(filial.id)
        setCnaes(updated)
      } else {
        setCnaes((prev) => prev.filter((c) => c.id !== target.id))
      }
      toast({
        title: 'CNAE removido com sucesso.',
      })
    } catch (err) {
      console.error('Erro ao remover CNAE:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível remover o CNAE',
      })
    } finally {
      setDeletingCnaeId(null)
      setCnaeDeleteTarget(null)
    }
  }

  // Load accounts for current filial
  const fetchLinkedContas = async (filialId: string) => {
    setLoadingAccounts(true)
    setAccountsError(false)
    try {
      const records = await pb.collection('contas_pagamento').getFullList<ContaPagamento>({
        filter: `filiais ~ "${filialId}"`,
        sort: 'nome',
        requestKey: null,
      })
      const ids = records.map((r) => r.id)
      setLinkedAccountIds(ids)
    } catch (err) {
      console.error('Erro ao buscar contas vinculadas:', err)
      setAccountsError(true)
      toast({
        variant: 'destructive',
        title: 'Não foi possível carregar as contas',
        description: 'Tente recarregar os vínculos de contas de pagamento.',
      })
    } finally {
      setLoadingAccounts(false)
    }
  }

  useEffect(() => {
    if (!open) return
    if (filial?.id) {
      fetchLinkedContas(filial.id)
    } else {
      setLinkedAccountIds([])
      setLoadingAccounts(false)
      setAccountsError(false)
    }
  }, [open, filial?.id])

  // Linked accounts objects
  const linkedContas = useMemo(() => {
    return allContas.filter((cp) => linkedAccountIds.includes(cp.id))
  }, [allContas, linkedAccountIds])

  // Available active accounts to add (active and not yet linked)
  const availableToAdd = useMemo(() => {
    return allContas.filter((cp) => cp.ativo && !linkedAccountIds.includes(cp.id))
  }, [allContas, linkedAccountIds])

  // Add account link
  const handleAddConta = () => {
    if (!selectedAddContaId) return
    setLinkedAccountIds((prev) => [...prev, selectedAddContaId])
    // If there is no default yet, set this one as default
    if (!contaPadraoId) {
      setContaPadraoId(selectedAddContaId)
    }
    setSelectedAddContaId('')
  }

  // Remove account link
  const handleRemoveConta = (id: string) => {
    setLinkedAccountIds((prev) => prev.filter((cId) => cId !== id))
    if (contaPadraoId === id) {
      setContaPadraoId('')
    }
  }

  // Set default account
  const handleSetPadrao = (id: string) => {
    setContaPadraoId(id)
  }

  // Handle logo change
  const handleLogoChange = (e: ChangeEvent<HTMLInputElement>) => {
    setLogoError(null)
    const file = e.target.files?.[0]
    if (!file) return

    const validTypes = ['image/jpeg', 'image/png', 'image/jpg']
    if (!validTypes.includes(file.type)) {
      setLogoError('Formato inválido. Apenas JPG e PNG são permitidos.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    const maxSize = 2 * 1024 * 1024 // 2 MB
    if (file.size > maxSize) {
      setLogoError('Arquivo muito grande. O tamanho máximo permitido é 2 MB.')
      if (fileInputRef.current) fileInputRef.current.value = ''
      return
    }

    setLogoFile(file)
    setRemoveLogo(false)
    const objectUrl = URL.createObjectURL(file)
    setLogoPreview(objectUrl)
  }

  const handleRemoveLogo = () => {
    setLogoFile(null)
    setLogoPreview(null)
    setRemoveLogo(true)
    setLogoError(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  // Shareholder participation helpers & validation
  const handleAddSocio = () => {
    setFormFilSocios((prev) => [
      ...prev,
      {
        id: `socio-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        nome: '',
        percentual: '',
      },
    ])
    setSociosErrorInline(null)
  }

  const handleUpdateSocioNome = (id: string, newNome: string) => {
    setFormFilSocios((prev) => prev.map((s) => (s.id === id ? { ...s, nome: newNome } : s)))
    setSociosErrorInline(null)
  }

  const handleUpdateSocioPercentual = (id: string, rawVal: string) => {
    let cleanVal: number | '' = ''
    if (rawVal !== '') {
      const parsed = parseFloat(rawVal.replace(',', '.'))
      if (!isNaN(parsed)) {
        cleanVal = parsed
      }
    }
    setFormFilSocios((prev) => prev.map((s) => (s.id === id ? { ...s, percentual: cleanVal } : s)))
    setSociosErrorInline(null)
  }

  const handleRemoveSocio = (id: string) => {
    setFormFilSocios((prev) => prev.filter((s) => s.id !== id))
    setSociosErrorInline(null)
  }

  // Calculate sum of percentuais
  const totalPercentualSocios = useMemo(() => {
    return formFilSocios.reduce((acc, curr) => {
      const val = typeof curr.percentual === 'number' ? curr.percentual : 0
      return acc + val
    }, 0)
  }, [formFilSocios])

  const sociosExceed100 = totalPercentualSocios > 100
  const sociosHaveIncomplete = useMemo(() => {
    return formFilSocios.some((s) => {
      const nomeTrim = s.nome.trim()
      const p = s.percentual
      return !nomeTrim || p === '' || typeof p !== 'number' || isNaN(p) || p < 0 || p > 100
    })
  }, [formFilSocios])

  // Validation
  const cnpjClean = (cnpj || '').replace(/\D/g, '')
  const cnpjInvalid = cnpjTouched && !!cnpjClean && !validarDocumento(cnpj, 'PJ')
  const canSubmit =
    nome.trim() !== '' &&
    !cnpjInvalid &&
    !sociosExceed100 &&
    !sociosHaveIncomplete &&
    !submitting &&
    !parentLoading

  // Save submit handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()

    // Explicit inline checks for socios
    if (sociosHaveIncomplete) {
      setSociosErrorInline('Informe o nome e o percentual de cada sócio')
      return
    }

    if (sociosExceed100) {
      setSociosErrorInline('A soma das participações não pode ultrapassar 100%')
      return
    }

    if (!canSubmit) return

    if (cnpjClean && !validarDocumento(cnpj, 'PJ')) {
      setCnpjTouched(true)
      toast({
        variant: 'destructive',
        title: 'CNPJ inválido',
        description: 'Verifique os dígitos antes de salvar.',
      })
      return
    }

    // Regra do Primário: Quando uma filial aberta no formulário tem pelo menos um registro de CNAE
    // mas nenhum classificado como Primario, bloquear o salvamento com erro inline em PT-BR
    // "Informe o CNAE principal (Primario)"
    if (cnaes.length > 0 && !hasPrimarioCnae) {
      setCnaeErrorInline('Informe o CNAE principal (Primario)')
      toast({
        variant: 'destructive',
        title: 'Informe o CNAE principal (Primario)',
      })
      return
    }

    setSubmitting(true)
    try {
      const payload: FilialFormSubmitData = {
        nome: nome.trim(),
        tipo,
        status,
        ativa: status === 'Ativa',
        razao_social: razaoSocial.trim(),
        cnpj: cnpjClean,
        cor_identificacao: corIdentificacao || undefined,
        conta_padrao: contaPadraoId || undefined,
        nome_fantasia: nomeFantasia.trim() || undefined,
        inscricao_estadual:
          (inscricaoEstadual.trim().toUpperCase() === 'ISENTO'
            ? 'ISENTO'
            : inscricaoEstadual.replace(/\D/g, '')) || undefined,
        inscricao_municipal: inscricaoMunicipal.replace(/\D/g, '') || undefined,
        regime_tributario: regimeTributario || undefined,
        data_fundacao: dataFundacao || undefined,
        endereco_logradouro: logradouro.trim() || undefined,
        endereco_numero: numero.trim() || undefined,
        endereco_complemento: complemento.trim() || undefined,
        endereco_bairro: bairro.trim() || undefined,
        endereco_cidade: cidade.trim() || undefined,
        endereco_uf: uf.trim().toUpperCase() || undefined,
        endereco_cep: (cep || '').replace(/\D/g, '') || undefined,
        email: email.trim() || undefined,
        telefone: telefoneFixo.trim() || undefined,
        telefone_fixo: telefoneFixo.trim() || undefined,
        celular: celular.trim() || undefined,
        whatsapp: whatsapp.trim() || undefined,
        website: website.trim() || undefined,
        instagram: instagram.trim() || undefined,
        facebook: facebook.trim() || undefined,
        formatos_atendimento: formatosAtendimento,
        participacao_societaria: formFilSocios.map((s) => ({
          nome: s.nome.trim(),
          percentual: Number(s.percentual) || 0,
        })),
        observacoes: observacoes.trim() || undefined,
        grupo_economico: grupoEconomico.trim() || undefined,
        filial_pai: filialPai || undefined,
        logoFile,
        removeLogo,
        linkedContaIds: linkedAccountIds,
      }

      await onSave(payload)
      onOpenChange(false)
    } catch (err) {
      console.error('Erro ao salvar filial:', err)
      toast({
        variant: 'destructive',
        title: 'Não foi possível salvar a filial',
        description: 'Ocorreu um erro ao processar os dados. Tente novamente.',
        action: (
          <Button
            variant="outline"
            size="sm"
            onClick={handleSubmit as any}
            className="text-white border-white/30 hover:bg-white/10"
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            Tentar novamente
          </Button>
        ),
      })
    } finally {
      setSubmitting(false)
    }
  }

  const focusCls =
    'focus-visible:border-[hsl(152_62%_38%)] focus-visible:ring-[hsl(152_62%_38%_/_0.15)]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogOverlay className="bg-black/50 backdrop-blur-[4px]" />
      <DialogContent className="max-w-[98vw] sm:max-w-[96vw] lg:max-w-[94vw] xl:max-w-[1440px] w-full h-[92vh] max-h-[92vh] flex flex-col p-0 gap-0 bg-card rounded-2xl shadow-2xl border border-border overflow-hidden">
        {/* FIXED HEADER */}
        <DialogHeader className="px-6 py-4 border-b border-border bg-card/95 backdrop-blur-sm shrink-0 flex flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-3 min-w-0 pr-6">
            <div
              className="w-10 h-10 rounded-xl border border-border shadow-xs shrink-0 flex items-center justify-center text-white"
              style={{ backgroundColor: corIdentificacao || '#DC2626' }}
            >
              <Building2 className="w-5 h-5 text-white drop-shadow-xs" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2.5 flex-wrap">
                <DialogTitle className="text-xl font-bold text-foreground truncate">
                  {nome ? nome : filial ? 'Editar Filial' : 'Nova Filial'}
                </DialogTitle>
                <FilialStatusPill status={status} />
              </div>
              <p className="text-xs text-muted-foreground truncate mt-0.5">
                {tipo}
                {razaoSocial ? ` · ${razaoSocial}` : ''}
              </p>
            </div>
          </div>
        </DialogHeader>

        {/* SCROLLING BODY WITH 3 NUMBERED SECTIONS */}
        <form
          id="filial-expanded-form"
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto px-6 py-6 space-y-8 bg-background/50"
        >
          {/* SECTION 01 */}
          <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
            <div className="border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-6 h-6 rounded-md bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
                  01
                </span>
                <h3 className="text-sm font-bold text-foreground tracking-tight">Identidade</h3>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Dados cadastrais, fiscais e localização
              </p>
            </div>

            {/* Grid 12 colunas */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
              {/* Linha A: Nome curto (3 cols), Razao social (6 cols), CNPJ (3 cols - estreito) */}
              <div className="md:col-span-3 lg:col-span-3 space-y-1.5">
                <Label htmlFor="filial-nome" className="text-xs font-semibold">
                  Nome curto *
                </Label>
                <Input
                  id="filial-nome"
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  placeholder="Ex: Santo Disco Matriz"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-6 lg:col-span-7 space-y-1.5">
                <Label htmlFor="filial-razao" className="text-xs font-semibold">
                  Razão social
                </Label>
                <Input
                  id="filial-razao"
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  placeholder="Razão Social completa"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-3 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-cnpj" className="text-xs font-semibold">
                  CNPJ
                </Label>
                <Input
                  id="filial-cnpj"
                  value={cnpj}
                  onChange={(e) => setCnpj(maskCNPJ(e.target.value))}
                  onBlur={() => setCnpjTouched(true)}
                  placeholder="00.000.000/0000-00"
                  disabled={submitting}
                  aria-invalid={cnpjInvalid}
                  className={`h-10 text-sm font-mono ${focusCls} ${
                    cnpjInvalid
                      ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                      : ''
                  }`}
                />
                {cnpjInvalid && (
                  <p className="text-[0.75rem] text-destructive mt-1">
                    CNPJ inválido. Verifique os dígitos.
                  </p>
                )}
              </div>

              {/* Linha B: Nome fantasia (generoso), Inscrição Estadual (estreito), Inscrição Municipal (estreito), Regime Tributário (estreito), Data fundação (estreito) */}
              <div className="md:col-span-4 lg:col-span-4 space-y-1.5">
                <Label htmlFor="filial-fantasia" className="text-xs font-semibold">
                  Nome fantasia
                </Label>
                <Input
                  id="filial-fantasia"
                  value={nomeFantasia}
                  onChange={(e) => setNomeFantasia(e.target.value)}
                  placeholder="Nome Fantasia comercial"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-3 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-ie" className="text-xs font-semibold">
                  Inscrição Estadual
                </Label>
                <Input
                  id="filial-ie"
                  value={inscricaoEstadual}
                  onChange={(e) => setInscricaoEstadual(maskInscricaoEstadual(e.target.value))}
                  placeholder="000.000.000.000"
                  disabled={submitting}
                  className={`h-10 text-sm font-mono ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-im" className="text-xs font-semibold">
                  Inscrição Municipal
                </Label>
                <Input
                  id="filial-im"
                  value={inscricaoMunicipal}
                  onChange={(e) => setInscricaoMunicipal(maskInscricaoMunicipal(e.target.value))}
                  placeholder="00.000.000"
                  disabled={submitting}
                  className={`h-10 text-sm font-mono ${focusCls}`}
                />
              </div>

              <div className="md:col-span-3 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-regime" className="text-xs font-semibold">
                  Regime Tributário
                </Label>
                <Select
                  value={regimeTributario}
                  onValueChange={(val) => setRegimeTributario(val === '__empty__' ? '' : val)}
                  disabled={submitting}
                >
                  <SelectTrigger
                    id="filial-regime"
                    aria-label="Regime Tributário"
                    className={`h-10 min-h-[44px] text-sm ${focusCls}`}
                  >
                    <SelectValue placeholder="Selecione o regime" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__empty__" className="text-muted-foreground">
                      Selecione o regime
                    </SelectItem>
                    {REGIME_TRIBUTARIO_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={opt} className="min-h-[44px] cursor-pointer">
                        {opt}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-fundacao" className="text-xs font-semibold">
                  Data fundação
                </Label>
                <Input
                  id="filial-fundacao"
                  type="date"
                  value={dataFundacao}
                  onChange={(e) => setDataFundacao(e.target.value)}
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              {/* Linha C: E-mail institucional (generoso), Telefone fixo (estreito), Celular corporativo (estreito), WhatsApp (estreito) */}
              <div className="md:col-span-5 lg:col-span-5 space-y-1.5">
                <Label htmlFor="filial-email" className="text-xs font-semibold">
                  E-mail institucional
                </Label>
                <Input
                  id="filial-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contato@empresa.com.br"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-3 lg:col-span-3 space-y-1.5">
                <Label htmlFor="filial-telefone-fixo" className="text-xs font-semibold">
                  Telefone fixo
                </Label>
                <Input
                  id="filial-telefone-fixo"
                  value={telefoneFixo}
                  onChange={(e) => setTelefoneFixo(aplicarMascaraTelefone(e.target.value))}
                  placeholder="(00) 0000-0000"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-celular" className="text-xs font-semibold">
                  Celular corporativo
                </Label>
                <Input
                  id="filial-celular"
                  value={celular}
                  onChange={(e) => setCelular(aplicarMascaraTelefone(e.target.value))}
                  placeholder="(00) 90000-0000"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-whatsapp" className="text-xs font-semibold">
                  WhatsApp
                </Label>
                <Input
                  id="filial-whatsapp"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(aplicarMascaraTelefone(e.target.value))}
                  placeholder="(00) 90000-0000"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              {/* Linha D: CEP (estreito), Logradouro (generoso), Numero (estreito), Complemento (estreito) */}
              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-cep" className="text-xs font-semibold">
                  CEP
                </Label>
                <div className="relative">
                  <Input
                    id="filial-cep"
                    value={cep}
                    onChange={(e) => handleCepChange(e.target.value)}
                    placeholder="00000-000"
                    disabled={submitting}
                    className={`h-10 text-sm font-mono ${loadingCep ? 'pr-9' : ''} ${focusCls} ${
                      cepInlineError
                        ? 'border-destructive focus-visible:border-destructive focus-visible:ring-destructive/20'
                        : ''
                    }`}
                  />
                  {loadingCep && (
                    <div
                      role="status"
                      aria-label="Buscando endereço pelo CEP"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-muted-foreground pointer-events-none"
                    >
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    </div>
                  )}
                </div>
                {cepInlineError && (
                  <p role="alert" className="text-[0.75rem] text-destructive leading-tight">
                    {cepInlineError}
                  </p>
                )}
              </div>

              <div className="md:col-span-6 lg:col-span-6 space-y-1.5">
                <Label htmlFor="filial-logradouro" className="text-xs font-semibold">
                  Logradouro
                </Label>
                <Input
                  id="filial-logradouro"
                  value={logradouro}
                  onChange={(e) => setLogradouro(e.target.value)}
                  placeholder="Rua, Avenida, Praça..."
                  disabled={submitting}
                  className={`h-10 text-sm transition-all duration-500 ${
                    addressHighlight ? 'animate-in fade-in bg-primary/5' : ''
                  } ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-numero" className="text-xs font-semibold">
                  Número
                </Label>
                <Input
                  id="filial-numero"
                  value={numero}
                  onChange={(e) => setNumero(e.target.value)}
                  placeholder="123"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 lg:col-span-2 space-y-1.5">
                <Label htmlFor="filial-complemento" className="text-xs font-semibold">
                  Complemento
                </Label>
                <Input
                  id="filial-complemento"
                  value={complemento}
                  onChange={(e) => setComplemento(e.target.value)}
                  placeholder="Sala, Andar..."
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              {/* Linha E: Bairro (generoso), Cidade (generoso), UF (estreito), Website (generoso) */}
              <div className="md:col-span-4 lg:col-span-4 space-y-1.5">
                <Label htmlFor="filial-bairro" className="text-xs font-semibold">
                  Bairro
                </Label>
                <Input
                  id="filial-bairro"
                  value={bairro}
                  onChange={(e) => setBairro(e.target.value)}
                  placeholder="Bairro"
                  disabled={submitting}
                  className={`h-10 text-sm transition-all duration-500 ${
                    addressHighlight ? 'animate-in fade-in bg-primary/5' : ''
                  } ${focusCls}`}
                />
              </div>

              <div className="md:col-span-4 lg:col-span-4 space-y-1.5">
                <Label htmlFor="filial-cidade" className="text-xs font-semibold">
                  Cidade
                </Label>
                <Input
                  id="filial-cidade"
                  value={cidade}
                  onChange={(e) => setCidade(e.target.value)}
                  placeholder="Cidade"
                  disabled={submitting}
                  className={`h-10 text-sm transition-all duration-500 ${
                    addressHighlight ? 'animate-in fade-in bg-primary/5' : ''
                  } ${focusCls}`}
                />
              </div>

              <div className="md:col-span-1 lg:col-span-1 space-y-1.5">
                <Label htmlFor="filial-uf" className="text-xs font-semibold">
                  UF
                </Label>
                <Input
                  id="filial-uf"
                  maxLength={2}
                  value={uf}
                  onChange={(e) => setUf(e.target.value.toUpperCase().slice(0, 2))}
                  placeholder="SP"
                  disabled={submitting}
                  className={`h-10 text-sm font-mono uppercase text-center transition-all duration-500 ${
                    addressHighlight ? 'animate-in fade-in bg-primary/5' : ''
                  } ${focusCls}`}
                />
              </div>

              <div className="md:col-span-3 lg:col-span-3 space-y-1.5">
                <Label htmlFor="filial-website" className="text-xs font-semibold">
                  Website
                </Label>
                <Input
                  id="filial-website"
                  type="url"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://exemplo.com.br"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              {/* Linha E.1: Redes Sociais - Instagram (6) e Facebook (6) */}
              <div className="md:col-span-6 lg:col-span-6 space-y-1.5">
                <Label htmlFor="filial-instagram" className="text-xs font-semibold">
                  Instagram
                </Label>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center justify-center text-muted-foreground pointer-events-none">
                    <Instagram className="w-4 h-4 opacity-70" />
                  </div>
                  <Input
                    id="filial-instagram"
                    value={instagram}
                    onChange={(e) => setInstagram(e.target.value)}
                    placeholder="@sua.marca"
                    disabled={submitting}
                    className={`h-10 text-sm pl-9 ${focusCls}`}
                  />
                </div>
              </div>

              <div className="md:col-span-6 lg:col-span-6 space-y-1.5">
                <Label htmlFor="filial-facebook" className="text-xs font-semibold">
                  Facebook
                </Label>
                <div className="relative">
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center justify-center text-muted-foreground pointer-events-none">
                    <Facebook className="w-4 h-4 opacity-70" />
                  </div>
                  <Input
                    id="filial-facebook"
                    value={facebook}
                    onChange={(e) => setFacebook(e.target.value)}
                    placeholder="facebook.com/suamarca"
                    disabled={submitting}
                    className={`h-10 text-sm pl-9 ${focusCls}`}
                  />
                </div>
              </div>

              {/* Sub-bloco Formatos de atendimento */}
              <div className="md:col-span-12 p-3.5 rounded-lg border border-border bg-muted/20 space-y-2">
                <div>
                  <h5 className="text-xs font-semibold text-foreground">Formatos de atendimento</h5>
                  <p className="text-[11px] text-muted-foreground">Como a unidade atende</p>
                </div>
                <div className="flex flex-wrap items-center gap-6 pt-1">
                  {[
                    { id: 'Delivery', label: 'Delivery' },
                    { id: 'Salao', label: 'Salao' },
                    { id: 'Balcao', label: 'Balcao' },
                  ].map((fmt) => {
                    const isChecked = formatosAtendimento.includes(fmt.id)
                    return (
                      <label
                        key={fmt.id}
                        htmlFor={`formato-${fmt.id}`}
                        className="flex items-center gap-2.5 min-h-[44px] cursor-pointer select-none text-xs font-medium text-foreground hover:text-foreground/80 transition-colors"
                      >
                        <Checkbox
                          id={`formato-${fmt.id}`}
                          checked={isChecked}
                          disabled={submitting}
                          onCheckedChange={(checked) => {
                            if (checked) {
                              setFormatosAtendimento((prev) =>
                                prev.includes(fmt.id) ? prev : [...prev, fmt.id],
                              )
                            } else {
                              setFormatosAtendimento((prev) =>
                                prev.filter((item) => item !== fmt.id),
                              )
                            }
                          }}
                          className="h-4 w-4"
                        />
                        <span>{fmt.label}</span>
                      </label>
                    )
                  })}
                </div>
              </div>

              {/* Linha F: Logo da Filial (2, file upload), Cor de identificacao (2, color picker) e Observacoes gerais (8, text area) */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold">Logo da Filial</Label>
                <div className="flex flex-col gap-2">
                  <div className="relative flex items-center justify-center w-full h-24 rounded-lg border-2 border-dashed border-border hover:border-muted-foreground/40 bg-muted/20 overflow-hidden transition-colors">
                    {logoPreview ? (
                      <div className="relative w-full h-full group p-1 flex items-center justify-center">
                        <img
                          src={logoPreview}
                          alt="Logo da filial"
                          className="max-h-full max-w-full object-contain"
                        />
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          aria-label="Remover logo"
                          disabled={submitting}
                          className="absolute top-1 right-1 p-1 bg-black/60 hover:bg-black/80 text-white rounded-md transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={submitting}
                        className="flex flex-col items-center justify-center w-full h-full text-muted-foreground hover:text-foreground cursor-pointer min-h-[44px]"
                      >
                        <Upload className="w-5 h-5 mb-1" />
                        <span className="text-[11px] font-medium">PNG / JPG</span>
                        <span className="text-[10px] text-muted-foreground">até 2 MB</span>
                      </button>
                    )}
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/jpg"
                    onChange={handleLogoChange}
                    className="hidden"
                    disabled={submitting}
                  />
                  {logoError && (
                    <p className="text-[11px] text-destructive leading-tight">{logoError}</p>
                  )}
                </div>
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <Label htmlFor="filial-cor" className="text-xs font-semibold">
                    Cor de identificação
                  </Label>
                  <TooltipProvider>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label="Info sobre cor de identificação"
                          className="text-muted-foreground hover:text-foreground"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="top">
                        <p className="text-xs max-w-xs">
                          Cor usada para identificar a filial nas telas e relatórios
                        </p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <div className="flex items-center gap-2">
                  <div
                    className="w-10 h-10 rounded-lg border border-border shadow-xs shrink-0 transition-colors"
                    style={{ backgroundColor: corIdentificacao || '#DC2626' }}
                    aria-hidden="true"
                  />
                  <input
                    id="filial-cor"
                    type="color"
                    aria-label="Cor de identificação"
                    value={corIdentificacao || '#DC2626'}
                    onChange={(e) => setCorIdentificacao(e.target.value)}
                    disabled={submitting}
                    className="h-10 w-14 p-1 rounded-lg border border-border bg-card cursor-pointer focus-visible:outline-2 focus-visible:outline-ring"
                  />
                  <span className="text-xs font-mono text-muted-foreground truncate">
                    {corIdentificacao || '#DC2626'}
                  </span>
                </div>
              </div>

              <div className="md:col-span-8 space-y-1.5">
                <Label htmlFor="filial-observacoes" className="text-xs font-semibold">
                  Observações gerais
                </Label>
                <Textarea
                  id="filial-observacoes"
                  rows={3}
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  placeholder="Anotações internas, peculiaridades fiscais ou operacionais..."
                  disabled={submitting}
                  className={`text-sm min-h-[80px] ${focusCls}`}
                />
              </div>
            </div>

            {/* SUB-BLOCO CNAE DA UNIDADE */}
            <div className="mt-6 pt-5 border-t border-border space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-primary" />
                    <h4 className="text-sm font-semibold text-foreground">CNAE da unidade</h4>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Atividades economicas da filial
                  </p>
                </div>

                {/* Controle de adição / Botão para abrir o formulário de adição */}
                <div className="flex items-center gap-2">
                  {!showAddCnaeForm && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setShowAddCnaeForm(true)
                        setCnaeErrorInline(null)
                      }}
                      disabled={loadingCnaes || addingCnae || submitting}
                      className="h-9 text-xs font-medium gap-1 min-h-[44px] sm:min-h-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Adicionar CNAE
                    </Button>
                  )}
                </div>
              </div>

              {/* FORMULÁRIO DE ADIÇÃO DE CNAE */}
              {showAddCnaeForm && (
                <div className="p-4 rounded-lg border border-border/90 bg-muted/20 space-y-3 transition-all animate-in fade-in-50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-foreground">Novo CNAE</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setShowAddCnaeForm(false)
                        setCnaeErrorInline(null)
                        setNewCnaeCodigo('')
                        setNewCnaeDescricao('')
                      }}
                      disabled={addingCnae}
                      aria-label="Fechar formulário de adição de CNAE"
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                    >
                      <X className="w-4 h-4" />
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    {/* Select Classificação */}
                    <div className="sm:col-span-3 space-y-1.5">
                      <Label htmlFor="cnae-classificacao" className="text-xs font-semibold">
                        Classificação *
                      </Label>
                      <Select
                        value={newCnaeClassificacao}
                        onValueChange={(val) => setNewCnaeClassificacao(val as ClassificacaoCnae)}
                        disabled={addingCnae || loadingCnaes}
                      >
                        <SelectTrigger
                          id="cnae-classificacao"
                          className={`h-10 text-xs ${focusCls}`}
                        >
                          <SelectValue placeholder="Selecione..." />
                        </SelectTrigger>
                        <SelectContent>
                          {availableClassificacoes.map((item) => (
                            <SelectItem key={item} value={item}>
                              {item}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Input Código (7 dígitos numéricos com auto-fill e spinner) */}
                    <div className="sm:col-span-3 space-y-1.5">
                      <Label htmlFor="cnae-codigo" className="text-xs font-semibold">
                        Código *
                      </Label>
                      <div className="relative">
                        <Input
                          id="cnae-codigo"
                          type="text"
                          inputMode="numeric"
                          maxLength={7}
                          value={newCnaeCodigo}
                          onChange={(e) => handleCnaeCodigoChange(e.target.value)}
                          placeholder="Ex: 5611201"
                          disabled={addingCnae || loadingCnaes}
                          className={`h-10 text-xs font-mono ${loadingCnaeLookup ? 'pr-9' : ''} ${focusCls}`}
                        />
                        {loadingCnaeLookup && (
                          <div
                            role="status"
                            aria-label="Consultando código CNAE no IBGE"
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center justify-center text-muted-foreground pointer-events-none"
                          >
                            <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Input Descrição (sempre editável manualmente, com fade-in em auto-fill) */}
                    <div className="sm:col-span-4 space-y-1.5">
                      <Label htmlFor="cnae-descricao" className="text-xs font-semibold">
                        Descrição *
                      </Label>
                      <Input
                        id="cnae-descricao"
                        type="text"
                        value={newCnaeDescricao}
                        onChange={(e) => {
                          setNewCnaeDescricao(e.target.value)
                          if (cnaeErrorInline) setCnaeErrorInline(null)
                        }}
                        placeholder="Ex: Restaurantes e similares"
                        disabled={addingCnae || loadingCnaes}
                        className={`h-10 text-xs transition-all duration-500 ${
                          cnaeDescricaoHighlight ? 'animate-in fade-in bg-primary/5' : ''
                        } ${focusCls}`}
                      />
                    </div>

                    {/* Botão Adicionar */}
                    <div className="sm:col-span-2 flex items-center gap-2">
                      <Button
                        type="button"
                        onClick={handleAddCnae}
                        disabled={addingCnae || loadingCnaes || !filial?.id}
                        className="w-full h-10 text-xs font-semibold gap-1 min-h-[44px]"
                      >
                        {addingCnae ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Salvando...
                          </>
                        ) : (
                          <>
                            <Plus className="w-3.5 h-3.5" /> Adicionar
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {!filial?.id && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 font-medium">
                      Salve o cadastro da filial primeiro para poder vincular os registros de CNAE.
                    </p>
                  )}
                </div>
              )}

              {/* Erro inline em PT-BR */}
              {cnaeErrorInline && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs font-medium"
                >
                  {cnaeErrorInline}
                </div>
              )}

              {/* 4 ESTADOS DA LISTA DE CNAEs: LOADING, ERROR, EMPTY, SUCCESS */}
              {loadingCnaes ? (
                // 1. LOADING: linhas de skeleton no formato da lista de CNAEs
                <div className="space-y-2">
                  {Array.from({ length: 2 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-14 rounded-lg bg-muted/40 animate-pulse border border-border"
                    />
                  ))}
                </div>
              ) : cnaesError ? (
                // 3. ERROR: toast em PT-BR com ação de retry
                <div className="flex items-center justify-between p-4 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs">
                  <span>Não foi possível carregar os CNAEs</span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => filial?.id && fetchFilialCnaesList(filial.id)}
                    className="h-8 text-xs gap-1 hover:bg-destructive/20 text-destructive hover:text-destructive min-h-[44px] sm:min-h-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
                  </Button>
                </div>
              ) : cnaes.length === 0 ? (
                // 2. EMPTY: dica centralizada "Nenhum CNAE cadastrado"
                <div className="flex flex-col items-center justify-center p-6 rounded-lg border border-dashed border-border text-center bg-muted/10">
                  <FileText className="w-7 h-7 text-muted-foreground mb-1.5 opacity-60" />
                  <p className="text-xs font-semibold text-foreground">Nenhum CNAE cadastrado</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Adicione os códigos de atividades econômicas da filial acima.
                  </p>
                </div>
              ) : (
                // 4. SUCCESS: lista com fade-in sutil, pílulas de classificação e botão de remoção
                <div className="divide-y divide-border rounded-lg border border-border overflow-hidden bg-card transition-all animate-in fade-in-50">
                  {cnaes.map((item) => {
                    const isPrimario = item.classificacao === 'Primario'
                    return (
                      <div
                        key={item.id}
                        className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {/* Pílula de classificação */}
                          {isPrimario ? (
                            <Badge className="bg-[hsl(152_62%_38%)] text-white text-[11px] px-2.5 py-0.5 font-semibold shrink-0">
                              <Star className="w-3 h-3 mr-1 fill-white" /> Primário
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="bg-muted text-muted-foreground text-[11px] px-2.5 py-0.5 font-medium shrink-0"
                            >
                              {item.classificacao}
                            </Badge>
                          )}

                          {/* Código e Descrição */}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-mono font-semibold text-foreground tracking-wide">
                                {item.codigo}
                              </span>
                              <span className="text-xs text-muted-foreground font-normal">·</span>
                              <span className="text-xs text-foreground font-medium truncate">
                                {item.descricao}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Botão de Remover com confirmação */}
                        <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => setCnaeDeleteTarget(item)}
                            disabled={deletingCnaeId === item.id || submitting}
                            aria-label={`Remover CNAE ${item.codigo}`}
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg"
                          >
                            {deletingCnaeId === item.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </Button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

          {/* SECTION 02 */}
          <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
            <div className="border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <span className="flex items-center justify-center w-6 h-6 rounded-md bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
                  02
                </span>
                <h3 className="text-sm font-bold text-foreground tracking-tight">
                  Estrutura e Governança
                </h3>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Hierarquia societária e parâmetros fiscais
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5">
              {/* Linha A: Tipo de unidade (2), Filial pai (4), Grupo economico / Regional (4), Status da Filial (2) */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold">Tipo de unidade *</Label>
                <Select
                  value={tipo}
                  onValueChange={(v) => setTipo(v as TipoFilial)}
                  disabled={submitting}
                >
                  <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIPO_FILIAL_OPTIONS.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <Label className="text-xs font-semibold">Filial pai</Label>
                <Select
                  value={filialPai || '__NONE__'}
                  onValueChange={(v) => setFilialPai(v === '__NONE__' ? '' : v)}
                  disabled={submitting}
                >
                  <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                    <SelectValue placeholder="Sem filial pai" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__">
                      <span className="text-muted-foreground">Sem filial pai</span>
                    </SelectItem>
                    {parentOptions.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.nome}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="md:col-span-4 space-y-1.5">
                <Label htmlFor="filial-grupo-economico" className="text-xs font-semibold">
                  Grupo econômico / Regional
                </Label>
                <Input
                  id="filial-grupo-economico"
                  value={grupoEconomico}
                  onChange={(e) => setGrupoEconomico(e.target.value)}
                  placeholder="Ex: Grupo Santo Disco - SP"
                  disabled={submitting}
                  className={`h-10 text-sm ${focusCls}`}
                />
              </div>

              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold">Status da Filial *</Label>
                <Select
                  value={status}
                  onValueChange={(v) => setStatus(v as StatusFilial)}
                  disabled={submitting}
                >
                  <SelectTrigger className={`h-10 text-sm ${focusCls}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_OPTIONS.map((st) => (
                      <SelectItem key={st} value={st}>
                        {st}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Linha B: Status de registro (2, read-only), Criado em (3, read-only), Ultima atualizacao (3, read-only) */}
              <div className="md:col-span-2 space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">
                  Status de registro
                </Label>
                <div className="h-10 px-3 flex items-center rounded-lg border border-border bg-muted/30 text-xs font-medium text-foreground">
                  {filial?.id ? 'Registrado' : 'Novo registro'}
                </div>
              </div>

              <div className="md:col-span-5 space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" /> Criado em
                </Label>
                <div className="h-10 px-3 flex items-center rounded-lg border border-border bg-muted/30 text-xs font-mono text-muted-foreground">
                  {filial?.created ? formatFilialDate(filial.created) : '—'}
                </div>
              </div>

              <div className="md:col-span-5 space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> Última atualização
                </Label>
                <div className="h-10 px-3 flex items-center rounded-lg border border-border bg-muted/30 text-xs font-mono text-muted-foreground">
                  {filial?.updated ? formatFilialDate(filial.updated) : '—'}
                </div>
              </div>
            </div>

            {/* SUB-BLOCO PARTICIPAÇÃO SOCIETÁRIA */}
            <div className="mt-6 pt-5 border-t border-border space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-primary" />
                    <h4 className="text-sm font-semibold text-foreground">
                      Participação societária
                    </h4>
                  </div>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Sócios e percentuais de participação
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleAddSocio}
                    disabled={submitting}
                    className="h-9 text-xs font-medium gap-1 min-h-[44px] sm:min-h-0"
                  >
                    <Plus className="w-3.5 h-3.5" /> Adicionar sócio
                  </Button>
                </div>
              </div>

              {/* Erro inline em PT-BR */}
              {sociosErrorInline && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs font-medium"
                >
                  {sociosErrorInline}
                </div>
              )}

              {/* Aviso quando soma excede 100% */}
              {sociosExceed100 && !sociosErrorInline && (
                <div
                  role="alert"
                  className="p-2.5 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs font-medium"
                >
                  A soma das participações não pode ultrapassar 100%
                </div>
              )}

              {/* Estados da lista de sócios */}
              {submitting ? (
                // LOADING: shareholder rows show skeletons, inputs disabled
                <div className="space-y-2">
                  {Array.from({ length: formFilSocios.length || 2 }).map((_, i) => (
                    <div
                      key={i}
                      className="h-12 rounded-lg bg-muted/40 animate-pulse border border-border"
                    />
                  ))}
                </div>
              ) : formFilSocios.length === 0 ? (
                // EMPTY: centered hint "Nenhum sócio cadastrado"
                <div className="flex flex-col items-center justify-center p-6 rounded-lg border border-dashed border-border text-center bg-muted/10">
                  <Users className="w-7 h-7 text-muted-foreground mb-1.5 opacity-60" />
                  <p className="text-xs font-semibold text-foreground">Nenhum sócio cadastrado</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Adicione os sócios da unidade e seus percentuais de participação acima.
                  </p>
                </div>
              ) : (
                // LISTA DE SÓCIOS
                <div className="space-y-2.5">
                  <div className="divide-y divide-border rounded-lg border border-border overflow-hidden bg-card transition-all animate-in fade-in-50">
                    {formFilSocios.map((socio, idx) => (
                      <div
                        key={socio.id}
                        className="p-3 flex flex-col sm:flex-row sm:items-center gap-3 hover:bg-muted/20 transition-colors"
                      >
                        {/* Campo Nome (generoso) */}
                        <div className="flex-1 min-w-0 space-y-1">
                          <Label
                            htmlFor={`socio-nome-${socio.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Nome do sócio *
                          </Label>
                          <Input
                            id={`socio-nome-${socio.id}`}
                            value={socio.nome}
                            onChange={(e) => handleUpdateSocioNome(socio.id, e.target.value)}
                            placeholder="Nome completo do sócio"
                            disabled={submitting}
                            className={`h-10 text-sm ${focusCls} ${
                              !socio.nome.trim() && sociosErrorInline
                                ? 'border-destructive focus-visible:border-destructive'
                                : ''
                            }`}
                          />
                        </div>

                        {/* Campo Percentual (estreito) */}
                        <div className="w-full sm:w-36 shrink-0 space-y-1">
                          <Label
                            htmlFor={`socio-percentual-${socio.id}`}
                            className="text-[11px] font-medium text-muted-foreground"
                          >
                            Participação (%) *
                          </Label>
                          <div className="relative">
                            <Input
                              id={`socio-percentual-${socio.id}`}
                              type="number"
                              min={0}
                              max={100}
                              step="any"
                              value={socio.percentual}
                              onChange={(e) =>
                                handleUpdateSocioPercentual(socio.id, e.target.value)
                              }
                              placeholder="0,00"
                              disabled={submitting}
                              className={`h-10 text-sm font-mono pr-8 ${focusCls} ${
                                (socio.percentual === '' ||
                                  socio.percentual < 0 ||
                                  socio.percentual > 100) &&
                                sociosErrorInline
                                  ? 'border-destructive focus-visible:border-destructive'
                                  : ''
                              }`}
                            />
                            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground pointer-events-none">
                              %
                            </span>
                          </div>
                        </div>

                        {/* Botão Remover (sem confirmação, touch target >= 44px, aria-label) */}
                        <div className="sm:self-end pb-0.5 flex items-center justify-end">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => handleRemoveSocio(socio.id)}
                            disabled={submitting}
                            aria-label={`Remover sócio ${socio.nome || idx + 1}`}
                            className="h-10 w-10 min-h-[44px] min-w-[44px] text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Resumo da soma de participações */}
                  <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-muted/30 border border-border text-xs">
                    <span className="text-muted-foreground font-medium">
                      Total de participação:
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        sociosExceed100
                          ? 'text-destructive'
                          : totalPercentualSocios === 100
                            ? 'text-[hsl(152_62%_38%)]'
                            : 'text-foreground'
                      }`}
                    >
                      {totalPercentualSocios.toLocaleString('pt-BR', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                      %
                    </span>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* SECTION 03 */}
          <section className="space-y-4 rounded-xl border border-border/80 bg-card p-5 shadow-xs">
            <div className="border-b border-border pb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="flex items-center justify-center w-6 h-6 rounded-md bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
                    03
                  </span>
                  <h3 className="text-sm font-bold text-foreground tracking-tight">
                    Contas Bancárias
                  </h3>
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  Contas de pagamento vinculadas à filial
                </p>
              </div>

              {/* Add Account Control */}
              <div className="flex items-center gap-2">
                <Select
                  value={selectedAddContaId || '__NONE__'}
                  onValueChange={(v) => setSelectedAddContaId(v === '__NONE__' ? '' : v)}
                  disabled={submitting || availableToAdd.length === 0}
                >
                  <SelectTrigger className={`h-9 w-[220px] text-xs ${focusCls}`}>
                    <SelectValue
                      placeholder={
                        availableToAdd.length === 0
                          ? 'Nenhuma conta disponível'
                          : 'Selecionar conta...'
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__">
                      <span className="text-muted-foreground">Selecione uma conta</span>
                    </SelectItem>
                    {availableToAdd.map((cp) => (
                      <SelectItem key={cp.id} value={cp.id}>
                        {cp.nome} ({cp.tipo})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddConta}
                  disabled={!selectedAddContaId || submitting}
                  className="h-9 text-xs font-semibold gap-1 min-h-[44px] sm:min-h-0"
                >
                  <Plus className="w-3.5 h-3.5" /> Adicionar conta
                </Button>
              </div>
            </div>

            {/* List / Loading / Empty / Error state */}
            {loadingAccounts ? (
              <div className="space-y-2">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="h-14 rounded-lg bg-muted/40 animate-pulse border border-border"
                  />
                ))}
              </div>
            ) : accountsError ? (
              <div className="flex items-center justify-between p-4 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-xs">
                <span>Não foi possível carregar as contas</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => filial?.id && fetchLinkedContas(filial.id)}
                  className="h-7 text-xs gap-1 hover:bg-destructive/20 text-destructive hover:text-destructive"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Tentar novamente
                </Button>
              </div>
            ) : linkedContas.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-8 rounded-lg border border-dashed border-border text-center bg-muted/10">
                <CreditCard className="w-8 h-8 text-muted-foreground mb-2" />
                <p className="text-xs font-semibold text-foreground">Nenhuma conta vinculada</p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Adicione contas de pagamento usando o seletor acima.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-border rounded-lg border border-border overflow-hidden bg-card">
                {linkedContas.map((cp) => {
                  const isPadrao = contaPadraoId === cp.id
                  return (
                    <div
                      key={cp.id}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-muted/30 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-muted text-muted-foreground shrink-0">
                          <CreditCard className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold text-foreground truncate">
                              {cp.nome}
                            </span>
                            {isPadrao && (
                              <Badge className="bg-[hsl(152_62%_38%)] text-white text-[10px] px-2 py-0 font-medium">
                                <Star className="w-3 h-3 mr-1 fill-white" /> Conta Padrão
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                            {cp.tipo}
                            {cp.banco ? ` · Banco: ${cp.banco}` : ''}
                            {cp.agencia ? ` · Agência: ${cp.agencia}` : ''}
                            {cp.conta ? ` · Conta: ${cp.conta}` : ''}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                        {!isPadrao && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleSetPadrao(cp.id)}
                            disabled={submitting}
                            className="h-8 text-xs text-muted-foreground hover:text-foreground gap-1 min-h-[44px] sm:min-h-0"
                          >
                            <FileCheck className="w-3.5 h-3.5" /> Definir como padrão
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRemoveConta(cp.id)}
                          disabled={submitting}
                          aria-label={`Remover vínculo com a conta ${cp.nome}`}
                          className="h-8 w-8 text-destructive hover:bg-destructive/10 min-h-[44px] sm:min-h-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </form>

        {/* FIXED FOOTER */}
        <DialogFooter className="px-6 py-4 border-t border-border bg-card/95 backdrop-blur-sm shrink-0 flex flex-row items-center justify-end gap-3 space-x-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
            className="h-10 px-5 rounded-lg border-border font-medium min-h-[44px]"
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            form="filial-expanded-form"
            disabled={!canSubmit}
            className="h-10 px-6 rounded-lg bg-[hsl(152_62%_38%)] font-semibold text-white hover:bg-[hsl(152_62%_38%_/_0.9)] gap-2 shadow-xs min-h-[44px]"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </>
            ) : (
              'Salvar Alterações'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>

      {/* CONFIRMAÇÃO DE EXCLUSÃO DE CNAE EM PT-BR */}
      <AlertDialog
        open={Boolean(cnaeDeleteTarget)}
        onOpenChange={(openVal) => !openVal && setCnaeDeleteTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover CNAE?</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja remover o CNAE{' '}
              <strong className="text-foreground font-mono">{cnaeDeleteTarget?.codigo}</strong> (
              {cnaeDeleteTarget?.descricao}) desta filial? Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={Boolean(deletingCnaeId)} className="min-h-[44px]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDeleteCnae}
              disabled={Boolean(deletingCnaeId)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 min-h-[44px]"
            >
              {deletingCnaeId ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Removendo...
                </>
              ) : (
                'Remover'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  )
}
