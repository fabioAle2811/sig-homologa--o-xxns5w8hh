/* Main entry point for the application - renders the root React component */
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import './main.css'
import { ChunkErrorBoundary } from './components/ChunkErrorBoundary.tsx'
import { instalarRecuperacaoDeChunk } from './lib/chunk-reload.ts'

// ANTES do render: cada publicação apaga os chunks da anterior, e uma aba aberta
// pede um arquivo que não existe mais (404 -> "Failed to fetch dynamically
// imported module"). O ouvinte recarrega a página uma única vez para pegar a
// versão nova. Ver src/lib/chunk-reload.ts.
instalarRecuperacaoDeChunk()

// @skip-protected: Do not remove. Required for React rendering.
createRoot(document.getElementById('root')!).render(
  <ChunkErrorBoundary>
    <App />
  </ChunkErrorBoundary>,
)
