import { Run, SERIES_COUNT, TOTAL_SLOTS, BENCH_START, LINEUP_SIZE } from './run';
import { Grade, offenseOf, salaryOf } from './cards';

function feedAll(r: Run) {
  let again = true;
  while (again) {
    again = false;
    outer: for (let i = 0; i < TOTAL_SLOTS; i++) for (let j = 0; j < TOTAL_SLOTS; j++) {
      if (i === j) continue;
      const k = r.classify(i, j);
      if (k === 'merge' || k === 'feed') {
        // 재료는 항상 벤치에서. 주전끼리 먹이면 라인업이 빈다.
        if (!Run.isBenchSlot(j)) continue;
        if (Run.isBenchSlot(i) && k === 'feed') continue;   // 벤치끼리는 같은 등급 합성만
        r.feed(i, j); again = true; break outer;
      }
    }
  }
}
function promoteBench(r: Run) {
  for (let b = BENCH_START; b < TOTAL_SLOTS; b++) {
    const p = r.slots[b]; if (!p) continue;
    for (let t = 0; t < LINEUP_SIZE; t++) {
      const cur = r.slots[t]; const need = Run.slotPosition(t);
      if (need !== 'DH' && need !== p.position) continue;
      const delta = salaryOf(p) - (cur ? salaryOf(cur) : 0);
      if ((!cur || cur.grade < p.grade || (cur.grade === p.grade && offenseOf(cur) < offenseOf(p))) && r.salaryUsed + delta <= r.salaryCap) { if (r.classify(t, b) === 'swap') { r.swap(t, b); break; } }
    }
  }
}
function fillLineup(r: Run) {
  for (let t = 0; t < LINEUP_SIZE; t++) { if (r.slots[t]) continue; for (let b = BENCH_START; b < TOTAL_SLOTS; b++) { if (r.slots[b] && r.classify(b, t) === 'swap' && r.salaryUsed + salaryOf(r.slots[b]!) <= r.salaryCap) { r.swap(b, t); break; } } }
}
function trimBench(r: Run) {
  if (r.benchFree) return;
  let worst = -1;
  for (let b = BENCH_START; b < TOTAL_SLOTS; b++) { const p = r.slots[b]; if (p && (worst < 0 || p.grade < r.slots[worst]!.grade)) worst = b; }
  if (worst >= 0 && r.slots[worst]!.grade <= Grade.Magic) r.release(worst);
}
function arrangeOrder(r: Run, tries: number) {
  let best = -Infinity, bestOrder = [...r.order];
  for (let t = 0; t < tries; t++) { if (t > 0) r.rng.shuffle(r.order); const pv = r.preview(); const s = pv.runs / Math.max(0.05, pv.allowed); if (s > best) { best = s; bestOrder = [...r.order]; } }
  r.order.splice(0, r.order.length, ...bestOrder);
}
function fixSalary(r: Run) {
  // 연봉 초과면 가장 비싼 주전을 벤치의 싼 동포지션과 바꾸거나 방출
  for (let guard = 0; guard < 10 && r.salaryOver > 0; guard++) {
    let exp = -1;
    for (let t = 0; t < LINEUP_SIZE; t++) { const b = r.slots[t]; if (b && (exp < 0 || salaryOf(b) > salaryOf(r.slots[exp]!))) exp = t; }
    if (exp < 0) break;
    let done = false;
    for (let b = BENCH_START; b < TOTAL_SLOTS; b++) { const p = r.slots[b]; if (p && salaryOf(p) < salaryOf(r.slots[exp]!) && r.classify(b, exp) === 'swap') { r.swap(b, exp); done = true; break; } }
    if (!done) { if (r.benchFree) { for (let b = BENCH_START; b < TOTAL_SLOTS; b++) if (!r.slots[b] && r.classify(exp, b) === 'swap') { r.swap(exp, b); done = true; break; } } }
    if (!done) break;
  }
}
export function botPrep(r: Run, smart: boolean) {
  const reserve = smart ? 10 : 0;
  for (let guard = 0; guard < 60; guard++) {
    if (r.canPull(1) && r.money - r.pullCost(1) >= reserve) r.pull(1); else break;
    feedAll(r); promoteBench(r); trimBench(r);
  }
  feedAll(r); promoteBench(r); fillLineup(r); fixSalary(r); fillLineup(r);
  arrangeOrder(r, smart ? 40 : 6);
}
export function botPlaySeries(r: Run, smart: boolean) { botPrep(r, smart); if (r.canPlaySeries) r.playSeries(); }
export const botPlayGame = botPlaySeries;
export function botShop(r: Run, smart: boolean) {
  if (!r.shop) return;
  for (let i = 0; i < 2; i++) if (r.canBuyTactic(i) && (smart ? r.money > r.shop.tactics[i]!.price + 20 : r.tactics.length < 3)) r.buyTactic(i);
}
export function botPlayRun(seed: number, smart: boolean, maxSeries = SERIES_COUNT * 2): number {
  const r = new Run(seed);
  for (;;) {
    botPlaySeries(r, smart);
    const total = (r.seasonNo - 1) * SERIES_COUNT + r.series;
    if (r.phase === 'runOver' || r.phase === 'prep') return total;
    if (r.phase === 'storyCleared') r.continueEndless();
    botShop(r, smart);
    if (total >= maxSeries) return total;
    r.nextSeries();
  }
}
export function botSummary(runs: number, smart: boolean): string {
  const reached = Array.from({ length: runs }, (_, i) => botPlayRun(i + 1, smart)).sort((a, b) => a - b);
  const hist = new Map<number, number>(); for (const v of reached) hist.set(v, (hist.get(v) ?? 0) + 1);
  const cleared = reached.filter((v) => v > SERIES_COUNT).length;
  const h = [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `S${k}:${v}`).join(' ');
  return `runs=${runs} smart=${smart} medianSeries=${reached[Math.floor(runs / 2)]} min=${reached[0]} max=${reached[runs - 1]} storyCleared=${cleared} | ${h}`;
}
