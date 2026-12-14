import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Em dev, /api vai para o PostgREST local. Em produção, o proxy (Caddy) faz o mesmo:
// mesma origem para site e API, então não há CORS para configurar.
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', rewrite: (p) => p.replace(/^\/api/, '') },
    },
  },
  build: { sourcemap: false },
})
