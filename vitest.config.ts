import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-pool-workers'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    coverage: {
      provider: 'istanbul',
      include: ['src/shared/**', 'src/worker/**'],
      exclude: ['src/shared/contract.ts', 'src/worker/env.ts', 'src/worker/smtp.ts', 'src/worker/services.ts'],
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
                  AUTH_PEPPER: 'pimenta-de-teste-0123456789',
                  GOOGLE_CLIENT_ID: 'teste.apps.googleusercontent.com',
                  ADMIN_EMAILS: ' Admin@Example.com , outro@example.com , padrao-admin@example.com ',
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
