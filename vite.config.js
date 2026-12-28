import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import brand from './brand.json' with { type: 'json' }

const MANIFEST = '/app.webmanifest'
const manifest = JSON.stringify({
  id: '/',
  name: brand.name,
  short_name: brand.shortName,
  lang: 'hu',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#08070b',
  theme_color: '#08070b',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
})

/** The page title and the home-screen app both take their name from brand.json. */
const branding = {
  name: 'branding',
  transformIndexHtml: (html) => html.replaceAll('%NAME%', brand.name).replaceAll('%SHORT_NAME%', brand.shortName),
  configureServer: (server) => {
    server.middlewares.use(MANIFEST, (req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json')
      res.end(manifest)
    })
  },
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: MANIFEST.slice(1), source: manifest })
  },
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), branding],
  server: { proxy: { '/api': { target: 'http://localhost:3001', changeOrigin: false } } },
})
