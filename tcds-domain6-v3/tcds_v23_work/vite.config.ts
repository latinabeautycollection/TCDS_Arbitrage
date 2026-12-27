import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import {
  createScanditPrecacheEntries,
  SCANDIT_IGNORE_URL_PARAMETERS,
  SCANDIT_MAXIMUM_FILE_SIZE_TO_CACHE_BYTES,
} from './config/vite/scanditPwaPrecache';

export default defineConfig({
  plugins: [
    react(),
    // Domain 6.2A: make the certified Scandit runtime available to the PWA.
    VitePWA({
      // src/main.tsx already registers /sw.js itself. Do not inject a second registration.
      injectRegister: null,
      // TCDS: a new worker activates at once (nothing ever prompted, so updates waited until every tab closed).
      // It caches only the Scandit runtime, so this never reloads the page; src/components/AppUpdate handles app releases.
      registerType: 'autoUpdate',
      // The existing public/manifest.webmanifest remains authoritative.
      manifest: false,
      workbox: {
        // 6.2A precaches the Scandit runtime only. Application assets and warehouse
        // data are deliberately excluded; offline transaction behaviour is not 6.2A.
        globPatterns: [],
        additionalManifestEntries: createScanditPrecacheEntries(),
        maximumFileSizeToCacheInBytes: SCANDIT_MAXIMUM_FILE_SIZE_TO_CACHE_BYTES,
        // G6-CAM-05: the SDK requests its engine as ...sdk-barcode-simd.wasm?v=8.5.3 (and .js?v=8.5.3), but the precache
        // holds it without the query, so every cold start downloaded the 7.5 MB engine again (15-36 s, Sourabh 26 Dec).
        // Ignoring `v` serves the precached copy. The version is already in the path (/scandit/<version>/), and each
        // entry carries its sha256 revision, so an old engine cannot be served. Workbox defaults kept (utm_*, fbclid).
        ignoreURLParametersMatching: SCANDIT_IGNORE_URL_PARAMETERS,
      },
    }),
  ],
  server: { port: 5173 },
  preview: { port: 4173 },
});
