// @ts-nocheck
// Decrypt automático de PDFs protegidos para a análise IA de /compromissos.
// Replica o recurso do fluxo Mercearia: tenta as senhas padrão do Grupo Santo Disco
// (4 primeiros dígitos dos CNPJs — padrão Vivo/Enel confirmado 30/09/2026 —, 5 dígitos
// e CNPJs completos) e, se abrir, renderiza as páginas em JPEG para a análise IA.
//
// POR QUE NO NAVEGADOR: o arquivo está com o usuário (input file) e a JSVM do
// PocketBase não tem crypto para PDF. O pdf.js (mesma engine do Chrome) decifra
// nativamente via getDocument({password}) e renderiza em canvas — o JPEG resultante
// vai à rota /backend/v1/documents/analyze, que já aceita image/jpeg.
//
// O anexo ORIGINAL (cifrado) continua sendo salvo no compromisso — o decrypt é só
// para a análise, nunca altera o arquivo do usuário.
//
// WORKER: padrão documentado do Vite — import ?worker + GlobalWorkerOptions.workerPort.
// (A variante ?url + workerSrc falhou no bundle: "Arquivo inválido" em TODO PDF,
// inclusive sem senha — lição 2026-10-23 01h26.)
//
// Provas E2E (Chromium, pdfjs-dist 6.4.299, 2026-10-23):
// - PDF cifrado senha 2387 → abre, renderiza página 1 em JPEG (~62KB dataURL)
// - PDF sem senha → abre direto
// - PDF com senha fora da lista → senha_desconhecida (mensagem clara ao usuário)

import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist'
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker'
let workerInstalado = false
function ensureWorker(): void {
  if (!workerInstalado) {
    GlobalWorkerOptions.workerPort = new PdfWorker()
    workerInstalado = true
  }
}

// Senhas padrão do grupo (ordem: 4d, 5d, CNPJ completo — a 4d casa primeiro)
const SENHAS_PADRAO = [
  '2387', // Santo Disco / UnaBuona (23.875.111)
  '2689', // Spazio (26.894.096)
  '6807', // BSide (68.073.996)
  '23875',
  '26894',
  '68073',
  '23875111000147',
  '26894096000172',
  '68073996000107',
]

export interface DecryptRenderResult {
  ok: boolean
  /** true se o PDF estava cifrado e foi aberto com senha padrão */
  decrypted?: boolean
  /** rótulo do padrão que casou (nunca a senha em claro) */
  senhaPadrao?: string
  /** JPEG dataURL da 1ª página (ou PNG se imagem) pronto para a análise IA */
  dataUrl?: string
  mimeType: string
  motivo?: 'senha_desconhecida' | 'arquivo_invalido'
  /** mensagem técnica do erro (para o toast — nunca senha) */
  detalhe?: string
}

function labelDaSenha(pw: string): string {
  if (pw.length === 4) return '4dig_cnpj'
  if (pw.length === 5) return '5dig_cnpj'
  if (pw.length === 14) return 'cnpj_completo'
  return 'aprendida'
}

function msgDe(err: unknown): string {
  if (err instanceof Error) return err.message
  const name = (err as { name?: string })?.name
  return name ? String(name) : String(err)
}

/**
 * Abre o PDF (decifrando com as senhas padrão se necessário) e renderiza a 1ª
 * página em JPEG (scale 2.0, qualidade 0.85 — legível para OCR da IA).
 * Imagens (PNG/JPG) passam direto — não precisam de decrypt.
 */
export async function decryptAndRenderForAnalysis(file: File): Promise<DecryptRenderResult> {
  if (file.type !== 'application/pdf') {
    // PNG/JPG: devolve como está
    const dataUrl = await fileToDataUrl(file)
    return { ok: true, decrypted: false, dataUrl, mimeType: file.type }
  }

  const data = new Uint8Array(await file.arrayBuffer())
  let doc: Awaited<ReturnType<typeof getDocument>['promise']> | null = null
  let senhaUsada: string | null = null

  ensureWorker()

  // 1ª tentativa: sem senha (PDF comum ou com restrição de cópia apenas)
  try {
    doc = await getDocument({ data: data.slice(), password: '' }).promise
  } catch (err) {
    const isPassword = (err as { name?: string })?.name === 'PasswordException'
    if (!isPassword) {
      console.error('[compromissosDecrypt] Erro ao abrir PDF:', err)
      return {
        ok: false,
        mimeType: file.type,
        motivo: 'arquivo_invalido',
        detalhe: msgDe(err),
      }
    }
    // cifrado: tenta as senhas padrão
    let abriu = false
    for (const pw of SENHAS_PADRAO) {
      try {
        doc = await getDocument({ data: data.slice(), password: pw }).promise
        senhaUsada = pw
        abriu = true
        break
      } catch (err2) {
        if ((err2 as { name?: string })?.name !== 'PasswordException') {
          console.error('[compromissosDecrypt] Erro ao abrir PDF cifrado:', err2)
          return {
            ok: false,
            mimeType: file.type,
            motivo: 'arquivo_invalido',
            detalhe: msgDe(err2),
          }
        }
      }
    }
    if (!abriu || !doc) {
      return { ok: false, mimeType: file.type, motivo: 'senha_desconhecida' }
    }
  }

  if (!doc) {
    return { ok: false, mimeType: file.type, motivo: 'arquivo_invalido' }
  }

  // Renderiza a 1ª página em JPEG
  try {
    const page = await doc.getPage(1)
    const viewport = page.getViewport({ scale: 2.0 })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return {
        ok: false,
        mimeType: file.type,
        motivo: 'arquivo_invalido',
        detalhe: 'canvas 2d indisponível',
      }
    }
    await page.render({ canvasContext: ctx, canvas, viewport }).promise
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85)

    const result: DecryptRenderResult = {
      ok: true,
      decrypted: Boolean(senhaUsada),
      mimeType: 'image/jpeg',
      dataUrl,
    }
    if (senhaUsada) {
      result.senhaPadrao = labelDaSenha(senhaUsada)
    }
    return result
  } catch (errRender) {
    console.error('[compromissosDecrypt] Erro ao renderizar página:', errRender)
    return {
      ok: false,
      mimeType: file.type,
      motivo: 'arquivo_invalido',
      detalhe: msgDe(errRender),
    }
  }
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('read-failed'))
    }
    reader.onerror = () => reject(new Error('read-failed'))
    reader.readAsDataURL(file)
  })
}
