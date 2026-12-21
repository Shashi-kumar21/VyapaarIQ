"""Per-request timing (T6.9, docs/performance.md).

Every HTTP response gets a ``Server-Timing: app;dur=<ms>`` header (browser dev tools and the
Web Vitals script read it) and one log line on ``vyapaariq.http``:

    INFO:     vyapaariq.http: GET /api/invoices/{invoice_id} 200 3.1 ms

The log names the route *template*, never the raw path or query string, so ids and filenames do
not end up in logs and lines group per endpoint. Request and response bodies are never touched.
Set ``VYAPAARIQ_LOG_LEVEL=WARNING`` to silence these lines.
"""

from __future__ import annotations

import logging
import time

from starlette.types import ASGIApp, Message, Receive, Scope, Send

log = logging.getLogger("vyapaariq.http")


def route_label(scope: Scope) -> str:
    """The matched route's template (``/api/invoices/{invoice_id}``), or a fixed label.

    Unmatched paths are not echoed: they are user input. Static UI files are grouped as one
    label because they all go through the SPA catch-all route."""
    route = scope.get("route")
    path = getattr(route, "path", None)
    if path == "/{path:path}":
        return "(ui)"
    return path or "(unmatched)"


class TimingMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        start = time.perf_counter()
        status = 500  # if the app raises before starting a response

        async def send_timed(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                dur = (time.perf_counter() - start) * 1000
                headers = [*message.get("headers", []), (b"server-timing", f"app;dur={dur:.1f}".encode())]
                message = {**message, "headers": headers}
            await send(message)

        try:
            await self.app(scope, receive, send_timed)
        finally:
            ms = (time.perf_counter() - start) * 1000
            log.info("%s %s %d %.1f ms", scope.get("method", "?"), route_label(scope), status, ms)
