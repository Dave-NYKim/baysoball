import { Rng } from './rng';
import { Grade, POSITIONS, STYLES, MAX_STARS, makeBatter, rollGrade, feedBatter, feedRate, addGauge, salaryOf, offenseOf, type Batter, type Position, type Style } from './cards';
import { HAND_DEFS, type EvalContext, type HandKind, type LineupEval } from './hands';
import { TACTICS, TACTIC_SLOTS, TIER_WEIGHT, tacticDef, type TacticKind, type TacticDef } from './tactics';
import { generateOpponent, leagueDefense, pickTeamName, type Opponent } from './opponent';
import { playFullGame, expectation, type GameLog, type SimInput } from './gamesim';

export type Phase = 'prep' | 'runOver' | 'shop' | 'storyCleared';
export type PairAction = 'invalid' | 'merge' | 'feed' | 'swap';

export const SERIES_COUNT = 8, GAMES_PER_SERIES = 3;
export const BOSS_SERIES = [3, 6, 8];
export const LINEUP_SIZE = 9, DH_SLOT = 8, BENCH_SIZE = 15;
export const BENCH_START = LINEUP_SIZE, TOTAL_SLOTS = LINEUP_SIZE + BENCH_SIZE;
export const ECON = { startMoney: 70, pullPrice: 8, seriesWin: 55, sweepBonus: 20, bossBonus: 40, interestPer: 5, interestMax: 5, rerollBase: 5 };
export const CAP = { base: 30, perSeries: 5 };
export const PITY_THRESHOLD = 12;

export interface PullRoll { card: Batter; pity: boolean; combo: number; bonus: 'keystone' | 'competition' | null; slot: number }
export interface ShopState { tactics: (TacticDef | null)[]; rerolls: number }
export const SHOP_TACTICS = 3;

/** v5: 타자 카드(패시브·연봉·먹이기) + 작전카드(조커 5칸). 투수 없음. */
export class Run {
  readonly rng: Rng;
  phase: Phase = 'prep';
  seasonNo = 1; series = 1; seasonMult = 1;
  money = ECON.startMoney;
  endless = false;

  readonly slots: (Batter | null)[] = new Array(TOTAL_SLOTS).fill(null);
  readonly order: number[] = [6, 4, 1, 8, 5, 7, 3, 2, 0];
  tactics: TacticKind[] = [];

  batterPity = 0; combo = 0; pulls = 0;
  lastPull: PullRoll | null = null;

  opp!: Opponent;
  disabledHand: HandKind | null = null;
  injuredSlot = -1;
  lastSeries: GameLog[] = [];
  lastSeriesWon = false;
  lastReward = 0;
  /** 왕조의 감독으로 이번 시리즈 승리 후 오른 별 수 */
  lastDynastyStars = 0;
  shop: ShopState | null = null;
  private lastTeam = '';

  constructor(seed: number) {
    this.rng = new Rng(seed);
    POSITIONS.forEach((pos, i) => { this.slots[i] = makeBatter(this.rng, Grade.Normal, { position: pos, style: STYLES[i % STYLES.length] }); });
    this.slots[DH_SLOT] = makeBatter(this.rng, Grade.Normal);
    this.beginSeries();
  }

  // ---------- 파생 ----------
  get isBoss() { return BOSS_SERIES.includes(this.series); }
  get seriesName() { return this.series === SERIES_COUNT ? '한국시리즈' : this.series === 7 ? '플레이오프' : `${this.series}차 시리즈`; }
  get tacticSlots() { return TACTIC_SLOTS; }
  has(k: TacticKind) { return this.tactics.includes(k); }
  get interest() { return Math.min(ECON.interestMax + (this.has('compound') ? 3 : 0), Math.floor(this.money / ECON.interestPer)); }
  get lineup(): Batter[] { return this.order.map((s) => this.slots[s]).filter((b): b is Batter => !!b); }
  get lineupFull() { return this.order.every((s) => this.slots[s] !== null); }
  get pityRemaining() { return Math.max(0, PITY_THRESHOLD - this.batterPity); }
  get uniqueBonus() { return this.combo * 0.5; }
  get inShop() { return this.phase === 'shop' || this.phase === 'storyCleared'; }
  get totalSeriesIndex() { return (this.seasonNo - 1) * SERIES_COUNT + this.series; }

  // 연봉
  get salaryCap() { return CAP.base + CAP.perSeries * (this.totalSeriesIndex - 1); }
  get salaryUsed() { return Math.max(0, this.lineup.reduce((a, b) => a + salaryOf(b), 0) - (this.has('veteranDiscount') ? 3 : 0)); }
  get salaryOver() { return Math.max(0, this.salaryUsed - this.salaryCap); }

  static slotPosition(slot: number): Position | 'DH' | null { return slot < DH_SLOT ? POSITIONS[slot] : slot === DH_SLOT ? 'DH' : null; }
  static isLineupSlot(s: number) { return s >= 0 && s < LINEUP_SIZE; }
  static isBenchSlot(s: number) { return s >= BENCH_START && s < TOTAL_SLOTS; }
  private static fits(slot: number, b: Batter | null) { if (!b) return true; const need = Run.slotPosition(slot); return need === null || need === 'DH' || need === b.position; }
  private homeSlot(b: Batter) {
    const own = POSITIONS.indexOf(b.position);
    if (this.slots[own] === null) return own;
    if (this.slots[DH_SLOT] === null) return DH_SLOT;
    for (let i = BENCH_START; i < TOTAL_SLOTS; i++) if (this.slots[i] === null) return i;
    return -1;
  }
  get benchFree() { return this.slots.slice(BENCH_START).some((b) => b === null); }
  battingOrderOf(slot: number) { const i = this.order.indexOf(slot); return i < 0 ? 0 : i + 1; }

  get evalCtx(): EvalContext {
    const boss = this.opp.boss;
    const half = this.has('analyst');
    const disabledStyleSets = new Set<Style>();
    if (boss === 'underhand' && !half) disabledStyleSets.add('slugger');
    if (boss === 'shift' && !half) disabledStyleSets.add('contact');
    const disabledHands = new Set<HandKind>();
    if (this.disabledHand && !half) disabledHands.add(this.disabledHand);
    return { oppHand: this.opp.pitcherHand, tactics: this.tactics, disabledHands, disabledStyleSets };
  }
  private simInput(): SimInput {
    const lineup = this.order.map((s) => this.slots[s]).filter((b, i): b is Batter => !!b && this.order[i] !== this.injuredSlot);
    return { lineup, tactics: this.tactics, opp: this.opp, leagueDefense: leagueDefense(this.series, this.seasonMult), evalCtx: this.evalCtx, bossHalf: this.has('analyst') };
  }
  preview() { return expectation(this.simInput()); }

  // ---------- 뽑기 ----------
  pullCost(count = 1) { return Math.max(2, ECON.pullPrice - (this.has('scoutMaster') ? 2 : 0)) * count; }
  canPull(count = 1) { return this.phase === 'prep' && this.money >= this.pullCost(count) && (this.benchFree || this.slots.slice(0, LINEUP_SIZE).some((b) => b === null)); }
  private rollRarity() {
    this.pulls++;
    const pity = this.batterPity >= PITY_THRESHOLD;
    const grade = pity ? (this.rng.next() < 0.8 ? Grade.Rare : Grade.Unique) : rollGrade(this.rng, this.uniqueBonus);
    const hit = grade >= Grade.Rare;
    this.batterPity = hit ? 0 : this.batterPity + 1;
    const combo = this.combo; this.combo = hit ? 0 : this.combo + 1;
    return { grade, pity, combo };
  }
  rollPulls(count = 1): PullRoll[] {
    if (!this.canPull(count)) throw new Error('Cannot pull.');
    this.money -= this.pullCost(count);
    const out: PullRoll[] = [];
    for (let i = 0; i < count; i++) {
      const { grade, pity, combo } = this.rollRarity();
      const weights = POSITIONS.map((_, idx) => (this.slots[idx] === null ? 1.5 : 1));
      const total = weights.reduce((a, b) => a + b, 0);
      let x = this.rng.next() * total, pick = 0;
      for (let k = 0; k < weights.length; k++) { x -= weights[k]; if (x <= 0) { pick = k; break; } }
      out.push({ card: makeBatter(this.rng, grade, { position: POSITIONS[pick] }), pity, combo, bonus: null, slot: -1 });
    }
    if (count >= 3) {
      const ss = out.filter((r) => r.card.position === 'SS' && r.card.grade >= Grade.Rare);
      const b2 = out.filter((r) => r.card.position === '2B' && r.card.grade >= Grade.Rare);
      if (ss.length && b2.length) for (const r of [ss[0], b2[0]]) { r.bonus = 'keystone'; r.card.stars = Math.min(MAX_STARS, r.card.stars + 1); }
      for (const pos of POSITIONS) {
        const same = out.filter((r) => r.card.position === pos && !r.bonus);
        if (same.length >= 3) { const best = same.sort((a, b) => b.card.grade - a.card.grade || offenseOf(b.card) - offenseOf(a.card))[0]; best.bonus = 'competition'; best.card.stars = Math.min(MAX_STARS, best.card.stars + 1); }
      }
    }
    return out;
  }
  commitPulls(list: PullRoll[]) { for (const t of list) { const slot = this.homeSlot(t.card); t.slot = slot; if (slot >= 0) this.slots[slot] = t.card; this.lastPull = t; } }
  pull(count = 1) { const list = this.rollPulls(count); this.commitPulls(list); return list; }

  // ---------- 로스터 ----------
  get feedBonus() { return this.has('farmCoach') ? 1.5 : 1; }
  /** i가 받는 쪽, j가 재료 */
  classify(i: number, j: number): PairAction {
    if (this.phase !== 'prep' || i === j || i < 0 || j < 0 || i >= TOTAL_SLOTS || j >= TOTAL_SLOTS) return 'invalid';
    const a = this.slots[i], b = this.slots[j];
    if (a && b && a.position === b.position && a.stars < MAX_STARS) {
      if (a.grade === b.grade) return 'merge';
      if (a.grade > b.grade) return 'feed';
    }
    if (!a && !b) return 'invalid';
    if (Run.fits(i, b) && Run.fits(j, a) && Run.isLineupSlot(i) !== Run.isLineupSlot(j)) return 'swap';
    return 'invalid';
  }
  feedPreview(i: number, j: number) { const a = this.slots[i]!, b = this.slots[j]!; const rate = a.grade === b.grade ? 1 + b.stars : feedRate(a, b) * this.feedBonus * (a.passive === 'prospect' ? 1.5 : 1); return rate; }
  canSwap(i: number, j: number) { return this.classify(i, j) === 'swap'; }
  swap(i: number, j: number) { if (!this.canSwap(i, j)) throw new Error('Cannot swap.'); const a = this.slots[i]; this.slots[i] = this.slots[j]; this.slots[j] = a; if (this.injuredSlot === i) this.injuredSlot = j; else if (this.injuredSlot === j) this.injuredSlot = i; }
  /** 합성/먹이기: j를 i에 먹인다 */
  feed(i: number, j: number): { card: Batter; stars: number } {
    const k = this.classify(i, j);
    if (k !== 'merge' && k !== 'feed') throw new Error('Cannot feed.');
    const a = this.slots[i]!, b = this.slots[j]!;
    const bonus = this.feedBonus * (a.passive === 'prospect' ? 1.5 : 1);
    const r = feedBatter(this.rng, a, b, bonus);
    this.slots[j] = null;
    return { card: a, stars: r.stars };
  }
  moveOrder(from: number, to: number) { if (this.phase !== 'prep') return; const [s] = this.order.splice(from, 1); this.order.splice(to, 0, s); }
  swapOrderAt(from: number, to: number) { if (this.phase !== 'prep' || from === to) return; [this.order[from], this.order[to]] = [this.order[to], this.order[from]]; }
  canRelease(i: number) { return this.phase === 'prep' && !!this.slots[i]; }
  releaseValue(b: Batter) { return (2 + 3 * b.grade + b.stars) * (this.has('tradeMaster') ? 3 : 1); }
  release(i: number) { if (!this.canRelease(i)) throw new Error('Cannot release.'); const v = this.releaseValue(this.slots[i]!); this.money += v; this.slots[i] = null; if (this.injuredSlot === i) this.injuredSlot = -1; return v; }

  // ---------- 작전카드 ----------
  canSwapTactics(i: number, j: number) { return (this.phase === 'prep' || this.inShop) && i !== j && !!this.tactics[i] && !!this.tactics[j]; }
  swapTactics(i: number, j: number) { if (!this.canSwapTactics(i, j)) throw new Error(); [this.tactics[i], this.tactics[j]] = [this.tactics[j], this.tactics[i]]; }
  canSellTactic(idx: number) { return (this.phase === 'prep' || this.inShop) && idx >= 0 && idx < this.tactics.length; }
  sellTactic(idx: number) { if (!this.canSellTactic(idx)) throw new Error(); const [k] = this.tactics.splice(idx, 1); const v = Math.floor(tacticDef(k).price / 2); this.money += v; return v; }

  // ---------- 시리즈 ----------
  private beginSeries() {
    this.phase = 'prep';
    const team = pickTeamName(this.rng, [this.lastTeam]); this.lastTeam = team;
    this.opp = generateOpponent(this.rng, this.series, this.seasonMult, this.isBoss, team);
    this.lastSeries = [];
    this.disabledHand = this.opp.boss === 'catcherLead' ? this.rng.pick((Object.keys(HAND_DEFS) as HandKind[]).filter((k) => k !== 'coverComplete')) : null;
    this.injuredSlot = -1;
    if (this.opp.boss === 'injury') {
      let best = -1;
      for (const s of this.order) { const b = this.slots[s]; if (b && (best < 0 || b.grade > this.slots[best]!.grade)) best = s; }
      this.injuredSlot = best;
    }
  }
  get canPlaySeries() { return this.phase === 'prep' && this.lineupFull && this.salaryOver === 0; }
  playSeries(): GameLog[] {
    if (!this.canPlaySeries) throw new Error('Cannot play.');
    const logs: GameLog[] = [];
    let wins = 0, losses = 0;
    for (let g = 0; g < GAMES_PER_SERIES && wins < 2 && losses < 2; g++) { const log = playFullGame(this.rng, this.simInput()); logs.push(log); if (log.won) wins++; else losses++; }
    this.lastSeries = logs; this.lastSeriesWon = wins >= 2;
    if (!this.lastSeriesWon) { this.phase = 'runOver'; return logs; }
    let reward = ECON.seriesWin + (losses === 0 ? ECON.sweepBonus : 0) + (this.isBoss ? ECON.bossBonus : 0) + this.interest + (this.has('owner') ? 15 : 0);
    for (const b of this.lineup) if (b.passive === 'cheerLeader') reward += Math.round(5 + 10 * (b.grade / 3));
    this.lastReward = reward; this.money += reward;
    this.lastDynastyStars = 0;
    if (this.has('dynasty')) for (const b of this.lineup) this.lastDynastyStars += addGauge(this.rng, b, 0.25);
    this.rollShop();
    this.phase = this.series === SERIES_COUNT && !this.endless ? 'storyCleared' : 'shop';
    return logs;
  }

  // ---------- 상점: FA 타자 2 + 작전카드 2 ----------
  private rollTactic(): TacticDef | null {
    const pool = TACTICS.filter((t) => !this.tactics.includes(t.kind) && !(this.shop?.tactics ?? []).some((x) => x?.kind === t.kind));
    if (!pool.length) return null;
    const total = pool.reduce((a, t) => a + TIER_WEIGHT[t.tier], 0);
    let x = this.rng.next() * total;
    for (const t of pool) { x -= TIER_WEIGHT[t.tier]; if (x <= 0) return t; }
    return pool[pool.length - 1];
  }
  private rollShop() {
    this.shop = { tactics: [], rerolls: 0 };
    for (let i = 0; i < SHOP_TACTICS; i++) this.shop.tactics.push(this.rollTactic());
  }
  get rerollPrice() { return ECON.rerollBase + 2 * (this.shop?.rerolls ?? 0); }
  canBuyTactic(i: number) { const t = this.shop?.tactics[i]; return this.inShop && !!t && this.money >= t.price && this.tactics.length < this.tacticSlots; }
  buyTactic(i: number) { if (!this.canBuyTactic(i)) throw new Error(); const t = this.shop!.tactics[i]!; this.money -= t.price; this.tactics.push(t.kind); this.shop!.tactics[i] = null; return t; }
  canReroll() { return this.inShop && this.money >= this.rerollPrice; }
  reroll() { if (!this.canReroll()) throw new Error(); const price = this.rerollPrice; const r = (this.shop?.rerolls ?? 0) + 1; this.money -= price; this.rollShop(); this.shop!.rerolls = r; }
  continueEndless() { if (this.phase !== 'storyCleared') throw new Error(); this.endless = true; this.phase = 'shop'; }
  nextSeries() {
    if (this.phase !== 'shop') throw new Error('Not in shop.');
    this.shop = null; this.series++;
    if (this.series > SERIES_COUNT) { this.series = 1; this.seasonNo++; this.seasonMult *= 1.35; }
    this.beginSeries();
  }
}
