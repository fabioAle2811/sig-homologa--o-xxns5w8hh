// ARQUIVO NEUTRALIZADO — 06/12/2026.
//
// Rota de diagnóstico que existiu para descobrir por que
// `produto.get('venda_canais')` não devolvia objetos no JSVM. Resposta:
// o campo chega como ARRAY DE BYTES UTF-8 ([91,123,34,...] = `[{"canal_id"...]),
// não como lista de objetos. Decodificar com String.fromCharCode + JSON.parse.
//
// O reparo que ela orientou foi feito (38 vigências criadas) e está registrado
// na memória. A rota fica sem handler até o próximo deploy que a apague.
