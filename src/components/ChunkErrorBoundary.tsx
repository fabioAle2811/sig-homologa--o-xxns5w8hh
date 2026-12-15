import { Component, type ReactNode } from 'react'
import { recarregarPorChunkAntigo } from '@/lib/chunk-reload'

/**
 * CHUNK ERROR BOUNDARY (Fábio, 20/11/2026)
 * ============================================================================
 * A última linha de defesa quando um chunk de rota é importado e o arquivo
 * não existe mais no servidor (publicação nova, aba velha).
 *
 * O ouvinte global de `src/lib/chunk-reload.ts` cobre o caso comum e recarrega
 * sozinho. Este boundary cobre o resto: erro que chega ao React antes do
 * ouvinte, ou navegação lazy que falha dentro de um Suspense.
 *
 * Sem ele, o usuário vê o card de erro do Vite e precisa descobrir sozinho que
 * é só Ctrl+Shift+R.
 */

interface Props {
  children: ReactNode
}

interface State {
  comErro: boolean
  mensagem: string
}

const PADROES_CHUNK = [
  'failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'chunk load error',
]

function ehFalhaDeChunk(mensagem: string): boolean {
  const t = (mensagem || '').toLowerCase()
  return PADROES_CHUNK.some((p) => t.includes(p))
}

export class ChunkErrorBoundary extends Component<Props, State> {
  state: State = { comErro: false, mensagem: '' }

  static getDerivedStateFromError(error: unknown): State {
    const mensagem = error instanceof Error ? error.message : String(error)
    return { comErro: true, mensagem }
  }

  componentDidCatch(error: unknown) {
    const mensagem = error instanceof Error ? error.message : String(error)
    if (ehFalhaDeChunk(mensagem)) {
      // tenta o reload automático; se já tentou nesta sessão, cai na tela abaixo
      recarregarPorChunkAntigo('ChunkErrorBoundary: ' + mensagem)
    }
  }

  render() {
    if (!this.state.comErro) return this.props.children

    const chunk = ehFalhaDeChunk(this.state.mensagem)

    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-[520px] w-full rounded-lg border border-border bg-card p-6 space-y-3">
          <h1 className="text-lg font-semibold text-foreground">
            {chunk ? 'O sistema foi atualizado' : 'Algo saiu do esperado'}
          </h1>
          <p className="text-sm text-muted-foreground">
            {chunk
              ? 'Uma versão nova foi publicada enquanto esta aba estava aberta. Recarregue para continuar.'
              : 'Ocorreu um erro ao carregar esta tela.'}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="h-8 px-3 rounded-sm bg-foreground text-background text-sm font-medium"
          >
            Recarregar
          </button>
          {!chunk && (
            <pre className="text-[11px] text-muted-foreground whitespace-pre-wrap break-words pt-1">
              {this.state.mensagem}
            </pre>
          )}
        </div>
      </div>
    )
  }
}
