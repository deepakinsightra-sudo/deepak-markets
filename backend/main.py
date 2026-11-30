"""Deepak Markets — backend API.

A small FastAPI server that uses the OpenBB Platform (open-source, Apache 2.0)
as its data engine, plus mfapi.in for Indian mutual fund NAVs.

Run locally:
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000
Then open http://localhost:8000
"""

from __future__ import annotations

import math
import os
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable

import httpx
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

MFAPI = "https://api.mfapi.in"
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"

app = FastAPI(title="Deepak Markets API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "*").split(","),
    allow_methods=["GET"],
    allow_headers=["*"],
)

# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

_cache: dict[str, tuple[float, Any]] = {}


def cached(key: str, ttl: int, fn: Callable[[], Any]) -> Any:
    """Tiny in-memory TTL cache so we don't hammer the data sources."""
    hit = _cache.get(key)
    if hit and time.time() - hit[0] < ttl:
        return hit[1]
    value = fn()
    _cache[key] = (time.time(), value)
    return value


_obb = None


def obb():
    """Import OpenBB lazily (first import builds its command tree)."""
    global _obb
    if _obb is None:
        from openbb import obb as _o

        _obb = _o
    return _obb


def clean(v: Any) -> Any:
    """Make values JSON-safe (NaN -> None, dates -> ISO strings)."""
    if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
        return None
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    if isinstance(v, list):
        return [clean(x) for x in v]
    return v


def rows(result) -> list[dict]:
    """Turn an OpenBB OBBject into a list of plain dicts."""
    out = []
    for r in result.results or []:
        d = r.model_dump() if hasattr(r, "model_dump") else dict(r)
        out.append(clean(d))
    return out


def fail(e: Exception):
    raise HTTPException(status_code=502, detail=f"Data source error: {e}")


PERIODS = {"1M": 31, "3M": 92, "6M": 183, "1Y": 366, "3Y": 1096, "5Y": 1827, "MAX": 365 * 30}

# --------------------------------------------------------------------------
# Markets (stocks, indices, forex, crypto, commodities) — via OpenBB/yfinance
# --------------------------------------------------------------------------


@app.get("/api/health")
def health():
    return {"ok": True, "time": datetime.utcnow().isoformat()}


@app.get("/api/quotes")
def quotes(symbols: str = Query(..., description="Comma separated, e.g. RELIANCE.NS,^NSEI")):
    syms = ",".join(s.strip().upper() for s in symbols.split(",") if s.strip())
    if not syms:
        raise HTTPException(400, "No symbols given")

    def load():
        res = obb().yfinance.equity.price.quote(symbol=syms, provider="yfinance")
        keep = ["symbol", "name", "last_price", "change", "change_percent", "prev_close",
                "open", "high", "low", "volume", "year_high", "year_low", "currency", "exchange"]
        out = []
        for r in rows(res):
            q = {k: r.get(k) for k in keep}
            # Fill change if the provider left it blank
            if q["change"] is None and q["last_price"] and q["prev_close"]:
                q["change"] = q["last_price"] - q["prev_close"]
            if q["change_percent"] is None and q["change"] is not None and q["prev_close"]:
                q["change_percent"] = q["change"] / q["prev_close"]
            out.append(q)
        return out

    try:
        return cached(f"q:{syms}", 60, load)
    except Exception as e:
        fail(e)


@app.get("/api/history")
def history(symbol: str, period: str = "1Y"):
    days = PERIODS.get(period.upper(), 366)
    start = (date.today() - timedelta(days=days)).isoformat()
    sym = symbol.strip().upper()

    def load():
        res = obb().yfinance.equity.price.historical(symbol=sym, start_date=start, provider="yfinance")
        return [
            {k: r.get(k) for k in ("date", "open", "high", "low", "close", "volume")}
            for r in rows(res)
        ]

    try:
        return cached(f"h:{sym}:{period}", 300, load)
    except Exception as e:
        fail(e)


@app.get("/api/profile")
def profile(symbol: str):
    sym = symbol.strip().upper()
    keep = ["symbol", "name", "long_description", "sector", "industry_category", "company_url",
            "employees", "market_cap", "dividend_yield", "beta", "currency", "stock_exchange",
            "hq_address_city", "hq_country"]

    def load():
        res = obb().yfinance.equity.profile(symbol=sym, provider="yfinance")
        r = rows(res)
        return {k: r[0].get(k) for k in keep} if r else {}

    try:
        return cached(f"p:{sym}", 3600, load)
    except Exception as e:
        fail(e)


@app.get("/api/news")
def news(symbol: str | None = None, query: str | None = None, limit: int = 15):
    def load():
        kwargs: dict[str, Any] = {"limit": limit, "fetch_body": False}
        if symbol:
            kwargs["symbol"] = symbol.strip().upper()
        else:
            kwargs["query"] = query or "Indian stock market Sensex Nifty"
        res = obb().yfinance.news(provider="yfinance", **kwargs)
        return [
            {k: r.get(k) for k in ("title", "date", "author", "excerpt", "url", "symbols")}
            for r in rows(res)
        ]

    try:
        return cached(f"n:{symbol}:{query}:{limit}", 600, load)
    except Exception as e:
        fail(e)


# --------------------------------------------------------------------------
# Economy — via OpenBB/IMF
# --------------------------------------------------------------------------


@app.get("/api/economy/cpi")
def cpi(countries: str = "india,united_states", years: int = 5):
    start = date(date.today().year - years, 1, 1).isoformat()

    def load():
        res = obb().imf.cpi(country=countries, transform="yoy", frequency="monthly",
                            start_date=start, provider="imf")
        out: dict[str, list] = {}
        for r in rows(res):
            name = r.get("country") or r.get("country_code") or "?"
            val = r.get("value")
            if val is None:
                continue
            # IMF may report percent as a fraction or a number; normalise to %
            out.setdefault(name, []).append({"date": r.get("date"), "value": val})
        for k in out:
            out[k].sort(key=lambda x: x["date"])
            vals = [abs(p["value"]) for p in out[k]]
            if vals and max(vals) < 1:  # fractions -> percent
                for p in out[k]:
                    p["value"] = p["value"] * 100
        return out

    try:
        return cached(f"cpi:{countries}:{years}", 86400, load)
    except Exception as e:
        fail(e)


# --------------------------------------------------------------------------
# Indian mutual funds — via mfapi.in (free, AMFI data)
# --------------------------------------------------------------------------


def _get(url: str, params: dict | None = None):
    with httpx.Client(timeout=20) as c:
        r = c.get(url, params=params)
        r.raise_for_status()
        return r.json()


def _nav_series(code: int) -> tuple[dict, list[tuple[date, float]]]:
    def load():
        return _get(f"{MFAPI}/mf/{code}")

    data = cached(f"mf:{code}", 3600 * 6, load)
    series = []
    for p in data.get("data", []):
        try:
            series.append((datetime.strptime(p["date"], "%d-%m-%Y").date(), float(p["nav"])))
        except (KeyError, ValueError):
            continue
    series.sort()
    return data.get("meta", {}), series


def _nav_on(series: list[tuple[date, float]], d: date) -> float | None:
    """NAV on the latest trading day on or before d."""
    lo, hi, ans = 0, len(series) - 1, None
    while lo <= hi:
        mid = (lo + hi) // 2
        if series[mid][0] <= d:
            ans = series[mid][1]
            lo = mid + 1
        else:
            hi = mid - 1
    return ans


@app.get("/api/mf/search")
def mf_search(q: str = Query(..., min_length=2)):
    try:
        res = cached(f"mfs:{q.lower()}", 3600, lambda: _get(f"{MFAPI}/mf/search", {"q": q}))
        return res[:40]
    except Exception as e:
        fail(e)


@app.get("/api/mf/{code}")
def mf_detail(code: int, period: str = "5Y"):
    try:
        meta, s = _nav_series(code)
    except Exception as e:
        fail(e)
    if not s:
        raise HTTPException(404, "No NAV data for this scheme")

    last_d, last_nav = s[-1]
    returns = {}
    for label, yrs in (("1Y", 1), ("3Y", 3), ("5Y", 5), ("10Y", 10)):
        then = last_d - timedelta(days=round(365.25 * yrs))
        if s[0][0] > then:
            returns[label] = None
            continue
        old = _nav_on(s, then)
        returns[label] = ((last_nav / old) ** (1 / yrs) - 1) * 100 if old else None

    days = PERIODS.get(period.upper(), 1827)
    cutoff = last_d - timedelta(days=days)
    hist = [{"date": d.isoformat(), "nav": n} for d, n in s if d >= cutoff]
    return {
        "meta": meta,
        "latest": {"date": last_d.isoformat(), "nav": last_nav},
        "returns_cagr": returns,
        "history": hist,
    }


@app.get("/api/mf/{code}/sip")
def mf_sip(code: int, amount: float = 5000, years: int = 5, day: int = 5):
    """Back-test a monthly SIP on real NAV history."""
    try:
        meta, s = _nav_series(code)
    except Exception as e:
        fail(e)
    if not s:
        raise HTTPException(404, "No NAV data for this scheme")

    last_d, last_nav = s[-1]
    # Exactly years*12 monthly instalments, ending this month
    months_back = years * 12 - 1
    y0, m0 = divmod(last_d.year * 12 + last_d.month - 1 - months_back, 12)
    start = date(y0, m0 + 1, 1)
    if start < s[0][0]:
        start = date(s[0][0].year, s[0][0].month, 1)
        if start < s[0][0]:
            m = start.month % 12 + 1
            start = date(start.year + (start.month == 12), m, 1)

    units = invested = 0.0
    flows: list[tuple[date, float]] = []
    timeline = []
    y, m = start.year, start.month
    while True:
        d = date(y, m, min(day, 28))
        if d > last_d:
            break
        nav = _nav_on(s, d)
        if nav:
            units += amount / nav
            invested += amount
            flows.append((d, -amount))
            timeline.append({"date": d.isoformat(), "invested": round(invested, 2),
                             "value": round(units * nav, 2)})
        m += 1
        if m > 12:
            y, m = y + 1, 1

    value = units * last_nav
    flows.append((last_d, value))
    return {
        "meta": meta,
        "installments": len(timeline),
        "invested": round(invested, 2),
        "value": round(value, 2),
        "gain": round(value - invested, 2),
        "xirr": _xirr(flows),
        "timeline": timeline,
    }


def _xirr(flows: list[tuple[date, float]]) -> float | None:
    if len(flows) < 2:
        return None
    t0 = flows[0][0]

    def npv(r):
        return sum(cf / (1 + r) ** ((d - t0).days / 365.0) for d, cf in flows)

    lo, hi = -0.99, 10.0
    if npv(lo) * npv(hi) > 0:
        return None
    for _ in range(200):
        mid = (lo + hi) / 2
        if npv(lo) * npv(mid) <= 0:
            hi = mid
        else:
            lo = mid
    return round(mid * 100, 2)


# --------------------------------------------------------------------------
# Frontend (served from the same server, so one deploy runs everything)
# --------------------------------------------------------------------------

if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")

    @app.get("/")
    def index():
        return FileResponse(FRONTEND_DIR / "index.html")
