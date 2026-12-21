// Screen recording of docs/demo_script.md: a captioned, silent video of the whole flow, with a
// title card, a step label on every caption ("Step 3 of 9 · Cross-check") and a results card.
// Manual, not part of `npm test`. Needs the demo setup from docs/demo_script.md running (fixture,
// today 2026-11-23, fresh DB + seed, PKG01 and PKG20 already uploaded) and Playwright:
//
//   cd frontend; npm i --no-save playwright; npx playwright install chromium
//   node scripts/record_demo.mjs        # REC_OUT=<folder>, REC_NAME=<file>.webm
//
// The same-origin build works too (UI_URL=http://localhost:8000, API_URL=http://localhost:8000/api).
// Never write the video into the repo (keep it next to the slides, outside git).
import { chromium } from 'playwright'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const UI = process.env.UI_URL || 'http://localhost:5173'
const API = process.env.API_URL || 'http://localhost:8000/api'
const OUT = process.env.REC_OUT || path.join(os.tmpdir(), 'vyapaariq-recording')
const NAME = process.env.REC_NAME || 'vyapaariq-demo-backup.webm'
const PKG = process.env.PKG_DIR || path.resolve(HERE, '../../samples/out')
const REPORT = process.env.REPORT || path.resolve(HERE, '../../eval/report.md')
fs.mkdirSync(OUT, { recursive: true })
const W = 1366, H = 768
const STEPS = 9
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// Caption box (step label + sentence) and a visible cursor, re-created on every page load. The words
// are drawn by CSS (content: attr(data-t)), so the overlay never matches a getByText() locator.
const OVERLAY = () => {
  const mk = () => {
    if (document.getElementById('rec-cap')) return
    const cap = document.createElement('div')
    cap.id = 'rec-cap'
    Object.assign(cap.style, { position: 'fixed', left: '50%', bottom: '18px', transform: 'translateX(-50%)', width: 'min(1120px, 92vw)',
      background: 'rgba(15,23,42,.92)', color: '#fff', font: '500 18px/1.45 system-ui, sans-serif', padding: '12px 20px 14px',
      borderRadius: '12px', zIndex: 99999, pointerEvents: 'none', textAlign: 'left', display: 'none',
      boxShadow: '0 8px 30px rgba(0,0,0,.25)' })
    const label = document.createElement('div')
    label.id = 'rec-step'
    Object.assign(label.style, { font: '700 12.5px/1.2 system-ui, sans-serif', letterSpacing: '.08em', textTransform: 'uppercase',
      color: '#86efac', marginBottom: '6px' })
    const text = document.createElement('div')
    text.id = 'rec-text'
    cap.append(label, text)
    const cur = document.createElement('div')
    cur.id = 'rec-cur'
    Object.assign(cur.style, { position: 'fixed', width: '18px', height: '18px', borderRadius: '50%', background: 'rgba(239,68,68,.55)',
      border: '2px solid #b91c1c', zIndex: 100000, pointerEvents: 'none', left: '-40px', top: '-40px', transform: 'translate(-50%,-50%)',
      transition: 'transform .12s' })
    const css = document.createElement('style')
    css.textContent = '#rec-step::before,#rec-text::before{content:attr(data-t)}'
    document.head.append(css)
    document.body.append(cap, cur)
    document.addEventListener('mousemove', (e) => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px' }, true)
    document.addEventListener('mousedown', () => { cur.style.transform = 'translate(-50%,-50%) scale(1.6)' }, true)
    document.addEventListener('mouseup', () => { cur.style.transform = 'translate(-50%,-50%)' }, true)
    let saved = null
    try { saved = JSON.parse(sessionStorage.getItem('rec-cap') || 'null') } catch { /* no storage on about:blank */ }
    if (saved && saved.text) {
      label.dataset.t = saved.step || ''; label.style.display = saved.step ? 'block' : 'none'
      text.dataset.t = saved.text; cap.style.display = 'block'
    }
  }
  if (document.body) mk(); else document.addEventListener('DOMContentLoaded', mk)
}

const CARD = (title, sub, items, foot) => `<html><body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;
  background:#0f172a;color:#f8fafc;font-family:system-ui,sans-serif"><div style="max-width:980px;padding:0 48px">
  <div style="font:700 14px system-ui;letter-spacing:.12em;text-transform:uppercase;color:#86efac">VyapaarIQ</div>
  <h1 style="font:800 46px/1.15 system-ui;margin:12px 0 14px">${title}</h1>
  <p style="font:400 21px/1.5 system-ui;color:#cbd5e1;margin:0 0 26px">${sub}</p>
  ${items ? `<ol style="font:500 19px/1.75 system-ui;color:#e2e8f0;margin:0 0 26px;padding-left:24px">${items.map((i) => `<li>${i}</li>`).join('')}</ol>` : ''}
  ${foot ? `<p style="font:400 15px/1.5 system-ui;color:#94a3b8;margin:0">${foot}</p>` : ''}</div></body></html>`

async function main() {
  // The captions quote the script's numbers, so refuse any other setup (same guard as ui_runthrough).
  const health = await (await fetch(`${API}/health`)).json()
  if (health.extractor !== 'fixture' || health.today !== '2026-11-23') {
    console.error('Use the demo setup (EXTRACTOR=fixture, VYAPAARIQ_TODAY=2026-11-23):', health)
    process.exit(2)
  }
  const browser = await chromium.launch()
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } },
    acceptDownloads: true })
  await ctx.addInitScript(OVERLAY)
  const page = await ctx.newPage()
  // the page has other links with the same names (e.g. the Dashboard's New package button): use the nav
  const nav = page.getByRole('navigation', { name: 'Main' })
  const caption = async (n, title, text) => {
    const step = n ? `Step ${n} of ${STEPS} · ${title}` : title
    await page.evaluate(([s, t]) => {
      try { sessionStorage.setItem('rec-cap', JSON.stringify({ step: s, text: t })) } catch { /* no storage on about:blank */ }
      const c = document.getElementById('rec-cap'); if (!c) return
      const l = document.getElementById('rec-step'); l.dataset.t = s || ''; l.style.display = s ? 'block' : 'none'
      document.getElementById('rec-text').dataset.t = t; c.style.display = t ? 'block' : 'none'
    }, [step, text])
  }
  const moveTo = async (loc) => {
    await loc.scrollIntoViewIfNeeded()
    const b = await loc.boundingBox()
    if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 })
    await wait(300)
  }
  const click = async (loc) => { await moveTo(loc); await loc.click(); await wait(500) }
  const scroll = async (dy, steps = 8) => { for (let i = 0; i < steps; i++) { await page.mouse.wheel(0, dy / steps); await wait(60) } }

  // Title card
  await page.setContent(CARD('Get paid on time, with the evidence to prove it',
    'Indian micro and small suppliers sell on credit, then wait. VyapaarIQ checks an invoice\'s paperwork, scores how strong the payment claim is, and prepares reminders and a dispute-ready evidence pack.',
    ['Upload one invoice\'s documents', 'Cross-check them automatically', 'See the score, due date and interest',
      'Draft reminders and a dispute pack', 'Track cash at risk across all invoices'],
    'Demo with synthetic data only. Legal figures are estimates, not legal advice.'))
  await wait(9000)

  // 1 Dashboard: the problem
  await page.goto(UI); await page.getByText('Top actions due').waitFor()
  await caption(1, 'The problem', 'A supplier delivered goods on credit. If the buyer stalls, the supplier must prove three things: the order, the delivery and the acceptance.')
  await wait(6000)
  await moveTo(page.getByRole('note').first())
  await caption(1, 'The problem', 'This is the supplier\'s dashboard. Everything here is synthetic demo data; legal figures are estimates, not legal advice.')
  await wait(5000)

  // 2 Upload PKG07
  await click(nav.getByRole('link', { name: 'New package' }))
  await caption(2, 'Upload the paperwork', 'We upload one invoice\'s documents: the invoice, the purchase order (PO) and the delivery challan. Notice: no GRN (goods received note).')
  const files = fs.readdirSync(path.join(PKG, 'PKG07')).filter((f) => f.endsWith('.pdf')).map((f) => path.join(PKG, 'PKG07', f))
  await page.setInputFiles('[data-testid="file-input"]', files)
  await wait(5000)
  await caption(2, 'Upload the paperwork', 'Process package: VyapaarIQ reads every field in each PDF and keeps its value, the page it came from, and how confident it is.')
  await wait(2500)
  await click(page.getByText('Process package'))
  await page.waitForURL('**/invoices/*'); await page.locator('[data-check]').first().waitFor()

  // 3 Cross-check
  await caption(3, 'Cross-check the documents', 'The evidence graph links the invoice to its PO and challan by number, amount and date. Both match.')
  await wait(5000)
  await click(page.locator('[data-edge="grn"]'))
  // keep the missing-GRN box above the caption (the graph takes the mouse wheel, so scroll in the page)
  await page.locator('[data-edge="grn"]').evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }))
  await wait(800)
  await caption(3, 'Cross-check the documents', 'The GRN link is missing. Without the buyer\'s written acceptance, acceptance can only be deemed, which makes the claim weaker.')
  await wait(6500)

  // 4 Score
  await scroll(-2000, 4)
  await moveTo(page.getByText('Readiness').first())
  await caption(4, 'Readiness score', 'Readiness: 70 out of 100, Medium. Fixed rules give the score, not AI, and every point lost is explained.')
  await wait(4500)
  await click(page.getByRole('tab', { name: 'Actions & score' }))
  await moveTo(page.getByText(/C10 missing \(blocker\)/))
  await caption(4, 'Readiness score', 'Check C10 (missing acceptance) costs 30 points. Action 1: ask the buyer for the GRN. The payment is already overdue since 13 Oct 2026.')
  await wait(7000)

  // 5 Due date + interest
  await scroll(-2000, 4)
  await click(page.getByText('How the due date and interest were worked out'))
  await caption(5, 'Due date and interest (MSMED Act)', 'Due date 13 Oct 2026: challan date + 30 agreed days (the law caps it at 45). Interest so far ≈ ₹452 at 3 × the RBI bank rate of 5.75 %. Estimated, not legal advice.')
  await wait(9000)

  // 6 Follow-ups
  await click(page.getByRole('tab', { name: 'Follow-ups' }))
  await caption(6, 'Reminder drafts', 'Reminders from 7 days before the due date to 25 days after, in a friendly or firm tone. Drafts only: the app never sends anything.')
  await click(page.getByText('Generate drafts'))
  await page.locator('[data-step="D+25"]').waitFor()
  await wait(2500)
  await click(page.getByRole('radio', { name: 'Firm' }))
  await click(page.getByText('Generate drafts'))
  const d10 = page.locator('[data-step="D+10"]')
  await d10.waitFor(); await moveTo(d10)
  await caption(6, 'Reminder drafts', 'The firm reminder 10 days after the due date cites the 45-day legal limit that protects micro and small suppliers.')
  await wait(6000)
  const copy = d10.getByRole('button', { name: /Copy body/ })
  if (await copy.count()) await click(copy)
  await wait(1500)

  // 7 Dispute pack
  await scroll(-3000, 4)
  await click(page.getByRole('tab', { name: 'Dispute pack' }))
  await page.locator('[aria-label="Pack preview"] h3').first().waitFor()
  await caption(7, 'Dispute-ready evidence pack', 'If the buyer still does not pay: one pack with the timeline, documents, checks, due date, interest and the evidence that is missing.')
  const prev = page.locator('[aria-label="Pack preview"]')
  await moveTo(prev)
  for (let i = 0; i < 6; i++) { await prev.evaluate((el) => el.scrollBy({ top: 220, behavior: 'smooth' })); await wait(900) }
  const [dl] = await Promise.all([page.waitForEvent('download'), click(page.getByText('Download PDF'))])
  await dl.saveAs(path.join(OUT, dl.suggestedFilename()))
  await caption(7, 'Dispute-ready evidence pack', 'One click downloads it as a PDF, to support a complaint on the government\'s MSME Samadhaan / ODR portal.')
  await wait(4500)

  // 8 Dashboard + buyers
  await click(nav.getByRole('link', { name: 'Dashboard' }))
  await page.getByText('Top actions due').waitFor()
  await caption(8, 'All invoices at a glance', 'Across all open invoices: cash at risk in the next 30 and 60 days, and when each invoice is expected to be paid.')
  await moveTo(page.getByText(/Cash at risk · 30 days/))
  await wait(3500)
  await moveTo(page.locator('[data-bucket="overdue"]'))
  await wait(3500)
  await moveTo(page.getByText('Top actions due'))
  await caption(8, 'All invoices at a glance', 'Top actions: what to fix first, ranked by the money at risk.')
  await wait(4500)
  await click(nav.getByRole('link', { name: 'Buyers' }))
  await page.getByText('Reliable').first().waitFor()
  await caption(8, 'All invoices at a glance', 'Buyer reliability, from this supplier\'s own payment history (seeded for the demo). It is not a credit rating.')
  await moveTo(page.locator('table'))
  await wait(6000)

  // 9 How it works page
  await click(nav.getByRole('link', { name: 'How it works' }))
  await page.locator('#flow').waitFor()
  await caption(9, 'Explained inside the app', 'Every tool is explained in the app: hover any (i) for a short card, or read the How it works page.')
  await moveTo(page.locator('#flow'))
  await wait(3500)
  await moveTo(page.locator('#checks'))
  await caption(9, 'Explained inside the app', 'Plain rules make every decision: 14 checks, the due date and the interest. AI may only help read documents, never change a check or a score.')
  await wait(6500)

  // Results card (from eval/report.md)
  const md = fs.readFileSync(REPORT, 'utf8').split('\n')
  const start = md.findIndex((l) => l.startsWith('| ')), rows = []
  for (let i = start; i < md.length && md[i].startsWith('|'); i++) if (!/^\|\s*-/.test(md[i])) rows.push(md[i].split('|').slice(1, -1).map((c) => c.trim()))
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`(.+?)`/g, '<code>$1</code>')
  await page.setContent(`<html><body style="font:15px system-ui;margin:40px 60px;background:#f8fafc;color:#0f172a">
    <h2>Measured results: 28 synthetic invoice packages (eval/report.md)</h2><table style="border-collapse:collapse;background:#fff">
    ${rows.map((r, i) => `<tr>${r.map((c) => `<${i ? 'td' : 'th'} style="border:1px solid #cbd5e1;padding:6px 12px;text-align:left">${esc(c)}</${i ? 'td' : 'th'}>`).join('')}</tr>`).join('')}
    </table></body></html>`)
  await page.evaluate(OVERLAY.toString().replace(/^\(\) => /, '(() => ') + ')()')
  await caption(0, 'Results', 'Zero confidently wrong fields and 100 % precision on the defects it flags. Scanned documents are sent to a human, never guessed.')
  await wait(8000)

  // Closing card
  await page.setContent(CARD('What comes next',
    'The demo runs on synthetic data. The next steps take it to real suppliers:',
    ['Pilot with real, anonymised invoices', 'Tally / Zoho import of invoices and payments',
      'Email or WhatsApp reminders, with the supplier\'s consent', 'Support for MSME Samadhaan / ODR filing'],
    'VyapaarIQ · v0.1.2-demo · estimates only, not legal advice'))
  await wait(8000)

  const video = page.video()
  await ctx.close()
  const src = await video.path()
  const dst = path.join(OUT, NAME)
  fs.renameSync(src, dst)
  console.log('video:', dst, Math.round(fs.statSync(dst).size / 1024), 'KB')
  await browser.close()
}
main()
