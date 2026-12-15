import { describe, it, expect } from 'vitest'
import * as errorsModule from '@/services/errors'

describe('chain-import structural verification', () => {
  it('errors module exports getFriendlyErrorMessage as a function', () => {
    expect(typeof errorsModule.getFriendlyErrorMessage).toBe('function')
  })

  it('imports Cadastros page module without throwing', async () => {
    const cadastrosModule = await import('@/pages/Cadastros')
    expect(cadastrosModule).toBeDefined()
  })

  it('imports Usuarios page module without throwing', async () => {
    const usuariosModule = await import('@/pages/Usuarios')
    expect(usuariosModule).toBeDefined()
  })

  it('imports Lancamentos page module without throwing', async () => {
    const lancamentosModule = await import('@/pages/Lancamentos')
    expect(lancamentosModule).toBeDefined()
  })

  it('imports PlanoContas page module without throwing', async () => {
    const planoContasModule = await import('@/pages/PlanoContas')
    expect(planoContasModule).toBeDefined()
    expect(planoContasModule.default).toBeDefined()
  })

  it('imports Conciliacao page module without throwing', async () => {
    const conciliacaoModule = await import('@/pages/Conciliacao')
    expect(conciliacaoModule).toBeDefined()
    expect(conciliacaoModule.default).toBeDefined()
  })
})
