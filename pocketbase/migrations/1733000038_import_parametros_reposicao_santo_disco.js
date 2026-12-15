/// <reference path="../pb_data/types.d.ts" />

// 1733000038_import_parametros_reposicao_santo_disco.js
//
// CARGA INICIAL dos parâmetros de reposição da filial SANTO DISCO (id v14tbr3kz57k5xn),
// tirada da planilha CheckListN, aba 12.12.26 (decisões do dono, 14/12/2026):
//   - a CheckListN é da Santo Disco; bebidas usam a aba principal 12.12.26 (não a B);
//   - código antigo com gêmeo ativo vai para o código ativo (Hortelã 3014816→3010811,
//     Laranja MP 3012515→3010810, Ginger-Brûlée 3012107→3012114);
//   - Revenda (Coca-Cola) entra como produto; os 16 itens de Produção (preparos) ficam fora.
// Colunas: [código, tipo, Mínimo, Dia, Econômica, Medida da planilha, fornecedor na
// planilha, nome do fornecedor no SIG quando casou exato]. Cobertura: 6 dias.
// Fornecedor: só grava a relação quando o nome casa exato no cadastro; o nome da planilha
// fica na observação ("Spazio" na planilha = item que vem por transferência da Spazio).
// Item procurado pelo código entre os ATIVOS; filial por id. Em banco vazio (ou item/filial
// ausente) não grava nada e não falha. Idempotente: não sobrescreve parâmetro existente.
// Down: inativa (ativo = false) os parâmetros criados por esta carga.

migrate(
  (app) => {
    const FILIAL = 'v14tbr3kz57k5xn'
    const ORIGEM = 'CheckListN aba 12.12.26 (carga 14/12/2026)'
    const DADOS = [
      [3011101, 'sku', 0.8, 0.17, 0.6, 'Kg', 'Atacadistas', ''],
      [3012501, 'sku', 4.0, 1.0, 3.0, 'Kg', 'Atacadistas', ''],
      [3014501, 'sku', 2.0, 0.25, 10.0, 'Kg', 'Spazio', ''],
      [4030451, 'sku', 20.0, 5.0, 200.0, 'Unid', 'Spazio', ''],
      [4030452, 'sku', 20.0, 0.0, 200.0, 'Unid', 'Spazio', ''],
      [4031101, 'sku', 2.0, 0.357143, 5.0, 'Kg', 'Atacadistas', ''],
      [3011401, 'sku', 3.2, 0.3, 7.8, 'Kg', 'C-Trade', ''],
      [3011402, 'sku', 1.0, 0.08, 2.0, 'Kg', 'Di Salerno', 'Di Salerno'],
      [4031102, 'sku', 2.0, 0.328571, 3.0, 'Unid', 'Atacadistas', ''],
      [3012502, 'sku', 0.07, 0.01, 0.1, 'Kg', 'Hortifruti', 'Hortifruti'],
      [3012505, 'sku', 0.2, 0.142857, 0.8, 'Kg', 'Frexco', 'Frexco'],
      [3014502, 'sku', 0.5, 0.007143, 0.5, 'Kg', 'Mercado Livre', 'Mercado Livre'],
      [3012506, 'sku', 0.3, 0.075, 0.28, 'Kg', 'Frexco', 'Frexco'],
      [3011403, 'sku', 0.4, 0.028571, 0.98, 'Kg', 'Di Salerno', 'Di Salerno'],
      [3014201, 'sku', 0.2, 0.03, 1.0, 'Kg', 'Mercado Livre', 'Mercado Livre'],
      [3011103, 'sku', 0.5, 0.08, 1.02, 'Kg', 'Spazio', ''],
      [3011404, 'sku', 5.0, 0.714286, 4.75, 'Kg', 'Spazio', ''],
      [3011405, 'sku', 8.0, 1.0, 5.0, 'Kg', 'Spazio', ''],
      [4030454, 'sku', 1.5, 0.2, 6.0, 'Unid', 'Spazio', ''],
      [3011406, 'sku', 6.0, 0.5, 12.0, 'Kg', 'Di Salerno', 'Di Salerno'],
      [3011407, 'sku', 6.0, 0.3, 12.0, 'Kg', 'Comercial Zanatta', ''],
      [3011901, 'sku', 6.0, 1.285714, 6.0, 'Kg', 'Spazio', ''],
      [3012101, 'sku', 0.42, 0.0, 0.0, 'Kg', "Roberta's Cream", ''],
      [3012508, 'sku', 1.0, 0.2, 1.0, 'Kg', 'Frexco', 'Frexco'],
      [3011408, 'sku', 0.1, 0.05, 0.2, 'Kg', 'Spazio', ''],
      [3014202, 'sku', 0.0, 0.0, 0.45, 'Kg', 'Atacadistas', ''],
      [4010313, 'sku', 2.0, 0.030333, 10.0, 'Kg', 'BRF', ''],
      [4030471, 'sku', 5.0, 0.030333, 3.0, 'Unid', 'Kalunga', ''],
      [3012801, 'sku', 1.0, 0.071429, 1.0, 'Unid', 'Atacadistas', ''],
      [3012802, 'sku', 1.0, 0.071429, 1.0, 'Unid', 'Atacadistas', ''],
      [3012803, 'sku', 1.0, 0.071429, 1.0, 'Unid', 'Atacadistas', ''],
      [4030455, 'sku', 9.0, 1.0, 60.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3014203, 'sku', 6.0, 0.333333, 12.0, 'Unid', 'Atacadistas', ''],
      [3013102, 'sku', 3.0, 0.857143, 3.0, 'Kg', 'Spazio', ''],
      [3013101, 'sku', 4.0, 0.571429, 2.0, 'Kg', 'Spazio', ''],
      [3013103, 'sku', 6.0, 0.065, 3.0, 'Unid', 'Spazio', ''],
      [4010311, 'sku', 0.75, 0.2, 5.0, 'Kg', 'Cotação', ''],
      [3014205, 'sku', 0.1, 0.007143, 0.1, 'Kg', 'Atacadistas', ''],
      [3012102, 'sku', 0.42, 0.0, 1.0, 'Kg', "Roberta's Cream", ''],
      [3011701, 'sku', 500.0, 64.285714, 1000.0, 'Unid', 'Sr Caixa', 'Sr Caixa'],
      [3011702, 'sku', 150.0, 4.0, 500.0, 'Unid', 'Sr Caixa', 'Sr Caixa'],
      [3011902, 'sku', 4.0, 0.857143, 25.0, 'Kg', 'Cinque', ''],
      [3011903, 'sku', 9.0, 0.428571, 6.0, 'Kg', 'Aurora', ''],
      [3011904, 'sku', 6.0, 1.714286, 6.0, 'Kg', 'Spazio', ''],
      [3011905, 'sku', 3.0, 0.428571, 10.0, 'Kg', 'Rede Consciente', ''],
      [4030456, 'sku', 70.0, 5.0, 500.0, 'Unid', 'Spazio', ''],
      [4030457, 'sku', 30.0, 6.0, 50.0, 'Unid', 'Spazio', ''],
      [3014802, 'sku', 0.2, 0.1, 1.0, 'Kg', 'Mercado Livre', 'Mercado Livre'],
      [3013104, 'sku', 15.0, 3.857143, 18.0, 'Kg', 'Catupiry', ''],
      [3012509, 'sku', 5.0, 2.285714, 0.0, 'Kg', 'Frexco', 'Frexco'],
      [3012510, 'sku', 3.0, 0.8, 3.0, 'Kg', 'Frexco', 'Frexco'],
      [3011410, 'sku', 4.0, 1.0, 15.0, 'Kg', 'Spazio', ''],
      [3012103, 'sku', 0.42, 0.0, 1.0, 'Kg', "Roberta's Cream", ''],
      [3014206, 'sku', 0.4, 0.02, 1.0, 'Kg', 'Cotação', ''],
      [3014207, 'sku', 2.0, 0.1, 3.0, 'Kg', 'Cotação', ''],
      [4031103, 'sku', 0.25, 0.05, 0.35, 'Kg', 'Atacadistas', ''],
      [3014210, 'sku', 0.15, 0.04, 1.0, 'Kg', 'Atacadistas', ''],
      [4030459, 'sku', 100.0, 28.571429, 300.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [4030705, 'sku', 10.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [4030701, 'sku', 24.0, 0.0, 6.0, 'Unid', '', ''],
      [4030701, 'sku', 24.0, 0.0, 6.0, 'Unid', '', ''],
      [4010314, 'sku', 2.0, 0.030333, 10.0, 'Kg', 'BRF', ''],
      [4010315, 'sku', 2.0, 0.030333, 10.0, 'Kg', 'BRF', ''],
      [3013105, 'sku', 4.5, 0.3, 1.5, 'Kg', 'Cotação', ''],
      [3013106, 'sku', 0.5, 0.085714, 0.5, 'Kg', 'Atacadistas', ''],
      [3013107, 'sku', 4.0, 0.314286, 18.7, 'Kg', 'Galpão Cuccina', ''],
      [4031104, 'sku', 2.0, 0.142857, 5.0, 'Kg', 'Atacadistas', ''],
      [4031105, 'sku', 7.0, 1.428571, 12.0, 'Unid', 'Atacadistas', ''],
      [4030460, 'sku', 1.0, 0.0, 1.0, 'Unid', 'Atacadistas', ''],
      [3011708, 'sku', 700.0, 92.857143, 3000.0, 'Unid', 'Sr Caixa', 'Sr Caixa'],
      [3014504, 'sku', 0.05, 0.005, 0.2, 'Kg', 'Mil Folhas', ''],
      [3011107, 'sku', 2.0, 0.214286, 1.01, 'Kg', 'Spazio', ''],
      [3012513, 'sku', 0.2, 0.085714, 0.17, 'Kg', 'Hortifruti', 'Hortifruti'],
      [4031106, 'sku', 3.0, 0.428571, 10.0, 'Unid', 'Atacadistas', ''],
      [4031107, 'sku', 2.0, 0.142857, 5.0, 'Unid', 'Atacadistas', ''],
      [3012804, 'sku', 2.0, 0.142857, 5.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3012805, 'sku', 3.0, 0.0, 30.0, 'Unid', 'Kalunga', ''],
      [3014803, 'sku', 25.0, 3.571429, 50.0, 'Kg', 'C-Trade', ''],
      [3014804, 'sku', 50.0, 10.0, 50.0, 'Kg', 'Le 5', ''],
      [3014805, 'sku', 25.0, 2.142857, 50.0, 'Kg', 'Le 5', ''],
      [3014806, 'sku', 10.0, 1.0, 20.0, 'Kg', 'Mil Folhas', ''],
      [3014808, 'sku', 200.0, 8.571429, 25.0, 'Kg', 'iFood Shop', 'iFood Shop'],
      [3014809, 'sku', 10.0, 1.0, 10.0, 'Kg', 'Spazio', ''],
      [3012806, 'sku', 1.0, 0.285714, 1.0, 'Unid', 'Atacadistas', ''],
      [4010312, 'sku', 1.0, 0.857143, 30.0, 'Unid', 'Atacadistas', ''],
      [3011108, 'sku', 0.5, 0.08, 1.02, 'Kg', 'Spazio', ''],
      [3013905, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Spazio', ''],
      [3012104, 'sku', 0.15, 0.048, 0.25, 'Kg', "Roberta's Cream", ''],
      [3012114, 'sku', 0.42, 0.0, 1.0, 'Kg', "Roberta's Cream", ''],
      [3013108, 'sku', 1.5, 0.257143, 6.0, 'Kg', 'Catupiry', ''],
      [3013109, 'sku', 0.5, 0.057143, 1.0, 'Kg', 'Di Salerno', 'Di Salerno'],
      [4030462, 'sku', 800.0, 20.0, 6000.0, 'Unid', 'Guadalupe', 'Guadalupe'],
      [3011709, 'sku', 6000.0, 192.857143, 20000.0, 'Unid', 'Truberpel', ''],
      [3010811, 'sku', 0.0, 0.0, 0.0, 'Unid', 'Hortifruti', 'Hortifruti'],
      [4031108, 'sku', 1.0, 0.0, 1.0, 'Unid', 'Atacadistas', ''],
      [4030463, 'sku', 4.0, 1.285714, 10.0, 'Unid', 'Atacadistas', ''],
      [3011907, 'sku', 3.0, 0.257143, 7.0, 'Kg', 'Paulistano', ''],
      [3011908, 'sku', 1.8, 0.128571, 5.0, 'Kg', 'Paulistano', ''],
      [4030464, 'sku', 500.0, 10.0, 2000.0, 'Unid', 'Scuderia', ''],
      [3012105, 'sku', 0.42, 0.0, 1.0, 'Kg', "Roberta's Cream", ''],
      [3011713, 'sku', 2000.0, 66.666667, 20.0, 'Unid', 'Sr Caixa', 'Sr Caixa'],
      [3010810, 'sku', 4.0, 0.714286, 5.0, 'Kg', 'Frexco', 'Frexco'],
      [3011412, 'sku', 2.37, 0.225714, 0.0, 'Kg', 'Cotação', ''],
      [3012807, 'sku', 15.0, 2.571429, 30.0, 'Pct', 'Eccopec', ''],
      [3014208, 'sku', 0.4, 0.01, 1.0, 'Kg', 'Spazio', ''],
      [3012516, 'sku', 1.0, 0.214286, 1.0, 'Kg', 'Frexco', 'Frexco'],
      [3012517, 'sku', 0.3, 0.133333, 0.5, 'Kg', 'Frexco', 'Frexco'],
      [4031112, 'sku', 0.25, 0.1, 1.0, 'Unid', 'Atacadistas', ''],
      [3011909, 'sku', 3.0, 0.3, 1.0, 'Kg', 'Aurora', ''],
      [4031110, 'sku', 0.1, 0.004286, 0.2, 'Kg', 'Atacadistas', ''],
      [4031111, 'sku', 1.0, 0.033333, 1.0, 'Unid', 'Atacadistas', ''],
      [3012532, 'sku', 0.5, 0.033333, 0.5, 'Kg', 'Atacadistas', ''],
      [3012518, 'sku', 0.2, 0.05, 0.35, 'Kg', 'Hortifruti', 'Hortifruti'],
      [3013111, 'sku', 1.0, 0.1, 5.0, 'Kg', 'Roni', ''],
      [3011109, 'sku', 1.0, 0.12, 1.02, 'Kg', 'Spazio', ''],
      [3013112, 'sku', 0.0, 0.0, 0.35, 'Kg', 'Spazio', ''],
      [3014508, 'sku', 0.05, 0.014286, 0.0, 'Kg', 'Mil Folhas', ''],
      [3014209, 'sku', 0.1, 0.016667, 0.2, 'Kg', 'Atacadistas', ''],
      [3011110, 'sku', 1.0, 0.15, 1.02, 'Kg', 'Spazio', ''],
      [3011910, 'sku', 1.0, 0.15, 6.0, 'Kg', 'PMG', ''],
      [3013113, 'sku', 21.0, 12.6, 75.6, 'Kg', 'Roni', ''],
      [3014510, 'sku', 0.3, 0.035714, 0.5, 'Kg', 'Spazio', ''],
      [3013906, 'sku', 1.5, 0.707143, 2.7, 'Kg', 'Atacadistas', ''],
      [3011414, 'sku', 5.4, 1.542857, 5.4, 'Kg', 'Spazio', ''],
      [3011911, 'sku', 3.0, 0.133333, 5.0, 'Kg', 'Paulistano', ''],
      [4030466, 'sku', 1.0, 0.083333, 3.0, 'Unid', 'Atacadistas', ''],
      [4030467, 'sku', 1.0, 0.2, 2.0, 'Unid', 'Atacadistas', ''],
      [3012521, 'sku', 0.25, 0.057143, 0.2, 'Kg', 'Spazio', ''],
      [3013114, 'sku', 6.0, 0.714286, 6.0, 'Kg', 'Spazio', ''],
      [4031115, 'sku', 1.0, 0.071429, 6.0, 'Unid', 'Atacadistas', ''],
      [4031116, 'sku', 1.0, 0.142857, 3.0, 'Unid', 'Atacadistas', ''],
      [3011912, 'sku', 5.0, 0.542857, 10.8, 'Kg', 'BRF', ''],
      [3011913, 'sku', 4.0, 0.342857, 6.0, 'Kg', 'BRF', ''],
      [4031117, 'sku', 0.5, 0.08, 3.0, 'Kg', 'Mercado Livre', 'Mercado Livre'],
      [4031118, 'sku', 4.0, 0.714286, 16.0, 'Unid', 'Atacadistas', ''],
      [3014511, 'sku', 0.03, 0.01, 0.5, 'Kg', 'Mil Folhas', ''],
      [3012522, 'sku', 0.6, 0.142857, 0.35, 'Kg', 'Frexco', 'Frexco'],
      [3012523, 'sku', 0.6, 0.142857, 0.35, 'Kg', 'Frexco', 'Frexco'],
      [3011714, 'sku', 30.0, 1.0, 28.0, 'Unid', 'Spazio', ''],
      [3011914, 'sku', 25.0, 1.0, 3.5, 'Kg', 'BRF', ''],
      [3011915, 'sku', 5.0, 0.5, 10.0, 'Kg', 'Brassol', ''],
      [3013115, 'sku', 4.0, 1.042857, 4.0, 'Kg', 'Roni', ''],
      [3013116, 'sku', 1.0, 0.171429, 3.0, 'Kg', 'Aurora', ''],
      [3013117, 'sku', 1.0, 0.357143, 1.0, 'Kg', 'Roni', ''],
      [3011720, 'sku', 50.0, 3.0, 200.0, 'Unid', 'BVCop', ''],
      [3011721, 'sku', 50.0, 3.0, 200.0, 'Unid', 'BVCop', ''],
      [3011723, 'sku', 50.0, 3.0, 200.0, 'Unid', 'BVCop', ''],
      [3011733, 'sku', 30.0, 0.666667, 200.0, 'Unid', 'BVCop', ''],
      [3011732, 'sku', 30.0, 0.666667, 200.0, 'Unid', '', ''],
      [3011731, 'sku', 30.0, 0.666667, 200.0, 'Unid', 'BVCop', ''],
      [3012524, 'sku', 0.3, 0.04, 0.14, 'Kg', 'Hortifruti', 'Hortifruti'],
      [4031120, 'sku', 1.0, 0.1, 2.0, 'Kg', 'Atacadistas', ''],
      [4031121, 'sku', 0.5, 0.07, 1.6, 'Kg', 'Spazio', ''],
      [4031122, 'sku', 0.3, 0.142857, 2.0, 'Kg', 'Atacadistas', ''],
      [4031123, 'sku', 8.0, 1.0, 22.0, 'Unid', 'Spazio', ''],
      [4031124, 'sku', 15.0, 2.0, 30.0, 'Unid', 'Atacadistas', ''],
      [4031125, 'sku', 10.0, 0.1, 30.0, 'Unid', 'Atacadistas', ''],
      [3011726, 'sku', 450.0, 10.0, 3000.0, 'Unid', 'Plastini', ''],
      [3011727, 'sku', 150.0, 5.0, 3000.0, 'Unid', 'Plastini', ''],
      [3011728, 'sku', 350.0, 20.0, 1200.0, 'Unid', 'Escala', ''],
      [3014513, 'sku', 4.0, 0.714286, 10.0, 'Kg', 'Spazio', ''],
      [3012525, 'sku', 0.1, 0.057143, 0.06, 'Kg', 'Atacadistas', ''],
      [3014814, 'sku', 20.0, 1.607143, 40.0, 'Kg', 'Le 5', ''],
      [3012106, 'sku', 0.42, 0.0, 0.0, 'Kg', "Roberta's Cream", ''],
      [4030704, 'sku', 6.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [4030707, 'sku', 24.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [4030703, 'sku', 15.0, 0.0, 12.0, 'Unid', 'Cotação', ''],
      [4030706, 'sku', 12.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [4030708, 'sku', 15.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [4030710, 'sku', 10.0, 0.0, 6.0, 'Unid', 'Cotação', ''],
      [3012528, 'sku', 5.0, 0.857143, 1.0, 'Kg', 'Atacadistas', ''],
      [3012529, 'sku', 0.24, 0.057143, 0.5, 'Kg', 'Frexco', 'Frexco'],
      [3012530, 'sku', 2.5, 0.714286, 2.0, 'Kg', 'Atacadistas', ''],
      [3011416, 'sku', 30.0, 8.571429, 36.0, 'Unid', 'Le 5', ''],
      [3011417, 'sku', 0.0, 0.0, 0.0, 'Kg', 'Própria', ''],
      [4030469, 'sku', 20.0, 1.0, 200.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [4030470, 'sku', 12.0, 1.0, 36.0, 'Unid', 'Atacadistas', ''],
      [4030472, 'sku', 12.0, 1.0, 36.0, 'Unid', '', ''],
      [3011418, 'sku', 0.5, 0.033333, 4.5, 'Kg', 'Atacadistas', ''],
      [3014815, 'sku', 0.75, 0.05, 0.75, 'Kg', 'Spazio', ''],
      [3010501, 'sku', 0.5, 0.024691, 1.0, 'Kg', 'Spazio', ''],
      [3003401, 'sku', 12.0, 1.296296, 12.0, 'Unid', 'Spazio', ''],
      [3003402, 'sku', 18.0, 1.555556, 12.0, 'Unid', 'Spazio', ''],
      [3010801, 'sku', 8.0, 0.333333, 6.0, 'Unid', 'Spazio', ''],
      [3010809, 'sku', 8.0, 0.333333, 6.0, 'Unid', 'Spazio', ''],
      [3004301, 'sku', 3.0, 0.111111, 1.0, 'Unid', 'Spazio', ''],
      [3004302, 'sku', 3.0, 0.111111, 1.0, 'Unid', 'Spazio', ''],
      [3010502, 'sku', 1.5, 0.25, 5.0, 'Kg', 'Spazio', ''],
      [3004303, 'sku', 6.0, 0.111111, 1.0, 'Unid', 'Spazio', ''],
      [3004304, 'sku', 4.0, 0.049383, 1.0, 'Unid', 'Spazio', ''],
      [3004305, 'sku', 4.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004306, 'sku', 3.0, 0.074074, 1.0, 'Unid', 'Spazio', ''],
      [3004307, 'sku', 1.0, 0.0, 1.0, 'Unid', '', ''],
      [3004001, 'sku', 6.0, 0.049383, 1.0, 'Unid', 'Spazio', ''],
      [3004002, 'sku', 6.0, 0.074074, 1.0, 'Unid', 'Spazio', ''],
      [3004308, 'sku', 4.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004309, 'sku', 3.0, 0.012346, 6.0, 'Unid', 'Cotação', ''],
      [3004004, 'sku', 6.0, 0.160494, 1.0, 'Unid', 'Spazio', ''],
      [3004005, 'sku', 9.0, 0.444444, 1.0, 'Unid', 'Spazio', ''],
      [3010510, 'sku', 1.5, 0.17284, 6.0, 'Kg', 'Stella Alpina', ''],
      [3010803, 'sku', 7.0, 0.428571, 10.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004310, 'sku', 3.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004311, 'sku', 3.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004312, 'sku', 3.0, 0.061728, 1.0, 'Unid', 'Spazio', ''],
      [3004313, 'sku', 3.0, 0.024691, 6.0, 'Unid', 'Spazio', ''],
      [3004314, 'sku', 3.0, 0.061728, 6.0, 'Unid', 'Spazio', ''],
      [3004315, 'sku', 3.0, 0.061728, 1.0, 'Unid', 'Spazio', ''],
      [3003405, 'produto', 12.0, 2.481481, 6.0, 'Unid', 'Adega', ''],
      [3003406, 'produto', 18.0, 2.641975, 12.0, 'Unid', 'Adega', ''],
      [3003404, 'produto', 12.0, 0.802469, 6.0, 'Unid', 'Adega', ''],
      [3003407, 'produto', 18.0, 1.197531, 12.0, 'Unid', 'Adega', ''],
      [3004006, 'sku', 6.0, 0.098765, 1.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004007, 'sku', 3.0, 0.061728, 1.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004008, 'sku', 3.0, 0.037037, 1.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004009, 'sku', 3.0, 0.012346, 1.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004317, 'sku', 3.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004318, 'sku', 3.0, 0.024691, 1.0, 'Unid', 'Spazio', ''],
      [3010511, 'sku', 1.5, 0.209877, 6.0, 'Kg', 'Stella Alpina', ''],
      [3004010, 'sku', 9.0, 0.407407, 12.0, 'Unid', 'Coca-Cola', ''],
      [3004011, 'sku', 6.0, 0.197531, 6.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004012, 'sku', 4.0, 0.037037, 6.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004319, 'sku', 3.0, 0.012346, 3.0, 'Unid', 'Cotação', ''],
      [3004013, 'sku', 6.0, 0.148148, 6.0, 'Unid', 'Coca-Cola', ''],
      [3003408, 'sku', 6.0, 0.246914, 6.0, 'Unid', 'Coca-Cola', ''],
      [3003409, 'sku', 4.0, 0.074074, 6.0, 'Unid', 'Coca-Cola', ''],
      [3010504, 'sku', 0.6, 0.0, 1.0, 'Kg', 'Spazio', ''],
      [3003410, 'sku', 12.0, 0.925926, 6.0, 'Unid', 'Spazio', ''],
      [3003411, 'sku', 12.0, 0.679012, 12.0, 'Unid', 'Spazio', ''],
      [3003412, 'sku', 4.0, 0.308642, 6.0, 'Unid', 'Spazio', ''],
      [3003413, 'sku', 6.0, 0.345679, 6.0, 'Unid', 'Spazio', ''],
      [3003414, 'sku', 6.0, 0.469136, 6.0, 'Unid', 'Spazio', ''],
      [3003415, 'sku', 6.0, 0.444444, 6.0, 'Unid', 'Spazio', ''],
      [3004014, 'sku', 3.0, 0.05679, 6.0, 'Unid', 'Atacadistas', ''],
      [3004015, 'sku', 12.0, 0.358025, 6.0, 'Unid', 'Adega', ''],
      [3004016, 'sku', 12.0, 0.654321, 12.0, 'Unid', 'Adega', ''],
      [3003416, 'sku', 4.0, 0.654321, 12.0, 'Unid', 'Spazio', ''],
      [3010505, 'sku', 0.3, 0.015, 1.0, 'Kg', 'Cotação', ''],
      [3010506, 'sku', 0.3, 0.0, 1.0, 'Kg', 'Cotação', ''],
      [3010507, 'sku', 0.3, 0.015, 1.0, 'Kg', 'Cotação', ''],
      [3010508, 'sku', 0.3, 0.025, 1.0, 'Kg', 'Cotação', ''],
      [3010509, 'sku', 0.3, 0.025, 1.0, 'Kg', 'Cotação', ''],
      [3004320, 'sku', 3.0, 0.012346, 1.0, 'Unid', 'Spazio', ''],
      [3004321, 'sku', 3.0, 0.049383, 1.0, 'Unid', 'Spazio', ''],
      [3004322, 'sku', 4.0, 0.024691, 1.0, 'Unid', 'Spazio', ''],
      [3004323, 'sku', 4.0, 0.024691, 1.0, 'Unid', 'Spazio', ''],
      [3004324, 'sku', 3.0, 0.024691, 1.0, 'Unid', 'Spazio', ''],
      [3004017, 'sku', 7.0, 0.061728, 6.0, 'Unid', 'Spazio', ''],
      [3004018, 'sku', 4.0, 0.037037, 6.0, 'Unid', 'Spazio', ''],
      [3004019, 'sku', 12.0, 0.679012, 1.0, 'Unid', 'Spazio', ''],
      [3004325, 'sku', 4.0, 0.049383, 1.0, 'Unid', 'Mercado Livre', 'Mercado Livre'],
      [3004020, 'sku', 4.0, 0.135802, 1.0, 'Unid', 'Spazio', ''],
      [3004326, 'sku', 4.0, 0.037037, 6.0, 'Unid', 'Cotação', ''],
      [3010805, 'sku', 2.0, 0.135802, 4.0, 'Unid', 'Spazio', ''],
      [3010806, 'sku', 2.0, 0.135802, 4.0, 'Unid', 'Spazio', ''],
      [3010517, 'sku', 0.5, 0.022333, 1.0, 'Kg', 'Spazio', ''],
      [3004327, 'sku', 2.0, 0.0, 1.0, 'Unid', 'Spazio', ''],
      [3010807, 'sku', 12.0, 0.407407, 6.0, 'Unid', 'Coca-Cola', ''],
      [3010519, 'sku', 0.5, 0.025, 1.0, 'Kg', 'Spazio', ''],
      [3010808, 'sku', 12.0, 0.197531, 6.0, 'Unid', 'Spazio', ''],
      [3004025, 'sku', 6.0, 0.37037, 6.0, 'Unid', 'Spazio', ''],
      [3004021, 'sku', 6.0, 0.37037, 6.0, 'Unid', 'Spazio', ''],
      [3003601, 'sku', 9.0, 0.148148, 1.0, 'Unid', 'Spazio', ''],
      [3004339, 'sku', 3.0, 0.049383, 1.0, 'Unid', 'Spazio', ''],
      [3004340, 'sku', 3.0, 0.049383, 1.0, 'Unid', 'Spazio', ''],
      [3004334, 'sku', 0.0, 0.0, 0.0, 'Unid', '', ''],
      [3010512, 'sku', 3.0, 0.5, 6.0, 'Kg', 'Stella Alpina', ''],
      [3004341, 'sku', 3.0, 0.049383, 1.0, 'Unid', 'Cotação', ''],
      [3010513, 'sku', 1.5, 0.061728, 6.0, 'Kg', 'Cotação', ''],
      [3010521, 'sku', 0.91, 0.030333, 1.0, 'Kg', 'Spazio', ''],
    ]
    try {
      app.findRecordById('filiais', FILIAL)
    } catch (_) {
      console.log('[1733000038] filial Santo Disco ausente: nada a importar')
      return
    }
    let col = null
    try {
      col = app.findCollectionByNameOrId('parametros_reposicao')
    } catch (_) {
      return
    }
    const fornPorNome = {}
    let criados = 0
    let existentes = 0
    let semItem = 0
    for (let i = 0; i < DADOS.length; i++) {
      const d = DADOS[i]
      const cod = d[0]
      const tipo = d[1]
      let item = null
      try {
        item = app.findFirstRecordByFilter(
          tipo === 'produto' ? 'produtos' : 'skus',
          'codigo = {:c} && ativo = true',
          { c: cod },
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
      let fornId = ''
      if (d[7]) {
        if (fornPorNome[d[7]] === undefined) {
          try {
            fornPorNome[d[7]] = app.findFirstRecordByFilter('fornecedores', 'nome = {:n}', {
              n: d[7],
            }).id
          } catch (_) {
            fornPorNome[d[7]] = ''
          }
        }
        fornId = fornPorNome[d[7]]
      }
      const r = new Record(col)
      r.set('item_tipo', tipo)
      r.set(campo, item.id)
      r.set('filial', FILIAL)
      r.set('estoque_minimo', d[2])
      r.set('consumo_dia', d[3])
      r.set('lote_economico', d[4])
      r.set('dias_cobertura', 6)
      if (fornId) r.set('fornecedor', fornId)
      r.set('ativo', !!(d[2] || d[3] || d[4]))
      r.set('origem', ORIGEM)
      const obs = []
      if (d[6]) obs.push('Fornecedor na planilha: ' + d[6])
      if (d[5]) obs.push('Medida na planilha: ' + d[5])
      r.set('observacao', obs.join(' | '))
      app.save(r)
      criados++
    }
    console.log(
      '[1733000038] Santo Disco: criados=' +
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
        o: 'CheckListN aba 12.12.26 (carga 14/12/2026)',
      })
      for (let i = 0; i < l.length; i++) {
        l[i].set('ativo', false)
        app.save(l[i])
      }
    } catch (_) {}
  },
)
