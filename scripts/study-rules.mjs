// Tests Direction-based entry and exit rules on the saved Delta candles and prints how each set did.
// Runs the page's own indicator and rule code, so the study and the page can't drift apart.
import { readFile } from "node:fs/promises";
const html = await readFile(new URL("../site/index.html", import.meta.url), "utf8");
const a = html.indexOf("// ---------- indicator maths ----------"), b = html.indexOf("// ---------- shared UI ----------");
const TFSEC = { "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800, "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "1d": 86400, "1w": 604800 };
const lib = new Function("TFSEC", html.slice(a, b) + "\nreturn {calc, runRules, ruleStats, attachHtf, HTF};")(TFSEC);
const BASE = process.env.DATA_BASE || "https://satishkumarpedada.github.io/delta-desk/data/";
const SYMS = ["BTCUSD", "PAXGUSD", "XAUTUSD", "SILVERUSD"], TFS = (process.env.TFS || "5m,15m,1h,4h,1d").split(",");
async function load(sym, tf){
  const r = await fetch(BASE + `${sym}_${tf}.json`); if (!r.ok) return null;
  const j = await r.json();
  return (j.candles || []).map(x => ({t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +(x[5] || 0)})).sort((p, q) => p.t - q.t);
}
const SER = [];
const CACHE = {};
const get = async (s, tf) => { const k = s + tf; if (!(k in CACHE)){ const b = await load(s, tf); CACHE[k] = b && b.length >= 60 ? lib.calc(b, tf) : null; } return CACHE[k]; };
for (const s of SYMS) for (const tf of TFS){ const I = await get(s, tf); if (I && I.N >= 300){ lib.attachHtf(I, lib.HTF[tf] ? await get(s, lib.HTF[tf]) : null); SER.push({s, tf, I, cut: Math.floor(I.N * 0.6)}); } }
console.log("series:", SER.map(x => `${x.s} ${x.tf} ${x.I.N}`).join(", "));
const grid = [];
const EX = {
  "fade0+2atr": {exitAt: 0, stop: 2}, "trail2.5": {stop: 2, trail: 2.5}, "1.5atr/3atr": {stop: 1.5, tgt: 3},
  "fade0+trail3": {exitAt: 0, stop: 2.5, trail: 3}, "2atr/4atr+fade": {stop: 2, tgt: 4, exitAt: 0}, "1atr/1.5atr": {stop: 1, tgt: 1.5}, "1.5atr/2atr": {stop: 1.5, tgt: 2}
};
const MODE = (process.env.MODE || "cross,rev").split(",");
for (const mode of MODE) for (const T of mode === "rev" ? [60, 75] : [30, 50, 70]) for (const f of ["none", "ema200", "htf30", "htf30+ema200"]) for (const [ex, e] of Object.entries(EX)){
  if (mode === "rev" && !["1atr/1.5atr", "1.5atr/2atr", "1.5atr/3atr"].includes(ex)) continue;
  if (mode === "rev" && f.includes("htf")) continue;
  const P = Object.assign({mode, T, ema200: f.includes("ema200"), adx: 0, htf: f.includes("htf30") ? 30 : 0, stop: 2, tgt: 0, trail: 0, exitAt: null}, e);
  grid.push({name: `${mode} T${T} ${f} ${ex}`, P});
}
const seg = (tr, I, cut, part) => tr.filter(x => part === "in" ? x.i < cut : x.i >= cut);
const rows = grid.map(g => {
  const r = {name: g.name, inS: [], outS: [], per: {}};
  for (const x of SER){
    const {trades} = lib.runRules(x.I, g.P);
    const si = lib.ruleStats(seg(trades, x.I, x.cut, "in")), so = lib.ruleStats(seg(trades, x.I, x.cut, "out"));
    r.inS.push(si); r.outS.push(so); r.per[x.s + " " + x.tf] = {in: si, out: so};
  }
  const agg = arr => { const v = arr.filter(z => z.n); const tot = v.map(z => z.total); tot.sort((p, q) => p - q);
    return {n: v.reduce((p, z) => p + z.n, 0), pos: v.filter(z => z.total > 0).length, of: v.length, med: tot.length ? tot[Math.floor(tot.length / 2)] : 0,
      avg: v.length ? v.reduce((p, z) => p + z.avg * z.n, 0) / Math.max(1, v.reduce((p, z) => p + z.n, 0)) : 0}; };
  r.I = agg(r.inS); r.O = agg(r.outS); return r;
});
rows.sort((p, q) => q.I.avg - p.I.avg);
const f = (x, d = 2) => (x >= 0 ? "+" : "") + x.toFixed(d);
console.log("\nRULE SET                         | IN-SAMPLE trades pos/of med% avg%/trade | OUT-OF-SAMPLE trades pos/of med% avg%/trade");
for (const r of rows) console.log(`${r.name.padEnd(32)} | ${String(r.I.n).padStart(5)} ${String(r.I.pos).padStart(3)}/${r.I.of} ${f(r.I.med).padStart(7)} ${f(r.I.avg, 3).padStart(7)} | ${String(r.O.n).padStart(5)} ${String(r.O.pos).padStart(3)}/${r.O.of} ${f(r.O.med).padStart(7)} ${f(r.O.avg, 3).padStart(7)}`);
const show = (process.env.SHOW || rows.slice(0, 3).map(r => r.name).join("|")).split("|");
for (const nm of show){ const r = rows.find(z => z.name === nm); if (!r) continue;
  console.log(`\n== ${nm} per series (in | out): trades win% avg% total% pf maxDD%`);
  for (const side of [1, -1]){ const all = SER.flatMap(x => lib.runRules(x.I, grid.find(g => g.name === nm).P).trades.filter(t => t.side === side && t.i >= x.cut)); const st = lib.ruleStats(all);
    console.log(side > 0 ? "  longs (out)" : "  shorts (out)", st.n ? `${st.n} trades, win ${st.win.toFixed(0)}%, avg ${f(st.avg, 3)}%` : "none"); }
  const g0 = grid.find(g => g.name === nm).P;
  for (const tf of TFS){ const xs = SER.filter(x => x.tf === tf); const all = xs.flatMap(x => lib.runRules(x.I, g0).trades); const st = lib.ruleStats(all), so = lib.ruleStats(xs.flatMap(x => lib.runRules(x.I, g0).trades.filter(t => t.i >= x.cut)));
    console.log(`  ${tf.padEnd(4)} all bars: ${st.n ? `${st.n} trades, win ${st.win.toFixed(0)}%, avg ${f(st.avg, 3)}%, avg win ${f(st.avgW, 2)} / loss ${f(st.avgL, 2)}, bars held ${st.bars.toFixed(0)}` : "none"} | later 40%: ${so.n ? `${so.n} trades, avg ${f(so.avg, 3)}%` : "none"}`); }
  for (const [k, v] of Object.entries(r.per)) console.log(k.padEnd(14), [v.in, v.out].map(z => z.n ? `${String(z.n).padStart(3)} ${z.win.toFixed(0).padStart(3)}% ${f(z.avg, 2).padStart(6)} ${f(z.total, 1).padStart(7)} ${z.pf.toFixed(2).padStart(5)} ${z.dd.toFixed(1).padStart(5)}` : "  0 trades".padEnd(40)).join(" | "));
}
// buy and hold for reference
console.log("\nbuy & hold over the out-of-sample part:", SER.map(x => `${x.s} ${x.tf} ${f((x.I.c[x.I.N - 1] / x.I.c[x.cut] - 1) * 100, 1)}%`).join(", "));
