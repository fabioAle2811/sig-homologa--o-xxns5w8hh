# Este é o ambiente de HOMOLOGAÇÃO do SIG

- Projeto Skip **90226** (SIG Homologação), banco próprio `sig-homologacao-9b274`.
- Produção é o projeto **49648** (repositório `sig-santo-disco`). Nada daqui vai para lá sozinho.
- Código copiado de produção em 15/12/2026 (v0.0.2638 + onda 1 de Lançamentos).
- **Nunca** configurar aqui os tokens de integração de produção (F360, iFood, Sicredi,
  VENDAS_*, ESTOQUE_MOV_TOKEN, NFE_AUTO_RECEIVE_TOKEN…): vários hooks têm o endereço do banco
  de produção escrito como reserva e só não o alcançam porque esses tokens faltam aqui.
- Dados: cadastros copiados de produção + amostra de lançamentos. Aqui pode testar gravação.

## Carga inicial do banco em lotes (15/12/2026)
O Skip sobe e aplica todas as migrações pendentes de uma vez e desiste após ~2 min; 509 de uma
vez não cabem. As que ainda não entraram ficam em `pocketbase/_migracoes_em_espera/` e voltam
para `pocketbase/migrations/` lote a lote. Quando a pasta de espera esvaziar, ela é removida.
