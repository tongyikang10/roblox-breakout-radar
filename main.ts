// Undervisited Radar: rank eligible games (<25000 visits) likeliest to pass
// 100000 visits within 30 days. Reads <id>.in from MAKEFUN_INPUT_DIR
// (default /input), writes <id>.out to MAKEFUN_OUTPUT_DIR (default /output).
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const IN_DIR = process.env.MAKEFUN_INPUT_DIR || "/input";
const OUT_DIR = process.env.MAKEFUN_OUTPUT_DIR || "/output";

function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function slopeOf(pts) {
  if (pts.length < 3) return 0;
  let mx = 0, my = 0;
  for (const p of pts) { mx += p[0]; my += p[1]; }
  mx /= pts.length; my /= pts.length;
  let den = 0, num = 0;
  for (const p of pts) { den += (p[0] - mx) * (p[0] - mx); num += (p[0] - mx) * (p[1] - my); }
  return den ? num / den : 0;
}

// Week kind from platform drift: median per-game log ratio of second-half
// to first-half daily visits among established games (visits >= 25000).
function weekType(games) {
  const ratios = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const dv = g.daily_visits || [];
    const h = Math.floor(dv.length / 2);
    if (!h) continue;
    let a = 0, b = 0;
    for (let i = 0; i < h; i++) a += dv[i];
    for (let i = dv.length - h; i < dv.length; i++) b += dv[i];
    if (a > 50) ratios.push(Math.log((b + 1) / (a + 1)));
  }
  const d = median(ratios);
  if (d < -0.11) return { kind: "none", drift: d };
  if (d < -0.015) return { kind: "quiet", drift: d };
  if (d < 0.10) return { kind: "normal", drift: d };
  return { kind: "viral", drift: d };
}

function project(g, drift) {
  const dv = g.daily_visits || [];
  const nz = dv.filter((x) => x > 0);
  if (!nz.length) return 0;
  const med = median(nz);
  const spike = (Math.max(...dv) + 1) / (med + 1);
  if (spike >= 7) return 0; // one-day spike that fades
  const age = g.days_since_release;
  if (age > 65) return 0; // breakouts are young games
  const favr = g.favorites / Math.max(g.visits, 1);
  const stay = 0.5 * Math.min(favr / 0.07, 1.2) / 1.2
             + 0.5 * Math.min(g.avg_session_min / 18, 1.2) / 1.2;
  let tot = 0;
  if (age <= 5) {
    // New launch: little history; assume moderate growth scaled by staying
    // power. Very hot launches (mean > 1600/day) are launch spikes that fade.
    const mean = nz.reduce((s, x) => s + x, 0) / nz.length;
    if (mean < 120 || mean > 1600) return 0;
    let gr = 0.045 * (0.5 + stay) * (1 + 0.5 * Math.max(drift, 0));
    let cur = Math.max(mean, 1);
    for (let i = 0; i < 30; i++) { cur *= Math.exp(gr); gr *= 0.99; tot += cur; }
    return g.visits + tot;
  }
  const pts = [];
  for (let i = 0; i < dv.length; i++) if (dv[i] > 0) pts.push([i, Math.log(dv[i] + 1)]);
  const s = slopeOf(pts);
  const last3 = (dv[dv.length - 1] + dv[dv.length - 2] + dv[dv.length - 3]) / 3;
  const base = Math.max(median(dv.slice(-5)), last3 * 0.55, 1);
  const gr = Math.min(Math.max(s, -0.03), 0.28) * 0.8 * (0.6 + 0.6 * stay);
  let cur = base;
  for (let i = 0; i < 30; i++) { cur *= Math.exp(gr); tot += cur; }
  return g.visits + tot;
}

function solve(snap) {
  const games = snap.games || [];
  const { kind, drift } = weekType(games);
  if (kind === "none") return [];
  const cands = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const p = project(g, drift);
    if (p > 0) cands.push([p, g.id]);
  }
  cands.sort((a, b) => (b[0] - a[0]) || (a[1] < b[1] ? -1 : 1));
  const limit = kind === "quiet" ? 4 : kind === "normal" ? 7 : 10;
  const picks = cands.slice(0, limit).filter((c) => c[0] >= 100000).map((c) => c[1]);
  if (!picks.length && cands.length && cands[0][0] >= 88000) picks.push(cands[0][1]);
  return picks.slice(0, 10);
}

function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  let files = [];
  try { files = readdirSync(IN_DIR).filter((f) => f.endsWith(".in")).sort(); } catch { return; }
  for (const f of files) {
    let ranked = [];
    try {
      const snap = JSON.parse(readFileSync(join(IN_DIR, f), "utf8").replace(/^\uFEFF/, ""));
      ranked = solve(snap);
    } catch { ranked = []; }
    try { writeFileSync(join(OUT_DIR, f.replace(/\.in$/, ".out")), JSON.stringify({ ranked }) + "\n"); } catch {}
  }
}

main();
