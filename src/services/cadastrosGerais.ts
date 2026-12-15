import pb from '@/lib/pocketbase/client'
import type {
  CadastroGeralItem,
  CadastroGeralCreateInput,
  CadastroGeralUpdateInput,
  TipoOpcaoCadastro,
} from '@/types/cadastrosGerais'

export async function fetchCadastrosGerais(
  tipo?: TipoOpcaoCadastro,
  onlyActive = false,
): Promise<CadastroGeralItem[]> {
  const options: { sort: string; requestKey: null; filter?: string } = {
    sort: 'nome',
    requestKey: null,
  }
  const filters: string[] = []
  if (tipo) {
    filters.push(`tipo = "${tipo}"`)
  }
  if (onlyActive) {
    filters.push('ativo = true')
  }
  if (filters.length > 0) {
    options.filter = filters.join(' && ')
  }
  return await pb.collection('cadastros').getFullList<CadastroGeralItem>(options)
}

/**
 * Retorna os canais de venda ativos da coleção cadastros, ordenados por nome ('pt-BR').
 */
export async function fetchCanaisVendaAtivos(): Promise<CadastroGeralItem[]> {
  const list = await fetchCadastrosGerais('canal', true)
  return list.sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'))
}

export async function createCadastroGeral(
  data: CadastroGeralCreateInput,
): Promise<CadastroGeralItem> {
  return await pb.collection('cadastros').create<CadastroGeralItem>({
    ...data,
    ativo: data.ativo ?? true,
  })
}

export async function updateCadastroGeral(
  id: string,
  data: CadastroGeralUpdateInput,
): Promise<CadastroGeralItem> {
  return await pb.collection('cadastros').update<CadastroGeralItem>(id, data)
}
