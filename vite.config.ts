import { defineConfig } from 'vitest/config';

// base './' lets the built site be dropped into any folder of a static host.
export default defineConfig({
  base: './',
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 600_000 },
});
