import { Run, SERIES_COUNT, TOTAL_SLOTS, BENCH_START, LINEUP_SIZE } from './run';
import { Grade, offenseOf, defenseOf } from './cards';

function mergeAll(r: Run) {
  let again = true;
  while (again) {
    again = false;
    outer: for (let i = 0; i < TOTAL_SLOTS; i++) for (let j = i + 1; j < TOTAL_SLOTS; j++) {
      if (r.classify(i, j) === 'merge') { const keep = Run.isBenchSlot(i) && !Run.isBenchSlot(j) ? j : i; r.merge(keep, keep === i ? j : i); again = true; break outer; }
    }
  }
}
function promoteBench(r: Run) {
  for (let b = BENCH_START; b < TOTAL_SLOTS; b++) {
    const p = r.slots[b]; if (!p) continue;
    for (let t = 0; t < LINEUP_SIZE; t++) {
      const cur = r.slots[t];
      const need = Run.slotPosition(t);
      if (need !== 'DH' && need !== p.position) continue;
      if (!cur || cur.grade < p.grade || (cur.grade === p.grade && offenseOf(cur) < offenseOf(p))) { if (r.classify(b, t) === 'swap') { r.swap(b, t); break; } }
    }
  }
}
function fillLineup(r: Run) {
  for (let t = 0; t < LINEUP_SIZE; t++) {
    if (r.slots[t]) continue;
    for (let b = BENCH_START; b < TOTAL_SLOTS; b++) { if (r.slots[b] && r.classify(b, t) === 'swap') { r.swap(b, t); break; } }
  }
}
function trimBench(r: Run) {
  if (r.benchFree) return;
  let worst = -1;
  for (let b = BENCH_START; b < TOTAL_SLOTS; b++) { const p = r.slots[b]; if (p && (worst < 0 || p.grade < r.slots[worst]!.grade || (p.grade === r.slots[worst]!.grade && offenseOf(p) < offenseOf(r.slots[worst]!)))) worst = b; }
  if (worst >= 0 && r.slots[worst]!.grade <= Grade.Magic) r.release(worst);
}
function arrangeOrder(r: Run, tries: number) {
  let best = -Infinity, bestOrder = [...r.order];
  for (let t = 0; t < tries; t++) {
    if (t > 0) r.rng.shuffle(r.order);
    const pv = r.preview(); const s = pv.runs / Math.max(0.05, pv.allowed);
    if (s > best) { best = s; bestOrder = [...r.order]; }
  }
  r.order.splice(0, r.order.length, ...bestOrder);
}

export function botPrep(r: Run, smart: boolean) {
  const reserve = smart ? 10 : 0;
  for (let guard = 0; guard < 60; guard++) {
    if (r.canPull(false) && r.money - r.pullCost(false) >= reserve) r.pull(false); else break;
    mergeAll(r); promoteBench(r); trimBench(r);
  }
  mergeAll(r); promoteBench(r); fillLineup(r);
  for (let guard = 0; guard < 20 && !r.lineupFull && r.canPull(false); guard++) { r.pull(false); fillLineup(r); }
  let best = -1, bv = -1;
  r.pitchers.forEach((p, i) => { const v = defenseOf(p) * (1 - 0.15 * p.fatigue) + (p.role === 'SP' ? 6 : 0); if (v > bv) { bv = v; best = i; } });
  r.setStarter(best);
  arrangeOrder(r, smart ? 40 : 6);
}

export function botPlaySeries(r: Run, smart: boolean) {
  botPrep(r, smart);
  if (r.canPlaySeries) r.playSeries();
}
export const botPlayGame = botPlaySeries;

export function botShop(r: Run, smart: boolean) {
  if (!r.shop) return;
  for (let i = 0; i < 2; i++) {
    const p = r.shop.pitchers[i]; if (!p || !r.canBuyPitcher(i)) continue;
    const haveRole = r.pitchers.some((q) => q.role === p.role);
    if (!haveRole || (smart && p.grade >= Grade.Rare) || (!smart && r.pitchers.length < 4)) r.buyPitcher(i);
  }
  if (smart && r.canBuyCoach() && r.money > 50) r.buyCoach();
  if (smart && r.canBuyVoucher() && r.money > 80) r.buyVoucher();
}

/** 도달한 통산 시리즈 번호 (시즌1 1~8, 시즌2 9~16 …) */
export function botPlayRun(seed: number, smart: boolean, maxSeries = SERIES_COUNT * 2): number {
  const r = new Run(seed);
  for (;;) {
    botPlaySeries(r, smart);
    const total = (r.seasonNo - 1) * SERIES_COUNT + r.series;
    if (r.phase === 'runOver') return total;
    if (r.phase === 'prep') return total;
    if (r.phase === 'storyCleared') r.continueEndless();
    botShop(r, smart);
    if (total >= maxSeries) return total;
    r.nextSeries();
  }
}

export function botSummary(runs: number, smart: boolean): string {
  const reached = Array.from({ length: runs }, (_, i) => botPlayRun(i + 1, smart)).sort((a, b) => a - b);
  const hist = new Map<number, number>();
  for (const v of reached) hist.set(v, (hist.get(v) ?? 0) + 1);
  const cleared = reached.filter((v) => v > SERIES_COUNT).length;
  const h = [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `S${k}:${v}`).join(' ');
  return `runs=${runs} smart=${smart} medianSeries=${reached[Math.floor(runs / 2)]} min=${reached[0]} max=${reached[runs - 1]} storyCleared=${cleared} | ${h}`;
}
