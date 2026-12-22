// https://nuxt.com/docs/api/configuration/nuxt-config
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { useNuxt } from 'nuxt/kit'
import { voidPlugin } from 'void'

export default defineNuxtConfig({
  devtools: { enabled: true },

  ssr: false,

  modules: [
    '@formkit/auto-animate/nuxt',
    '@vueuse/nuxt',
    '@vite-pwa/nuxt',
    '@nuxtjs/i18n',
    '@nuxtjs/seo',
    '@nuxt/ui',
    '@nuxt/eslint',
    'nuxt-security',
    // `_` prefix keeps es-toolkit out of the use* namespace (its default `use` overrides useHead, useDebounce, useThrottle…)
    [
      'nuxt-es-toolkit',
      { prefix: '_' },
    ],
  ],

  css: ['~/assets/main.css'],

  // Lets nuxi typecheck resolve @schema (Void's Vite alias doesn't reach the typechecker)
  alias: {
    '@schema': resolve(import.meta.dirname, 'db/schema.ts'),
  },

  future: {
    compatibilityVersion: 4,
  },

  compatibilityDate: '2025-12-10',

  nitro: {
    preset: 'cloudflare_module',
    // WebSockets for the in-memory game rooms of `bun run dev` (server/routes/room/[id].ts); production uses Durable Objects
    experimental: {
      websocket: true,
    },
    modules: [
      'void/nitro',
      // The Worker entry exports the GameRoom Durable Object and routes /room/<id> to it. Only for the Worker build:
      // Nuxt's prerender runs a Node build with the same options.
      (nitro) => {
        if (nitro.options.preset === 'cloudflare-module')
          nitro.options.entry = resolve(import.meta.dirname, 'server/room/entry.ts')
      },
    ],
    cloudflare: {
      dev: {
        configPath: './.void-wrangler.jsonc',
      },
    },
  },

  app: {
    // ssr: false serves an empty shell and social crawlers don't run JS: share tags must be static here.
    // useSeoMeta in layouts/default.vue still refines them in the browser (Google renders JS).
    head: {
      title: 'Ambo!',
      meta: [
        { name: 'description', content: 'An application to play tombola online quickly and easily.' },
        { property: 'og:title', content: 'Ambo!' },
        { property: 'og:description', content: 'An application to play tombola online quickly and easily.' },
        { property: 'og:image', content: 'https://amboo.win/og-image.png' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        { property: 'og:image:alt', content: 'Ambo! logo and a tombola cartella with an ambo marked' },
        { name: 'twitter:card', content: 'summary_large_image' },
      ],
    },
    pageTransition: {
      name: 'page',
      mode: 'out-in',
    },
    layoutTransition: {
      name: 'layout',
      mode: 'out-in',
    },
  },

  colorMode: {
    classSuffix: '',
  },

  icon: {
    serverBundle: 'local',
  },

  site: {
    url: 'https://amboo.win',
    name: 'Ambo!',
  },

  // Crawlers that run JavaScript would create a game (a Durable Object kept for a day) on every /board visit
  robots: {
    disallow: ['/board', '/cards'],
  },

  seo: {
    redirectToCanonicalSiteUrl: true,
    debug: process.env.NODE_ENV === 'development',
  },

  i18n: {
    baseUrl: '',
    experimental: {
      typedOptionsAndMessages: 'all',
      typedPages: true,
    },
    compilation: {
      strictMessage: false,
    },
    locales: [
      {
        code: 'en',
        language: 'en-GB',
        name: 'English',
        domain: '🇬🇧',
        file: 'en-GB.json',
        isCatchallLocale: true,
      },
      {
        code: 'it',
        language: 'it-IT',
        name: 'Italiano',
        file: 'it-IT.json',
        domain: '🇮🇹',
      },
      {
        code: 'es',
        language: 'es-ES',
        name: 'Español',
        file: 'es-ES.json',
        domain: '🇪🇸',
      },
      {
        code: 'fr',
        language: 'fr-FR',
        name: 'Français',
        file: 'fr-FR.json',
        domain: '🇫🇷',
      },
      {
        code: 'de',
        language: 'de-DE',
        name: 'Deutsch',
        file: 'de-DE.json',
        domain: '🇩🇪',
      },
    ],
    defaultLocale: 'en',
    langDir: './locales',
    strategy: 'no_prefix',
    detectBrowserLanguage: {
      useCookie: true,
      cookieKey: 'i18n_redirected',
      alwaysRedirect: true,
      redirectOn: 'root',
    },
  },

  vite: {
    logLevel: 'info',
    plugins: [
      voidPlugin(),
    ],
    // Found late on a cold cache, Vite re-bundled them mid-load and reloaded, leaving duplicate modules
    // (vue-i18n "Need to install with app.use", skew-protection's undefined config)
    optimizeDeps: {
      include: [
        'nuxt > @nuxt/devtools > @vitejs/devtools-kit/client',
        'nuxt > @nuxt/devtools > error-stack-parser-es',
        'nuxt > @nuxt/devtools > vite-plugin-vue-devtools/client',
        'nuxt > @nuxt/devtools > vite-plugin-vue-tracer/client/overlay',
        'uqr',
        'workbox-window',
      ],
    },
  },

  ogImage: {
    enabled: false,
  },

  // llms.txt and markdown for AI agents need mdream's WebAssembly build, which Void's Cloudflare deploy can't re-bundle
  aiReady: {
    enabled: false,
  },

  pwa: {
    strategies: 'generateSW',
    // prompt, not autoUpdate: an update must never reload a board or cards page mid-game
    registerType: 'prompt',
    manifest: {
      name: 'Ambo! - Gioco della tombola',
      short_name: 'Ambo!',
      description: 'Gioco della tombola digitale, per quando non hai voglia di portarti la scatola!',
      theme_color: '#c41e2a',
      icons: [
        {
          src: 'pwa-192x192.png',
          sizes: '192x192',
          type: 'image/png',
        },
        {
          src: 'pwa-512x512.png',
          sizes: '512x512',
          type: 'image/png',
        },
        {
          src: 'maskable-icon-512x512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'maskable',
        },
      ],
    },
    generateSW: {
      // App shell and home; route chunks for cards and board are added below only
      globPatterns: ['index.html', '**/*.{js,css,png,svg,ico}'],
      // Share card for crawlers only, not worth precaching on players' phones
      globIgnores: ['og-image.png'],
      runtimeCaching: [
        {
          urlPattern: /\/_nuxt\/.*\.(?:js|css|woff2)$/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'nuxt-assets',
            expiration: { maxEntries: 100, maxAgeSeconds: 30 * 24 * 60 * 60 },
          },
        },
        {
          urlPattern: /\.(?:png|jpe?g|webp|svg|ico)$/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'images',
            expiration: { maxEntries: 30, maxAgeSeconds: 30 * 24 * 60 * 60 },
          },
        },
      ],
    },
    client: {
      installPrompt: true,
    },
    devOptions: {
      enabled: true,
      suppressWarnings: true,
      navigateFallback: '/',
      navigateFallbackAllowlist: [/^\/$/],
      type: 'module',
    },
  },

  security: {
    // HSTS and rate limiting stay at the Cloudflare edge (owner-managed)
    headers: {
      contentSecurityPolicy: {
        'default-src': ['\'self\''],
        'script-src': ['\'self\'', '\'unsafe-inline\''],
        'style-src': ['\'self\'', '\'unsafe-inline\''],
        'img-src': ['\'self\'', 'data:', 'blob:'],
        'font-src': ['\'self\'', 'data:'],
        'connect-src': ['\'self\''],
        'manifest-src': ['\'self\''],
        'worker-src': ['\'self\'', 'blob:'],
        'object-src': ['\'none\''],
        'base-uri': ['\'self\''],
        'form-action': ['\'self\''],
        'frame-ancestors': ['\'none\''],
        'script-src-attr': false as const,
        'upgrade-insecure-requests': false as const,
      },
      strictTransportSecurity: false,
      xFrameOptions: 'DENY',
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'strict-origin-when-cross-origin',
      permissionsPolicy: {
        'camera': [],
        'microphone': [],
        'geolocation': [],
        'payment': [],
        'usb': [],
        'display-capture': false as const,
        'fullscreen': false as const,
      },
      // Keep the base header set unchanged; the module only takes over these headers
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: false,
      crossOriginResourcePolicy: false,
      originAgentCluster: false,
      xDNSPrefetchControl: false,
      xDownloadOptions: false,
      xPermittedCrossDomainPolicies: false,
      xXSSProtection: false,
    },
    contentSecurityPolicyReportOnly: true,
    rateLimiter: false,
    requestSizeLimiter: false,
    xssValidator: false,
    corsHandler: false,
    allowedMethodsRestricter: false,
    sri: false,
    removeLoggers: false,
    // The SSG export duplicates the global headers and misses trailing-slash paths on Cloudflare
    ssg: false,
  },

  routeRules: {
    '/': { prerender: true },
    '/contacts': { prerender: true },
    '/terms': { prerender: true },
    '/**': {
      headers: {
        'Content-Security-Policy': 'frame-ancestors \'none\'',
        'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
        'Content-Security-Policy-Report-Only': 'default-src \'self\'; script-src \'self\' \'unsafe-inline\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: blob:; font-src \'self\' data:; connect-src \'self\'; manifest-src \'self\'; worker-src \'self\' blob:; object-src \'none\'; base-uri \'self\'; form-action \'self\'; frame-ancestors \'none\'',
      },
    },
  },

  hooks: {
    // Keep prerendered legal and contact pages, and their route chunks, out of the precache
    'pwa:beforeBuildServiceWorker': async function (options) {
      const ignores = options.generateSW?.globIgnores
      if (!ignores) return
      const manifestPath = resolve(useNuxt().options.buildDir, 'dist/server/client.manifest.mjs')
      if (!existsSync(manifestPath)) {
        console.warn('[pwa] Client manifest not found; skipping page chunk pruning in the service worker')
        return
      }
      const manifest = (await import(/* @vite-ignore */ `${pathToFileURL(manifestPath).href}?t=${Date.now()}`) as {
        default: Record<string, { file?: string }>
      }).default
      const kept = new Set(['pages/index.vue', 'pages/cards.vue', 'pages/board.vue'])
      for (const [key, entry] of Object.entries(manifest)) {
        if (key.startsWith('pages/') && !kept.has(key) && entry.file)
          ignores.push(`_nuxt/${entry.file}`)
      }
    },
  },
})
