import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const root = import.meta.dirname
  if (mode === 'android' && !loadEnv(mode, root).VITE_SERVER_URL?.startsWith('https://')) {
    throw new Error('Set VITE_SERVER_URL to your https:// website address: the Android app has to know where the server is.')
  }
  return {
    root: 'web',
    envDir: root,
    plugins: [react()],
    // Kept apart so an Android build never overwrites the website's.
    build: { outDir: mode === 'android' ? '../dist-android' : '../dist', emptyOutDir: true },
    server: { host: true, proxy: { '/api': 'http://localhost:3000', '/live': { target: 'ws://localhost:3000', ws: true } } },
  }
})
