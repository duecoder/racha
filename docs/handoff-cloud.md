# Handoff para sessões do Claude Code na nuvem

Gerado em 2026-12-04 a partir da sessão local. Nenhum valor de secret está neste arquivo; só nomes. O repositório é **público**.

## 1. Resumo

- Auditoria do setup atual do Racha (Cloudflare Workers + D1).
- Repo preparado para a nuvem: Wrangler fixado, `CLAUDE.md`, MCP de projeto (`.mcp.json`), plugin Cloudflare declarado, hook `SessionStart` para instalar dependências.
- CI/CD por GitHub Actions: `ci.yml` em PR e `deploy.yml` no push para `main`.
- Proposta para o Vault de memória (somente investigação, nada migrado).
- Nada foi feito em produção: sem deploy, sem migration remota, sem mexer em secrets.
- PR: branch `chore/cloud-ready-ci` (o link está na resposta da sessão).

## 2. Ficha do projeto

| Item | Valor |
|---|---|
| Repositório | `duecoder/racha` (público), branch padrão `main` |
| Proteção de branch | **não verificado** (sem `gh` autenticado e sem ferramenta MCP para isso). Ver ação manual 4 |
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
2. **Secrets no GitHub** (Settings, Secrets and variables, Actions; ou dentro do environment `production`): `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.
3. **Environment `production`** (Settings, Environments, New environment). Opcional: "Required reviewers" para aprovar cada deploy.
4. **Proteção da `main`** (Settings, Branches, Add rule): exigir PR, exigir o check `check` do CI verde, bloquear push direto. Em repositório público isso é gratuito.
5. **Token somente leitura para a nuvem** (separado do 1): Account / Workers Scripts: Read; Account / Workers Observability: Read; Account / D1: Read; Account / Account Settings: Read. Cadastre-o como network secret no ambiente da nuvem do Claude (seção 4). Atenção: os logs de observability trazem IP, cidade e navegador dos amigos; o `x-group-key` já vem redigido.
6. **Conectores no claude.ai** (opcional): autorizar o Cloudflare MCP se quiser usá-lo fora do Claude Code.
7. **Merge deste PR** só depois das ações 1 a 3, porque o merge dispara o deploy.
8. **Vault** (fora deste repo): ver seção 7, item de segurança.

## 6. O que NÃO funciona na nuvem

- `wrangler login` e qualquer comando que dependa do login OAuth local. Alternativa: token por variável de ambiente (somente leitura).
- Deploy, migration remota, `wrangler secret`, `pnpm run export` e `pnpm run destroy`: de propósito, só via CI ou pelo dono.
- `pnpm dev` sem `GROUP_KEY`. Alternativa: as variáveis da seção 4.
- O Vault em `/mnt/dados/vault`, o MCP do Obsidian (`127.0.0.1`), os comandos `/resume`, `/compress`, `/preserve` e o `~/.claude/CLAUDE.md` (inclui as regras do workbench e o RTK). As regras de código necessárias foram copiadas para o `CLAUDE.md` do repo.
- Plugins `figma` e `warp`, o `github-mcp-server` local e o Chrome do sistema usado nos testes de UI (pode não existir na VM; o `pnpm test` não depende dele).
- Antes do merge, a nuvem só enxerga estes arquivos se a sessão for aberta na branch do PR.

## 7. Proposta do Vault (somente investigação)

**Inventário** (`/mnt/dados/vault`): 188 MB; 414 arquivos fora de `.git` e `.obsidian` (354 `.md`, 25 `.tsx`, 6 `.json`, 4 `.py`, resto menor). 275 `.md` têm frontmatter, 34 usam `[[links]]`, 1 anexo (png/jpg/pdf). Pastas: `AI/` (130, com 129 logs em `AI/sessions`), `resources/` (72), `refinements/` (60), `plans/` (28), `projects/` (23, ignorada no git), `inbox/`, `reviews/`, `notes/`, `agents/`, `scripts/`, `templates/`. Plugins do Obsidian: dataview, obsidian-local-rest-api, templater; há embeddings em `.smart-env`.

**Como é lido e escrito hoje:** direto no filesystem por agentes, pelos scripts `scripts/cpr/agent_context.sh`, `dump_transcript.py` e `resume_context.py`, e pelo MCP do Obsidian (REST local, só `127.0.0.1`).

**Já é um repositório Git** com remoto privado `duecoder/santo-graal`, em dia (último commit de 2026-12-04, branch `main`).

**Sensíveis:** 74 `.md` contêm palavras como senha/token/secret (busca por palavra, não verificado se são valores reais). **Achado de segurança:** `.env` (chave `OBSIDIAN_REST_API_KEY`) e `.mcp.json` estão **versionados e enviados ao remoto**, apesar de estarem no `.gitignore` (foram adicionados antes). A chave só vale para a API local, mas está no histórico. Recomendo rotacionar a chave, rodar `git rm --cached .env .mcp.json` e decidir se vale limpar o histórico.

**Opções:**

| Opção | Prós | Contras |
|---|---|---|
| A) Git privado como fonte da verdade | Já existe; histórico e backup grátis; a nuvem do Claude clona; Obsidian Git sincroniza desktop e celular | Sem MCP: claude.ai web/mobile só lê o que um repo conectado oferece; escrita simultânea gera merge |
| B) Cloudflare nativo (R2/D1 + Worker MCP remoto) | Qualquer IA com MCP remoto lê e escreve; busca sob controle | Sem histórico nativo; reescrever scripts e o fluxo do Obsidian; mais código para manter |
| C) Híbrido (recomendada) | Git continua a fonte da verdade e do histórico; um Worker MCP expõe `search`, `read`, `write`, `append`, `list` via API do GitHub | Um serviço a mais; token do GitHub no Worker |

**Recomendação: C, em duas fases.** Fase 1: A (consertar o `.gitignore` e o `.env`, ligar o Obsidian Git com pull/commit automáticos). Fase 2: Worker MCP.

Para a C: **autenticação** por OAuth (workers-oauth-provider) ou Cloudflare Access na frente do MCP, e um token fine-grained do GitHub com Contents read/write só nesse repo, guardado como secret do Worker. **Conflitos:** logs de sessão são arquivos novos, então não conflitam; edições usam o `sha` da API de contents (falha se mudou) e `append` é atômico por commit. **Backup:** o próprio histórico do Git, mais o GitHub. **Busca:** início por grep sobre a árvore em cache (KV ou R2); depois semântica com Vectorize se valer (já há embeddings em `.smart-env`). **Custo:** Workers, KV e R2 no plano gratuito; GitHub privado grátis; Vectorize só se ativar.

**Plano de migração em etapas** (cada uma com aprovação): 1) limpar o `.env` e o `.mcp.json` e rotacionar a chave; 2) Obsidian Git nos dispositivos; 3) Worker MCP só leitura (`list`, `read`, `search`) com OAuth; 4) liberar `append` e `write` com checagem de `sha`; 5) conectar no claude.ai e no Claude Code; 6) busca semântica, se fizer falta.

**Perguntas em aberto:** o repo `santo-graal` deve continuar privado e único? Os arquivos `.tsx`, `.py` e `.json` dentro do vault devem ficar? Quais pastas a nuvem pode escrever (só `AI/sessions` e `inbox`)? Quer busca semântica ou basta texto? Os 74 arquivos com palavras sensíveis precisam de revisão antes de qualquer exposição?
