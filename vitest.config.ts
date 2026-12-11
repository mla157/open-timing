import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Frontend coverage (`npm run test:coverage:web`, which selects only the web project):
    // the web sources only, without the test helpers, fixtures and the pure translation data,
    // which the i18n tests check structurally instead. Thresholds sit a little below the
    // measured value, so a new untested branch fails the run instead of quietly eroding the
    // suite.
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage/web',
      include: ['apps/web/src/**/*.{ts,tsx}'],
      exclude: [
        '**/*.test.{ts,tsx}',
        '**/*.d.ts',
        '**/test/**',
        '**/test-fixtures.tsx',
        '**/test-support.ts',
        '**/messages.ts',
        '**/locales/**',
        // The bootstrap: providers and router wiring, exercised by every rendered test
        // but rendering nothing itself.
        'apps/web/src/main.tsx',
      ],
      thresholds: {
        statements: 90,
        branches: 82,
        functions: 88,
        lines: 92,
      },
    },
    // One project per environment: the API and the packages run in node, the React app in
    // jsdom (which brings the DOM that Testing Library needs).
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['packages/*/src/**/*.test.ts', 'apps/api/src/**/*.test.ts'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'web',
          include: ['apps/web/src/**/*.test.{ts,tsx}'],
          environment: 'jsdom',
          // Cleans up rendered components after each frontend test.
          setupFiles: ['apps/web/src/test/setup.ts'],
        },
      },
    ],
  },
});
