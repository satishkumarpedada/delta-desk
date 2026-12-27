// Searches weights and trade settings for the weighted model on the published Delta candles.
// Bars are split by time: the first 50% to tune, the next 25% to choose between the best tuned sets,
// the last 25% only to report. Uses the page's own indicator, model and trade code.
import { readFile } from "node:fs/promises";
const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
const a = html.indexOf("// ---------- indicator maths ----------"), b = html.indexOf("// ---------- shared UI ----------");
const TFSEC = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "1d": 86400, "1w": 604800 };
const L = new Function("TFSEC", html.slice(a, b) + "\nreturn {calc, runRules, ruleStats, attachHtf, HTF, alignAux, modelScore, modelParts, PARTS};")(TFSEC);
const BASE = process.env.DATA_BASE || "https://satishkumarpedada.github.io/delta-desk/data/";
const SYMS = ["BTCUSD", "PAXGUSD", "XAUTUSD", "SILVERUSD"];
const GROUPS = { fast: ["5m", "15m"], mid: ["1h"], slow: ["4h", "1d"] };
const ITER = +(process.env.ITER || 4000);  // set ITER=0 to skip the search
const bars = async f => { try { const r = await fetch(BASE + f); if (!r.ok) return []; const j = await r.json();
  return (j.candles || []).map(x => ({t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +(x[5] || 0)})).sort((p, q) => p.t - q.t); } catch { return []; } };
// With SRC=delta the study pulls a longer history straight from Delta's public API, because 1000 bars
// (42 days of 1 hour bars) is too little to tell a real edge from luck.
const API = "https://api.india.delta.exchange", SEC = TFSEC;
const WANT = { "5m": 8000, "15m": 8000, "30m": 8000, "1h": 8000, "4h": 4000, "1d": 2000, "1w": 400 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function delta(sym, tf){
  const sec = SEC[tf], now = Math.floor(Date.now() / 1000), stop = now - sec * (WANT[tf] || 2000); const m = new Map(); let end = now;
  for (let k = 0; k < 12 && end > stop; k++){
    let j = null; for (let t = 0; t < 3 && !j; t++){ try { const r = await fetch(`${API}/v2/history/candles?resolution=${tf}&symbol=${sym}&start=${Math.max(stop, end - sec * 1990)}&end=${end}`); if (r.ok) j = await r.json(); else await sleep(1500); } catch { await sleep(1500); } }
    const got = ((j && j.result) || []).map(c => ({t: +c.time, o: +c.open, h: +c.high, l: +c.low, c: +c.close, v: +(c.volume || 0)})).filter(x => Number.isFinite(x.c));
    got.forEach(x => m.set(x.t, x));
    const first = got.length ? Math.min(...got.map(x => x.t)) : end - sec * 1990;
    end = Math.min(first, end - sec * 1990) - 1; if (!got.length && k > 1) break; await sleep(120);
  }
  return [...m.values()].sort((p, q) => p.t - q.t);
}
const C = {};
async function series(s, tf){
  const k = s + tf; if (k in C) return C[k];
  const D = process.env.SRC === "delta";
  const b0 = (D ? await delta(s, tf) : await bars(`${s}_${tf}.json`)).filter(x => x.c > 0); if (b0.length < 60) return C[k] = null;
  const I = L.calc(b0, tf);
  const fr = D ? await delta("FUNDING:" + s, tf) : await bars(`FUNDING_${s}_${tf}.json`), oi = D ? await delta("OI:" + s, tf) : await bars(`OI_${s}_${tf}.json`);
  I.fund = L.alignAux(I, fr, x => x.c); I.oiUsd = L.alignAux(I, oi, (x, i) => x.c * I.c[i]);
  return C[k] = I;
}
const SER = [];
for (const [g, tfs] of Object.entries(GROUPS)) for (const s of SYMS) for (const tf of tfs){
  const I = await series(s, tf); if (!I || I.N < 300) continue;
  if (L.HTF[tf]) L.attachHtf(I, await series(s, L.HTF[tf])); else I.hdir = new Array(I.N).fill(null);
  const atrs = I.atr.filter(Number.isFinite).map((x, i) => x).slice(-500); const cs = I.c.slice(-500);
  const ap = atrs.map((x, i) => x / cs[cs.length - atrs.length + i] * 100).sort((p, q) => p - q);
  SER.push({g, s, tf, I, c1: Math.floor(I.N * 0.5), c2: Math.floor(I.N * 0.75), atrPct: ap[Math.floor(ap.length / 2)] || 1});
}
console.log("series:", SER.map(x => `${x.g}:${x.s} ${x.tf} ${x.I.N}`).join(", "));
let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = a => a[Math.floor(rnd() * a.length)];
const KEYS = L.PARTS.map(x => x[0]);
function randCfg(){
  // signs follow how traders read each chart: trend and momentum readings count with the move;
  // only RSI and Bollinger may also be read the other way (stretched, so fade it); funding is already a crowding reading
  const OPT = k => k === "rsi" || k === "boll" ? [0, 0, 0.5, 1, 2, -0.5, -1] : k === "fund" ? [0, 0, 0.5, 1] : [0, 0, 0.5, 1, 1, 2];
  let W; do { W = {}; KEYS.forEach(k => { W[k] = pick(OPT(k)); }); } while (KEYS.filter(k => W[k]).length < 3);
  return {W, T: pick([20, 30, 40, 50, 60, 70]), adx: pick([0, 0, 15, 20, 25]), ema200: pick([false, false, true]), exitAt: pick([null, -20, -10, 0, 10, 20, 30]),
    stop: pick([1, 1.5, 2, 2.5, 3, 4]), trail: pick([0, 0, 1.5, 2, 3]), tgt: pick([0, 0, 1.5, 2, 3, 4, 6]), mode: "cross", htf: 0};
}
const DIRRULE = {W: null, mode: "cross", T: 50, ema200: true, adx: 0, htf: 0, stop: 2, tgt: 0, trail: 0, exitAt: 0};
function evalCfg(cfg, list, part){
  const res = [];
  for (const x of list){
    const sig = cfg.W ? L.modelScore(x.I, cfg.W) : x.I.dir;
    const {trades} = L.runRules(x.I, Object.assign({}, cfg, {sig}));
    const lo = part === "train" ? 0 : part === "val" ? x.c1 : x.c2, hi = part === "train" ? x.c1 : part === "val" ? x.c2 : x.I.N;
    const tr = trades.filter(t => t.i >= lo && t.i < hi);
    const st = L.ruleStats(tr);
    res.push({x, st, score: st.n ? Math.tanh((st.total || 0) / (x.atrPct * 10)) : 0});
  }
  return {mean: res.reduce((p, r) => p + r.score, 0) / res.length, res, pos: res.filter(r => r.st.n && r.st.total > 0).length, n: res.reduce((p, r) => p + (r.st.n || 0), 0)};
}
const f = (v, d = 2) => (v >= 0 ? "+" : "") + v.toFixed(d);
const OUT = {};
for (const g of ITER ? Object.keys(GROUPS) : []){
  const list = SER.filter(x => x.g === g); if (!list.length) continue;
  const cand = [];
  for (let k = 0; k < ITER; k++){ const cfg = randCfg(); const tr = evalCfg(cfg, list, "train"); if (tr.n >= list.length * 3) cand.push({cfg, tr}); }
  cand.sort((p, q) => q.tr.mean - p.tr.mean);
  const top = cand.slice(0, 30).map(c => Object.assign(c, {va: evalCfg(c.cfg, list, "val")}));
  top.sort((p, q) => q.va.mean - p.va.mean);
  const best = top[0], te = evalCfg(best.cfg, list, "test"), base = evalCfg(DIRRULE, list, "test"), baseV = evalCfg(DIRRULE, list, "val");
  console.log(`\n=== ${g} (${GROUPS[g].join(", ")}) · ${cand.length} usable of ${ITER} tried`);
  console.log("top 30 by tuning bars, re-ranked on the choosing bars (score: -1..+1, mean across series):");
  top.slice(0, 8).forEach(c => console.log(`  tune ${f(c.tr.mean, 3)} (${c.tr.pos}/${list.length} pos, ${c.tr.n} tr) | choose ${f(c.va.mean, 3)} (${c.va.pos}/${list.length} pos, ${c.va.n} tr)`));
  console.log("CHOSEN:", JSON.stringify(best.cfg));
  console.log(`report bars (last 25%): model ${f(te.mean, 3)}, ${te.pos}/${list.length} series positive, ${te.n} trades | Direction-only rule ${f(base.mean, 3)} (${base.pos}/${list.length}), choose-bars Direction-only ${f(baseV.mean, 3)}`);
  for (const part of ["train", "val", "test"]){ const e = evalCfg(best.cfg, list, part), d = evalCfg(DIRRULE, list, part);
    console.log(`  ${part.padEnd(5)} ` + e.res.map((r, i) => `${r.x.s.replace("USD", "")} ${r.x.tf}: ${r.st.n ? `${r.st.n}t ${f(r.st.total, 1)}%` : "0t"} (dir ${d.res[i].st.n ? f(d.res[i].st.total, 1) + "%" : "0t"})`).join(" | ")); }
  // whole history, as the page will show it
  const all = list.map(x => { const sig = L.modelScore(x.I, best.cfg.W); const st = L.ruleStats(L.runRules(x.I, Object.assign({}, best.cfg, {sig})).trades); return `${x.s} ${x.tf}: ${st.n} trades, win ${st.n ? st.win.toFixed(0) : 0}%, total ${st.n ? f(st.total, 1) : 0}%, dd ${st.n ? st.dd.toFixed(1) : 0}%`; });
  console.log("  all bars: " + all.join(" | "));
  OUT[g] = best.cfg;
}
console.log("\nMODEL_JSON " + JSON.stringify(OUT));
// Fixed trader weights, set by judgment and not tuned: tested once on every bar, so all of it counts as unseen.
const TRADER = {trend: 0.20, htf: 0.15, dmi: 0.10, macd: 0.10, st: 0.05, vwap: 0.10, don: 0.05, vol: 0.05, obv: 0.05, oi: 0.10, fund: 0.05, rsi: 0, boll: 0};
const PRE = (o) => Object.assign({W: TRADER, mode: "cross", T: 40, adx: 20, ema200: false, htf: 0, stop: 2.5, trail: 3, tgt: 0, exitAt: 0, minAtr: 0.25}, o);
const thirds = (x, cfg) => { const sig = cfg.W ? L.modelScore(x.I, cfg.W) : x.I.dir; const tr = L.runRules(x.I, Object.assign({}, cfg, {sig})).trades;
  const n = x.I.N; return [0, 1, 2].map(k => L.ruleStats(tr.filter(t => t.i >= n * k / 3 && t.i < n * (k + 1) / 3))).concat([L.ruleStats(tr)]); };
for (const [nm, cfg] of [["trader", PRE({})], ["trader T30", PRE({T: 30})], ["trader T50", PRE({T: 50})], ["trader stop2 trail2.5", PRE({stop: 2, trail: 2.5})], ["trader no ADX gate", PRE({adx: 0})], ["trader no cost filter", PRE({minAtr: 0})], ["direction-only", DIRRULE], ["direction + cost filter", Object.assign({}, DIRRULE, {minAtr: 0.25})]]){
  console.log(`\n--- ${nm}`);
  for (const g of Object.keys(GROUPS)){ const list = SER.filter(x => x.g === g); let pos = 0, n = 0, sc = 0;
    const rows = list.map(x => { const t = thirds(x, cfg); const a = t[3]; if (a.n && a.total > 0) pos++; n += a.n || 0; sc += a.n ? Math.tanh(a.total / (x.atrPct * 10)) : 0;
      return `${x.s.replace("USD", "")} ${x.tf}: ${a.n || 0}t ${a.n ? (a.total >= 0 ? "+" : "") + a.total.toFixed(1) + "%" : ""} [${t.slice(0, 3).map(z => z.n ? (z.total >= 0 ? "+" : "") + z.total.toFixed(1) : "0").join(" / ")}]`; });
    console.log(`  ${g}: score ${(sc / list.length).toFixed(3)}, ${pos}/${list.length} positive, ${n} trades :: ${rows.join(" | ")}`); }
}
