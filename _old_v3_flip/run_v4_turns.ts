import { Rng } from './rng';
import { Grade, POSITIONS, STYLES, makeBatter, makePitcher, mergeBatters, mergePitchers, rollGrade, offenseOf, defenseOf, MAX_STARS, type Batter, type Pitcher, type Card, type Position } from './cards';
import { HAND_DEFS, type EvalContext, type HandKind, type LineupEval } from './hands';
import { COACHES, VOUCHERS, passiveValue, type CoachDef, type CoachKind, type VoucherKind, type VoucherDef, type CallKind } from './staff';
import { generateOpponent, pickTeamName, type Opponent } from './opponent';
import { newGame, playInnings, expectation, emptyMods, type GameState, type TurnMods, type SimInput } from './gamesim';
import type { Style } from './cards';

export type Phase = 'prep' | 'between' | 'runOver' | 'shop' | 'storyCleared';
export type PairAction = 'invalid' | 'merge' | 'swap' | 'swapOrder';

export const SERIES_COUNT = 8, GAMES_PER_SERIES = 3, TOTAL_GAMES = SERIES_COUNT * GAMES_PER_SERIES;
export const LINEUP_SIZE = 9, DH_SLOT = 8, BENCH_SIZE = 10;
export const BENCH_START = LINEUP_SIZE, TOTAL_SLOTS = LINEUP_SIZE + BENCH_SIZE;
export const BASE_PITCHER_SLOTS = 5, BASE_COACH_SLOTS = 3, BASE_SUBS = 3;
export const ECON = { startMoney: 70, batterPull: 8, pitcherPull: 10, multiPull: 5, win: [30, 40, 65], interestPer: 5, interestMax: 5, rerollBase: 5, midGamePullMarkup: 1.5 };
export const PITY_THRESHOLD = 12;

export interface PullResult { card: Card; slot: number; combo: number; pity: boolean }

/** 뽑기 결과 한 명. 플랩 전광판이 포지션 → 스타일 → 등급 순으로 공개한다. */
export interface PullRoll {
  card: Card;
  pitcher: boolean;
  pity: boolean;
  combo: number;
  bonus: 'keystone' | 'competition' | null;   // 5연속 보너스 (별 +1)
  slot: number;                                // commit 뒤 채워짐 (-1 = 놓침, 100+ = 투수진)
}

/** v4: 뽑기 중심. 필드 로스터(포지션 슬롯 8 + 지타 1 + 벤치 10) + 투수진(조커) + v3 경기 엔진. */
export class Run {
  readonly rng: Rng;
  phase: Phase = 'prep';
  seasonNo = 1; series = 1; game = 1; seasonMult = 1;
  money = ECON.startMoney;
  endless = false;

  /** 슬롯 0~7 = 수비 포지션(C,1B,2B,3B,SS,LF,CF,RF), 8 = 지타(아무 타자), 9~18 = 벤치 */
  readonly slots: (Batter | null)[] = new Array(TOTAL_SLOTS).fill(null);
  /** 타순 → 라인업 슬롯(0~8) */
  readonly order: number[] = [6, 4, 1, 8, 5, 7, 3, 2, 0];
  pitchers: Pitcher[] = [];
  starterId: number | null = null;
  coaches: CoachDef[] = [];
  vouchers: VoucherKind[] = [];

  // 뽑기
  batterPity = 0; pitcherPity = 0;
  combo = 0;            // ★★★ 이상이 안 나온 연속 횟수 → 유니크 확률 +0.5%p씩
  pulls = 0;
  lastPull: PullResult | null = null;

  // 경기
  opp!: Opponent;
  gameState: GameState = newGame();
  subsLeft = 0;
  callUses: Partial<Record<CallKind, number>> = {};
  mods: TurnMods = emptyMods();
  turn = 0;
  lastReward = 0;
  lastEval: LineupEval | null = null;
  shop: { pitchers: (Pitcher | null)[]; coach: CoachDef | null; voucher: VoucherDef | null; rerolls: number } | null = null;
  private usedNames = new Set<string>();
  private lastTeam = '';

  constructor(seed: number) {
    this.rng = new Rng(seed);
    // 시작: 포지션 8개 ★ 타자 + 지타 ★ 1 + 선발·중계 ★
    POSITIONS.forEach((pos, i) => { this.slots[i] = makeBatter(this.rng, Grade.Normal, { position: pos, style: STYLES[i % STYLES.length], used: this.usedNames }); });
    this.slots[DH_SLOT] = makeBatter(this.rng, Grade.Normal, { used: this.usedNames });
    this.pitchers.push(makePitcher(this.rng, Grade.Normal, { role: 'SP', used: this.usedNames }));
    this.pitchers.push(makePitcher(this.rng, Grade.Normal, { role: 'RP', used: this.usedNames }));
    this.beginGame();
  }

  // ---------- 파생 ----------
  get totalGame() { return (this.series - 1) * GAMES_PER_SERIES + this.game; }
  get isBoss() { return this.game === GAMES_PER_SERIES; }
  get seriesName() { return this.series === SERIES_COUNT ? '한국시리즈' : this.series === 7 ? '플레이오프' : `${this.series}차 시리즈`; }
  get pitcherSlots() { return BASE_PITCHER_SLOTS + (this.vouchers.includes('sixthPitcher') ? 1 : 0); }
  get coachSlots() { return BASE_COACH_SLOTS + (this.vouchers.includes('fourthCoach') ? 1 : 0); }
  get subsMax() { return BASE_SUBS + (this.hasCoach('bench') ? 1 : 0) + (this.vouchers.includes('extraSub') ? 1 : 0); }
  get starter() { return this.pitchers.find((p) => p.id === this.starterId) ?? null; }
  get current() { return this.pitchers.find((p) => p.id === this.gameState.currentPitcherId) ?? null; }
  hasCoach(k: CoachKind) { return this.coaches.some((c) => c.kind === k); }
  get noFatigue() { return this.vouchers.includes('noFatigue'); }
  get interest() { return Math.min(ECON.interestMax + (this.hasCoach('gm') ? 3 : 0), Math.floor(this.money / ECON.interestPer)); }
  get lineup(): Batter[] { return this.order.map((s) => this.slots[s]).filter((b): b is Batter => !!b); }
  get lineupFull() { return this.order.every((s) => this.slots[s] !== null); }
  get batterPityRemaining() { return Math.max(0, PITY_THRESHOLD - this.batterPity); }
  get pitcherPityRemaining() { return Math.max(0, PITY_THRESHOLD - this.pitcherPity); }
  get uniqueBonus() { return this.combo * 0.5; }
  get inGame() { return this.phase === 'between' && this.turn > 0; }
  get inShop() { return this.phase === 'shop' || this.phase === 'storyCleared'; }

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
    const handLevels: Partial<Record<HandKind, number>> = {};
    for (const c of this.coaches) for (const [k, v] of Object.entries(c.handLevels ?? {})) handLevels[k as HandKind] = (handLevels[k as HandKind] ?? 1) + v;
    const boss = this.mods.bossOff ? 'none' : this.opp.boss;
    const disabledStyleSets = new Set<Style>();
    if (boss === 'underhand') disabledStyleSets.add('slugger');
    if (boss === 'shift') disabledStyleSets.add('contact');
    const disabledHands = new Set<HandKind>();
    if (this.gameState.disabledHand) disabledHands.add(this.gameState.disabledHand);
    return { starter: this.current, oppHand: this.opp.pitcherHand, handLevels, extraCover: this.hasCoach('fielding') ? 1 : 0, disabledHands, disabledStyleSets };
  }
  private simInput(): SimInput {
    return { lineup: this.lineup, pitchers: this.pitchers, current: this.current, starterId: this.starterId, opp: this.opp, evalCtx: this.evalCtx, mods: this.mods, losingBoost: this.hasCoach('mental') ? 0.08 : 0, noFatigue: this.noFatigue };
  }
  preview() { return expectation(this.simInput(), this.gameState); }

  // ---------- 뽑기 ----------

  pullCost(pitcher: boolean, count = 1) {
    const base = pitcher ? ECON.pitcherPull : ECON.batterPull;
    const markup = this.phase === 'between' ? ECON.midGamePullMarkup : 1;
    return Math.round(base * markup * count);
  }
  canPull(pitcher: boolean, count = 1) {
    if (this.phase !== 'prep' && this.phase !== 'between') return false;
    if (this.money < this.pullCost(pitcher, count)) return false;
    if (pitcher) return this.pitchers.length < this.pitcherSlots;
    return this.benchFree || this.slots.slice(0, LINEUP_SIZE).some((b) => b === null);
  }

  /** 희귀도만 굴린다 (천장·콤보 반영). 로스터는 건드리지 않는다. */
  private rollRarity(pitcher: boolean): { grade: Grade; pity: boolean; combo: number } {
    this.pulls++;
    const pityRef = pitcher ? this.pitcherPity : this.batterPity;
    const pity = pityRef >= PITY_THRESHOLD;
    const grade = pity ? (this.rng.next() < 0.8 ? Grade.Rare : Grade.Unique) : rollGrade(this.rng, this.uniqueBonus);
    const hit = grade >= Grade.Rare;
    if (pitcher) this.pitcherPity = hit ? 0 : this.pitcherPity + 1; else this.batterPity = hit ? 0 : this.batterPity + 1;
    const combo = this.combo;
    this.combo = hit ? 0 : this.combo + 1;
    return { grade, pity, combo };
  }

  /** 뽑기 굴리기. 비용을 내고 결과만 만든다 (로스터 미반영). commitPulls로 반영. */
  rollPulls(pitcher: boolean, count = 1): PullRoll[] {
    if (!this.canPull(pitcher, count)) throw new Error('Cannot pull.');
    this.money -= this.pullCost(pitcher, count);
    const out: PullRoll[] = [];
    for (let i = 0; i < count; i++) {
      const { grade, pity, combo } = this.rollRarity(pitcher);
      let card: Card;
      if (pitcher) card = makePitcher(this.rng, grade, { used: this.usedNames });
      else {
        // 빈 포지션 쪽으로 1.5배 가중 (스카우트가 빈자리를 본다)
        const weights = POSITIONS.map((pos, idx) => (this.slots[idx] === null ? 1.5 : 1));
        const total = weights.reduce((a, b) => a + b, 0);
        let x = this.rng.next() * total, pick = 0;
        for (let k = 0; k < weights.length; k++) { x -= weights[k]; if (x <= 0) { pick = k; break; } }
        card = makeBatter(this.rng, grade, { position: POSITIONS[pick], used: this.usedNames });
      }
      out.push({ card, pitcher, pity, combo, bonus: null, slot: -1 });
    }
    // 5연속 보너스: 키스톤 콤비(유격+2루 둘 다 레어↑) / 포지션 경쟁(같은 포지션 3명 → 최고 1명)
    if (!pitcher && count >= 3) {
      const bat = out.filter((r) => r.card.kind === 'batter') as (PullRoll & { card: Batter })[];
      const ss = bat.filter((r) => r.card.position === 'SS' && r.card.grade >= Grade.Rare);
      const b2 = bat.filter((r) => r.card.position === '2B' && r.card.grade >= Grade.Rare);
      if (ss.length && b2.length) { for (const r of [ss[0], b2[0]]) { r.bonus = 'keystone'; r.card.stars = Math.min(MAX_STARS, r.card.stars + 1); } }
      for (const pos of POSITIONS) {
        const same = bat.filter((r) => r.card.position === pos && !r.bonus);
        if (same.length >= 3) { const best = same.sort((a, b) => b.card.grade - a.card.grade || offenseOf(b.card) - offenseOf(a.card))[0]; best.bonus = 'competition'; best.card.stars = Math.min(MAX_STARS, best.card.stars + 1); }
      }
    }
    return out;
  }

  /** 뽑기 결과를 로스터에 넣는다. 자리가 없으면 slot = -1. */
  commitPulls(list: PullRoll[]) {
    for (const t of list) {
      if (t.card.kind === 'pitcher') { if (this.pitchers.length < this.pitcherSlots) { this.pitchers.push(t.card); t.slot = 100 + this.pitchers.length - 1; } else t.slot = -1; }
      else { const slot = this.homeSlot(t.card); t.slot = slot; if (slot >= 0) this.slots[slot] = t.card; }
      this.lastPull = { card: t.card, slot: t.slot, combo: t.combo, pity: t.pity };
    }
  }

  /** 굴리고 바로 반영 (봇·테스트용) */
  pull(pitcher: boolean, count = 1): PullResult[] {
    const list = this.rollPulls(pitcher, count);
    this.commitPulls(list);
    return list.map((t) => ({ card: t.card, slot: t.slot, combo: t.combo, pity: t.pity }));
  }

  // ---------- 로스터 조작 ----------

  classify(i: number, j: number): PairAction {
    if ((this.phase !== 'prep' && this.phase !== 'between') || i === j || i < 0 || j < 0 || i >= TOTAL_SLOTS || j >= TOTAL_SLOTS) return 'invalid';
    const a = this.slots[i], b = this.slots[j];
    if (a && b && a.position === b.position && a.grade === b.grade && a.stars < MAX_STARS) return 'merge';
    if (Run.isLineupSlot(i) && Run.isLineupSlot(j) && a && b && !(Run.fits(i, b) && Run.fits(j, a))) return 'swapOrder';
    if (Run.isLineupSlot(i) && Run.isLineupSlot(j) && a && b && Run.fits(i, b) && Run.fits(j, a)) return 'swap';
    if (!a && !b) return 'invalid';
    if (Run.fits(i, b) && Run.fits(j, a)) return 'swap';
    return 'invalid';
  }
  /** 경기 중(between)에 벤치↔라인업 교체는 교체 횟수를 쓴다 */
  swapCostsSub(i: number, j: number) { return this.phase === 'between' && Run.isLineupSlot(i) !== Run.isLineupSlot(j); }
  canSwap(i: number, j: number) { return this.classify(i, j) === 'swap' && (!this.swapCostsSub(i, j) || (this.subsLeft > 0 && (this.opp.boss !== 'replay' || this.mods.bossOff))); }
  swap(i: number, j: number) {
    if (!this.canSwap(i, j)) throw new Error('Cannot swap.');
    if (this.swapCostsSub(i, j)) this.subsLeft--;
    const a = this.slots[i]; this.slots[i] = this.slots[j]; this.slots[j] = a;
  }
  swapOrder(i: number, j: number) { if (this.classify(i, j) !== 'swapOrder') throw new Error('Cannot swap order.'); const oi = this.order.indexOf(i), oj = this.order.indexOf(j); [this.order[oi], this.order[oj]] = [this.order[oj], this.order[oi]]; }
  /** 타순 자리 교환 (필드 슬롯끼리, 포지션 무관하게 타순만) */
  swapBattingOrder(i: number, j: number) { const oi = this.order.indexOf(i), oj = this.order.indexOf(j); if (oi < 0 || oj < 0) return; [this.order[oi], this.order[oj]] = [this.order[oj], this.order[oi]]; }
  /** 합성: j를 재료로 i의 별을 올린다 (같은 포지션·같은 희귀도) */
  merge(i: number, j: number): Batter {
    if (this.classify(i, j) !== 'merge') throw new Error('Cannot merge.');
    const result = mergeBatters(this.rng, this.slots[i]!, this.slots[j]!);
    this.slots[i] = result; this.slots[j] = null;
    return result;
  }
  canMergePitchers(i: number, j: number) {
    if ((this.phase !== 'prep' && !this.inShop) || i === j) return false;
    const a = this.pitchers[i], b = this.pitchers[j];
    return !!a && !!b && a.role === b.role && a.grade === b.grade && a.stars < MAX_STARS && b.id !== this.gameState.currentPitcherId;
  }
  mergePitchers(i: number, j: number): Pitcher {
    if (!this.canMergePitchers(i, j)) throw new Error('Cannot merge pitchers.');
    const r = mergePitchers(this.pitchers[i], this.pitchers[j]);
    this.pitchers[i] = r;
    this.pitchers.splice(j, 1);
    if (this.starterId === this.pitchers[i]?.id) this.starterId = r.id;
    return r;
  }
  canRelease(i: number) { return (this.phase === 'prep' || this.phase === 'between') && !!this.slots[i]; }
  releaseValue(b: Batter) { return 2 + 3 * b.grade + b.stars; }
  release(i: number) { if (!this.canRelease(i)) throw new Error('Cannot release.'); const v = this.releaseValue(this.slots[i]!); this.money += v; this.slots[i] = null; return v; }
  canSellPitcher(idx: number) { return (this.phase === 'prep' || this.inShop) && idx >= 0 && idx < this.pitchers.length && this.pitchers[idx].id !== this.gameState.currentPitcherId; }
  pitcherValue(p: Pitcher) { return [5, 12, 20, 30][p.grade] + 2 * p.stars; }
  sellPitcher(idx: number) { if (!this.canSellPitcher(idx)) throw new Error(); const [p] = this.pitchers.splice(idx, 1); const v = this.pitcherValue(p); this.money += v; if (this.starterId === p.id) this.starterId = null; return v; }

  // ---------- 경기 ----------

  private beginGame() {
    this.phase = 'prep';
    this.turn = 0;
    this.gameState = newGame();
    this.subsLeft = this.subsMax;
    this.callUses = {};
    for (const c of this.coaches) if (c.call) this.callUses[c.call.kind] = c.call.uses;
    this.mods = emptyMods();
    const team = pickTeamName(this.rng, [this.lastTeam]); this.lastTeam = team;
    this.opp = generateOpponent(this.rng, this.totalGame, this.seasonMult, this.isBoss, team);
    this.lastEval = null;
    this.starterId = null;
    if (this.opp.boss === 'catcherLead') this.gameState.disabledHand = this.rng.pick((Object.keys(HAND_DEFS) as HandKind[]).filter((k) => k !== 'coverComplete'));
  }

  canSetStarter(idx: number) { return this.phase === 'prep' && (idx === -1 || (idx >= 0 && idx < this.pitchers.length)); }
  setStarter(idx: number) { if (!this.canSetStarter(idx)) throw new Error(); this.starterId = idx >= 0 ? this.pitchers[idx].id : null; }

  get canPlayTurn() { return (this.phase === 'prep' || this.phase === 'between') && this.lineupFull; }
  playTurn(): LineupEval {
    if (!this.canPlayTurn) throw new Error('Cannot play turn.');
    if (this.turn === 0) {
      this.gameState.currentPitcherId = this.starterId;
      if (this.starter && this.hasCoach('pitching')) this.gameState.staminaBonus += 1;
    }
    this.turn++;
    const ev = playInnings(this.rng, this.simInput(), this.gameState, 3);
    this.lastEval = ev;
    this.mods = emptyMods();
    if (this.gameState.finished) this.finishGame(); else this.phase = 'between';
    return ev;
  }

  canChangePitcher(idx: number) {
    if (this.phase !== 'between' || idx < 0 || idx >= this.pitchers.length) return false;
    if (this.pitchers[idx].id === this.gameState.currentPitcherId) return false;
    const free = this.pitchers.some((p) => p.passive === 'longRelief' && p.grade >= Grade.Rare);
    return free || (this.subsLeft > 0 && (this.opp.boss !== 'replay' || this.mods.bossOff));
  }
  changePitcher(idx: number) {
    if (!this.canChangePitcher(idx)) throw new Error('Cannot change pitcher.');
    const lr = this.pitchers.find((p) => p.passive === 'longRelief');
    if (!(lr && lr.grade >= Grade.Rare)) this.subsLeft--;
    this.gameState.currentPitcherId = this.pitchers[idx].id;
    this.gameState.pitchedInnings = 0;
    this.gameState.staminaBonus = lr ? passiveValue(lr) : 0;
  }
  canCall(kind: CallKind) { return this.phase === 'between' && (this.callUses[kind] ?? 0) > 0; }
  useCall(kind: CallKind): string {
    if (!this.canCall(kind)) throw new Error('Cannot call.');
    this.callUses[kind]!--;
    switch (kind) {
      case 'stealSign': this.mods.runMult *= 1.15; return '도루 사인: 다음 3이닝 득점 +15%';
      case 'shift': this.mods.allowedMult *= 0.85; return '수비 시프트: 다음 3이닝 실점 −15%';
      case 'moundVisit': this.gameState.staminaBonus += 1; return '마운드 방문: 체력 +1';
      case 'bunt': this.mods.bunt = true; return '번트 작전';
      case 'analyze': this.mods.oppDefDelta += 8; return '상대 분석: 상대 방어 −8';
      case 'timeout': this.mods.bossOff = true; return '타임: 보스 기믹 해제';
      case 'hitAndRun': this.mods.hitAndRun = true; return '히트앤런: 교타·준족 +20%';
      case 'pinchHit': this.money += this.pullCost(false); return '대타 작전: 다음 즉석 뽑기 비용 환급';
    }
  }

  private finishGame() {
    const g = this.gameState;
    if (!g.won) { this.phase = 'runOver'; return; }
    let reward = ECON.win[this.game - 1] + this.interest;
    const sc = this.pitchers.find((p) => p.passive === 'saveCollector'); if (sc && g.us - g.them <= 2) reward += passiveValue(sc);
    this.lastReward = reward; this.money += reward;
    for (const p of this.pitchers) if (p.fatigue > 0) p.fatigue--;
    if (this.starter && !this.noFatigue) this.starter.fatigue = 2;
    this.rollShop();
    this.phase = this.totalGame === TOTAL_GAMES && !this.endless ? 'storyCleared' : 'shop';
  }

  // ---------- 상점 (작게) ----------
  private rollShop() {
    this.shop = {
      pitchers: [this.rollShopPitcher(), this.rollShopPitcher()],
      coach: this.rng.next() < 0.6 ? this.rng.pick(COACHES.filter((c) => !this.coaches.includes(c))) ?? null : null,
      voucher: this.rng.next() < 0.35 ? this.rng.pick(VOUCHERS.filter((v) => !this.vouchers.includes(v.kind))) ?? null : null,
      rerolls: 0,
    };
  }
  private rollShopPitcher() { return makePitcher(this.rng, rollGrade(this.rng, 0, this.totalGame > 9 ? Grade.Magic : Grade.Normal), { used: this.usedNames }); }
  pitcherPrice(p: Pitcher) { return [14, 24, 38, 55][p.grade]; }
  get rerollPrice() { return this.hasCoach('gm') ? ECON.rerollBase : ECON.rerollBase + 2 * (this.shop?.rerolls ?? 0); }
  canBuyPitcher(i: number) { const p = this.shop?.pitchers[i]; return this.inShop && !!p && this.money >= this.pitcherPrice(p) && this.pitchers.length < this.pitcherSlots; }
  buyPitcher(i: number) { if (!this.canBuyPitcher(i)) throw new Error(); const p = this.shop!.pitchers[i]!; this.money -= this.pitcherPrice(p); this.pitchers.push(p); this.shop!.pitchers[i] = null; return p; }
  canBuyCoach() { return this.inShop && !!this.shop?.coach && this.money >= this.shop.coach.cost && this.coaches.length < this.coachSlots; }
  buyCoach() { if (!this.canBuyCoach()) throw new Error(); const c = this.shop!.coach!; this.money -= c.cost; this.coaches.push(c); this.shop!.coach = null; return c; }
  canBuyVoucher() { return this.inShop && !!this.shop?.voucher && this.money >= this.shop.voucher.cost; }
  buyVoucher() { if (!this.canBuyVoucher()) throw new Error(); const v = this.shop!.voucher!; this.money -= v.cost; this.vouchers.push(v.kind); this.shop!.voucher = null; return v; }
  canReroll() { return this.inShop && this.money >= this.rerollPrice; }
  reroll() { if (!this.canReroll()) throw new Error(); const price = this.rerollPrice; const r = (this.shop?.rerolls ?? 0) + 1; this.money -= price; this.rollShop(); this.shop!.rerolls = r; }
  continueEndless() { if (this.phase !== 'storyCleared') throw new Error(); this.endless = true; this.phase = 'shop'; }
  nextGame() {
    if (this.phase !== 'shop') throw new Error('Not in shop.');
    this.shop = null;
    this.game++;
    if (this.game > GAMES_PER_SERIES) { this.game = 1; this.series++; }
    if (this.series > SERIES_COUNT) { this.series = 1; this.seasonNo++; this.seasonMult *= 1.35; }
    this.beginGame();
  }
}

export const batterPower = offenseOf;
export const pitcherPower = defenseOf;
