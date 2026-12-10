import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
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
