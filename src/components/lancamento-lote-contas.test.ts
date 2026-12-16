import { describe, expect, it } from 'vitest'
import { opcoesContasLancaveis, type ContaPlanoRegistro } from './lancamento-lote/utilitarios'

// Critério único de conta lançável (modal de lote + filtro de Item de Lançamentos).
const plano: ContaPlanoRegistro[] = [
  { id: 'n2', nome: 'Despesas', codigo: 30, conta_pai: '', ativo: true },
  { id: 'n3', nome: 'Insumos', codigo: 301, conta_pai: 'n2', ativo: true },
  {
    id: 'n4a',
    nome: 'Hortelã',
    codigo: 3014816,
    conta_pai: 'n3',
    ativo: true,
    habilita_lancamentos: true,
  },
  {
    id: 'n4b',
    nome: 'Pizza Margherita',
    codigo: 3020001,
    conta_pai: 'n3',
    ativo: true,
    habilita_lancamentos: false,
  },
  { id: 'n3folha', nome: 'Móveis e Utensílios', codigo: 302, conta_pai: 'n2', ativo: true },
  { id: 'n3pai_inativo', nome: 'Antigos', codigo: 303, conta_pai: 'n2', ativo: true },
  { id: 'n4inativa', nome: 'Velha', codigo: 3030001, conta_pai: 'n3pai_inativo', ativo: false },
  { id: 'inativa', nome: 'Desativada', codigo: 304, conta_pai: 'n2', ativo: false },
]

describe('opcoesContasLancaveis', () => {
  const opcoes = opcoesContasLancaveis(plano)
  const ids = opcoes.map((o) => o.value)

  it('oferece folhas ativas, inclusive N3 sem filhos ativos', () => {
    expect(ids).toContain('n4a')
    expect(ids).toContain('n3folha')
    expect(ids).toContain('n3pai_inativo') // só tem filho inativo: é folha
  })

  it('recusa totalizadoras, inativas e habilita_lancamentos=false', () => {
    expect(ids).not.toContain('n2')
    expect(ids).not.toContain('n3')
    expect(ids).not.toContain('inativa')
    expect(ids).not.toContain('n4inativa')
    expect(ids).not.toContain('n4b')
  })

  it('mostra caminho completo e código como selo, ordenado pelo caminho', () => {
    const hortela = opcoes.find((o) => o.value === 'n4a')
    expect(hortela?.sublabel).toBe('Despesas > Insumos > Hortelã')
    expect(hortela?.badge).toBe('3014816')
    expect(hortela?.searchText).toBe('3014816 Hortelã')
    expect(opcoes.map((o) => o.sublabel)).toEqual([
      'Despesas > Antigos',
      'Despesas > Insumos > Hortelã',
      'Despesas > Móveis e Utensílios',
    ])
  })
})
