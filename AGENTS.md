# AGENTS.md — SIG / Grupo Santo Disco

Orientações para agentes de IA que editam este repositório.
**Leia o `README.md` primeiro**: ele carrega as regras de governança (CERBERO RULES SYNC,
CADASTROS FIRST, Portão de QA). Este arquivo não repete aquelas regras — aponta para elas
e acrescenta o que é específico de trabalhar neste código.

---

## 1. O que é este sistema

Sistema Integrado de Gestão do Grupo Santo Disco (hospitalidade: Santo Disco Pizzaria
Artesanal · Spazio Santo Disco · BSide). Roda no Skip Cloud.

|              |                                                           |
| ------------ | --------------------------------------------------------- |
| Projeto Skip | **49648** — hostname `gestao-de-insumos-f9832`            |
| Produção     | `https://gestao-de-insumos-f9832.goskip.app`              |
| Repositório  | `fabioAle2811/sig-santo-disco`                            |
| Versão atual | ver `package.json` → `version` (não confie neste arquivo) |

**Uma base só.** Preview e produção leem e escrevem o MESMO dado. Migração publicada roda
em produção real. Não existe ambiente de teste — é por isso que a homologação importa.

---

## 2. Arquitetura real

```
src/pages/          52 telas (as grandes: Lancamentos 338KB, Conciliacao 251KB, Cadastros 237KB)
src/components/    125 componentes
src/services/       83 chamadas de dados
src/hooks/          27 hooks
src/lib/            41 utilitários
pocketbase/migrations/  433 migrações (numeração sequencial, a próxima é a maior + 1)
pocketbase/hooks/      184 hooks de servidor (ouro: é aqui que mora a regra de negócio)
backend/v1/            11 rotas customizadas
scripts/               check-errors-export.mjs (roda no `npm test`)
```

**A regra de negócio mora nos hooks do PocketBase**, não no front. Antes de mudar
comportamento de escrita, procure o hook em `pocketbase/hooks/`.

---

## 3. Como rodar

**Use `pnpm`, não `npm`.** O `README` diz `npm install`, mas não existe `package-lock.json`
e o CI (`.github/workflows/test.yml`) usa `pnpm install --frozen-lockfile` com
pnpm 10.34.7 / Node 22. Divergência do README, prevalece o CI.

```bash
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit        # typecheck — o CI roda isto
pnpm run test                 # check-errors-export + vitest (23 testes)
pnpm run lint                 # oxlint
pnpm run build                # vite build
```

**O `npm test` é portão.** Falha em teste, lint ou typecheck bloqueia commit e version bump.

⚠️ **O QA da plataforma Skip NÃO roda `tsc` e NÃO pega import ausente.** Build verde não
prova que a tela funciona: `Dialog` sem import passou no QA e quebrou produção. Mudança de
import só se prova **na tela servida**.

---

## 4. Limites inegociáveis

1. **Nunca teste escrita em produção.** Use a homologação (projeto duplicado) ou
   um registro descartável marcado como teste — e apague depois, provando que apagou.
   Um `alterar-preco` rodado num produto real destruiu o `venda_canais` inteiro (200+ entradas).
2. **Nunca delete por conta própria.** Inative (`ativo=false`) com a razão na `observacao`.
   Exceção definida pelo dono (15/12/2026): lançamento não pago e não conciliado pode ser
   excluído — pela tela, ou por migração quando o dono mandar. Movimento de estoque nunca se
   apaga (desfaz-se com estorno). Regras no Hades, módulo Lancamentos.
3. **Nunca escreva os marcadores de conflito** (linha de 7 sinais de `=`, `<` ou `>`)
   como conteúdo de patch: o aplicador lê a linha como delimitador e corrompe o arquivo
   inteiro. Já custou 42 versões em `Conciliacao.tsx`.
4. **Nunca repita um patch que falhou.** Se o mesmo tipo de correção falha 2x, pare,
   releia o arquivo e mude de estratégia. Insistir é o que planta os marcadores.
5. **Nunca anuncie número sem reler o estado.** "Executei" não é "gravou".
6. **Nunca culpe cache ou aba do usuário** antes de verificar o artefato servido.

---

## 5. Armadilhas deste código (custaram caro)

**Arquivos gigantes.** 11 páginas passam de 100KB — `Lancamentos.tsx` tem 338KB. A escrita
de arquivo passa ~10KB. Nesses arquivos **só existe patch por âncora**, com âncora curta e
única, contando ocorrências antes e relendo depois. `skip_file_read` trunca em 256KB:
leia por offset/âncora, nunca confie no que veio inteiro.

**Produção minifica com backticks** enquanto o preview usa aspas. Grepar string literal do
preview no bundle de produção dá 0 e parece publish quebrado — é minificação. Grepe pelo
nome do identificador e leia o contexto.

**`onRecordUpdate` roda ANTES da gravação.** O registro que dispara o hook ainda mostra o
estado antigo. Sem contar o próprio registro, a condição nunca é satisfeita.

**Handler after-success sem `e.next()` não roda.** Grepe `e.next()` ao fim de todo handler.

**Tailwind:** opacidades como `bg-muted/40`, `/15`, `/50`, `/60` não existem no CSS gerado
— não produzem erro, só não pintam. Use as classes do design system (`.grafite-head`).

**Campo obrigatório no backend, opcional no tipo:** refatoração de tela que perde um campo
do payload não quebra o build, quebra em runtime com 400. Confira o payload campo a campo.

---

## 6. Git

- Trabalhe em branch; `main` publica.
- Não use `reset --hard`, `push --force` nem reescreva histórico.
- Um commit = uma frente. Mensagem curta dizendo o quê e por quê.

---

## 7. Onde procurar o resto

| Assunto                      | Onde                                                       |
| ---------------------------- | ---------------------------------------------------------- |
| Governança de dados e regras | `README.md`                                                |
| Regras de negócio vigentes   | coleção `regras_negocio`                                   |
| Mapa de contas e o Tronco    | Plano Gerencial de Contas (a fonte é a base, não o código) |
| Histórico de decisões        | fora do repositório                                        |

**Não duplique aqui** o que o `README.md` já diz. Se uma regra mudar, mude no lugar onde
ela vive, não nos dois.
