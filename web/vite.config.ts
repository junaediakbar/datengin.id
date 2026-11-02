import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const api = { target: 'http://localhost:8080', changeOrigin: false }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/v1': api, '/u/': api, '/uploads': api, '/demo': api } },
})
