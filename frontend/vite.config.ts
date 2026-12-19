import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Vite’s default env dir is ``frontend/``. Many devs keep ``.env.local`` at the repo root
 * (e.g. Vercel CLI). If a root ``.env`` / ``.env.local`` exists, load env from there so
 * ``VITE_SUPABASE_*`` is visible to the client.
 */
function resolveEnvDir(): string {
  const root = path.resolve(__dirname, '..')
  const hasRootEnv =
    fs.existsSync(path.join(root, '.env.local')) || fs.existsSync(path.join(root, '.env'))
  return hasRootEnv ? root : __dirname
}

/**
 * Link previews (WhatsApp, LinkedIn, X…) need absolute image URLs. ``__SITE_URL__`` in index.html becomes
 * ``VITE_SITE_URL`` or, on Vercel, the production domain; locally it falls back to an empty (relative) URL.
 */
function siteUrlPlugin(mode: string): Plugin {
  const env = loadEnv(mode, resolveEnvDir(), '')
  const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
  const site = (env.VITE_SITE_URL || (vercelHost ? `https://${vercelHost}` : '')).replace(/\/+$/, '')
  return {
    name: 'vrush-site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', site),
  }
}

// https://vite.dev/config/
function vendorChunk(id: string): string | undefined {
  if (!id.includes('node_modules')) return undefined
  if (id.includes('@botpress')) return 'vendor-botpress'
  if (id.includes('@react-three') || /[\\/]three[\\/]/.test(id)) return 'vendor-three'
  if (id.includes('@supabase')) return 'vendor-supabase'
  if (id.includes('motion')) return 'vendor-motion'
  return undefined
}

export default defineConfig(({ mode }) => ({
  envDir: resolveEnvDir(),
  plugins: [react(), siteUrlPlugin(mode)],
  build: {
    rollupOptions: {
      output: {
        manualChunks: vendorChunk,
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VRUSH_API_PROXY ?? 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/health': {
        target: process.env.VRUSH_API_PROXY ?? 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
    },
  },
}))
