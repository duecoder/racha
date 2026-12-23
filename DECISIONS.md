# Decisões

- `MemberBalance` expõe também `paidExpenses` e `consumedExpenses` (só despesas, sem acertos) além de `paid`, `consumed` e `net`. A tela mostra os dois primeiros; o saldo usa tudo.
- `vitest` fixado em 4.x porque `@cloudflare/vitest-pool-workers` exige `^4.1`.
- Nos testes do Worker, `compatibilityDate` é sobrescrita para `2026-08-01`, pois o `workerd` embutido na pool não aceita datas mais novas. O `wrangler.jsonc` usa `2026-12-04`.
- Erros de zod (formato) retornam `400`; limites de negócio (tamanho de nome/descrição, faixa de valor, máximo de pessoas e lançamentos) retornam `422`; regras da divisão e referências inexistentes retornam `400`.
- Em divisão por valores exatos, partes zeradas não são gravadas em `entry_shares`. Na divisão igual, todas as partes são gravadas (inclusive zero, se o valor for menor que o número de pessoas).
- Um lançamento pode trocar de tipo (despesa para acerto) via `PUT`; as colunas não usadas ficam `NULL`.
- Validação do código: `GET /api/state` (200 ou 401), sem rota extra.
- Fechar sheet usa `history.back()` quando foi aberta dentro do app, senão troca a rota para a aba de origem.
- Acertos abrem em sheet própria (`#/acerto/:id`) para editar ou excluir.
- Confirmação de exclusão fica no rodapé da própria sheet, sem modal empilhado.
- O invite é `#k=` e o hash é limpo logo após validar.
- Sem transições fora de sheet, drawer, modal e toast; skeleton e ícone de atualizar não animam.
- Limites do plano gratuito conferidos na doc da Cloudflare em 2026-12-04 (ver README).
- O E2E local rodou com um código de teste passado só pelo ambiente do processo (`CLOUDFLARE_INCLUDE_PROCESS_ENV`), sem gravar `.dev.vars`.
- Terceiro modo de divisão "Pesos" (pedido de um amigo): cada pessoa tem um peso inteiro (ex.: dias na casa) e paga `valor * peso / soma`, com os centavos que sobram indo para os maiores restos (desempate por id). Pesos de 0 a 10.000, pelo menos um maior que zero.
- Pesos ficam em `entry_shares.weight` (migration 0002, só `ADD COLUMN`, sem recriar tabela, para não arriscar dados). A `split_mode` gravada continua `exact`, pois o CHECK original não aceita outro valor; ao ler, partes com peso viram `splitMode: 'weights'`.
- "Sair" agora limpa também a pessoa escolhida; o botão fica na barra lateral ao lado do nome no desktop e no menu no celular.
- Seletores nativos (`<select>` e `<input type="date">`) foram trocados por `Select` e `DatePicker` próprios, em popover via portal, no estilo do app e com teclado (setas, Enter, Esc). Sem biblioteca de componentes, mantendo a decisão original; o campo de data nativo também estourava a largura no celular.
- Fluxo de deploy validado em 2026-12-04: PR com `ci.yml` verde e merge em `main` disparando `deploy.yml` (typecheck, testes, build, migrations D1 e `wrangler deploy`).
- Limite de tentativas do código: 5 códigos errados bloqueiam o cliente por 2 horas (429 com `Retry-After`), inclusive para o código certo. O cliente é o IP (`CF-Connecting-IP`) guardado só como hash em `auth_attempts` (migration 0003). Requisições sem código não contam, falhas somem após 2 horas e um acerto zera o contador. Para liberar alguém, apagar a linha da tabela. Limitação: amigos atrás do mesmo IP (CGNAT) dividem o contador.
- Back-office em `/api/admin/*`, fora do código do grupo, com o secret próprio `ADMIN_KEY` (mínimo de 32 caracteres, cabeçalho `X-Admin-Key`). Sem o secret, responde 503. Chave errada tem o mesmo limite de 5 tentativas e 2 horas, em contador separado do grupo. Rotas: `GET /stats`, `GET /locks` (só os 8 primeiros caracteres do id do cliente), `DELETE /locks` (libera todos) e `DELETE /locks/:prefixo`.
- O `ADMIN_KEY` é definido só pelo dono (`wrangler secret put ADMIN_KEY`), nunca pelo agente. O agente usa a chave por credencial injetada no proxy (`request_credential`), sem ver o valor.
- `ADMIN_KEY` aceita uma lista de chaves separadas por vírgula; qualquer uma autentica, entradas com menos de 32 caracteres são ignoradas e sem nenhuma válida o back-office responde 503. O contador de falhas é um só para a lista. Com uma única chave o comportamento é o de antes.
- Ambiente de dev separado para validar o redesign sem tocar na produção: Worker `racha-dev` (`https://racha-dev.doscria.workers.dev`) e D1 `racha-dev` (id `146135a7-154d-404c-a5df-5dc2cddc7fc5`), definidos em `env.dev` no `wrangler.jsonc`, com bindings redefinidos porque não são herdados.
- Fluxo `feature` para `develop` (deploy no dev) para `main` (deploy em produção). O deploy do dev usa `CLOUDFLARE_ENV=dev vite build` e `wrangler deploy` pela config gerada em `dist/`; as migrations do dev rodam com `d1 migrations apply racha-dev --remote --env dev`.
- `GROUP_KEY` e `ADMIN_KEY` do dev são secrets do Worker `racha-dev`, definidos só pelo dono e diferentes dos de produção.
- Redesign visual com referência em apps financeiros (Binance): fundo preto neutro `#0b0e11`, superfícies `#14181d`/`#1e2329`, amarelo `#fcd535` só como acento, verde `#0ecb81` e vermelho `#f6465d` para saldos. Cartão de saldo grande com ações rápidas (Despesa, Acerto, Convidar), listas planas com valor assinado à direita, botões em pílula, navegação inferior com botão central de nova despesa (substitui o FAB). Fonte `Inter` com fallback para a do sistema (sem arquivo de fonte embutido).
- Avatar: foto opcional por pessoa, só `ADD COLUMN members.avatar` (migration 0004). O cliente recorta quadrado, reduz para até 128px e envia JPEG como data URL (limite de 14.000 caracteres) em `PUT /api/members/:id/avatar`; `DELETE` remove. A imagem vai dentro de `members[].avatar` no estado e no export, sem bucket R2. Só a própria pessoa troca a foto na interface; a API não distingue quem chama, como no renomear.
- Presença: `POST /api/presence {memberId}` grava `members.last_seen` (epoch em segundos) e devolve os ids vistos nos últimos 100s. O cliente envia a cada 45s só com a aba visível e quando ela volta a ficar visível. Fica de fora do estado e do export. Bolinhas online ao lado do botão de atualizar (até 2 avatares + "+N"); abaixo de 400px o wordmark some para dar espaço.
- Foto da nota em despesa: fica no D1 em `entry_receipts` (migration 0005, `entry_id` único, imagem como data URL), fora do `GET /api/state`, que só marca `hasReceipt` na despesa. A imagem é lida sob demanda em `GET /api/entries/:id/receipt`. O cliente reduz para no máximo 1600px de lado maior em JPEG (limite de 700.000 caracteres; a rota `PUT /api/entries/:id/receipt` aceita corpo de até 800 KB, as demais seguem em 16 KB). Salvar a despesa e enviar a nota são duas chamadas: se a nota falhar, a despesa fica salva e o app avisa. Excluir a despesa apaga a nota. A nota não entra no export JSON (só `hasReceipt`).
- OCR roda no navegador, sem enviar a foto a terceiros: `tesseract.js` com o idioma `eng` (suficiente para números e para TOTAL/SUBTOTAL), carregado só ao ler uma nota (`import()` dinâmico em `ReceiptTools`, exceção consciente à regra de imports no topo, para não pesar o bundle inicial). Os arquivos pesados (worker, núcleos WASM `*-lstm.wasm.js` e `eng.traineddata.gz`, ~15 MB no total, ~3 MB baixados por aparelho) são copiados do `node_modules` por um plugin do Vite para `dist/client/ocr/`, então o deploy não depende de CDN.
- Leitura do texto em `src/shared/receipt.ts`: linhas com TOTAL, VALOR A PAGAR ou A PAGAR valem como total (o maior vence, para incluir taxa de serviço); SUBTOTAL, DESCONTO, TROCO, VALOR PAGO, DINHEIRO, CARTÃO, tributos e CNPJ/CPF ficam de fora. Sem total, os valores detectados vão para a soma desmarcados, para a pessoa escolher. Total achado e valor ainda zerado: preenche sozinho; senão, botão "Usar".
- Nomes dos itens: o interpretador limpa códigos, quantidades e preço unitário, usa a linha anterior quando o preço vem sozinho na linha seguinte e acha o nome do estabelecimento. A descrição da despesa nunca é sugerida a partir da nota: é sempre digitada pela pessoa (decisão de 2026-12-15, substitui a sugestão anterior).
- "Somar valores" é um painel dentro da própria sheet (sem modal empilhado): digita o valor, Enter ou + adiciona, marca ou desmarca itens, "Usar R$ X" preenche o valor da despesa.
- Recebedor prioritário: opção por pessoa (`members.priority_receiver_id`, migration 0006, `PUT /api/members/:id/priority {receiverId|null}`; nunca a própria pessoa). Em `simplifyDebts`, antes do cálculo normal, cada devedor com prioridade paga ao recebedor `min(sua dívida, o que o recebedor ainda tem a receber)`, ou seja, o maior valor possível; o que sobrar segue a simplificação de sempre (maior com maior). Se o recebedor prioritário não tem a receber, a regra é ignorada. Com vários devedores apontando para o mesmo recebedor, o maior devedor tem a preferência (desempate por id). Qualquer pessoa pode definir a prioridade de qualquer outra na aba Pessoas, como no renomear. Os saldos não mudam, só quem paga a quem em "Como acertar".
- Cenários de teste do recebedor prioritário: definidos como dados puros em `src/shared/scenarios.ts` (membros, gastos, prioridades e acertos esperados) e cobertos por `test/shared/scenarios.test.ts` e `test/worker/seed.test.ts`. Para ver no dev, as rotas de back-office `GET /api/admin/seed`, `PUT /api/admin/seed/:cenario` e `DELETE /api/admin/seed` carregam e removem um cenário (e `DELETE /api/admin/seed/all` apaga todas as pessoas e lançamentos do dev) (pessoas e lançamentos com o sufixo "(teste)"; só um por vez, o novo substitui o anterior). Exigem `X-Admin-Key` e só existem com `SEED_ENABLED=true`, definido apenas em `env.dev` do `wrangler.jsonc`; em produção respondem 404. Os dados de teste se somam aos reais do dev, e a resposta avisa (`otherData`) quando há mistura.

## Evolução: contas, grupos e itens da nota (planejado, só no dev)

- Contas obrigatórias: sem conta não se usa o app. Login principal com Google (Google Identity Services, ID token validado no Worker, escopos `openid email profile`, sem client secret). Alternativa: e-mail com código (OTP) sem senha. As duas formas se unem pelo e-mail verificado. O Client ID do Google é público e vai como `var` em `env.dev`.
- OTP: 6 dígitos, guardado só como hash, validade de 10 minutos, 5 tentativas, limite de envio por e-mail e por IP. Envio por SMTP de um Gmail dedicado ao app (senha de app), via TCP do Worker; secrets `SMTP_USER` e `SMTP_PASS` definidos só pelo dono.
- Sessão: cookie `HttpOnly`, `Secure`, `SameSite=Lax`, token aleatório guardado como hash em `sessions`, validade de 90 dias renováveis.
- Admin do app: e-mails em `ADMIN_EMAILS` (secret, lista separada por vírgula). Sem papéis dentro do grupo além do dono que criou.
- Grupos: `groups`, `group_members` (é o `members` atual com `group_id` e `user_id`, mesmos ids, então `entries`/`entry_shares` e o cálculo de saldos não mudam) e `group_invites`. Migration só aditiva: cria o grupo "Praia" e põe nele todos os membros e lançamentos existentes.
- Sem pessoas sem conta: para entrar é preciso cadastrar. Na primeira vez após o login, a pessoa escolhe qual nome da Praia é dela e a conta é ligada a esse membro. O `GROUP_KEY` deixa de valer.
- Convite: link aberto, sem aprovação por entrada. Qualquer pessoa do grupo gera, vê, copia e revoga convites (e o admin do app).
- Permissões: cada pessoa edita e exclui só as despesas que criou; despesas antigas sem criador podem ser editadas por quem as pagou; admins do app editam qualquer uma.
- Moeda: campo no grupo, apenas BRL por ora.
- Itens da nota: `entry_items` e `entry_item_shares`; cada item é dividido igualmente entre as pessoas marcadas (sem quantidades por item). Taxa de serviço e desconto são rateados proporcionalmente ao consumo de cada pessoa. Os `entry_shares` passam a ser derivados dos itens. UX: todos marcados por padrão, atalhos Todos/Só eu/Copiar do anterior, modo pincel e itens sem ninguém bloqueiam salvar.
- Leitura de nota: comparar heurística local, Workers AI e Claude com visão em notas reais antes de decidir; item ilegível vira "Item ilegível" editável. Enviar a foto a terceiros exige atualizar a política de privacidade antes.
- Páginas `/privacidade` e `/termos` são HTML estático em `public/`, exigidas para publicar a tela de consentimento do Google.
- Ondas: 1) teste do OCR; 2) itens da nota e atribuição; 3) contas e login; 4) grupos, migration da Praia e convites; 5) acabamento (LGPD, exclusão de conta, ajustes). Tudo só no dev até autorização.

### Onda 2: itens da nota (implementada)

- `parseReceiptItems(text)` devolve itens `{name, cents}`, taxa de serviço, desconto, total e estabelecimento. O nome sai do texto antes do primeiro valor da linha, sem quantidade, unidade (UN, KG, CX...) ou código; sem nome legível usa a linha anterior ou "Item ilegível" com o valor mantido. Percentuais não contam como dinheiro. Depois da linha de total só entram ajustes. O `parseReceiptText` antigo segue no painel "Somar valores" quando a foto não rende itens.
- Contrato: `split: {mode:'items', items:[{name, amount, memberIds}], serviceFee, discount}`. O valor enviado é ignorado: o servidor grava o total de `splitItems`. Ids dos itens são UUID do servidor.
- Banco (migration 0007): `entry_items`, `entry_item_shares`, `entries.service_fee` e `entries.discount`. `entries.split_mode` continua gravando `exact` (CHECK original); a existência de itens define `splitMode: 'items'` na leitura. `entry_shares` é derivada dos itens.
- Limites: nome do item até 60 caracteres, até 80 itens, corpo de 128 KB só em `POST/PUT /entries`.
- UI: quarto segmento "Itens", foto da nota abre direto a lista, todos marcados por padrão, atalhos Todos/Só eu/Copiar do anterior, modo pincel, item sem ninguém bloqueia salvar, "Usar 10%" na taxa, resumo por pessoa conferindo com o total da nota.
- Pendente: ajustar a heurística com notas reais fotografadas.

### Onda 3: contas e login (implementada)

- Login com Google: ID token RS256 validado com JWKS em cache (refetch se o `kid` for desconhecido), conferindo `iss`, `aud`, `exp` (60 s de tolerância) e `email_verified`. Secundário: código por e-mail. As duas formas se unem pelo e-mail verificado.
- OTP: 6 dígitos, HMAC-SHA256 com `AUTH_PEPPER`, 10 minutos, 5 tentativas por código. Envio: 1 a cada 30 s e 5 por hora por e-mail, 10 por hora por IP (hash). Resposta genérica. Só código inexistente, expirado ou esgotado conta para o bloqueio do IP (5 falhas, 2 horas).
- Sessão: cookie `racha_session` (`HttpOnly`, `SameSite=Lax`, `Secure` fora de http), token de 32 bytes guardado como SHA-256, 90 dias, renovada quando faltam menos de 30. Mudanças exigem `X-Requested-With` e `Origin` da mesma origem.
- `GROUP_KEY` foi removido; toda rota de dados exige sessão. `/api/admin/*` segue só com `X-Admin-Key`. Novo `GET /api/admin/export`, usado por `pnpm run export`.
- Vínculo ao histórico: `POST /api/me/claim {memberId | newName}` (atômico, 409 se já tem dono ou se a conta já tem membro). `members.user_id` com índice único parcial.
- Permissões: criador, ou pagador (`from_id` em acertos) nos lançamentos antigos sem criador, ou admin. Membros sem dono podem ser editados por qualquer conta; com dono, só pelo dono ou admin. O estado devolve `canEdit` e `claimed`, nunca ids de usuário nem e-mails.
- Foto: `users.avatar` e `users.avatar_google` (128 px, ou 96 px se passar de 14.000 caracteres, só de `*.googleusercontent.com`). A do Google só vira `avatar` quando ambos estão vazios, e ao vincular a conta a um membro que já tem foto, a do membro vence a que veio do Google automaticamente (só vale a foto que a própria pessoa escolheu em cima disso); logins seguintes só atualizam `avatar_google`. "Usar a foto do Google" no perfil copia de volta.
- Excluir conta: apaga sessões, códigos, e-mail e foto; o membro vira "Ex-participante xxxx" e as despesas e saldos ficam.
- Admin do app: `ADMIN_EMAILS` (secret), exposto como `isAdmin`.
- Envio de e-mail por `worker-mailer` (`cloudflare:sockets`, sem `nodejs_compat`), atrás da interface `Mailer`. Ainda sem teste real contra o Gmail.

### Onda 4: grupos (implementada)

- Migration `0009_groups` (só aditiva): tabelas `groups` e `group_invites`; `members.group_id`, `members.role` e `entries.group_id`. O backfill cria o grupo `praia` (id fixo, `created_by_user` NULL, então só admin do app o gerencia) e atribui todos os membros e lançamentos existentes a ele. `INSERT OR IGNORE` e `UPDATE ... WHERE group_id IS NULL` tornam o backfill reexecutável.
- Unicidade de nome por grupo sem recriar tabela: `members.name_key` continua com o UNIQUE inline global. Membros de grupos novos gravam `name_key = group_id || ':' || nameKey(nome)`; os da Praia (`LEGACY_GROUP_ID`) mantêm a chave antiga, que nunca colide com a forma prefixada. Todos os pontos que gravam a chave usam `memberKey(groupId, nome)` (inclusive `updateUserName`, em SQL).
- Um membro por usuário por grupo: `DROP INDEX idx_members_user` e `CREATE UNIQUE INDEX idx_members_group_user ON members(group_id, user_id) WHERE user_id IS NOT NULL`, mais índice comum em `members(user_id)`, `members(group_id)` e `entries(group_id, date, created_at)`.
- Dono é `members.role = 'owner'` do próprio grupo (quem criou). `groups.created_by_user` é informativo. Admin do app (ADMIN_EMAILS) pode tudo em qualquer grupo, sem precisar ser membro. Ao excluir a conta, o membro vira ex-participante (role `member`) e `created_by_user` dos grupos e convites é zerado.
- Acesso: middleware do `/groups/:gid` carrega o grupo e o membro do usuário e injeta o `Viewer` com o `memberId` daquele grupo. Não membro recebe 404 (não revela que o grupo existe). Grupo arquivado: tudo que não é GET responde 409 `group_archived`, exceto `unarchive` e `presence`.
- Todas as queries (estado, saldos, presença, lançamentos, itens, notas, membros) filtram por `group_id`; ids de pessoa em despesas, prioridade e recebedor só valem se forem do grupo.
- Convite: token de 24 bytes aleatórios (48 hex); o SHA-256 vai ao banco e, quando há `AUTH_PEPPER` válido, uma cópia cifrada (`token_sealed`, migration posterior) permite copiar o link de novo depois; sem o pepper o link só aparece ao ser gerado. Sem expiração; até 10 ativos por grupo; revogação por `revoked_at`. Prévia e entrada exigem login. Token inválido ou revogado conta como falha no contador de `attempts.ts` (5 falhas, 2 horas de bloqueio, chave separada `invite:`). Sucesso zera o contador.
- Entrada: `{memberId}` reivindica um membro sem dono do grupo (atômico; preserva a regra de foto do membro sobre a do Google adotada automaticamente); `{newName}` cria membro com o nome da conta, com desempate por sufixo (`Ana 2`, `Ana 3`). Já ser membro: 409 `already_member`. O antigo `POST /me/claim` foi removido; o vínculo agora é só por convite.
- Sem pessoas sem conta para usuários comuns: `POST /groups/:gid/members` é só do admin do app (legado e testes). `GET /api/auth/me` deixou de trazer `memberId`; o cliente chama `GET /api/groups`.
- Remover membro (dono ou admin) e sair (membro): só sem despesas, acertos nem partes (`DELETE ... WHERE NOT EXISTS`, atômico, 409 `member_has_entries`). Na saída a mensagem diferencia saldo diferente de zero (pede acerto) de ter apenas lançamentos. O dono não sai nem é removido (409); para encerrar, arquiva. A remoção limpa o recebedor prioritário de quem apontava para a pessoa.
- Limites (`LIMITS`): 30 pessoas por grupo, 20 grupos por usuário (422 `too_many_groups`), 5 grupos criados por hora por usuário (429, contado em `groups.created_at`).
- Saldo na lista de grupos é calculado em SQL (pago menos consumido, com acertos), sem carregar cada grupo.
- Back-office: seed e wipe operam no grupo `seed` (criado sob demanda) ou no informado por `?group=`; `GET /admin/groups`; `GET /admin/export` devolve `{exportedAt, groups: [...]}` com todos os grupos (o `scripts/export.mjs` foi adaptado). `GET /admin/stats` ganhou `groups`.
- Cliente: rotas `#/` (lista), `#/g/:id/...`, `#/convite/:token`, `#/novo`, `#/perfil`. O último grupo fica em `localStorage` (`racha.group`); na primeira entrada, com um único grupo (ou o último aberto) vai direto, e o botão de trocar de grupo leva a `#/`. O convite link só mostra o token ao ser gerado (copiar/compartilhar com `navigator.share`). "Convidar" leva a Gerenciar grupo. Grupo arquivado esconde os botões de nova despesa e acerto.
- Pendências: sem expiração de convite, sem transferência de dono, sem rate limit de convites por usuário além do teto de ativos; exclusão de grupo não existe (só arquivar).


## Back-office no app

- Acesso: `/api/backoffice/*` exige sessão e e-mail em `ADMIN_EMAILS`; quem não é admin recebe 404 (a área não existe para ele). A tela é `#/admin`, só aparece no menu para admin e redireciona os demais. É independente do `/api/admin/*` com `X-Admin-Key`, que continua para scripts.
- Telemetria própria: middleware grava contadores por janela de 5 minutos em `request_stats` (rota normalizada, status, contagem, tempo total e máximo), via `waitUntil`, sem IP, usuário ou corpo. Chamadas do próprio back-office não entram. Retenção de 35 dias, limpeza ocasional.
- Cloudflare (opcional): com os segredos `CF_API_TOKEN` (permissão Account Analytics: leitura) e `CF_ACCOUNT_ID`, mais as vars `WORKER_NAME` e `D1_DATABASE_ID` do `wrangler.jsonc`, o painel soma `workersInvocationsAdaptive` (invocações, erros, CPU e duração p50/p99) e `d1AnalyticsAdaptiveGroups` (consultas, linhas, latência) e o tamanho do banco. Sem os segredos o painel funciona só com a telemetria própria e explica como conectar. Falha na Cloudflare não derruba o painel.
- Anomalias (`src/shared/ops.ts`): 5xx (perigo a partir de 5%), 429, 10 ou mais 401 em `/auth`, pico de 4× a mediana (mínimo 30), lentidão de 2× nos últimos terços e erros do Worker na Cloudflare.
- Gestão de contas: busca por nome, e-mail ou nome de pessoa; deslogar de tudo; excluir conta (a pessoa vira ex-participante; não exclui a si mesmo); liberar bloqueios de login.

## Feedback

- Entrada: item "Enviar feedback" no menu ⋮ (dentro de um grupo e na lista de grupos), que abre uma folha com uma caixa de texto. Sem categoria nem campo de e-mail: a conta já identifica a pessoa.
- Envio: `POST /api/me/feedback {message}` (3 a 2000 caracteres) manda um e-mail de texto simples pelo mesmo SMTP do login, com `Reply-To` da pessoa, para todos os e-mails de `ADMIN_EMAILS` (o repositório é público, então os endereços não ficam em arquivo). Sem admins configurados responde 503 `not_configured`.
- Abuso: 3 por hora por conta, contado em `feedback_log` (só id, usuário e hora; a mensagem não é guardada). Só conta o envio que deu certo; falha de SMTP responde 503 `mail_failed`. A exclusão de conta apaga o log.

## Grupo arquivado e exclusão de grupo

- Nova despesa: em grupo arquivado o botão central e o da barra lateral continuam visíveis, só desabilitados (opacidade reduzida, sem ação). Na lista de grupos o botão considera o grupo para o qual ele abriria (o último aberto) e também fica desabilitado se esse estiver arquivado.
- Exclusão de grupo: só pelo back-office (`DELETE /api/backoffice/groups/:id`, admin do app); o dono não exclui pelo app por ora. É exclusão lógica (migration `0016`, `groups.deleted_at`): o grupo some para todos (404 nas rotas, fora da lista, dos convites, do limite de 20 grupos, das contagens e do export), mas pessoas, lançamentos e comprovantes ficam no banco. `POST /api/backoffice/groups/:id/restore` desfaz, e o back-office mostra grupos excluídos com "Restaurar grupo".
- Exclusão de lançamento também é lógica (`entries.deleted_at`): some de estado, saldos, atividade, edição e comprovante, mas a linha, as partes e os itens ficam. Pessoa com lançamento apagado continua sem poder ser removida do grupo.
- Continuam exclusões de verdade: a conta (LGPD: e-mail, foto e nome precisam sair), sessões, códigos de login e as rotas de seed do dev.

## Onboarding e cabeçalhos de segurança

- Onboarding: toda conta nova passa por uma tela antes de qualquer outra (inclusive convite) pedindo o nome (obrigatório) e a chave Pix (opcional, pode ficar para Meu perfil). `POST /api/me/onboarding {name, pixKey?}` grava nome e Pix e marca `users.onboarded_at` (migration `0017`, que marca como já concluído quem existia). O nome vem preenchido só quando a conta é do Google; no login por e-mail o campo começa vazio, em vez de inferir do e-mail. A trava é só na interface: a API não bloqueia contas sem onboarding.
- Cabeçalhos (`public/_headers`): `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS e um CSP completo em modo só-relatório (login do Google, OCR com wasm e workers). Promover o CSP para valer exige testar o login do Google e o OCR no dev com o console aberto.
- `test/worker/security.test.ts` percorre todas as rotas registradas: sem sessão tudo protegido responde 401, quem não é membro recebe 404 em toda rota de grupo e no back-office, e mutação sem `X-Requested-With` ou com outra origem leva 403. Rota nova sem middleware reprova o teste.

## Listas de compras e eventos (POC)

- Evento pertence a um grupo; grupo tem N eventos. Lista pertence a um grupo e, opcionalmente, a um evento do mesmo grupo.
- Sem papéis novos: qualquer membro cria e edita eventos, listas, itens e registra compras; a compra é editável por quem a criou, pelo dono do grupo ou pelo admin; arquivar e excluir é do dono ou admin. Grupo arquivado é somente leitura.
- Sem tempo real: recarrega após cada mudança, pull-to-refresh e polling de cerca de 30 s.
- Marcar, desmarcar e reativar um item: o próprio marcador vira um indicador de carregamento na hora do toque e ignora toques repetidos. A resposta da API é aplicada direto na tela (`changeItem`) e a recarga completa roda em segundo plano. Não é otimista: o item só muda depois da confirmação do servidor, para não sumir da lista e voltar em caso de falha.
- Quantidade em milésimos inteiros (`null` = "A definir"). Status do item é calculado, não gravado. Progresso conta só itens obrigatórios não cancelados. Preço zero significa "sem preço".
- Modelos prontos ficam em `src/shared/shoppingTemplates.ts` e são aplicados de forma atômica e idempotente por grupo.
- Navegação: Resumo, Listas, +, Pessoas e Grupos; Atividade foi para o menu ⋮.
- Avisos (toasts) empilham em pilha recolhida; tocar expande todos.
- Adicionar ao Racha: por lista, as compras com preço ainda não lançadas viram uma despesa por pessoa que pagou, divididas igualmente entre quem o usuário marcar (`POST /shopping/lists/:id/bill`, migration `0019`). A compra guarda `entry_id`; apagar a despesa libera as compras para lançar de novo. Compra lançada não pode ser editada nem removida pela lista.
- Lançar compras no Racha é uma única transação: ela é abortada (409 `purchase_changed`) se alguma compra foi lançada, editada ou removida depois da leitura. Editar e remover compra também conferem, no próprio UPDATE, se ela ainda não foi lançada.
- Fora da POC: estoque, cardápio, conquistas e exportação CSV/PDF.

## Tom de voz
- O Racha fala como "nós"/"a gente" quando se dirige à pessoa de forma calorosa (feedback: "Conta pra gente...", "Valeu! Recebemos sua mensagem.", "para a gente poder te responder"). Nunca "eu": o feedback chega a todos os admins e o dono pode mudar.
- Erros, avisos e confirmações do sistema ficam neutros, sem sujeito ("Não foi possível copiar", "Salvo"), nunca "Não consegui".
- Primeira pessoa só em mensagem explicitamente assinada por uma pessoa.

## Modelo de evento reutilizável e back-office de listas
- O índice único do modelo (migration `0020`) só vale para eventos não arquivados e não excluídos: arquivar o evento do modelo libera criar outro. As listas do modelo são únicas por evento. Reativar um evento arquivado com modelo enquanto existe outro ativo responde 409 `template_in_use`.
- Back-office, aba Listas: por grupo, eventos e listas expansíveis (mesmo padrão de Contas e Grupos), com itens, gasto e valor lançado; ações de arquivar/desarquivar, excluir/restaurar e mover lista entre eventos do mesmo grupo.

## Posicionamento
- O Racha deixou de ser um app de vida curta (10 dias, exportar e apagar) e é um produto em evolução contínua. Consequências: dados duradouros, migrations só aditivas e testadas, qualidade de interface e de back-office tratadas como produto, e decisões antes justificadas por "só dura 10 dias" (como convites sem expiração e vários links ativos) devem ser reavaliadas pelo mérito, não pelo prazo.

## Latência e acesso ao banco
- O D1 fica no leste dos EUA (ENAM). Medido em produção em 22/12/2026, com o Worker rodando perto do usuário no Brasil: cerca de 140 ms por ida ao banco (`/auth/me` 161 ms, `/groups` 296 ms, `/state` 590 ms, registrar compra 1.092 ms).
- `placement.region` em `wrangler.jsonc` pede que o Worker rode perto do banco. Os arquivos estáticos continuam saindo do ponto mais próximo do usuário.
- Consultas independentes vão em paralelo ou em `batch`, nunca em série.
- Depois de uma mudança, o app espera só o estado do grupo; a lista de grupos e as compras recarregam em segundo plano. Respostas 404 e 409 também disparam recarga, porque indicam tela desatualizada.
- As fotos (pessoa, conta e grupo) saem do estado como link versionado, `/api/avatars/:tipo/:id?v=<hash do conteúdo>`, guardado no navegador por um ano. A foto nova muda o link. A rota exige sessão e o hash exato, que só quem recebeu o estado conhece. O export continua levando a imagem inteira.

## Reenvio sem duplicar
- O app gera o `id` da despesa, do acerto e da compra e o mantém enquanto a tela estiver aberta. Se a conexão cair depois de o servidor salvar, "Tentar de novo" manda o mesmo `id` e a API atualiza o que já existe em vez de criar outro.
- Só quem criou pode reenviar. Se o lançamento foi excluído nesse meio-tempo, a resposta é 409 `already_removed`. O `id` é opcional, para versões antigas do app abertas no navegador.

## Evento arquivado
- A API recusa (409 `archived`) mudanças em itens, responsáveis, compras e lançamento das listas de um evento arquivado, e não aceita listas novas nele. A lista ainda pode ser renomeada, sair do evento ou ser duplicada; a cópia nasce solta.

## Navegação e botões
- A aba Listas volta para a lista ou evento que estava aberto. Tocar na aba já ativa leva ao início dela.
- Todos os `btn-*` têm a mesma altura (48px). Versões compactas usam `min-h-10` em todos os botões da mesma linha.

## Foto em tamanho grande
- A miniatura (até 128px) continua nas colunas de sempre. A versão grande (até 640px, recortada igual) fica em `avatar_photos`, uma por dono (conta, foto do Google, pessoa sem conta ou grupo; migration 0021), para ninguém trocar a foto grande de outro, e sai por `/api/avatars/...&full=1`.
- A linha é apagada quando o dono deixa de usar aquela miniatura (troca, remoção, exclusão de conta). Não entra no export.
- Fotos enviadas antes disso só têm a miniatura: aparecem grandes, mas sem nitidez, até serem enviadas de novo. Fotos do Google ganham a versão grande no próximo login com Google.

