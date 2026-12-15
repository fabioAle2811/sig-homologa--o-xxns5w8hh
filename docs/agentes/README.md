# Documentos para Agentes — índice

> **Este diretório é o canal oficial de leitura entre os agentes do projeto.**
> Um documento que precisa ser lido por outro agente mora AQUI, não no workspace de ninguém.

## Por que existe

Os agentes do projeto não compartilham disco:

| Grupo | Onde roda | Enxerga o workspace do Ludwig? |
|---|---|---|
| Subagentes (Scully, Mulder, Musk, Brunel, L Vinci) | mesmo pod do Ludwig | **Sim** |
| Assistentes separados (**Vivaldi**, **Mozart**) | pod e disco próprios | **Não** — mesmo que o `pwd` imprima o mesmo caminho, é outro disco |

O único canal que **todos** alcançam é o repositório deste projeto, via `skip_file_read` / `skip_file_list` (projeto 49648).

## Regras do canal

1. **Leitura**: `skip_file_read(path="docs/agentes/<arquivo>.md", projectId=49648)`.
2. **Publicação sempre pelo Skip**, nunca por commit direto no GitHub — arquivo que entra só pelo GitHub pode não aparecer no working tree que os agentes leem.
3. **Quem escreve**: somente o Ludwig (orquestrador) e o IK Brunel (executor, quando o plano autorizar). Todos os demais são **somente leitura**.
4. **Nomenclatura**: `AAAA-MM-<tema>.md`. A única exceção é o `00-governanca-agentes.md`, que usa prefixo `00-` porque é norma permanente e precisa ordenar antes dos documentos datados.
5. **Todo documento começa com**: data de referência, versão do sistema medida e se é *decisão* (autoritativo) ou *estudo* (não autoritativo).
6. **Brief que cita documento cita o caminho do repo**, nunca "está no meu artifacts".
7. `.md` em `docs/` **não entra no bundle** — o build sai idêntico.

## Índice

| Arquivo | Data | Tipo | O que decide |
|---|---|---|---|
| [00-governanca-agentes.md](00-governanca-agentes.md) | 2026-12-14 | **Decisão** | Papéis, hierarquia e autonomia do board (Vivaldi e Mozart), dos subagentes e do orquestrador |
| [2026-12-design-system-grafite.md](2026-12-design-system-grafite.md) | 2026-12-14 | **Decisão** | As **13** leis do Design System Grafite (incluindo as leis 12 e 13, que declaram as três telas de campo em 44px), Cérbero/Caronte na prática e o checklist antes de publicar tela |
| [2026-12-rh-fluxo-telas.md](2026-12-rh-fluxo-telas.md) | 2026-12-11 | **Decisão** | Módulo RH: as 5 regras do fluxo, o modelo `fornecedores` como pessoa, as telas e a ordem de construção |
