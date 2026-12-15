import React, { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Upload,
  X,
  FileText,
  FileDown,
  Loader2,
  AlertCircle,
  Sparkles,
  Check,
  ChevronsUpDown,
  Calendar,
  AlignLeft,
  RefreshCw,
} from 'lucide-react'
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/hooks/use-toast'
import {
  useCreateCompromisso,
  useUpdateCompromisso,
  useCompromissoDetail,
  useCompromissoFormOptions,
  useAnalyzeDocument,
  usePlanoContasForCompromissos,
} from '@/hooks/use-compromissos'
import { decryptAndRenderForAnalysis } from '@/services/compromissosDecrypt'
import type {
  TipoCompromisso,
  CreateCompromissoInput,
  UpdateCompromissoInput,
} from '@/types/compromissos'

const MAX_FILE_SIZE = 10 * 1024 * 1024 // 10 MiB
const ALLOWED_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg']

export default function CompromissoNew() {
  const { id } = useParams<{ id: string }>()
  const isEditMode = Boolean(id)
  const navigate = useNavigate()
  const { toast } = useToast()

  const {
    filiais,
    users,
    loading: loadingOptions,
    error: errorOptions,
  } = useCompromissoFormOptions()
  const { submit: submitCreate, status: createStatus } = useCreateCompromisso()
  const { submit: submitUpdate, status: updateStatus } = useUpdateCompromisso()
  const {
    data: existingCompromisso,
    status: detailStatus,
    error: detailError,
    refetch: refetchDetail,
  } = useCompromissoDetail(isEditMode ? id : undefined)
  const {
    analyze,
    status: analyzeStatus,
    error: analyzeError,
    reset: resetAnalyze,
  } = useAnalyzeDocument()
  const {
    options: planoContasOptions,
    status: planoContasStatus,
    error: planoContasError,
  } = usePlanoContasForCompromissos()

  // Seção 1 — Análise do Documento (IA) / Anexo
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [documentoTipo, setDocumentoTipo] = useState('')
  const [documentoNumero, setDocumentoNumero] = useState('')
  const [documentoEmissor, setDocumentoEmissor] = useState('')
  const [documentoDataEmissao, setDocumentoDataEmissao] = useState('')

  // Anexo existente em modo edição
  const [existingArquivoUrl, setExistingArquivoUrl] = useState<string | null>(null)
  const [manterArquivoExistente, setManterArquivoExistente] = useState<boolean>(true)

  // Seção 2 — Informações Principais
  const [titulo, setTitulo] = useState('')
  const [planoContaId, setPlanoContaId] = useState<string | null>(null)
  const [planoContaPopoverOpen, setPlanoContaPopoverOpen] = useState(false)
  const [filialId, setFilialId] = useState('')
  const [tipo, setTipo] = useState<TipoCompromisso>('Outro')
  const [responsaveisIds, setResponsaveisIds] = useState<string[]>([])
  const [responsaveisPopoverOpen, setResponsaveisPopoverOpen] = useState(false)

  // Seção 3 — Datas e Alerta
  const [dataEmissao, setDataEmissao] = useState('')
  const [dataVencimento, setDataVencimento] = useState('')
  const [diasAlerta, setDiasAlerta] = useState<number>(60)

  // Seção 4 — Detalhes
  const [descricao, setDescricao] = useState('')
  const [observacoes, setObservacoes] = useState('')

  // Popula os campos quando existingCompromisso for carregado (Modo Edição)
  useEffect(() => {
    if (!isEditMode || !existingCompromisso) return

    setTitulo(existingCompromisso.titulo || '')
    setTipo(existingCompromisso.tipo || 'Outro')
    setFilialId(existingCompromisso.filial_id || '')
    setResponsaveisIds(existingCompromisso.responsavel_id || [])
    setPlanoContaId(existingCompromisso.plano_conta_id || null)

    // Formata datas para YYYY-MM-DD
    const parseDateInput = (val: string | null | undefined) => {
      if (!val) return ''
      if (val.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(val)) {
        return val.substring(0, 10)
      }
      return val
    }

    setDataEmissao(parseDateInput(existingCompromisso.data_emissao))
    setDataVencimento(parseDateInput(existingCompromisso.data_vencimento))
    setDiasAlerta(
      typeof existingCompromisso.dias_alerta === 'number' ? existingCompromisso.dias_alerta : 60,
    )

    setDescricao(existingCompromisso.descricao || '')
    setObservacoes(existingCompromisso.observacoes || '')

    setDocumentoTipo(existingCompromisso.documento_tipo || '')
    setDocumentoNumero(existingCompromisso.documento_numero || '')
    setDocumentoEmissor(existingCompromisso.documento_emissor || '')
    setDocumentoDataEmissao(parseDateInput(existingCompromisso.documento_data_emissao))

    if (existingCompromisso.arquivo) {
      setExistingArquivoUrl(existingCompromisso.arquivo)
      setManterArquivoExistente(true)
    } else {
      setExistingArquivoUrl(null)
      setManterArquivoExistente(false)
    }
  }, [isEditMode, existingCompromisso])

  // Rastreamento de quais campos foram preenchidos pela IA
  const [aiFilledFields, setAiFilledFields] = useState<{
    titulo: boolean
    tipo: boolean
    dataVencimento: boolean
    descricao: boolean
    documentoTipo: boolean
    documentoNumero: boolean
    documentoEmissor: boolean
    documentoDataEmissao: boolean
  }>({
    titulo: false,
    tipo: false,
    dataVencimento: false,
    descricao: false,
    documentoTipo: false,
    documentoNumero: false,
    documentoEmissor: false,
    documentoDataEmissao: false,
  })

  // Notificação toast única se falhar carregamento de plano de contas (não-bloqueante)
  useEffect(() => {
    if (planoContasStatus === 'error') {
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar plano de contas',
        description: 'Não foi possível carregar o plano de contas.',
      })
    }
  }, [planoContasStatus, toast])

  // Validação inline de datas: data de vencimento deve ser posterior à emissão
  const isDateInvalid = Boolean(
    dataEmissao &&
    dataVencimento &&
    new Date(dataVencimento).getTime() <= new Date(dataEmissao).getTime(),
  )

  // Validação de campos obrigatórios
  const isFormValid =
    titulo.trim().length > 0 &&
    tipo.length > 0 &&
    filialId.trim().length > 0 &&
    dataVencimento.trim().length > 0 &&
    !isDateInvalid &&
    !fileError &&
    diasAlerta >= 1 &&
    diasAlerta <= 365

  // Upload handlers
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setFileError(null)
    const file = e.target.files?.[0]
    if (!file) return

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setFileError('Formato não suportado. Use PDF, PNG ou JPG.')
      e.target.value = ''
      return
    }

    if (file.size > MAX_FILE_SIZE) {
      setFileError('Arquivo muito grande. Máximo 10 MB.')
      e.target.value = ''
      return
    }

    setArquivo(file)
    resetAnalyze()
  }

  const handleRemoveFile = () => {
    setArquivo(null)
    setFileError(null)
    resetAnalyze()
  }

  // Análise com IA — com decrypt automático de PDF protegido (recurso replicado do Mercearia)
  const handleAnalyzeWithAI = async () => {
    if (!arquivo || analyzeStatus === 'analyzing') return

    // 1. Decrypt + render: PDF cifrado é aberto com as senhas padrão do grupo e
    //    a 1ª página vira JPEG para a IA. O anexo original (cifrado) NÃO é alterado.
    let arquivoParaAnalise = arquivo
    try {
      const prep = await decryptAndRenderForAnalysis(arquivo)
      if (!prep.ok) {
        if (prep.motivo === 'senha_desconhecida') {
          toast({
            variant: 'destructive',
            title: 'PDF protegido por senha',
            description:
              'A senha não é nenhum dos padrões do grupo (4 dígitos do CNPJ). Remova a proteção ou preencha os campos manualmente.',
          })
        } else {
          toast({
            variant: 'destructive',
            title: 'Arquivo inválido',
            description:
              'Não foi possível ler o arquivo' +
              (prep.detalhe ? ` (${prep.detalhe})` : '') +
              '. Verifique se o PDF não está corrompido.',
          })
        }
        return
      }
      if (prep.decrypted) {
        // Converte o dataURL do JPEG renderizado em File para o fluxo de análise existente
        const res = await fetch(prep.dataUrl as string)
        const blob = await res.blob()
        const nomeBase = arquivo.name.replace(/\.pdf$/i, '')
        arquivoParaAnalise = new File([blob], `${nomeBase}_analise.jpg`, { type: 'image/jpeg' })
        toast({
          title: 'PDF desbloqueado',
          description: 'Documento aberto com a senha padrão do grupo. Analisando...',
        })
      }
    } catch (prepErr) {
      console.error('[CompromissoNew] Falha no decrypt/render:', prepErr)
      toast({
        variant: 'destructive',
        title: 'Erro na preparação do documento',
        description: 'Não foi possível preparar o PDF para análise. Tente novamente.',
      })
      return
    }

    const result = await analyze(arquivoParaAnalise)
    if (!result) {
      toast({
        variant: 'destructive',
        title: 'Erro na análise',
        description: 'Não foi possível analisar o documento. Preencha os campos manualmente.',
      })
      return
    }

    const updatedAiFields = { ...aiFilledFields }

    // Título sugerido
    if (!titulo.trim() && result.titulo_sugerido && result.titulo_sugerido.trim()) {
      setTitulo(result.titulo_sugerido.trim())
      updatedAiFields.titulo = true
    }

    // Tipo sugerido
    const validTipos: TipoCompromisso[] = [
      'Licença',
      'Certificado',
      'Contrato',
      'Seguro',
      'Alvará',
      'Outro',
    ]
    if (result.tipo_sugerido && validTipos.includes(result.tipo_sugerido as TipoCompromisso)) {
      setTipo(result.tipo_sugerido as TipoCompromisso)
      updatedAiFields.tipo = true
    }

    // Data de vencimento
    const dateRegex = /^\d{4}-\d{2}-\d{2}$/
    if (result.data_vencimento && dateRegex.test(result.data_vencimento.trim())) {
      setDataVencimento(result.data_vencimento.trim())
      updatedAiFields.dataVencimento = true
    }

    // Campos IA do documento
    if (result.documento_tipo && result.documento_tipo.trim()) {
      setDocumentoTipo(result.documento_tipo.trim())
      updatedAiFields.documentoTipo = true
    }

    if (result.documento_numero && result.documento_numero.trim()) {
      setDocumentoNumero(result.documento_numero.trim())
      updatedAiFields.documentoNumero = true
    }

    if (result.documento_emissor && result.documento_emissor.trim()) {
      setDocumentoEmissor(result.documento_emissor.trim())
      updatedAiFields.documentoEmissor = true
    }

    if (result.documento_data_emissao && dateRegex.test(result.documento_data_emissao.trim())) {
      setDocumentoDataEmissao(result.documento_data_emissao.trim())
      updatedAiFields.documentoDataEmissao = true
    }

    // Descrição sugerida
    if (result.descricao_sugerida && result.descricao_sugerida.trim()) {
      setDescricao(result.descricao_sugerida.trim())
      updatedAiFields.descricao = true
    }

    setAiFilledFields(updatedAiFields)

    toast({
      title: 'Documento analisado!',
      description: 'Documento analisado! Revise os campos pré-preenchidos.',
    })
  }

  // Helper para remover o badge de IA quando editado manualmente
  const clearAiBadge = (field: keyof typeof aiFilledFields) => {
    if (aiFilledFields[field]) {
      setAiFilledFields((prev) => ({ ...prev, [field]: false }))
    }
  }

  // Usuários válidos (guard contra IDs nulos/vazios)
  const validUsers = useMemo(() => {
    if (!Array.isArray(users)) return []
    return users.filter((u) => Boolean(u?.id && typeof u.id === 'string' && u.id.trim() !== ''))
  }, [users])

  // Usuários selecionados mapeados para visualização como chips
  const selectedUsers = useMemo(() => {
    return responsaveisIds
      .map((id) => validUsers.find((u) => u.id === id))
      .filter((u): u is { id: string; name: string } => Boolean(u))
  }, [responsaveisIds, validUsers])

  const toggleUserSelection = (userId: string) => {
    setResponsaveisIds((prev) => {
      if (prev.includes(userId)) {
        return prev.filter((id) => id !== userId)
      }
      return [...prev, userId]
    })
  }

  const removeUserSelection = (userId: string) => {
    setResponsaveisIds((prev) => prev.filter((id) => id !== userId))
  }

  const clearAllUsers = () => {
    setResponsaveisIds([])
  }

  // Filiais válidas (guard)
  const validFiliais = useMemo(() => {
    if (!Array.isArray(filiais)) return []
    return filiais.filter((f) => Boolean(f?.id && typeof f.id === 'string' && f.id.trim() !== ''))
  }, [filiais])

  // Plano de contas válidos (guard)
  const validPlanoContas = useMemo(() => {
    if (!Array.isArray(planoContasOptions)) return []
    return planoContasOptions.filter((opt) =>
      Boolean(opt?.id && typeof opt.id === 'string' && opt.id.trim() !== ''),
    )
  }, [planoContasOptions])

  // Submit
  const isSubmitting = isEditMode ? updateStatus === 'submitting' : createStatus === 'submitting'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isFormValid || isSubmitting) return

    if (isEditMode && id) {
      const payload: UpdateCompromissoInput = {
        titulo: titulo.trim(),
        tipo,
        filial_id: filialId,
        responsavel_id: responsaveisIds,
        plano_conta_id: planoContaId,
        data_emissao: dataEmissao || null,
        data_vencimento: dataVencimento,
        dias_alerta: diasAlerta,
        descricao: descricao.trim() || null,
        observacoes: observacoes.trim() || null,
        arquivo,
        manterArquivoExistente: arquivo ? false : manterArquivoExistente,
        documento_tipo: documentoTipo.trim() || null,
        documento_numero: documentoNumero.trim() || null,
        documento_emissor: documentoEmissor.trim() || null,
        documento_data_emissao: documentoDataEmissao || null,
      }

      const result = await submitUpdate(id, payload)
      if (result) {
        toast({
          title: 'Sucesso',
          description: 'Compromisso atualizado com sucesso!',
        })
        navigate(`/compromissos/${id}`)
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao atualizar compromisso',
          description:
            'Não foi possível atualizar o compromisso. Verifique os dados e tente novamente.',
        })
      }
    } else {
      const payload: CreateCompromissoInput = {
        titulo: titulo.trim(),
        tipo,
        filial_id: filialId,
        responsavel_id: responsaveisIds,
        plano_conta_id: planoContaId,
        data_emissao: dataEmissao || null,
        data_vencimento: dataVencimento,
        dias_alerta: diasAlerta,
        descricao: descricao.trim() || null,
        observacoes: observacoes.trim() || null,
        arquivo,
        documento_tipo: documentoTipo.trim() || null,
        documento_numero: documentoNumero.trim() || null,
        documento_emissor: documentoEmissor.trim() || null,
        documento_data_emissao: documentoDataEmissao || null,
      }

      const result = await submitCreate(payload)
      if (result) {
        toast({
          title: 'Sucesso',
          description: 'Compromisso criado com sucesso!',
        })
        navigate('/compromissos')
      } else {
        toast({
          variant: 'destructive',
          title: 'Erro ao criar compromisso',
          description:
            'Não foi possível criar o compromisso. Verifique os dados e tente novamente.',
        })
      }
    }
  }

  // Estado de carregamento do detalhe em modo edição
  if (isEditMode && (detailStatus === 'loading' || detailStatus === 'idle')) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
        <p className="text-sm text-muted-foreground">Carregando dados do compromisso...</p>
      </div>
    )
  }

  // Estado de erro do detalhe em modo edição
  if (isEditMode && (detailStatus === 'error' || !existingCompromisso)) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-4">
        <AlertCircle className="w-12 h-12 text-[#b8aab4] mx-auto" />
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-[#1b0714]">Compromisso não encontrado</h2>
          <p className="text-sm text-muted-foreground">
            {detailError || 'Não foi possível carregar os dados deste compromisso para edição.'}
          </p>
        </div>
        <div className="flex justify-center gap-3 pt-2">
          <Button asChild variant="outline" className="min-h-[44px]">
            <Link to="/compromissos">Voltar para a lista</Link>
          </Button>
          <Button onClick={() => refetchDetail()} className="min-h-[44px] gap-2">
            <RefreshCw className="w-4 h-4" />
            Tentar novamente
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-4xl mx-auto pb-8">
      {/* Cabeçalho */}
      <div className="flex items-center gap-3">
        <Button
          asChild
          variant="ghost"
          size="icon"
          className="h-11 w-11 rounded-lg text-[#2e6073] hover:text-[#1b0714] shrink-0"
        >
          <Link
            to={isEditMode && id ? `/compromissos/${id}` : '/compromissos'}
            aria-label={
              isEditMode ? 'Voltar para detalhes do compromisso' : 'Voltar para compromissos'
            }
          >
            <ArrowLeft className="w-5 h-5" />
          </Link>
        </Button>
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[#1b0714]">
            {isEditMode ? 'Editar Compromisso' : 'Novo Compromisso'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {isEditMode
              ? 'Atualize os dados do compromisso, prazos e documentos anexos.'
              : 'Cadastre prazos legais, contratos, seguros e certificados para monitoramento automático.'}
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* ========================================================= */}
        {/* SEÇÃO 1 — Análise do Documento (IA) / Documento Anexo */}
        {/* ========================================================= */}
        <Card className="border border-border rounded-lg p-4 shadow-sm">
          <CardHeader className="p-0 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-muted-foreground shrink-0" />
              <CardTitle className="text-sm font-semibold text-foreground">
                {isEditMode ? 'Documento Anexo e Identificação' : 'Análise do Documento (IA)'}
              </CardTitle>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              {isEditMode
                ? 'Gerencie o anexo do compromisso e informe os dados de identificação do documento.'
                : 'Envie o documento e use a análise com IA para preencher automaticamente os campos abaixo.'}
            </p>
          </CardHeader>
          <CardContent className="p-0 space-y-3">
            {/* Em modo edição: se já tem arquivo cadastrado e não subiu outro ainda */}
            {isEditMode && existingArquivoUrl && !arquivo && manterArquivoExistente && (
              <div className="space-y-1.5">
                <Label className="text-[13px] font-medium text-foreground block mb-1.5">
                  Anexo Atual
                </Label>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-[#f6f1ea] border border-[#b8aab4] rounded-lg">
                  <div className="flex items-center gap-2 overflow-hidden min-w-0">
                    <FileText className="w-5 h-5 text-[#2e6073] shrink-0" />
                    <span className="text-sm font-medium text-[#1b0714] truncate">
                      {existingArquivoUrl.split('/').pop()?.split('?')[0] || 'Documento Atual'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button asChild variant="outline" size="sm" className="gap-2 min-h-[38px]">
                      <a
                        href={existingArquivoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        download
                      >
                        <FileDown className="w-4 h-4" />
                        Baixar
                      </a>
                    </Button>
                    <label
                      htmlFor="replace-file-upload"
                      className="cursor-pointer inline-flex items-center justify-center rounded-md text-xs font-medium border border-input bg-background hover:bg-accent hover:text-accent-foreground px-3 py-2 min-h-[38px] transition-colors"
                    >
                      <span>Substituir arquivo</span>
                      <input
                        id="replace-file-upload"
                        type="file"
                        accept=".pdf,.png,.jpg,.jpeg"
                        className="sr-only"
                        onChange={handleFileChange}
                        disabled={isSubmitting}
                      />
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setManterArquivoExistente(false)}
                      disabled={isSubmitting}
                      className="text-destructive hover:text-destructive min-h-[38px]"
                    >
                      Remover
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* Área de upload se não há anexo ou se o usuário escolheu substituir/remover */}
            {(!isEditMode || !existingArquivoUrl || arquivo || !manterArquivoExistente) && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label className="text-[13px] font-medium text-foreground block mb-1.5">
                    {isEditMode ? 'Novo Arquivo do Documento' : 'Arquivo do Documento'}
                  </Label>
                  {isEditMode && existingArquivoUrl && !manterArquivoExistente && !arquivo && (
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={() => setManterArquivoExistente(true)}
                      className="text-xs h-auto p-0"
                    >
                      Restaurar anexo anterior
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Formatos aceitos: PDF, PNG, JPG (máximo 10 MB).
                </p>

                {!arquivo ? (
                  <div className="mt-1 flex justify-center px-4 py-3 border-2 border-dashed border-[#b8aab4] rounded-lg hover:border-[#2e6073] transition-colors">
                    <div className="flex items-center gap-2 text-center text-sm text-[#2e6073]">
                      <Upload className="h-5 w-5 text-[#b8aab4] shrink-0" />
                      <label
                        htmlFor="file-upload"
                        className="relative cursor-pointer rounded-md font-medium text-primary hover:text-[#3a1025] focus-within:outline-none focus-within:ring-2 focus-within:ring-primary"
                      >
                        <span>Selecione um arquivo</span>
                        <input
                          id="file-upload"
                          name="file-upload"
                          type="file"
                          accept=".pdf,.png,.jpg,.jpeg"
                          className="sr-only"
                          onChange={handleFileChange}
                          disabled={isSubmitting}
                        />
                      </label>
                      <span className="hidden sm:inline">ou arraste até aqui</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <div className="flex items-center justify-between flex-1 min-w-0 p-2.5 px-3 border border-[#b8aab4] rounded-lg bg-[#f6f1ea]">
                      <div className="flex items-center gap-2 min-w-0 overflow-hidden">
                        <FileText className="w-4 h-4 text-[#2e6073] shrink-0" />
                        <span className="text-sm font-medium text-[#1b0714] truncate">
                          {arquivo.name}
                        </span>
                        <span className="text-xs text-[#2e6073] shrink-0">
                          ({(arquivo.size / (1024 * 1024)).toFixed(2)} MB)
                        </span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={handleRemoveFile}
                        disabled={isSubmitting || analyzeStatus === 'analyzing'}
                        className="h-8 w-8 text-[#2e6073] hover:text-red-600 shrink-0 ml-2"
                        aria-label="Remover arquivo"
                      >
                        <X className="w-4 h-4" />
                      </Button>
                    </div>

                    {!isEditMode && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handleAnalyzeWithAI}
                        disabled={analyzeStatus === 'analyzing' || isSubmitting}
                        aria-label="Analisar documento com inteligência artificial"
                        className="gap-2 min-h-[44px] shrink-0 border-amber-300 bg-amber-50/50 hover:bg-amber-100/80 text-amber-900"
                      >
                        {analyzeStatus === 'analyzing' ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Analisando...
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 text-amber-600" />
                            Analisar com IA
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                )}

                {fileError && (
                  <p className="text-xs text-red-600 flex items-center gap-1 mt-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    {fileError}
                  </p>
                )}
              </div>
            )}

            {/* Os 4 campos de documento em grid 2 colunas no desktop, 1 no mobile */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#b8aab4]/40">
              {/* Tipo de Documento (esquerda) */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label
                    htmlFor="documento_tipo"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Tipo de Documento
                  </Label>
                  {aiFilledFields.documentoTipo && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="documento_tipo"
                  type="text"
                  placeholder="Ex: CLCB, Alvará de Funcionamento"
                  value={documentoTipo}
                  onChange={(e) => {
                    setDocumentoTipo(e.target.value)
                    clearAiBadge('documentoTipo')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px]"
                />
              </div>

              {/* Número do Documento (direita) */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label
                    htmlFor="documento_numero"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Número do Documento
                  </Label>
                  {aiFilledFields.documentoNumero && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="documento_numero"
                  type="text"
                  placeholder="Ex: 123456"
                  value={documentoNumero}
                  onChange={(e) => {
                    setDocumentoNumero(e.target.value)
                    clearAiBadge('documentoNumero')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px] max-w-[220px]"
                />
              </div>

              {/* Órgão Emissor (esquerda) */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label
                    htmlFor="documento_emissor"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Órgão Emissor
                  </Label>
                  {aiFilledFields.documentoEmissor && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="documento_emissor"
                  type="text"
                  placeholder="Ex: Corpo de Bombeiros"
                  value={documentoEmissor}
                  onChange={(e) => {
                    setDocumentoEmissor(e.target.value)
                    clearAiBadge('documentoEmissor')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px]"
                />
              </div>

              {/* Data de Emissão do Documento (direita) */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label
                    htmlFor="documento_data_emissao"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Data de Emissão do Documento
                  </Label>
                  {aiFilledFields.documentoDataEmissao && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="documento_data_emissao"
                  type="date"
                  value={documentoDataEmissao}
                  onChange={(e) => {
                    setDocumentoDataEmissao(e.target.value)
                    clearAiBadge('documentoDataEmissao')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px] max-w-[160px]"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* SEÇÃO 2 — Informações Principais (SEGUNDA) */}
        {/* ========================================================= */}
        <Card className="border border-border rounded-lg p-4 shadow-sm">
          <CardHeader className="p-0 pb-3">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-muted-foreground shrink-0" />
              <CardTitle className="text-sm font-semibold text-foreground">
                Informações Principais
              </CardTitle>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Identificação, classificação e responsáveis pelo compromisso
            </p>
          </CardHeader>
          <CardContent className="p-0 space-y-3">
            {/* Desktop Linha 1: Título | Plano de Contas */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* 1. Título */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label htmlFor="titulo" className="text-[13px] font-medium text-foreground">
                    Título <span className="text-destructive">*</span>
                  </Label>
                  {aiFilledFields.titulo && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="titulo"
                  type="text"
                  required
                  placeholder="Ex: Renovação CLCB"
                  value={titulo}
                  onChange={(e) => {
                    setTitulo(e.target.value)
                    clearAiBadge('titulo')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full"
                />
              </div>

              {/* 2. Plano de Contas */}
              <div>
                <Label
                  htmlFor="plano_conta_trigger"
                  className="text-[13px] font-medium text-foreground block mb-1.5"
                >
                  Plano de Contas
                </Label>
                {planoContasStatus === 'loading' || planoContasStatus === 'idle' ? (
                  <Button
                    id="plano_conta_trigger"
                    type="button"
                    variant="outline"
                    disabled
                    aria-label="Vincular ao plano de contas"
                    className="w-full justify-between min-h-[44px] text-left font-normal bg-background opacity-50 cursor-not-allowed"
                  >
                    <span className="truncate text-muted-foreground">
                      Carregando plano de contas...
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                ) : planoContasStatus === 'error' ? (
                  <Button
                    id="plano_conta_trigger"
                    type="button"
                    variant="outline"
                    disabled
                    aria-label="Vincular ao plano de contas"
                    className="w-full justify-between min-h-[44px] text-left font-normal bg-background opacity-50 cursor-not-allowed"
                  >
                    <span className="truncate text-muted-foreground">
                      Erro ao carregar plano de contas
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                ) : validPlanoContas.length === 0 ? (
                  <Button
                    id="plano_conta_trigger"
                    type="button"
                    variant="outline"
                    disabled
                    aria-label="Vincular ao plano de contas"
                    className="w-full justify-between min-h-[44px] text-left font-normal bg-background opacity-50 cursor-not-allowed"
                  >
                    <span className="truncate text-muted-foreground">
                      Nenhuma conta disponível para compromissos
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                ) : (
                  <Popover open={planoContaPopoverOpen} onOpenChange={setPlanoContaPopoverOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        id="plano_conta_trigger"
                        type="button"
                        variant="outline"
                        role="combobox"
                        aria-expanded={planoContaPopoverOpen}
                        aria-label="Vincular ao plano de contas"
                        disabled={isSubmitting}
                        className="w-full justify-between min-h-[44px] text-left font-normal bg-background"
                      >
                        <span className="truncate text-foreground">
                          {planoContaId
                            ? (validPlanoContas.find((opt) => opt.id === planoContaId)
                                ?.caminho_completo ?? 'Selecione uma conta (opcional)')
                            : 'Selecione uma conta (opcional)'}
                        </span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-[var(--radix-popover-trigger-width)] min-w-[320px] p-0 shadow-lg border border-border rounded-lg bg-popover z-[100]"
                      align="start"
                    >
                      <Command>
                        <CommandInput
                          placeholder="Buscar plano de contas..."
                          aria-label="Buscar plano de contas"
                          className="h-10"
                        />
                        <CommandList>
                          <CommandEmpty>Nenhuma conta encontrada.</CommandEmpty>
                          <CommandGroup className="max-h-60 overflow-y-auto">
                            <CommandItem
                              value="sem vinculo nenhuma conta limpar"
                              onSelect={() => {
                                setPlanoContaId(null)
                                setPlanoContaPopoverOpen(false)
                              }}
                              className="cursor-pointer text-xs font-semibold text-muted-foreground hover:bg-muted border-b border-border flex items-center justify-between"
                            >
                              <span>Sem vínculo</span>
                              {planoContaId === null && <Check className="h-4 w-4 text-primary" />}
                            </CommandItem>
                            {validPlanoContas.map((opt) => {
                              const isSelected = planoContaId === opt.id
                              return (
                                <CommandItem
                                  key={opt.id}
                                  value={`${opt.caminho_completo} ${opt.codigo ?? ''} ${opt.nome ?? ''}`}
                                  onSelect={() => {
                                    setPlanoContaId(opt.id)
                                    setPlanoContaPopoverOpen(false)
                                  }}
                                  className="cursor-pointer flex items-center justify-between"
                                >
                                  <span className="truncate text-xs">{opt.caminho_completo}</span>
                                  <Check
                                    className={`h-4 w-4 text-primary shrink-0 ml-2 ${
                                      isSelected ? 'opacity-100' : 'opacity-0'
                                    }`}
                                  />
                                </CommandItem>
                              )
                            })}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                )}
                {planoContasStatus === 'success' && validPlanoContas.length === 0 ? (
                  <p className="text-xs text-muted-foreground mt-1">
                    Configure contas para compromissos no Plano de Contas.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground mt-1">
                    Vincule este compromisso a uma conta do plano de contas (opcional).
                  </p>
                )}
              </div>
            </div>

            {/* Desktop Linha 2: Filial | Tipo */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* 3. Filial */}
              <div>
                <Label
                  htmlFor="filial"
                  className="text-[13px] font-medium text-foreground block mb-1.5"
                >
                  Filial <span className="text-destructive">*</span>
                </Label>
                {loadingOptions ? (
                  <Select disabled value="loading">
                    <SelectTrigger
                      id="filial"
                      className="min-h-[44px] w-full max-w-[320px]"
                      aria-label="Selecione a filial"
                    >
                      <SelectValue placeholder="Carregando filiais..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="loading">Carregando filiais...</SelectItem>
                    </SelectContent>
                  </Select>
                ) : errorOptions ? (
                  <Select disabled value="error">
                    <SelectTrigger
                      id="filial"
                      className="min-h-[44px] w-full max-w-[320px]"
                      aria-label="Selecione a filial"
                    >
                      <SelectValue placeholder="Erro ao carregar filiais" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="error">Erro ao carregar filiais</SelectItem>
                    </SelectContent>
                  </Select>
                ) : (
                  <Select
                    value={filialId || undefined}
                    onValueChange={(val) => setFilialId(val || '')}
                    disabled={isSubmitting}
                  >
                    <SelectTrigger
                      id="filial"
                      className="min-h-[44px] w-full max-w-[320px]"
                      aria-label="Selecione a filial"
                    >
                      <SelectValue placeholder="Selecione a filial" />
                    </SelectTrigger>
                    <SelectContent>
                      {validFiliais.length === 0 ? (
                        <SelectItem value="none-placeholder" disabled>
                          Nenhuma filial disponivel
                        </SelectItem>
                      ) : (
                        validFiliais.map((f) => (
                          <SelectItem key={f.id} value={f.id}>
                            {f.nome}
                          </SelectItem>
                        ))
                      )}
                    </SelectContent>
                  </Select>
                )}
              </div>

              {/* 4. Tipo */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label htmlFor="tipo" className="text-[13px] font-medium text-foreground">
                    Tipo <span className="text-destructive">*</span>
                  </Label>
                  {aiFilledFields.tipo && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Select
                  value={tipo}
                  onValueChange={(val) => {
                    setTipo(val as TipoCompromisso)
                    clearAiBadge('tipo')
                  }}
                  disabled={isSubmitting}
                >
                  <SelectTrigger
                    id="tipo"
                    className="min-h-[44px] w-full max-w-[200px]"
                    aria-label="Selecione o tipo"
                  >
                    <SelectValue placeholder="Selecione o tipo" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Licença">Licença</SelectItem>
                    <SelectItem value="Certificado">Certificado</SelectItem>
                    <SelectItem value="Contrato">Contrato</SelectItem>
                    <SelectItem value="Seguro">Seguro</SelectItem>
                    <SelectItem value="Alvará">Alvará</SelectItem>
                    <SelectItem value="Outro">Outro</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Desktop Linha 3: Responsáveis (Largura total) */}
            <div>
              <Label
                htmlFor="responsaveis-trigger"
                className="text-[13px] font-medium text-foreground block mb-1.5"
              >
                Responsáveis
              </Label>
              <Popover open={responsaveisPopoverOpen} onOpenChange={setResponsaveisPopoverOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="responsaveis-trigger"
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={responsaveisPopoverOpen}
                    aria-label="Selecionar responsaveis"
                    disabled={isSubmitting || loadingOptions || Boolean(errorOptions)}
                    className="w-full justify-between min-h-[44px] text-left font-normal bg-background"
                  >
                    <span className="truncate text-foreground">
                      {loadingOptions
                        ? 'Carregando...'
                        : errorOptions
                          ? 'Erro ao carregar usuarios'
                          : responsaveisIds.length === 0
                            ? 'Sem responsavel'
                            : `${responsaveisIds.length} ${responsaveisIds.length === 1 ? 'responsável selecionado' : 'responsáveis selecionados'}`}
                    </span>
                    <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[380px] p-0" align="start">
                  <Command>
                    <CommandInput
                      placeholder="Buscar responsável..."
                      aria-label="Buscar responsavel"
                      className="h-10"
                    />
                    <CommandList>
                      <CommandEmpty>Nenhum responsável encontrado.</CommandEmpty>
                      <CommandGroup>
                        {/* Opção para limpar seleção */}
                        {responsaveisIds.length > 0 && (
                          <CommandItem
                            onSelect={clearAllUsers}
                            className="cursor-pointer text-xs font-semibold text-destructive hover:bg-destructive/10 border-b border-border"
                          >
                            <X className="mr-2 h-3.5 w-3.5" />
                            Limpar seleção
                          </CommandItem>
                        )}

                        {!loadingOptions &&
                          !errorOptions &&
                          validUsers.map((user) => {
                            const isSelected = responsaveisIds.includes(user.id)
                            return (
                              <CommandItem
                                key={user.id}
                                value={user.id}
                                onSelect={() => toggleUserSelection(user.id)}
                                className="cursor-pointer flex items-center justify-between"
                              >
                                <span>{user.name}</span>
                                <Check
                                  className={`h-4 w-4 text-primary ${
                                    isSelected ? 'opacity-100' : 'opacity-0'
                                  }`}
                                />
                              </CommandItem>
                            )
                          })}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              {/* Chips dos responsáveis selecionados abaixo do input */}
              {selectedUsers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1.5">
                  {selectedUsers.map((user) => (
                    <Badge
                      key={user.id}
                      variant="secondary"
                      className="gap-1.5 py-1 px-2.5 text-xs"
                    >
                      <span>{user.name}</span>
                      <button
                        type="button"
                        onClick={() => removeUserSelection(user.id)}
                        disabled={isSubmitting}
                        aria-label={`Remover ${user.name}`}
                        className="rounded-full hover:bg-muted p-0.5 text-muted-foreground hover:text-foreground focus:outline-none"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* SEÇÃO 3 — Datas e Alerta (TERCEIRA) */}
        {/* ========================================================= */}
        <Card className="border border-border rounded-lg p-4 shadow-sm">
          <CardHeader className="p-0 pb-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
              <CardTitle className="text-sm font-semibold text-foreground">
                Datas e Alerta
              </CardTitle>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Prazos de vigência e antecedência para aviso de renovação
            </p>
          </CardHeader>
          <CardContent className="p-0 space-y-2">
            {/* Desktop: 3 colunas na mesma linha (Data de Emissão | Data de Vencimento | Dias de Alerta); mobile empilhado */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              {/* Data de Emissão (opcional) */}
              <div>
                <Label
                  htmlFor="data_emissao"
                  className="text-[13px] font-medium text-foreground block mb-1.5"
                >
                  Data de Emissão
                </Label>
                <Input
                  id="data_emissao"
                  type="date"
                  value={dataEmissao}
                  onChange={(e) => setDataEmissao(e.target.value)}
                  disabled={isSubmitting}
                  className="min-h-[44px] max-w-[160px]"
                />
              </div>

              {/* Data de Vencimento (required) */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label
                    htmlFor="data_vencimento"
                    className="text-[13px] font-medium text-foreground"
                  >
                    Data de Vencimento <span className="text-destructive">*</span>
                  </Label>
                  {aiFilledFields.dataVencimento && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Input
                  id="data_vencimento"
                  type="date"
                  required
                  value={dataVencimento}
                  onChange={(e) => {
                    setDataVencimento(e.target.value)
                    clearAiBadge('dataVencimento')
                  }}
                  disabled={isSubmitting}
                  className={`min-h-[44px] max-w-[160px] ${isDateInvalid ? 'border-destructive focus-visible:ring-destructive' : ''}`}
                />
                {isDateInvalid && (
                  <p className="text-xs text-destructive flex items-center gap-1 mt-1.5">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>A data de vencimento deve ser posterior a data de emissao</span>
                  </p>
                )}
              </div>

              {/* Dias de Alerta (compacto ~120px com sufixo "dias") */}
              <div>
                <Label
                  htmlFor="dias_alerta"
                  className="text-[13px] font-medium text-foreground block mb-1.5"
                >
                  Dias de Alerta <span className="text-destructive">*</span>
                </Label>
                <div className="relative w-[120px]">
                  <Input
                    id="dias_alerta"
                    type="number"
                    min={1}
                    max={365}
                    value={diasAlerta}
                    onChange={(e) => setDiasAlerta(parseInt(e.target.value, 10) || 1)}
                    disabled={isSubmitting}
                    className="min-h-[44px] w-[120px] pr-11 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground select-none">
                    dias
                  </span>
                </div>
              </div>
            </div>

            {/* Texto de ajuda abaixo da linha inteira */}
            <p className="text-[13px] text-muted-foreground">
              Quantos dias antes do vencimento voce quer ser alertado para renovacao?
            </p>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* SEÇÃO 4 — Detalhes (ÚLTIMA) */}
        {/* ========================================================= */}
        <Card className="border border-border rounded-lg p-4 shadow-sm">
          <CardHeader className="p-0 pb-3">
            <div className="flex items-center gap-2">
              <AlignLeft className="w-4 h-4 text-muted-foreground shrink-0" />
              <CardTitle className="text-sm font-semibold text-foreground">Detalhes</CardTitle>
            </div>
            <p className="text-[13px] text-muted-foreground mt-0.5">
              Descrição complementar e anotações internas
            </p>
          </CardHeader>
          <CardContent className="p-0">
            {/* Desktop 2 colunas; mobile empilhado */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Descrição */}
              <div>
                <div className="flex items-center gap-1 mb-1.5">
                  <Label htmlFor="descricao" className="text-[13px] font-medium text-foreground">
                    Descrição
                  </Label>
                  {aiFilledFields.descricao && (
                    <span
                      className="bg-primary/10 text-primary text-[10px] font-semibold rounded px-1.5 py-[1px] ml-1"
                      aria-label="Campo preenchido por inteligência artificial"
                    >
                      IA
                    </span>
                  )}
                </div>
                <Textarea
                  id="descricao"
                  rows={3}
                  placeholder="Detalhes sobre o escopo, fornecedor envolvido ou cláusulas chave..."
                  value={descricao}
                  onChange={(e) => {
                    setDescricao(e.target.value)
                    clearAiBadge('descricao')
                  }}
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full"
                />
              </div>

              {/* Observações */}
              <div>
                <Label
                  htmlFor="observacoes"
                  className="text-[13px] font-medium text-foreground block mb-1.5"
                >
                  Observações
                </Label>
                <Input
                  id="observacoes"
                  type="text"
                  placeholder="Observações adicionais ou notas internas..."
                  value={observacoes}
                  onChange={(e) => setObservacoes(e.target.value)}
                  disabled={isSubmitting}
                  className="min-h-[44px] w-full"
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Rodapé do Formulário */}
        <div className="flex items-center justify-end gap-3 pt-1">
          <Button asChild variant="outline" disabled={isSubmitting} className="min-h-[44px]">
            <Link to={isEditMode && id ? `/compromissos/${id}` : '/compromissos'}>Cancelar</Link>
          </Button>

          <Button
            type="submit"
            disabled={!isFormValid || isSubmitting}
            className="min-h-[44px] min-w-[160px] gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Salvando...
              </>
            ) : isEditMode ? (
              'Salvar Alterações'
            ) : (
              'Salvar Compromisso'
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
