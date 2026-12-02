import { Application, Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Run, LINEUP_SIZE, DH_SLOT, BENCH_START, BENCH_SIZE, TOTAL_SLOTS, SHOP_TACTICS, type PairAction, type PullRoll } from '../core/run';
import { Grade, POSITIONS, POSITION_NAME, STYLES, STYLE_NAME, RARITY_NAME, describeBatter, salaryOf } from '../core/cards';
import { HAND_DEFS, type HandKind } from '../core/hands';
import { PASSIVES } from '../core/passives';
import { tacticDef } from '../core/tactics';
import { BOSS_NAME, BOSS_DESC } from '../core/opponent';
import { botPlaySeries, botShop } from '../core/botsim';
import type { GameLog } from '../core/gamesim';
import { BatterCard, TacticCard, CARD_W, CARD_H, PCARD_W, PCARD_H, gradeColor, gradeTextColor, STYLE_COLOR } from './cards';
import { Flap, type FlapValue } from './flap';
import { Button, Tween, text, panel, COLORS } from './widgets';
import { Fx, Synth } from './fx';

export const DESIGN_W = 1280, DESIGN_H = 720;
const NL = String.fromCharCode(10);
const FX = 16, FY = 250;
const FIELD_K = 0.8;
const FIELD_POS: Record<string, [number, number]> = { CF: [340, 60], LF: [140, 78], RF: [540, 78], SS: [255, 168], '2B': [425, 168], '3B': [140, 240], '1B': [540, 240], C: [340, 330], DH: [60, 350] };
const BENCH_X = 720, BENCH_Y = 262, BENCH_K = 0.72;
const RELEASE_ZONE = { x: 470, y: 668, w: 510, h: 44 };

/** 보유 작전카드 한 칸: 카드 + (올리면/탭하면 나오는) 판매 버튼 + 드래그로 순서 바꾸기 */
class TacticSlot extends Container {
  readonly card: TacticCard; private sell: Button; private hl = new Graphics();
  homeX = 0; homeY = 0; dragging = false; private armed = false; private sellable = false;
  constructor(public index: number, onSell: (i: number) => void, onDown: (s: TacticSlot, e: FederatedPointerEvent) => void) {
    super();
    this.card = new TacticCard(); this.card.index = index;
    this.sell = new Button(PCARD_W - 16, 24, '', COLORS.red, 12, () => onSell(this.index)); this.sell.position.set(8, PCARD_H - 30); this.sell.visible = false;
    this.sell.on('pointerdown', (e) => e.stopPropagation()); this.sell.on('pointertap', (e) => e.stopPropagation());
    this.addChild(this.hl, this.card, this.sell);
    this.eventMode = 'static'; this.cursor = 'pointer';
    this.on('pointerover', () => { if (this.sellable) this.showSell(true); });
    this.on('pointerout', () => { if (!this.armed) this.showSell(false); });
    this.on('pointertap', () => { if (this.dragging || !this.sellable) return; this.armed = !this.armed; this.showSell(this.armed); });
    this.on('pointerdown', (e) => onDown(this, e));
  }
  setHome(x: number, y: number) { this.homeX = x; this.homeY = y; this.position.set(x, y); }
  setSellable(v: boolean, price: number) { this.sellable = v; this.sell.label = `판매  +${price}`; if (!v) { this.armed = false; this.showSell(false); } }
  showSell(v: boolean) { this.sell.visible = v; }
  reset() { this.armed = false; this.showSell(false); this.setHighlight(false); }
  setHighlight(v: boolean) { this.hl.clear(); if (v) this.hl.roundRect(-4, -4, PCARD_W + 8, PCARD_H + 8, 8).stroke({ width: 3, color: COLORS.gold }); }
}

export class GameUI {
  readonly root = new Container();
  private tween: Tween;
  private r!: Run;
  private busy = false;
  private cards: BatterCard[] = [];
  private tacticRow: TacticSlot[] = []; private shopOwned: TacticSlot[] = [];
  private tacticDrag: { slot: TacticSlot; group: TacticSlot[]; offX: number; offY: number; startX: number; startY: number; moved: boolean } | null = null;
  private drag: { card: BatterCard; offX: number; offY: number; startX: number; startY: number; moved: boolean; targets: Map<number, PairAction> } | null = null;

  private seriesText!: Text; private oppText!: Text; private expectText!: Text; private salaryText!: Text; private moneyText!: Text; private pullInfo!: Text;
  private scoreText!: Text; private handsText!: Text; private logText!: Text;
  private pullBtn!: Button; private pullFiveBtn!: Button; private mainBtn!: Button; private handsBtn!: Button; private orderBtn!: Button;
  private releaseZone!: Container; private releaseZoneBg!: Graphics; private releaseZoneText!: Text;
  private ritual!: Container; private ritualTitle!: Text; private ritualSub!: Text; private ritualVerdict!: Text; private ritualSkip!: Button; private boardBg!: Graphics;
  private rows: { flaps: Flap[]; card: BatterCard; bonus: Text; root: Container }[] = [];
  private fx!: Fx; private synth = new Synth(); private skipRequested = false;
  private readonly BOARD = { x: 190, y: 120, w: 900 };
  private result!: Container; private resultTitle!: Text; private resultBody!: Text; private resultBtn!: Button; private seriesBoard!: Text;
  private shop!: Container; private shopMoney!: Text; private shopTacticCards: TacticCard[] = []; private shopTacticBtns: Button[] = []; private rerollBtn!: Button; private nextBtn!: Button; private shopLog!: Text;
  private orderView!: Container; private orderCards: BatterCard[] = []; private orderHands!: Text; private orderDrag: { card: BatterCard; from: number; offX: number; startX: number; moved: boolean } | null = null;
  private handsView!: Container; private handsViewText!: Text;
  private static readonly ORDER_X0 = 110; private static readonly ORDER_GAP = 14; private static readonly ORDER_Y = 330;

  constructor(private app: Application, private seed = 0) { this.tween = new Tween(app); this.build(); this.newRun(); }
  get run() { return this.r; }

  newRun() {
    this.r = new Run(this.seed || (Date.now() & 0x7fffffff));
    for (const o of [this.result, this.shop, this.ritual, this.handsView, this.orderView]) o.visible = false;
    this.log('뽑기로 선수를 모으고, 같은 포지션끼리 먹여 키우고, 시리즈를 시작하세요.');
    this.refresh();
  }
  private log(s: string) { this.logText.text = s; }

  // ---------- 뽑기: 전광판 플랩 ----------
  private static POS_VALUES: FlapValue[] = POSITIONS.map((p) => ({ label: POSITION_NAME[p], color: 0x2b3a44 }));
  private static STYLE_VALUES: FlapValue[] = STYLES.map((st) => ({ label: STYLE_NAME[st], color: STYLE_COLOR[st] }));
  private static GRADE_VALUES: FlapValue[] = [0, 1, 2, 3].map((g) => ({ label: RARITY_NAME[g], color: gradeColor(g as Grade), textColor: gradeTextColor(g as Grade) }));

  private async onPull(count: number) {
    const r = this.r;
    if (this.busy || !r.canPull(count)) return;
    const list = r.rollPulls(count);
    this.busy = true; this.skipRequested = false; this.refresh();
    await this.boardShow(list);
    r.commitPulls(list);
    this.refresh();
    await this.flyToSlots(list);
    this.ritual.visible = false; this.busy = false;
    const best = [...list].sort((a, b) => b.card.grade - a.card.grade)[0];
    const lost = list.filter((t) => t.slot < 0).length;
    this.log((best.card.grade === Grade.Unique ? '유니크!  ' : '') + (list.length === 1 ? describeBatter(best.card) + `  [${PASSIVES[best.card.passive].name}]` : `${list.length}명 영입`) + (lost ? `  (자리가 없어 ${lost}명 놓침)` : ''));
    this.refresh();
  }
  private wait(ms: number) { return this.skipRequested ? Promise.resolve() : this.tween.wait(ms); }

  private async spinFlap(f: Flap, values: FlapValue[], target: number, totalMs: number, nearMiss: 'none' | 'overshoot' | 'hesitate') {
    if (this.skipRequested) { f.show(target); f.resetSquash(); return; }
    const n = values.length;
    const steps = Math.max(7, Math.round(totalMs / 60));
    const seq: number[] = [];
    for (let k = steps; k >= 1; k--) seq.push(((target - k) % n + n) % n);
    seq.push(target);
    if (nearMiss === 'overshoot' && target + 1 < n) seq.push(target + 1, target);
    if (nearMiss === 'hesitate' && target - 1 >= 0) { seq.pop(); seq.push(target - 1, target - 1, target); }
    for (let i = 0; i < seq.length; i++) {
      const remain = seq.length - i;
      const dur = remain > 6 ? 45 : remain > 3 ? 90 : remain > 1 ? 170 : 240;
      const isDwell = nearMiss === 'hesitate' && i === seq.length - 2;
      const t0 = performance.now();
      while (true) { const k = Math.min(1, (performance.now() - t0) / Math.min(dur, 160)); f.setSquash(k); if (k >= 0.5 && f.valueIndex !== seq[i]) { f.show(seq[i]); this.synth.tick(0.15 + 0.6 * (i / seq.length)); } if (k >= 1) break; await this.tween.wait(16); }
      f.resetSquash();
      await this.tween.wait(Math.max(0, dur - 160) + (isDwell ? 300 : 0));
      if (this.skipRequested) { f.show(target); break; }
    }
    f.show(target); f.resetSquash();
  }

  private async boardShow(list: PullRoll[]) {
    const n = list.length;
    this.ritual.visible = true;
    this.ritualTitle.text = `스카우팅 보드  타자 ${n}명`;
    this.ritualSub.text = '포지션 → 스타일 → 등급 순으로 멈춥니다' + (n > 1 ? '   ·   유격+2루 레어↑ = 키스톤 콤비 별+1, 같은 포지션 3명 = 경쟁 별+1' : '');
    this.ritualVerdict.text = ''; this.ritualSkip.visible = true;
    const rowH = n === 1 ? 110 : 74; const B = this.BOARD; const boardH = 70 + n * rowH + 20;
    this.boardBg.clear().roundRect(B.x, B.y, B.w, boardH, 12).fill({ color: 0x0b1f17, alpha: 0.97 }).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 });
    for (let i = 0; i < 40; i++) { const x = B.x + 16 + i * ((B.w - 32) / 39); this.boardBg.circle(x, B.y + 8, 2.5).fill({ color: 0xf5c542, alpha: 0.6 }); this.boardBg.circle(x, B.y + boardH - 8, 2.5).fill({ color: 0xf5c542, alpha: 0.6 }); }
    const flapW = n === 1 ? 200 : 170, flapH = n === 1 ? 72 : 50, gap = 16;
    this.rows.forEach((row, i) => {
      row.root.visible = i < n; if (i >= n) return;
      const y = B.y + 64 + i * rowH;
      for (const f of row.flaps) f.destroy(); row.flaps = [];
      const x0 = B.x + 40;
      [GameUI.POS_VALUES, GameUI.STYLE_VALUES, GameUI.GRADE_VALUES].forEach((vals, k) => { const f = new Flap(flapW, flapH, vals, n === 1 ? 26 : 18); f.position.set(x0 + k * (flapW + gap), y); f.blank(); row.root.addChild(f); row.flaps.push(f); });
      row.card.visible = false; row.bonus.text = ''; row.bonus.position.set(x0 + 3 * (flapW + gap) + 10, y + flapH / 2);
    });
    this.synth.flip(); await this.wait(220);
    const tasks = list.map((roll, i) => (async () => {
      const c = roll.card;
      const t1 = POSITIONS.indexOf(c.position), t2 = STYLES.indexOf(c.style), t3 = c.grade;
      const nm: 'none' | 'overshoot' | 'hesitate' = c.grade === Grade.Unique ? 'hesitate' : c.grade === Grade.Rare && Math.random() < 0.35 ? 'overshoot' : 'none';
      await this.wait(i * 60);
      const base = n > 1 ? 480 : 560;
      await Promise.all([
        this.spinFlap(this.rows[i].flaps[0], GameUI.POS_VALUES, t1, base, 'none').then(() => this.synth.thud()),
        this.spinFlap(this.rows[i].flaps[1], GameUI.STYLE_VALUES, t2, base + 300, 'none').then(() => this.synth.thud()),
        this.spinFlap(this.rows[i].flaps[2], GameUI.GRADE_VALUES, t3, base + 650, nm),
      ]);
      const f = this.rows[i].flaps[2]; const gx = f.x + f.w / 2, gy = f.y + f.h / 2;
      if (c.grade === Grade.Unique) { this.fx.burst(gx, gy, 0xd9a520, 36, 8); this.fx.flash(0.75, 0xfff1c2); this.fx.shake(14, 500); this.synth.fanfare(); }
      else if (c.grade === Grade.Rare) { this.fx.burst(gx, gy, 0xf2d44a, 18, 5); this.fx.shake(5, 220); this.synth.fence(); }
      else if (c.grade === Grade.Magic) { this.fx.burst(gx, gy, 0x4a7bff, 8, 4); this.synth.crack(); } else this.synth.dud();
    })());
    await Promise.all(tasks); this.skipRequested = false;
    list.forEach((roll, i) => { const row = this.rows[i]; row.bonus.text = roll.bonus === 'keystone' ? '키스톤 콤비!  별 +1' : roll.bonus === 'competition' ? '포지션 경쟁 승자  별 +1' : roll.pity ? '천장' : ''; row.bonus.style.fill = roll.bonus ? COLORS.gold : COLORS.dim; });
    const top = Math.max(...list.map((t) => t.card.grade));
    this.ritualVerdict.text = n === 1 ? (list[0].card.grade === Grade.Unique ? '유니크!!' : RARITY_NAME[list[0].card.grade]) : list.map((t) => RARITY_NAME[t.card.grade]).join(' · ');
    this.ritualVerdict.style.fill = gradeColor(top as Grade);
    if (list.some((t) => t.bonus)) { this.synth.fence(); this.fx.flash(0.3, 0xfff1c2); }
    await this.tween.wait(top >= Grade.Rare ? 320 : 180);
    list.forEach((roll, i) => { const row = this.rows[i]; const f = row.flaps[2]; row.card.visible = true; row.card.bind(roll.card); row.card.position.set(f.x + f.w + 40 + (n === 1 ? 70 : 60), f.y + f.h / 2); row.card.scale.set(0, n === 1 ? 0.95 : 0.55); });
    this.synth.flip();
    await Promise.all(list.map(async (_, i) => { const c = this.rows[i].card; const sy = c.scale.y; await this.tween.wait(i * 40); const t0 = performance.now(); while (true) { const k = Math.min(1, (performance.now() - t0) / 170); c.scale.set(sy * (1 - Math.pow(1 - k, 2)), sy); if (k >= 1) break; await this.tween.wait(16); } }));
    await this.tween.wait(top >= Grade.Rare ? 600 : 350);
    this.ritualSkip.visible = false;
  }

  private async flyToSlots(list: PullRoll[]) {
    await Promise.all(list.map(async (t, i) => {
      const src = this.rows[i].card;
      let dstX: number, dstY: number, dstScale: number, dstCard: BatterCard | null = null;
      if (t.slot >= 0) { const c = this.cards[t.slot]; dstX = c.homeX; dstY = c.homeY; dstScale = c.baseScale; dstCard = c; } else { dstX = src.x; dstY = -100; dstScale = 0.5; }
      if (dstCard) dstCard.visible = false;
      const sx = src.x, sy = src.y, ss = src.scale.x;
      await this.tween.wait(i * 40);
      const t0 = performance.now(), dur = 280;
      while (true) { const k = Math.min(1, (performance.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3); src.position.set(sx + (dstX - sx) * e, sy + (dstY - sy) * e - Math.sin(Math.PI * e) * 60); src.scale.set(ss + (dstScale - ss) * e); if (k >= 1) break; await this.tween.wait(16); }
      src.visible = false;
      if (dstCard) { dstCard.visible = true; void this.tween.punch(dstCard, 0.25, 200, dstCard.baseScale); this.synth.thud(); }
    }));
  }

  // ---------- 작전카드: 판매 / 순서 바꾸기 ----------
  private onSellTactic(i: number) {
    const r = this.r;
    if (this.busy || !r.canSellTactic(i)) return;
    const name = tacticDef(r.tactics[i]).name; const v = r.sellTactic(i);
    this.log(`${name} 판매  +${v}`); if (this.shop.visible) this.shopLog.text = `${name} 판매  +${v}`;
    this.synth.flip(); this.refresh(); if (this.shop.visible) this.refreshShop();
  }
  private onTacticDown(slot: TacticSlot, group: TacticSlot[], e: FederatedPointerEvent) {
    const r = this.r;
    if (this.busy || this.tacticDrag || !r.tactics[slot.index] || !(r.phase === 'prep' || r.inShop)) return;
    const l = slot.parent!.toLocal(e.global);
    this.tacticDrag = { slot, group, offX: l.x - slot.x, offY: l.y - slot.y, startX: l.x, startY: l.y, moved: false };
  }
  private tacticTargetAt(d: NonNullable<typeof this.tacticDrag>, x: number): TacticSlot | null {
    let best: TacticSlot | null = null, bd = PCARD_W * 0.75;
    for (const s of d.group) { if (s === d.slot || !this.r.tactics[s.index]) continue; const dx = Math.abs(x - s.homeX); if (dx < bd) { bd = dx; best = s; } }
    return best;
  }
  private onTacticMove(e: FederatedPointerEvent) {
    const d = this.tacticDrag; if (!d) return;
    const l = d.slot.parent!.toLocal(e.global);
    if (!d.moved) { if (Math.hypot(l.x - d.startX, l.y - d.startY) < 6) return; d.moved = true; d.slot.dragging = true; d.slot.showSell(false); d.slot.parent!.addChild(d.slot); }
    d.slot.position.set(l.x - d.offX, l.y - d.offY);
    const t = this.tacticTargetAt(d, l.x - d.offX);
    for (const s of d.group) s.setHighlight(s === t);
  }
  private onTacticUp(e: FederatedPointerEvent) {
    const d = this.tacticDrag; if (!d) return;
    this.tacticDrag = null; if (!d.moved) return;
    const l = d.slot.parent!.toLocal(e.global);
    const t = this.tacticTargetAt(d, l.x - d.offX);
    d.slot.position.set(d.slot.homeX, d.slot.homeY); for (const s of d.group) s.setHighlight(false);
    setTimeout(() => { d.slot.dragging = false; }, 0);
    if (t && this.r.canSwapTactics(d.slot.index, t.index)) { this.r.swapTactics(d.slot.index, t.index); this.synth.flip(); }
    this.refresh(); if (this.shop.visible) this.refreshShop();
  }
  private bindTacticSlots(group: TacticSlot[]) {
    const r = this.r;
    group.forEach((s, i) => { const k = r.tactics[i]; s.visible = i < r.tacticSlots; if (!k) s.card.bindEmpty('빈 자리'); else s.card.bind(tacticDef(k)); s.setSellable(!!k && r.canSellTactic(i) && !this.busy, k ? Math.floor(tacticDef(k).price / 2) : 0); });
  }

  // ---------- 시리즈 ----------
  private async onPlaySeries() {
    const r = this.r;
    if (this.busy || !r.canPlaySeries) return;
    this.busy = true; this.refresh();
    const logs = r.playSeries();
    await this.showSeries(logs);
    this.busy = false; this.showResult(); this.refresh();
  }
  private async showSeries(logs: GameLog[]) {
    this.result.visible = true;
    this.resultTitle.text = `${this.r.seriesName}  vs ${this.r.opp.teamName}`; this.resultTitle.style.fill = COLORS.gold;
    this.resultBody.text = ''; this.resultBtn.visible = false; this.seriesBoard.text = '';
    let board = ''; let wins = 0, losses = 0;
    for (const [gi, log] of logs.entries()) {
      board += `${gi + 1}차전\n`;
      let us = '우리  ', them = '상대  ';
      for (const inn of log.game.innings) { us += String(inn.us).padStart(2) + ' '; them += String(inn.them).padStart(2) + ' '; this.seriesBoard.text = board + us + NL + them + NL; if (inn.us >= 3) this.synth.crack(); await this.tween.wait(inn.inning > 9 ? 220 : 120); }
      const notes = log.game.innings.filter((i) => i.note).map((i) => `${i.inning}회 ${i.note}`).join(', ');
      board += `${us} | ${log.game.us}  ${log.won ? '승' : '패'}\n${them} | ${log.game.them}${notes ? '   ' + notes : ''}\n\n`;
      this.seriesBoard.text = board;
      if (log.won) { wins++; this.synth.fence(); } else { losses++; this.synth.dud(); }
      await this.tween.wait(450);
    }
    this.seriesBoard.text = board + (wins >= 2 ? `시리즈 ${wins}승 ${losses}패  승리!` : `시리즈 ${wins}승 ${losses}패  패배`);
  }
  private renderScore() {
    const logs = this.r.lastSeries;
    this.scoreText.text = logs.length ? logs.map((l, i) => `${i + 1}차전  ${l.won ? '승' : '패'}  ${l.game.us}:${l.game.them}`).join('    ') : '아직 경기 전.  뽑고, 먹이고, 타순을 짠 뒤 시리즈를 시작하세요.';
  }
  private showResult() {
    const r = this.r;
    this.result.visible = true; this.resultBtn.visible = true;
    if (r.phase === 'runOver') { this.resultTitle.text = '시리즈 패배 — 시즌 종료'; this.resultTitle.style.fill = COLORS.lightRed; this.resultBody.text = `${r.seriesName}에서 탈락.`; this.resultBtn.label = '다시 시작'; this.resultBtn.setHandler(() => this.newRun()); }
    else if (r.phase === 'storyCleared') { this.resultTitle.text = '한국시리즈 우승!'; this.resultBody.text = `8시리즈 전부 통과.  보상 +${r.lastReward}\n무한 모드: 상대가 시즌마다 1.35배.`; this.resultBtn.label = '무한 모드 계속'; this.resultBtn.setHandler(() => { r.continueEndless(); this.result.visible = false; this.showShop(); }); }
    else { this.resultTitle.text = '시리즈 승리'; this.resultTitle.style.fill = COLORS.lightGreen; this.resultBody.text = `보상 +${r.lastReward} (이자 ${r.interest} 포함)   예산 ${r.money}` + (r.has('dynasty') ? `\n왕조의 감독: 라인업 전원 게이지 +25%` + (r.lastDynastyStars ? `  → 별 +${r.lastDynastyStars}` : '') : ''); this.resultBtn.label = '작전 회의로'; this.resultBtn.setHandler(() => { this.result.visible = false; this.showShop(); }); }
  }

  // ---------- 작전 회의 (상점) ----------
  private showShop() { this.shop.visible = true; this.shopLog.text = ''; for (const sl of this.tacticRow) sl.reset(); this.refreshShop(); this.refresh(); }
  private refreshShop() {
    const r = this.r, s = r.shop; if (!s) return;
    this.shopMoney.text = `예산 ${r.money}   작전카드 ${r.tactics.length}/${r.tacticSlots}   연봉 ${r.salaryUsed}/${r.salaryCap}   이자 +${r.interest}/시리즈`;
    s.tactics.forEach((t, i) => { const c = this.shopTacticCards[i], btn = this.shopTacticBtns[i]; if (!t) { c.bindEmpty('구매 완료'); btn.enabled = false; btn.label = '-'; return; } c.bind(t); btn.label = `구매  ${t.price}`; btn.enabled = r.canBuyTactic(i); });
    this.rerollBtn.label = `리롤  ${r.rerollPrice}`; this.rerollBtn.enabled = r.canReroll();
    this.bindTacticSlots(this.shopOwned);
  }
  private onBuyTactic(i: number) { const r = this.r; if (!r.canBuyTactic(i)) { this.shopLog.text = r.tactics.length >= r.tacticSlots ? '작전카드가 꽉 찼습니다. 보유 카드 위에 올려 판매하세요.' : '예산 부족'; return; } const t = r.buyTactic(i); this.shopLog.text = `작전카드 영입: ${t.name}`; this.synth.fence(); this.refreshShop(); this.refresh(); }
  private onReroll() { if (!this.r.canReroll()) return; this.r.reroll(); this.synth.flip(); this.refreshShop(); }
  private onNextSeries() { if (!this.r.shop) return; this.shop.visible = false; for (const sl of this.shopOwned) sl.reset(); this.r.nextSeries(); this.log(`${this.r.seriesName}.  뽑고, 먹이고, 타순을 짜세요.` + (this.r.isBoss ? `  보스: ${BOSS_NAME[this.r.opp.boss]}` : '')); this.refresh(); }

  // ---------- 드래그: 합성/먹이기/교체/방출 ----------
  private onDragStart(c: Container, e: FederatedPointerEvent) {
    const r = this.r;
    if (this.busy || this.drag || r.phase !== 'prep' || this.orderView.visible) return;
    const card = c as BatterCard; const l = this.root.toLocal(e.global);
    this.drag = { card, offX: l.x - card.x, offY: l.y - card.y, startX: l.x, startY: l.y, moved: false, targets: new Map() };
  }
  private onDragMove(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) {
      if (Math.hypot(l.x - d.startX, l.y - d.startY) < 6) return;
      d.moved = true;
      for (let t = 0; t < TOTAL_SLOTS; t++) { if (t === d.card.index) continue; const k = this.r.classify(t, d.card.index); if (k !== 'invalid') d.targets.set(t, k); }
      for (const c of this.cards) {
        const k = d.targets.get(c.index);
        c.setRing(k === 'merge' ? COLORS.pink : k === 'feed' ? 0xe07b1f : k === 'swap' ? COLORS.gold : null);
        c.alpha = k || c === d.card ? 1 : 0.45;
        if (k === 'merge') c.setOrderLabel('합성 (별 +' + Math.min(1 + (this.r.slots[d.card.index]?.stars ?? 0), 5) + ')');
        else if (k === 'feed') c.setOrderLabel(`먹이기 +${Math.round(this.r.feedPreview(c.index, d.card.index) * 100)}%`);
        else if (k === 'swap') c.setOrderLabel('교체');
      }
      d.card.alpha = 1;
      this.root.addChild(d.card); this.root.addChild(this.releaseZone); this.root.addChild(this.ritual, this.result, this.shop, this.orderView, this.handsView);
      this.releaseZoneText.text = `여기에 놓으면 방출  (+${this.r.releaseValue(this.r.slots[d.card.index]!)})`;
      this.releaseZone.visible = true;
    }
    d.card.position.set(l.x - d.offX, l.y - d.offY);
    const over = this.inZone(l.x, l.y);
    this.releaseZoneBg.clear().roundRect(0, 0, RELEASE_ZONE.w, RELEASE_ZONE.h, 8).fill({ color: COLORS.red, alpha: over ? 0.85 : 0.35 }).stroke({ width: 2, color: 0xffffff, alpha: over ? 0.9 : 0.4 });
  }
  private inZone(x: number, y: number) { return x >= RELEASE_ZONE.x && x <= RELEASE_ZONE.x + RELEASE_ZONE.w && y >= RELEASE_ZONE.y && y <= RELEASE_ZONE.y + RELEASE_ZONE.h; }
  private onDragEnd(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    this.drag = null; if (!d.moved) return;
    const l = this.root.toLocal(e.global);
    d.card.goHome(); for (const c of this.cards) { c.setRing(null); c.alpha = 1; } this.releaseZone.visible = false;
    if (this.inZone(l.x, l.y) && this.r.canRelease(d.card.index)) { const b = this.r.slots[d.card.index]!; const v = this.r.release(d.card.index); this.log(`${describeBatter(b)} 방출  +${v}`); this.refresh(); return; }
    let target: BatterCard | null = null;
    for (const c of this.cards) { if (!d.targets.has(c.index)) continue; const hw = (CARD_W * c.baseScale) / 2 + 4, hh = (CARD_H * c.baseScale) / 2 + 4; if (Math.abs(l.x - c.homeX) <= hw && Math.abs(l.y - c.homeY) <= hh) { target = c; break; } }
    if (target) {
      const kind = d.targets.get(target.index)!, src = d.card.index, dst = target.index;
      if (kind === 'merge' || kind === 'feed') {
        const res = this.r.feed(dst, src);
        const b = res.card;
        this.log((kind === 'merge' ? '합성!  ' : '먹이기!  ') + describeBatter(b) + (res.stars > 0 ? `  별 +${res.stars}` : `  게이지 ${Math.round(b.gauge * 100)}%`) + (b.stars === 3 && b.style2 && res.stars > 0 ? `  (${STYLE_NAME[b.style2]} 개방)` : '') + (b.stars >= 5 && b.style3 && res.stars > 0 ? `  풀스타! (${STYLE_NAME[b.style3]} 개방)` : ''));
        void this.tween.punch(target, res.stars > 0 ? 0.3 : 0.15, 220, target.baseScale);
        if (res.stars > 0) { this.synth.fence(); this.fx.burst(target.x, target.y, 0xf5c542, 16, 5); } else this.synth.flip();
      } else if (kind === 'swap') { this.r.swap(dst, src); this.log('교체했습니다.'); }
    }
    this.refresh();
  }

  // ---------- 타순 변경 (맞바꾸기) ----------
  private orderX(i: number) { return GameUI.ORDER_X0 + CARD_W / 2 + i * (CARD_W + GameUI.ORDER_GAP); }
  private openOrderView() { if (this.busy || this.r.phase !== 'prep' || !this.r.lineupFull) { if (!this.r.lineupFull) this.log('라인업 9자리를 먼저 채우세요.'); return; } this.orderView.visible = true; this.refreshOrderView(); }
  private refreshOrderView() {
    const r = this.r;
    r.order.forEach((slot, i) => { const c = this.orderCards[i]; const b = r.slots[slot]; c.visible = !!b; if (!b) return; c.index = i; c.bind(b); c.setOrder(i + 1); c.setHome(this.orderX(i), GameUI.ORDER_Y); c.setRing(null); });
    const pv = r.preview(); const ev = pv.ev;
    const hands = ev.hands.map((h) => `${h.name}${h.level > 1 ? ` Lv${h.level}` : ''}${h.note ? ` (${h.note})` : ''}${h.attack ? ` +${h.attack.toFixed(0)}` : ''}${h.mult !== 1 ? ` ×${h.mult.toFixed(2)}` : ''}`);
    const sets = ev.sets.map((s) => `${STYLE_NAME[s.style]} ${s.count}${s.tier === 2 ? '(강화)' : ''}`);
    this.orderHands.text = `이닝 기대 득점 ${pv.runs.toFixed(2)} / 실점 ${pv.allowed.toFixed(2)}   족보 +${ev.attackBonus.toFixed(0)} ×${ev.mult.toFixed(2)}` + (ev.coverMissing ? `   수비 구멍 ${ev.coverMissing}` : '   수비 완성') + NL + (hands.length ? hands.join('  ·  ') : '발동 족보 없음') + NL + '세트: ' + (sets.length ? sets.join(', ') : '없음');
  }
  private onOrderDragStart(c: Container, e: FederatedPointerEvent) { if (!this.orderView.visible || this.orderDrag) return; const card = c as BatterCard; const l = this.root.toLocal(e.global); this.orderDrag = { card, from: card.index, offX: l.x - card.x, startX: l.x, moved: false }; }
  private onOrderDragMove(e: FederatedPointerEvent) {
    const d = this.orderDrag; if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) { if (Math.abs(l.x - d.startX) < 4) return; d.moved = true; this.orderView.addChild(d.card); }
    d.card.x = l.x - d.offX;
    const to = this.orderIndexAt(d.card.x);
    this.orderCards.forEach((c) => { if (c === d.card) return; c.x = this.orderX(c.index); c.setOrder(c.index + 1); c.setRing(c.index === to && to !== d.from ? COLORS.lightBlue : null); if (c.index === to && to !== d.from) c.setOrderLabel(`${c.index + 1}번 ↔ ${d.from + 1}번`); });
    d.card.setOrder(d.from + 1);
  }
  private orderIndexAt(x: number) { let best = 0, bd = 1e9; for (let i = 0; i < LINEUP_SIZE; i++) { const dx = Math.abs(x - this.orderX(i)); if (dx < bd) { bd = dx; best = i; } } return best; }
  private onOrderDragEnd(e: FederatedPointerEvent) {
    const d = this.orderDrag; if (!d) return; this.orderDrag = null; if (!d.moved) return;
    const l = this.root.toLocal(e.global); const to = this.orderIndexAt(l.x - d.offX);
    if (to !== d.from) { this.r.swapOrderAt(d.from, to); this.synth.flip(); }
    this.refreshOrderView(); this.refresh();
  }

  private toggleHandsView() {
    const lv = this.r.preview().ev.hands;
    void lv;
    const lines = (Object.keys(HAND_DEFS) as HandKind[]).map((k) => { const d = HAND_DEFS[k]; return `${d.name}  ·  ${d.desc}  ·  ${d.attack ? `+${d.attack} ` : ''}${d.mult !== 1 ? `×${d.mult.toFixed(2)}` : ''}`; });
    const sets = ['거포 3명: 파워 +12% / 5명: +30%', '교타 3명: 컨택 +10% / 5명: +25%', '준족 3명: 주루 +, 득점 +8% / 5명: +20%', '선구안 3명: 상대 투수 체력 -1 / 5명: -2', '수비수 3명: 수비 구멍 1 무시 / 5명: 2 무시 + 실점 -10%'];
    this.handsViewText.text = '족보  (+공격은 합산, ×배율은 곱산.  작전카드·패시브가 레벨을 올립니다)' + NL + NL + lines.join(NL) + NL + NL + '스타일 세트  (타순에 같은 스타일 3명/5명)' + NL + sets.join(NL) + NL + NL + '수비 커버: 8개 수비 포지션 중 빠진 것 하나당 실점 +8%. 지명타자는 자유.  실점 = 리그 평균 투수 + 야수 수비 + 커버 + 패시브 + 작전카드.';
    this.handsView.visible = !this.handsView.visible;
  }

  /** 검증용 */
  debugBotSeries(): string { if (this.r.phase !== 'prep') return 'not prep: ' + this.r.phase; botPlaySeries(this.r, true); this.refresh(); void this.showSeries(this.r.lastSeries).then(() => this.showResult()); return `${this.r.phase} won=${this.r.lastSeriesWon} money=${this.r.money}`; }
  debugBotShop(): string { if (!this.r.shop) return 'no shop'; botShop(this.r, true); this.refreshShop(); this.refresh(); return `money=${this.r.money}`; }

  // ---------- 갱신 ----------
  refresh() {
    const r = this.r, o = r.opp;
    const analyst = r.has('analyst');
    this.seriesText.text = (r.endless ? `시즌 ${r.seasonNo}  ` : '') + r.seriesName + (r.isBoss ? '  BOSS' : '') + `  (${r.series}/8)`;
    this.seriesText.style.fill = r.isBoss ? COLORS.lightRed : COLORS.gold;
    this.oppText.text = `${o.teamName}   공격 ${o.offense.toFixed(0)}  투수 ${o.defense.toFixed(0)} (${o.pitcherHand === 'L' ? '좌완' : '우완'})` + (o.boss !== 'none' ? `\n보스 ${BOSS_NAME[o.boss]}: ${analyst || true ? BOSS_DESC[o.boss] : ''}${analyst ? '  (효과 절반)' : ''}` : '') + (r.injuredSlot >= 0 ? `\n결장: ${describeBatter(r.slots[r.injuredSlot]!)}` : '');
    const active = r.phase === 'prep';
    if (active && r.lineupFull) {
      const pv = r.preview(); const ev = pv.ev;
      this.expectText.text = `이닝 기대 득점 ${pv.runs.toFixed(2)}  /  실점 ${pv.allowed.toFixed(2)}`;
      this.expectText.style.fill = pv.runs > pv.allowed ? COLORS.lightGreen : COLORS.lightRed;
      const hands = ev.hands.map((h) => `${h.name}${h.level > 1 ? ` Lv${h.level}` : ''}${h.note ? ` (${h.note})` : ''}${h.attack ? ` +${h.attack.toFixed(0)}` : ''}${h.mult !== 1 ? ` ×${h.mult.toFixed(2)}` : ''}`);
      const sets = ev.sets.map((s) => `${STYLE_NAME[s.style]} ${s.count}${s.tier === 2 ? '(강화)' : ''}`);
      this.handsText.text = `족보 +${ev.attackBonus.toFixed(0)} ×${ev.mult.toFixed(2)}` + (ev.coverMissing > 0 ? `   수비 구멍 ${ev.coverMissing}` : '   수비 완성') + `   ${hands.length ? hands.join(' · ') : '발동 족보 없음'}\n세트: ${sets.length ? sets.join(', ') : '없음'}`;
    } else { this.expectText.text = active ? '라인업 9자리를 채우세요' : ''; this.handsText.text = ''; }
    this.salaryText.text = `연봉  ${r.salaryUsed} / ${r.salaryCap}` + (r.salaryOver > 0 ? `   초과 ${r.salaryOver}` : '') + (r.has('veteranDiscount') ? '  (베테랑 우대 −3)' : '');
    this.salaryText.style.fill = r.salaryOver > 0 ? COLORS.lightRed : r.salaryCap - r.salaryUsed <= 2 ? COLORS.gold : COLORS.lightGreen;
    this.moneyText.text = `예산 ${r.money}  (이자 +${r.interest})`;
    this.pullInfo.text = `천장까지 ${r.pityRemaining}회   콤보 ${r.combo} (유니크 +${r.uniqueBonus.toFixed(1)}%p)   벤치 ${r.slots.slice(BENCH_START).filter(Boolean).length}/${BENCH_SIZE}`;
    this.bindTacticSlots(this.tacticRow);
    this.cards.forEach((c, i) => { const b = r.slots[i]; const need = Run.slotPosition(i); if (!b) { c.bindEmpty(need === 'DH' ? '지명타자\n(아무 타자)' : need ? POSITION_NAME[need] : ''); c.setOrder(0); return; } c.bind(b, { dim: i === r.injuredSlot }); c.setOrder(r.battingOrderOf(i)); });
    const prep = active && !this.busy;
    this.pullBtn.enabled = prep && r.canPull(1); this.pullBtn.label = `타자 뽑기  ${r.pullCost(1)}`;
    this.pullFiveBtn.enabled = prep && r.canPull(5); this.pullFiveBtn.label = `5연속  ${r.pullCost(5) - (r.has('scoutMaster') ? 0 : 0)}`;
    this.mainBtn.enabled = prep && r.canPlaySeries;
    this.mainBtn.label = !r.lineupFull ? '라인업 9자리를 채우세요' : r.salaryOver > 0 ? `연봉 초과 ${r.salaryOver}` : '시리즈 시작  (3전 2선승)';
    this.renderScore();
  }

  // ---------- 생성 ----------
  private build() {
    const r = this.root;
    r.addChild(new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill(COLORS.felt));
    const addPanel = (x: number, y: number, w: number, h: number, parent: Container = r) => { const p = panel(w, h); p.position.set(x, y); parent.addChild(p); return p; };
    const addText = (x: number, y: number, size: number, fill: number, opts = {}, parent: Container = r) => { const t = text('', size, fill, { lineHeight: size * 1.35, ...opts }); t.position.set(x, y); parent.addChild(t); return t; };

    addPanel(16, 16, 330, 200);
    this.seriesText = addText(26, 22, 15, COLORS.gold, { fontWeight: 'bold' });
    this.oppText = addText(26, 44, 11.5, COLORS.white, { wordWrap: true, wordWrapWidth: 310 });
    this.expectText = addText(26, 98, 14, COLORS.lightGreen, { fontWeight: 'bold' });
    this.salaryText = addText(26, 122, 14, COLORS.lightGreen, { fontWeight: 'bold' });
    this.moneyText = addText(26, 146, 16, COLORS.lightBlue, { fontWeight: 'bold' });
    this.pullInfo = addText(26, 172, 11, COLORS.dim);

    const px = 356;
    const pl = addText(px, 2, 10, COLORS.dim); pl.text = '작전카드 (조커 5칸)  ·  작전 회의에서 구매  ·  카드 위에 올리면 판매  ·  끌어서 순서 바꾸기';
    for (let i = 0; i < 6; i++) { const sl = new TacticSlot(i, (k) => this.onSellTactic(k), (ss, e) => this.onTacticDown(ss, this.tacticRow, e)); sl.setHome(px + i * (PCARD_W + 4), 16); r.addChild(sl); this.tacticRow.push(sl); }
    addPanel(px, 90, 908, 40);
    this.scoreText = addText(px + 10, 100, 12, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace' });
    this.logText = addText(px, 140, 14, COLORS.gold, { fontWeight: 'bold', wordWrap: true, wordWrapWidth: 908 });
    this.handsBtn = new Button(100, 26, '족보 보기', 0x3a4a56, 12, () => this.toggleHandsView()); this.handsBtn.position.set(DESIGN_W - 116, 196); r.addChild(this.handsBtn);
    this.orderBtn = new Button(100, 26, '타순 변경', COLORS.pink, 12, () => this.openOrderView()); this.orderBtn.position.set(DESIGN_W - 224, 196); r.addChild(this.orderBtn);

    // 필드
    const field = new Graphics();
    const dia = (x: number, y: number): [number, number] => [FX + x, FY + y];
    const home = dia(340, 300), first = dia(480, 200), second = dia(340, 120), third = dia(200, 200);
    field.moveTo(...home).lineTo(...first).lineTo(...second).lineTo(...third).closePath().stroke({ width: 2, color: 0xffffff, alpha: 0.25 });
    field.circle(FX + 340, FY + 205, 12).fill({ color: 0xc9a46a, alpha: 0.5 });
    for (const [x, y] of [first, second, third]) field.rect(x - 5, y - 5, 10, 10).fill({ color: 0xffffff, alpha: 0.5 });
    r.addChild(field);
    const events = { onDragStart: (c: Container, e: FederatedPointerEvent) => this.onDragStart(c, e) };
    for (let i = 0; i < LINEUP_SIZE; i++) { const key = i === DH_SLOT ? 'DH' : POSITIONS[i]; const [cx, cy] = FIELD_POS[key]; const c = new BatterCard(events); c.index = i; c.baseScale = FIELD_K; c.scale.set(FIELD_K); c.setHome(FX + cx, FY + cy); r.addChild(c); this.cards.push(c); }
    const bl = addText(BENCH_X, BENCH_Y - 30, 10, COLORS.dim); bl.text = '벤치 15  ·  같은 포지션 위에 끌어 놓기: 같은 색이면 합성, 낮은 색이면 먹이기  ·  빨간 구역 = 방출';
    for (let i = 0; i < BENCH_SIZE; i++) { const c = new BatterCard(events); c.index = BENCH_START + i; c.baseScale = BENCH_K; c.scale.set(BENCH_K); const col = i % 5, row = Math.floor(i / 5); c.setHome(BENCH_X + (CARD_W * BENCH_K) / 2 + col * (CARD_W * BENCH_K + 6), BENCH_Y + (CARD_H * BENCH_K) / 2 + row * (CARD_H * BENCH_K + 6)); r.addChild(c); this.cards.push(c); }
    addPanel(BENCH_X, 586, 544, 72);
    this.handsText = addText(BENCH_X + 10, 590, 11, COLORS.white, { wordWrap: true, wordWrapWidth: 524, lineHeight: 15 });

    const mk = (x: number, w: number, label: string, color: number, fn: () => void, size = 15) => { const b = new Button(w, 44, label, color, size, fn); b.position.set(x, 668); r.addChild(b); return b; };
    this.pullBtn = mk(16, 170, '타자 뽑기', COLORS.blue, () => void this.onPull(1), 16);
    this.pullFiveBtn = mk(196, 150, '5연속', 0x2456b8, () => void this.onPull(5), 15);
    this.mainBtn = mk(1004, 260, '시리즈 시작', COLORS.red, () => void this.onPlaySeries(), 16);
    this.releaseZone = new Container(); this.releaseZone.position.set(RELEASE_ZONE.x, RELEASE_ZONE.y);
    this.releaseZoneBg = new Graphics(); this.releaseZoneText = text('여기에 놓으면 방출', 14, COLORS.white, { fontWeight: 'bold' }); this.releaseZoneText.anchor.set(0.5); this.releaseZoneText.position.set(RELEASE_ZONE.w / 2, RELEASE_ZONE.h / 2);
    this.releaseZone.addChild(this.releaseZoneBg, this.releaseZoneText); this.releaseZone.visible = false; r.addChild(this.releaseZone);

    // 뽑기 보드
    this.ritual = new Container();
    const dimR = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.8 }); dimR.eventMode = 'static'; this.ritual.addChild(dimR);
    this.boardBg = new Graphics(); this.ritual.addChild(this.boardBg);
    this.ritualTitle = text('', 22, COLORS.gold, { fontWeight: 'bold' }); this.ritualTitle.position.set(this.BOARD.x + 24, this.BOARD.y + 16); this.ritual.addChild(this.ritualTitle);
    this.ritualSub = text('', 11, COLORS.dim); this.ritualSub.position.set(this.BOARD.x + 24, this.BOARD.y + 44); this.ritual.addChild(this.ritualSub);
    for (let i = 0; i < 5; i++) { const root = new Container(); this.ritual.addChild(root); const card = new BatterCard(); card.visible = false; root.addChild(card); const bonus = text('', 13, COLORS.gold, { fontWeight: 'bold' }); bonus.anchor.set(0, 0.5); root.addChild(bonus); this.rows.push({ flaps: [], card, bonus, root }); }
    this.ritualVerdict = text('', 32, COLORS.gold, { fontWeight: 'bold' }); this.ritualVerdict.anchor.set(0.5); this.ritualVerdict.position.set(DESIGN_W / 2, 640); this.ritual.addChild(this.ritualVerdict);
    this.ritualSkip = new Button(110, 32, '건너뛰기', 0x5a6a62, 12, () => { this.skipRequested = true; }); this.ritualSkip.position.set(this.BOARD.x + this.BOARD.w - 130, this.BOARD.y + 14); this.ritual.addChild(this.ritualSkip);
    this.ritual.visible = false; r.addChild(this.ritual);

    // 결과
    this.result = new Container();
    const dim2 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.75 }); dim2.eventMode = 'static'; this.result.addChild(dim2);
    this.result.addChild(new Graphics().roundRect(160, 60, 960, 600, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    this.resultTitle = addText(640, 78, 26, COLORS.gold, { fontWeight: 'bold' }, this.result); this.resultTitle.anchor.set(0.5, 0);
    const sbp = panel(900, 380, 0x000000, 0.4); sbp.position.set(190, 120); this.result.addChild(sbp);
    this.seriesBoard = addText(206, 130, 14, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace', lineHeight: 19 }, this.result);
    this.resultBody = addText(640, 512, 15, COLORS.white, { align: 'center', lineHeight: 22 }, this.result); this.resultBody.anchor.set(0.5, 0);
    this.resultBtn = new Button(240, 48, '', COLORS.green, 17); this.resultBtn.position.set(520, 590); this.result.addChild(this.resultBtn);
    this.result.visible = false; r.addChild(this.result);

    // 작전 회의 (상점)
    this.shop = new Container();
    const dim3 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dim3.eventMode = 'static'; this.shop.addChild(dim3);
    const sw = 900, sh = 480, sx = (DESIGN_W - sw) / 2, sy = (DESIGN_H - sh) / 2;
    this.shop.addChild(new Graphics().roundRect(sx, sy, sw, sh, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    const st = addText(sx + 24, sy + 14, 22, COLORS.gold, { fontWeight: 'bold' }, this.shop); st.text = '작전 회의';
    this.shopMoney = addText(sx + 150, sy + 20, 13, COLORS.lightBlue, {}, this.shop);
    const tl = addText(sx + 24, sy + 58, 11, COLORS.dim, {}, this.shop); tl.text = '이번 회의 매물  ·  팀 전체에 걸리는 패시브';
    for (let i = 0; i < SHOP_TACTICS; i++) { const c = new TacticCard(); c.position.set(sx + 24 + i * 290, sy + 76); this.shop.addChild(c); this.shopTacticCards.push(c); const b = new Button(104, PCARD_H, '', COLORS.pink, 14, () => this.onBuyTactic(i)); b.position.set(sx + 24 + i * 290 + PCARD_W + 8, sy + 76); this.shop.addChild(b); this.shopTacticBtns.push(b); }
    this.rerollBtn = new Button(130, 40, '', 0x5a6a62, 14, () => this.onReroll()); this.rerollBtn.position.set(sx + 24, sy + 160); this.shop.addChild(this.rerollBtn);
    const ol = addText(sx + 24, sy + 226, 11, COLORS.dim, {}, this.shop); ol.text = '보유 작전카드  ·  카드 위에 올리면 판매(반값)  ·  끌어서 순서 바꾸기';
    for (let i = 0; i < 6; i++) { const sl = new TacticSlot(i, (k) => this.onSellTactic(k), (ss, e) => this.onTacticDown(ss, this.shopOwned, e)); sl.setHome(sx + 24 + i * (PCARD_W + 8), sy + 244); this.shop.addChild(sl); this.shopOwned.push(sl); }
    this.shopLog = addText(sx + 24, sy + 330, 13, COLORS.lightGreen, {}, this.shop);
    const tip = addText(sx + 24, sy + 358, 11, COLORS.dim, { wordWrap: true, wordWrapWidth: sw - 300, lineHeight: 15 }, this.shop); tip.text = '타자는 뽑기로만 옵니다. 작전 회의에서는 작전카드만 삽니다. 5칸이 차면 보유 카드를 팔아 자리를 만드세요.';
    this.nextBtn = new Button(240, 50, '다음 시리즈 준비', COLORS.red, 16, () => this.onNextSeries()); this.nextBtn.position.set(sx + sw - 270, sy + sh - 70); this.shop.addChild(this.nextBtn);
    this.shop.visible = false; r.addChild(this.shop);

    // 타순 변경
    this.orderView = new Container();
    const dimO = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dimO.eventMode = 'static'; this.orderView.addChild(dimO);
    const ot = addText(GameUI.ORDER_X0, 150, 22, COLORS.gold, { fontWeight: 'bold' }, this.orderView); ot.text = '타순 변경  ·  카드를 끌어 다른 카드 위에 놓으면 둘의 타순이 바뀝니다';
    const orderEvents = { onDragStart: (c: Container, e: FederatedPointerEvent) => this.onOrderDragStart(c, e) };
    for (let i = 0; i < LINEUP_SIZE; i++) { const lbl = addText(this.orderX(i), 240, 13, COLORS.dim, { fontWeight: 'bold' }, this.orderView); lbl.anchor.set(0.5, 0); lbl.text = `${i + 1}번`; const c = new BatterCard(orderEvents); c.index = i; c.setHome(this.orderX(i), GameUI.ORDER_Y); this.orderView.addChild(c); this.orderCards.push(c); }
    const op = panel(DESIGN_W - 2 * GameUI.ORDER_X0 + 20, 90, 0x000000, 0.45); op.position.set(GameUI.ORDER_X0 - 10, 440); this.orderView.addChild(op);
    this.orderHands = addText(GameUI.ORDER_X0, 448, 13, COLORS.white, { wordWrap: true, wordWrapWidth: DESIGN_W - 2 * GameUI.ORDER_X0, lineHeight: 19 }, this.orderView);
    const oc = new Button(160, 44, '완료', COLORS.green, 16, () => { this.orderView.visible = false; this.refresh(); }); oc.position.set(DESIGN_W / 2 - 80, 570); this.orderView.addChild(oc);
    this.orderView.visible = false; r.addChild(this.orderView);

    // 족보 보기
    this.handsView = new Container();
    const dimH = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dimH.eventMode = 'static'; dimH.on('pointertap', () => { this.handsView.visible = false; }); this.handsView.addChild(dimH);
    const hb = new Graphics().roundRect(140, 40, 1000, 640, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }); hb.eventMode = 'static'; this.handsView.addChild(hb);
    this.handsViewText = addText(166, 60, 13, COLORS.white, { wordWrap: true, wordWrapWidth: 950, lineHeight: 20 }, this.handsView);
    const hc = new Button(120, 36, '닫기', 0x5a6a62, 14, () => { this.handsView.visible = false; }); hc.position.set(1000, 624); this.handsView.addChild(hc);
    this.handsView.visible = false; r.addChild(this.handsView);

    const fxLayer = new Container(); fxLayer.eventMode = 'none'; r.addChild(fxLayer);
    this.fx = new Fx(this.app, r, fxLayer, DESIGN_W, DESIGN_H);
    this.app.stage.eventMode = 'static'; this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointermove', (e) => { this.onDragMove(e); this.onOrderDragMove(e); this.onTacticMove(e); });
    this.app.stage.on('pointerup', (e) => { this.onDragEnd(e); this.onOrderDragEnd(e); this.onTacticUp(e); });
    this.app.stage.on('pointerupoutside', (e) => { this.onDragEnd(e); this.onOrderDragEnd(e); this.onTacticUp(e); });
  }
}
