// Fetches recent candles from Delta Exchange India's public API (no key, no sign-in)
// and writes site/data/<SYMBOL>_<tf>.json for the page to load. If a fetch fails,
// the copy already published on the live page is kept, so the site never goes blank.
import { mkdir, writeFile } from "node:fs/promises";

const API = process.env.DELTA_API || "https://api.india.delta.exchange";
const SYMBOLS = ["BTCUSD", "PAXGUSD", "XAUTUSD", "SILVERUSD"];
const TFS = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "1d": 86400, "1w": 604800 };
const WANT = 520;                      // a little over 500 so every timeframe keeps 500+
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
async function candles(sym, tf){
  const sec = TFS[tf], now = Math.floor(Date.now() / 1000), stop = now - sec * (WANT + 2);
  const m = new Map(); let end = now;
  for (let k = 0; k < 6 && end > stop; k++){
    const j = await getJSON(`${API}/v2/history/candles?resolution=${tf}&symbol=${sym}&start=${stop}&end=${end}`);
    if (!j || j.success === false) throw new Error(JSON.stringify(j && j.error || j).slice(0, 200));
    const got = (j.result || []).map(c => [+c.time, +c.open, +c.high, +c.low, +c.close, +(c.volume || 0)])
      .filter(a => a.slice(0, 5).every(Number.isFinite) && a[4] > 0);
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

await mkdir(OUT, { recursive: true });
const report = { updated: new Date().toISOString(), files: {} };
let fresh = 0, kept = 0, missing = 0;
for (const sym of SYMBOLS){
  for (const tf of Object.keys(TFS)){
    const file = `${sym}_${tf}.json`;
    let doc = null, note;
    try {
      const c = await candles(sym, tf);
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
    console.log(`${file.padEnd(20)} ${String(doc ? doc.candles.length : 0).padStart(4)} bars  ${note}`);
    await sleep(200);
  }
}
await writeFile(new URL("manifest.json", OUT), JSON.stringify(report, null, 1));
console.log(`fresh ${fresh}, kept ${kept}, missing ${missing}`);
if (!fresh && !kept) process.exitCode = 1;   // nothing at all to publish: fail loudly rather than deploy an empty data folder
