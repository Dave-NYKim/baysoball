import { Rng } from './rng';
import { Grade, POSITIONS, STYLES, makeBatter, makePitcher, rollGrade, trainCard, offenseOf, defenseOf, type Batter, type Pitcher, type Card, type Style } from './cards';
import { evaluateLineup, HAND_DEFS, type EvalContext, type HandKind, type LineupEval } from './hands';
import { COACHES, VOUCHERS, coachDef, passiveValue, type CoachDef, type CoachKind, type VoucherKind, type VoucherDef, type CallKind } from './staff';
import { generateOpponent, pickTeamName, type Opponent } from './opponent';
import { newGame, playInnings, expectation, emptyMods, type GameState, type TurnMods, type SimInput } from './gamesim';

export type Phase = 'pregame' | 'lineup' | 'between' | 'postgame' | 'shop' | 'runOver' | 'storyCleared';

export const SERIES_COUNT = 8, GAMES_PER_SERIES = 3, TOTAL_GAMES = SERIES_COUNT * GAMES_PER_SERIES;
export const LINEUP_SIZE = 9;
export const BASE_PITCHER_SLOTS = 5, BASE_COACH_SLOTS = 3, BASE_SUBS = 4;
export const START_MONEY = 30;
export const ECON = { win: [25, 35, 60], interestPer: 5, interestMax: 5, packPrice: 8, stylePackPrice: 12, premiumPackPrice: 20, trainBase: 20, releasePrice: 10, rerollBase: 5 };

export interface ShopOffer {
  packs: { kind: 'normal' | 'style' | 'premium'; style?: Style; price: number; cards: Batter[] | null }[]; // cards는 열어본 뒤 채움
  pitchers: (Pitcher | null)[];
  coach: CoachDef | null;
  voucher: VoucherDef | null;
  rerolls: number;
  trainsBought: number;
}

export interface PendingPack { offerIndex: number; cards: Batter[] }

/** 한 런의 전체 상태. */
export class Run {
  readonly rng: Rng;
  phase: Phase = 'pregame';
  seasonNo = 1;
  series = 1;        // 1..8
  game = 1;          // 1..3
  seasonMult = 1;
  money = START_MONEY;
  endless = false;

  deck: Batter[] = [];
  drawPile: Batter[] = [];
  used: Batter[] = [];
  hand: Batter[] = [];
  spare: Batter | null = null;   // 10장 뒤집기 바우처: 버릴 1장 후보
  pitchers: Pitcher[] = [];
  starterId: number | null = null;
  coaches: CoachDef[] = [];
  vouchers: VoucherKind[] = [];

  opp!: Opponent;
  gameState: GameState = newGame();
  subsLeft = 0;
  callUses: Partial<Record<CallKind, number>> = {};
  mods: TurnMods = emptyMods();
  turn = 0;   // 0 = 경기 전, 1~3
  lastReward = 0;
  lastEval: LineupEval | null = null;
  shop: ShopOffer | null = null;
  pendingPack: PendingPack | null = null;
  log: string[] = [];
  private usedNames = new Set<string>();
  private lastTeam = '';

  constructor(seed: number) {
    this.rng = new Rng(seed);
    // 시작 덱: 포지션 8개 × 3 = 24장, 전부 ★, 스타일 골고루
    let k = 0;
    for (let rep = 0; rep < 3; rep++)
      for (const pos of POSITIONS) this.deck.push(makeBatter(this.rng, Grade.Normal, { position: pos, style: STYLES[k++ % STYLES.length], used: this.usedNames }));
    this.pitchers.push(makePitcher(this.rng, Grade.Normal, { role: 'SP', used: this.usedNames }));
    this.pitchers.push(makePitcher(this.rng, Grade.Normal, { role: 'RP', used: this.usedNames }));
    this.beginGame();
  }

  // ---------- 파생 값 ----------

  get totalGame() { return (this.series - 1) * GAMES_PER_SERIES + this.game; }
  get isBoss() { return this.game === GAMES_PER_SERIES; }
  get pitcherSlots() { return BASE_PITCHER_SLOTS + (this.vouchers.includes('sixthPitcher') ? 1 : 0); }
  get coachSlots() { return BASE_COACH_SLOTS + (this.vouchers.includes('fourthCoach') ? 1 : 0); }
  get subsMax() { return BASE_SUBS + (this.hasCoach('bench') ? 1 : 0) + (this.vouchers.includes('extraSub') ? 1 : 0); }
  get flipCount() { return LINEUP_SIZE + (this.vouchers.includes('tenFlip') ? 1 : 0); }
  get starter(): Pitcher | null { return this.pitchers.find((p) => p.id === this.starterId) ?? null; }
  get current(): Pitcher | null { return this.pitchers.find((p) => p.id === this.gameState.currentPitcherId) ?? null; }
  hasCoach(k: CoachKind) { return this.coaches.some((c) => c.kind === k); }
  get noFatigue() { return this.vouchers.includes('noFatigue'); }
  get interest() { return Math.min(ECON.interestMax + (this.hasCoach('gm') ? 3 : 0), Math.floor(this.money / ECON.interestPer)); }
  get seriesName() { return this.series === SERIES_COUNT ? '한국시리즈' : this.series === 7 ? '플레이오프' : `${this.series}차 시리즈`; }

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
    return { lineup: this.hand, pitchers: this.pitchers, current: this.current, starterId: this.starterId, opp: this.opp, evalCtx: this.evalCtx, mods: this.mods, losingBoost: this.hasCoach('mental') ? 0.08 : 0, noFatigue: this.noFatigue };
  }

  /** 미리보기 */
  preview() { return expectation(this.simInput(), this.gameState); }

  // ---------- 경기 흐름 ----------

  private beginGame() {
    this.phase = 'pregame';
    this.turn = 0;
    this.gameState = newGame();
    this.subsLeft = this.subsMax;
    this.callUses = {};
    for (const c of this.coaches) if (c.call) this.callUses[c.call.kind] = c.call.uses;
    this.mods = emptyMods();
    this.hand = []; this.spare = null; this.used = [];
    const team = pickTeamName(this.rng, [this.lastTeam]);
    this.lastTeam = team;
    this.opp = generateOpponent(this.rng, this.totalGame, this.seasonMult, this.isBoss, team);
    this.lastEval = null;
    if (this.opp.boss === 'catcherLead') {
      const pool = (Object.keys(HAND_DEFS) as HandKind[]).filter((k) => k !== 'coverComplete');
      this.gameState.disabledHand = this.rng.pick(pool);
    }
  }

  canStart(idx: number) { return this.phase === 'pregame' && (idx === -1 || (idx >= 0 && idx < this.pitchers.length)); }

  /** 선발 지정 + 뒤집기. idx = -1이면 선발 없이(불펜 데이). */
  startGame(idx: number) {
    if (!this.canStart(idx)) throw new Error('Cannot start.');
    const sp = idx >= 0 ? this.pitchers[idx] : null;
    this.starterId = sp?.id ?? null;
    this.gameState.currentPitcherId = sp?.id ?? null;
    if (sp && this.hasCoach('pitching')) this.gameState.staminaBonus += 1;
    this.drawPile = this.rng.shuffle([...this.deck]);
    this.hand = this.drawPile.splice(0, LINEUP_SIZE);
    this.spare = this.flipCount > LINEUP_SIZE ? this.drawPile.shift() ?? null : null;
    this.phase = 'lineup';
    this.turn = 0;
  }

  /** 10장 뒤집기: 손패 i를 버리고 여분을 넣는다 */
  swapSpare(i: number) {
    if (!this.spare || this.phase !== 'lineup' || i < 0 || i >= this.hand.length) throw new Error('No spare.');
    const out = this.hand[i];
    this.hand[i] = this.spare;
    this.spare = null;
    this.used.push(out);
  }

  reorder(from: number, to: number) {
    if ((this.phase !== 'lineup' && this.phase !== 'between') || from === to) return;
    const [c] = this.hand.splice(from, 1);
    this.hand.splice(to, 0, c);
  }

  get canPlayTurn() { return (this.phase === 'lineup' || this.phase === 'between') && this.hand.length === LINEUP_SIZE; }

  /** 3이닝 진행 */
  playTurn(): LineupEval {
    if (!this.canPlayTurn) throw new Error('Cannot play turn.');
    this.turn++;
    const ev = playInnings(this.rng, this.simInput(), this.gameState, 3);
    this.lastEval = ev;
    this.mods = emptyMods();
    if (this.gameState.finished) this.finishGame();
    else this.phase = 'between';
    return ev;
  }

  private draw(): Batter {
    if (this.drawPile.length === 0) this.drawPile = this.rng.shuffle([...this.used.splice(0)]);
    return this.drawPile.shift()!;
  }

  get canSubstitute() { return this.phase === 'between' && this.subsLeft > 0 && (this.opp.boss !== 'replay' || this.mods.bossOff); }

  /** 대타: 손패 i를 버리고 덱에서 1장 */
  substitute(i: number, free = false): Batter {
    if (this.phase !== 'between' || i < 0 || i >= this.hand.length) throw new Error('Cannot sub.');
    if (!free) { if (this.subsLeft <= 0) throw new Error('No subs.'); if (this.opp.boss === 'replay' && !this.mods.bossOff) throw new Error('Replay boss.'); this.subsLeft--; }
    this.used.push(this.hand[i]);
    const b = this.draw();
    this.hand[i] = b;
    return b;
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
      case 'pinchHit': return '대타 작전: 카드를 고르세요';
    }
  }

  private finishGame() {
    const g = this.gameState;
    if (!g.won) { this.phase = 'runOver'; return; }
    let reward = ECON.win[this.game - 1] + this.interest;
    const sc = this.pitchers.find((p) => p.passive === 'saveCollector');
    if (sc && g.us - g.them <= 2) reward += passiveValue(sc);
    this.lastReward = reward;
    this.money += reward;
    // 피로
    for (const p of this.pitchers) {
      if (p.fatigue > 0) p.fatigue--;
    }
    if (this.starter && !this.noFatigue) this.starter.fatigue = 2;
    this.rollShop();
    this.phase = this.totalGame === TOTAL_GAMES && !this.endless ? 'storyCleared' : 'shop';
  }

  // ---------- 상점 ----------

  private packPrice(base: number) { return Math.max(3, Math.round(base * (this.vouchers.includes('packDiscount') ? 0.6 : 1))); }

  private rollShop() {
    const styleA = this.rng.pick(STYLES);
    this.shop = {
      packs: [
        { kind: 'normal', price: this.packPrice(ECON.packPrice), cards: null },
        { kind: 'style', style: styleA, price: this.packPrice(ECON.stylePackPrice), cards: null },
        { kind: 'premium', price: this.packPrice(ECON.premiumPackPrice), cards: null },
      ],
      pitchers: [this.rollShopPitcher(), this.rollShopPitcher()],
      coach: this.rng.next() < 0.7 ? this.rng.pick(COACHES.filter((c) => !this.coaches.includes(c))) ?? null : null,
      voucher: this.rng.next() < 0.35 ? this.rng.pick(VOUCHERS.filter((v) => !this.vouchers.includes(v.kind))) ?? null : null,
      rerolls: 0,
      trainsBought: 0,
    };
  }
  private rollShopPitcher(): Pitcher { return makePitcher(this.rng, rollGrade(this.rng, 0, this.totalGame > 12 ? Grade.Magic : Grade.Normal), { used: this.usedNames }); }
  pitcherPrice(p: Pitcher) { return [15, 25, 40, 60][p.grade]; }
  get trainPrice() { return ECON.trainBase + 10 * (this.shop?.trainsBought ?? 0) + 5 * Math.floor((this.totalGame - 1) / 3); }
  get rerollPrice() { return this.hasCoach('gm') ? ECON.rerollBase : ECON.rerollBase + 2 * (this.shop?.rerolls ?? 0); }
  get inShop() { return this.phase === 'shop' || this.phase === 'storyCleared'; }

  canOpenPack(i: number) { return this.inShop && !!this.shop && !this.pendingPack && i >= 0 && i < this.shop.packs.length && this.shop.packs[i].cards === null && this.money >= this.shop.packs[i].price; }
  /** 팩 열기: 3장(스카우트 있으면 4장) 보여주고 1장 고르게 */
  openPack(i: number): Batter[] {
    if (!this.canOpenPack(i)) throw new Error('Cannot open pack.');
    const pack = this.shop!.packs[i];
    this.money -= pack.price;
    const n = 3 + (this.hasCoach('scout') ? 1 : 0);
    const cards: Batter[] = [];
    for (let k = 0; k < n; k++) {
      const g = rollGrade(this.rng, 0, pack.kind === 'premium' ? Grade.Magic : Grade.Normal);
      cards.push(makeBatter(this.rng, g, { style: pack.kind === 'style' ? pack.style : undefined, used: this.usedNames }));
    }
    pack.cards = cards;
    this.pendingPack = { offerIndex: i, cards };
    return cards;
  }
  pickFromPack(k: number): Batter {
    if (!this.pendingPack || k < 0 || k >= this.pendingPack.cards.length) throw new Error('No pack.');
    const b = this.pendingPack.cards[k];
    this.deck.push(b);
    this.pendingPack = null;
    return b;
  }
  skipPack() { this.pendingPack = null; }

  canBuyPitcher(i: number) { const p = this.shop?.pitchers[i]; return this.inShop && !!p && this.money >= this.pitcherPrice(p) && this.pitchers.length < this.pitcherSlots; }
  buyPitcher(i: number): Pitcher {
    if (!this.canBuyPitcher(i)) throw new Error('Cannot buy pitcher.');
    const p = this.shop!.pitchers[i]!;
    this.money -= this.pitcherPrice(p);
    this.pitchers.push(p);
    this.shop!.pitchers[i] = null;
    return p;
  }
  canSellPitcher(idx: number) { return (this.inShop || this.phase === 'pregame') && idx >= 0 && idx < this.pitchers.length; }
  sellPitcher(idx: number): number {
    if (!this.canSellPitcher(idx)) throw new Error('Cannot sell.');
    const [p] = this.pitchers.splice(idx, 1);
    const v = Math.floor(this.pitcherPrice(p) / 2);
    this.money += v;
    if (this.starterId === p.id) this.starterId = null;
    return v;
  }

  canBuyCoach() { return this.inShop && !!this.shop?.coach && this.money >= this.shop.coach.cost && this.coaches.length < this.coachSlots; }
  buyCoach(): CoachDef { if (!this.canBuyCoach()) throw new Error('Cannot buy coach.'); const c = this.shop!.coach!; this.money -= c.cost; this.coaches.push(c); this.shop!.coach = null; return c; }
  canFireCoach(idx: number) { return (this.inShop || this.phase === 'pregame') && idx >= 0 && idx < this.coaches.length; }
  fireCoach(idx: number): number { if (!this.canFireCoach(idx)) throw new Error(); const [c] = this.coaches.splice(idx, 1); const v = Math.floor(c.cost / 2); this.money += v; return v; }

  canBuyVoucher() { return this.inShop && !!this.shop?.voucher && this.money >= this.shop.voucher.cost; }
  buyVoucher(): VoucherDef { if (!this.canBuyVoucher()) throw new Error('Cannot buy voucher.'); const v = this.shop!.voucher!; this.money -= v.cost; this.vouchers.push(v.kind); this.shop!.voucher = null; return v; }

  canTrain(card: Card) { return this.inShop && this.money >= this.trainPrice && card.grade < Grade.Unique; }
  train(card: Card): Card {
    if (!this.canTrain(card)) throw new Error('Cannot train.');
    this.money -= this.trainPrice;
    this.shop!.trainsBought++;
    const n = trainCard(this.rng, card);
    if (card.kind === 'batter') { const i = this.deck.indexOf(card); if (i >= 0) this.deck[i] = n as Batter; }
    else { const i = this.pitchers.indexOf(card); if (i >= 0) { this.pitchers[i] = n as Pitcher; if (this.starterId === card.id) this.starterId = n.id; } }
    return n;
  }

  canRelease(b: Batter) { return this.inShop && this.money >= ECON.releasePrice && this.deck.length > LINEUP_SIZE && this.deck.includes(b); }
  release(b: Batter) { if (!this.canRelease(b)) throw new Error('Cannot release.'); this.money -= ECON.releasePrice; this.deck.splice(this.deck.indexOf(b), 1); }

  canReroll() { return this.inShop && !this.pendingPack && this.money >= this.rerollPrice; }
  reroll() { if (!this.canReroll()) throw new Error('Cannot reroll.'); const price = this.rerollPrice; const r = (this.shop?.rerolls ?? 0) + 1; const t = this.shop?.trainsBought ?? 0; this.money -= price; this.rollShop(); this.shop!.rerolls = r; this.shop!.trainsBought = t; }

  continueEndless() { if (this.phase !== 'storyCleared') throw new Error(); this.endless = true; this.phase = 'shop'; }

  nextGame() {
    if (this.phase !== 'shop') throw new Error('Not in shop.');
    this.pendingPack = null;
    this.shop = null;
    this.game++;
    if (this.game > GAMES_PER_SERIES) { this.game = 1; this.series++; }
    if (this.series > SERIES_COUNT) { this.series = 1; this.seasonNo++; this.seasonMult *= 1.35; }
    this.beginGame();
  }
}

export const batterPower = offenseOf;
export const pitcherPower = defenseOf;
