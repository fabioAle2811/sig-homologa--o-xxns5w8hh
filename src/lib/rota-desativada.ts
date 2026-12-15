/* ============================================================
   CERBERO — reconhecimento de rota desativada (20/11/2026)

   Nasceu de um defeito real: POST /backend/v1/promover-conta-insumo foi
   desativada em 11/11 e passou a responder 410, mas o BOTAO continuou na tela
   do Plano de Contas em 104 contas N4 ativas por NOVE DIAS. A cada clique, o
   usuario via "Nao foi possivel promover a conta a insumo" — e tentava de novo,
   porque a mensagem prometia que uma nova tentativa poderia dar certo.

   O erro nao foi o 410 (esse era proposital). Foi o front tratar "rota
   desativada" como "falha temporaria". Sao coisas diferentes:
     - falha temporaria  -> vale tentar de novo
     - rota desativada   -> o codigo esta errado, tentar nunca vai funcionar

   Este modulo da nome a diferenca. O certo, ao pegar uma rota desativada, e
   registrar alto e claro que existe um ponto de entrada que deveria ter sido
   removido — e NAO oferecer "tentar novamente".

   REGRA NO HADES (mig 0432): toda rota desativada responde 410 com
   `{ desativada: true, message }`. Todo call site no front usa estes helpers.
   ============================================================ */

/** Formato que o backend devolve ao desativar uma rota (ver mig 0432). */
export interface RotaDesativadaPayload {
  success?: boolean
  desativada: true
  message?: string
}

/** Interface minima de erro do PocketBase que interessa aqui. */
interface ErroComResposta {
  status?: number
  response?: { data?: unknown }
  data?: unknown
  message?: string
}

/**
 * Extrai o corpo JSON de um erro de `pb.send`, seja `ClientResponseError`
 * (que traz `response.data`) ou um objeto já desembrulhado.
 */
function corpoDoErro(err: unknown): unknown {
  if (!err || typeof err !== 'object') return null
  const e = err as ErroComResposta
  if (e.response && typeof e.response === 'object' && 'data' in e.response) {
    return e.response.data
  }
  if (e.data) return e.data
  return null
}

/**
 * `true` quando o erro é uma rota desativada (410 + marcador `desativada`).
 *
 * Use no `catch` de qualquer chamada a endpoint do backend:
 *
 *   catch (err) {
 *     if (ehRotaDesativada(err)) {
 *       registrarRotaDesativada('promover-conta-insumo', err)
 *       return   // NAO ofereça "tentar novamente"
 *     }
 *     // ...tratamento normal de falha
 *   }
 */
export function ehRotaDesativada(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as ErroComResposta
  const corpo = corpoDoErro(err) as Partial<RotaDesativadaPayload> | null
  const marcado = !!corpo && typeof corpo === 'object' && corpo.desativada === true
  // Alguns erros chegam só com o status; 410 sem marcador ainda é rota morta.
  return marcado || e.status === 410
}

/** Texto que o backend mandou (substituto incluído), ou um padrão. */
export function mensagemRotaDesativada(err: unknown): string {
  const corpo = corpoDoErro(err) as Partial<RotaDesativadaPayload> | null
  if (corpo && typeof corpo === 'object' && typeof corpo.message === 'string') {
    return corpo.message
  }
  return 'Esta operação foi desativada no servidor.'
}

/**
 * Registra no console que existe um ponto de entrada apontando para uma rota
 * morta. É um aviso de DEFEITO DE CÓDIGO, não de erro do usuário — por isso
 * `console.error` com prefixo fixo, fácil de grepar num relatório de QA.
 *
 * O parâmetro `endpoint` deve ser o caminho como está no código, para a busca
 * achar o call site.
 */
export function registrarRotaDesativada(endpoint: string, err: unknown): void {
  console.error(
    `[CERBERO] Ponto de entrada aponta para rota DESATIVADA: ${endpoint}. ` +
      'O botão/menu que chama isto deveria ter sido removido junto com a rota ' +
      '(regra do Hades: "Rota desativada mata o ponto de entrada no front"). ' +
      `Servidor respondeu: ${mensagemRotaDesativada(err)}`,
  )
}
