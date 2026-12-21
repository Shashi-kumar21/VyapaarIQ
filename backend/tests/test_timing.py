"""Per-request timing (T6.9): Server-Timing header + one log line per request, route template only."""

import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.deploy import BasicAuthMiddleware
from app.timing import TimingMiddleware


def _app(auth: bool = False) -> FastAPI:
    app = FastAPI()

    @app.get("/api/invoices/{invoice_id}")
    def invoice(invoice_id: int):
        return {"id": invoice_id}

    @app.get("/api/boom")
    def boom():
        raise RuntimeError("boom")

    if auth:
        app.add_middleware(BasicAuthMiddleware, user="demo", password="pw-not-logged")
    app.add_middleware(TimingMiddleware)
    return app


def _lines(caplog):
    return [r.getMessage() for r in caplog.records if r.name == "vyapaariq.http"]


def test_header_and_log_use_route_template(caplog):
    caplog.set_level(logging.INFO, logger="vyapaariq.http")
    r = TestClient(_app()).get("/api/invoices/4242?q=private-term")
    assert r.status_code == 200
    assert r.headers["server-timing"].startswith("app;dur=")
    float(r.headers["server-timing"].split("dur=")[1])
    [line] = _lines(caplog)
    assert line.startswith("GET /api/invoices/{invoice_id} 200 ") and line.endswith(" ms")
    assert "4242" not in line and "private-term" not in line  # no ids or query strings


def test_unmatched_path_is_not_echoed(caplog):
    caplog.set_level(logging.INFO, logger="vyapaariq.http")
    r = TestClient(_app()).get("/some/user-typed/path")
    assert r.status_code == 404
    assert _lines(caplog) == ["GET (unmatched) 404 " + _lines(caplog)[0].split(" 404 ")[1]]
    assert "user-typed" not in _lines(caplog)[0]


def test_password_rejection_is_timed_without_the_password(caplog):
    caplog.set_level(logging.INFO, logger="vyapaariq.http")
    r = TestClient(_app(auth=True)).get("/api/invoices/1", auth=("demo", "wrong"))
    assert r.status_code == 401 and "server-timing" in r.headers
    [line] = _lines(caplog)
    assert " 401 " in line and "pw-not-logged" not in caplog.text and "wrong" not in caplog.text


def test_exception_is_logged_as_500(caplog):
    caplog.set_level(logging.INFO, logger="vyapaariq.http")
    with pytest.raises(RuntimeError):
        TestClient(_app()).get("/api/boom")
    assert _lines(caplog)[0].startswith("GET /api/boom 500 ")
