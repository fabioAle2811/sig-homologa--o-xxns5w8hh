import { describe, expect, it } from 'vitest'
import {
  BANCOS_BRASIL,
  buscarBancoPorCodigo,
  buscarBancosPorTermo,
  normalizarTextoBanco,
} from './bancos-brasil'

describe('normalizarTextoBanco', () => {
  it('remove acentos e normaliza maiusculas/espacos', () => {
    expect(normalizarTextoBanco('  Itaú   Unibanco ')).toBe('itau unibanco')
    expect(normalizarTextoBanco('Caixa Econômica Federal')).toBe('caixa economica federal')
    expect(normalizarTextoBanco('')).toBe('')
  })
})

describe('buscarBancoPorCodigo', () => {
  it('resolve os bancos usados pelo dono', () => {
    expect(buscarBancoPorCodigo('237')?.nome).toBe('Bradesco')
    expect(buscarBancoPorCodigo('001')?.nome).toBe('Banco do Brasil')
    expect(buscarBancoPorCodigo('1')?.nome).toBe('Banco do Brasil')
    expect(buscarBancoPorCodigo('341')?.nome).toBe('Itaú Unibanco')
    expect(buscarBancoPorCodigo('748')?.nome).toBe('Sicredi')
    expect(buscarBancoPorCodigo('260')?.nome).toBe('Nu Pagamentos (Nubank)')
    expect(buscarBancoPorCodigo('336')?.nome).toBe('Banco C6')
    expect(buscarBancoPorCodigo('208')?.nome).toBe('BTG Pactual')
    expect(buscarBancoPorCodigo('380')?.nome).toBe('PicPay')
    expect(buscarBancoPorCodigo('403')?.nome).toBe('Cora')
    expect(buscarBancoPorCodigo('461')?.nome).toBe('Asaas')
    expect(buscarBancoPorCodigo('077')?.nome).toBe('Banco Inter')
  })

  it('tolera zeros a esquerda e nao-digitos', () => {
    expect(buscarBancoPorCodigo(' 077 ')).toBe(buscarBancoPorCodigo('77'))
    expect(buscarBancoPorCodigo('abc')).toBeNull()
    expect(buscarBancoPorCodigo('')).toBeNull()
  })

  it('retorna null para codigo inexistente (campo banco fica livre)', () => {
    expect(buscarBancoPorCodigo('999')).toBeNull()
    expect(buscarBancoPorCodigo('123')).toBeNull()
  })

  it('nao tem codigos duplicados na lista', () => {
    const codigos = BANCOS_BRASIL.map((b) => b.codigo.replace(/^0+/, ''))
    expect(new Set(codigos).size).toBe(codigos.length)
  })
})

describe('buscarBancosPorTermo', () => {
  it('busca por nome com prefixo primeiro', () => {
    const res = buscarBancosPorTermo('brad')
    expect(res[0]?.nome).toBe('Bradesco')
    expect(res.some((b) => b.codigo === '036')).toBe(true)
  })

  it('busca por nome no meio ("nu" acha Nubank)', () => {
    const res = buscarBancosPorTermo('nubank')
    expect(res.some((b) => b.codigo === '260')).toBe(true)
  })

  it('busca por codigo digitado ("341" acha Itau)', () => {
    const res = buscarBancosPorTermo('341')
    expect(res[0]?.codigo).toBe('341')
  })

  it('retorna vazio para termo vazio e respeita o limite', () => {
    expect(buscarBancosPorTermo('')).toEqual([])
    expect(buscarBancosPorTermo('a', 3)).toHaveLength(3)
  })
})
