/**
 * RECUPERAÇÃO AUTOMÁTICA DE CHUNK ANTIGO (Fábio, 20/11/2026)
 * ============================================================================
 * PROBLEMA
 * Cada publicação gera um hash novo para cada chunk e remove os antigos do
 * servidor. Quem está com a aba aberta continua com o `index.html` velho na
 * memória e pede ao servidor um arquivo que não existe mais:
 *
 *   Failed to fetch dynamically imported module:
 *   /assets/Favorecidos-DeWUuvr6.js     -> HTTP 404
 *
 * O usuário vê um card de erro no meio da tela e a única saída é apertar
 * Ctrl+Shift+R — coisa que ninguém sabe que precisa fazer.
 *
 * SOLUÇÃO
 * Detectar a falha, limpar o cache do navegador e RECARREGAR a página uma vez.
 * O reload traz o `index.html` novo, que aponta para os chunks que existem.
 *
 * Travas importantes:
 *  - recarrega UMA vez por sessão; se a falha voltar depois do reload, não
 *    entra em laço infinito (aí o problema é real e deve aparecer);
 *  - usa cache-busting na URL para não pegar o HTML do cache de novo.
 *
 * Eventos cobertos:
 *  1. `vite:preloadError` — o próprio Vite avisa quando um módulo pré-carregado
 *     falha. É o caminho mais confiável, porque o Vite já sabe que a falha é
 *     de chunk e não de rede momentânea.
 *  2. `unhandledrejection` — para import dinâmico que não passou pelo preload.
 *  3. `error` na window — para tag <script> quebrada (caso do entry).
 */

const CHAVE_TENTATIVA = '__chunk_reload_tentativa__'

/** Marcas de mensagem que indicam "o arquivo do chunk não existe mais". */
const PADROES = [
  'failed to fetch dynamically imported module',
  'error loading dynamically imported module',
  'importing a module script failed',
  'unable to preload css',
  'chunk load error',
]

function pareceFalhaDeChunk(texto: string): boolean {
  if (!texto) return false
  const t = texto.toLowerCase()
  return PADROES.some((p) => t.includes(p))
}

function jaTentou(): boolean {
  try {
    return sessionStorage.getItem(CHAVE_TENTATIVA) === '1'
  } catch {
    return false
  }
}

function marcarTentativa(): void {
  try {
    sessionStorage.setItem(CHAVE_TENTATIVA, '1')
  } catch {
    /* sessionStorage indisponível: segue sem a trava */
  }
}

function limparTentativa(): void {
  try {
    sessionStorage.removeItem(CHAVE_TENTATIVA)
  } catch {
    /* noop */
  }
}

/** Recarrega uma única vez. Devolve true se o reload foi disparado. */
export function recarregarPorChunkAntigo(motivo: string): boolean {
  if (jaTentou()) {
    // Já recarregamos nesta sessão e o erro voltou: é problema real, não cache.
    console.error(
      '[chunk-reload] falha persiste após o reload — não vou recarregar de novo. Motivo:',
      motivo,
    )
    return false
  }

  marcarTentativa()
  console.warn('[chunk-reload] versão nova publicada; recarregando a página. Motivo:', motivo)

  try {
    // cache-busting: sem isso o navegador pode servir o index.html velho do cache
    const url = new URL(window.location.href)
    url.searchParams.set('_v', String(Date.now()))
    window.location.replace(url.toString())
    return true
  } catch {
    window.location.reload()
    return true
  }
}

let instalado = false

/** Instala os ouvintes globais. Idempotente. */
export function instalarRecuperacaoDeChunk(): void {
  if (instalado) return
  instalado = true

  // Uma navegação bem-sucedida zera a trava: só conta como "já tentei" se a
  // falha acontecer de novo ANTES de a página terminar de carregar.
  if (typeof window !== 'undefined') {
    window.setTimeout(limparTentativa, 10000)
  }

  // 1. O caminho oficial do Vite.
  window.addEventListener('vite:preloadError', (evento) => {
    const e = evento as Event & { payload?: unknown }
    const detalhe = e.payload instanceof Error ? e.payload.message : String(e.payload || '')
    if (recarregarPorChunkAntigo('vite:preloadError ' + detalhe)) {
      // impede o Vite de propagar o erro e pintar a tela de falha
      evento.preventDefault()
    }
  })

  // 2. Promise rejeitada por import dinâmico.
  window.addEventListener('unhandledrejection', (evento) => {
    const motivo = evento.reason
    const texto =
      motivo instanceof Error ? motivo.message : typeof motivo === 'string' ? motivo : ''
    if (pareceFalhaDeChunk(texto)) {
      if (recarregarPorChunkAntigo('unhandledrejection ' + texto)) {
        evento.preventDefault()
      }
    }
  })

  // 3. Script que não carregou (entry ou vendor).
  window.addEventListener(
    'error',
    (evento) => {
      const alvo = evento.target as HTMLScriptElement | null
      if (alvo && alvo.tagName === 'SCRIPT' && alvo.src) {
        if (recarregarPorChunkAntigo('script falhou: ' + alvo.src)) {
          evento.preventDefault()
        }
        return
      }
      const texto = evento instanceof ErrorEvent ? evento.message : ''
      if (pareceFalhaDeChunk(texto)) {
        recarregarPorChunkAntigo('window error ' + texto)
      }
    },
    true,
  )
}
