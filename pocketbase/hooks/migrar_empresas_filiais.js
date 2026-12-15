/// <reference path="../pb_data/types.d.ts" />

routerAdd(
  'POST',
  '/backend/v1/migrar-empresas-filiais',
  (e) => {
    try {
      function normalizarCnpj(val) {
        if (!val) return ''
        return String(val).replace(/\D/g, '').trim()
      }

      function normalizarTipo(tipoEmpresa) {
        if (!tipoEmpresa) return 'Misto'
        const t = String(tipoEmpresa).trim().toLowerCase()
        if (t === 'pizzaria') return 'Pizzaria'
        if (t === 'restaurante') return 'Restaurante'
        if (t === 'bar') return 'Bar'
        return 'Misto'
      }

      let criados = 0
      let ignorados = 0
      let ja_existentes = 0

      const empresas = e.app.findAllRecords('empresas')

      // Obter filiais existentes para checagem em memória rápida
      const filiaisExistentes = e.app.findAllRecords('filiais')
      const filiaisCnpjSet = new Set()
      for (let i = 0; i < filiaisExistentes.length; i++) {
        const c = normalizarCnpj(filiaisExistentes[i].get('cnpj'))
        if (c) {
          filiaisCnpjSet.add(c)
        }
      }

      const filiaisCollection = e.app.findCollectionByNameOrId('filiais')

      for (let i = 0; i < empresas.length; i++) {
        const emp = empresas[i]
        const rawCnpj = emp.get('cnpj')
        const cnpjLimpo = normalizarCnpj(rawCnpj)

        if (!cnpjLimpo) {
          ignorados++
          continue
        }

        if (filiaisCnpjSet.has(cnpjLimpo)) {
          ja_existentes++
          continue
        }

        // Criar registro na coleção filiais
        const novaFilial = new Record(filiaisCollection)
        novaFilial.set('nome', emp.get('nome') || 'Filial sem nome')
        novaFilial.set('razao_social', emp.get('razao_social') || '')
        novaFilial.set('cnpj', rawCnpj || '')
        novaFilial.set('tipo', normalizarTipo(emp.get('tipo')))
        novaFilial.set('status', 'Ativa')
        novaFilial.set('ativa', true)

        if (emp.get('endereco_logradouro'))
          novaFilial.set('endereco_logradouro', emp.get('endereco_logradouro'))
        if (emp.get('endereco_numero'))
          novaFilial.set('endereco_numero', emp.get('endereco_numero'))
        if (emp.get('endereco_bairro'))
          novaFilial.set('endereco_bairro', emp.get('endereco_bairro'))
        if (emp.get('endereco_cidade'))
          novaFilial.set('endereco_cidade', emp.get('endereco_cidade'))
        if (emp.get('endereco_uf')) novaFilial.set('endereco_uf', emp.get('endereco_uf'))
        if (emp.get('endereco_cep')) novaFilial.set('endereco_cep', emp.get('endereco_cep'))
        if (emp.get('telefone')) novaFilial.set('telefone', emp.get('telefone'))
        if (emp.get('email')) novaFilial.set('email', emp.get('email'))
        if (emp.get('cor_identificacao'))
          novaFilial.set('cor_identificacao', emp.get('cor_identificacao'))

        e.app.save(novaFilial)
        filiaisCnpjSet.add(cnpjLimpo)
        criados++
      }

      const mensagem = `Migração concluída com sucesso: ${criados} filiais criadas, ${ja_existentes} já existentes e ${ignorados} ignoradas por falta de CNPJ.`

      return e.json(200, {
        success: true,
        message: mensagem,
        criados: criados,
        ja_existentes: ja_existentes,
        ignorados: ignorados,
      })
    } catch (err) {
      return e.json(500, {
        success: false,
        message:
          'Ocorreu um erro ao processar a migração das empresas para filiais. Tente novamente mais tarde.',
      })
    }
  },
  $apis.requireAuth(),
)
