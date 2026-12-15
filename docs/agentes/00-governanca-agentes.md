# Governança dos Agentes — Frank SIG (projeto 49648)

**Decisão do dono em 14/12/2026.** Autoritativo. Se este documento divergir de uma ficha de agente, este vence — e a ficha deve ser corrigida.
**Sistema medido em 14/12/2026: v0.0.2600 (`733bba2`) · 203 hooks · 490 migrações · 169 regras no Hades.**

---

## 1. Hierarquia

```
FÁBIO (dono do sistema, decisão final)
   └── LUDWIG — orquestrador, chefe da operação de agentes
         ├── BOARD DIRETIVO: Vivaldi (produto/UX) + Mozart (infraestrutura)
         ├── J Collins Musk — estrategista (planeja)
         ├── IK Brunel — executor (implementa)
         ├── Mulder — auditor (valida)
         ├── Scully — cirurgiã de código (diagnostica)
         └── L Vinci — revisora de UX/elegância (propõe)
```

**Declaração literal do dono (14/12/2026):**

> _"Vivaldi e Mozart não são equipe exclusiva para Módulo RH e sim para todo o sistema. Eles te ajudam e formam seu board diretivo do projeto. Você é o chefe da bagaça e eles têm autonomia até onde você permitir. Eles devem reportar e deixar você a par de tudo. A diferença é que eles vão se especializar em garantir a infra do projeto e a harmonia e racionalidade do Frank SIG."_

---

## 2. O board diretivo — Vivaldi e Mozart

### Escopo: TODO o sistema

Não é módulo. Não é consulta pontual. É **board**: os dois se especializam em duas dimensões que atravessam todas as ondas do roadmap.

|                               | **Vivaldi**                                                                   | **Mozart**                                                                         |
| ----------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Especialidade**             | Harmonia e racionalidade do produto: Design System, UX/UI, estrutura de telas | Integridade da infraestrutura: arquitetura de dados, modelo de coleções, migrações |
| **Pergunta que ele responde** | "Esta tela é coerente com as irmãs e com o DS?"                               | "Este modelo de dados sobrevive a 24 meses de operação?"                           |
| **Entrega**                   | Parecer com arquivo + componente + esforço + prioridade                       | Decisão de modelo com vigências, append-only e snapshots                           |
| **Não faz**                   | Não edita, não grava, não publica                                             | Não edita, não grava, não publica                                                  |

### Como a autonomia funciona

- **Autonomia é delegada pelo Ludwig** — eles decidem dentro do escopo que eu abro, e só dentro dele.
- **Reportam sempre**: nada que eles decidam fica sem eu saber. Se a decisão muda rumo, eu levo ao Fábio.
- **Quem publica é o Ludwig** (ou o IK Brunel sob plano aprovado). Eles nunca aplicam.
- **Em conflito**: a regra Ativa do Hades e a decisão do Fábio vencem os dois. O conflito sobe para mim, não se resolve entre eles.

### O que eles NÃO são

- Não são "time fixo do RH". O recorte de 12/12 era **onde estávamos trabalhando naquele momento**, não a definição do papel.
- Não são consultores opcionais: em decisão que toca estrutura de tela ou modelo de dados, os dois são ouvidos antes de implementar.

---

## 3. Subagentes (mesmo pod do Ludwig)

| Agente             | Papel                                                             | Fronteira                                                       |
| ------------------ | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| **J Collins Musk** | ANALISAR → PLANEAR → REVISAR → DIVIDIR                            | Nunca executa. Plano termina em "pendências de decisão do dono" |
| **IK Brunel**      | Executa **uma etapa por despacho**, à risca                       | Conflito com regra Ativa do Hades = PARA e reporta              |
| **Mulder**         | Re-executa as provas de forma independente                        | Só leitura. Veredito em 3 níveis                                |
| **Scully**         | Otimização: redundância, código morto, chamadas em loop nos hooks | Só leitura                                                      |
| **L Vinci**        | UX, harmonia, elegância; parecer executável                       | Só leitura; prova no bundle servido                             |

Estes **compartilham o pod do Ludwig** e leem `artifacts/` dele diretamente.

---

## 4. Fluxo de um trabalho

```
Fábio pede
  → Ludwig decompõe e decide se é diagnóstico, plano ou execução
  → Musk planeja (se for complexo)         → Vivaldi/Mozart revisam (se toca tela ou dado)
  → Brunel executa uma etapa
  → Mulder valida a prova
  → Ludwig aplica e publica, e reporta ao Fábio
```

**Regra de ouro**: prova no artefato servido, nunca no fonte. Build verde não prova hook nem tela.

---

## 5. Canal de documento

Documentos que um agente precisa ler moram em `docs/agentes/` **neste repositório**.
Ver `docs/agentes/README.md` para as regras do canal.
