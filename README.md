# Deepak Markets

A personal investment dashboard in the style of OpenBB Workspace, built on the open-source **[OpenBB Platform](https://github.com/OpenBB-finance/OpenBB)** data engine.

| Tab | What it shows |
|---|---|
| **Overview** | Nifty 50, Sensex, Bank Nifty, Nifty IT, USD/INR, gold, crude, S&P 500, Nasdaq and Bitcoin, plus an interactive chart, your watchlist and the latest market news |
| **Indian Stocks** | NSE/BSE watchlist (saved in your browser). Each stock gets a price chart, day and 52-week range, sector, market cap, beta, dividend yield, a company description and news |
| **Mutual Funds & SIP** | Search any Indian mutual fund (AMFI data). See its NAV chart and 1/3/5/10-year CAGR, and back-test a monthly SIP on real NAV history, with XIRR |
| **Global Markets** | World indices, top US stocks, crypto, forex and commodities |
| **News & Economy** | India vs US inflation (IMF CPI), India market news, and global economy news |

All data sources are free and need **no API keys**:
- OpenBB Platform → Yahoo Finance (prices, profiles, news) and IMF (inflation)
- [mfapi.in](https://www.mfapi.in/) → AMFI mutual fund NAVs

## Project layout

```
backend/    FastAPI server (main.py) that uses OpenBB and serves the frontend
frontend/   Plain HTML/CSS/JS dashboard (no build step) with TradingView Lightweight Charts
Dockerfile  One container runs everything
render.yaml One-click deploy on Render (free tier)
```

## Run on your computer

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate     Mac/Linux: source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Open **http://localhost:8000**. The first start takes about 30 seconds, while OpenBB builds itself.

## Put it online

### Option A: Render (simplest, one service)
1. Push this repo to GitHub.
2. On [render.com](https://render.com), go to **New → Blueprint** and pick this repo. It reads `render.yaml` and builds the Dockerfile.
3. Your dashboard will be live at `https://deepak-markets.onrender.com`. On the free plan it sleeps when idle, so the first visit takes about a minute.

### Option B: Vercel for the frontend + Render for the API
OpenBB is too large for Vercel's serverless functions, so the Python API has to run on Render (or Railway or Fly.io):
1. Deploy the backend on Render (Option A).
2. In `frontend/vercel.json`, replace `YOUR-BACKEND.onrender.com` with your Render URL.
3. On Vercel, import the repo and set **Root Directory = `frontend`**. You can then add your own domain, e.g. `markets.deepakjagalur.com`.

## Customising

- **Overview tiles, global lists, default watchlist and funds:** edit the arrays at the top of `frontend/app.js`.
- **Ticker formats:** `RELIANCE.NS` (NSE), `500325.BO` (BSE), `^NSEI` (index), `USDINR=X` (forex), `GC=F` (futures), `BTC-USD` (crypto).
- **More data:** OpenBB has many more providers (FRED, OECD, SEC, ECB…). Install the extension (e.g. `pip install openbb-oecd`) and call it from `backend/main.py` as `obb().oecd...`.

## API endpoints

| Endpoint | Description |
|---|---|
| `GET /api/quotes?symbols=TCS.NS,^NSEI` | Live quotes |
| `GET /api/history?symbol=TCS.NS&period=1Y` | Price history (1M, 3M, 6M, 1Y, 3Y, 5Y, MAX) |
| `GET /api/profile?symbol=TCS.NS` | Company profile |
| `GET /api/news?symbol=TCS.NS` or `?query=RBI` | News |
| `GET /api/economy/cpi?countries=india,united_states` | Inflation (YoY %) |
| `GET /api/mf/search?q=parag` | Search mutual funds |
| `GET /api/mf/122639` | NAV history and CAGR returns |
| `GET /api/mf/122639/sip?amount=5000&years=5` | SIP back-test with XIRR |

Interactive API docs: `/docs`

---
Prices may be delayed. This dashboard is for personal research and is not investment advice. Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) (Apache 2.0); the data engine is [OpenBB](https://github.com/OpenBB-finance/OpenBB) (Apache 2.0).
