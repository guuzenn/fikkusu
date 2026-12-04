import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/lib/**', 'src/services/**', 'src/clients/**'],
      reporter: ['text', 'json-summary'],
    },
  },
});
