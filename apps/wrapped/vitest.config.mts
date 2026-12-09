import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
export default defineConfig({
  resolve: {
    alias: {
      '@wrapped': import.meta.dirname,
      '@pages': fileURLToPath(new URL('../yearn/src/components/pages', import.meta.url)),
      '@shared': fileURLToPath(new URL('../yearn/src/components/shared', import.meta.url)),
      '@': fileURLToPath(new URL('../yearn/src', import.meta.url))
    }
  }
})
