import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Upload,
  FileSpreadsheet,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Download,
  RefreshCw,
  Eye,
  ChevronRight,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/hooks/use-toast'
import { useImportFavorecidos, FORNECEDOR_FIELDS } from '@/hooks/use-import-favorecidos'
import type { ImportMapping } from '@/types/importFavorecidos'

const IGNORE = 'Ignorar'

const PREVIEW_FIELDS: { key: string; label: string }[] = [
  { key: 'nome', label: 'Nome' },
  { key: 'tipo_favorecido', label: 'Tipo' },
  { key: 'tipo_pessoa', label: 'Pessoa' },
  { key: 'cnpj', label: 'CNPJ/CPF' },
  { key: 'razao_social', label: 'Razão Social' },
  { key: 'plano_contas_padrao', label: 'Plano Padrão' },
  { key: 'planos_contas', label: 'Planos Possíveis' },
]

export default function ImportarFavorecidos() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [successToastShown, setSuccessToastShown] = useState(false)

  const {
    currentStep,
    parsedColumns,
    parsedData,
    mapping,
    previewData,
    totalRecords,
    processedRecords,
    currentBatch,
    totalBatches,
    results,
    importStatus,
    parseStatus,
    parseError,
    fileName,
    pausedBatch,
    pauseError,
    startImport,
    resetImport,
    parseFile,
    setMapping,
    goToStep,
    retryBatch,
    cancelImport,
  } = useImportFavorecidos()

  // Show success toast once when import completes.
  useEffect(() => {
    if (importStatus === 'success' && currentStep === 5 && !successToastShown) {
      setSuccessToastShown(true)
      toast({
        title: 'Importação concluída com sucesso',
        className:
          'insumos-toast-in border-0 rounded-lg px-4 py-3 text-sm shadow-[0_4px_12px_rgba(0,0,0,0.15)] bg-[hsl(152_62%_38%)] text-white',
      } as unknown as Parameters<typeof toast>[0])
    }
    if (currentStep !== 5 && successToastShown) {
      setSuccessToastShown(false)
    }
  }, [importStatus, currentStep, successToastShown, toast])

  const handleFile = useCallback(
    (file: File | undefined) => {
      if (!file) return
      parseFile(file)
    },
    [parseFile],
  )

  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault()
      setDragOver(false)
      const file = e.dataTransfer.files?.[0]
      handleFile(file)
    },
    [handleFile],
  )

  const handleSelectChange = useCallback(
    (sourceCol: string, targetField: string) => {
      const next: ImportMapping = { ...mapping, [sourceCol]: targetField }
      setMapping(next)
    },
    [mapping, setMapping],
  )

  const mappedCount = Object.values(mapping).filter((v) => v && v !== IGNORE).length
  const ignoredCount = Object.values(mapping).filter((v) => v === IGNORE).length

  const downloadErrorsCsv = useCallback(() => {
    const rows = results.errors
    const header = 'Linha;CNPJ;Motivo'
    const escape = (s: string) => `"${String(s).replace(/"/g, '""')}"`
    const lines = rows.map((er) =>
      [String(er.rowIndex), escape(er.cnpj), escape(er.reason)].join(';'),
    )
    const csv = [header, ...lines].join('\n')
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'erros-importacao-favorecidos.csv'
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }, [results.errors])

  const renderPreviewValue = (val: unknown): string => {
    if (val === null || val === undefined || val === '') return '—'
    if (Array.isArray(val)) {
      if (val.length === 0) return '—'
      return val.join(', ')
    }
    return String(val)
  }

  const renderUploadStep = () => {
    if (parseStatus === 'parsing') {
      return (
        <div
          className="flex flex-col items-center justify-center text-center"
          style={{
            border: '2px dashed hsl(214 20% 90%)',
            borderRadius: '0.75rem',
            padding: '3rem 2rem',
            background: 'hsl(210 20% 98%)',
          }}
        >
          <Loader2 className="w-12 h-12 text-muted-foreground animate-spin mb-3" />
          <p className="text-base font-semibold text-foreground">Processando arquivo...</p>
        </div>
      )
    }

    if (parseStatus === 'error') {
      return (
        <div className="flex flex-col items-center justify-center text-center gap-4">
          <div
            className="flex flex-col items-center justify-center text-center"
            style={{
              border: '2px dashed hsl(0 84% 80%)',
              borderRadius: '0.75rem',
              padding: '3rem 2rem',
              background: 'hsl(0 84% 98%)',
              width: '100%',
            }}
          >
            <AlertCircle className="w-12 h-12 text-destructive mb-3" />
            <p className="text-base font-semibold text-foreground">
              {parseError ||
                'Não foi possível ler o arquivo. Verifique se é um Excel válido (.xlsx).'}
            </p>
            <Button
              variant="outline"
              onClick={() => resetImport()}
              className="mt-4 h-11 border-border"
            >
              <RefreshCw className="w-4 h-4 mr-2" /> Tentar novamente
            </Button>
          </div>
        </div>
      )
    }

    return (
      <div
        role="button"
        tabIndex={0}
        aria-label="Arraste o arquivo aqui ou clique para selecionar"
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            fileInputRef.current?.click()
          }
        }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={(e) => {
          e.preventDefault()
          setDragOver(false)
        }}
        onDrop={handleDrop}
        className="flex flex-col items-center justify-center text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[hsl(152_62%_38%)]"
        style={{
          border: '2px dashed',
          borderColor: dragOver ? 'hsl(152 62% 38%)' : 'hsl(214 20% 90%)',
          borderRadius: '0.75rem',
          padding: '3rem 2rem',
          background: dragOver ? 'hsl(152 62% 38% / 0.05)' : 'hsl(210 20% 98%)',
        }}
      >
        <Upload
          className="w-12 h-12 text-muted-foreground mb-3"
          style={{ width: '48px', height: '48px' }}
        />
        <p className="text-base font-semibold text-foreground">
          Arraste o arquivo aqui ou clique para selecionar
        </p>
        <p className="text-sm text-muted-foreground mt-1">Formatos aceitos: .xlsx (até 10 MB)</p>
        {fileName && (
          <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-sm">
            <FileSpreadsheet className="w-4 h-4 text-muted-foreground" />
            <span className="text-foreground font-medium">{fileName}</span>
          </div>
        )}
      </div>
    )
  }

  const renderEmptyState = () => (
    <div className="flex flex-col items-center justify-center text-center gap-4 py-12">
      <AlertCircle className="w-12 h-12 text-muted-foreground" />
      <p className="text-base font-semibold text-foreground">
        Nenhum registro encontrado no arquivo
      </p>
      <Button variant="outline" onClick={() => resetImport()} className="h-11 border-border">
        <RefreshCw className="w-4 h-4 mr-2" /> Selecionar outro arquivo
      </Button>
    </div>
  )

  const renderMappingStep = () => {
    if (totalRecords === 0) {
      return renderEmptyState()
    }
    return (
      <div className="space-y-4">
        <Card className="border border-border bg-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-muted border-b border-border">
                <tr>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Coluna F360
                  </th>
                  <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Campo de destino
                  </th>
                </tr>
              </thead>
              <tbody>
                {parsedColumns.map((col) => {
                  const val = mapping[col] || IGNORE
                  return (
                    <tr key={col} className="border-b border-border">
                      <td className="px-4 py-2.5 text-sm text-foreground font-medium">{col}</td>
                      <td className="px-4 py-2.5">
                        <Select value={val} onValueChange={(v) => handleSelectChange(col, v)}>
                          <SelectTrigger className="h-9 w-full max-w-[260px] rounded-lg border-border bg-card text-sm">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={IGNORE}>{IGNORE}</SelectItem>
                            {FORNECEDOR_FIELDS.map((f) => (
                              <SelectItem key={f} value={f}>
                                {f}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>

        <p className="text-sm text-muted-foreground">
          {mappedCount} colunas mapeadas, {ignoredCount} colunas ignoradas, {totalRecords} registros
          detectados
        </p>

        <div className="flex items-center justify-between gap-3">
          <Button variant="outline" onClick={() => resetImport()} className="h-11 border-border">
            <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
          </Button>
          <Button
            onClick={() => goToStep(3)}
            className="h-11 bg-[hsl(152_62%_38%)] text-white font-semibold hover:bg-[hsl(152_62%_38%_/_0.9)]"
          >
            Revisar <ChevronRight className="w-4 h-4 ml-2" />
          </Button>
        </div>
      </div>
    )
  }

  const renderPreviewStep = () => (
    <div className="space-y-4">
      <Card className="border border-border bg-card rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted border-b border-border">
              <tr>
                {PREVIEW_FIELDS.map((f) => (
                  <th
                    key={f.key}
                    className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap"
                  >
                    {f.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {previewData.map((rec, idx) => (
                <tr key={idx} className="border-b border-border">
                  {PREVIEW_FIELDS.map((f) => (
                    <td
                      key={f.key}
                      className="px-3 py-2 text-sm text-foreground whitespace-nowrap max-w-[220px] truncate"
                      title={renderPreviewValue(rec[f.key as keyof typeof rec])}
                    >
                      {renderPreviewValue(rec[f.key as keyof typeof rec])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <p className="text-sm text-muted-foreground">
        Mostrando 10 de {totalRecords} registros. Os demais serão importados junto.
      </p>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" onClick={() => goToStep(2)} className="h-11 border-border">
          <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
        </Button>
        <Button
          onClick={() => startImport()}
          className="h-11 bg-[hsl(152_62%_38%)] text-white font-semibold hover:bg-[hsl(152_62%_38%_/_0.9)]"
        >
          Importar {totalRecords} registros
        </Button>
      </div>
    </div>
  )

  const renderProgressStep = () => {
    const pct =
      totalRecords === 0 ? 0 : Math.min(100, Math.round((processedRecords / totalRecords) * 100))

    if (pauseError && pausedBatch !== null) {
      return (
        <div className="space-y-4">
          <Card className="border border-destructive/40 bg-card rounded-xl p-6">
            <div className="flex flex-col items-center text-center gap-3">
              <AlertCircle className="w-10 h-10 text-destructive" />
              <p className="text-base font-semibold text-foreground">{pauseError}</p>
              <div className="flex items-center gap-3 mt-2">
                <Button
                  variant="outline"
                  onClick={() => cancelImport()}
                  className="h-11 border-border"
                >
                  Cancelar importação
                </Button>
                <Button
                  onClick={() => retryBatch()}
                  className="h-11 bg-[hsl(152_62%_38%)] text-white font-semibold hover:bg-[hsl(152_62%_38%_/_0.9)]"
                >
                  Tentar novamente
                </Button>
              </div>
            </div>
          </Card>
        </div>
      )
    }

    return (
      <div className="space-y-4">
        <Card className="border border-border bg-card rounded-xl p-6">
          <div
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progresso da importação"
            style={{
              width: '100%',
              height: '8px',
              background: 'hsl(210 20% 96%)',
              borderRadius: '9999px',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                width: pct + '%',
                height: '100%',
                background: 'hsl(152 62% 38%)',
                borderRadius: '9999px',
                transition: 'width 300ms ease-out',
              }}
            />
          </div>
          <p className="text-sm text-foreground mt-3">
            Importando... {processedRecords} de {totalRecords} registros processados
          </p>
          <p className="text-sm text-muted-foreground mt-1">
            Lote {currentBatch || 1} de {totalBatches || 1}
          </p>
        </Card>
      </div>
    )
  }

  const renderResultsStep = () => {
    const total = results.created + results.updated + results.errors.length
    return (
      <div className="space-y-4">
        <Card
          className="bg-card rounded-xl p-6 space-y-4"
          style={{ border: '1px solid hsl(214 20% 90%)' }}
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-6 h-6 text-[hsl(152_62%_38%)]" />
            <h3 className="text-base font-bold text-foreground">Importação concluída</h3>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-lg border border-border bg-muted/40 text-center">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Total processados
              </span>
              <span className="text-xl font-extrabold text-foreground">{total}</span>
            </div>
            <div className="p-3 rounded-lg border border-border bg-muted/40 text-center">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Criados
              </span>
              <span className="text-xl font-extrabold text-[hsl(152_62%_38%)]">
                {results.created}
              </span>
            </div>
            <div className="p-3 rounded-lg border border-border bg-muted/40 text-center">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Atualizados
              </span>
              <span className="text-xl font-extrabold text-foreground">{results.updated}</span>
            </div>
            <div className="p-3 rounded-lg border border-border bg-muted/40 text-center">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Erros
              </span>
              <span className="text-xl font-extrabold text-destructive">
                {results.errors.length}
              </span>
            </div>
          </div>

          {results.errors.length > 0 && (
            <div className="space-y-2">
              <div
                className="overflow-y-auto rounded-lg border border-border"
                style={{ maxHeight: '400px' }}
              >
                <table className="w-full text-sm text-left">
                  <thead className="bg-muted border-b border-border sticky top-0">
                    <tr>
                      <th className="px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
                        Linha
                      </th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
                        CNPJ
                      </th>
                      <th className="px-3 py-2 text-xs font-semibold uppercase text-muted-foreground">
                        Motivo
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.errors.map((er, idx) => (
                      <tr key={idx} className="border-b border-border">
                        <td className="px-3 py-2 text-sm text-foreground font-mono">
                          {er.rowIndex}
                        </td>
                        <td className="px-3 py-2 text-sm text-foreground font-mono">
                          {er.cnpj || '—'}
                        </td>
                        <td className="px-3 py-2 text-sm text-foreground">{er.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center gap-3 pt-2">
            {results.errors.length > 0 && (
              <Button
                variant="outline"
                onClick={downloadErrorsCsv}
                className="h-11 border-border w-full sm:w-auto"
              >
                <Download className="w-4 h-4 mr-2" /> Baixar erros
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() => resetImport()}
              className="h-11 border-border w-full sm:w-auto"
            >
              <RefreshCw className="w-4 h-4 mr-2" /> Nova importação
            </Button>
            <Button
              onClick={() => navigate('/fornecedores')}
              className="h-11 bg-[hsl(152_62%_38%)] text-white font-semibold hover:bg-[hsl(152_62%_38%_/_0.9)] w-full sm:w-auto sm:ml-auto"
            >
              <Eye className="w-4 h-4 mr-2" /> Ver favorecidos
            </Button>
          </div>
        </Card>
      </div>
    )
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              onClick={() => navigate('/fornecedores')}
              className="h-9 border-border"
              aria-label="Voltar para favorecidos"
            >
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-foreground">
              Importar Favorecidos
            </h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Importe sua base do F360 via planilha Excel
          </p>
        </div>
      </div>

      <input
        type="file"
        ref={fileInputRef}
        accept=".xlsx"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          handleFile(file)
          // reset value so selecting the same file again triggers change
          e.target.value = ''
        }}
      />

      {/* Steps */}
      {currentStep === 1 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
              1
            </span>
            Upload da planilha
          </div>
          {renderUploadStep()}
        </div>
      )}

      {currentStep === 2 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
              2
            </span>
            Mapeamento de colunas
          </div>
          {renderMappingStep()}
        </div>
      )}

      {currentStep === 3 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
              3
            </span>
            Pré-visualização
          </div>
          {renderPreviewStep()}
        </div>
      )}

      {currentStep === 4 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
              4
            </span>
            Importação
          </div>
          {renderProgressStep()}
        </div>
      )}

      {currentStep === 5 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[hsl(152_62%_38%)] text-white text-xs font-bold">
              5
            </span>
            Resultado
          </div>
          {renderResultsStep()}
        </div>
      )}
    </div>
  )
}
