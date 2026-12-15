// ARQUIVO NEUTRALIZADO — 06/12/2026.
//
// Este hook existiu para PROVAR que o scheduler dispara o cron (método de 08/11,
// `vendas_crons_prova`). A prova foi feita e está nos logs:
//
//   [ipca_prova] tick OK | colecao=130 ultima=202610 var12m=4.63
//                | ibge_http=200 ibge_ultima=202610
//
// Ele rodava a cada minuto. Agora o cron está VAZIO de propósito: apagar o
// arquivo fez o deploy falhar ("file not found on pod") e o pod NÃO reiniciou,
// então o job antigo continuou disparando. Um arquivo sem cronAdd reinicia o
// processo sem registrar nada.
//
// Pode ser apagado no próximo deploy.
