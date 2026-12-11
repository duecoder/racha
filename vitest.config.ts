import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'istanbul',
      include: ['src/shared/**', 'src/worker/**'],
      exclude: ['src/shared/contract.ts', 'src/worker/env.ts'],
      reporter: ['text', 'text-summary'],
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 80 },
    },
    projects: [
      {
        test: {
          name: 'shared',
          environment: 'node',
          include: ['test/shared/**/*.test.ts'],
        },
      },
      {
        plugins: [
          cloudflareTest(async () => {
            const migrations = await readD1Migrations('./migrations')
            return {
              wrangler: { configPath: './wrangler.jsonc' },
              miniflare: {
                compatibilityDate: '2026-08-01',
                bindings: {
                  GROUP_KEY: 'chave-de-teste',
                  ADMIN_KEY: 'chave-admin-de-teste-com-32-caracteres',
                  SEED_ENABLED: 'true',
                  TEST_MIGRATIONS: migrations,
                },
              },
            }
          }),
        ],
        test: {
          name: 'worker',
          include: ['test/worker/**/*.test.ts'],
          setupFiles: ['./test/worker/setup.ts'],
        },
      },
    ],
  },
})
