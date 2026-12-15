# Este é o ambiente de HOMOLOGAÇÃO do SIG

- Projeto Skip **90226** (SIG Homologação), banco próprio `sig-homologacao-9b274`.
- Produção é o projeto **49648** (repositório `sig-santo-disco`). Nada daqui vai para lá sozinho.
- Código copiado de produção em 15/12/2026 (v0.0.2638 + onda 1 de Lançamentos).
- **Nunca** configurar aqui os tokens de integração de produção (F360, iFood, Sicredi,
  VENDAS\_\*, ESTOQUE_MOV_TOKEN, NFE_AUTO_RECEIVE_TOKEN…): vários hooks têm o endereço do banco
  de produção escrito como reserva e só não o alcançam porque esses tokens faltam aqui.
- Dados: cadastros copiados de produção + amostra de lançamentos. Aqui pode testar gravação.

## Banco da homologação: migração de base (15/12/2026)

O histórico de migrações NÃO reconstrói o banco do zero: 0018, 0121, 0122 e outras foram
esvaziadas depois de aplicadas em produção. Por isso a homologação nasce de UMA migração de base,
`1733000000_base_esquema_producao_20261215.js`, com o esquema real de produção lido pela rota
GET /backend/v1/sonda/esquema. As 509 antigas ficam em `pocketbase/_migracoes_historicas/`
só como registro. Migrações novas (1733000047 em diante) entram em `pocketbase/migrations/`
aqui primeiro, são testadas, e só então vão para produção.
