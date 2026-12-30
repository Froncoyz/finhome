import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), tailwindcss(), VitePWA({
    registerType: 'autoUpdate',
    includeAssets: ['icon.svg', 'favicon.svg', 'apple-touch-icon.png'],
    manifest: {
      name: 'FinHome', short_name: 'FinHome', description: 'Household finances for two', lang: 'en-PH',
      display: 'standalone', start_url: '/', background_color: '#f0efe0', theme_color: '#304b8e',
      icons: [
        { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
        { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    // Only the app's own files are cached. Financial data is never stored for offline use.
    workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], navigateFallbackDenylist: [/^\/api/], runtimeCaching: [] },
  })],
  test: { include: ['tests/**/*.test.js'] },
});
