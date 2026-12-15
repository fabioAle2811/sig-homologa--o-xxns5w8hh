/// <reference path="../pb_data/types.d.ts" />
// Migração 0188 — CRM Bloco 1: campos de cliente na coleção fornecedores.
// Base multi-perfil (isCliente/isFornecedor/isFuncionario) já existe; adiciona
// o que falta para o ingest dos clientes do Mogo (rel 82):
//   telefone (chave de dedupe 1:1, normalizada 5511...) · nome_norm (índice,
//   dedupe secundário) · revisar (match ambíguo → fila humana) · origem_crm
//   (rastreabilidade: mogo-rel82 | manual | f360-herdado)
// Campos de texto livre existentes (contato/contato2) NÃO são tocados.
//
// v2 (2026-10-08): o save da coleção revalida TODOS os índices existentes e o
// UNIQUE idx_fornecedores_cnpj_unique explode na base real (CNPJs duplicados
// herdados do F360). Workaround: no up(), remover o índice UNIQUE problemático
// antes do save e restaurá-lo no final via SQL raw (try/catch — se a base tem
// duplicatas reais, o índice volta a falhar e fica registrado; dedupe de CNPJ
// é trabalho separado, não desta migração).
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')

    // 1) tira o índice UNIQUE de CNPJ da coleção (revalidação do save explode)
    let idxCnpj = null
    col.indexes = (col.indexes || []).filter((i) => {
      if (i.indexOf('idx_fornecedores_cnpj_unique') !== -1) {
        idxCnpj = i
        return false
      }
      return true
    })

    // 2) campos novos
    if (!col.fields.getByName('telefone')) {
      col.fields.add(new Field({ type: 'text', name: 'telefone', max: 20, presentable: false }))
    }
    if (!col.fields.getByName('nome_norm')) {
      col.fields.add(new Field({ type: 'text', name: 'nome_norm', max: 200 }))
    }
    if (!col.fields.getByName('revisar')) {
      col.fields.add(new Field({ type: 'bool', name: 'revisar' }))
    }
    if (!col.fields.getByName('origem_crm')) {
      col.fields.add(new Field({ type: 'text', name: 'origem_crm', max: 40 }))
    }

    // 3) índices de dedupe (não-UNIQUE de propósito)
    col.indexes = col.indexes || []
    const idxTel = 'idx_fornecedores_telefone'
    if (!col.indexes.some((i) => i.indexOf(idxTel) !== -1)) {
      col.indexes.push('CREATE INDEX ' + idxTel + ' ON fornecedores (telefone)')
    }
    const idxNorm = 'idx_fornecedores_nome_norm'
    if (!col.indexes.some((i) => i.indexOf(idxNorm) !== -1)) {
      col.indexes.push('CREATE INDEX ' + idxNorm + ' ON fornecedores (nome_norm)')
    }

    app.save(col)

    // 4) restaura o índice UNIQUE do CNPJ via SQL raw (fora da validação do save)
    if (idxCnpj) {
      try {
        app
          .db()
          .newQuery(
            'CREATE UNIQUE INDEX IF NOT EXISTS idx_fornecedores_cnpj_unique ON fornecedores (cnpj)',
          )
          .execute()
      } catch (err) {
        // base tem CNPJs duplicados reais — índice fica de fora; dedupe de CNPJ
        // é trabalho separado. Loga pra não passar batido.
        console.log('0188: idx_fornecedores_cnpj_unique NAO restaurado: ' + String(err))
      }
    }
  },
  (app) => {
    const col = app.findCollectionByNameOrId('fornecedores')
    const drop = (name) => {
      const f = col.fields.getByName(name)
      if (f) col.fields.remove(f)
    }
    drop('telefone')
    drop('nome_norm')
    drop('revisar')
    drop('origem_crm')
    col.indexes = (col.indexes || []).filter(
      (i) =>
        i.indexOf('idx_fornecedores_telefone') === -1 &&
        i.indexOf('idx_fornecedores_nome_norm') === -1,
    )
    app.save(col)
  },
)
