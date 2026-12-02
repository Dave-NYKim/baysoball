import { Application, Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Run, LINEUP_SIZE, TOTAL_GAMES } from '../core/run';
import { Grade, STYLE_NAME, describeBatter, describePitcher, stars, type Batter, type Card } from '../core/cards';
import { bossDef, passiveName, type CallKind } from '../core/staff';
import { botPlayGame, botShop } from '../core/botsim';
import { BatterCard, PitcherCard, CoachCard, CARD_W, CARD_H, PCARD_W, PCARD_H, STYLE_COLOR } from './cards';
import { Button, Tween, text, panel, COLORS } from './widgets';

export const DESIGN_W = 1280, DESIGN_H = 720;
const LINEUP_Y = 560, LINEUP_X0 = 80, LINEUP_GAP = 10;
const lineupX = (i: number) => LINEUP_X0 + CARD_W / 2 + i * (CARD_W + LINEUP_GAP);

type Mode = 'none' | 'pinch' | 'pitcher';

export class GameUI {
  readonly root = new Container();
  private tween: Tween;
  private r!: Run;
  private busy = false;
  private mode: Mode = 'none';
  private freeSub = false;
  private sellArm: { idx: number; until: number } | null = null;

  private lineupCards: BatterCard[] = [];
  private spareCard!: BatterCard;
  private pitcherCards: PitcherCard[] = [];
  private coachCards: CoachCard[] = [];
  private drag: { card: BatterCard; offX: number; offY: number; startX: number; startY: number; moved: boolean; isSpare: boolean } | null = null;

  private seriesText!: Text; private oppText!: Text; private expectText!: Text; private statusText!: Text; private moneyText!: Text;
  private scoreText!: Text; private handsText!: Text; private logText!: Text;
  private mainBtn!: Button; private pinchBtn!: Button; private pitcherBtn!: Button; private callBtns: Button[] = [];
  private pregame!: Container; private pregameCards: PitcherCard[] = []; private pregameInfo!: Text; private pregameStart!: Button; private pregameNoSP!: Button; private pregameSel = -2;
  private result!: Container; private resultTitle!: Text; private resultBody!: Text; private resultBtn!: Button;
  private shop!: Container; private shopMoney!: Text; private packBtns: Button[] = []; private packArea!: Container; private packCards: BatterCard[] = []; private packSkip!: Button;
  private shopPitcherCards: PitcherCard[] = []; private shopPitcherBtns: Button[] = []; private shopCoachCard!: CoachCard; private shopCoachBtn!: Button; private shopVoucherBtn!: Button;
  private trainBtn!: Button; private releaseBtn!: Button; private rerollBtn!: Button; private nextBtn!: Button; private shopLog!: Text;
  private deckView!: Container; private deckTitle!: Text; private deckCards: BatterCard[] = []; private deckPitcherCards: PitcherCard[] = []; private deckClose!: Button; private deckMode: 'train' | 'release' = 'train';

  constructor(private app: Application, private seed = 0) {
    this.tween = new Tween(app);
    this.build();
    this.newRun();
  }
  get run() { return this.r; }

  newRun() {
    this.r = new Run(this.seed || (Date.now() & 0x7fffffff));
    this.result.visible = false; this.shop.visible = false; this.deckView.visible = false;
    this.mode = 'none'; this.freeSub = false;
    this.log('선발을 고르면 타자 덱에서 아홉 장이 뒤집힙니다.');
    this.refresh();
    this.showPregame();
  }

  private log(s: string) { this.logText.text = s; }

  // ---------- 경기 전: 선발 선택 ----------

  private showPregame() {
    this.pregame.visible = true;
    this.pregameSel = this.r.pitchers.length ? 0 : -1;
    this.refreshPregame();
  }
  private refreshPregame() {
    const r = this.r, o = r.opp, boss = bossDef(o.boss);
    const analyst = r.hasCoach('analyst');
    this.pregameInfo.text = `${r.seriesName} ${r.game}차전  vs ${o.teamName}` + (r.isBoss ? '   BOSS' : '') +
      `\n상대 공격 ${o.offense.toFixed(0)}   선발 ${o.pitcherName} (${o.pitcherHand === 'L' ? '좌완' : '우완'}) 방어 ${analyst || !r.isBoss ? o.pitcherDef.toFixed(0) : '?'} · ${o.pitcherStamina}이닝` +
      (o.boss !== 'none' ? `\n보스: ${boss.name}  ${analyst ? boss.desc : '(전력분석관이 있으면 효과가 보입니다)'}` : '') +
      `\n\n투수를 누르면 선발로 지정됩니다. 벤치의 투수들도 패시브는 켜져 있어요.`;
    this.pregameCards.forEach((c, i) => {
      const p = r.pitchers[i];
      if (!p) { c.bindEmpty(i < r.pitcherSlots ? '빈 자리' : ''); c.visible = i < r.pitcherSlots; return; }
      c.visible = true;
      c.bind(p, { selected: this.pregameSel === i, noFatigue: r.noFatigue });
    });
    this.pregameNoSP.enabled = true;
    this.pregameNoSP.label = this.pregameSel === -1 ? '선발 없이 (불펜 데이)  ✓' : '선발 없이 (불펜 데이)';
    this.pregameStart.enabled = this.pregameSel >= -1 && (this.pregameSel === -1 || !!r.pitchers[this.pregameSel]);
  }
  private async onPregameStart() {
    if (this.busy) return;
    this.pregame.visible = false;
    this.r.startGame(this.pregameSel);
    await this.flipIn();
    this.refresh();
  }

  private async flipIn() {
    this.busy = true;
    const r = this.r;
    for (const c of this.lineupCards) c.scale.set(0);
    this.spareCard.scale.set(0);
    this.refresh();
    for (let i = 0; i < r.hand.length; i++) {
      const b = r.hand[i], c = this.lineupCards[i];
      const delay = b.grade === Grade.Unique ? 700 : b.grade === Grade.Rare ? 320 : b.grade === Grade.Magic ? 120 : 40;
      if (b.grade === Grade.Unique) {
        // 비거리 램프
        const t0 = performance.now();
        while (performance.now() - t0 < 700) { const k = (performance.now() - t0) / 700; this.log(`타구가 날아간다…  ${Math.round(60 + (b.distance - 60) * Math.min(1, k * 1.05))} m`); await this.tween.wait(40); }
        this.log(`비거리 ${b.distance} m!  ★★★★ ${describeBatter(b)}`);
      } else await this.tween.wait(delay);
      await this.tween.scale(c, 0, 1, 180, 0.5);
    }
    if (r.spare) { await this.tween.scale(this.spareCard, 0, 0.85, 180, 0.5); this.log('10장 뒤집기: 오른쪽 여분 카드를 타순 카드 위에 끌어다 놓으면 교체됩니다.'); }
    else this.log('타순을 드래그로 바꾸고 "1~3회 플레이"를 누르세요.');
    this.busy = false;
  }

  // ---------- 경기 진행 ----------

  private async onMain() {
    if (this.busy) return;
    const r = this.r;
    if (!r.canPlayTurn) return;
    this.busy = true; this.mode = 'none'; this.refresh();
    const before = r.gameState.innings.length;
    r.playTurn();
    // 이닝 하나씩 찍기
    for (let k = before; k < r.gameState.innings.length; k++) { this.renderScore(k + 1); await this.tween.wait(260); }
    this.busy = false;
    if (r.phase === 'runOver' || r.phase === 'shop' || r.phase === 'storyCleared') this.showResult();
    else this.log(`${r.gameState.inning - 1}회 종료.  교체 ${r.subsLeft}회 남음. 대타·투수 교체·작전 콜 뒤 다음 턴.`);
    this.refresh();
  }

  private renderScore(upto = Infinity) {
    const g = this.r.gameState;
    const inns = g.innings.slice(0, upto);
    let us = '우리  ', them = '상대  ', head = '      ';
    for (let i = 1; i <= Math.max(9, inns.length); i++) head += String(i).padStart(2) + ' ';
    for (let i = 0; i < Math.max(9, inns.length); i++) {
      const r = inns[i];
      us += (r ? String(r.us) : '-').padStart(2) + ' ';
      them += (r ? String(r.them) : '-').padStart(2) + ' ';
    }
    const su = inns.reduce((a, b) => a + b.us, 0), st = inns.reduce((a, b) => a + b.them, 0);
    const pitchers = [...new Set(inns.map((i) => i.pitcher))].join(' → ');
    const notes = inns.filter((i) => i.note).map((i) => `${i.inning}회 ${i.note}`).join(', ');
    this.scoreText.text = `${head} |  R\n${us} | ${String(su).padStart(2)}\n${them} | ${String(st).padStart(2)}\n투수: ${pitchers || '-'}${notes ? '   ' + notes : ''}`;
  }

  private onPinchToggle() { if (this.busy || this.r.phase !== 'between') return; this.mode = this.mode === 'pinch' ? 'none' : 'pinch'; this.refresh(); }
  private onPitcherToggle() { if (this.busy || this.r.phase !== 'between') return; this.mode = this.mode === 'pitcher' ? 'none' : 'pitcher'; this.refresh(); }

  private onLineupTap(c: BatterCard) {
    const r = this.r;
    if (this.busy || this.mode !== 'pinch' || r.phase !== 'between') return;
    const free = this.freeSub;
    if (!free && !r.canSubstitute) { this.log(r.opp.boss === 'replay' && !r.mods.bossOff ? '비디오 판독: 교체 불가' : '교체 횟수가 없습니다.'); return; }
    const out = c.batter!;
    const b = r.substitute(c.index, free);
    this.freeSub = false;
    this.log(`대타: ${out.name} → ${describeBatter(b)}`);
    c.scale.set(0); this.refresh(); void this.tween.scale(c, 0, 1, 180, 0.5);
    if (!this.freeSub && !r.canSubstitute) this.mode = 'none';
    this.refresh();
  }

  private onPitcherTap(c: PitcherCard) {
    const r = this.r, i = c.index;
    if (this.busy) return;
    if (r.phase === 'between' && this.mode === 'pitcher') {
      if (!r.canChangePitcher(i)) { this.log('그 투수로 교체할 수 없습니다.'); return; }
      r.changePitcher(i); this.mode = 'none';
      this.log(`투수 교체: ${describePitcher(r.pitchers[i])}`);
      this.refresh(); return;
    }
    if (r.inShop || r.phase === 'pregame') {
      // 두 번 누르면 방출
      const now = performance.now();
      if (this.sellArm && this.sellArm.idx === i && now < this.sellArm.until) { const v = r.sellPitcher(i); this.sellArm = null; this.log(`투수 방출 +${v}`); }
      else { this.sellArm = { idx: i, until: now + 2500 }; this.log(`${r.pitchers[i]?.name}: 2.5초 안에 다시 누르면 방출 (+${Math.floor(r.pitcherPrice(r.pitchers[i]) / 2)})`); }
      this.refresh(); if (this.pregame.visible) this.refreshPregame(); if (this.shop.visible) this.refreshShop();
    }
  }

  private onCall(kind: CallKind) {
    const r = this.r;
    if (this.busy || !r.canCall(kind)) return;
    const msg = r.useCall(kind);
    if (kind === 'pinchHit') { this.freeSub = true; this.mode = 'pinch'; }
    this.log(msg);
    this.refresh();
  }

  // ---------- 드래그 (타순 교환, 여분 카드 교체) ----------

  private onDragStart(c: Container, e: FederatedPointerEvent) {
    const r = this.r;
    if (this.busy || this.drag || (r.phase !== 'lineup' && r.phase !== 'between')) return;
    const card = c as BatterCard;
    const l = this.root.toLocal(e.global);
    this.drag = { card, offX: l.x - card.x, offY: l.y - card.y, startX: l.x, startY: l.y, moved: false, isSpare: card === this.spareCard };
  }
  private onDragMove(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) { if (Math.hypot(l.x - d.startX, l.y - d.startY) < 6) return; d.moved = true; this.root.addChild(d.card); this.root.addChild(this.pregame, this.result, this.shop, this.deckView); }
    d.card.position.set(l.x - d.offX, l.y - d.offY);
    const t = this.slotAt(l.x, l.y);
    this.lineupCards.forEach((c, i) => c.setRing(i === t && t !== d.card.index ? (d.isSpare ? COLORS.pink : COLORS.gold) : null));
  }
  private slotAt(x: number, y: number) {
    if (Math.abs(y - LINEUP_Y) > CARD_H) return -1;
    let best = -1, bd = 1e9;
    for (let i = 0; i < LINEUP_SIZE; i++) { const dx = Math.abs(x - lineupX(i)); if (dx < bd) { bd = dx; best = i; } }
    return bd < CARD_W ? best : -1;
  }
  private onDragEnd(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    this.drag = null;
    if (!d.moved) { if (!d.isSpare) this.onLineupTap(d.card); return; }
    const l = this.root.toLocal(e.global);
    const t = this.slotAt(l.x, l.y);
    this.lineupCards.forEach((c) => c.setRing(null));
    d.card.goHome();
    if (t >= 0) {
      if (d.isSpare) { this.r.swapSpare(t); this.log('여분 카드로 교체했습니다.'); }
      else if (t !== d.card.index) this.r.reorder(d.card.index, t);
    }
    this.refresh();
  }

  // ---------- 결과 / 상점 ----------

  private showResult() {
    const r = this.r, g = r.gameState;
    this.result.visible = true;
    if (r.phase === 'runOver') {
      this.resultTitle.text = `패배  ${g.us} : ${g.them}`;
      this.resultBody.text = `${r.seriesName} ${r.game}차전에서 시즌 종료.\n${r.totalGame - 1}경기 연속 승리.`;
      this.resultBtn.label = '다시 시작'; this.resultBtn.setHandler(() => this.newRun());
    } else if (r.phase === 'storyCleared') {
      this.resultTitle.text = `한국시리즈 우승!  ${g.us} : ${g.them}`;
      this.resultBody.text = `24경기를 모두 이겼습니다.  보상 +${r.lastReward}\n무한 모드에서는 상대가 시즌마다 1.35배 강해집니다.`;
      this.resultBtn.label = '무한 모드 계속'; this.resultBtn.setHandler(() => { r.continueEndless(); this.result.visible = false; this.showShop(); });
    } else {
      this.resultTitle.text = `승리  ${g.us} : ${g.them}`;
      this.resultBody.text = `보상 +${r.lastReward} (승리 ${r.lastReward - r.interest} + 이자 ${r.interest})\n예산 ${r.money}`;
      this.resultBtn.label = '상점으로'; this.resultBtn.setHandler(() => { this.result.visible = false; this.showShop(); });
    }
  }

  private showShop() { this.shop.visible = true; this.shopLog.text = ''; this.refreshShop(); this.refresh(); }

  private refreshShop() {
    const r = this.r, s = r.shop; if (!s) return;
    this.shopMoney.text = `예산 ${r.money}   덱 ${r.deck.length}장   투수진 ${r.pitchers.length}/${r.pitcherSlots}   코치 ${r.coaches.length}/${r.coachSlots}   이자 +${r.interest}/경기`;
    s.packs.forEach((p, i) => {
      const b = this.packBtns[i];
      const name = p.kind === 'normal' ? '스카우트 팩' : p.kind === 'style' ? `${STYLE_NAME[p.style!]} 팩` : '프리미엄 팩 (★★↑)';
      b.label = p.cards ? `${name}\n(열어봄)` : `${name}\n${p.price}`;
      b.enabled = r.canOpenPack(i);
    });
    const pk = r.pendingPack;
    this.packArea.visible = !!pk;
    this.packCards.forEach((c, k) => { const b = pk?.cards[k]; c.visible = !!b; if (b) c.bind(b); });
    s.pitchers.forEach((p, i) => {
      const c = this.shopPitcherCards[i], b = this.shopPitcherBtns[i];
      if (!p) { c.bindEmpty('판매 완료'); b.enabled = false; b.label = '-'; return; }
      c.bind(p); b.label = `영입 ${r.pitcherPrice(p)}`; b.enabled = r.canBuyPitcher(i);
    });
    if (s.coach) { this.shopCoachCard.bind(s.coach); this.shopCoachBtn.label = `영입 ${s.coach.cost}`; this.shopCoachBtn.enabled = r.canBuyCoach(); }
    else { this.shopCoachCard.bindEmpty('코치 없음'); this.shopCoachBtn.enabled = false; this.shopCoachBtn.label = '-'; }
    this.shopVoucherBtn.label = s.voucher ? `${s.voucher.name}  ${s.voucher.cost}\n${s.voucher.desc}` : '명예의 전당 매물 없음';
    this.shopVoucherBtn.enabled = r.canBuyVoucher();
    this.trainBtn.label = `훈련권  ${r.trainPrice}\n카드 한 장 등급 +1`; this.trainBtn.enabled = r.inShop && r.money >= r.trainPrice && !pk;
    this.releaseBtn.label = `방출권  ${10}\n덱에서 한 장 제거`; this.releaseBtn.enabled = r.inShop && r.money >= 10 && r.deck.length > LINEUP_SIZE && !pk;
    this.rerollBtn.label = `리롤  ${r.rerollPrice}`; this.rerollBtn.enabled = r.canReroll();
    this.nextBtn.enabled = !pk;
  }

  private onOpenPack(i: number) { if (!this.r.canOpenPack(i)) return; this.r.openPack(i); this.refreshShop(); }
  private onPickPack(k: number) { if (!this.r.pendingPack) return; const b = this.r.pickFromPack(k); this.shopLog.text = `덱에 추가: ${describeBatter(b)}`; this.refreshShop(); }
  private onSkipPack() { this.r.skipPack(); this.refreshShop(); }
  private onBuyPitcher(i: number) {
    if (!this.r.canBuyPitcher(i)) { if (this.r.pitchers.length >= this.r.pitcherSlots) this.shopLog.text = '투수진이 꽉 찼습니다. 상단 투수 카드를 두 번 누르면 방출됩니다.'; return; }
    const p = this.r.buyPitcher(i); this.shopLog.text = `영입: ${describePitcher(p)}  [${passiveName(p)}]`; this.refreshShop(); this.refresh();
  }
  private onBuyCoach() { if (!this.r.canBuyCoach()) return; const c = this.r.buyCoach(); this.shopLog.text = `코치 영입: ${c.name}`; this.refreshShop(); this.refresh(); }
  private onBuyVoucher() { if (!this.r.canBuyVoucher()) return; const v = this.r.buyVoucher(); this.shopLog.text = `${v.name} 획득`; this.refreshShop(); this.refresh(); }
  private onReroll() { if (!this.r.canReroll()) return; this.r.reroll(); this.refreshShop(); }
  private onNextGame() { if (!this.r.shop || this.r.pendingPack) return; this.shop.visible = false; this.r.nextGame(); this.refresh(); this.showPregame(); }

  private openDeck(mode: 'train' | 'release') {
    this.deckMode = mode; this.deckView.visible = true;
    this.deckTitle.text = mode === 'train' ? `훈련권 ${this.r.trainPrice}: 등급을 올릴 카드를 고르세요` : '방출권 10: 덱에서 뺄 카드를 고르세요';
    this.refreshDeck();
  }
  private refreshDeck() {
    const r = this.r;
    this.deckCards.forEach((c, i) => { const b = r.deck[i]; c.visible = !!b; if (b) c.bind(b, { dim: this.deckMode === 'train' ? !r.canTrain(b) : !r.canRelease(b) }); });
    this.deckPitcherCards.forEach((c, i) => { const p = r.pitchers[i]; c.visible = !!p && this.deckMode === 'train'; if (p) { c.bind(p, { noFatigue: r.noFatigue }); c.alpha = r.canTrain(p) ? 1 : 0.45; } });
  }
  private onDeckCard(card: Card) {
    const r = this.r;
    if (this.deckMode === 'train') { if (!r.canTrain(card)) return; const n = r.train(card); this.shopLog.text = `훈련: ${n.kind === 'batter' ? describeBatter(n) : describePitcher(n)}`; }
    else { if (card.kind !== 'batter' || !r.canRelease(card)) return; r.release(card); this.shopLog.text = `방출: ${card.name}`; }
    this.deckView.visible = false; this.refreshShop(); this.refresh();
  }

  /** 검증용 */
  debugBotGame(): string { if (this.r.phase !== 'pregame') return 'not pregame: ' + this.r.phase; this.pregame.visible = false; botPlayGame(this.r, true); this.renderScore(); this.refresh(); this.showResult(); return `${this.r.phase} ${this.r.gameState.us}:${this.r.gameState.them} money=${this.r.money}`; }
  debugBotShop(): string { if (!this.r.shop) return 'no shop'; botShop(this.r, true); this.refreshShop(); this.refresh(); return `deck=${this.r.deck.length} pitchers=${this.r.pitchers.length} money=${this.r.money}`; }

  // ---------- 갱신 ----------

  refresh() {
    const r = this.r, o = r.opp, g = r.gameState;
    const boss = bossDef(o.boss);
    this.seriesText.text = (r.endless ? `시즌 ${r.seasonNo}  ` : '') + `${r.seriesName} ${r.game}차전` + (r.isBoss ? '  BOSS' : '') + `   (${r.totalGame}/${TOTAL_GAMES})`;
    this.seriesText.style.fill = r.isBoss ? COLORS.lightRed : COLORS.gold;
    this.oppText.text = `${o.teamName}\n공격 ${o.offense.toFixed(0)}   선발 ${o.pitcherName} ${o.pitcherHand === 'L' ? '좌' : '우'} 방어 ${o.pitcherDef.toFixed(0)} · ${o.pitcherStamina}이닝` + (o.boss !== 'none' ? `\n보스 ${boss.name}: ${boss.desc}` : '') + (g.disabledHand ? `\n포수 리드: ${g.disabledHand} 족보 봉인` : '');
    const inGame = r.phase === 'lineup' || r.phase === 'between';
    if (inGame && r.hand.length === LINEUP_SIZE) {
      const pv = r.preview();
      this.expectText.text = `이닝 기대 득점 ${pv.runs.toFixed(2)}   실점 ${pv.allowed.toFixed(2)}`;
      this.expectText.style.fill = pv.runs > pv.allowed ? COLORS.lightGreen : COLORS.lightRed;
      const ev = pv.ev;
      const hands = ev.hands.map((h) => `${h.name}${h.level > 1 ? ` Lv${h.level}` : ''}${h.note ? ` (${h.note})` : ''}  ${h.attack ? `+${h.attack.toFixed(0)} ` : ''}${h.mult !== 1 ? `×${h.mult.toFixed(2)}` : ''}`);
      const sets = ev.sets.map((s) => `${STYLE_NAME[s.style]} ${s.count}명${s.tier === 2 ? ' (강화)' : ''}`);
      this.handsText.text = `족보  +${ev.attackBonus.toFixed(0)}  ×${ev.mult.toFixed(2)}` + (ev.coverMissing > 0 ? `   수비 구멍 ${ev.coverMissing} (실점 +${ev.coverMissing * 8}%)` : '') +
        `\n${hands.length ? hands.join('   ·   ') : '발동 족보 없음'}` + `\n세트: ${sets.length ? sets.join(', ') : '없음'}`;
    } else { this.expectText.text = ''; this.handsText.text = ''; }
    this.statusText.text = inGame ? `교체 ${r.subsLeft}/${r.subsMax}` + (this.freeSub ? ' (+대타 작전 1회)' : '') + `   덱 ${r.drawPile.length}장 남음   턴 ${r.turn}/3` : `덱 ${r.deck.length}장`;
    this.moneyText.text = `예산 ${r.money}  (이자 +${r.interest})`;

    this.pitcherCards.forEach((c, i) => {
      const p = r.pitchers[i];
      c.visible = i < r.pitcherSlots;
      if (!p) { c.bindEmpty('빈 자리'); c.setRing(null); return; }
      const isStarter = p.id === r.starterId, isCurrent = p.id === g.currentPitcherId && inGame;
      c.bind(p, { badge: isCurrent ? '등판 중' : isStarter ? '선발' : '', badgeColor: 0xffffff, noFatigue: r.noFatigue });
      c.setRing(this.mode === 'pitcher' && r.canChangePitcher(i) ? COLORS.gold : isCurrent ? COLORS.lightGreen : null);
    });
    this.coachCards.forEach((c, i) => {
      const k = r.coaches[i];
      c.visible = i < r.coachSlots;
      if (!k) c.bindEmpty('코치 없음'); else c.bind(k, k.call ? `(${k.call.name} ${r.callUses[k.call.kind] ?? 0})` : '');
    });
    this.lineupCards.forEach((c, i) => {
      const b = r.hand[i];
      if (!b) { c.bindEmpty(inGame ? '' : `${i + 1}번`); c.setOrder(0); return; }
      c.bind(b); c.setOrder(i + 1);
      c.setRing(this.mode === 'pinch' ? COLORS.pink : null);
    });
    if (r.spare) { this.spareCard.visible = true; this.spareCard.bind(r.spare); } else this.spareCard.visible = false;

    this.mainBtn.visible = inGame;
    this.mainBtn.enabled = inGame && r.canPlayTurn && !this.busy;
    this.mainBtn.label = r.turn === 0 ? '1~3회 플레이' : r.turn === 1 ? '4~6회 플레이' : r.turn === 2 ? '7~9회 플레이' : '연장';
    const between = r.phase === 'between' && !this.busy;
    this.pinchBtn.visible = between; this.pinchBtn.enabled = between && (r.canSubstitute || this.freeSub); this.pinchBtn.label = this.mode === 'pinch' ? '대타 모드 (카드를 누르세요)' : '대타';
    this.pitcherBtn.visible = between; this.pitcherBtn.enabled = between && r.pitchers.some((_, i) => r.canChangePitcher(i)); this.pitcherBtn.label = this.mode === 'pitcher' ? '투수 교체 (투수를 누르세요)' : '투수 교체';
    this.callBtns.forEach((b, i) => {
      const c = r.coaches[i];
      b.visible = between && !!c?.call;
      if (c?.call) { b.label = `${c.call.name} ×${r.callUses[c.call.kind] ?? 0}`; b.enabled = r.canCall(c.call.kind); b.setHandler(() => this.onCall(c.call!.kind)); }
    });
    if (r.phase !== 'between') { this.mode = 'none'; }
    this.renderScore();
  }

  // ---------- 생성 ----------

  private build() {
    const r = this.root;
    r.addChild(new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill(COLORS.felt));
    const addPanel = (x: number, y: number, w: number, h: number, parent: Container = r) => { const p = panel(w, h); p.position.set(x, y); parent.addChild(p); return p; };
    const addText = (x: number, y: number, size: number, fill: number, opts = {}, parent: Container = r) => { const t = text('', size, fill, { lineHeight: size * 1.35, ...opts }); t.position.set(x, y); parent.addChild(t); return t; };

    // 왼쪽 패널
    addPanel(16, 16, 326, 232);
    this.seriesText = addText(26, 22, 15, COLORS.gold, { fontWeight: 'bold' });
    this.oppText = addText(26, 44, 12, COLORS.white, { wordWrap: true, wordWrapWidth: 306 });
    this.expectText = addText(26, 118, 15, COLORS.lightGreen, { fontWeight: 'bold' });
    this.statusText = addText(26, 146, 12, COLORS.dim);
    this.moneyText = addText(26, 166, 16, COLORS.lightBlue, { fontWeight: 'bold' });
    const hint = addText(26, 196, 10, COLORS.dim, { wordWrap: true, wordWrapWidth: 306, lineHeight: 13 });
    hint.text = '타순 카드는 드래그로 순서 교환. 교체 기회(3회·6회 뒤)에 대타·투수 교체·작전 콜. 상점에서 투수 카드를 두 번 누르면 방출.';

    // 투수진 / 코치
    const px = 350;
    const pl = addText(px, 2, 10, COLORS.dim); pl.text = '투수진 (조커)  ·  선발 1명이 던지고 나머지는 패시브';
    for (let i = 0; i < 6; i++) {
      const c = new PitcherCard((cc) => this.onPitcherTap(cc)); c.index = i; c.position.set(px + i * (PCARD_W + 4), 16); r.addChild(c); this.pitcherCards.push(c);
    }
    const cl = addText(px, 90, 10, COLORS.dim); cl.text = '코칭스태프  ·  족보 레벨과 감독 콜';
    for (let i = 0; i < 4; i++) { const c = new CoachCard(); c.position.set(px + i * (PCARD_W + 8), 104); r.addChild(c); this.coachCards.push(c); }

    // 전광판
    addPanel(px, 160, 914, 88);
    this.scoreText = addText(px + 12, 168, 13, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace', lineHeight: 18 });

    // 콜 버튼 줄 + 로그
    for (let i = 0; i < 4; i++) { const b = new Button(150, 30, '', COLORS.pink, 12); b.position.set(px + i * 158, 256); b.visible = false; r.addChild(b); this.callBtns.push(b); }
    this.logText = addText(16, 296, 15, COLORS.gold, { fontWeight: 'bold' });

    // 족보 패널
    addPanel(16, 322, 1248, 150);
    this.handsText = addText(28, 330, 12, COLORS.white, { wordWrap: true, wordWrapWidth: 1224, lineHeight: 17 });

    // 타순 9장 + 여분
    const events = { onDragStart: (c: Container, e: FederatedPointerEvent) => this.onDragStart(c, e) };
    for (let i = 0; i < LINEUP_SIZE; i++) { const c = new BatterCard(events); c.index = i; c.setHome(lineupX(i), LINEUP_Y); r.addChild(c); this.lineupCards.push(c); }
    this.spareCard = new BatterCard(events); this.spareCard.baseScale = 0.85; this.spareCard.scale.set(0.85); this.spareCard.setHome(1190, LINEUP_Y); this.spareCard.visible = false; r.addChild(this.spareCard);
    const spareLabel = addText(1150, LINEUP_Y - 84, 10, COLORS.dim); spareLabel.text = '여분 (10장)';

    // 하단 버튼
    this.mainBtn = new Button(240, 44, '1~3회 플레이', COLORS.red, 17, () => void this.onMain()); this.mainBtn.position.set(1024, 664); r.addChild(this.mainBtn);
    this.pinchBtn = new Button(180, 44, '대타', COLORS.pink, 15, () => this.onPinchToggle()); this.pinchBtn.position.set(80, 664); r.addChild(this.pinchBtn);
    this.pitcherBtn = new Button(180, 44, '투수 교체', COLORS.green, 15, () => this.onPitcherToggle()); this.pitcherBtn.position.set(270, 664); r.addChild(this.pitcherBtn);

    // ---- 경기 전 오버레이
    this.pregame = new Container();
    const dim1 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.8 }); dim1.eventMode = 'static'; this.pregame.addChild(dim1);
    const pw = 1000, ph = 520, pxo = (DESIGN_W - pw) / 2, pyo = (DESIGN_H - ph) / 2;
    this.pregame.addChild(new Graphics().roundRect(pxo, pyo, pw, ph, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    const pt = addText(pxo + 24, pyo + 16, 22, COLORS.gold, { fontWeight: 'bold' }, this.pregame); pt.text = '선발 투수 선택';
    this.pregameInfo = addText(pxo + 24, pyo + 52, 13, COLORS.white, { wordWrap: true, wordWrapWidth: pw - 48, lineHeight: 18 }, this.pregame);
    for (let i = 0; i < 6; i++) {
      const c = new PitcherCard((cc) => { if (this.r.pitchers[cc.index]) { this.pregameSel = cc.index; this.refreshPregame(); } }); c.index = i;
      c.position.set(pxo + 24 + (i % 3) * (PCARD_W + 170), pyo + 150 + Math.floor(i / 3) * (PCARD_H + 16));
      this.pregame.addChild(c); this.pregameCards.push(c);
    }
    this.pregameNoSP = new Button(260, 44, '선발 없이 (불펜 데이)', 0x5a6a62, 14, () => { this.pregameSel = -1; this.refreshPregame(); }); this.pregameNoSP.position.set(pxo + 24, pyo + ph - 64); this.pregame.addChild(this.pregameNoSP);
    this.pregameStart = new Button(300, 48, '경기 시작  (9장 뒤집기)', COLORS.red, 17, () => void this.onPregameStart()); this.pregameStart.position.set(pxo + pw - 324, pyo + ph - 66); this.pregame.addChild(this.pregameStart);
    this.pregame.visible = false; r.addChild(this.pregame);

    // ---- 결과 오버레이
    this.result = new Container();
    const dim2 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.75 }); dim2.eventMode = 'static'; this.result.addChild(dim2);
    this.result.addChild(new Graphics().roundRect(340, 230, 600, 260, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    this.resultTitle = addText(640, 256, 30, COLORS.gold, { fontWeight: 'bold' }, this.result); this.resultTitle.anchor.set(0.5, 0);
    this.resultBody = addText(640, 316, 15, COLORS.white, { align: 'center', lineHeight: 22 }, this.result); this.resultBody.anchor.set(0.5, 0);
    this.resultBtn = new Button(240, 48, '상점으로', COLORS.green, 17); this.resultBtn.position.set(520, 420); this.result.addChild(this.resultBtn);
    this.result.visible = false; r.addChild(this.result);

    // ---- 상점 오버레이
    this.shop = new Container();
    const dim3 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dim3.eventMode = 'static'; this.shop.addChild(dim3);
    const sw = 1180, sh = 620, sx = (DESIGN_W - sw) / 2, sy = (DESIGN_H - sh) / 2;
    this.shop.addChild(new Graphics().roundRect(sx, sy, sw, sh, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    const st = addText(sx + 24, sy + 14, 22, COLORS.gold, { fontWeight: 'bold' }, this.shop); st.text = '상점';
    this.shopMoney = addText(sx + 120, sy + 20, 13, COLORS.lightBlue, {}, this.shop);
    // 팩 3
    const pkl = addText(sx + 24, sy + 54, 11, COLORS.dim, {}, this.shop); pkl.text = '스카우트 팩 (3장 중 1장 덱에 추가)';
    for (let i = 0; i < 3; i++) { const b = new Button(150, 56, '', COLORS.blue, 12, () => this.onOpenPack(i)); b.position.set(sx + 24 + i * 160, sy + 72); this.shop.addChild(b); this.packBtns.push(b); }
    this.packArea = new Container(); this.packArea.position.set(sx + 24, sy + 140); this.shop.addChild(this.packArea);
    const pal = addText(0, 0, 11, COLORS.lightGreen, {}, this.packArea); pal.text = '카드를 눌러 덱에 추가';
    for (let k = 0; k < 4; k++) { const c = new BatterCard(); c.position.set(CARD_W / 2 + k * (CARD_W + 10), 20 + CARD_H / 2); c.eventMode = 'static'; c.cursor = 'pointer'; c.on('pointertap', () => this.onPickPack(k)); this.packArea.addChild(c); this.packCards.push(c); }
    this.packSkip = new Button(90, 30, '건너뛰기', 0x5a6a62, 12, () => this.onSkipPack()); this.packSkip.position.set(4 * (CARD_W + 10) + 10, 60); this.packArea.addChild(this.packSkip);
    this.packArea.visible = false;
    // 투수 2 + 코치 + 명예의 전당 (오른쪽 열)
    const cx = sx + 560;
    const pil = addText(cx, sy + 54, 11, COLORS.dim, {}, this.shop); pil.text = '투수 (조커)';
    for (let i = 0; i < 2; i++) {
      const c = new PitcherCard(); c.position.set(cx + i * (PCARD_W + 110), sy + 72); this.shop.addChild(c); this.shopPitcherCards.push(c);
      const b = new Button(96, 70, '', COLORS.green, 13, () => this.onBuyPitcher(i)); b.position.set(cx + PCARD_W + 6 + i * (PCARD_W + 110), sy + 72); this.shop.addChild(b); this.shopPitcherBtns.push(b);
    }
    const col = addText(cx, sy + 156, 11, COLORS.dim, {}, this.shop); col.text = '코치';
    this.shopCoachCard = new CoachCard(); this.shopCoachCard.position.set(cx, sy + 174); this.shop.addChild(this.shopCoachCard);
    this.shopCoachBtn = new Button(96, 44, '', COLORS.green, 13, () => this.onBuyCoach()); this.shopCoachBtn.position.set(cx + PCARD_W + 6, sy + 174); this.shop.addChild(this.shopCoachBtn);
    this.shopVoucherBtn = new Button(340, 60, '', 0x8a4fc9, 12, () => this.onBuyVoucher()); this.shopVoucherBtn.position.set(cx + 270, sy + 160); this.shop.addChild(this.shopVoucherBtn);
    // 훈련·방출·리롤·다음
    this.trainBtn = new Button(170, 56, '', 0xc98a1f, 13, () => this.openDeck('train')); this.trainBtn.position.set(sx + 24, sy + 300); this.shop.addChild(this.trainBtn);
    this.releaseBtn = new Button(170, 56, '', 0x5a6a62, 13, () => this.openDeck('release')); this.releaseBtn.position.set(sx + 204, sy + 300); this.shop.addChild(this.releaseBtn);
    this.rerollBtn = new Button(120, 56, '', COLORS.pink, 14, () => this.onReroll()); this.rerollBtn.position.set(sx + 384, sy + 300); this.shop.addChild(this.rerollBtn);
    this.shopLog = addText(sx + 24, sy + 370, 13, COLORS.lightGreen, {}, this.shop);
    // 현재 덱 요약 (스타일 분포)
    this.nextBtn = new Button(260, 50, '다음 경기', COLORS.red, 17, () => this.onNextGame()); this.nextBtn.position.set(sx + sw - 290, sy + sh - 70); this.shop.addChild(this.nextBtn);
    this.shop.visible = false; r.addChild(this.shop);

    // ---- 덱 보기 (훈련/방출)
    this.deckView = new Container();
    const dim4 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.9 }); dim4.eventMode = 'static'; this.deckView.addChild(dim4);
    this.deckTitle = addText(40, 20, 20, COLORS.gold, { fontWeight: 'bold' }, this.deckView);
    for (let i = 0; i < 40; i++) {
      const c = new BatterCard(); c.baseScale = 0.8; c.scale.set(0.8);
      c.position.set(40 + CARD_W * 0.4 + (i % 12) * (CARD_W * 0.8 + 8), 70 + CARD_H * 0.4 + Math.floor(i / 12) * (CARD_H * 0.8 + 10));
      c.eventMode = 'static'; c.cursor = 'pointer'; c.on('pointertap', () => { if (c.batter) this.onDeckCard(c.batter); });
      this.deckView.addChild(c); this.deckCards.push(c);
    }
    const dpl = addText(40, 520, 12, COLORS.dim, {}, this.deckView); dpl.text = '투수 (훈련만 가능)';
    for (let i = 0; i < 6; i++) { const c = new PitcherCard((cc) => { if (cc.pitcher) this.onDeckCard(cc.pitcher); }); c.position.set(40 + i * (PCARD_W + 8), 540); this.deckView.addChild(c); this.deckPitcherCards.push(c); }
    this.deckClose = new Button(160, 44, '닫기', 0x5a6a62, 15, () => { this.deckView.visible = false; }); this.deckClose.position.set(DESIGN_W - 200, DESIGN_H - 64); this.deckView.addChild(this.deckClose);
    this.deckView.visible = false; r.addChild(this.deckView);

    // 드래그 전역
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointermove', (e) => this.onDragMove(e));
    this.app.stage.on('pointerup', (e) => this.onDragEnd(e));
    this.app.stage.on('pointerupoutside', (e) => this.onDragEnd(e));
  }
}
