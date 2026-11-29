"""API latency baseline (T6.9, docs/performance.md).

Starts the app in-process on a fresh temp database, seeds the demo history, uploads and processes
every sample package through the API (like the UI does), then calls each read endpoint the UI uses
many times and prints p50 / p95 / max per endpoint as a Markdown table.

    .\\.venv\\Scripts\\python eval\\bench_api.py                # fixture extractor (hosted demo)
    .\\.venv\\Scripts\\python eval\\bench_api.py --extractor text --runs 50

This measures server time only (in-process, no network, no TLS). The hosted numbers add the
network round trip and the free plan's slower CPU; see docs/performance.md for those.
"""

from __future__ import annotations

import argparse
import os
import statistics
import sys
import tempfile
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO / "backend"))
SAMPLES = REPO / "samples" / "out"


def pct(xs: list[float], p: float) -> float:
    xs = sorted(xs)
    k = max(0, min(len(xs) - 1, round(p / 100 * (len(xs) - 1))))
    return xs[k]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--extractor", default="fixture", choices=["fixture", "text"])
    ap.add_argument("--runs", type=int, default=30)
    args = ap.parse_args()

    tmp = Path(tempfile.mkdtemp(prefix="vq-bench-"))
    os.environ.update(VYAPAARIQ_DB=str(tmp / "bench.db"), EXTRACTOR=args.extractor,
                      VYAPAARIQ_TODAY="2026-11-23", VYAPAARIQ_LOG_LEVEL="WARNING")
    from fastapi.testclient import TestClient

    from app import services
    from app.db.session import session_scope
    from app.main import app
    from app.seed import seed

    services.UPLOAD_DIR = tmp / "uploads"
    pkgs = sorted(p for p in SAMPLES.glob("PKG*") if any(p.glob("*.pdf")))
    if not pkgs:
        print("No sample PDFs: run  python samples/generate.py  first.", file=sys.stderr)
        return 1

    timings: dict[str, list[float]] = {}

    def timed(label: str, fn, *a, **kw):
        t0 = time.perf_counter()
        r = fn(*a, **kw)
        timings.setdefault(label, []).append((time.perf_counter() - t0) * 1000)
        assert r.status_code < 400, (label, r.status_code, r.text[:200])
        return r

    with TestClient(app) as c:
        with session_scope() as s:
            seed(s)
        for p in pkgs:  # in order, so C14 duplicate checks behave as in the demo
            files = [("files", (f.name, f.read_bytes(), "application/pdf")) for f in sorted(p.glob("*.pdf"))]
            pid = timed("POST /api/packages", c.post, "/api/packages", files=files).json()["id"]
            timed("POST /api/packages/{id}/process", c.post, f"/api/packages/{pid}/process")
        invoices = c.get("/api/invoices").json()
        iid = invoices[0]["id"]
        buyer = c.get("/api/buyers").json()[0]["id"]
        timed("POST /api/invoices/{id}/followups/generate", c.post, f"/api/invoices/{iid}/followups/generate")
        reads = [
            ("GET /api/health", "/api/health"),
            ("GET /api/invoices", "/api/invoices"),
            ("GET /api/actions", "/api/actions"),
            ("GET /api/forecast", "/api/forecast"),
            ("GET /api/buyers", "/api/buyers"),
            ("GET /api/buyers/{id}/profile", f"/api/buyers/{buyer}/profile"),
            ("GET /api/invoices/{id}", f"/api/invoices/{iid}"),
            ("GET /api/invoices/{id}/graph", f"/api/invoices/{iid}/graph"),
            ("GET /api/invoices/{id}/followups", f"/api/invoices/{iid}/followups"),
            ("GET /api/invoices/{id}/dispute-pack", f"/api/invoices/{iid}/dispute-pack"),
        ]
        for label, url in reads:
            c.get(url)  # warm-up, not counted
            for _ in range(args.runs):
                timed(label, c.get, url)

    print(f"Extractor `{args.extractor}`, {len(pkgs)} packages, {len(invoices)} invoices, "
          f"{args.runs} runs per read endpoint (in-process, server time only).\n")
    print("| Endpoint | n | p50 ms | p95 ms | max ms |")
    print("|---|---:|---:|---:|---:|")
    for label, xs in timings.items():
        print(f"| `{label}` | {len(xs)} | {statistics.median(xs):.1f} | {pct(xs, 95):.1f} | {max(xs):.1f} |")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
