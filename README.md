# Direção de Turma — Comunidade CSJ Ramalhão

Segunda app da Comunidade CSJ Ramalhão, a seguir ao [Scriptorium](https://github.com/antoniorappleton/scriptorium).
Repositório independente (deploy próprio), mas **partilha o mesmo projeto Supabase**
do Scriptorium — mesmas tabelas `professores`, `alunos`, `turmas`, `ciclos`, e por
estarem ambas sob `antoniorappleton.github.io`, também partilham sessão de login
(SSO automático via `localStorage` da mesma origem).

## Funcionalidades previstas

- Dashboard do diretor de turma: turmas de que é responsável.
- Ficha do aluno: dados pessoais, encarregados de educação, contactos, observações, documentos.
- Histórico de matrículas por ano letivo (um aluno pode mudar de turma sem perder histórico).
- Horário, conselho de turma, documentos (atas, autorizações, modelos).

## Estrutura

```
app/
├── index.html, login.html
├── manifest.json, service-worker.js
├── css/styles.css              → copiado do Scriptorium (mesmo design system)
├── js/
│   ├── core/ (config.js, session.js, auth.js, permissions.js)
│   ├── services/ (turmas.service.js, alunos.service.js, encarregados.service.js)
│   └── utils/ (dates.js)
└── data/mock/                  → dados fictícios para desenhar UI antes de ligar tudo
db/
├── schema.sql                  → tabelas novas (aditivo, não mexe no que já existe)
└── rls_exemplo.sql             → exemplo de política de permissões (não ativado ainda)
```

## Passos para pôr a funcionar

1. **Correr `db/schema.sql`** no SQL Editor do mesmo projeto Supabase do Scriptorium
   (`pllmyptwuvxryxfeufcm`). É seguro — só cria tabelas novas, não altera nada existente.
2. **Correr `db/add_deve_mudar_password.sql`** no mesmo SQL Editor — acrescenta a coluna
   e a função usadas pelo passo 1 do onboarding, abaixo.
3. **Criar o repositório no GitHub** (ex: `direcao-turma`) e fazer push deste código.
4. **Configurar GitHub Pages**: Settings → Pages → Source → branch `gh-pages` (criado
   automaticamente pelo workflow no primeiro push).
5. Testar login com uma conta já existente em `professores`.

### Onboarding do professor (login)

Ao entrar com `nome.apelido@colegio-ramalhao.com`, cada professor passa por dois passos
obrigatórios antes de chegar ao painel:

1. **Mudar a palavra-passe** (`mudar-password.html`) — a password por omissão de qualquer
   professor é `[apelido],csj2026` (ver `app/js/core/auth.js`, `defaultPasswordFor`); só serve
   para a primeira entrada, depois disso é obrigatório definir uma pessoal
   (`professores.deve_mudar_password`).
2. **Escolher as turmas** (`minhas-turmas.html`) — só depois de ter password própria é que é
   reencaminhado para escolher as turmas que leciona; essa seleção alimenta o painel "Turmas que
   leciono" (`turmas-leciono.html`). O Painel DT (`index.html`) é independente desta seleção — mostra
   sempre, automaticamente, só as turmas de que é realmente diretor (`turmas.diretor_turma_id`), ver
   `app/js/core/permissions.js` (`isDiretorDaTurma`). São dois painéis deliberadamente distintos:
   um para a função de direção de turma, outro para a função de professor de disciplina. Ser DT de
   uma turma dá sempre acesso a ela (`turma.html`, incluindo dar notas), mesmo que essa turma nunca
   tenha sido adicionada à seleção de "Turmas que leciono" — ver `canAccessTurma` e
   `db/add_dt_acesso_avaliacoes.sql`.

Contas que já existiam antes desta mudança (todas na antiga password partilhada) precisam de
ser repostas uma vez para o novo padrão — ver `scripts/reset_teacher_passwords.ps1`.

## O que falta (próximos passos)

- Views de `turma.html`, `alunos.html`, `aluno.html`, `horario.html`, `documentos.html`
  (só o dashboard inicial e o login estão feitos).
- ~~Decidir se `turmas.diretor_turma` passa de texto livre para `diretor_turma_id`~~
  — feito em `db/add_diretor_turma_id.sql` (FK para `professores`, com backfill a
  partir do nome); `diretor_turma` (texto) mantém-se só para apresentação,
  partilhado com o Scriptorium. Depois de correr o ficheiro, confirmar (e corrigir
  à mão se necessário) as turmas que o backfill não conseguiu resolver — ver a
  query no fim do próprio ficheiro.
- Ativar RLS nas tabelas partilhadas (ver `db/rls_exemplo.sql`) — com cuidado para
  não quebrar o Scriptorium.
- **Correr `db/add_dt_acesso_avaliacoes.sql`** no SQL Editor do Supabase — garante que ser DT de
  uma turma dá acesso a ela mesmo sem estar em `professor_turmas` (ver nota no onboarding, acima).
- **Correr, por esta ordem, no SQL Editor do Supabase** (ainda nenhum destes correu em produção):
  `db/add_turma_diretores.sql` (dois professores podem ser DT da mesma turma em simultâneo —
  `turma_diretores`, além do DT principal `diretor_turma_id`), `db/set_co_diretor_9a.sql` (torna a
  Carolina Borges co-DT do 9.ºA, ao lado do Miguel Alain), `db/add_mudar_turma_aluno.sql` (RPC
  `mudar_turma_aluno` — botão "Mudar de turma" em `aluno.html`, já feito no código: fecha a
  matrícula atual, abre uma nova na turma de destino e atualiza `alunos.turma_id`, sem perder
  nenhum dado do aluno; o DT responsável passa a ser automaticamente o(s) DT da turma nova) e
  `db/mudar_turma_francisco_lopes_cardoso.sql` (ação pontual: 10.ºB → 10.ºB1), `db/set_diretores_turma_2.sql`
  (continuação de `db/set_diretores_turma.sql` — resolve `diretor_turma_id` em falta para turmas cujo
  professor só teve conta criada depois desse script) e `db/add_confirmar_sou_dt.sql` (RPC
  `confirmar_sou_dt`/`retirar_me_dt` — checkbox "Sou DT desta turma" em `minhas-turmas.html`: resolve
  no próprio onboarding o problema de `set_diretores_turma_2.sql`, sem precisar de admin a corrigir à
  mão sempre que uma conta é criada; só aceita se o nome do professor constar do `diretor_turma`
  (texto) já registado nessa turma). Enquanto não correrem, `turmas.service.js` degrada sem rebentar
  (ignora `turma_diretores` em falta), mas o botão "Mudar de turma" falha até
  `add_mudar_turma_aluno.sql` ter corrido, e o checkbox "Sou DT desta turma" falha até
  `add_confirmar_sou_dt.sql` ter corrido.
- **Correr `db/add_comentarios_dt.sql`** no SQL Editor do Supabase (v1.4.0) — cria `comentarios_dt`,
  o comentário do DT por aluno e por momento (1.º/2.º P Intercalar e Final, 3.º P Final), fora das
  disciplinas. Escreve-se na secção "Comentários do DT" de `turma.html` (só DT/admin) e sai no
  "Relatório de Avaliação" em PDF desse momento, antes das assinaturas. Até correr, a secção mostra
  um aviso e os relatórios saem como antes, sem o bloco do DT.
