import React from 'react'
import { AlertCircle, RefreshCw, Copy, Check, ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface ErrorBoundaryProps {
  children: React.ReactNode
  fallbackTitle?: string
  fallbackDescription?: string
}

interface ErrorBoundaryState {
  hasError: boolean
  error: Error | null
  errorInfo: React.ErrorInfo | null
  copied: boolean
  showDetails: boolean
  isChunkError: boolean
}

/**
 * ErrorBoundary genérico para rotas e componentes. Renderiza uma mensagem
 * amigável em PT-BR, com exibição dos detalhes do erro (mensagem, error.stack,
 * componentStack) de forma legível e copiável diretamente na tela, além do botão "Recarregar".
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props)
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      copied: false,
      showDetails: true,
      isChunkError: false,
    }
  }

  static isChunkLoadError(error: unknown): boolean {
    const msg = (
      (error as Error)?.message || (typeof error === 'string' ? error : String(error || ''))
    ).toLowerCase()
    const stack = ((error as Error)?.stack || '').toLowerCase()
    const combined = `${msg} ${stack}`

    const patterns = [
      'dynamically imported module',
      'failed to fetch dynamically imported module',
      'importing a module script failed',
      'error loading dynamically imported module',
    ]

    return patterns.some((pattern) => combined.includes(pattern))
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      error,
      isChunkError: ErrorBoundary.isChunkLoadError(error),
    }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    const errorMessage = error?.message || (typeof error === 'string' ? error : String(error))
    const errorStack = error?.stack || 'Nenhum stack trace disponível'
    const componentStack = errorInfo?.componentStack || 'Nenhum componentStack disponível'

    const isChunk = ErrorBoundary.isChunkLoadError(error)

    if (isChunk && typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      const hasRetry = url.searchParams.has('retry_chunk')

      if (!hasRetry) {
        url.searchParams.set('retry_chunk', '1')
        window.location.replace(url.toString())
        return
      }
    }

    this.setState({
      error,
      errorInfo,
      isChunkError: isChunk,
    })

    console.error('[ErrorBoundary] Diagnóstico completo do erro:', {
      message: errorMessage,
      stack: errorStack,
      componentStack: componentStack,
      error,
      errorInfo,
    })
    console.error('[ErrorBoundary] 1. Mensagem:', errorMessage)
    console.error('[ErrorBoundary] 2. Stack trace:', errorStack)
    console.error('[ErrorBoundary] 3. Component stack:', componentStack)
  }

  handleReload = (): void => {
    this.setState({ hasError: false, error: null, errorInfo: null })
    window.location.reload()
  }

  handleCopyDetails = async (): Promise<void> => {
    const { error, errorInfo } = this.state
    const errorMessage =
      error?.message || (typeof error === 'string' ? error : String(error || 'Erro desconhecido'))
    const errorStack = error?.stack || 'Nenhum stack trace disponível'
    const componentStack = errorInfo?.componentStack || 'Nenhum componentStack disponível'

    const fullDiagnostic = [
      `=== ERRO NA APLICAÇÃO ===`,
      `Data/Hora: ${new Date().toISOString()}`,
      `URL: ${window.location.href}`,
      `Mensagem: ${errorMessage}`,
      `\n=== STACK TRACE ===\n${errorStack}`,
      `\n=== COMPONENT STACK ===\n${componentStack}`,
    ].join('\n')

    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullDiagnostic)
      } else {
        const textarea = document.createElement('textarea')
        textarea.value = fullDiagnostic
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        document.execCommand('copy')
        document.body.removeChild(textarea)
      }
      this.setState({ copied: true })
      setTimeout(() => {
        this.setState({ copied: false })
      }, 2500)
    } catch (copyErr) {
      console.error('[ErrorBoundary] Falha ao copiar dados do erro:', copyErr)
    }
  }

  toggleDetails = (): void => {
    this.setState((prev) => ({ showDetails: !prev.showDetails }))
  }

  render(): React.ReactNode {
    try {
      if (this.state?.hasError) {
        const { error, errorInfo, copied, showDetails, isChunkError } = this.state
        const title =
          this.props.fallbackTitle || 'Ocorreu um erro ao carregar a página. Tente novamente.'
        const errorMessage =
          error?.message || (typeof error === 'string' ? error : String(error || 'Erro inesperado'))
        const errorStack = error?.stack || 'Nenhum stack trace disponível'
        const componentStack = errorInfo?.componentStack || 'Nenhum componentStack disponível'

        const description = isChunkError
          ? 'Erro ao carregar a pagina. Tente recarregar com Ctrl+Shift+R ou limpe o cache do navegador.'
          : this.props.fallbackDescription ||
            'Um problema impediu a exibição deste conteúdo. Você pode tentar recarregar ou copiar os detalhes técnicos abaixo.'

        return (
          <div className="w-full max-w-4xl mx-auto my-8 p-6 bg-card border border-destructive/30 rounded-xl shadow-lg animate-in fade-in duration-300">
            {/* Cabeçalho do Erro */}
            <div className="flex flex-col items-center text-center gap-3">
              <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                <AlertCircle className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-foreground">{title}</h2>
                <p className="text-sm text-muted-foreground">{description}</p>
              </div>

              {/* Ações Rápidas */}
              <div className="flex flex-wrap items-center justify-center gap-3 mt-2">
                <Button
                  onClick={this.handleReload}
                  className="gap-2 bg-primary text-primary-foreground font-semibold"
                >
                  <RefreshCw className="w-4 h-4" /> Recarregar Página
                </Button>
                <Button
                  variant="outline"
                  onClick={this.handleCopyDetails}
                  className="gap-2 border-border hover:bg-muted/30"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Copiado com sucesso!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-muted-foreground" />
                      <span>Copiar Diagnóstico do Erro</span>
                    </>
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={this.toggleDetails}
                  className="text-xs text-muted-foreground gap-1.5 hover:text-foreground"
                >
                  {showDetails ? (
                    <>
                      <ChevronUp className="w-3.5 h-3.5" /> Ocultar Detalhes Técnicos
                    </>
                  ) : (
                    <>
                      <ChevronDown className="w-3.5 h-3.5" /> Exibir Detalhes Técnicos
                    </>
                  )}
                </Button>
              </div>
            </div>

            {/* Painel de Diagnóstico Técnico */}
            {showDetails && (
              <div className="mt-6 pt-6 border-t border-border space-y-4 text-left">
                {/* 1. Mensagem de Erro */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-destructive uppercase tracking-wider">
                      Mensagem do Erro
                    </span>
                  </div>
                  <div className="p-3 bg-destructive/5 border border-destructive/20 rounded-lg text-destructive font-mono text-xs break-words select-text">
                    {errorMessage}
                  </div>
                </div>

                {/* 2. Stack Trace */}
                {errorStack && (
                  <div>
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                      Stack Trace (Rastreamento do Código)
                    </span>
                    <pre className="p-3 bg-muted/40 border border-border rounded-lg text-foreground/90 font-mono text-[0.75rem] leading-relaxed overflow-x-auto max-h-56 select-text whitespace-pre-wrap break-all">
                      {errorStack}
                    </pre>
                  </div>
                )}

                {/* 3. Component Stack */}
                {componentStack && (
                  <div>
                    <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                      Component Stack (Hierarquia de Componentes React)
                    </span>
                    <pre className="p-3 bg-muted/40 border border-border rounded-lg text-muted-foreground font-mono text-[0.75rem] leading-relaxed overflow-x-auto max-h-56 select-text whitespace-pre-wrap break-all">
                      {componentStack}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      }
      return this.props.children
    } catch (renderError) {
      console.error('[ErrorBoundary render fallback error]', renderError)
      return (
        <div style={{ padding: '2rem', textAlign: 'center' }}>
          <h2>Ocorreu um erro inesperado. Tente novamente.</h2>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ marginTop: '1rem', padding: '0.5rem 1rem', cursor: 'pointer' }}
          >
            Recarregar
          </button>
        </div>
      )
    }
  }
}

export default ErrorBoundary
