# Decisões

- `MemberBalance` expõe também `paidExpenses` e `consumedExpenses` (só despesas, sem acertos) além de `paid`, `consumed` e `net`.
- `vitest` fixado em 4.x porque `@cloudflare/vitest-pool-workers` exige `^4.1`.
- Nos testes do Worker, `compatibilityDate` é sobrescrita para `2026-08-01`, pois o `workerd` embutido na pool não aceita datas mais novas. O `wrangler.jsonc` usa `2026-12-04`.
