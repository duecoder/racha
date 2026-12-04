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
