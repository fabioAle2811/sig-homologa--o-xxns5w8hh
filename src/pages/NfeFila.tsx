import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  FileUp,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Clock,
  Check,
  X,
  FileText,
  AlertTriangle,
  Building2,
  Calendar,
  DollarSign,
  Hash,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Filter,
  CheckSquare,
  Square,
  RefreshCw,
  Search,
  ExternalLink,
  Edit2,
  Save,
  Tag,
  CreditCard,
  UserCheck,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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

import pb from '@/lib/pocketbase/client'
import { useToast } from '@/hooks/use-toast'
import { useRealtime } from '@/hooks/use-realtime'
import type { Lancamento } from '@/types/lancamentos'
import {
  importNfeBatch,
  aprovarLancamento,
  aprovarLancamentosLote,
  rejeitarLancamento,
  type NfeXmlFileItem,
  type NfeBatchFileResult,
  type NfeBatchImportResponse,
} from '@/services/nfe-import-auto'
import { updateLancamento, listLancamentos, getCachedPlanoContas } from '@/services/lancamentos'
import { fetchContasPagamento } from '@/services/contas-pagamento'
import { fetchFiliais } from '@/services/filiais'
import { fetchFornecedores } from '@/services/fornecedores'
import { buildPlanoContaCaminho } from '@/services/compromissos'
import { NfeCorrecaoModal } from '@/components/NfeCorrecaoModal'

export default function NfeFila() {
  const navigate = useNavigate()
  const { toast } = useToast()

  // Estado da fila de conferência
  const [loadingFila, setLoadingFila] = useState(true)
  const [filaItems, setFilaItems] = useState<Lancamento[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [busca, setBusca] = useState('')
  const [filialFiltro, setFilialFiltro] = useState<string>('Todas')

  // Estado da área de upload de XML em lote
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(
    null,
  )
  const [lastImportResult, setLastImportResult] = useState<NfeBatchImportResponse | null>(null)

  // Diálogo de confirmação de aprovação em lote
  const [confirmLoteOpen, setConfirmLoteOpen] = useState(false)
  const [approvingLote, setApprovingLote] = useState(false)

  // Diálogo de rejeição / exclusão
  const [rejectingId, setRejectingId] = useState<string | null>(null)
  const [confirmRejectOpen, setConfirmRejectOpen] = useState(false)

  // Modal de edição e classificação de item da fila
  const [editingLancamento, setEditingLancamento] = useState<Lancamento | null>(null)
  const [editModalOpen, setEditModalOpen] = useState(false)

  // Função para carregar itens da fila
  const loadFila = useCallback(async () => {
    try {
      setLoadingFila(true)
      const res = await listLancamentos({
        aguardando_aprovacao: true,
      })
      setFilaItems(res || [])
    } catch (err) {
      console.error('[NfeFila] Erro ao carregar fila:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao carregar fila',
        description: 'Não foi possível carregar as notas aguardando conferência.',
      })
    } finally {
      setLoadingFila(false)
    }
  }, [toast])

  // Carga inicial
  useEffect(() => {
    loadFila()
  }, [loadFila])

  // Realtime na coleção lancamentos
  useRealtime('lancamentos', () => {
    loadFila()
  })

  // Processamento de arquivos XML selecionados
  const handleProcessXmlFiles = async (fileList: FileList | File[]) => {
    const rawFiles = Array.from(fileList)
    const xmlFiles = rawFiles.filter(
      (f) => f.name.toLowerCase().endsWith('.xml') || f.type.includes('xml'),
    )

    if (xmlFiles.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Nenhum XML válido encontrado',
        description: 'Selecione apenas arquivos XML de NF-e (.xml).',
      })
      return
    }

    setUploading(true)
    setUploadProgress({ current: 0, total: xmlFiles.length })

    try {
      // Ler arquivos de forma concorrente em memória
      const filesToUpload: NfeXmlFileItem[] = []
      for (let i = 0; i < xmlFiles.length; i++) {
        const file = xmlFiles[i]
        const text = await file.text()
        filesToUpload.push({
          name: file.name,
          content: text,
        })
        setUploadProgress({ current: i + 1, total: xmlFiles.length })
      }

      // Envia para o backend processar em lote
      const response = await importNfeBatch(filesToUpload)
      setLastImportResult(response)

      const s = response.summary
      toast({
        title: 'Lote processado',
        description: `${s.created} criados na fila, ${s.duplicated} duplicados ignorados, ${s.errors} erros.`,
      })

      // Recarrega lista da fila
      await loadFila()
    } catch (err: any) {
      console.error('[NfeFila] Falha no upload em lote:', err)
      toast({
        variant: 'destructive',
        title: 'Erro na importação',
        description: err?.message || 'Falha ao processar arquivos XML.',
      })
    } finally {
      setUploading(false)
      setUploadProgress(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  // Ações de aprovação
  const handleAprovarIndividual = async (id: string, numeroNota?: string) => {
    try {
      await aprovarLancamento(id)
      toast({
        title: 'Lançamento aprovado',
        description: `Nota ${numeroNota || 'fiscal'} aprovada e integrada à lista de despesas.`,
      })
      setSelectedIds((prev) => prev.filter((i) => i !== id))
      await loadFila()
    } catch (err: any) {
      console.error('[handleAprovarIndividual] Erro:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao aprovar',
        description: err?.message || 'Não foi possível aprovar a nota.',
      })
    }
  }

  const handleAprovarLote = async () => {
    if (selectedIds.length === 0) return
    setApprovingLote(true)
    try {
      const { sucessos, falhas } = await aprovarLancamentosLote(selectedIds)
      toast({
        title: 'Aprovação em lote concluída',
        description: `${sucessos} lançamentos aprovados com sucesso.${falhas > 0 ? ` (${falhas} falhas)` : ''}`,
      })
      setSelectedIds([])
      setConfirmLoteOpen(false)
      await loadFila()
    } catch (err: any) {
      console.error('[handleAprovarLote] Erro:', err)
      toast({
        variant: 'destructive',
        title: 'Erro na aprovação em lote',
        description: err?.message || 'Não foi possível aprovar os itens selecionados.',
      })
    } finally {
      setApprovingLote(false)
    }
  }

  const handleConfirmRejeitar = async () => {
    if (!rejectingId) return
    try {
      await rejeitarLancamento(rejectingId)
      toast({
        title: 'Lançamento removido',
        description: 'O rascunho foi descartado da fila de conferência.',
      })
      setSelectedIds((prev) => prev.filter((i) => i !== rejectingId))
      setConfirmRejectOpen(false)
      setRejectingId(null)
      await loadFila()
    } catch (err: any) {
      console.error('[handleConfirmRejeitar] Erro:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao rejeitar',
        description: err?.message || 'Não foi possível remover o lançamento.',
      })
    }
  }

  // Abrir edição e classificação
  const handleOpenEdit = (item: Lancamento) => {
    setEditingLancamento(item)
    setEditModalOpen(true)
  }

  // Filtragem de itens na fila
  const filteredItems = filaItems.filter((item) => {
    if (filialFiltro !== 'Todas' && item.filial !== filialFiltro) return false
    if (!busca.trim()) return true
    const term = busca.toLowerCase()
    const desc = (item.descricao || '').toLowerCase()
    const doc = (item.documento || '').toLowerCase()
    const favNome = (
      item.favorecido_nome ||
      (item.expand as any)?.favorecido?.nome ||
      ''
    ).toLowerCase()
    return desc.includes(term) || doc.includes(term) || favNome.includes(term)
  })

  // Seleção múltipla
  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedIds(filteredItems.map((i) => i.id))
    } else {
      setSelectedIds([])
    }
  }

  const handleToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const totalSelecionadas = useMemo(() => {
    return filaItems
      .filter((item) => selectedIds.includes(item.id))
      .reduce((acc, item) => acc + (Number(item.valor) || 0), 0)
  }, [filaItems, selectedIds])

  const isAllSelected = filteredItems.length > 0 && selectedIds.length === filteredItems.length

  const formatCurrency = (val: number) => {
    return (val || 0).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    })
  }

  const formatDate = (isoStr?: string | null) => {
    if (!isoStr) return '—'
    const clean = isoStr.slice(0, 10)
    const parts = clean.split('-')
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`
    }
    return clean
  }

  return (
    <div className="space-y-6 pb-12 animate-in fade-in duration-200">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#E7E5E4] pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-[#1C1917] tracking-tight">
              Importação Automática de NF-e
            </h1>
            <Badge
              variant="outline"
              className="bg-[#EFF6FF] text-[#2563EB] border-[#2563EB]/20 text-xs font-semibold px-2.5 py-0.5"
            >
              Fila de Conferência
            </Badge>
            {filaItems.length > 0 && (
              <Badge className="bg-[#DC2626] text-white hover:bg-[#B91C1C] text-xs font-bold px-2 py-0.5 rounded-full">
                {filaItems.length} {filaItems.length === 1 ? 'pendência' : 'pendências'}
              </Badge>
            )}
          </div>
          <p className="text-sm text-[#78716C] mt-1">
            Envie vários arquivos XML de NF-e sem preenchimento manual. O sistema lê, deduplica e
            gera despesas em modo rascunho para aprovação.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadFila}
            disabled={loadingFila}
            className="min-h-[44px] text-xs border-[#E7E5E4] bg-white hover:bg-[#FAFAF9]"
            aria-label="Atualizar fila de conferência"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loadingFila ? 'animate-spin' : ''}`} />
            Atualizar
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => navigate('/lancamentos')}
            className="min-h-[44px] text-xs border-[#E7E5E4] bg-white text-[#1C1917] hover:bg-[#FAFAF9]"
          >
            Ver Lançamentos de Despesas
            <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
          </Button>
        </div>
      </div>

      {/* SEÇÃO 1: ÁREA DE UPLOAD EM LOTE (DRAG & DROP) */}
      <Card className="border-[#E7E5E4] bg-white shadow-2xs">
        <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base font-bold text-[#1C1917] flex items-center gap-2">
                <FileUp className="w-5 h-5 text-[#2563EB]" />
                Envio em Lote de XMLs de NF-e
              </CardTitle>
              <CardDescription className="text-xs text-[#78716C] mt-1">
                Selecione ou arraste múltiplos arquivos XML de notas fiscais simultaneamente. O
                processamento ocorre 100% no servidor.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-4">
          <input
            type="file"
            ref={fileInputRef}
            accept=".xml, text/xml, application/xml"
            multiple
            className="hidden"
            disabled={uploading}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleProcessXmlFiles(e.target.files)
              }
            }}
          />

          <div
            onClick={() => {
              if (!uploading) fileInputRef.current?.click()
            }}
            onDragOver={(e) => {
              e.preventDefault()
              e.stopPropagation()
              if (!uploading) setIsDragging(true)
            }}
            onDragLeave={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setIsDragging(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              e.stopPropagation()
              setIsDragging(false)
              if (!uploading && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleProcessXmlFiles(e.dataTransfer.files)
              }
            }}
            className={`border-2 border-dashed rounded-2xl p-8 text-center transition-all cursor-pointer ${
              isDragging
                ? 'border-[#2563EB] bg-[#EFF6FF]'
                : 'border-[#E7E5E4] hover:border-[#2563EB] bg-[#FAFAF9] hover:bg-[#EFF6FF]/40 group'
            }`}
          >
            {uploading ? (
              <div className="py-4 space-y-3">
                <Loader2 className="w-10 h-10 mx-auto text-[#2563EB] animate-spin" />
                <p className="text-sm font-bold text-[#1C1917]">
                  Processando arquivos XML de NF-e...
                </p>
                {uploadProgress && (
                  <p className="text-xs text-[#78716C]">
                    Lendo arquivo {uploadProgress.current} de {uploadProgress.total}
                  </p>
                )}
              </div>
            ) : (
              <>
                <FileSpreadsheet
                  className={`w-10 h-10 mx-auto transition-colors mb-3 ${
                    isDragging ? 'text-[#2563EB]' : 'text-[#A8A29E] group-hover:text-[#2563EB]'
                  }`}
                />
                <p className="text-sm font-bold text-[#1C1917]">
                  Arraste os arquivos XML de NF-e aqui ou clique para selecionar em lote
                </p>
                <p className="text-xs text-[#78716C] mt-1">
                  Formatos aceitos: arquivos .xml individuais de NF-e 4.00 (múltipla seleção
                  permitida)
                </p>
              </>
            )}
          </div>

          {/* Feedback do último lote processado */}
          {lastImportResult && (
            <div className="rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-4 space-y-3 animate-in fade-in">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-[#15803D]" />
                  <span className="text-sm font-bold text-[#1C1917]">
                    Resultado do Último Lote ({lastImportResult.summary.total} arquivos)
                  </span>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setLastImportResult(null)}
                  className="h-8 text-xs text-[#78716C]"
                >
                  <X className="w-3.5 h-3.5 mr-1" /> Fechar
                </Button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="bg-[#F0F7E8] border border-[#15803D]/20 rounded-lg p-3">
                  <span className="text-[11px] font-semibold text-[#15803D] uppercase tracking-wide block">
                    Criados na Fila
                  </span>
                  <span className="text-xl font-bold text-[#15803D]">
                    {lastImportResult.summary.created}
                  </span>
                </div>
                <div className="bg-primary/10 border border-primary/20 rounded-lg p-3">
                  <span className="text-[11px] font-semibold text-primary uppercase tracking-wide block">
                    Total do Lote Selecionado
                  </span>
                  <span className="text-xl font-bold text-primary">
                    {formatCurrency(totalSelecionadas)}
                  </span>
                </div>{' '}
                <div className="bg-[#FEE2E2] border border-[#DC2626]/20 rounded-lg p-3">
                  <span className="text-[11px] font-semibold text-[#DC2626] uppercase tracking-wide block">
                    Falhas de Leitura
                  </span>
                  <span className="text-xl font-bold text-[#DC2626]">
                    {lastImportResult.summary.errors}
                  </span>
                </div>
              </div>

              {/* Lista detalhada por arquivo */}
              <div className="max-h-48 overflow-y-auto border border-[#E7E5E4] rounded-lg divide-y divide-[#E7E5E4] text-xs">
                {lastImportResult.results.map((r, idx) => (
                  <div
                    key={idx}
                    className={`p-2.5 flex items-start justify-between gap-3 ${
                      r.status === 'created'
                        ? 'bg-white'
                        : r.status === 'duplicated'
                          ? 'bg-primary/10'
                          : 'bg-[#FEE2E2]/30'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#1C1917]">{r.fileName}</span>
                        {r.numero_nota && (
                          <Badge variant="outline" className="text-[10px] font-mono py-0">
                            NF {r.numero_nota}
                          </Badge>
                        )}
                        {r.status === 'created' && (
                          <span className="text-[10px] font-bold text-[#15803D] bg-[#F0F7E8] px-1.5 py-0.5 rounded">
                            Criado
                          </span>
                        )}
                        {r.status === 'duplicated' && (
                          <span className="text-[10px] font-bold text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                            Duplicado
                          </span>
                        )}
                        {r.status === 'error' && (
                          <span className="text-[10px] font-bold text-[#DC2626] bg-[#FEE2E2] px-1.5 py-0.5 rounded">
                            Erro
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#78716C]">{r.message}</p>
                    </div>

                    {r.valor !== undefined && r.valor > 0 && (
                      <span className="font-mono font-semibold text-[#1C1917] shrink-0">
                        {formatCurrency(r.valor)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* SEÇÃO 2: FILA DE CONFERÊNCIA COM AÇÕES EM LOTE E APROVAÇÃO */}
      <Card className="border-[#E7E5E4] bg-white shadow-2xs">
        <CardHeader className="border-b border-[#E7E5E4] bg-[#F5F5F4]/60 p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base font-bold text-[#1C1917]">
                  Fila de Conferência e Aprovação
                </CardTitle>
                <Badge
                  variant="outline"
                  className="bg-amber-50 text-amber-700 border-amber-200 text-xs font-semibold"
                >
                  {filteredItems.length} {filteredItems.length === 1 ? 'item' : 'itens'}
                </Badge>
              </div>
              <CardDescription className="text-xs text-[#78716C] mt-1">
                Revise cada nota fiscal, corrija dados incorretos e aprove individualmente ou em
                lote para integrar às despesas.
              </CardDescription>
            </div>

            {/* Ações em lote */}
            {selectedIds.length > 0 && (
              <div className="flex items-center gap-2 animate-in fade-in">
                <span className="text-xs font-bold text-[#1C1917] bg-[#EFF6FF] px-2.5 py-1.5 rounded-lg border border-[#2563EB]/20">
                  {selectedIds.length} selecionado(s)
                </span>
                <Button
                  size="sm"
                  onClick={() => setConfirmLoteOpen(true)}
                  className="bg-[#15803D] hover:bg-[#166534] text-white font-bold text-xs min-h-[44px] px-4 shadow-sm"
                >
                  <Check className="w-4 h-4 mr-1.5" />
                  Aprovar Selecionados ({selectedIds.length})
                </Button>
              </div>
            )}
          </div>

          {/* Filtros da Fila */}
          <div className="pt-4 flex flex-col sm:flex-row items-center gap-3">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#78716C]" />
              <Input
                placeholder="Buscar por fornecedor, número da nota ou descrição..."
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="pl-9 text-xs bg-white border-[#E7E5E4] min-h-[40px]"
              />
              {busca && (
                <button
                  onClick={() => setBusca('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
                  aria-label="Limpar busca"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="w-full sm:w-48">
              <Select value={filialFiltro} onValueChange={setFilialFiltro}>
                <SelectTrigger className="text-xs bg-white border-[#E7E5E4] min-h-[40px]">
                  <SelectValue placeholder="Filial" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Todas" className="text-xs">
                    Todas as Filiais
                  </SelectItem>
                  <SelectItem value="Santo Disco" className="text-xs">
                    Santo Disco
                  </SelectItem>
                  <SelectItem value="Spazio" className="text-xs">
                    Spazio
                  </SelectItem>
                  <SelectItem value="BSide" className="text-xs">
                    BSide
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loadingFila ? (
            <div className="py-16 text-center space-y-3">
              <Loader2 className="w-8 h-8 mx-auto text-[#2563EB] animate-spin" />
              <p className="text-sm font-bold text-[#1C1917]">Carregando fila de conferência...</p>
              <p className="text-xs text-[#78716C]">Consultando notas pendentes de aprovação</p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-16 text-center space-y-3 px-4">
              <div className="w-12 h-12 rounded-full bg-[#F0F7E8] text-[#15803D] mx-auto flex items-center justify-center">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-[#1C1917]">
                Nenhuma nota fiscal pendente de aprovação
              </h3>
              <p className="text-xs text-[#78716C] max-w-md mx-auto">
                {busca || filialFiltro !== 'Todas'
                  ? 'Nenhum lançamento rascunho encontrado com os filtros atuais.'
                  : 'Todas as notas fiscais importadas já foram conferidas e aprovadas, ou nenhum XML foi importado ainda.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F5F5F4] border-b border-[#E7E5E4] font-bold text-[#78716C]">
                  <tr>
                    <th className="p-3 w-10 text-center">
                      <Checkbox
                        checked={isAllSelected}
                        onCheckedChange={handleSelectAll}
                        aria-label="Selecionar todas as notas"
                      />
                    </th>
                    <th className="p-3">Fornecedor (Favorecido)</th>
                    <th className="p-3 w-28">Nº da Nota</th>
                    <th className="p-3 w-28 text-right">Valor Total</th>
                    <th className="p-3 w-28">Emissão</th>
                    <th className="p-3 w-28">Vencimento</th>
                    <th className="p-3 w-28">Filial</th>
                    <th className="p-3 w-40">Status</th>
                    <th className="p-3 w-44 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7E5E4]">
                  {filteredItems.map((item) => {
                    const isSelected = selectedIds.includes(item.id)
                    const favNome =
                      item.favorecido_nome ||
                      (item.expand as any)?.favorecido?.nome ||
                      (item.expand as any)?.favorecido?.razao_social ||
                      item.descricao ||
                      'Fornecedor não identificado'

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-[#FAFAF9] transition-colors ${
                          isSelected ? 'bg-[#EFF6FF]/60' : ''
                        }`}
                      >
                        <td className="p-3 text-center">
                          <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => handleToggleSelect(item.id)}
                            aria-label={`Selecionar nota ${item.documento || item.id}`}
                          />
                        </td>

                        {/* Fornecedor */}
                        <td className="p-3">
                          <div className="space-y-0.5">
                            <span className="font-bold text-[#1C1917] block">{favNome}</span>
                            <span className="text-[11px] text-[#78716C] line-clamp-1">
                              {item.descricao}
                            </span>
                          </div>
                        </td>

                        {/* Número da nota */}
                        <td className="p-3 font-mono font-bold text-[#1C1917]">
                          {item.documento || 'S/N'}
                        </td>

                        {/* Valor total */}
                        <td className="p-3 font-mono font-bold text-[#1C1917] text-right">
                          {formatCurrency(item.valor)}
                        </td>

                        {/* Emissão */}
                        <td className="p-3 font-mono text-[#78716C]">{formatDate(item.data)}</td>

                        {/* Vencimento */}
                        <td className="p-3 font-mono text-[#78716C]">
                          {formatDate(item.vencimento)}
                        </td>

                        {/* Filial */}
                        <td className="p-3">
                          <Badge variant="outline" className="text-[11px] font-semibold">
                            {item.filial || 'Santo Disco'}
                          </Badge>
                        </td>

                        {/* Badges de Estado */}
                        <td className="p-3 space-y-1">
                          <div className="flex flex-wrap gap-1">
                            <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100 border-amber-200 text-[10px] font-bold">
                              <Clock className="w-3 h-3 mr-1" /> Aguardando aprovação
                            </Badge>
                            <Badge
                              variant="outline"
                              className="bg-[#EFF6FF] text-[#2563EB] border-[#2563EB]/20 text-[10px]"
                            >
                              Importação automática
                            </Badge>
                          </div>
                        </td>

                        {/* Ações por linha */}
                        <td className="p-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenEdit(item)}
                              title="Editar e classificar rascunho"
                              aria-label={`Editar e classificar nota ${item.documento || item.id}`}
                              className="min-h-[44px] px-3 text-xs border-[#E7E5E4] bg-white hover:bg-[#FAFAF9] text-[#1C1917] font-semibold flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-[#2563EB]"
                            >
                              <Edit2 className="w-3.5 h-3.5 text-[#2563EB]" />
                              <span>Editar</span>
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setRejectingId(item.id)
                                setConfirmRejectOpen(true)
                              }}
                              title="Rejeitar e excluir rascunho"
                              aria-label={`Descartar nota ${item.documento || item.id}`}
                              className="min-h-[44px] min-w-[44px] p-2 text-xs border-[#E7E5E4] text-[#DC2626] hover:bg-red-50 hover:border-red-200 focus-visible:ring-2 focus-visible:ring-[#DC2626]"
                            >
                              <X className="w-4 h-4" />
                            </Button>

                            <Button
                              size="sm"
                              onClick={() => handleAprovarIndividual(item.id, item.documento)}
                              title="Aprovar nota e integrar às despesas"
                              aria-label={`Aprovar nota ${item.documento || item.id}`}
                              className="min-h-[44px] px-3.5 text-xs bg-[#15803D] hover:bg-[#166534] text-white font-bold focus-visible:ring-2 focus-visible:ring-[#15803D]"
                            >
                              <Check className="w-4 h-4 mr-1" />
                              Aprovar
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* MODAL DE EDIÇÃO INLINE DA NOTA RASCUNHO */}
      <NfeCorrecaoModal
        open={editModalOpen}
        onOpenChange={setEditModalOpen}
        lancamento={editingLancamento}
        onSuccess={() => {
          loadFila()
        }}
      />

      {/* CONFIRMAÇÃO DE APROVAÇÃO EM LOTE */}
      <AlertDialog open={confirmLoteOpen} onOpenChange={setConfirmLoteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-[#1C1917]">
              Confirmar Aprovação em Lote
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-[#78716C] pt-1">
              Você selecionou <strong>{selectedIds.length}</strong> notas fiscais para aprovação. Ao
              aprovar, esses lançamentos deixarão o modo rascunho e serão integrados à lista oficial
              de despesas do sistema. Deseja prosseguir?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={approvingLote} className="text-xs min-h-[44px]">
              Cancelar
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={handleAprovarLote}
              disabled={approvingLote}
              className="bg-[#15803D] hover:bg-[#166534] text-white font-bold text-xs min-h-[44px]"
            >
              {approvingLote ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Aprovando...
                </>
              ) : (
                `Sim, aprovar ${selectedIds.length} notas`
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* CONFIRMAÇÃO DE REJEIÇÃO */}
      <AlertDialog open={confirmRejectOpen} onOpenChange={setConfirmRejectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-base font-bold text-[#1C1917]">
              Descartar Nota Fiscal da Fila?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-xs text-[#78716C] pt-1">
              Esta ação removerá permanentemente o rascunho desta nota da fila de conferência.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="text-xs min-h-[44px]">Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmRejeitar}
              className="bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-xs min-h-[44px]"
            >
              Sim, descartar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
