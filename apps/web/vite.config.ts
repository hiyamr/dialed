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
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Dialed',
        short_name: 'Dialed',
        description: 'Your espresso shots, and what to change next',
        lang: 'en-GB',
        display: 'standalone',
        start_url: '/',
        background_color: '#35123f',
        theme_color: '#35123f',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // API calls are never cached here. The data is in IndexedDB.
      workbox: { navigateFallback: '/index.html', navigateFallbackDenylist: [/^\/api\//, /^\/config\.json$/], globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'] },
    }),
  ],
  // Stops the dev server reloading the page when the Lab first loads.
  optimizeDeps: {
    include: ['react', 'react-dom/client', 'react-router-dom', '@tanstack/react-query', 'dexie', 'recharts', 'zod', 'class-variance-authority', 'clsx', 'tailwind-merge'],
  },
  server: { port: Number(process.env.WEB_PORT ?? 5173), strictPort: true, proxy: { '/api': `http://127.0.0.1:${process.env.API_PORT ?? 8787}` } },
})
