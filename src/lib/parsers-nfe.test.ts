import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * O PARSER DE NF-e EXISTE DUAS VEZES.
 *
 *   `pocketbase/hooks/nfe_import.js`       -> alimenta o front (LancamentoLote)
 *   `pocketbase/hooks/nfe_batch_import.js` -> grava os lançamentos automáticos
 *
 * Já houve o caso do backend ignorar `uTrib`/`qTrib` enquanto o do front lia:
 * a tela mostrava a conversão e o lançamento gravava 1. Ninguém percebeu por
 * semanas, porque o build passa nos dois casos.
 *
 * Este teste não compila os hooks (o runtime deles é o JSVM do PocketBase, não
 * o vitest). Ele garante que as duas cópias continuem lendo as MESMAS tags: se
 * alguém corrigir só um lado, o teste quebra e diz qual ficou para trás.
 */

const AQUI = path.dirname(fileURLToPath(import.meta.url))
const RAIZ = path.resolve(AQUI, '../..')

function lerHook(nome: string): string {
  return fs.readFileSync(path.join(RAIZ, 'pocketbase', 'hooks', nome), 'utf-8')
}

/** Tags que os dois parsers PRECISAM ler. */
const TAGS_OBRIGATORIAS = [
  'qCom', // quantidade comercial
  'uCom', // unidade comercial
  'vUnCom', // valor unitário comercial
  'uTrib', // unidade tributável
  'qTrib', // quantidade tributável
  'vUnTrib', // valor unitário tributável
]

describe('os dois parsers de NF-e leem as mesmas tags', () => {
  const front = lerHook('nfe_import.js')
  const backend = lerHook('nfe_batch_import.js')

  for (const tag of TAGS_OBRIGATORIAS) {
    it(`nfe_import.js lê ${tag}`, () => {
      expect(front).toContain(`'${tag}'`)
    })

    it(`nfe_batch_import.js lê ${tag}`, () => {
      expect(backend).toContain(`'${tag}'`)
    })
  }
})

describe('os dois parsers calculam o fator da nota', () => {
  it('nfe_import.js calcula fatorSugerido', () => {
    expect(lerHook('nfe_import.js')).toContain('fatorSugerido')
  })

  it('nfe_batch_import.js calcula fatorNota', () => {
    expect(lerHook('nfe_batch_import.js')).toContain('fatorNota')
  })

  it('o backend grava os campos novos no lançamento', () => {
    const backend = lerHook('nfe_batch_import.js')
    expect(backend).toContain("rec.set('unidade_tributavel'")
    expect(backend).toContain("rec.set('fator_nota'")
    expect(backend).toContain("rec.set('direcao_nota'")
  })
})

describe('o de-para nunca grava fator sem saber se veio da nota', () => {
  const save = lerHook('depara_save.js')

  it('distingue fator informado de fator ausente', () => {
    // Sem essa distinção, um chamador que não conhece a conversão sobrescreve
    // um fator 12 real com 1 — o defeito que a v2 corrigiu.
    expect(save).toContain('fatorInformado')
  })

  it('não grava a divergência sem decisão humana', () => {
    expect(save).toContain('decisaoDivergencia')
    expect(save).toContain('requer_decisao')
  })
})
