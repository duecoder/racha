# Racha

App web para um grupo de amigos dividir despesas, no estilo Splitwise, com identidade própria. Vários grupos por conta, moeda BRL, em evolução contínua como produto. Nasceu para uma viagem curta, mas hoje os dados são duradouros; o JSON pode ser exportado a qualquer momento.

Um Cloudflare Worker (Hono) serve o front (Workers Static Assets) e a API em `/api/*`, com dados no D1.

Principais recursos: grupos com convite por link, despesas (divisão igual, por valores, por pesos ou por itens da nota), acertos com saldos e simplificação de dívidas, listas de compras e eventos, e um back-office para quem administra o app.

## Rodar local

```bash
pnpm install
cp .dev.vars.example .dev.vars
pnpm dev
```

Edite `.dev.vars` e preencha `AUTH_PEPPER` (mínimo de 16 caracteres) e, para entrar, `GOOGLE_CLIENT_ID` ou `SMTP_USER`/`SMTP_PASS`. O `pnpm dev` aplica as migrations no D1 local e sobe front e Worker juntos em `http://localhost:5173`.

Outros comandos: `pnpm test` (testes + cobertura mínima de 80% em `src/shared` e `src/worker`), `pnpm typecheck`, `pnpm build`.

## Deploy

No dia a dia o deploy é feito só pelo CI (veja "Ambientes e fluxo de branches"). Os passos abaixo valem para montar um ambiente novo do zero, com o Wrangler logado (`pnpm wrangler whoami`).

1. `pnpm wrangler d1 create racha` e copiar o `database_id` para `wrangler.jsonc`.
2. `pnpm run db:migrate:remote`
3. `pnpm wrangler secret put AUTH_PEPPER`, `SMTP_USER`, `SMTP_PASS` e `ADMIN_EMAILS` (digite o valor quando o prompt pedir) e coloque o `GOOGLE_CLIENT_ID` em `vars`.
4. `pnpm run deploy` (build + `wrangler deploy`, imprime a URL).

## Ambientes e fluxo de branches

| Ambiente | Branch | Worker | D1 | URL |
|---|---|---|---|---|
| Dev | `develop` | `racha-dev` | `racha-dev` | https://racha-dev.doscria.workers.dev |
| Produção | `main` | `racha` | `racha` | https://racha.doscria.workers.dev |

Fluxo: branch de feature, PR para `develop` (o `ci.yml` roda), merge faz deploy no `racha-dev` (`deploy-dev.yml`), validação no preview, depois PR de `develop` para `main` (o `ci.yml` roda) e o merge faz deploy em produção (`deploy.yml`). Um push em `develop` nunca dispara o deploy de produção.

O build do dev usa `CLOUDFLARE_ENV=dev` (o plugin do Vite aplica o ambiente no build e o `wrangler deploy` usa a config gerada em `dist/`). Os secrets do dev (`AUTH_PEPPER`, `SMTP_USER`, `SMTP_PASS`, `ADMIN_EMAILS` e `ADMIN_KEY`) são do Worker `racha-dev` (`pnpm wrangler secret put AUTH_PEPPER --env dev`), definidos só pelo dono, com valores diferentes da produção. No GitHub, o environment `development` guarda `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID`.

Migrations: só aditivas e numeradas. Como o dev vai na frente, a mesma migration roda primeiro no dev e depois na produção; nunca edite uma migration já aplicada.

## Grupos e convites

Cada pessoa entra com Google ou com o código enviado por e-mail e vê a lista "Seus grupos" (`#/`). O grupo antigo virou o grupo "Praia". Quem tem um só grupo cai direto nele.

- Criar grupo: quem cria é o dono. O dono renomeia o grupo, troca a foto, arquiva (somente leitura), remove quem não tem despesas e define outros donos. Sempre sobra pelo menos um dono.
- Convite: qualquer pessoa do grupo gera e revoga convites. O link é `https://<url>/#/convite/<token>`. O servidor guarda o SHA-256 do token e uma cópia cifrada com o `AUTH_PEPPER`, por isso o link pode ser copiado de novo depois (sem `AUTH_PEPPER` válido, só aparece ao ser gerado). Quem abre faz login e entra: se o grupo tem pessoas ainda sem conta, escolhe "Quem é você?" ou "Sou novo". Revogar o link o invalida.
- Sair: quem é membro pode sair se não tiver saldo nem lançamentos.
- Cada pessoa só edita o que criou; admins (`ADMIN_EMAILS`) podem tudo em qualquer grupo e são os únicos que criam pessoas sem conta.
- Limites: 30 pessoas por grupo, 20 grupos por pessoa, 5 grupos criados por hora, 10 convites ativos por grupo.

A API de dados fica em `/api/groups/:id/...`; a lista e a criação em `/api/groups`; convites em `/api/invites/:token` e `/join`.

## Listas de compras e eventos

Na aba Listas de cada grupo:

- Eventos (por exemplo uma viagem) reúnem listas de compras; listas sem evento ficam na aba Listas. Dá para criar um evento a partir de um modelo pronto, e de novo depois de arquivar o anterior.
- Cada item tem categoria, quantidade (ou "A definir"), unidade, observação, responsáveis e compras com quantidade e preço. O status (pendente, parcial, comprado, já temos, cancelado) é calculado.
- Modo compra: escolha quem está pagando, informe quantidade e preço de cada item e finalize com o total da ida.
- "Adicionar ao Racha" lança as compras da lista como despesas, uma por pagador, divididas por igual entre as pessoas escolhidas. Compras já lançadas não podem mais ser editadas.
- Dono do grupo arquiva e exclui eventos e listas. Grupo arquivado é somente leitura.
- Limites: 30 eventos por grupo, 60 listas por grupo, 300 itens por lista, 50 compras por item.

A API fica em `/api/groups/:id/shopping`.

## Exportar e encerrar

```bash
GROUP_URL=https://racha.<subdominio>.workers.dev ADMIN_KEY=<chave> pnpm run export
pnpm run destroy
```

`export` salva `exports/racha-<data>.json` (ignorado pelo git). `destroy` apaga o Worker e o banco, pedindo confirmação em cada um. Também dá para baixar o JSON pelo menu do app.

## Limites do plano gratuito (conferidos na doc da Cloudflare em 2026-12-04)

| Recurso | Limite gratuito |
|---|---|
| Worker | 100 mil requisições/dia, 10 ms de CPU por requisição |
| Static Assets | requisições gratuitas e ilimitadas |
| D1 | 5 GB, 5 milhões de linhas lidas/dia, 100 mil linhas escritas/dia |

Sem cartão cadastrado não há cobrança: se um limite estourar, a requisição falha até 00:00 UTC.

## Back-office

**No app:** quem está em `ADMIN_EMAILS` vê o item Back Office no menu (`#/admin`), com cinco abas: Visão geral (requisições, erros, latência, métricas da Cloudflare e totais do app, incluindo eventos, listas e valores de compras), Contas (busca, adicionar a grupo vinculando a uma pessoa existente, deslogar, excluir), Grupos (arquivar e reativar, excluir e restaurar), Listas (eventos e listas de todos os grupos, com itens, gasto e valor lançado; arquivar, excluir, restaurar e mover lista de evento) e Segurança (bloqueios por tentativas). As rotas ficam em `/api/backoffice/*` e só respondem para admins logados (senão 404).

**Por chave:** rotas `/api/admin/*` com o cabeçalho `X-Admin-Key`. Defina o secret uma vez, com um valor aleatório de 32 caracteres ou mais (por exemplo `openssl rand -hex 24`): `pnpm wrangler secret put ADMIN_KEY`. Sem ele as rotas respondem 503. O secret aceita várias chaves separadas por vírgula (cada uma com 32 caracteres ou mais; entradas menores são ignoradas), para adicionar ou trocar uma chave sem derrubar as outras: rode o `secret put` de novo com a lista completa.

- `GET /api/admin/stats`: grupos, pessoas, lançamentos, contas e clientes bloqueados. `GET /api/admin/groups`: lista de grupos. `GET /api/admin/export`: todos os grupos, com as listas de compras.
- `GET /api/admin/locks`: clientes com falhas e tempo restante de bloqueio.
- `DELETE /api/admin/locks`: libera todos. `DELETE /api/admin/locks/:prefixo`: libera um (prefixo de 6 a 32 caracteres do id mostrado em `/locks`).
