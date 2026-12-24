import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Remult's entities use TypeScript's legacy decorators, as tsconfig's experimentalDecorators does for tsc.
  oxc: { decorator: { legacy: true } },
  resolve: {
    alias: { '@': path.resolve(import.meta.dirname, 'src/client') },
  },
  build: { outDir: 'dist/client' },
  server: {
    // The Express server from `npm run dev-server`, per SUPLIKA_ADDR in the Makefile.
    proxy: { '/api': 'http://127.0.0.1:8080' },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    passWithNoTests: true,
  },
})
