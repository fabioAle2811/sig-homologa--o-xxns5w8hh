/// <reference path="../pb_data/types.d.ts" />

// 1733000040_import_parametros_reposicao_spazio.js
//
// CARGA INICIAL dos parâmetros de reposição da filial SPAZIO SANTO DISCO
// (id alx0niqww620p6p), tirada da planilha CheckListSSD25, aba 13.12.26 — valores que a
// aba busca na aba Contagem (decisão do dono, 14/12/2026). Cobertura 7 dias, tolerância 0,12.
// Casamento conferido em 14/12/2026: a Spazio usa numeração antiga no hortifruti (ex.:
// 3012514 é Rúcula na planilha e Espinafre no SIG), então o item foi casado PELO NOME com o
// insumo ativo (314), pelo código só quando o nome confere (1) e Revenda como produto (5).
// Ficaram de fora 22 itens de Produção e 6 sem cadastro ativo: Erva Doce, Molho Alla
// Bolognese, Molho Ao Sugo, Molho Matriciana, Saco Delivery 2ª Cozinha, Scarola Contadino.
// Colunas: [código SIG, tipo, Mínimo, Dia, Econômica, Medida da planilha, grupo de compra
// (fornecedor da Spazio na ComprasN; "Santo Disco" = pedido de transferência)].
// Banco vazio / item ausente: não grava e não falha. Idempotente. Down: inativa a carga.

migrate(
  (app) => {
    const FILIAL = 'alx0niqww620p6p'
    const ORIGEM = 'CheckListSSD25 aba 13.12.26 (carga 14/12/2026)'
    const DADOS = [
      [3012501, 'sku', 4.0, 0.642857, 4.0, 'Kg', 'Frexco'],
      [3013901, 'sku', 4.0, 2.571429, 12.0, 'Kg', 'Açougue'],
      [3014501, 'sku', 4.0, 0.428571, 10.0, 'Kg', 'PMG'],
      [4031101, 'sku', 2.0, 0.714286, 5.0, 'Kg', 'Atacadistas'],
      [3011401, 'sku', 3.2, 0.185714, 1.0, 'Kg', 'C-Trade'],
      [3011402, 'sku', 0.45, 0.0, 0.0, 'Kg', 'Di Salerno'],
      [4031102, 'sku', 2.0, 0.571429, 3.0, 'Unid', 'Atacadistas'],
      [3012502, 'sku', 0.07, 0.008571, 0.06, 'Kg', 'Hortifruti'],
      [3012503, 'sku', 0.34, 0.0, 0.17, 'Kg', 'Hortifruti'],
      [3012504, 'sku', 0.34, 0.0, 0.17, 'Kg', 'Hortifruti'],
      [3012505, 'sku', 0.8, 0.214286, 1.0, 'Kg', 'Frexco'],
      [3014502, 'sku', 0.5, 0.014286, 0.5, 'Kg', 'Mercado Livre'],
      [3012506, 'sku', 0.3, 0.028571, 0.14, 'Kg', 'Frexco'],
      [3011403, 'sku', 0.4, 0.010667, 0.98, 'Kg', 'Di Salerno'],
      [3014801, 'sku', 10.0, 1.142857, 30.0, 'Kg', 'Cotação'],
      [3011404, 'sku', 19.0, 0.414286, 72.0, 'Kg', 'Tours'],
      [3011405, 'sku', 8.0, 0.857143, 5.0, 'Kg', 'PMG'],
      [3011406, 'sku', 6.0, 0.285714, 15.0, 'Kg', 'Di Salerno'],
      [3011407, 'sku', 2.0, 0.071429, 2.0, 'Kg', 'Comercial Zanatta'],
      [3011901, 'sku', 12.0, 0.571429, 4.0, 'Kg', 'Seara'],
      [3012507, 'sku', 4.0, 1.714286, 1.0, 'Kg', 'Frexco'],
      [3011104, 'sku', 1.5, 0.142857, 1.0, 'Kg', 'Aurora'],
      [3011105, 'sku', 7.0, 0.5, 1.0, 'Kg', 'PMG'],
      [3011106, 'sku', 1.0, 0.022222, 1.0, 'Kg', 'Atacadistas'],
      [3012508, 'sku', 1.0, 0.214286, 1.0, 'Kg', 'Frexco'],
      [3011408, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Própria'],
      [3014202, 'sku', 0.45, 0.09, 1.0, 'Kg', 'Atacadistas'],
      [3012801, 'sku', 1.0, 0.047619, 1.0, 'Unid', 'Atacadistas'],
      [3012802, 'sku', 1.0, 0.047619, 1.0, 'Unid', 'Atacadistas'],
      [3012803, 'sku', 1.0, 0.047619, 1.0, 'Unid', 'Atacadistas'],
      [3013102, 'sku', 3.0, 0.25, 1.0, 'Kg', 'Almeida Prado'],
      [3013101, 'sku', 2.0, 0.571429, 2.0, 'Kg', 'Almeida Prado'],
      [3013103, 'sku', 3.0, 0.714286, 6.0, 'Unid', 'Almeida Prado'],
      [3014204, 'sku', 0.1, 0.0, 1.0, 'Kg', 'Atacadistas'],
      [4010311, 'sku', 1.0, 0.214286, 5.0, 'Kg', 'Cotação'],
      [3014205, 'sku', 0.09, 0.0, 0.08, 'Kg', 'Atacadistas'],
      [3011701, 'sku', 300.0, 21.428571, 1000.0, 'Pct', 'Sr Caixa'],
      [3011702, 'sku', 30.0, 4.166667, 1.0, 'Unid', 'Santo Disco'],
      [3011902, 'sku', 1.5, 0.357143, 1.0, 'Kg', 'Santo Disco'],
      [3011903, 'sku', 2.0, 0.142857, 0.5, 'Kg', 'Santo Disco'],
      [3011904, 'sku', 5.0, 0.571429, 3.0, 'Kg', 'Ceratti'],
      [3011905, 'sku', 1.0, 0.1, 0.5, 'Kg', 'Santo Disco'],
      [3014802, 'sku', 0.3, 0.011429, 1.0, 'Kg', 'Mercado Livre'],
      [3011409, 'sku', 0.5, 0.0, 1.0, 'Kg', 'PMG'],
      [3013104, 'sku', 6.0, 1.2, 6.0, 'Kg', 'Santo Disco'],
      [3012509, 'sku', 8.0, 1.714286, 18.0, 'Kg', 'Frexco'],
      [3012510, 'sku', 2.0, 0.571429, 3.0, 'Kg', 'Frexco'],
      [3012511, 'sku', 0.06, 0.017143, 0.06, 'Kg', 'Hortifruti'],
      [3012512, 'sku', 1.0, 0.5, 2.0, 'Kg', 'Frexco'],
      [3011410, 'sku', 8.0, 0.571429, 15.0, 'Kg', 'Kispel'],
      [3014207, 'sku', 4.0, 0.0, 6.0, 'Kg', 'Cotação'],
      [4031103, 'sku', 0.25, 0.042857, 0.45, 'Kg', 'Atacadistas'],
      [3013902, 'sku', 3.0, 0.428571, 3.0, 'Kg', 'Açougue'],
      [3013903, 'sku', 3.0, 0.071429, 2.0, 'Kg', 'Açougue'],
      [3014503, 'sku', 0.01, 0.0, 0.0, 'Kg', 'Atacadistas'],
      [3013105, 'sku', 1.5, 0.142857, 1.5, 'Kg', 'Cotação'],
      [3011411, 'sku', 1.0, 0.028571, 0.2, 'Kg', 'Cotação'],
      [3013106, 'sku', 0.5, 0.071429, 0.5, 'Kg', 'Santo Disco'],
      [3013107, 'sku', 0.7, 0.128571, 1.0, 'Kg', 'Santo Disco'],
      [4031104, 'sku', 2.0, 0.142857, 5.0, 'Kg', 'Atacadistas'],
      [4031105, 'sku', 9.0, 1.0, 24.0, 'Unid', 'Atacadistas'],
      [4030460, 'sku', 1.0, 0.033333, 0.1, 'Unid', 'Atacadistas'],
      [3011703, 'sku', 80.0, 17.142857, 100.0, 'Unid', 'Pinheiro'],
      [3011704, 'sku', 110.0, 12.857143, 100.0, 'Unid', 'Pinheiro'],
      [3011705, 'sku', 80.0, 17.142857, 100.0, 'Unid', 'Pinheiro'],
      [3011706, 'sku', 80.0, 17.142857, 100.0, 'Unid', 'Pinheiro'],
      [3011707, 'sku', 80.0, 17.142857, 100.0, 'Unid', 'Pinheiro'],
      [3011708, 'sku', 200.0, 25.714286, 250.0, 'Pct', 'Santo Disco'],
      [3014504, 'sku', 0.05, 0.004444, 0.2, 'Kg', 'Mil Folhas'],
      [3011107, 'sku', 5.0, 0.214286, 1.01, 'Kg', 'BRF'],
      [3012513, 'sku', 0.17, 0.024286, 0.17, 'Kg', 'Atacadistas'],
      [4031106, 'sku', 3.0, 1.25, 1.0, 'Unid', 'Atacadistas'],
      [4031107, 'sku', 2.0, 0.285714, 5.0, 'Unid', 'Atacadistas'],
      [3012804, 'sku', 3.0, 1.428571, 50.0, 'Unid', 'Mercado Livre'],
      [3014807, 'sku', 3.0, 0.571429, 5.0, 'Kg', 'PMG'],
      [3014808, 'sku', 5.0, 0.25, 1.0, 'Kg', 'iFood Shop'],
      [3014810, 'sku', 3.0, 0.714286, 3.0, 'Kg', 'Atacadistas'],
      [3013904, 'sku', 5.0, 2.571429, 10.0, 'Kg', 'Açougue'],
      [3012806, 'sku', 1.0, 0.285714, 4.0, 'Unid', 'Atacadistas'],
      [4010312, 'sku', 1.0, 1.0, 1.0, 'Unid', 'Atacadistas'],
      [3013905, 'sku', 10.0, 4.0, 20.0, 'Kg', 'Seara'],
      [3014811, 'sku', 1.0, 0.357143, 5.0, 'Kg', 'PMG'],
      [3013108, 'sku', 1.5, 0.428571, 3.0, 'Kg', 'PMG'],
      [3013109, 'sku', 0.3, 0.04, 0.5, 'Kg', 'Santo Disco'],
      [3011709, 'sku', 400.0, 60.0, 1000.0, 'Unid', 'Santo Disco'],
      [4030463, 'sku', 4.0, 1.142857, 10.0, 'Unid', 'Atacadistas'],
      [3011907, 'sku', 0.6, 0.083333, 0.3, 'Kg', 'Santo Disco'],
      [3011908, 'sku', 0.4, 0.055556, 0.2, 'Kg', 'Santo Disco'],
      [3011711, 'produto', 0.0, 0.0, 0.0, 'Unid', 'Atacadistas'],
      [3011412, 'sku', 2.37, 0.112857, 9.48, 'Kg', 'Cotação'],
      [3013110, 'sku', 4.0, 1.285714, 12.0, 'Kg', 'Cotação'],
      [3012807, 'sku', 9.0, 1.428571, 20.0, 'Pct', 'Eccopec'],
      [3014208, 'sku', 0.4, 0.0, 1.0, 'Kg', 'PMG'],
      [3011909, 'sku', 1.5, 0.142857, 1.0, 'Kg', 'Santo Disco'],
      [3014507, 'sku', 0.01, 0.0, 0.04, 'Unid', 'Atacadistas'],
      [4031110, 'sku', 0.1, 0.014286, 0.2, 'Kg', 'Atacadistas'],
      [4031111, 'sku', 1.0, 0.022222, 1.0, 'Unid', 'Atacadistas'],
      [3012518, 'sku', 0.2, 0.071429, 0.06, 'Kg', 'Frexco'],
      [3012519, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Hortifruti'],
      [3012520, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Hortifruti'],
      [3013111, 'sku', 2.0, 0.428571, 5.0, 'Kg', 'Roni'],
      [3013112, 'sku', 1.75, 0.1, 0.35, 'Kg', 'PMG'],
      [3013401, 'sku', 5.0, 1.714286, 5.0, 'Kg', 'Maccheroni'],
      [3014508, 'sku', 0.05, 0.005714, 0.2, 'Kg', 'Mil Folhas'],
      [3011910, 'sku', 1.0, 0.055556, 1.0, 'Kg', 'Santo Disco'],
      [3011413, 'sku', 0.5, 0.0, 1.0, 'Kg', 'PMG'],
      [3013113, 'sku', 50.0, 6.428571, 40.0, 'Kg', 'Roni'],
      [4031113, 'sku', 1.0, 0.128571, 5.0, 'Kg', 'Gimba Atacadista'],
      [4031114, 'sku', 1.0, 0.2, 5.0, 'Kg', 'Gimba Atacadista'],
      [3013402, 'sku', 3.0, 1.714286, 5.0, 'Kg', 'Maccheroni'],
      [3014509, 'sku', 0.01, 0.0, 1.0, 'Unid', 'Atacadistas'],
      [3014812, 'sku', 4.5, 2.0, 1.0, 'Kg', 'Atacadistas'],
      [3014510, 'sku', 0.3, 0.017143, 0.5, 'Kg', 'PMG'],
      [3013906, 'sku', 1.5, 0.985714, 2.7, 'Kg', 'Atacadistas'],
      [3011414, 'sku', 5.4, 0.2, 5.0, 'Kg', 'Villas'],
      [3011911, 'sku', 0.5, 0.071429, 0.5, 'Kg', 'Santo Disco'],
      [3014813, 'sku', 0.6, 0.15, 1.95, 'Kg', 'Atacadistas'],
      [4030466, 'sku', 7.5, 0.015, 3.0, 'Kg', 'Atacadistas'],
      [4030467, 'sku', 1.0, 0.2, 1.0, 'Unid', 'Atacadistas'],
      [3012521, 'sku', 0.25, 0.021429, 0.1, 'Kg', 'Reis Cogumelos'],
      [3013114, 'sku', 10.0, 0.9375, 2.0, 'Kg', 'La Sereníssima'],
      [4031115, 'sku', 1.0, 0.142857, 6.0, 'Unid', 'Atacadistas'],
      [4031116, 'sku', 1.0, 0.133333, 1.0, 'Unid', 'Atacadistas'],
      [3011912, 'sku', 1.0, 0.142857, 0.5, 'Kg', 'Santo Disco'],
      [3011913, 'sku', 2.0, 0.114286, 1.0, 'Kg', 'Santo Disco'],
      [4031117, 'sku', 0.4, 0.06, 3.0, 'Kg', 'Mercado Livre'],
      [4031118, 'sku', 4.0, 0.571429, 16.0, 'Unid', 'Atacadistas'],
      [4031119, 'sku', 2.0, 0.071429, 10.0, 'Unid', 'Cotação'],
      [3014511, 'sku', 0.05, 0.004286, 0.5, 'Kg', 'Frexco'],
      [3014512, 'sku', 0.1, 0.004286, 0.5, 'Kg', 'Mil Folhas'],
      [3012522, 'sku', 0.3, 0.085714, 0.35, 'Kg', 'Frexco'],
      [3012523, 'sku', 0.3, 0.085714, 0.35, 'Kg', 'Frexco'],
      [3011111, 'sku', 3.0, 0.2, 1.0, 'Kg', 'Atacadistas'],
      [3011714, 'sku', 30.0, 0.714286, 28.0, 'Unid', 'Pinheiro'],
      [3011715, 'sku', 30.0, 10.285714, 120.0, 'Unid', 'Pinheiro'],
      [3011716, 'sku', 50.0, 5.0, 120.0, 'Unid', 'Pinheiro'],
      [3011717, 'sku', 30.0, 6.0, 120.0, 'Unid', 'Pinheiro'],
      [3011718, 'sku', 50.0, 11.428571, 1.0, 'Unid', 'Pinheiro'],
      [3011914, 'sku', 7.0, 0.714286, 3.5, 'Kg', 'Santo Disco'],
      [3011915, 'sku', 0.6, 0.1, 0.5, 'Kg', 'Santo Disco'],
      [3013115, 'sku', 4.0, 0.785714, 2.2, 'Kg', 'Roni'],
      [3013116, 'sku', 1.0, 0.1, 1.0, 'Kg', 'Santo Disco'],
      [3013117, 'sku', 1.0, 0.3, 0.5, 'Kg', 'Roni'],
      [3011722, 'sku', 120.0, 7.142857, 500.0, 'Unid', 'BVCop'],
      [3012524, 'sku', 0.15, 0.02, 0.14, 'Kg', 'Hortifruti'],
      [4031120, 'sku', 1.0, 0.071429, 5.0, 'Kg', 'Atacadistas'],
      [4031121, 'sku', 1.0, 0.142857, 5.0, 'Kg', 'Pinheiro'],
      [4031122, 'sku', 1.0, 0.071429, 2.0, 'Kg', 'Atacadistas'],
      [3011725, 'sku', 500.0, 21.428571, 2000.0, 'Unid', 'Papeltec'],
      [4031123, 'sku', 8.0, 1.428571, 22.0, 'Unid', 'Pinheiro'],
      [4031124, 'sku', 15.0, 1.428571, 30.0, 'Unid', 'Atacadistas'],
      [4031125, 'sku', 10.0, 1.0, 30.0, 'Unid', 'Atacadistas'],
      [3014513, 'sku', 4.0, 0.357143, 10.0, 'Kg', 'PMG'],
      [3012525, 'sku', 0.07, 0.057143, 0.35, 'Kg', 'Frexco'],
      [3011729, 'sku', 150.0, 4.0, 5000.0, 'Unid', 'Plastini'],
      [3014814, 'sku', 5.0, 0.857143, 10.0, 'Kg', 'Le 5'],
      [3012526, 'sku', 5.0, 0.0, 0.0, 'Kg', 'Reis Cogumelos'],
      [3012527, 'sku', 1.0, 0.0, 0.0, 'Kg', 'Reis Cogumelos'],
      [3011415, 'sku', 0.5, 0.042857, 1.0, 'Kg', 'PMG'],
      [3013403, 'sku', 5.0, 0.714286, 10.0, 'Kg', 'Casa Flora'],
      [3013404, 'sku', 2.0, 1.014286, 5.0, 'Kg', 'Casa Flora'],
      [3012528, 'sku', 3.0, 0.571429, 5.0, 'Kg', 'Atacadistas'],
      [3012529, 'sku', 0.18, 0.035714, 0.18, 'Kg', 'Frexco'],
      [3012530, 'sku', 2.0, 0.214286, 3.0, 'Kg', 'Atacadistas'],
      [3011416, 'sku', 30.0, 10.714286, 30.0, 'Unid', 'Le 5'],
      [3011417, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Própria'],
      [4030469, 'sku', 20.0, 3.0, 200.0, 'Unid', 'Mercado Livre'],
      [3012531, 'sku', 0.7, 0.057143, 0.3, 'Kg', 'Frexco'],
      [3011418, 'sku', 1.0, 0.014286, 4.5, 'Kg', 'PMG'],
      [3014815, 'sku', 0.75, 0.107143, 0.75, 'Kg', 'PMG'],
      [3011101, 'sku', 0.8, 0.2, 1.0, 'Kg', 'Atacadistas'],
      [3010501, 'sku', 0.6, 0.04, 1.0, 'Kg', 'Ambev'],
      [4030451, 'sku', 30.0, 2.857143, 400.0, 'Unid', 'PMG'],
      [4030452, 'sku', 30.0, 0.714286, 200.0, 'Unid', 'PMG'],
      [3003401, 'sku', 60.0, 2.319149, 12.0, 'Unid', 'Ambev'],
      [3003402, 'sku', 60.0, 2.074468, 12.0, 'Unid', 'Ambev'],
      [3010801, 'sku', 12.0, 1.0, 12.0, 'Unid', 'Ambev'],
      [3010809, 'sku', 12.0, 1.0, 12.0, 'Unid', 'Ambev'],
      [3004301, 'sku', 3.0, 0.066667, 6.0, 'Unid', 'Wine'],
      [3004302, 'sku', 3.0, 0.066667, 6.0, 'Unid', 'Wine'],
      [3010502, 'sku', 2.0, 0.125, 5.0, 'Kg', 'Wine'],
      [3004303, 'sku', 6.0, 0.244681, 6.0, 'Unid', 'Wine'],
      [3004304, 'sku', 4.0, 0.166667, 6.0, 'Unid', 'Casa Flora'],
      [3004305, 'sku', 4.0, 0.166667, 6.0, 'Unid', 'Casa Flora'],
      [3014201, 'sku', 0.2, 0.021429, 1.0, 'Kg', 'Mercado Livre'],
      [3011103, 'sku', 1.0, 0.083333, 1.0, 'Kg', 'De Marchi'],
      [4030454, 'sku', 1.5, 0.107143, 5.0, 'Kg', 'Casa Flora'],
      [3004306, 'sku', 4.0, 0.166667, 6.0, 'Unid', 'Casa Flora'],
      [3012101, 'sku', 0.42, 0.05, 1.0, 'Kg', "Roberta's Cream"],
      [3004001, 'sku', 6.0, 0.031915, 24.0, 'Unid', 'Ambev'],
      [3004002, 'sku', 6.0, 0.308511, 12.0, 'Unid', 'Ambev'],
      [3004308, 'sku', 4.0, 0.3, 1.0, 'Unid', 'Ambev'],
      [3004309, 'sku', 2.0, 0.066667, 6.0, 'Unid', 'Ambev'],
      [4030455, 'sku', 9.0, 0.714286, 30.0, 'Unid', 'Mercado Livre'],
      [3014203, 'sku', 6.0, 0.8, 12.0, 'Unid', 'Atacadistas'],
      [3004004, 'sku', 6.0, 0.12766, 24.0, 'Unid', 'Ambev'],
      [3004005, 'sku', 12.0, 0.425532, 12.0, 'Unid', 'Ambev'],
      [3010802, 'sku', 1.0, 0.025, 2.0, 'Kg', 'Cotação'],
      [3012102, 'sku', 0.4, 0.043478, 1.0, 'Kg', "Roberta's Cream"],
      [3010503, 'sku', 0.3, 0.008333, 1.0, 'Kg', 'PMG'],
      [4030456, 'sku', 200.0, 7.142857, 500.0, 'Unid', 'Cotação'],
      [4030457, 'sku', 150.0, 4.285714, 500.0, 'Unid', 'Cotação'],
      [3004310, 'sku', 3.0, 0.066667, 6.0, 'Unid', 'Wine'],
      [3004311, 'sku', 2.0, 0.066667, 6.0, 'Unid', 'Wine'],
      [3004312, 'sku', 4.0, 0.3, 1.0, 'Unid', 'Ambev'],
      [3004313, 'sku', 4.0, 0.2, 6.0, 'Unid', 'Ambev'],
      [3004314, 'sku', 3.0, 0.066667, 6.0, 'Unid', 'Ambev'],
      [4030458, 'sku', 30.0, 1.428571, 194.0, 'Unid', 'PMG'],
      [3004342, 'sku', 3.0, 0.133333, 6.0, 'Unid', ''],
      [3004315, 'sku', 3.0, 0.133333, 6.0, 'Unid', 'Wine'],
      [3004316, 'sku', 0.0, 0.0, 0.0, 'Unid', 'Casa Flora'],
      [3012103, 'sku', 0.42, 0.043478, 1.0, 'Kg', "Roberta's Cream"],
      [3014206, 'sku', 0.08, 0.01, 0.1, 'Kg', 'Santo Disco'],
      [3014210, 'sku', 0.5, 0.0, 1.0, 'Kg', 'Atacadistas'],
      [3003405, 'produto', 12.0, 1.117021, 6.0, 'Unid', 'Santo Disco'],
      [3003406, 'produto', 36.0, 3.0, 12.0, 'Unid', 'Santo Disco'],
      [3003404, 'produto', 6.0, 0.5, 8.0, 'Unid', 'Santo Disco'],
      [3003407, 'produto', 24.0, 1.265957, 12.0, 'Unid', 'Santo Disco'],
      [3004006, 'sku', 6.0, 0.074468, 6.0, 'Unid', 'Mercado Livre'],
      [3004007, 'sku', 6.0, 0.021277, 6.0, 'Unid', 'Mercado Livre'],
      [3004008, 'sku', 3.0, 0.010638, 6.0, 'Unid', 'Mercado Livre'],
      [3004009, 'sku', 4.0, 0.010638, 6.0, 'Unid', 'Mercado Livre'],
      [3004026, 'sku', 4.0, 0.010638, 6.0, 'Unid', ''],
      [4030705, 'sku', 10.0, 0.0, 12.0, 'Unid', 'Cotação'],
      [4030701, 'sku', 72.0, 0.0, 12.0, 'Unid', 'Cotação'],
      [4030702, 'sku', 0.0, 0.0, 24.0, 'Unid', 'Cotação'],
      [3004317, 'sku', 3.0, 0.133333, 6.0, 'Unid', 'Casa Flora'],
      [3004318, 'sku', 3.0, 0.266667, 6.0, 'Unid', 'Casa Flora'],
      [3004010, 'sku', 9.0, 0.276596, 12.0, 'Unid', 'Coca-Cola'],
      [3004011, 'sku', 6.0, 0.021277, 12.0, 'Unid', 'Mercado Livre'],
      [3004012, 'sku', 4.0, 0.06383, 12.0, 'Unid', 'Mercado Livre'],
      [3004319, 'sku', 3.0, 0.266667, 1.0, 'Unid', 'Ambev'],
      [3004013, 'sku', 6.0, 0.159574, 6.0, 'Unid', 'Coca-Cola'],
      [3003408, 'sku', 6.0, 0.223404, 12.0, 'Unid', 'Coca-Cola'],
      [3003409, 'sku', 4.0, 0.12766, 6.0, 'Unid', 'Coca-Cola'],
      [3011108, 'sku', 1.0, 0.083333, 1.0, 'Kg', 'De Marchi'],
      [3012104, 'sku', 0.15, 0.033333, 1.0, 'Kg', "Roberta's Cream"],
      [3010504, 'sku', 0.5, 0.1, 1.0, 'Kg', 'Ambev'],
      [3012114, 'sku', 0.4, 0.043478, 1.0, 'Kg', "Roberta's Cream"],
      [3003410, 'sku', 18.0, 0.457447, 6.0, 'Unid', 'Ambev'],
      [3003411, 'sku', 18.0, 0.882979, 12.0, 'Unid', 'Ambev'],
      [3003412, 'sku', 18.0, 0.074468, 6.0, 'Unid', 'Ambev'],
      [3003413, 'sku', 18.0, 0.180851, 6.0, 'Unid', 'Ambev'],
      [4030462, 'sku', 18.0, 1.0, 100.0, 'Pct', 'Guadalupe'],
      [3003414, 'sku', 18.0, 0.489362, 12.0, 'Unid', 'Ambev'],
      [3003415, 'sku', 18.0, 0.638298, 12.0, 'Unid', 'Ambev'],
      [3004014, 'sku', 12.0, 0.223404, 6.0, 'Unid', 'Atacadistas'],
      [3004015, 'sku', 12.0, 0.340426, 24.0, 'Unid', 'Atacadistas'],
      [3004016, 'sku', 18.0, 0.925532, 12.0, 'Unid', 'Adega'],
      [3010811, 'sku', 0.05, 0.007143, 0.05, 'Kg', 'Frexco'],
      [4031108, 'sku', 1.0, 0.04, 1.0, 'Unid', 'Atacadistas'],
      [3003416, 'sku', 12.0, 0.148936, 12.0, 'Unid', 'PMG'],
      [3010505, 'sku', 0.3, 0.008333, 1.0, 'Kg', 'Cotação'],
      [3010506, 'sku', 0.3, 0.008333, 1.0, 'Kg', 'Cotação'],
      [3010507, 'sku', 0.3, 0.008333, 1.0, 'Kg', 'Cotação'],
      [3010508, 'sku', 0.5, 0.01, 1.0, 'Kg', 'Cotação'],
      [4030464, 'sku', 1200.0, 21.428571, 4000.0, 'Unid', 'Scuderia'],
      [3010509, 'sku', 0.3, 0.01, 1.0, 'Kg', 'Cotação'],
      [3010522, 'sku', 0.3, 0.016667, 1.0, 'Kg', 'Cotação'],
      [3012105, 'sku', 0.6, 0.083333, 1.0, 'Kg', "Roberta's Cream"],
      [3011712, 'sku', 1000.0, 30.0, 10000.0, 'Unid', 'Sr Caixa'],
      [3011713, 'sku', 1000.0, 0.3, 20.0, 'Unid', 'Santo Disco'],
      [3004320, 'sku', 3.0, 0.4, 6.0, 'Unid', 'Casa Flora'],
      [3004321, 'sku', 3.0, 0.4, 6.0, 'Unid', 'Casa Flora'],
      [3010810, 'sku', 8.0, 2.5, 10.0, 'Kg', 'Frexco'],
      [3004322, 'sku', 3.0, 0.133333, 6.0, 'Unid', 'Wine'],
      [3004323, 'sku', 3.0, 0.133333, 6.0, 'Unid', 'Wine'],
      [3012516, 'sku', 2.0, 0.5, 1.0, 'Kg', 'Frexco'],
      [3012517, 'sku', 0.5, 0.1, 0.5, 'Kg', 'Frexco'],
      [3004324, 'sku', 3.0, 0.133333, 6.0, 'Unid', 'Casa Flora'],
      [3004017, 'sku', 9.0, 0.074468, 24.0, 'Unid', 'Ambev'],
      [3011109, 'sku', 2.0, 0.2, 1.0, 'Kg', 'De Marchi'],
      [3010804, 'sku', 0.3, 0.021429, 1.0, 'Kg', 'Mercado Livre'],
      [3014209, 'sku', 0.1, 0.033333, 1.0, 'Kg', 'Atacadistas'],
      [3011110, 'sku', 1.5, 0.166667, 1.0, 'Kg', 'De Marchi'],
      [3004018, 'sku', 6.0, 0.074468, 12.0, 'Unid', 'Ambev'],
      [3004019, 'sku', 36.0, 1.170213, 12.0, 'Unid', 'Ambev'],
      [3004325, 'sku', 4.0, 0.266667, 6.0, 'Unid', 'Mercado Livre'],
      [3004020, 'sku', 12.0, 0.148936, 20.0, 'Unid', 'Casa Flora'],
      [3011719, 'sku', 5.0, 0.142857, 10.0, 'Unid', 'Atacadistas'],
      [4030711, 'sku', 72.0, 0.1, 6.0, 'Unid', ''],
      [3004326, 'sku', 4.0, 0.266667, 1.0, 'Unid', 'Ambev'],
      [3010805, 'sku', 4.0, 0.2, 4.0, 'Unid', 'Ambev'],
      [3010806, 'sku', 4.0, 0.2, 4.0, 'Unid', 'Ambev'],
      [3011720, 'sku', 150.0, 0.0, 300.0, 'Unid', 'BVCop'],
      [3011721, 'sku', 150.0, 0.0, 300.0, 'Unid', 'BVCop'],
      [3011723, 'sku', 150.0, 0.0, 300.0, 'Unid', 'BVCop'],
      [3010514, 'sku', 0.3, 0.0, 1.0, 'Kg', 'PMG'],
      [3010515, 'sku', 0.6, 0.05, 1.0, 'Kg', 'PMG'],
      [3011726, 'sku', 80.0, 7.5, 1.0, 'Unid', 'Santo Disco'],
      [3011727, 'sku', 50.0, 2.0, 1.0, 'Unid', 'Santo Disco'],
      [3011728, 'sku', 100.0, 1.428571, 125.0, 'Unid', 'Santo Disco'],
      [4030468, 'sku', 200.0, 12.857143, 2000.0, 'Unid', 'PMG'],
      [3010516, 'sku', 0.6, 0.014286, 1.0, 'Kg', 'Ambev'],
      [3010517, 'sku', 0.68, 0.1, 1.0, 'Kg', 'PMG'],
      [3004327, 'sku', 2.0, 0.0, 6.0, 'Unid', 'Wine'],
      [3010807, 'sku', 12.0, 0.333333, 6.0, 'Unid', 'Coca-Cola'],
      [3010518, 'sku', 0.6, 0.014286, 1.0, 'Kg', 'PMG'],
      [3010519, 'sku', 0.98, 0.142857, 1.0, 'Kg', 'Ambev'],
      [3010808, 'sku', 12.0, 0.333333, 12.0, 'Unid', 'Ambev'],
      [3004024, 'sku', 12.0, 0.340426, 24.0, 'Unid', 'Ambev'],
      [3004025, 'sku', 12.0, 0.340426, 24.0, 'Unid', 'Ambev'],
      [3010520, 'sku', 0.5, 0.011111, 1.0, 'Kg', 'PMG'],
      [3004021, 'sku', 12.0, 0.287234, 24.0, 'Unid', 'Ambev'],
      [3004027, 'sku', 6.0, 0.287234, 24.0, 'Unid', 'Ambev'],
      [3012106, 'sku', 0.42, 0.066667, 1.0, 'Kg', "Roberta's Cream"],
      [3003601, 'sku', 18.0, 0.148936, 24.0, 'Unid', 'Atacadão'],
      [4030704, 'sku', 12.0, 0.0, 6.0, 'Unid', 'Cotação'],
      [4030703, 'sku', 24.0, 0.0, 12.0, 'Unid', 'Cotação'],
      [4030706, 'sku', 12.0, 0.0, 6.0, 'Unid', 'Cotação'],
      [4030707, 'sku', 24.0, 0.0, 12.0, 'Unid', 'Cotação'],
      [4030708, 'sku', 18.0, 0.0, 6.0, 'Unid', 'Cotação'],
      [4030709, 'sku', 18.0, 0.0, 6.0, 'Unid', 'Cotação'],
      [4030710, 'sku', 12.0, 0.0, 6.0, 'Unid', 'Cotação'],
      [3004339, 'sku', 3.0, 0.142857, 6.0, 'Unid', 'Casa Flora'],
      [3004340, 'sku', 3.0, 0.142857, 6.0, 'Unid', 'Casa Flora'],
      [3010512, 'sku', 3.0, 0.333333, 1.0, 'Kg', 'Santo Disco'],
      [3004341, 'sku', 3.0, 0.142857, 6.0, 'Unid', 'Cotação'],
      [3010513, 'sku', 4.5, 0.25, 6.0, 'Kg', 'Cotação'],
      [3010521, 'sku', 0.91, 0.142857, 6.0, 'Kg', 'Ambev'],
    ]
    try {
      app.findRecordById('filiais', FILIAL)
    } catch (_) {
      console.log('[1733000040] filial Spazio ausente: nada a importar')
      return
    }
    let col = null
    try {
      col = app.findCollectionByNameOrId('parametros_reposicao')
    } catch (_) {
      return
    }
    let criados = 0
    let existentes = 0
    let semItem = 0
    for (let i = 0; i < DADOS.length; i++) {
      const d = DADOS[i]
      const tipo = d[1]
      let item = null
      try {
        item = app.findFirstRecordByFilter(
          tipo === 'produto' ? 'produtos' : 'skus',
          'codigo = {:c} && ativo = true',
          { c: d[0] },
        )
      } catch (_) {
        item = null
      }
      if (!item) {
        semItem++
        continue
      }
      const campo = tipo === 'produto' ? 'item_produto' : 'item_sku'
      try {
        app.findFirstRecordByFilter('parametros_reposicao', campo + ' = {:i} && filial = {:f}', {
          i: item.id,
          f: FILIAL,
        })
        existentes++
        continue
      } catch (_) {}
      const r = new Record(col)
      r.set('item_tipo', tipo)
      r.set(campo, item.id)
      r.set('filial', FILIAL)
      r.set('estoque_minimo', d[2])
      r.set('consumo_dia', d[3])
      r.set('lote_economico', d[4])
      r.set('dias_cobertura', 7)
      r.set('tolerancia_lote', 0.12)
      r.set('grupo_compra', d[6])
      r.set('ativo', !!(d[2] || d[3] || d[4]))
      r.set('origem', ORIGEM)
      r.set('observacao', d[5] ? 'Medida na planilha: ' + d[5] : '')
      app.save(r)
      criados++
    }
    console.log(
      '[1733000040] Spazio: criados=' +
        criados +
        ' ja_existiam=' +
        existentes +
        ' item_nao_encontrado=' +
        semItem,
    )
  },
  (app) => {
    try {
      const l = app.findRecordsByFilter('parametros_reposicao', 'origem = {:o}', '', 0, 0, {
        o: 'CheckListSSD25 aba 13.12.26 (carga 14/12/2026)',
      })
      for (let i = 0; i < l.length; i++) {
        l[i].set('ativo', false)
        app.save(l[i])
      }
    } catch (_) {}
  },
)
