migrate(
  (app) => {
    const skuId = 'o8bf935hbxxbpm6'
    const naturezaInsumoId = 'w8vcn6775xk5in4'

    try {
      const skuRec = app.findRecordById('skus', skuId)
      if (skuRec) {
        const currentNatureza = skuRec.getString
          ? skuRec.getString('natureza')
          : String(skuRec.get('natureza') || '').trim()
        if (currentNatureza !== naturezaInsumoId) {
          skuRec.set('natureza', naturezaInsumoId)
          app.save(skuRec)
          console.log('[0221] SKU ' + skuId + ' atualizado com natureza ' + naturezaInsumoId)
        } else {
          console.log('[0221] SKU ' + skuId + ' já possui a natureza correta.')
        }
      }
    } catch (err) {
      console.log('[0221] Erro ao atualizar SKU ' + skuId + ':', err)
    }
  },
  (app) => {
    const skuId = 'o8bf935hbxxbpm6'
    try {
      const skuRec = app.findRecordById('skus', skuId)
      if (skuRec) {
        skuRec.set('natureza', '')
        app.save(skuRec)
      }
    } catch (_) {}
  },
)
