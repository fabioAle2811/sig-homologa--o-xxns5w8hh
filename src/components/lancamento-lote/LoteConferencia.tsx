// LoteConferencia — quadro Conferência (NF, conferente, código de barras, print)
// (Onda 3b, 16/12/2026). Extraído de src/components/LancamentoLote.tsx SEM mudança de
// comportamento: mesmo JSX; estado e ações continuam no LancamentoLote.
import { SimpleCombobox } from './SimpleCombobox'
import type { ComboboxOption, HeaderState } from './tipos'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { toast } from '@/hooks/use-toast'
import { cn } from '@/lib/utils'
import { Copy, Image as ImageIcon, X } from 'lucide-react'
import React from 'react'

export interface LoteConferenciaProps {
  advanceFromHeader: (
    currentField:
      | 'filial'
      | 'quando'
      | 'forma'
      | 'conta'
      | 'dataVcto'
      | 'favorecido'
      | 'conferente',
  ) => void
  chaveAcessoLote: string
  combinedConferentesOptions: ComboboxOption[]
  conferenteRef: React.RefObject<HTMLInputElement>
  draftSummary: { documento: string; data: string; chave_acesso: string; valor: number }
  handlePrintDragOver: (e: React.DragEvent<HTMLDivElement>) => void
  handlePrintDrop: (e: React.DragEvent<HTMLDivElement>) => void
  handlePrintPaste: (e: React.ClipboardEvent<HTMLDivElement>) => void
  handleRemovePrint: () => void
  header: HeaderState
  isLockedByStatus: boolean
  isSaving: boolean
  loadingConferentes: boolean
  printError: string
  printFile: File
  printFileInputRef: React.RefObject<HTMLInputElement>
  printPreview: string
  setHeader: React.Dispatch<React.SetStateAction<HeaderState>>
  validateAndSetPrintFile: (file: File) => void
}

export function LoteConferencia({
  advanceFromHeader,
  chaveAcessoLote,
  combinedConferentesOptions,
  conferenteRef,
  draftSummary,
  handlePrintDragOver,
  handlePrintDrop,
  handlePrintPaste,
  handleRemovePrint,
  header,
  isLockedByStatus,
  isSaving,
  loadingConferentes,
  printError,
  printFile,
  printFileInputRef,
  printPreview,
  setHeader,
  validateAndSetPrintFile,
}: LoteConferenciaProps) {
  return (
    <div className="bg-white border border-stone-200/80 rounded-lg p-2 space-y-2">
      <div className="text-[10px] font-bold uppercase tracking-wider text-stone-600 flex items-center justify-between gap-2">
        <span>Conferência</span>
        {/* CHAVE DO XML dentro do quadro Conferência (Fábio, 15/11/2026).
                            Antes ela vivia numa faixa própria acima do formulário, gastando
                            uma linha inteira. Aqui ela ocupa o canto do cabeçalho do painel:
                            mesmo lugar lógico (conferência do XML), zero altura extra.
                            Legenda só no tooltip. */}
        {(draftSummary?.chave_acesso || chaveAcessoLote) && (
          <span className="flex items-center gap-1 min-w-0 normal-case tracking-normal font-normal">
            <span
              className="font-mono text-[9px] text-stone-400 truncate max-w-[150px] cursor-help select-all"
              title={`Chave de acesso do XML: ${draftSummary?.chave_acesso || chaveAcessoLote || ''}`}
            >
              {draftSummary?.chave_acesso || chaveAcessoLote}
            </span>
            <button
              type="button"
              onClick={() => {
                const v = String(draftSummary?.chave_acesso || chaveAcessoLote || '').trim()
                if (!v) return
                void navigator.clipboard.writeText(v)
                toast({
                  title: 'Chave copiada',
                  description: 'Chave de acesso copiada para a área de transferência',
                })
              }}
              aria-label="Copiar chave de acesso"
              className="shrink-0 p-0.5 text-stone-400 hover:text-stone-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 rounded cursor-pointer transition-colors"
            >
              <Copy className="w-3 h-3" />
            </button>
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-start">
        {/* 1. Nº NF */}
        <div className="space-y-1">
          <div className="h-6 flex items-center">
            <Label htmlFor="header-doc" className="text-xs font-semibold text-stone-700">
              Nº NF
            </Label>
          </div>
          <Input
            id="header-doc"
            type="text"
            maxLength={100}
            placeholder="Ex: 45281"
            value={header.documento}
            onChange={(e) => setHeader((prev) => ({ ...prev, documento: e.target.value }))}
            disabled={isSaving}
            className="min-h-[44px] text-xs bg-white placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40"
            aria-label="Número do documento ou nota fiscal"
          />
        </div>

        {/* 2. NF Assinada */}
        <div className="space-y-1">
          <div className="h-[18px]" />
          <div className="flex items-center space-x-2 min-h-[44px] sm:px-1">
            <Checkbox
              id="header-nf-assinada"
              checked={header.nf_assinada}
              onCheckedChange={(checked) => {
                const isChecked = Boolean(checked)
                setHeader((prev) => ({
                  ...prev,
                  nf_assinada: isChecked,
                  conferente_id: isChecked ? prev.conferente_id : '',
                }))
              }}
              disabled={isSaving}
              aria-label="NF Assinada"
            />
            <Label
              htmlFor="header-nf-assinada"
              className="text-xs font-medium cursor-pointer select-none text-stone-700 whitespace-nowrap"
            >
              NF Assinada
            </Label>
          </div>
        </div>

        {/* 3. Conferente */}
        <div className="space-y-1">
          <div className="h-6 flex items-center">
            <Label htmlFor="header-conferente" className="text-xs font-semibold text-stone-700">
              Conferente
            </Label>
          </div>
          <SimpleCombobox
            id="header-conferente"
            ref={conferenteRef}
            value={header.conferente_id}
            onChange={(val) => setHeader((prev) => ({ ...prev, conferente_id: val }))}
            options={combinedConferentesOptions}
            placeholder="Selecione..."
            loading={loadingConferentes}
            loadingMessage="Carregando..."
            emptyStateMessage="Nenhum conferente cadastrado"
            noResultsMessage="Nenhum conferente encontrado"
            disabled={isSaving || !header.nf_assinada}
            ariaLabel="Conferente responsável"
            onAutoAdvance={() => advanceFromHeader('conferente')}
          />
        </div>

        {/* 4. Código de Barras */}
        <div className="space-y-1 col-span-1 sm:col-span-2">
          <div className="h-6 flex items-center">
            <Label
              htmlFor="header-codigo-barras"
              className="text-xs font-semibold text-stone-700 whitespace-nowrap truncate"
            >
              Código de Barras
            </Label>
          </div>
          <Input
            id="header-codigo-barras"
            type="text"
            inputMode="numeric"
            maxLength={60}
            placeholder="Dígitos do código de barras"
            value={header.codigo_barras}
            onChange={(e) => {
              const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 60)
              setHeader((prev) => ({ ...prev, codigo_barras: digitsOnly }))
            }}
            disabled={isSaving || isLockedByStatus}
            className={cn(
              'min-h-[44px] text-xs bg-white font-mono placeholder:text-muted-foreground/45 dark:placeholder:text-muted-foreground/40',
              isLockedByStatus && 'disabled:cursor-not-allowed disabled:opacity-60',
            )}
            aria-label="Dígitos do código de barras"
          />
        </div>

        {/* 5. Upload de Print (Ctrl+V, drag & drop, clique) */}
        <div className="space-y-1 col-span-1 sm:col-span-2">
          <div className="h-6 flex items-center justify-between">
            <Label
              htmlFor="header-print-file"
              className="text-xs font-semibold text-stone-700 whitespace-nowrap"
            >
              Print (Ctrl+V)
            </Label>
            {printFile && (
              <span className="text-[10px] text-stone-500 truncate max-w-[140px]">
                {printFile.name}
              </span>
            )}
          </div>
          <input
            id="header-print-file"
            ref={printFileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) {
                validateAndSetPrintFile(file)
              }
            }}
          />
          <div
            tabIndex={0}
            role="region"
            aria-label="Área de upload de print: cole com Ctrl+V, arraste ou clique para selecionar"
            onPaste={handlePrintPaste}
            onDrop={handlePrintDrop}
            onDragOver={handlePrintDragOver}
            onClick={() => {
              if (!printFile && !isSaving) {
                printFileInputRef.current?.click()
              }
            }}
            className={cn(
              'min-h-[44px] px-3 py-1.5 rounded-md border border-dashed text-xs flex items-center justify-between transition-colors outline-hidden focus-visible:ring-2 focus-visible:ring-stone-400 bg-white',
              printError
                ? 'border-red-400 bg-red-50/30'
                : printFile
                  ? 'border-stone-300 bg-stone-50'
                  : 'border-stone-300 hover:border-stone-400 cursor-pointer',
            )}
          >
            {printPreview ? (
              <div className="flex items-center gap-2.5 w-full">
                <img
                  src={printPreview}
                  alt="Preview do print"
                  className="w-8 h-8 rounded object-cover border border-stone-200 shrink-0 bg-stone-100"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-medium text-stone-800 truncate">
                    {printFile?.name || 'imagem.png'}
                  </p>
                  <p className="text-[10px] text-stone-500">
                    {printFile ? `${(printFile.size / 1024).toFixed(0)} KB` : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={isSaving}
                  onClick={(e) => {
                    e.stopPropagation()
                    handleRemovePrint()
                  }}
                  aria-label="Remover print"
                  className="w-11 h-11 min-w-[44px] min-h-[44px] text-stone-500 hover:text-red-600 hover:bg-stone-100 shrink-0"
                >
                  <X className="w-4 h-4" />
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-muted-foreground/45 dark:text-muted-foreground/40 text-xs w-full justify-center">
                <ImageIcon className="w-4 h-4 text-stone-400 shrink-0" />
                <span className="truncate">Cole imagem (Ctrl+V) ou clique</span>
              </div>
            )}
          </div>
          {printError && <p className="text-[11px] text-red-600 font-medium">{printError}</p>}
        </div>
      </div>
    </div>
  )
}
