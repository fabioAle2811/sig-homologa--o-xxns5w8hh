import pb from '@/lib/pocketbase/client'
import type { Grupo, GrupoWithCount } from '@/types/inventory'

export async function fetchGrupos(): Promise<Grupo[]> {
  return await pb.collection('mogo_tabela').getFullList<Grupo>({
    sort: 'cod_grupo',
    requestKey: null,
  })
}

/**
 * Grupos exclusivos para insumos (CMV - INSUMOS REAL: nível 3, conta_pai 3010000, códigos 3010500 a 3014800)
 */
export async function fetchGruposInsumos(): Promise<Grupo[]> {
  try {
    // Códigos dos 4 grupos de suprimentos sob DESPESAS FIXAS (4000000)
    // 4010310 (Funcionários), 4030450 (Expediente), 4030700 (Utilidades), 4031100 (Limpeza)
    const filterExpr =
      '(nivel = 3 && (conta_pai_codigo = 3010000 || conta_pai_nome ~ "CMV - INSUMOS") && codigo >= 3010500 && codigo <= 3014800) || ' +
      'codigo = 4010310 || codigo = 4030450 || codigo = 4030700 || codigo = 4031100'

    const planoItens = await pb.collection('plano_contas_itens').getFullList<{
      id: string
      codigo: number
      nome: string
      nivel: number
      conta_pai_codigo: number
      chave_contabil?: number
      chave_nome?: string
    }>({
      filter: filterExpr,
      sort: 'codigo',
      requestKey: null,
    })

    if (planoItens.length > 0) {
      // Mapear para formato Grupo, tratando tanto CMV quanto os 4 grupos de suprimentos
      return planoItens.map((p) => {
        const isSuprimento = p.codigo >= 4000000
        const codChave = isSuprimento ? 4000 : 3000
        const chaveNome = isSuprimento ? 'DESPESAS FIXAS' : 'CUSTOS VARIAVEIS'

        // Nome amigável para exibição: se for suprimentos do plano de contas, podemos mapear ou manter
        // No mogo_tabela estes códigos são: MPP FUNCIONÁRIOS, MPP EXPEDIENTE, MPP UTILIDADES, MPP LIMPEZA
        let grupoNome = p.nome
        if (p.codigo === 4010310) grupoNome = 'MPP FUNCIONÁRIOS'
        else if (p.codigo === 4030450) grupoNome = 'MPP EXPEDIENTE'
        else if (p.codigo === 4030700) grupoNome = 'MPP UTILIDADES'
        else if (p.codigo === 4031100) grupoNome = 'MPP LIMPEZA'

        let itensAte = p.codigo + 299
        if (p.codigo === 3014800) itensAte = 3999999
        else if (p.codigo === 4010310) itensAte = 4030449
        else if (p.codigo === 4030450) itensAte = 4030699
        else if (p.codigo === 4030700) itensAte = 4031099
        else if (p.codigo === 4031100) itensAte = 4031499

        return {
          id: p.id,
          grupo: grupoNome,
          nome: grupoNome,
          cod_grupo: p.codigo,
          cod_chave: codChave,
          chave: chaveNome,
          itens_de: p.codigo + 1,
          itens_ate: itensAte,
          limite_itens: itensAte - p.codigo,
          ativo: true,
        } as unknown as Grupo
      })
    }
  } catch (err) {
    console.warn(
      'Erro ao carregar grupos de insumos do plano de contas, tentando mogo_tabela:',
      err,
    )
  }

  // Fallback para mogo_tabela filtrado por CMV + 4 grupos de suprimentos
  return await pb.collection('mogo_tabela').getFullList<Grupo>({
    filter:
      '(cod_grupo >= 3010500 && cod_grupo <= 3014800) || ' +
      'cod_grupo = 4010310 || cod_grupo = 4030450 || cod_grupo = 4030700 || cod_grupo = 4031100',
    sort: 'cod_grupo',
    requestKey: null,
  })
}

export async function fetchGruposWithCounts(): Promise<GrupoWithCount[]> {
  const [grupos, allSkus] = await Promise.all([
    fetchGrupos(),
    pb.collection('skus').getFullList<{ cod_grupo: number }>({
      fields: 'cod_grupo',
      requestKey: null,
    }),
  ])

  // Garantir que os 4 grupos de suprimentos estejam na lista caso mogo_tabela esteja desatualizada ou filtrada
  // (MPP FUNCIONÁRIOS 4010310, MPP EXPEDIENTE 4030450, MPP UTILIDADES 4030700, MPP LIMPEZA 4031100)
  const existingCodGrupos = new Set(grupos.map((g) => Number(g.cod_grupo)))
  const extraGrupos: Grupo[] = []

  const suprimentosMeta = [
    {
      cod_grupo: 4010310,
      grupo: 'MPP FUNCIONÁRIOS',
      itens_de: 4010311,
      itens_ate: 4030449,
      limite: 20139,
    },
    {
      cod_grupo: 4030450,
      grupo: 'MPP EXPEDIENTE',
      itens_de: 4030451,
      itens_ate: 4030699,
      limite: 249,
    },
    {
      cod_grupo: 4030700,
      grupo: 'MPP UTILIDADES',
      itens_de: 4030701,
      itens_ate: 4031099,
      limite: 399,
    },
    {
      cod_grupo: 4031100,
      grupo: 'MPP LIMPEZA',
      itens_de: 4031101,
      itens_ate: 4031499,
      limite: 399,
    },
  ]

  for (const sup of suprimentosMeta) {
    if (!existingCodGrupos.has(sup.cod_grupo)) {
      extraGrupos.push({
        id: `plano-${sup.cod_grupo}`,
        cod_chave: 4000,
        chave: 'DESPESAS FIXAS',
        cod_grupo: sup.cod_grupo,
        grupo: sup.grupo,
        itens_de: sup.itens_de,
        itens_ate: sup.itens_ate,
        limite_itens: sup.limite,
        ativo: true,
      } as unknown as Grupo)
    }
  }

  const combinedGrupos = [...grupos, ...extraGrupos]

  const countsByGroupMap = new Map<number, number>()
  for (const sku of allSkus) {
    countsByGroupMap.set(sku.cod_grupo, (countsByGroupMap.get(sku.cod_grupo) || 0) + 1)
  }

  return combinedGrupos.map((g) => ({
    ...g,
    itemCount: countsByGroupMap.get(g.cod_grupo) || 0,
  }))
}

export async function createGrupo(
  data: Omit<Grupo, 'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'>,
): Promise<Grupo> {
  return await pb.collection('mogo_tabela').create<Grupo>(data)
}

export async function updateGrupo(
  id: string,
  data: Partial<Omit<Grupo, 'id' | 'created' | 'updated' | 'collectionId' | 'collectionName'>>,
): Promise<Grupo> {
  return await pb.collection('mogo_tabela').update<Grupo>(id, data)
}

export async function deleteGrupo(id: string): Promise<boolean> {
  return await pb.collection('mogo_tabela').delete(id)
}
