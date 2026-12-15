import pb from '@/lib/pocketbase/client'
import type { CadastroGeralItem, TipoOpcaoCadastro } from '@/types/cadastrosGerais'

/**
 * Consulta a coleção 'cadastros' filtrada pelo tipo especificado e ativo = true,
 * ordenada alfabeticamente por nome.
 *
 * @param tipo - Categoria da opção: 'tipo_operacao' | 'modalidade' | 'bandeira' | 'canal'
 * @returns Lista de opções ativas ordenadas por nome
 */
export async function listCadastrosByTipo(tipo: TipoOpcaoCadastro): Promise<CadastroGeralItem[]> {
  return await pb.collection('cadastros').getFullList<CadastroGeralItem>({
    filter: `tipo = "${tipo}" && ativo = true`,
    sort: 'nome',
    requestKey: null,
  })
}
