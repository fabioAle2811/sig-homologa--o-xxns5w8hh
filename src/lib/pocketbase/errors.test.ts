import { describe, it, expect } from 'vitest'
import { getErrorMessage, extractFieldErrors, type FieldErrors } from './errors'
import { getFriendlyErrorMessage, FIELD_LABELS_PT_BR } from './error-labels'

describe('pocketbase errors exports', () => {
  it('getErrorMessage is a function', () => {
    expect(typeof getErrorMessage).toBe('function')
  })

  it('extractFieldErrors is a function', () => {
    expect(typeof extractFieldErrors).toBe('function')
  })

  it('getFriendlyErrorMessage is a function (structural protection)', () => {
    expect(typeof getFriendlyErrorMessage).toBe('function')
  })

  it('preserves FieldErrors type contract and behavior', () => {
    const emptyErrors: FieldErrors = extractFieldErrors(null)
    expect(emptyErrors).toEqual({})
    expect(getErrorMessage(new Error('Falha no login'))).toBe('Falha no login')
  })

  it('getFriendlyErrorMessage handles email unique errors and field errors', () => {
    const fakeError = {
      response: {
        data: {
          filial: { message: 'Value must be one of "Santo Disco", "Spazio", "BSide"' },
        },
      },
    }
    expect(getFriendlyErrorMessage(fakeError)).toBe(
      'Erro no campo Filial: Value must be one of "Santo Disco", "Spazio", "BSide"',
    )

    const emailError = {
      response: {
        data: {
          email: { message: 'The value must be unique' },
        },
      },
    }
    expect(getFriendlyErrorMessage(emailError)).toBe(
      'Este e-mail já está em uso por outro usuário.',
    )
  })

  it('handles field-label mapping for filiais fields', () => {
    const ieError = {
      response: {
        data: {
          inscricao_estadual: { message: 'Formato inválido' },
        },
      },
    }
    expect(getFriendlyErrorMessage(ieError)).toBe(
      'Erro no campo Inscrição Estadual: Formato inválido',
    )

    const regimeError = {
      response: {
        data: {
          regime_tributario: { message: 'Valor inválido' },
        },
      },
    }
    expect(getFriendlyErrorMessage(regimeError)).toBe(
      'Erro no campo Regime Tributário: Valor inválido',
    )
  })

  it('covers PT-BR labels for all required fields in FIELD_LABELS_PT_BR', () => {
    const requiredKeys = [
      'filial',
      'email',
      'password',
      'passwordConfirm',
      'oldPassword',
      'name',
      'role',
      'cnpj',
      'inscricao_estadual',
      'regime_tributario',
      'tipo',
      'natureza',
      'data',
      'valor',
      'favorecido',
      'conta',
    ]

    for (const key of requiredKeys) {
      expect(FIELD_LABELS_PT_BR).toHaveProperty(key)
      expect(typeof FIELD_LABELS_PT_BR[key]).toBe('string')
      expect(FIELD_LABELS_PT_BR[key].length).toBeGreaterThan(0)
    }

    // Testa junção de múltiplos campos com labels PT-BR
    const multiFieldError = {
      response: {
        data: {
          name: { message: 'cannot be blank' },
          cnpj: { message: 'invalid format' },
          conta: { message: 'not found' },
        },
      },
    }
    const msg = getFriendlyErrorMessage(multiFieldError)
    expect(msg).toContain('Erro no campo Nome: cannot be blank')
    expect(msg).toContain('Erro no campo CNPJ: invalid format')
    expect(msg).toContain('Erro no campo Conta: not found')
    expect(msg).toContain('; ')
  })

  it('falls back to response.message, message, or custom fallback', () => {
    expect(getFriendlyErrorMessage(null, 'Fallback customizado')).toBe('Fallback customizado')
    expect(getFriendlyErrorMessage(null)).toBe('Ocorreu um erro inesperado.')

    const errWithRespMsg = { response: { message: 'Erro da API remota' } }
    expect(getFriendlyErrorMessage(errWithRespMsg)).toBe('Erro da API remota')

    const errWithMsg = new Error('Erro genérico de validação customizado')
    expect(getFriendlyErrorMessage(errWithMsg)).toBe('Erro genérico de validação customizado')

    const networkErr = new Error('Failed to fetch')
    expect(getFriendlyErrorMessage(networkErr)).toBe(
      'Não foi possível concluir a operação. Verifique os dados e tente novamente.',
    )
  })
})
