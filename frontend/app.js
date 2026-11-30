/* Deepak Markets — frontend logic (plain JS, no build step). */
const API = (window.API_BASE || "").replace(/\/$/, "");
const $ = (s) => document.querySelector(s);
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

// ---------- Config ----------
const OVERVIEW = [
  ["^NSEI", "NIFTY 50"], ["^BSESN", "SENSEX"], ["^NSEBANK", "BANK NIFTY"], ["^CNXIT", "NIFTY IT"],
  ["USDINR=X", "USD / INR"], ["GC=F", "Gold (USD/oz)"], ["CL=F", "Crude Oil"], ["^GSPC", "S&P 500"],
  ["^IXIC", "NASDAQ"], ["BTC-USD", "Bitcoin"],
];
const GLOBAL = {
  "US & World Indices": [["^GSPC", "S&P 500"], ["^DJI", "Dow Jones"], ["^IXIC", "NASDAQ"], ["^FTSE", "FTSE 100"], ["^N225", "Nikkei 225"], ["^HSI", "Hang Seng"]],
  "US Stocks": [["AAPL", "Apple"], ["MSFT", "Microsoft"], ["NVDA", "NVIDIA"], ["GOOGL", "Alphabet"], ["AMZN", "Amazon"], ["TSLA", "Tesla"]],
  "Crypto, Forex & Commodities": [["BTC-USD", "Bitcoin"], ["ETH-USD", "Ethereum"], ["USDINR=X", "USD/INR"], ["EURINR=X", "EUR/INR"], ["GC=F", "Gold"], ["SI=F", "Silver"], ["CL=F", "Crude Oil"]],
};
const DEFAULT_WATCH = ["RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS", "ICICIBANK.NS", "SBIN.NS", "BHARTIARTL.NS", "ITC.NS"];
const DEFAULT_FUNDS = [
  { code: 122639, name: "Parag Parikh Flexi Cap Fund - Direct Plan - Growth" },
  { code: 120716, name: "UTI Nifty 50 Index Fund - Direct Plan - Growth" },
];

let watch = LS.get("dm.watch", DEFAULT_WATCH);
let funds = LS.get("dm.funds", DEFAULT_FUNDS);
const state = { ov: ["^NSEI", "NIFTY 50", "1Y"], stock: [null, null, "1Y"], gl: ["^GSPC", "S&P 500", "1Y"], mf: [null, null, "5Y"] };

// ---------- Helpers ----------
async function api(path) {
  const r = await fetch(API + path);
  if (!r.ok) {
    let msg = r.statusText;
    try { msg = (await r.json()).detail || msg; } catch {}
    throw new Error(msg);
  }
  $("#statusDot").className = "dot ok";
  return r.json();
}
const fmt = (n, d = 2) => (n == null || isNaN(n) ? "—" : Number(n).toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
const inr = (n) => (n == null ? "—" : "₹" + fmt(n, 0));
const pct = (p) => (p == null ? "—" : (p >= 0 ? "+" : "") + fmt(p * 100) + "%");
const cls = (v) => (v == null ? "" : v >= 0 ? "up" : "down");
const big = (n, cur) => {
  if (n == null) return "—";
  const a = Math.abs(n);
  if (cur === "INR") {
    if (a >= 1e12) return "₹" + fmt(n / 1e12) + " L Cr";
    if (a >= 1e7) return "₹" + fmt(n / 1e7, 0) + " Cr";
  }
  if (a >= 1e12) return fmt(n / 1e12) + "T";
  if (a >= 1e9) return fmt(n / 1e9) + "B";
  if (a >= 1e7) return fmt(n / 1e7) + " Cr";
  return fmt(n, 0);
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const msg = (el, text, kind = "loading") => { el.innerHTML = `<div class="${kind}">${esc(text)}</div>`; };
const ago = (iso) => {
  if (!iso) return "";
  const m = (Date.now() - new Date(iso)) / 60000;
  if (m < 60) return Math.max(1, Math.round(m)) + "m ago";
  if (m < 1440) return Math.round(m / 60) + "h ago";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};

// ---------- Charts ----------
const charts = {};
function chart(id) {
  if (charts[id]) return charts[id];
  const el = document.getElementById(id);
  const c = LightweightCharts.createChart(el, {
    autoSize: true,
    layout: { background: { color: "transparent" }, textColor: "#8a93a6", fontFamily: "Inter" },
    grid: { vertLines: { color: "#1b2230" }, horzLines: { color: "#1b2230" } },
    rightPriceScale: { borderColor: "#232b3b" },
    timeScale: { borderColor: "#232b3b" },
    crosshair: { mode: 0 },
  });
  charts[id] = { c, series: [] };
  return charts[id];
}
function clearSeries(ch) { ch.series.forEach((s) => ch.c.removeSeries(s)); ch.series = []; }
function areaChart(id, points, color) {
  const ch = chart(id);
  clearSeries(ch);
  const up = points.length > 1 && points[points.length - 1].value >= points[0].value;
  const col = color || (up ? "#22c55e" : "#ef4444");
  const s = ch.c.addAreaSeries({ lineColor: col, topColor: col + "55", bottomColor: col + "05", lineWidth: 2 });
  s.setData(points);
  ch.series.push(s);
  ch.c.timeScale().fitContent();
}
function linesChart(id, sets) {
  const ch = chart(id);
  clearSeries(ch);
  sets.forEach(({ data, color, title }) => {
    const s = ch.c.addLineSeries({ color, lineWidth: 2, title });
    s.setData(data);
    ch.series.push(s);
  });
  ch.c.timeScale().fitContent();
}
const toPts = (rows, key = "close") => {
  const seen = new Set();
  return rows
    .filter((r) => r[key] != null && r.date)
    .map((r) => ({ time: r.date.slice(0, 10), value: r[key] }))
    .filter((p) => (seen.has(p.time) ? false : seen.add(p.time)));
};

async function priceChart(target, chartId, titleId) {
  const [sym, name, period] = state[target];
  if (!sym) return;
  if (titleId) $(titleId).textContent = name || sym;
  try {
    const rows = await api(`/api/history?symbol=${encodeURIComponent(sym)}&period=${period}`);
    areaChart(chartId, toPts(rows));
  } catch (e) {
    clearSeries(chart(chartId));
    console.error(e);
  }
}

function periodButtons() {
  document.querySelectorAll(".periods").forEach((box) => {
    const t = box.dataset.target;
    const opts = t === "mf" ? ["1Y", "3Y", "5Y", "MAX"] : ["1M", "6M", "1Y", "5Y"];
    box.innerHTML = opts.map((p) => `<button data-p="${p}" class="${p === state[t][2] ? "active" : ""}">${p}</button>`).join("");
    box.onclick = (e) => {
      const p = e.target.dataset.p;
      if (!p) return;
      state[t][2] = p;
      box.querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.p === p));
      ({ ov: () => priceChart("ov", "ovChart"), stock: () => priceChart("stock", "stockChart"), gl: () => priceChart("gl", "glChart"), mf: () => loadFund() })[t]();
    };
  });
}

// ---------- News ----------
async function loadNews(el, params) {
  msg(el, "Loading news…");
  try {
    const items = await api("/api/news?" + new URLSearchParams(params));
    if (!items.length) return msg(el, "No news found", "empty");
    el.innerHTML = items
      .map((n) => `<li><a href="${esc(n.url)}" target="_blank" rel="noopener">${esc(n.title)}</a>
        <div class="meta">${esc(n.author || "")} · ${ago(n.date)}</div></li>`)
      .join("");
  } catch (e) { msg(el, "News unavailable: " + e.message, "error"); }
}

// ---------- Quotes ----------
async function getQuotes(symbols) {
  const list = await api("/api/quotes?symbols=" + encodeURIComponent(symbols.join(",")));
  const map = {};
  list.forEach((q) => (map[q.symbol] = q));
  return map;
}

function watchRows(el, q, symbols, { removable = false, selected } = {}) {
  el.innerHTML = `<tr><th>Symbol</th><th>Price</th><th>Change</th>${removable ? "<th></th>" : ""}</tr>` +
    symbols.map((s) => {
      const x = q[s] || {};
      return `<tr class="row ${s === selected ? "sel" : ""}" data-s="${esc(s)}">
        <td><span class="sym">${esc(s.replace(/\.(NS|BO)$/, ""))}</span><span class="nm">${esc(x.name || "")}</span></td>
        <td class="num">${fmt(x.last_price)}</td>
        <td class="num ${cls(x.change_percent)}">${pct(x.change_percent)}</td>
        ${removable ? `<td><button class="x" data-rm="${esc(s)}" title="Remove">✕</button></td>` : ""}</tr>`;
    }).join("");
}

// ---------- Overview ----------
async function loadOverview() {
  const tiles = $("#overviewTiles");
  tiles.innerHTML = OVERVIEW.map(([s, n]) => `<div class="tile ${s === state.ov[0] ? "sel" : ""}" data-s="${s}" data-n="${n}"><div class="n">${n}</div><div class="p">…</div><div class="chg">&nbsp;</div></div>`).join("");
  tiles.onclick = (e) => {
    const t = e.target.closest(".tile");
    if (!t) return;
    tiles.querySelectorAll(".tile").forEach((x) => x.classList.toggle("sel", x === t));
    state.ov[0] = t.dataset.s; state.ov[1] = t.dataset.n;
    priceChart("ov", "ovChart", "#ovChartTitle");
  };
  priceChart("ov", "ovChart", "#ovChartTitle");
  loadNews($("#ovNews"), { query: "Sensex Nifty Indian stock market", limit: 10 });

  try {
    const q = await getQuotes([...OVERVIEW.map((o) => o[0]), ...watch]);
    tiles.querySelectorAll(".tile").forEach((t) => {
      const x = q[t.dataset.s] || {};
      t.querySelector(".p").textContent = fmt(x.last_price);
      const c = t.querySelector(".chg");
      c.className = "chg " + cls(x.change_percent);
      c.textContent = x.change == null ? "—" : `${x.change >= 0 ? "+" : ""}${fmt(x.change)} (${pct(x.change_percent)})`;
    });
    watchRows($("#ovWatch"), q, watch);
  } catch (e) {
    $("#statusDot").className = "dot err";
    msg($("#ovWatch"), "Could not load quotes: " + e.message, "error");
  }
  $("#ovWatch").onclick = (e) => {
    const r = e.target.closest("tr.row");
    if (r) openStock(r.dataset.s);
  };
}

// ---------- Indian stocks ----------
async function loadWatch() {
  const el = $("#watchTable");
  if (!watch.length) return msg(el, "Your watchlist is empty", "empty");
  try { watchRows(el, await getQuotes(watch), watch, { removable: true, selected: state.stock[0] }); }
  catch (e) { msg(el, "Could not load quotes: " + e.message, "error"); }
}
$("#watchTable").onclick = (e) => {
  const rm = e.target.dataset.rm;
  if (rm) { watch = watch.filter((s) => s !== rm); LS.set("dm.watch", watch); loadWatch(); return; }
  const r = e.target.closest("tr.row");
  if (r) openStock(r.dataset.s);
};
$("#addWatch").onsubmit = (e) => {
  e.preventDefault();
  let s = $("#addWatchInput").value.trim().toUpperCase();
  if (!s) return;
  if (!/[.=^-]/.test(s)) s += ".NS"; // plain Indian ticker -> NSE
  if (!watch.includes(s)) { watch.push(s); LS.set("dm.watch", watch); }
  $("#addWatchInput").value = "";
  loadWatch();
};

async function openStock(sym) {
  sym = sym.toUpperCase();
  showTab("india");
  state.stock[0] = sym; state.stock[1] = sym;
  $("#stockTitle").textContent = sym;
  document.querySelectorAll("#watchTable tr.row").forEach((r) => r.classList.toggle("sel", r.dataset.s === sym));
  $("#stockStats").innerHTML = ""; $("#stockProfile").innerHTML = "";
  priceChart("stock", "stockChart");
  loadNews($("#stockNews"), { symbol: sym, limit: 12 });

  api("/api/quotes?symbols=" + encodeURIComponent(sym)).then(([q]) => {
    if (!q) return;
    $("#stockTitle").textContent = `${q.name || sym} (${sym})`;
    const st = [["Price", fmt(q.last_price)], ["Change", `<span class="${cls(q.change_percent)}">${pct(q.change_percent)}</span>`],
      ["Day range", `${fmt(q.low)} – ${fmt(q.high)}`], ["52W range", `${fmt(q.year_low)} – ${fmt(q.year_high)}`], ["Volume", big(q.volume)]];
    $("#stockStats").innerHTML = st.map(([l, v]) => `<div class="stat"><div class="l">${l}</div><div class="v">${v}</div></div>`).join("");
  }).catch(() => {});

  api("/api/profile?symbol=" + encodeURIComponent(sym)).then((p) => {
    if (!p || !p.name) return;
    $("#stockProfile").innerHTML = `<div><b>${esc(p.sector || "")}</b>${p.industry_category ? " · " + esc(p.industry_category) : ""}
      · Mkt cap <b>${big(p.market_cap, p.currency)}</b> ${p.currency && p.currency !== "INR" ? esc(p.currency) : ""}
      ${p.beta != null ? `· Beta <b>${fmt(p.beta)}</b>` : ""}
      ${p.dividend_yield != null ? `· Div. yield <b>${fmt(p.dividend_yield > 1 ? p.dividend_yield : p.dividend_yield * 100)}%</b>` : ""}
      ${p.company_url ? `· <a href="${esc(p.company_url)}" target="_blank" rel="noopener">Website</a>` : ""}</div>
      <p>${esc(p.long_description || "")}</p>`;
  }).catch(() => {});
}

// ---------- Mutual funds ----------
function renderSaved() {
  const el = $("#mfSaved");
  if (!funds.length) return msg(el, "No saved funds yet", "empty");
  el.innerHTML = funds.map((f) => `<li data-c="${f.code}" data-n="${esc(f.name)}"><span>${esc(f.name)}</span><small>${f.code}</small></li>`).join("");
}
$("#mfSaved").onclick = $("#mfResults").onclick = (e) => {
  const li = e.target.closest("li[data-c]");
  if (li) { state.mf[0] = +li.dataset.c; state.mf[1] = li.dataset.n; loadFund(); runSip(); }
};
$("#mfSearch").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("#mfQuery").value.trim();
  const el = $("#mfResults");
  if (q.length < 2) return;
  msg(el, "Searching…");
  try {
    const res = await api("/api/mf/search?q=" + encodeURIComponent(q));
    el.innerHTML = res.length ? res.map((f) => `<li data-c="${f.schemeCode}" data-n="${esc(f.schemeName)}"><span>${esc(f.schemeName)}</span><small>${f.schemeCode}</small></li>`).join("") : '<div class="empty">No funds found</div>';
  } catch (err) { msg(el, "Search failed: " + err.message, "error"); }
};
$("#mfSaveBtn").onclick = () => {
  const [code, name] = state.mf;
  if (funds.some((f) => f.code === code)) funds = funds.filter((f) => f.code !== code);
  else funds.push({ code, name });
  LS.set("dm.funds", funds);
  renderSaved(); saveBtnLabel();
};
const saveBtnLabel = () => { $("#mfSaveBtn").hidden = !state.mf[0]; $("#mfSaveBtn").textContent = funds.some((f) => f.code === state.mf[0]) ? "★ Saved" : "☆ Save"; };

async function loadFund() {
  const [code, name, period] = state.mf;
  if (!code) return;
  $("#mfTitle").textContent = name; saveBtnLabel();
  msg($("#mfStats"), "Loading NAV history…");
  try {
    const d = await api(`/api/mf/${code}?period=${period}`);
    $("#mfTitle").textContent = d.meta.scheme_name || name;
    const r = d.returns_cagr;
    const st = [["NAV", "₹" + fmt(d.latest.nav, 4)], ["As of", new Date(d.latest.date).toLocaleDateString("en-IN")],
      ["1Y return", r["1Y"]], ["3Y CAGR", r["3Y"]], ["5Y CAGR", r["5Y"]], ["10Y CAGR", r["10Y"]]];
    $("#mfStats").innerHTML = st.map(([l, v]) => {
      const val = typeof v === "number" ? `<span class="${cls(v)}">${fmt(v)}%</span>` : v ?? "—";
      return `<div class="stat"><div class="l">${l}</div><div class="v">${val}</div></div>`;
    }).join("") + `<div class="stat" style="grid-column:1/-1"><div class="l">Category · AMC</div><div class="v" style="font-size:13px;font-family:Inter">${esc(d.meta.scheme_category || "")} · ${esc(d.meta.fund_house || "")}</div></div>`;
    areaChart("mfChart", toPts(d.history, "nav"), "#3b82f6");
  } catch (e) { msg($("#mfStats"), "Could not load fund: " + e.message, "error"); }
}

async function runSip() {
  const code = state.mf[0];
  if (!code) return;
  const p = new URLSearchParams({ amount: $("#sipAmt").value, years: $("#sipYrs").value, day: $("#sipDay").value });
  msg($("#sipStats"), "Running back-test…");
  try {
    const d = await api(`/api/mf/${code}/sip?${p}`);
    const st = [["Instalments", d.installments], ["Invested", inr(d.invested)], ["Value today", inr(d.value)],
      ["Gain", `<span class="${cls(d.gain)}">${inr(d.gain)}</span>`], ["XIRR", d.xirr == null ? "—" : `<span class="${cls(d.xirr)}">${fmt(d.xirr)}%</span>`]];
    $("#sipStats").innerHTML = st.map(([l, v]) => `<div class="stat"><div class="l">${l}</div><div class="v">${v}</div></div>`).join("");
    linesChart("sipChart", [
      { data: d.timeline.map((t) => ({ time: t.date, value: t.value })), color: "#22c55e", title: "Value" },
      { data: d.timeline.map((t) => ({ time: t.date, value: t.invested })), color: "#8a93a6", title: "Invested" },
    ]);
  } catch (e) { msg($("#sipStats"), "SIP back-test failed: " + e.message, "error"); }
}
$("#sipForm").onsubmit = (e) => { e.preventDefault(); runSip(); };

// ---------- Global ----------
async function loadGlobal() {
  const box = $("#globalGroups");
  box.innerHTML = Object.keys(GLOBAL).map((g, i) => `<div class="card"><div class="card-head"><h3>${g}</h3></div><table class="tbl" id="gl${i}"><tr><td class="loading">Loading…</td></tr></table></div>`).join("");
  priceChart("gl", "glChart", "#glChartTitle");
  const all = Object.values(GLOBAL).flat();
  try {
    const q = await getQuotes(all.map((a) => a[0]));
    Object.values(GLOBAL).forEach((items, i) => {
      $("#gl" + i).innerHTML = `<tr><th>Name</th><th>Price</th><th>Change</th></tr>` + items.map(([s, n]) => {
        const x = q[s] || {};
        return `<tr class="row" data-s="${s}" data-n="${esc(n)}"><td><span class="sym">${esc(n)}</span><span class="nm">${esc(s)}</span></td>
          <td class="num">${fmt(x.last_price)}</td><td class="num ${cls(x.change_percent)}">${pct(x.change_percent)}</td></tr>`;
      }).join("");
    });
  } catch (e) { box.querySelectorAll("table").forEach((t) => msg(t, "Could not load quotes: " + e.message, "error")); }
  box.onclick = (e) => {
    const r = e.target.closest("tr.row");
    if (!r) return;
    state.gl[0] = r.dataset.s; state.gl[1] = r.dataset.n;
    priceChart("gl", "glChart", "#glChartTitle");
  };
}

// ---------- News & economy ----------
async function loadEconomy() {
  loadNews($("#newsIndia"), { query: "India economy RBI Sensex Nifty", limit: 15 });
  loadNews($("#newsGlobal"), { query: "global markets Federal Reserve economy", limit: 15 });
  try {
    const d = await api("/api/economy/cpi?countries=india,united_states&years=5");
    const colors = ["#f5a524", "#3b82f6", "#22c55e", "#ef4444"];
    const sets = Object.entries(d).map(([name, pts], i) => ({
      title: name, color: colors[i % colors.length],
      data: pts.map((p) => ({ time: p.date.slice(0, 10), value: p.value })),
    }));
    linesChart("cpiChart", sets);
    $("#cpiLegend").innerHTML = sets.map((s) => `<span style="--c:${s.color}">${esc(s.title)}</span>`).join("");
  } catch (e) { msg($("#cpiLegend"), "Inflation data unavailable: " + e.message, "error"); }
}

// ---------- Tabs & boot ----------
const loaded = {};
const loaders = {
  overview: loadOverview,
  india: () => { loadWatch(); if (!state.stock[0] && watch[0]) openStock(watch[0]); },
  funds: () => { renderSaved(); if (!state.mf[0] && funds[0]) { state.mf[0] = funds[0].code; state.mf[1] = funds[0].name; loadFund(); runSip(); } },
  global: loadGlobal,
  news: loadEconomy,
};
function showTab(name) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + name));
  if (!loaded[name]) { loaded[name] = true; loaders[name](); }
  location.hash = name;
}
$("#tabs").onclick = (e) => { const t = e.target.dataset.tab; if (t) showTab(t); };
$("#searchForm").onsubmit = (e) => {
  e.preventDefault();
  let s = $("#searchInput").value.trim().toUpperCase();
  if (!s) return;
  openStock(s);
  $("#searchInput").value = "";
};
setInterval(() => { $("#clock").textContent = new Date().toLocaleTimeString("en-IN", { hour12: false, timeZone: "Asia/Kolkata" }) + " IST"; }, 1000);

periodButtons();
showTab((location.hash || "#overview").slice(1) in loaders ? location.hash.slice(1) || "overview" : "overview");
// Refresh quotes every 2 minutes on the overview
setInterval(() => { if ($("#tab-overview").classList.contains("active")) { loaded.overview = false; showTab("overview"); } }, 120000);
