// ROTA: POST /backend/v1/regua-c/limpar-liquidados
//
// ============================ REVOGADA ============================
// REMOVIDA EM 13/12/2026 (v0.0.2588) — a rota NÃO EXISTE MAIS.
//
// A rota foi criada em 08/11 para destravar a re-consolidação de 5 dias que o
// guard bloqueava (Régua C: desconto de funcionário virou par 1:1). Cumpriu o
// papel e deveria ter sido removida em seguida.
//
// O QUE ELA CAUSOU (medido em 13/12/2026):
//   Em 10/12, entre 02:44 e 02:50, uma chamada tratou 376 lançamentos:
//     225 ifood-regua- · 97 vendas-granular- · 54 dre-vendas-
//   Ela zerava `conciliado`, `liquidado` e `editado` de ATIVOS e INATIVOS.
//   - `conciliado` e `liquidado` carregam PROVA (vínculo bancário, data/valor
//     da liquidação) — zerar destrói. 6 conciliações ficaram órfãs
//     (movimentos_extrato.conciliado_com aponta para lançamento desconciliado).
//   - `editado` é só sinalizador, mas zerá-lo LIBERA o consolidador a mexer no
//     dia; o consolidador então inativava a versão anterior — que voltava com
//     `editado=true`. A limpeza era inútil exatamente onde importava.
//
// POR QUE NÃO VOLTA: o fim dela (destravar dia para reconsolidar) foi
// substituído no próprio consolidador (13/12): ele agora faz UPSERT por chave
// de negócio e preserva o dia por REGISTRO, não em bloco. Não existe mais dia
// bloqueado a destravar.
//
// SE ALGUÉM PRECISAR DA ROTA NOVAMENTE: não recrie esta. Ela trata três campos
// com significados diferentes como se fossem um só — e dois deles são prova de
// operação, não bandeira.
// ===================================================================
