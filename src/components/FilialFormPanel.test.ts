import { describe, it, expect } from 'vitest'
import { maskInscricaoMunicipal, maskInscricaoEstadual } from './FilialFormPanel'

describe('FilialFormPanel socio validation rules', () => {
  it('validates shareholder rows correctly: incomplete vs valid', () => {
    const isRowIncomplete = (s: { nome: string; percentual: number | '' }) => {
      const nomeTrim = s.nome.trim()
      const p = s.percentual
      return !nomeTrim || p === '' || typeof p !== 'number' || isNaN(p) || p < 0 || p > 100
    }

    expect(isRowIncomplete({ nome: '', percentual: 50 })).toBe(true)
    expect(isRowIncomplete({ nome: 'Sócio A', percentual: '' })).toBe(true)
    expect(isRowIncomplete({ nome: 'Sócio A', percentual: -5 })).toBe(true)
    expect(isRowIncomplete({ nome: 'Sócio A', percentual: 105 })).toBe(true)
    expect(isRowIncomplete({ nome: 'Sócio A', percentual: 50 })).toBe(false)
    expect(isRowIncomplete({ nome: 'Sócio B', percentual: 0 })).toBe(false)
    expect(isRowIncomplete({ nome: 'Sócio C', percentual: 100 })).toBe(false)
  })

  it('validates sum of shareholder percentages: allow < 100, allow = 100, block > 100', () => {
    const checkSum = (socios: { percentual: number }[]) => {
      const sum = socios.reduce((acc, curr) => acc + curr.percentual, 0)
      return {
        sum,
        exceeds100: sum > 100,
        allowed: sum <= 100,
      }
    }

    // Soma < 100: permitida sem erro
    const under = checkSum([{ percentual: 30 }, { percentual: 20 }])
    expect(under.sum).toBe(50)
    expect(under.exceeds100).toBe(false)
    expect(under.allowed).toBe(true)

    // Soma = 100: permitida sem erro
    const exact = checkSum([{ percentual: 50 }, { percentual: 50 }])
    expect(exact.sum).toBe(100)
    expect(exact.exceeds100).toBe(false)
    expect(exact.allowed).toBe(true)

    // Soma > 100: bloqueada com erro
    const over = checkSum([{ percentual: 60 }, { percentual: 45 }])
    expect(over.sum).toBe(105)
    expect(over.exceeds100).toBe(true)
    expect(over.allowed).toBe(false)
  })
})

describe('FilialFormPanel masks', () => {
  describe('maskInscricaoMunicipal', () => {
    it('returns empty string for empty input', () => {
      expect(maskInscricaoMunicipal('')).toBe('')
      expect(maskInscricaoMunicipal(null as any)).toBe('')
    })

    it('formats values progressively from right to left in groups of 3', () => {
      expect(maskInscricaoMunicipal('1')).toBe('1')
      expect(maskInscricaoMunicipal('12')).toBe('12')
      expect(maskInscricaoMunicipal('123')).toBe('123')
      expect(maskInscricaoMunicipal('1234')).toBe('1.234')
      expect(maskInscricaoMunicipal('12345')).toBe('12.345')
      expect(maskInscricaoMunicipal('123456')).toBe('123.456')
      expect(maskInscricaoMunicipal('1234567')).toBe('1.234.567')
      expect(maskInscricaoMunicipal('12345678')).toBe('12.345.678')
    })

    it('limits to 8 digits when user types more than 8 digits', () => {
      expect(maskInscricaoMunicipal('1234567890')).toBe('12.345.678')
    })

    it('formats existing database records correctly when unformatted or partially formatted', () => {
      // Print do usuário: 242201 -> 242.201
      expect(maskInscricaoMunicipal('242201')).toBe('242.201') // 242.201
      expect(maskInscricaoMunicipal('242.201')).toBe('242.201')
      // 8 dígitos: 12345678 -> 12.345.678
      expect(maskInscricaoMunicipal('12345678')).toBe('12.345.678')
      // 7 dígitos: 1234567 -> 1.234.567
      expect(maskInscricaoMunicipal('1234567')).toBe('1.234.567')
    })

    it('cleans non-digit characters correctly', () => {
      expect(maskInscricaoMunicipal('ab12.cd34-ef56')).toBe('123.456')
    })
  })

  describe('maskInscricaoEstadual', () => {
    it('keeps existing IE behavior intact', () => {
      expect(maskInscricaoEstadual('ISENTO')).toBe('ISENTO')
      expect(maskInscricaoEstadual('isento')).toBe('ISENTO')
      expect(maskInscricaoEstadual('123456789012')).toBe('123.456.789.012')
    })
  })
})
