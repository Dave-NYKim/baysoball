import { Rng } from './rng';
import { Grade, FIELDERS, PITCHER_ROLES, isPitcher, releaseValue, salaryOf, promote, makeBatter, makePitcher, offense, defenseRating, type Player, type Tag } from './player';
import { Scout, BATTER_SPIN_COST, PITCHER_SPIN_COST, type SpinResult } from './scout';
import { activeChems, type ChemKind } from './chemistry';
import { LEGENDS, LEGEND_BASE_SLOTS, LEGEND_PULL_COST, PLAQUE_COST, PLAQUE_SALARY, BOSS_KINDS, legendActive, type LegendDef, type LegendKind, type LegendSlot, type BossKind } from './legend';
import { generateOpponent, type Opponent } from './opponent';
import { playGame, SIM, type GameLog } from './gamesim';

export type Phase = 'prep' | 'seriesDone' | 'gameOver' | 'storyCleared';
export type PairAction = 'invalid' | 'promote' | 'swap' | 'swapOrder';

export const LINEUP_SIZE = 9, STAFF_SIZE = 3, BENCH_SIZE = 10;
export const STAFF_START = LINEUP_SIZE, BENCH_START = LINEUP_SIZE + STAFF_SIZE, TOTAL_SLOTS = BENCH_START + BENCH_SIZE;
export const TOTAL_SERIES = 9;
export const START_BUDGET = 150;
/** 샐러리캡: 시작 상한과 시리즈당 증가분. 봇 시뮬로 튜닝. */
export const CAP = { base: 34, perSeries: 5 };

export const isLineupSlot = (s: number) => s >= 0 && s < STAFF_START;
export const isStaffSlot = (s: number) => s >= STAFF_START && s < BENCH_START;
export const isBenchSlot = (s: number) => s >= BENCH_START && s < TOTAL_SLOTS;

export const seriesName = (s: number) =>
  s === 7 ? '준플레이오프' : s === 8 ? '플레이오프' : s === 9 ? '한국시리즈' : `정규시즌 ${s}차 시리즈`;

/**
 * 한 시즌(런)의 전체 상태.
 * 슬롯: 0~8 라인업(포지션 고정: C,1B,2B,3B,SS,LF,CF,RF,DH), 9~11 투수진(선발,중계,마무리), 12~15 벤치.
 */
export class Season {
  readonly rng: Rng;
  seasonNo = 1;
  series = 1;
  seasonMult = 1;
  budget = START_BUDGET;
  phase: Phase = 'prep';
  endless = false;
  streak = 0;
  injuredLineupIndex = -1;

  readonly scout: Scout;
  readonly lineup: (Player | null)[] = new Array(LINEUP_SIZE).fill(null);
  /** 타순 → 라인업 인덱스 */
  readonly order: number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  readonly staff: (Player | null)[] = new Array(STAFF_SIZE).fill(null);
  readonly bench: (Player | null)[] = new Array(BENCH_SIZE).fill(null);
  readonly legendSlots: LegendSlot[] = [];
  readonly discovered: Set<string>;
  opp!: Opponent;
  lastSeries: GameLog[] = [];
  lastSeriesWon = false;
  lastReward = 0;
  shopOffer: LegendDef[] = [];
  lastEvent = '';

  constructor(seed: number, discovered?: Set<string>) {
    this.rng = new Rng(seed);
    this.discovered = discovered ?? new Set();
    this.scout = new Scout(this.rng);
    for (let i = 0; i < LINEUP_SIZE; i++) this.lineup[i] = makeBatter(this.rng, Grade.Normal, FIELDERS[i]);
    for (let i = 0; i < STAFF_SIZE; i++) this.staff[i] = makePitcher(this.rng, Grade.Normal, PITCHER_ROLES[i]);
    // 기본 타순: 포수부터가 아니라 그럴듯하게 섞는다 (중견, 유격, 1루, 지타, 좌익, 우익, 3루, 2루, 포수)
    this.order.splice(0, 9, 6, 4, 1, 8, 5, 7, 3, 2, 0);
    this.beginSeries();
  }

  get isBoss() { return this.series % 3 === 0; }
  get legendSlotMax() { return LEGEND_BASE_SLOTS + (this.legendSlots.some((l) => l.def.kind === 'dynasty') ? 1 : 0); }
  has(k: LegendKind) { return this.legendSlots.some((l) => l.def.kind === k && legendActive(l)); }
  get batterCost() { return Math.max(5, BATTER_SPIN_COST - (this.has('scoutMaster') ? 3 : 0)); }
  get pitcherCost() { return Math.max(5, PITCHER_SPIN_COST - (this.has('scoutMaster') ? 3 : 0)); }

  // ---------- 샐러리캡 (주전 라인업 + 투수진 + 레전드. 벤치 제외) ----------

  get totalSeriesIndex() { return (this.seasonNo - 1) * TOTAL_SERIES + this.series; }
  get salaryCap() { return CAP.base + CAP.perSeries * (this.totalSeriesIndex - 1); }
  get playerSalary() {
    let sum = 0;
    for (const p of this.lineup) if (p) sum += salaryOf(p);
    for (const p of this.staff) if (p) sum += salaryOf(p);
    return sum;
  }
  get legendSalary() { return this.legendSlots.reduce((a, l) => a + PLAQUE_SALARY[l.def.plaque], 0); }
  get salaryUsed() { return this.playerSalary + this.legendSalary; }
  get salaryOver() { return Math.max(0, this.salaryUsed - this.salaryCap); }

  // ---------- 슬롯 ----------

  get(slot: number): Player | null {
    return slot < STAFF_START ? this.lineup[slot] : slot < BENCH_START ? this.staff[slot - STAFF_START] : this.bench[slot - BENCH_START];
  }
  private set(slot: number, p: Player | null) {
    if (slot < STAFF_START) this.lineup[slot] = p;
    else if (slot < BENCH_START) this.staff[slot - STAFF_START] = p;
    else this.bench[slot - BENCH_START] = p;
  }
  /** 슬롯이 요구하는 포지션. 벤치는 null(아무나). */
  static slotPosition(slot: number) {
    return isLineupSlot(slot) ? FIELDERS[slot] : isStaffSlot(slot) ? PITCHER_ROLES[slot - STAFF_START] : null;
  }
  private static fits(slot: number, p: Player | null) {
    if (!p) return true;
    const need = Season.slotPosition(slot);
    return need === null || need === p.position;
  }
  /** 뽑은 선수가 들어갈 자리: 자기 포지션 슬롯이 비었으면 거기, 아니면 벤치. */
  private homeSlot(p: Player): number {
    const own = isPitcher(p) ? STAFF_START + PITCHER_ROLES.indexOf(p.position) : FIELDERS.indexOf(p.position);
    if (this.get(own) === null) return own;
    for (let i = 0; i < BENCH_SIZE; i++) if (this.bench[i] === null) return BENCH_START + i;
    return -1;
  }
  get benchFree() { return this.bench.some((b) => b === null); }
  /** 타순 번호 (1~9). 라인업 슬롯이 아니면 0. */
  battingOrderOf(slot: number) { const i = this.order.indexOf(slot); return i < 0 ? 0 : i + 1; }

  // ---------- 시리즈 ----------

  incomeFor(series: number) { return 60 + 10 * series + (this.has('owner') ? 30 : 0); }

  private beginSeries() {
    this.phase = 'prep';
    this.injuredLineupIndex = -1;
    for (const l of this.legendSlots) l.disabledThisSeries = false;
    const boss: BossKind = this.isBoss ? this.rng.pick(BOSS_KINDS) : 'none';
    this.opp = generateOpponent(this.rng, this.series, this.seasonMult, boss);
    this.budget += this.incomeFor(this.series);
    this.scout.eliteBonus = this.has('luckyCharm') ? 2 : 0;
    this.lastEvent = '';
    if (boss === 'injury') {
      if (this.has('trainer')) this.lastEvent = '트레이너가 부상을 막았다';
      else {
        const idx = this.lineup.map((p, i) => (p ? i : -1)).filter((i) => i >= 0);
        if (idx.length) { this.injuredLineupIndex = this.rng.pick(idx); this.lastEvent = `${this.lineup[this.injuredLineupIndex]!.name} 부상 결장`; }
      }
    } else if (boss === 'hallClosed' && this.legendSlots.length) {
      const l = this.rng.pick(this.legendSlots);
      l.disabledThisSeries = true;
      this.lastEvent = `${l.def.name} 이번 시리즈 비활성`;
    }
  }

  get canPullBatter() { return this.phase === 'prep' && this.budget >= this.batterCost && this.benchFree; }
  get canPullPitcher() { return this.phase === 'prep' && this.budget >= this.pitcherCost && this.benchFree; }

  /** 슬롯을 돌리고, 받은 선수를 자기 포지션 빈 자리 또는 벤치에 넣는다. 자리가 모자라면 lost에 남는다. */
  private place(result: SpinResult): { result: SpinResult; placed: { slot: number; player: Player }[]; lost: Player[] } {
    const placed: { slot: number; player: Player }[] = [];
    const lost: Player[] = [];
    for (const p of result.awarded) {
      const slot = this.homeSlot(p);
      if (slot < 0) { lost.push(p); continue; }
      this.set(slot, p);
      placed.push({ slot, player: p });
    }
    return { result, placed, lost };
  }

  pullBatter() {
    if (!this.canPullBatter) throw new Error('Cannot spin batter.');
    this.budget -= this.batterCost;
    return this.place(this.scout.spinBatter());
  }

  pullPitcher() {
    if (!this.canPullPitcher) throw new Error('Cannot spin pitcher.');
    this.budget -= this.pitcherCost;
    return this.place(this.scout.spinPitcher());
  }

  classify(i: number, j: number): PairAction {
    if (this.phase !== 'prep' || i === j || i < 0 || j < 0 || i >= TOTAL_SLOTS || j >= TOTAL_SLOTS) return 'invalid';
    const a = this.get(i), b = this.get(j);
    if (a && b && a.position === b.position && a.grade === b.grade && a.grade < Grade.Elite) return 'promote';
    if (isLineupSlot(i) && isLineupSlot(j) && a && b) return 'swapOrder';
    if (!a && !b) return 'invalid';
    if (Season.fits(i, b) && Season.fits(j, a)) return 'swap';
    return 'invalid';
  }

  swap(i: number, j: number) {
    if (this.classify(i, j) !== 'swap') throw new Error('Cannot swap.');
    const a = this.get(i), b = this.get(j);
    this.set(i, b); this.set(j, a);
    if (this.injuredLineupIndex === i) this.injuredLineupIndex = j;
    else if (this.injuredLineupIndex === j) this.injuredLineupIndex = i;
  }

  swapOrder(i: number, j: number) {
    if (this.classify(i, j) !== 'swapOrder') throw new Error('Cannot swap order.');
    const oi = this.order.indexOf(i), oj = this.order.indexOf(j);
    [this.order[oi], this.order[oj]] = [this.order[oj], this.order[oi]];
  }

  /** i와 j를 육성해 i 자리에 둔다. 태그는 i의 것을 유지한다. */
  promote(i: number, j: number): Player {
    if (this.classify(i, j) !== 'promote') throw new Error('Cannot promote.');
    const a = this.get(i)!, b = this.get(j)!;
    const newGrade: Grade = a.grade === Grade.Normal && this.has('rookieMaker') ? Grade.Rare : a.grade + 1;
    const keepTag: Tag = a.tag !== 'none' ? a.tag : b.tag;
    const result = promote(this.rng, a, newGrade, keepTag);
    this.set(i, result);
    this.set(j, this.has('rebuilder') ? (isPitcher(b) ? makePitcher(this.rng, Grade.Normal, b.position) : makeBatter(this.rng, Grade.Normal, b.position)) : null);
    return result;
  }

  canRelease(i: number) { return this.phase === 'prep' && i >= 0 && i < TOTAL_SLOTS && this.get(i) !== null; }
  release(i: number): number {
    if (!this.canRelease(i)) throw new Error('Cannot release.');
    const v = releaseValue(this.get(i)!);
    this.budget += v;
    this.set(i, null);
    if (this.injuredLineupIndex === i) this.injuredLineupIndex = -1;
    return v;
  }

  get canPlay() { return this.phase === 'prep' && this.lineup.some((p) => p !== null) && this.salaryOver === 0; }

  /** 3전 2선승. */
  playSeries(): GameLog[] {
    if (!this.canPlay) throw new Error('Cannot play.');
    const logs: GameLog[] = [];
    let wins = 0, losses = 0;
    for (let g = 0; g < 3 && wins < 2 && losses < 2; g++) {
      const log = playGame(this.rng, this, g);
      logs.push(log);
      for (const c of log.chems) this.discovered.add(c);
      if (log.won) { wins++; this.streak++; } else { losses++; this.streak = 0; }
    }
    this.lastSeries = logs;
    this.lastSeriesWon = wins >= 2;
    for (const l of this.legendSlots) if (l.seriesLeft > 0) l.seriesLeft--;
    for (let k = this.legendSlots.length - 1; k >= 0; k--) if (this.legendSlots[k].seriesLeft === 0) this.legendSlots.splice(k, 1);
    if (this.lastSeriesWon) {
      this.lastReward = 40 + (losses === 0 ? 20 : 0) + (this.isBoss ? 80 : 0);
      this.budget += this.lastReward;
      this.rollShop();
      this.phase = this.series === TOTAL_SERIES && !this.endless ? 'storyCleared' : 'seriesDone';
    } else this.phase = 'gameOver';
    return logs;
  }

  private rollShop() {
    const pool = LEGENDS.filter((d) => !this.legendSlots.some((l) => l.def === d));
    this.shopOffer = this.rng.shuffle([...pool]).slice(0, 3);
  }
  private get inShop() { return this.phase === 'seriesDone' || this.phase === 'storyCleared'; }
  canBuy(k: number) {
    if (!this.inShop || k < 0 || k >= this.shopOffer.length || this.legendSlots.length >= this.legendSlotMax) return false;
    const d = this.shopOffer[k];
    return this.budget >= PLAQUE_COST[d.plaque] && this.salaryUsed + PLAQUE_SALARY[d.plaque] <= this.salaryCap;
  }
  get canPullLegend() {
    return this.inShop && this.legendSlots.length < this.legendSlotMax && this.budget >= LEGEND_PULL_COST && this.salaryUsed + PLAQUE_SALARY.bronze <= this.salaryCap && LEGENDS.some((d) => !this.legendSlots.some((l) => l.def === d));
  }
  buy(k: number): LegendDef {
    if (!this.canBuy(k)) throw new Error('Cannot buy.');
    const d = this.shopOffer[k];
    this.budget -= PLAQUE_COST[d.plaque];
    this.add(d);
    this.shopOffer.splice(k, 1);
    return d;
  }
  pullLegend(): LegendDef {
    if (!this.canPullLegend) throw new Error('Cannot pull legend.');
    this.budget -= LEGEND_PULL_COST;
    const pool = LEGENDS.filter((d) => !this.legendSlots.some((l) => l.def === d));
    const r = this.rng.next() * 100;
    const plaque = r < 60 ? 'bronze' : r < 90 ? 'silver' : 'gold';
    let cands = pool.filter((d) => d.plaque === plaque);
    if (!cands.length) cands = pool;
    const pick = this.rng.pick(cands);
    this.add(pick);
    this.shopOffer = this.shopOffer.filter((d) => d !== pick);
    return pick;
  }
  private add(d: LegendDef) { this.legendSlots.push({ def: d, seriesLeft: d.kind === 'mercenary' ? 3 : -1, disabledThisSeries: false }); }

  canReleaseLegend(i: number) { return (this.phase === 'prep' || this.inShop) && i >= 0 && i < this.legendSlots.length; }
  /** 레전드 방출: 반값 환급 */
  releaseLegend(i: number): { def: LegendDef; refund: number } {
    if (!this.canReleaseLegend(i)) throw new Error('Cannot release legend.');
    const [l] = this.legendSlots.splice(i, 1);
    const refund = Math.floor(PLAQUE_COST[l.def.plaque] / 2);
    this.budget += refund;
    return { def: l.def, refund };
  }

  continueEndless() { if (this.phase !== 'storyCleared') throw new Error(); this.endless = true; this.phase = 'seriesDone'; }

  nextSeries() {
    if (this.phase !== 'seriesDone') throw new Error('Series not won.');
    this.series++;
    if (this.series > TOTAL_SERIES) { this.series = 1; this.seasonNo++; this.seasonMult *= 1.35; }
    this.beginSeries();
  }

  /** UI용 전력 요약 */
  preview(): { offense: number; defense: number; chems: ChemKind[] } {
    const batters = this.lineup.filter((p, i) => p && i !== this.injuredLineupIndex) as Player[];
    const off = batters.length ? batters.reduce((a, p) => a + offense(p), 0) / batters.length : 0;
    const sp = this.staff[0];
    return { offense: off, defense: sp ? defenseRating(sp) : SIM.bullpenBase, chems: activeChems(this.lineup, this.order, sp, this.has('catcherTrainer')) };
  }
}
