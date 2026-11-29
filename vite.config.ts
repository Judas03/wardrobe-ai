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
      theme_color: '#76536e',
      background_color: '#fbfafc',
      display: 'standalone',
      start_url: '/',
      icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
    },
    workbox: {
      // Only packaged app assets. Photos and records live exclusively in IndexedDB.
      globPatterns: ['assets/**/*.{js,css}', 'index.html', 'icon.svg', 'manifest.webmanifest'],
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
