// https://nuxt.com/docs/api/configuration/nuxt-config
// Netlify's build context: production, deploy-preview, branch-deploy or dev. Previews and branch deploys get its Drawer
const netlifyPreview = ['deploy-preview', 'branch-deploy'].includes(process.env.CONTEXT ?? '')

export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  // DevTools can't reach this Mac from a phone (it calls localhost) and times out on every page there, so
  // dev:lan runs without it; dev:tools brings it back (DEVTOOLS=0 turns it off)
  devtools: { enabled: process.env.DEVTOOLS !== '0' },
  hooks: {
    // Nuxt's default ignore of a root /vendor folder reaches Nitro as a path up to the filesystem root
    // (../../../vendor), and the file scan then skips everything: no sitemap, robots.txt or /api routes
    'nitro:config'(config) {
      config.ignore = config.ignore?.filter(pattern => !/^(\.\.\/)+vendor$/.test(pattern))
    }
  },
  // The fonts come from this site (public/fonts), so a page never waits on Google Fonts before it can show
  css: ['~/assets/css/fonts.css', '~/assets/css/main.css'],
  experimental: {
    // Links fetch the page they go to when you point at or touch them, not as soon as they're on screen:
    // the home page and the apps menu show every app, and fetching them all straight away competed with
    // the page you're on. The service worker still saves every app for offline after the first visit.
    defaults: { nuxtLink: { prefetchOn: { visibility: false, interaction: true } } }
  },
  routeRules: {
    // The password saver now lives in the Passwords tool
    '/vault': { redirect: { to: '/password?tab=saved', status: 301 } },
    // The text case converter grew into Text tools
    '/case': { redirect: { to: '/text', status: 301 } },
    // The Phrase bank app was retired
    '/phrases': { redirect: { to: '/', status: 301 } },
    // So was Ambient Studio
    '/ambient-studio': { redirect: { to: '/', status: 301 } }
  },
  runtimeConfig: {
    public: {
      // Firebase web app config: NUXT_PUBLIC_FIREBASE_API_KEY, _AUTH_DOMAIN, _PROJECT_ID and _APP_ID
      firebase: {
        apiKey: '',
        authDomain: '',
        projectId: '',
        appId: ''
      },
      // The one Google account this app signs in to; Google offers it first (NUXT_PUBLIC_OWNER_EMAIL)
      ownerEmail: '',
      // Development only: run against the local Firebase emulators instead of the real project, e.g. 127.0.0.1
      // (NUXT_PUBLIC_FIREBASE_EMULATOR_HOST; Firestore on 8089, Auth on 9099). Ignored in production builds.
      firebaseEmulatorHost: '',
      // The site's public address for canonical links and share images, e.g. https://ousa.app (NUXT_PUBLIC_SITE_URL).
      // Empty uses whatever address the page was served from.
      siteUrl: ''
    }
  },
  // Hover styles only where a pointer can hover, so they don't stick after a tap
  postcss: { plugins: { './postcss/hover-only.mjs': {} } },
  app: {
    // Default for the first navigation; the transition middleware picks the direction after that
    pageTransition: { name: 'slide-forward', mode: 'out-in' },
    head: {
      // On previews, the bars along the foot of the screen sit above Netlify's Drawer (--dock-lift in main.css)
      htmlAttrs: { lang: 'en', ...(netlifyPreview ? { 'data-netlify-preview': '' } : {}) },
      title: 'Ousa’s Apps',
      titleTemplate: '%s · Ousa’s Apps',
      meta: [
        { name: 'description', content: 'Free everyday tools: check Cambodian phone numbers, KHR/USD rates, gold price in chi and damlung, salary tax, QR codes, passwords and more.' },
        { name: 'application-name', content: 'Ousa’s Apps' },
        { name: 'apple-mobile-web-app-title', content: 'Ousa’s Apps' },
        { name: 'theme-color', content: '#e8ebf0', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#0e1116', media: '(prefers-color-scheme: dark)' },
        // Installed app (CHECKLIST.md #20): full screen on iPhone, with a light status bar
        { name: 'mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'default' }
      ],
      script: [
        {
          // Apply the saved theme before first paint so dark mode never flashes white
          innerHTML: "(function(){try{var p=localStorage.getItem('ousa-app:theme')||'system';var d=p==='dark'||(p==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=d?'dark':'light'}catch(e){}})()",
          tagPosition: 'head'
        },
        {
          // Density, font, text size and reduced motion from Settings, before first paint (see composables/usePrefs.ts)
          innerHTML: "(function(){try{var p=JSON.parse(localStorage.getItem('ousa-app:prefs')||'{}');var r=document.documentElement;r.dataset.density=p.density||'comfortable';if(p.font&&p.font!=='bricolage')r.dataset.font=p.font;var t=typeof p.textSize==='number'?p.textSize:{small:15,large:17,larger:18}[p.textSize];if(t&&t!==16)r.style.fontSize=Math.min(22,Math.max(13,t))/16*100+'%';if(p.motion==='reduced'||p.lowSpec)r.dataset.motion='reduced';if(p.lowSpec)r.dataset.lowspec='';if(p.condensed)r.dataset.condensed=''}catch(e){}})()",
          tagPosition: 'head'
        },
        {
          // Lite effects for old or slow computers, decided before first paint (see composables/useEffects.ts)
          innerHTML: "(function(){try{var p=localStorage.getItem('ousa-app:effects')||'auto';var n=navigator;var slow=localStorage.getItem('ousa-app:effects-detected')==='slow'||(n.hardwareConcurrency||8)<=2||(n.deviceMemory||8)<=2||!!(n.connection&&n.connection.saveData);var low='lowspec' in document.documentElement.dataset;document.documentElement.dataset.effects=low||p==='lite'||(p==='auto'&&slow)?'lite':'full'}catch(e){}})()",
          tagPosition: 'head'
        },
        {
          // The launch splash (components/LaunchSplash.vue) shows once per visit: a reload in the same tab, or
          // Low-spec PC mode, skips it before it's ever drawn
          innerHTML: "(function(){try{if(sessionStorage.getItem('ousa-app:launched')||'lowspec' in document.documentElement.dataset)document.documentElement.dataset.launched=''}catch(e){}})()",
          tagPosition: 'head'
        }
      ],
      link: [
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
        // The font nearly every page's text uses, fetched straight away rather than once the CSS asks for it
        { rel: 'preload', href: '/fonts/bricolage-grotesque-latin.woff2', as: 'font', type: 'font/woff2', crossorigin: '' }
      ]
    }
  }
})
