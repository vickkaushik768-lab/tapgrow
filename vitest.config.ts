import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/api/**/*.test.ts'],
    environment: 'node',
    globals: false,
    pool: 'forks',
    env: {
      NODE_ENV: 'test',
      APP_URL: 'http://localhost:8787',
      DATABASE_MODE: 'sqlite',
      AUTH_MODE: 'local',
      UPI_VPA: 'vicky876@fam',
      UPI_PAYEE_NAME: 'TapGrow',
      RATE_LIMIT_MAX: '100000',
      AUTH_RATE_LIMIT_MAX: '100000',
      SEED_DEMO: 'false',
      RESEND_API_KEY: '',
    },
  },
});
