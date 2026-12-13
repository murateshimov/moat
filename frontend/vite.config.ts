import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// STATIC=1 — сборка автономного демо (данные из JSON, без бэкенда)
const isStatic = process.env.STATIC === '1'

export default defineConfig({
  plugins: [react()],
  base: isStatic ? './' : '/',
  // ROUTER=hash — адреса вида /#/c/KO, чтобы ссылки и обновление страницы работали на GitHub Pages
  define: { __STATIC__: JSON.stringify(isStatic), __HASH_ROUTER__: JSON.stringify(process.env.ROUTER === 'hash') },
  build: { outDir: isStatic ? 'dist-static' : 'dist', chunkSizeWarningLimit: 900 },
  server: { proxy: { '/api': 'http://localhost:8000' } },
})
