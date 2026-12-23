// Fetches recent candles from Delta Exchange India's public API (no key, no sign-in)
// and writes site/data/<SYMBOL>_<tf>.json for the page to load. If a fetch fails,
// the copy already published on the live page is kept, so the site never goes blank.
import { mkdir, writeFile } from "node:fs/promises";

const API = process.env.DELTA_API || "https://api.india.delta.exchange";
const SYMBOLS = ["BTCUSD", "PAXGUSD", "XAUTUSD", "SILVERUSD"];
const TFS = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "1d": 86400, "1w": 604800 };
const WANT = 1020;                     // a little over 1000 so every timeframe keeps 1000 where Delta has them
const OUT = new URL("../site/data/", import.meta.url);
const PREV = (process.env.PREV_BASE || "").replace(/\/?$/, "/");
const UA = "delta-desk-history/1.0 (+github pages)";
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function getJSON(url){
  for (let k = 0; k < 3; k++){
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" } });
      if (r.status === 429){ await sleep(3000 * (k + 1)); continue; }
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e){ if (k === 2) throw e; await sleep(1000 * (k + 1)); }
  }
}
async function candles(sym, tf, any = false){   // any: funding and OI series, which can be zero or negative
  const sec = TFS[tf], now = Math.floor(Date.now() / 1000), stop = now - sec * (WANT + 2);
  const m = new Map(); let end = now;
  for (let k = 0; k < 12 && end > stop; k++){
    const j = await getJSON(`${API}/v2/history/candles?resolution=${tf}&symbol=${sym}&start=${stop}&end=${end}`);
    if (!j || j.success === false) throw new Error(JSON.stringify(j && j.error || j).slice(0, 200));
    const got = (j.result || []).map(c => [+c.time, +c.open, +c.high, +c.low, +c.close, +(c.volume || 0)])
      .filter(a => a.slice(0, 5).every(Number.isFinite) && (any || a[4] > 0));
    if (!got.length) break;
    got.forEach(a => m.set(a[0], a));
    const first = Math.min(...got.map(a => a[0]));
    if (first <= stop + sec || got.length < 2) break;
    end = first - 1;
    await sleep(150);
  }
  return [...m.values()].sort((a, b) => a[0] - b[0]).slice(-WANT);
}
async function previous(file){
  if (!PREV.startsWith("http")) return null;
  try { const r = await fetch(PREV + "data/" + file, { headers: { "User-Agent": UA } }); return r.ok ? await r.json() : null; }
  catch { return null; }
}


// ---------- news: recent headlines that can move each market ----------
// Google News RSS search first, Bing News RSS if Google returns nothing. No keys; headlines only.
const NEWSQ = {
  BTCUSD: ["bitcoin price", "bitcoin ETF flows", "crypto regulation"],
  PAXGUSD: ["gold price", "PAX Gold PAXG", "central bank gold buying"],
  XAUTUSD: ["gold price", "Tether Gold XAUT", "gold demand"],
  SILVERUSD: ["silver price", "silver demand industrial", "silver market"],
  MACRO: ["Federal Reserve interest rates", "US dollar index", "US inflation CPI"]
};
const ent = t => t.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/<[^>]+>/g, "").trim();
function rssItems(xml){
  const out = [];
  for (const m of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)){
    const it = m[0], tag = n => { const r = it.match(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)<\\/${n}>`)); return r ? ent(r[1]) : ""; };
    let title = tag("title"), source = tag("source"), link = tag("link"), at = Date.parse(tag("pubDate"));
    if (!source){ const k = title.lastIndexOf(" - "); if (k > 20){ source = title.slice(k + 3); title = title.slice(0, k); } }
    else if (title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
    if (!title || !/^https:\/\//.test(link) || !Number.isFinite(at)) continue;
    out.push({title: title.slice(0, 240), source: source.slice(0, 80), link, at});
  }
  return out;
}
// price tickers, odds pages and converter pages carry no news
const NEWS_JUNK = /live exchange rate|prediction (?:&|and) odds|\bprice (?:at|on) \d|\bto [A-Z0-9]{2,} - |price prediction|price today/i;
const NEWS_JUNK_SRC = /^(?:bleap|og prediction markets|coincodex|changelly|coinmarketcap|coingecko|investing\.com india)$/i;
async function newsFor(q){
  const urls = [`https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:3d")}&hl=en-IN&gl=IN&ceid=IN:en`,
                `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&qft=interval%3d%227%22`];
  for (const u of urls){
    try { const r = await fetch(u, {headers: {"User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml"}});
      if (!r.ok) continue; const items = rssItems(await r.text()); if (items.length) return items; } catch {}
  }
  return [];
}
const THEMES = [["Rates & Fed", /\b(fed|fomc|powell|rate cut|rate hike|interest rate|yield|treasur)/i], ["Inflation", /\b(inflation|cpi|pce|price index)/i],
  ["Dollar", /\b(dollar|dxy|greenback|rupee)/i], ["ETF & flows", /\b(etf|inflow|outflow|fund flow|holdings)/i], ["Regulation", /\b(sec|regulat|ban|law|bill|tax|cftc|rbi|sebi)/i],
  ["Geopolitics", /\b(war|tariff|sanction|conflict|geopolit|election|china|russia|iran|israel)/i], ["Central banks", /\b(central bank|pboc|ecb|boj|reserve bank)/i],
  ["Supply & demand", /\b(supply|demand|mine|mining|output|shortage|deficit|surplus|industrial|solar|jewel)/i], ["Security", /\b(hack|exploit|stolen|breach)/i],
  ["Price move", /\b(surge|soar|rall|jump|plunge|slump|tumble|crash|record|high|low|drop|fall|rise|gain)/i]];
async function writeNews(){
  for (const [key, qs] of Object.entries(NEWSQ)){
    const seen = new Set(), all = [];
    for (const q of qs){ for (const it of await newsFor(q)){ const k = it.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").slice(0, 80); if (seen.has(k) || NEWS_JUNK.test(it.title) || NEWS_JUNK_SRC.test(it.source || "")) continue; seen.add(k); all.push(it); } await sleep(400); }
    all.sort((a, b) => b.at - a.at);
    const items = all.slice(0, 30).map(it => ({...it, themes: THEMES.filter(([, re]) => re.test(it.title)).map(([n]) => n).slice(0, 2)}));
    let doc = {key, updated: new Date().toISOString(), items};
    if (!items.length){ const old = await previous(`news_${key}.json`); if (old && old.items) doc = old; }
    await writeFile(new URL(`news_${key}.json`, OUT), JSON.stringify(doc));
    console.log(`news_${key}.json`.padEnd(22), String(doc.items.length).padStart(4), "headlines", items.length ? "fresh" : "kept/none");
  }
}

await mkdir(OUT, { recursive: true });
const report = { updated: new Date().toISOString(), files: {} };
let fresh = 0, kept = 0, missing = 0;
// Price candles, plus Delta's funding-rate (FUNDING:) and open-interest (OI:) history for the Charts tab.
for (const kind of ["", "FUNDING", "OI"])
for (const sym of SYMBOLS){
  for (const tf of Object.keys(TFS)){
    const file = kind ? `${kind}_${sym}_${tf}.json` : `${sym}_${tf}.json`;
    let doc = null, note;
    try {
      const c = await candles(kind ? `${kind}:${sym}` : sym, tf, !!kind);
      if (c.length){ doc = { symbol: sym, resolution: tf, updated: new Date().toISOString(), source: API, candles: c }; note = "fresh"; fresh++; }
      else note = "Delta returned no candles";
    } catch (e){ note = "fetch failed: " + e.message; }
    if (!doc){
      const old = await previous(file);
      if (old && Array.isArray(old.candles) && old.candles.length){ doc = old; note += "; kept the published copy"; kept++; }
      else missing++;
    }
    if (doc) await writeFile(new URL(file, OUT), JSON.stringify(doc));
    report.files[file] = { bars: doc ? doc.candles.length : 0, updated: doc ? doc.updated : null, note };
    console.log(`${file.padEnd(26)} ${String(doc ? doc.candles.length : 0).padStart(4)} bars  ${note}`);
    await sleep(200);
  }
}
try { await writeNews(); } catch (e){ console.log("news failed:", e.message); }
await writeFile(new URL("manifest.json", OUT), JSON.stringify(report, null, 1));
console.log(`fresh ${fresh}, kept ${kept}, missing ${missing}`);
if (!fresh && !kept) process.exitCode = 1;   // nothing at all to publish: fail loudly rather than deploy an empty data folder
