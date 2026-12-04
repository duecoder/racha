# Handoff para sessões do Claude Code na nuvem

Gerado em 2026-12-04 a partir da sessão local. Nenhum valor de secret está neste arquivo; só nomes. O repositório é **público**: nunca coloque segredos, IPs ou dados pessoais aqui.

## 1. Resumo

- Auditoria do setup atual do Racha (Cloudflare Workers + D1).
- Repo preparado para a nuvem: Wrangler fixado, `CLAUDE.md`, MCP de projeto (`.mcp.json`), plugin Cloudflare declarado, hook `SessionStart` para instalar dependências.
- CI/CD por GitHub Actions: `ci.yml` em PR e `deploy.yml` no push para `main`.
- Nada foi feito em produção: sem deploy, sem migration remota, sem mexer em secrets.
- PR: branch `chore/cloud-ready-ci` (o link está na resposta da sessão).

## 2. Ficha do projeto

| Item | Valor |
|---|---|
| Repositório | `duecoder/racha` (público), branch padrão `main` |
| Proteção de branch | PR obrigatório e check `check` verde, aplicada na `main` (admin pode contornar) |
| Worker | `racha` (um só), sem `[env.*]`, sem rotas ou domínio próprio |
| URL de produção | `https://racha.doscria.workers.dev` |
| `account_id` | não está no `wrangler.jsonc`; vem do login local. O ID aparece em `pnpm wrangler whoami` e no painel |
| `compatibility_date` | `2026-12-04` |
| Bindings | `DB` (D1 `racha`, `migrations_dir: migrations`), var `GROUP_NAME`. Sem KV, R2, DO, Queues, Vectorize, AI ou service bindings |
| Assets | Workers Static Assets, SPA fallback, `run_worker_first: ["/api/*"]` |
| Secrets (nomes) | Worker: `GROUP_KEY`. `.dev.vars`: `GROUP_KEY`. Não há `.env` |
| Migrations D1 | hoje manuais: `pnpm run db:migrate:remote`. Existem `0001_init.sql` e `0002_share_weight.sql` |
| Deploy hoje | manual: `pnpm run deploy` (= `vite build && wrangler deploy`). Sem CI antes deste PR |
| Gerenciador | pnpm 10.10.0, Node 22, `pnpm-lock.yaml` |
| Wrangler | 4.171.0, agora fixado exato em `devDependencies` |
| Testes | vitest 4.x; domínio em node, API com `@cloudflare/vitest-pool-workers` e D1 local; cobertura mínima 80% (atual ~98% linhas) |
| `wrangler types` | não usado (o tipo `Env` é escrito à mão em `src/worker/env.ts`) |

### MCP e plugins na máquina local

- MCP de usuário: `github` (stdio, binário local). MCP do projeto `workbench`: `jira` (http) e `obsidian` (`http://127.0.0.1:27123/mcp`, só local).
- Plugins de usuário ativos: `cloudflare@cloudflare` (v1.0.4, que traz o MCP `https://mcp.cloudflare.com/mcp`), `figma`, `warp`. Marketplace do Cloudflare: GitHub `cloudflare/skills`.

## 3. CI/CD escolhido: B (GitHub Actions)

Por quê: há migrations D1, os testes precisam bloquear o deploy e as migrations devem rodar antes do código novo. Workers Builds (A) não cobre bem esse passo.

- `.github/workflows/ci.yml`: em PR, `install`, `typecheck`, `test`, `build`. Sem deploy.
- `.github/workflows/deploy.yml`: em push na `main`, `typecheck`, `test`, `build`, `d1 migrations apply racha --remote`, `wrangler deploy` (via `cloudflare/wrangler-action@v3`, Wrangler 4.171.0). Usa `environment: production`, o que permite exigir aprovação.
- Outros arquivos: `.mcp.json`, `.claude/settings.json`, `CLAUDE.md`, `.nvmrc`, script `pnpm run ci`.

O primeiro merge na `main` vai disparar o deploy. Sem os secrets do GitHub (ação 2) o workflow falha antes de tocar a conta.

## 4. Configuração do ambiente da nuvem do Claude

**Network secret** (token somente leitura, ação 5):

| Campo | Valor |
|---|---|
| Nome | `CLOUDFLARE_API_TOKEN_READONLY` |
| Host | `api.cloudflare.com` |
| Header | `Authorization: Bearer <token>` |

**Allowed domains** (além dos padrões): `api.cloudflare.com`, `mcp.cloudflare.com`, `docs.mcp.cloudflare.com`, `github.com` (marketplace `cloudflare/skills`), `registry.npmjs.org` (pnpm) e `racha.doscria.workers.dev` (para `curl` na produção).

**Variáveis não sensíveis:**
- `CLOUDFLARE_ACCOUNT_ID` = ID da conta (painel, Workers & Pages).
- `CLOUDFLARE_INCLUDE_PROCESS_ENV=true` e `GROUP_KEY=<valor de teste qualquer, diferente do de produção>`, só para `pnpm dev` na nuvem.

**Setup script:** não é obrigatório; o hook `SessionStart` já roda `pnpm install --frozen-lockfile` de forma idempotente. Se preferir script, use `corepack enable && pnpm install --frozen-lockfile`.

Observação: o plugin `cloudflare@cloudflare` já traz o MCP `https://mcp.cloudflare.com/mcp`, igual ao `cloudflare-api` do `.mcp.json`. Se as ferramentas aparecerem duplicadas, remova uma das duas fontes. As URLs foram conferidas na doc oficial em 2026-12-04 (`mcp.cloudflare.com/mcp` e `docs.mcp.cloudflare.com/mcp`). Os servidores específicos de bindings, builds e observability não tiveram a URL confirmada, e o servidor "Code Mode" já cobre esses produtos pela API.

## 5. Ações manuais do dono (numeradas)

1. **Token da Cloudflare para o CI** (My Profile, API Tokens, Create Token, custom), restrito à conta, com: Account / Workers Scripts: Edit; Account / D1: Edit; Account / Account Settings: Read. Não precisa de Zone nem Workers Routes (não há rota própria). Confira os nomes exatos no painel.
2. **Secrets no GitHub**: `CLOUDFLARE_ACCOUNT_ID` já está cadastrado; falta `CLOUDFLARE_API_TOKEN` (`gh secret set CLOUDFLARE_API_TOKEN --repo duecoder/racha`).
3. **Environment `production`**: já criado. Opcional: "Required reviewers" para aprovar cada deploy.
4. **Proteção da `main`**: já aplicada (PR obrigatório e check `check`).
5. **Token somente leitura para a nuvem** (separado do 1): Account / Workers Scripts: Read; Account / Workers Observability: Read; Account / D1: Read; Account / Account Settings: Read. Cadastre-o como network secret no ambiente da nuvem do Claude (seção 4). Atenção: os logs de observability trazem IP, cidade e navegador dos amigos; o `x-group-key` já vem redigido.
6. **Conectores no claude.ai** (opcional): autorizar o Cloudflare MCP se quiser usá-lo fora do Claude Code.
7. **Merge deste PR** só depois do `CLOUDFLARE_API_TOKEN` cadastrado, porque o merge dispara o deploy.

## 6. O que NÃO funciona na nuvem

- `wrangler login` e qualquer comando que dependa do login OAuth local. Alternativa: token por variável de ambiente (somente leitura).
- Deploy, migration remota, `wrangler secret`, `pnpm run export` e `pnpm run destroy`: de propósito, só via CI ou pelo dono.
- `pnpm dev` sem `GROUP_KEY`. Alternativa: as variáveis da seção 4.
- O Vault em `/mnt/dados/vault`, o MCP do Obsidian (`127.0.0.1`), os comandos `/resume`, `/compress`, `/preserve` e o `~/.claude/CLAUDE.md` (inclui as regras do workbench e o RTK). As regras de código necessárias foram copiadas para o `CLAUDE.md` do repo.
- Plugins `figma` e `warp`, o `github-mcp-server` local e o Chrome do sistema usado nos testes de UI (pode não existir na VM; o `pnpm test` não depende dele).
- Antes do merge, a nuvem só enxerga estes arquivos se a sessão for aberta na branch do PR.

## 7. Vault de memória

A proposta e o inventário do Vault ficam fora deste repositório, no próprio vault privado do dono.
