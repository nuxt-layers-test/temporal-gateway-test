export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  app: { head: { htmlAttrs: { lang: 'en-GB', dir: 'ltr' } } },
  extends: ['@nuxt-layers/theme-manager', '@nuxt-layers/ui', '@nuxt-layers/clock', '@nuxt-layers/temporal-gateway/nuxt'],
  build: { transpile: ['@nuxt-layers/clock'] },
  css: ['~/assets/css/presentation.css'],
  routeRules: { '/': { ssr: false, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "frame-ancestors 'none'" } } },
  runtimeConfig: { themeManager: { mode: 'test' }, public: { temporalGatewayPresentation: true } },
  vite: { plugins: [{ name: 'fixture-css-sourcemap-compatibility', enforce: 'pre', config(config) {
    const legacy = config.css?.devSourcemap
    if (legacy === undefined || !config.css) return
    delete config.css.devSourcemap
    const dev = config.dev ??= {}
    const previous = dev.sourcemap
    dev.sourcemap = typeof previous === 'boolean' ? { js: previous, css: previous } : { ...previous, css: previous?.css ?? legacy }
  } }] },
})
