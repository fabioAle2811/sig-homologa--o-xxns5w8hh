# Módulo RH — fluxo, telas e arquitetura

**Referência: 11/12/2026** — desenho feito nessa data; **estado do sistema remedido em 14/12/2026: v0.0.2600 (`733bba2`)**, 169 regras no Hades.
Fase: **desenho** — nada aqui está implementado além do que está marcado como feito.
Tipo: **decisão** (as 5 regras do fluxo e o princípio de arquitetura são autoritativos).

---

## 1. O princípio que organiza tudo

> **`fornecedores` é a pessoa. O módulo RH é uma lente sobre ela. Todo o resto é satélite.**

Nenhuma coleção do RH duplica nome, CPF ou telefone. Todas apontam por `fornecedor_id`.

---

## 2. As 5 regras que governam o fluxo

| #      | Regra                                                                   | Consequência                                            |
| ------ | ----------------------------------------------------------------------- | ------------------------------------------------------- |
| **R1** | **Uma pessoa = uma linha** em `fornecedores`, do candidato à saída      | Nenhuma migração de dados na contratação. Sem duplicata |
| **R2** | **O módulo RH é uma lente**: `isFuncionario = true`                     | Um query num service, não filtro espalhado por tela     |
| **R3** | **Desligamento não desliga o bool** — grava `data_desligamento`         | Ponto, avaliação e treinamento sobrevivem à saída       |
| **R4** | **A vaga carrega cargo + jornada por referência**, nunca texto livre    | Senão recriamos os 82 cargos dentro da vaga             |
| **R5** | **A esteira não apaga etapa** — cada uma vira registro com data e autor | Auditoria trabalhista pede "quem, quando, por quê"      |

---

## 3. O ponto de virada: `isFuncionario` vira true

É o único evento que muda a natureza da pessoa. Tudo abaixo acontece **numa transação** — se qualquer item falhar, nada é gravado.

| Antes (candidato)         | Depois (funcionário)                                            |
| ------------------------- | --------------------------------------------------------------- |
| `estagio_rh = 'aprovado'` | `estagio_rh = 'ativo'`                                          |
| `isFuncionario = false`   | `isFuncionario = true`                                          |
| `cargo` vazio             | `cargo` + `cargo_nivel` preenchidos                             |
| `salario_base` vazio      | `salario_base` preenchido (via **vigência**, nunca sobrescrita) |
| sem `data_admissao`       | `data_admissao` preenchida                                      |
| sem `matricula`           | **matrícula gerada**                                            |
| sem escala                | `rh_escalas` criada a partir da `jornada_id` da vaga            |
| sem documentos            | `rh_documentos` com os do link                                  |
| —                         | `rh_treinamentos` de onboarding na fila                         |

---

## 4. Estado medido (11/12/2026)

- `fornecedores` 8.019 · `isFuncionario=true` **58** (31 ativos)
- `cargos` **82** → normalizados em **18 cargos-base + 82 posições** (mig 1733000021, v0.0.2546): `e_base`, `trilha`, `nivel`, `faixa_min/max/alvo`, `cargo_pai`
- Com cargo preenchido **0/58** · com salário **0/58** · com jornada **0/58** · com `estagio_rh` **0/58**
- Coleções de vaga/candidato/escala/ponto/férias/holerite: **não existem ainda**

---

## 5. As telas

A tela que **decide o módulo é a ADMISSÃO**, não Vagas (correção do Vivaldi, 12/12):

> _"quem já contrata por WhatsApp não troca por um kanban, mas todos precisam deixar registrada a admissão."_

- Critério: fechar em **< 5 min** no desktop; documento faltante **não impede salvar** (falta entra como pendência)
- Padrões: pipeline em colunas com **aging** (badge mono `12d`, cor só acima de 7 dias) · **drawer 480px para triagem / página para o registro** · **checklist que trava a etapa** com `6 de 9` em mono (nunca barra colorida) · **grade de escala** (célula h-8, cor só em conflito, fim de semana em papel mais escuro, não vermelho)
- Recusados: kanban com avatar e cor por etapa (desaba com 11 etapas) · holerite em linha do tempo · wizard de 5 passos

---

## 6. As 3 decisões de dados (Mozart, 12/12)

1. **Remuneração por VIGÊNCIAS**, nunca sobrescrita — sobrescrever apaga custo histórico e muda o DRE de mês fechado. `salario_base` é derivado.
2. **Ponto append-only** — correção é batida de ajuste com aprovador, nunca `UPDATE`: _"editar batida reescreve o passado e a folha fica indefensável em reclamatória"_.
3. **Holerite ARQUIVADO** com snapshot dos valores e da versão de regra — recalcular mente quando INSS/IR mudam.

Regra dele: **"dinheiro e estado do vínculo atômicos; comunicação sempre eventual."**

---

## 7. Ordem de construção

| #   | Item                                        | Depende de | Entrega visível                                                  |
| --- | ------------------------------------------- | ---------- | ---------------------------------------------------------------- |
| 1   | `cargos` + backfill 82                      | —          | Tela mostra 15 trilhas em vez de 82 nomes soltos                 |
| 2   | `rh_jornadas`                               | —          | Cadastro de jornada com escala                                   |
| 3   | `rh_vagas` + `rh_candidaturas` + portal     | 1, 2       | **Primeira tela do módulo**: vaga publicada e candidato entrando |
| 4   | Duas portas da triagem                      | 3          | Kanban com nota honesta                                          |
| 5   | `rh_banco_talentos`                         | 3, 4       | Quem não passou hoje não é perdido                               |
| 6   | `rh_admissoes` + links + docs + assinaturas | 1, 2, 3    | **O cadastro completo nasce**                                    |
| 7   | `/rh/funcionario/:id` com 7 abas            | 6          | A ficha que gera contrato                                        |
| 8   | `rh_escalas` + `rh_ponto`                   | 2, 6       | A operação enxerga o dia                                         |
| 9   | `rh_apontamentos` + pedidos + férias        | 8          | O mês fecha                                                      |
| 10  | `rh_treinamentos` + progresso               | 7          | Onboarding                                                       |
| 11  | `rh_avaliacoes` + `rh_mural`                | 8          | Ciclo de crescimento                                             |
| 12  | Canal WhatsApp                              | 8, 9, 10   | Depois de haver o que mostrar                                    |

**Feito**: item 1 (v0.0.2546). Os 18 cargos-base e as 82 posições estão ligados; faixas salariais nascem vazias (decisão do dono).

---

## 8. Política de RH que vira regra do sistema

18 regras criadas no Hades (módulo `RH`), vindas do Notion `RH - Grupo Santo Disco`:
ponto em pares · atestado em 48h · cargo de confiança não bate ponto · HE feriado 100% · 1 domingo de DSR/mês · banco de horas só por carta de próprio punho · férias 30d em até 3 períodos · férias só após 1 ano · aviso de 30d e pagamento 2d antes · abono até 1/3 · faltas injustificadas em 4 faixas · pedido de férias preenchido pelo supervisor · adiantamento 40% no dia 20 · vale eventual R$ 50/semana · VT até 6% do salário nominal · documento impeditivo PAUSA a contratação · assinatura do contrato 1 dia antes · antecedentes na SSP-SP.
