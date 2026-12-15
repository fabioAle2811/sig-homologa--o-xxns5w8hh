/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    const BOLETO_ID = '797ewvjuesp3hcc'
    const SANTANDER_SPAZIO_ID = 'nya2hw1uukd86m2'

    // 1. Localizar o registro "Boleto" em formas_pgto
    let formaBoleto = null
    try {
      formaBoleto = app.findRecordById('formas_pgto', BOLETO_ID)
    } catch (_) {
      try {
        formaBoleto = app.findFirstRecordByData('formas_pgto', 'nome', 'Boleto')
      } catch (e) {
        console.error('[0113_add_santander_spazio_to_boleto] Registro Boleto nao encontrado:', e)
        return
      }
    }

    if (!formaBoleto) {
      console.error('[0113_add_santander_spazio_to_boleto] Registro Boleto nao encontrado.')
      return
    }

    // 2. Extrair contas_compativeis atuais preservando os IDs existentes
    let currentContas = []
    try {
      const raw = formaBoleto.get('contas_compativeis')
      if (Array.isArray(raw)) {
        currentContas = raw
      } else if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            currentContas = parsed
          } else {
            currentContas = [raw]
          }
        } catch (_) {
          currentContas = [raw]
        }
      }
    } catch (_) {
      currentContas = []
    }

    // 3. Adicionar nya2hw1uukd86m2 de forma idempotente se ainda não estiver presente
    if (!currentContas.includes(SANTANDER_SPAZIO_ID)) {
      const updatedContas = [...currentContas, SANTANDER_SPAZIO_ID]
      formaBoleto.set('contas_compativeis', updatedContas)
      app.save(formaBoleto)
      console.log(
        '[0113_add_santander_spazio_to_boleto] Conta Santander Spazio adicionada com sucesso. Total contas_compativeis: ' +
          updatedContas.length,
      )
    } else {
      console.log(
        '[0113_add_santander_spazio_to_boleto] Conta Santander Spazio ja estava presente. Nenhuma alteracao necessaria.',
      )
    }
  },
  (app) => {
    const BOLETO_ID = '797ewvjuesp3hcc'
    const SANTANDER_SPAZIO_ID = 'nya2hw1uukd86m2'

    try {
      let formaBoleto = null
      try {
        formaBoleto = app.findRecordById('formas_pgto', BOLETO_ID)
      } catch (_) {
        formaBoleto = app.findFirstRecordByData('formas_pgto', 'nome', 'Boleto')
      }

      if (!formaBoleto) return

      let currentContas = []
      const raw = formaBoleto.get('contas_compativeis')
      if (Array.isArray(raw)) {
        currentContas = raw
      } else if (typeof raw === 'string' && raw.trim()) {
        try {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) currentContas = parsed
        } catch (_) {}
      }

      const revertedContas = currentContas.filter((id) => id !== SANTANDER_SPAZIO_ID)
      formaBoleto.set('contas_compativeis', revertedContas)
      app.save(formaBoleto)
    } catch (_) {}
  },
)
