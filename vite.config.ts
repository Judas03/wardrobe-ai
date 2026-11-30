import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), VitePWA({
    // Native registration in OfflineStatus; updates activate after all app tabs close.
    injectRegister: false,
    registerType: 'prompt',
    includeAssets: ['icon.svg'],
    manifest: {
      name: 'Wardrobe AI',
      short_name: 'Wardrobe AI',
      description: 'Local-first wardrobe storage and practical outfit assistant.',
      theme_color: '#896016',
      background_color: '#fcfbf6',
      display: 'standalone',
      start_url: '/',
      icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
    },
    workbox: {
      // Packaged app + demo assets only. User photos and records stay in IndexedDB.
      globPatterns: ['assets/**/*.{js,css}', 'index.html', 'appearance.js', 'privacy.html', 'icon.svg', 'manifest.webmanifest', 'demo-wardrobe/*.{jpg,html,json}'],
      navigateFallback: 'index.html',
      navigateFallbackDenylist: [/^\/(?:api|__|tests)(?:\/|$)/],
      cleanupOutdatedCaches: true,
      clientsClaim: true,
      skipWaiting: false,
      runtimeCaching: [],
    },
    devOptions: { enabled: false },
  })],
});
