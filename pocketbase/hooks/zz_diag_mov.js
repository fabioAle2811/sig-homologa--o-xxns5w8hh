// Rota de diagnostico temporaria — GET /backend/v1/diag/mov
// Isola por que a agregacao devolve zero. REMOVER depois da prova.
// Rota de diagnostico desativada em 17/11/2026 (a prova concluiu:
// limit=0 devolve zero registros e o filtro nao aceita IN).
// Mantida inerte para nao reescrever o arquivo no proximo ciclo.
if (false) {
  routerAdd('GET', '/backend/v1/diag/mov', (e) => {
    return e.json(410, { erro: 'rota desativada' })
  })
}
