// T6.9 frontend latency baseline (docs/performance.md). Not part of `npm test`.
//
// Loads each screen in a fresh browser (empty cache) at two profiles and reports medians of RUNS:
//   desktop  1280x800, no throttling
//   phone    375x812, Lighthouse "slow 4G" (150 ms RTT, 1.6 Mbps down) + 4x CPU slowdown
// Per screen: TTFB, FCP, LCP, JS downloaded (bytes on the wire), API calls, time until the
// network is idle, and a repeat visit in the same browser (warm cache). Then one interaction:
// the time from clicking "Buyers" in the menu to the next paint (an INP-style figure).
//
//   cd frontend; npm i --no-save playwright; npx playwright install chromium
//   # same-origin build served by the API, like the hosted demo (docs/deploy.md):
//   #   PowerShell: $env:VITE_API_BASE='/'; npm run build
//   #   repo root : EXTRACTOR=fixture VYAPAARIQ_TODAY=2026-11-23 DEMO_BOOTSTRAP=1 STATIC_DIR=frontend/dist
//   #               VYAPAARIQ_DB=<fresh file>  uvicorn (from backend/) app.main:app --port 8000
//   node scripts/web_vitals.mjs                       # BASE_URL=http://localhost:8000 RUNS=5
//   BASE_URL=https://<hosted>.onrender.com DEMO_PASSWORD=... node scripts/web_vitals.mjs
//
// DEMO_PASSWORD is only passed to the browser as HTTP credentials; it is never printed. Exits 1 if a
// screen fails to load or logs a console error.
import { chromium } from 'playwright'

const BASE = (process.env.BASE_URL || 'http://localhost:8000').replace(/\/$/, '')
const RUNS = Number(process.env.RUNS || 5)
const creds = process.env.DEMO_PASSWORD
  ? { username: process.env.DEMO_USER || 'demo', password: process.env.DEMO_PASSWORD }
  : undefined

const PROFILES = {
  desktop: { viewport: { width: 1280, height: 800 } },
  phone: {
    viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
    network: { latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
    cpu: 4,
  },
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN
}

// Collected inside the page: paint timings, LCP and event timings, buffered from navigation start.
const OBSERVE = () => {
  window.__vq = { lcp: 0, events: [] }
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__vq.lcp = e.startTime })
    .observe({ type: 'largest-contentful-paint', buffered: true })
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.interactionId) window.__vq.events.push(e.duration) })
    .observe({ type: 'event', buffered: true, durationThreshold: 16 })
}

async function newContext(browser, profile) {
  const { network, cpu, ...opts } = PROFILES[profile]
  const ctx = await browser.newContext({ ...opts, httpCredentials: creds })
  await ctx.addInitScript(OBSERVE)
  ctx.__throttle = async (page) => {
    if (!network && !cpu) return
    const cdp = await ctx.newCDPSession(page)
    if (network) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...network })
    if (cpu) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu })
  }
  return ctx
}

async function load(page, url, errors) {
  const t0 = Date.now()
  const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 120_000 })
  if (!res || !res.ok()) throw new Error(`${url}: HTTP ${res?.status()}`)
  // "networkidle" can fire before a throttled bundle has run: wait for the screen's heading,
  // then for its data requests to finish.
  await page.locator('main h1').first().waitFor({ timeout: 120_000 })
  await page.waitForLoadState('networkidle')
  const idle = Date.now() - t0
  await page.waitForTimeout(1000) // let LCP settle
  const m = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    const res = performance.getEntriesByType('resource')
    const fcp = performance.getEntriesByName('first-contentful-paint')[0]
    return {
      ttfb: nav.responseStart,
      fcp: fcp ? fcp.startTime : NaN,
      lcp: window.__vq.lcp,
      js: res.filter((r) => r.initiatorType === 'script' || r.name.endsWith('.js')).reduce((a, r) => a + r.transferSize, 0),
      api: res.filter((r) => new URL(r.name).pathname.startsWith('/api/')).length,
    }
  })
  if (errors.length) throw new Error(`${url}: console error: ${errors[0]}`)
  return { ...m, idle }
}

async function main() {
  const browser = await chromium.launch()
  const probe = await browser.newContext({ httpCredentials: creds })
  const r = await probe.request.get(`${BASE}/api/invoices`)
  if (!r.ok()) throw new Error(`GET /api/invoices: HTTP ${r.status()} (server up? password set?)`)
  const invoices = await r.json()
  await probe.close()
  if (!invoices.length) throw new Error('no invoices: start the server with DEMO_BOOTSTRAP=1')
  const screens = [
    ['Dashboard', '/'],
    ['Invoice detail', `/invoices/${invoices[0].id}`],
    ['Buyers', '/buyers'],
    ['How it works', '/how-it-works'],
    ['New package', '/packages/new'],
  ]

  const rows = []
  for (const profile of Object.keys(PROFILES)) {
    for (const [name, path] of screens) {
      const cold = [], warm = []
      for (let i = 0; i < RUNS; i++) {
        const ctx = await newContext(browser, profile)
        const page = await ctx.newPage()
        const errors = []
        page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
        await ctx.__throttle(page)
        try {
          cold.push(await load(page, BASE + path, errors))
          warm.push(await load(page, BASE + path, errors)) // same browser: repeat visit
        } catch (e) {
          const shot = path.replace(/\W+/g, '_') || 'root'
          await page.screenshot({ path: `web_vitals_fail_${profile}_${shot}.png` }).catch(() => {})
          throw new Error(`${profile} ${name} run ${i + 1}: ${e.message.split('\n')[0]}`)
        }
        await ctx.close()
      }
      const med = (arr, k) => median(arr.map((x) => x[k]))
      rows.push({ profile, name, ttfb: med(cold, 'ttfb'), fcp: med(cold, 'fcp'), lcp: med(cold, 'lcp'),
        js: med(cold, 'js'), api: med(cold, 'api'), idle: med(cold, 'idle'),
        warmLcp: med(warm, 'lcp'), warmJs: med(warm, 'js') })
      process.stderr.write(`${profile} ${name} done\n`)
    }
  }

  // INP-style: click "Buyers" in the menu from the Dashboard, time to next paint.
  const inp = {}
  for (const profile of Object.keys(PROFILES)) {
    const xs = []
    for (let i = 0; i < RUNS; i++) {
      const ctx = await newContext(browser, profile)
      const page = await ctx.newPage()
      await ctx.__throttle(page)
      await page.goto(BASE + '/', { waitUntil: 'networkidle', timeout: 120_000 })
      await page.locator('main h1').first().waitFor({ timeout: 120_000 })
      await page.waitForLoadState('networkidle')
      const nav = page.getByRole('navigation', { name: 'Main' })
      if (profile === 'phone') await nav.getByRole('link', { name: 'Buyers' }).tap()
      else await nav.getByRole('link', { name: 'Buyers' }).click()
      await page.waitForURL('**/buyers')
      await page.waitForTimeout(500)
      xs.push(Math.max(0, ...(await page.evaluate(() => window.__vq.events))))
      await ctx.close()
    }
    inp[profile] = median(xs)
  }
  await browser.close()

  const ms = (x) => (Number.isFinite(x) ? Math.round(x).toLocaleString('en-US') : 'n/a')
  const kb = (x) => (x / 1024).toFixed(0)
  console.log(`${BASE.replace(/\/\/.*@/, '//')} · median of ${RUNS} cold loads per screen\n`)
  console.log('| Profile | Screen | TTFB ms | FCP ms | LCP ms | JS KB (wire) | API calls | Network idle ms | Repeat-visit LCP ms | Repeat-visit JS KB |')
  console.log('|---|---|---:|---:|---:|---:|---:|---:|---:|---:|')
  for (const r of rows) {
    console.log(`| ${r.profile} | ${r.name} | ${ms(r.ttfb)} | ${ms(r.fcp)} | ${ms(r.lcp)} | ${kb(r.js)} | ${r.api} | ${ms(r.idle)} | ${ms(r.warmLcp)} | ${kb(r.warmJs)} |`)
  }
  console.log(`\nClick "Buyers" in the menu, time to next paint (INP-style): desktop ${ms(inp.desktop)} ms, phone ${ms(inp.phone)} ms`)
}

main().catch((e) => { console.error(e.message); process.exit(1) })
