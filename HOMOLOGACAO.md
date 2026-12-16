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

## Como o código chega aqui (descoberto e testado em 16/12/2026)

O botão de sincronizar do Skip é de mão dupla: se o `main` do GitHub tem commits que o Skip não tem,
ele faz um merge ("Merge commit '…' into main") e só depois envia.

1. Antes de começar, sincronizar no Skip — o GitHub fica igual ao Skip e o commit novo nasce em cima dele.
2. O agente faz o commit no clone, confere tipos, testes e build, e envia ao `main` do GitHub.
3. O dono clica em sincronizar no Skip. O merge vira uma versão nova, mas **sem build**.
4. O agente roda o apply (build) pelo MCP; o dono publica.
5. Sincronizar de novo para o GitHub receber o commit de build e servir de conferência.

Migrações da produção não vêm para cá (a base daqui é `1700000100..110` + as próprias);
só `src/` e `pocketbase/hooks/`. `src/lib/pocketbase/schema.json` é desta base e não se copia.
