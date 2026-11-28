import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Components are written in TSX with the automatic JSX runtime (see apps/web/tsconfig.json).
  esbuild: { jsx: 'automatic' },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Frontend tests need a DOM. Everything else stays on node.
    environmentMatchGlobs: [['apps/web/**', 'jsdom']],
    // Cleans up rendered components after each frontend test; does nothing in node tests.
    setupFiles: ['apps/web/src/test/setup.ts'],
  },
});
