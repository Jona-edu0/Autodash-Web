
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { networkInterfaces } from 'node:os'
import mkcert from 'vite-plugin-mkcert'
import { VitePWA } from 'vite-plugin-pwa'

// Detecta la IPv4 de la red local.
const lanAddress = Object.values(networkInterfaces())
  .flat()
  .find((address) =>
    address &&
    !address.internal &&
    (address.family === 'IPv4' || address.family === 4)
  )?.address || 'localhost'

// Configuración de Vite y AutoDash PWA.
export default defineConfig(() => {
  const plugins = [
    react(),
    mkcert({ hosts: ['localhost', '127.0.0.1', lanAddress] }),

    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: [
  'favicon.svg',
  'favicon-64x64.png',
  'autodash-pwa-192-v2.png',
  'autodash-pwa-512-v2.png',
  'autodash-maskable-192.png',
  'autodash-maskable-512.png'
],

      manifest: {
        name: 'AutoDash Web',
        short_name: 'AutoDash',
        description: 'Tablero web inteligente para movilidad sustentable.',
        lang: 'es',
        theme_color: '#863bff',
        background_color: '#0b1020',
        display: 'standalone',
        orientation: 'landscape',
        scope: '/Autodash-Web/',
        start_url: '/Autodash-Web/',
        icons: [
  {
    src: '/Autodash-Web/autodash-pwa-192-v2.png',
    sizes: '192x192',
    type: 'image/png',
    purpose: 'any'
  },
  {
    src: '/Autodash-Web/autodash-pwa-512-v2.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'any'
  },
  {
    src: '/Autodash-Web/autodash-maskable-192.png',
    sizes: '192x192',
    type: 'image/png',
    purpose: 'maskable'
  },
  {
    src: '/Autodash-Web/autodash-maskable-512.png',
    sizes: '512x512',
    type: 'image/png',
    purpose: 'maskable'
  }
]
      }
    })
  ]

  return {
    base: '/Autodash-Web/',
    plugins,
    define: {
      __AUTODASH_LAN_HOST__: JSON.stringify(lanAddress),
    },
    server: {
      host: '0.0.0.0',
      proxy: {
        '/autodash-ai-api': {
          target: 'http://127.0.0.1:8001',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/autodash-ai-api/, ''),
        },
      },
    },
    preview: {
      host: '0.0.0.0',
    },
  }
})
