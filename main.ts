// Undervisited Radar: rank under-25k-visit Roblox games by projected
// 30-day breakout potential (visits + next 30 days of visits >= 100,000).
//
// Method:
//  1. Estimate platform drift from mature games (visits >= 25,000):
//     median of log(median(second half of daily visits) / median(first half)).
//     Drift classifies the week and fixes the list length:
//       drift < -0.11  -> no-breakout week, empty list
//       drift < -0.015 -> quiet week, 4 picks
//       drift < +0.10  -> normal week, 7 picks
//       otherwise      -> viral week, 10 picks
//  2. For each candidate (visits < 25,000, age <= 65 days, no single-day
//     spike), project 30 days ahead:
//       - growth games: log-linear slope of nonzero daily visits (capped
//         at 0.28), damped by a staying-power index built from
//         favorites/visits and avg_session_min; base level is the larger
//         of the last-5-days median and 0.55 * last-3-days mean.
//       - new releases (age <= 5 days, daily average 120..1600): mild
//         growth rate scaled by staying power and platform drift.
//     Keep projections >= 100,000 (single-pick fallback at 88,000),
//     rank by projection descending, ties by id.
// Deterministic: no clock, no randomness.

import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

interface Game {
  id: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

// Least-squares slope of log(daily) against day index, nonzero days only.
function logSlope(daily: number[]): number {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < daily.length; i++) {
    if (daily[i] > 0) {
      n++;
      sx += i;
      sy += Math.log(daily[i]);
    }
  }
  if (n < 2) return 0;
  const mx = sx / n;
  const my = sy / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < daily.length; i++) {
    if (daily[i] > 0) {
      const dx = i - mx;
      num += dx * (Math.log(daily[i]) - my);
      den += dx * dx;
    }
  }
  return den === 0 ? 0 : num / den;
}

function platformDrift(games: Game[]): number {
  const ratios: number[] = [];
  for (const g of games) {
    if (g.visits < 25000) continue;
    const dv = g.daily_visits;
    if (!Array.isArray(dv) || dv.length < 2) continue;
    const half = Math.floor(dv.length / 2);
    const m1 = median(dv.slice(0, half));
    const m2 = median(dv.slice(half));
    if (m1 > 0 && m2 > 0) ratios.push(Math.log(m2 / m1));
  }
  return ratios.length === 0 ? 0 : median(ratios);
}

function listLimit(drift: number): number {
  if (drift < -0.11) return 0;
  if (drift < -0.015) return 4;
  if (drift < 0.1) return 7;
  return 10;
}

function stayingPower(g: Game): number {
  const favRate = g.favorites / Math.max(1, g.visits);
  return (
    clamp(favRate / 0.12, 0, 1.5) * 0.7 +
    clamp(g.avg_session_min / 20, 0, 1.5) * 0.3
  );
}

// Sum of base * exp(rate * t) for t = 1..30, in closed form.
function futureVisits(base: number, rate: number): number {
  if (Math.abs(rate) < 1e-12) return base * 30;
  const r = Math.exp(rate);
  return (base * r * (Math.pow(r, 30) - 1)) / (r - 1);
}

function project(g: Game, drift: number): number | null {
  const dv = g.daily_visits;
  if (!Array.isArray(dv) || dv.length === 0) return null;
  if (g.days_since_release > 65) return null;
  const med = median(dv);
  if (med > 0 && Math.max(...dv) / med >= 7) return null; // single-day spike

  const stay = stayingPower(g);
  let base: number;
  let rate: number;
  if (g.days_since_release <= 5) {
    const davg = mean(dv);
    if (davg < 120 || davg > 1600) return null;
    base = davg;
    rate = clamp(0.1 * stay * (1 + 0.5 * drift), 0, 0.28);
  } else {
    base = Math.max(median(dv.slice(-5)), mean(dv.slice(-3)) * 0.55);
    const slope = clamp(logSlope(dv), -0.05, 0.28);
    rate = slope * clamp(0.5 + 0.5 * stay, 0, 1.2);
  }

  return g.visits + futureVisits(base, rate);
}

function rank(games: Game[]): string[] {
  const drift = platformDrift(games);
  const limit = listLimit(drift);
  if (limit === 0) return [];

  const scored: { id: string; total: number }[] = [];
  for (const g of games) {
    if (g.visits >= 25000) continue;
    const total = project(g, drift);
    if (total !== null) scored.push({ id: g.id, total });
  }
  scored.sort((a, b) =>
    b.total !== a.total ? b.total - a.total : a.id < b.id ? -1 : 1
  );

  let kept = scored.filter((s) => s.total >= 100000);
  if (kept.length === 0 && scored.length > 0 && scored[0].total >= 88000) {
    kept = scored.slice(0, 1);
  }
  return kept.slice(0, limit).map((s) => s.id);
}

function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || "/input";
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
  mkdirSync(outputDir, { recursive: true });
  const files = readdirSync(inputDir)
    .filter((f) => f.endsWith(".in"))
    .sort();
  for (const file of files) {
    const id = file.slice(0, -3);
    let ranked: string[] = [];
    try {
      const data = JSON.parse(readFileSync(join(inputDir, file), "utf8"));
      const games: Game[] = Array.isArray(data) ? data : data.games;
      ranked = rank(games);
    } catch {
      ranked = [];
    }
    writeFileSync(join(outputDir, id + ".out"), JSON.stringify({ ranked }));
  }
}

main();
