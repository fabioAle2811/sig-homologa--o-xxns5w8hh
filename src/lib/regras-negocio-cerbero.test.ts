/**
 * Teste de integração das regras de negócio CERBERO.
 *
 * Este conjunto de testes requer uma instância real do PocketBase backend
 * em execução. Quando nenhuma URL válida de backend estiver configurada
 * nas variáveis de ambiente, os testes são pulados automaticamente para
 * permitir que a suíte passe em ambientes de CI sem servidor ativo.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import PocketBase from 'pocketbase'

// Leitura da URL do backend via PUBLIC_POCKETBASE_URL com fallback para VITE_POCKETBASE_URL
const rawBackendUrl =
  (typeof process !== 'undefined' && process.env?.PUBLIC_POCKETBASE_URL) ||
  (typeof process !== 'undefined' && process.env?.VITE_POCKETBASE_URL) ||
  (typeof import.meta !== 'undefined' && import.meta.env?.PUBLIC_POCKETBASE_URL) ||
  (typeof import.meta !== 'undefined' && import.meta.env?.VITE_POCKETBASE_URL) ||
  ''

const backendUrl = typeof rawBackendUrl === 'string' ? rawBackendUrl.trim() : ''
const isBackendConfigured = backendUrl.length > 0 && /^https?:\/\//i.test(backendUrl)

// Client PocketBase criado apenas quando houver backend configurado com URL absoluta
const pb = isBackendConfigured ? new PocketBase(backendUrl) : null

describe.skipIf(!isBackendConfigured)(
  'Regra CERBERO: unicidade modulo+titulo em regras_negocio',
  () => {
    const testModuloA = 'TesteCerberoA'
    const testModuloB = 'TesteCerberoB'
    const testTitulo = `Regra Unica Teste ${Date.now()}`

    let idRegistroModuloA: string | null = null
    let idRegistroModuloB: string | null = null

    beforeAll(async () => {
      // Autenticar como admin se necessário ou usar o cliente PocketBase
      // O backend Skip Cloud local/teste permite criação conforme as API rules
    })

    afterAll(async () => {
      // Limpeza dos registros de teste criados
      if (idRegistroModuloA && pb) {
        try {
          await pb.collection('regras_negocio').delete(idRegistroModuloA)
        } catch {
          /* intentionally ignored */
        }
      }
      if (idRegistroModuloB && pb) {
        try {
          await pb.collection('regras_negocio').delete(idRegistroModuloB)
        } catch {
          /* intentionally ignored */
        }
      }
    })

    it('permite criar o primeiro registro com modulo+titulo', async () => {
      if (!pb) return
      const rec1 = await pb.collection('regras_negocio').create({
        modulo: testModuloA,
        titulo: testTitulo,
        regra: 'DADO teste 1, QUANDO criado, ENTÃO deve persistir',
        status: 'Ativa',
      })
      expect(rec1.id).toBeDefined()
      idRegistroModuloA = rec1.id
    })

    it('rejeita criar segundo registro com mesmo modulo e mesmo titulo', async () => {
      if (!pb) return
      let falhou = false
      try {
        await pb.collection('regras_negocio').create({
          modulo: testModuloA,
          titulo: testTitulo,
          regra: 'DADO teste duplicata, QUANDO tentar persistir, ENTÃO deve falhar',
          status: 'Ativa',
        })
      } catch (err: unknown) {
        falhou = true
        const errStr = JSON.stringify(err)
        // PocketBase valida restrição de unicidade retornando erro de validação ou 400
        expect(errStr.toLowerCase()).toMatch(
          /unique|já existe|idx_regras_negocio|failed|validation/,
        )
      }
      expect(falhou).toBe(true)
    })

    it('aceita criar registro com o mesmo titulo em modulo diferente', async () => {
      if (!pb) return
      const rec2 = await pb.collection('regras_negocio').create({
        modulo: testModuloB,
        titulo: testTitulo,
        regra: 'DADO teste modulo B, QUANDO criado, ENTÃO deve ser aceito',
        status: 'Ativa',
      })
      expect(rec2.id).toBeDefined()
      idRegistroModuloB = rec2.id
    })

    describe('Regra CERBERO: simetria estrita de código conta e item vinculado', () => {
      it('verifica que a regra CERBERO v0.0.1620 está registrada e ativa no banco', async () => {
        if (!pb) return
        const regra = await pb
          .collection('regras_negocio')
          .getFirstListItem(
            'modulo = "Plano de Contas" && titulo = "Espelhos do Plano de Contas: simetria estrita de código conta e item vinculado"',
          )
        expect(regra).toBeDefined()
        expect(regra.status).toBe('Ativa')
        expect(regra.origem).toContain('v0.0.1620')
        expect(regra.regra).toContain(
          'O código da conta deve ser igual ao código do item vinculado',
        )
        expect(regra.regra).toContain('allow_code_mismatch')
      })
    })
  },
)
