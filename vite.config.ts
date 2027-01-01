import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  worker: { format: 'es' },
  plugins: [
    react(),
    VitePWA({
      // "prompt" so an update is never applied underneath a running match.
      registerType: 'prompt',
      injectRegister: null,
      manifest: false,
      includeAssets: ['icons/*', 'manifest.webmanifest'],
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest,mp3,ogg,m4a,wav}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: '/index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['tests/{engine,ai,multiplayer,integration}/**/*.test.{ts,tsx}'],
    testTimeout: 30_000,
  },
});
