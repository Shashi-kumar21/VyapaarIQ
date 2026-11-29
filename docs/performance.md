# Performance baseline (T6.9)

Measured **before** any latency work (T6.10–T6.14), so each later change can show its effect against
the same numbers. Re-run the same commands after each change and add a dated row; never overwrite
the baseline.

**Where the time goes, in one line:** the server is fast (every API read < 50 ms); what users wait
for is the hosted cold start (≈ 48 s), the network round trip to the hosting region (≈ 0.4 s per
request from India), and an uncompressed single JavaScript bundle (352 KB on the wire).

## How to measure

| What | Command | Notes |
|---|---|---|
| Server time per request | every response's `Server-Timing: app;dur=<ms>` header, and one `vyapaariq.http` log line per request | route template only (`/api/invoices/{invoice_id}`), never ids, query strings or bodies; `VYAPAARIQ_LOG_LEVEL=WARNING` silences it |
| API p50 / p95 | `.\.venv\Scripts\python eval\bench_api.py` | in-process, fresh temp DB, seeds + processes all 28 packages through the API, 30 calls per read endpoint |
| Page load + interaction | `node frontend/scripts/web_vitals.mjs` (header lists the setup) | cold and repeat visit per screen, desktop and throttled phone; works on the hosted demo with `BASE_URL` + `DEMO_PASSWORD` (never printed) |
| Hosted cold start | after ≥ 15 idle minutes: `curl -s -o /dev/null -w "%{time_starttransfer}\n" https://vyapaariq-demo.onrender.com/api/health` | health is open, so no password is needed |
| Image size, container start | CI job *Hosted demo image* (`.github/workflows/ci.yml`) prints both | start = `docker run` to the first healthy response, including the demo bootstrap |

## Baseline, 2026-11-28 (main at bd2d364)

### API, server time (`eval/bench_api.py`, fixture extractor, 28 invoices, Windows laptop)

| Endpoint | n | p50 ms | p95 ms | max ms |
|---|---:|---:|---:|---:|
| `POST /api/packages` | 28 | 35.2 | 44.3 | 60.8 |
| `POST /api/packages/{id}/process` | 28 | 59.3 | 98.9 | 99.2 |
| `POST /api/invoices/{id}/followups/generate` | 1 | 29.9 | 29.9 | 29.9 |
| `GET /api/health` | 30 | 2.6 | 3.0 | 3.0 |
| `GET /api/invoices` | 30 | 13.7 | 15.2 | 15.4 |
| `GET /api/actions` | 30 | 25.2 | 28.3 | 28.4 |
| `GET /api/forecast` | 30 | 49.8 | 52.4 | 54.2 |
| `GET /api/buyers` | 30 | 36.3 | 39.7 | 40.3 |
| `GET /api/buyers/{id}/profile` | 30 | 10.0 | 11.3 | 12.0 |
| `GET /api/invoices/{id}` | 30 | 7.4 | 8.7 | 8.8 |
| `GET /api/invoices/{id}/graph` | 30 | 3.9 | 4.5 | 5.0 |
| `GET /api/invoices/{id}/followups` | 30 | 5.0 | 5.6 | 5.9 |
| `GET /api/invoices/{id}/dispute-pack` | 30 | 37.9 | 40.9 | 95.9 |

The slowest reads, `/forecast` and `/buyers`, recompute every buyer's profile from history on each
call. Fine at 28 invoices; they grow with the history, so they are the first to watch once real data
arrives (T6.3/T6.8). Processing a package (~60 ms here, including PDF parsing and storage) is the
`~13 ms` pipeline from `eval/report.md` plus the database and file work.

### Hosted demo (Render free plan, measured from India, health endpoint only)

| What | Value |
|---|---:|
| First request after idle (cold start) | **47.6 s** |
| Warm round trip, p50 / p95 (n = 20) | **401 ms / 903 ms** |
| of which server time | ~3 ms |
| TCP connect / TLS done (to the Cloudflare edge in Mumbai) | 30 ms / 64 ms |

`render.yaml` names no region, so the service runs in Render's default region (Oregon); almost all of
the warm round trip is the edge-to-Oregon hop. A dashboard visit makes 5 API calls, so this adds up.
Render cannot move a service between regions; moving to Singapore means creating a new service
(owner decision, T6.10). The hosted pages themselves were not measured here (needs the demo password
and the latest main deployed); the script supports it.

### Frontend (production build served by the API, `web_vitals.mjs`, median of 5 cold loads)

Desktop: 1280×800, no throttling. Phone: 375×812, Lighthouse "slow 4G" (150 ms RTT, 1.6 Mbps) and
4× CPU slowdown. Local server, so TTFB has no hosting round trip; add ≈ 0.4 s per request for the
hosted demo (above).

| Profile | Screen | TTFB ms | FCP ms | LCP ms | JS KB (wire) | API calls | Network idle ms | Repeat-visit LCP ms | Repeat-visit JS KB |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| desktop | Dashboard | 10 | 160 | 352 | 352 | 5 | 924 | 188 | 0 |
| desktop | Invoice detail | 9 | 188 | 188 | 352 | 3 | 916 | 52 | 0 |
| desktop | Buyers | 9 | 132 | 260 | 352 | 3 | 819 | 144 | 0 |
| desktop | How it works | 7 | 228 | 228 | 352 | 1 | 810 | 76 | 0 |
| desktop | New package | 8 | 140 | 140 | 352 | 1 | 703 | 52 | 0 |
| phone | Dashboard | 155 | 2,920 | 2,920 | 352 | 5 | 4,360 | 108 | 0 |
| phone | Invoice detail | 155 | 2,796 | 2,796 | 352 | 3 | 5,252 | 256 | 0 |
| phone | Buyers | 156 | 2,948 | 3,460 | 352 | 3 | 3,915 | 668 | 0 |
| phone | How it works | 155 | 3,436 | 3,436 | 352 | 1 | 3,800 | 380 | 0 |
| phone | New package | 154 | 3,076 | 3,076 | 352 | 1 | 3,297 | 388 | 0 |

Interaction (click "Buyers" in the menu from the Dashboard, time to next paint): desktop **16 ms**,
phone **160 ms**; both inside Google's "good" INP limit of 200 ms.

Reading it:
- **Desktop is fine** (LCP ≤ 0.35 s). **Phone LCP is ≈ 2.8–3.5 s**, at or past Google's 2.5 s
  "good" limit, and almost all of it is downloading the 352 KB bundle at slow-4G speed before
  anything can render. Every screen downloads the same bundle.
- The server sends no `Content-Encoding` and no `Cache-Control`. Repeat visits are fast only
  because the browser guesses a cache lifetime from `Last-Modified` (heuristic caching); that is not
  guaranteed, and after a redeploy `index.html` could be served stale.
- The Dashboard makes 5 API calls (health included); on the hosted demo each costs a round trip.

## What the baseline says to do next

| Finding | Task | Expected gain |
|---|---|---|
| Cold start ≈ 48 s after 15 idle minutes | **T6.10** (owner: paid instance or keep-warm ping) | the single biggest wait; disappears with an always-on instance |
| ≈ 0.4 s per request from India to Oregon | **T6.10** (owner: region choice when the service is (re)created) | Singapore should cut most of the hop |
| JS and CSS served uncompressed (352 KB JS on the wire; gzip ≈ 112 KB) | **T6.12** gzip + cache headers | ~240 KB less per cold load; matters most on phones |
| One 352 KB bundle for every screen | **T6.13** split by route | first screen under 150 KB |
| Dashboard makes 5 API calls, `/health` refetched per page | **T6.14** | fewer round trips, each ≈ 0.4 s hosted |
| Image size / start time | **T6.11** | baseline printed by CI from this PR on |
