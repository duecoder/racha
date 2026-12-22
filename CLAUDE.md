# Racha

App web para um grupo de amigos dividir despesas (estilo Splitwise, identidade própria). Vários grupos (o antigo virou "Praia"), moeda BRL, PT-BR. É um produto em evolução, no ar de forma contínua (nasceu para uma viagem de 10 dias, mas passou disso): os dados são duradouros, então mudanças pensam em compatibilidade, migração segura e qualidade de produto, não em solução descartável. Exportar o JSON continua existindo como recurso, não como fim de vida.

Produção: https://racha.doscria.workers.dev (Worker `racha`, banco D1 `racha`).

## Arquitetura

Um Cloudflare Worker (Hono + zod) serve o front (Workers Static Assets) e a API JSON em `/api/*`, com dados no D1. Front e API na mesma origem, sem CORS.

- `src/shared`: domínio puro (dinheiro, divisão igual/valores/pesos, saldos, simplificação de dívidas). Sem dependências de runtime.
- `src/worker`: API (`index.ts`, `groupApi.ts`, `data.ts`, `groups.ts`, `accounts.ts`, `users.ts`, `session.ts`, `auth.ts`, `db.ts`, `entries.ts`, `schemas.ts`, `state.ts`, `errors.ts`, `shopping.ts`, `shoppingApi.ts`). SQL direto via binding `env.DB`, sem ORM.
- `src/client`: React 19 + Tailwind v4 + lucide-react. Roteamento por hash. Sem biblioteca de componentes (Select, DatePicker, Sheet, Popover são próprios).
- `migrations/`: SQL do D1 (`0001_init` a `0020_shopping_template_reuse`). Só mudanças aditivas.
- `test/shared` (vitest, node) e `test/worker` (`@cloudflare/vitest-pool-workers` com D1 local).
- `DECISIONS.md`: decisões tomadas. Leia antes de mudar comportamento.

## Bindings e variáveis

- `DB`: D1 `racha`.
- `GROUP_NAME`: var em `wrangler.jsonc`.
- `GOOGLE_CLIENT_ID`: var pública (ID do cliente OAuth do Google Identity Services, sem client secret).
- Secrets, só o dono define; nunca gere, leia, grave ou registre os valores: `AUTH_PEPPER` (mínimo 16 caracteres; HMAC dos códigos e hash de IP; sem ele o login por e-mail responde 503), `SMTP_USER` e `SMTP_PASS` (Gmail com senha de app, porta 465), `ADMIN_EMAILS` (e-mails admin separados por vírgula; também recebem os feedbacks, e sem nenhum `POST /api/me/feedback` responde 503), `ADMIN_KEY`.
- Acesso: todas as rotas exigem sessão (cookie `racha_session`). Mudanças exigem o cabeçalho `X-Requested-With`.
- Rotas: dados em `/api/groups/:gid/...` (state, entries, members, presence, export, invites, leave, archive); só membro do grupo ou admin do app entra (senão 404). Lista/criação em `/api/groups`, convites em `/api/invites/:token` (prévia) e `/join`. Grupo arquivado é somente leitura (409 `group_archived`). O `members.name_key` dos grupos novos é `group_id:chave` (ver DECISIONS.md, Onda 4). Pessoa sem conta só o admin cria (`POST /groups/:gid/members`).
- Cliente: rotas `#/` (grupos), `#/g/:id[/atividade|/pessoas|/despesa/..|/acerto/..|/config]`, listas de compras em `#/g/:id/listas/...`, `#/convite/:token`, `#/perfil`, `#/novo`.

## Comandos

Gerenciador: pnpm, Node 22.

- `pnpm dev`: aplica migrations no D1 local e sobe front + Worker. Precisa de `.dev.vars` (copie `.dev.vars.example`) ou das mesmas variáveis com valores de teste via `CLOUDFLARE_INCLUDE_PROCESS_ENV=true`.
- `pnpm typecheck`, `pnpm test` (cobertura mínima de 80% em `src/shared` e `src/worker`), `pnpm build`, `pnpm run ci` (os três).
- `pnpm run db:migrate:remote`, `pnpm run deploy`, `pnpm run export`, `pnpm run destroy`: operam em produção. Veja a regra abaixo.

## Deploy

**Deploy acontece só via CI**: o dev (`racha-dev`) no push em `develop` (`deploy-dev.yml`) e a produção no merge para `main` (`.github/workflows/deploy.yml`: typecheck, testes, build, migrations D1, `wrangler deploy`). Não rode `pnpm run deploy`, `db:migrate:remote`, `wrangler secret ...` nem `destroy` a partir de sessões do agente. Fluxo: branch, PR (o `ci.yml` roda), merge.

## Back-office

Rotas `/api/admin/*` (produção `https://racha.doscria.workers.dev`, dev `https://racha-dev.doscria.workers.dev`) com o cabeçalho `X-Admin-Key`. Em sessões na nuvem a chave vem da variável de ambiente `RACHA_ADMIN_KEY`: use `curl -H "X-Admin-Key: $RACHA_ADMIN_KEY" ...` e nunca imprima, grave, comite ou registre o valor. Se a variável não existir, peça ao dono em vez de gerar uma chave.

## Convenções de código

- TypeScript `strict`. Sem comentários no código, a menos que o usuário peça.
- Nunca imports inline: sempre no topo do arquivo. Remover imports não usados.
- Dinheiro sempre em centavos inteiros. Nunca float para valor monetário.
- Preferir `getFirst()` a `get(0)` quando houver coleção sequenciada.
- Testes seguem as mesmas regras e mantêm a cobertura mínima.
- Commits curtos, um por passo, em inglês, formato `type(scope): message`.
- Nunca commitar segredos. `.dev.vars` e `.wrangler/` ficam fora do git.

## Cuidados

- Mudanças de schema: só `ADD COLUMN`/tabelas novas via nova migration numerada, nunca recriar tabela com dados.
- O plugin Cloudflare do Vite só aceita uma instância de `vite dev` por projeto.
- Testar UI sem servidor: servir `dist/client` estático e simular `/api/*` no Playwright.
- O repositório é público: nada sensível em arquivos, logs, commits ou PRs.
