import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg'],
      manifest: {
        name: 'Best Promo',
        short_name: 'BestPromo',
        description: 'Ofertas com cashback',
        lang: 'pt-BR',
        start_url: '/',
        display: 'standalone',
        orientation: 'any',
        background_color: '#f6f4fd',
        theme_color: '#f6f4fd',
        icons: [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        navigateFallback: '/index.html',
        // Dados do Supabase nunca vÃ£o para o cache do service worker.
        runtimeCaching: [],
      },
    }),
  ],
})
