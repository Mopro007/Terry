import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // The speech model runs on the processor. This version of its engine is half the size of the one with graphics support.
  resolve: { alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } },
  worker: { format: 'es' },
  build: { assetsInlineLimit: 0 }, // the page allows no data: fonts
  server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
})
