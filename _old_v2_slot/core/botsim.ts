import { Season, TOTAL_SLOTS, TOTAL_SERIES, BENCH_START, BENCH_SIZE, isBenchSlot, isLineupSlot } from './season';
import { salaryOf, SALARY_BY_GRADE } from './player';

/** 레전드를 살 봇은 연봉 상한에서 이만큼을 레전드 몫으로 비워둔다 */
export const BOT = { reserve: 3 };
const capFor = (s: Season, buyLegends: boolean) => s.salaryCap - (buyLegends && s.legendSlots.length < s.legendSlotMax ? BOT.reserve : 0);

/** 밸런스 튜닝용 봇. 뽑고, 육성하고, 벤치의 더 좋은 선수를 주전으로 올리고, 시리즈를 치른다. */
export function botPlaySeries(s: Season, buyLegends: boolean) {
  for (let guard = 0; guard < 40; guard++) {
    const staffHole = s.staff.some((p) => p === null);
    if (staffHole && s.canPullPitcher) s.pullPitcher();
    else if (s.canPullBatter) s.pullBatter();
    else if (s.canPullPitcher) s.pullPitcher();
    else break;
    promoteAll(s, capFor(s, buyLegends));
    upgradeStarters(s, capFor(s, buyLegends));
    if (!s.benchFree) releaseWeakestBench(s);
  }
  promoteAll(s, capFor(s, buyLegends));
  upgradeStarters(s, capFor(s, buyLegends));
  while (s.salaryOver > 0 && s.legendSlots.length > 0) s.releaseLegend(s.legendSlots.length - 1);
  s.playSeries();
  if (buyLegends && (s.phase === 'seriesDone' || s.phase === 'storyCleared'))
    for (let k = 0; k < s.shopOffer.length; k++) if (s.canBuy(k)) { s.buy(k); break; }
}

function promoteAll(s: Season, cap: number) {
  let again = true;
  while (again) {
    again = false;
    outer: for (let i = 0; i < TOTAL_SLOTS; i++)
      for (let j = i + 1; j < TOTAL_SLOTS; j++)
        if (s.classify(i, j) === 'promote') {
          const keep = isBenchSlot(i) && !isBenchSlot(j) ? j : i;
          const mat = keep === i ? j : i;
          const cur = s.get(keep)!;
          // 주전 자리에서 승급하면 연봉이 오른다: 캡을 넘기면 건너뛴다
          const newGrade = cur.grade === 0 && s.has('rookieMaker') ? 2 : Math.min(3, cur.grade + 1);
          const delta = isBenchSlot(keep) ? 0 : SALARY_BY_GRADE[newGrade] - salaryOf(cur);
          if (s.salaryUsed + delta > cap) continue;
          s.promote(keep, mat);
          again = true;
          break outer;
        }
  }
}

/** 벤치 선수가 같은 포지션 주전보다 등급이 높으면 교체 */
function upgradeStarters(s: Season, cap: number) {
  for (let b = 0; b < BENCH_SIZE; b++) {
    const slot = BENCH_START + b;
    const p = s.bench[b];
    if (!p) continue;
    for (let t = 0; t < BENCH_START; t++) {
      const cur = s.get(t);
      if (Season.slotPosition(t) !== p.position) continue;
      if (!cur || cur.grade < p.grade) {
        const delta = salaryOf(p) - (cur ? salaryOf(cur) : 0);
        if (s.salaryUsed + delta <= cap && s.classify(slot, t) === 'swap') s.swap(slot, t);
        break;
      }
    }
  }
}

function releaseWeakestBench(s: Season) {
  let worst = -1, worstGrade = 99;
  for (let b = 0; b < BENCH_SIZE; b++) {
    const p = s.bench[b];
    if (p && p.grade < worstGrade) { worst = BENCH_START + b; worstGrade = p.grade; }
  }
  if (worst >= 0) s.release(worst);
}

/** 도달한 통산 시리즈 번호 (시즌1 1~9, 시즌2 10~18 …) */
export function botPlayRun(seed: number, buyLegends: boolean, maxTotalSeries = 27): number {
  const s = new Season(seed);
  for (;;) {
    botPlaySeries(s, buyLegends);
    const total = (s.seasonNo - 1) * TOTAL_SERIES + s.series;
    if (s.phase === 'gameOver') return total;
    if (s.phase === 'storyCleared') s.continueEndless();
    if (total >= maxTotalSeries) return total;
    s.nextSeries();
  }
}

export function botSummary(runs: number, buyLegends: boolean): string {
  const reached = Array.from({ length: runs }, (_, i) => botPlayRun(i + 1, buyLegends)).sort((a, b) => a - b);
  const hist = new Map<number, number>();
  for (const v of reached) hist.set(v, (hist.get(v) ?? 0) + 1);
  const cleared = reached.filter((v) => v > TOTAL_SERIES).length;
  const h = [...hist.entries()].sort((a, b) => a[0] - b[0]).map(([k, v]) => `S${k}:${v}`).join(' ');
  return `runs=${runs} legends=${buyLegends} median=S${reached[Math.floor(runs / 2)]} min=S${reached[0]} max=S${reached[runs - 1]} storyCleared=${cleared} | ${h}`;
}
