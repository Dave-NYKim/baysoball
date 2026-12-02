import { Application, Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Run, LINEUP_SIZE, DH_SLOT, BENCH_START, BENCH_SIZE, TOTAL_SLOTS, TOTAL_GAMES, type PairAction, type PullRoll } from '../core/run';
import { Grade, POSITIONS, POSITION_NAME, STYLES, STYLE_NAME, RARITY_NAME, describeBatter, describePitcher, type Card } from '../core/cards';
import { Flap, type FlapValue } from './flap';
const describe = (c: Card) => (c.kind === 'batter' ? describeBatter(c) : describePitcher(c));
import { bossDef, passiveName } from '../core/staff';
import { HAND_DEFS, type HandKind } from '../core/hands';
import type { GameLog } from '../core/gamesim';
import { botPlayGame, botShop } from '../core/botsim';
import { BatterCard, PitcherCard, CoachCard, CARD_W, CARD_H, PCARD_W, PCARD_H, gradeColor, gradeTextColor, STYLE_COLOR } from './cards';
import { Button, Tween, text, panel, COLORS } from './widgets';
import { Fx, Synth } from './fx';

export const DESIGN_W = 1280, DESIGN_H = 720;
const NL = String.fromCharCode(10);
const FX = 16, FY = 250;
/** 필드 안 포지션 카드 중심 (FX,FY 기준). DH는 왼쪽 더그아웃. */
const FIELD_POS: Record<string, [number, number]> = { CF: [360, 55], LF: [150, 100], RF: [570, 100], SS: [255, 185], '2B': [465, 185], '3B': [170, 305], '1B': [550, 305], C: [360, 330], DH: [52, 330] };
const BENCH_X = 720, BENCH_Y = 262, BENCH_K = 0.78;
const RELEASE_ZONE = { x: 470, y: 664, w: 510, h: 46 };

export class GameUI {
  readonly root = new Container();
  private tween: Tween;
  private r!: Run;
  private busy = false;
  private sellArm: { idx: number; until: number } | null = null;
  private cards: BatterCard[] = [];
  private pitcherCards: PitcherCard[] = [];
  private coachCards: CoachCard[] = [];
  private drag: { card: BatterCard; offX: number; offY: number; startX: number; startY: number; moved: boolean; targets: Map<number, PairAction> } | null = null;

  private seriesText!: Text; private oppText!: Text; private expectText!: Text; private statusText!: Text; private moneyText!: Text; private pullInfo!: Text;
  private scoreText!: Text; private handsText!: Text; private logText!: Text;
  private pullBatterBtn!: Button; private pullFiveBtn!: Button; private mainBtn!: Button; private handsBtn!: Button; private orderBtn!: Button;
  private orderView!: Container; private orderCards: BatterCard[] = []; private orderHands!: Text; private orderDrag: { card: BatterCard; from: number; offX: number; startX: number; moved: boolean } | null = null;
  private handsView!: Container; private handsViewText!: Text; private seriesText2!: Text;
  private releaseZone!: Container; private releaseZoneBg!: Graphics; private releaseZoneText!: Text;
  private ritual!: Container; private ritualTitle!: Text; private ritualSub!: Text; private ritualVerdict!: Text; private ritualSkip!: Button; private boardBg!: Graphics;
  private rows: { flaps: Flap[]; card: BatterCard; pcard: PitcherCard; bonus: Text; root: Container }[] = [];
  private fx!: Fx; private synth = new Synth(); private skipRequested = false;
  private readonly BOARD = { x: 190, y: 120, w: 900 };
  private result!: Container; private resultTitle!: Text; private resultBody!: Text; private resultBtn!: Button;
  private shop!: Container; private shopMoney!: Text; private shopPitcherCards: PitcherCard[] = []; private shopPitcherBtns: Button[] = []; private shopCoachCard!: CoachCard; private shopCoachBtn!: Button; private shopVoucherBtn!: Button; private rerollBtn!: Button; private nextBtn!: Button; private shopLog!: Text;

  constructor(private app: Application, private seed = 0) {
    this.tween = new Tween(app);
    this.build();
    this.newRun();
  }
  get run() { return this.r; }

  newRun() {
    this.r = new Run(this.seed || (Date.now() & 0x7fffffff));
    this.result.visible = false; this.shop.visible = false; this.ritual.visible = false; this.handsView.visible = false; this.orderView.visible = false;
    this.log('뽑기로 선수를 모으고, 투수를 눌러 선발을 정한 뒤 시리즈를 시작하세요.');
    this.refresh();
  }
  private log(s: string) { this.logText.text = s; }

  // ---------- 뽑기 의식: 전광판 플랩 ----------

  private static POS_VALUES: FlapValue[] = POSITIONS.map((p) => ({ label: POSITION_NAME[p], color: 0x2b3a44 }));
  private static STYLE_VALUES: FlapValue[] = STYLES.map((st) => ({ label: STYLE_NAME[st], color: STYLE_COLOR[st] }));
  private static GRADE_VALUES: FlapValue[] = [0, 1, 2, 3].map((g) => ({ label: RARITY_NAME[g], color: gradeColor(g as Grade), textColor: gradeTextColor(g as Grade) }));
  private static ROLE_VALUES: FlapValue[] = [{ label: '선발', color: 0x2b3a44 }, { label: '중계', color: 0x2b3a44 }, { label: '마무리', color: 0x2b3a44 }];
  private static HAND_VALUES: FlapValue[] = [{ label: '좌완', color: 0x3a3a5a }, { label: '우완', color: 0x3a3a5a }];

  private async onPull(pitcher: boolean, count: number) {
    const r = this.r;
    if (this.busy || !r.canPull(pitcher, count)) return;
    const list = r.rollPulls(pitcher, count);   // 돈만 나가고 로스터는 그대로
    this.busy = true; this.skipRequested = false; this.refresh();
    await this.boardShow(list);
    r.commitPulls(list);                        // 여기서 처음 로스터에 반영
    this.refresh();
    await this.flyToSlots(list);
    this.ritual.visible = false;
    this.busy = false;
    const best = [...list].sort((a, b) => b.card.grade - a.card.grade)[0];
    const lost = list.filter((t) => t.slot < 0).length;
    this.log((best.card.grade === Grade.Unique ? '유니크!  ' : '') + (list.length === 1 ? describe(best.card) : `${list.length}명 영입`) + (lost ? `  (자리가 없어 ${lost}명 놓침)` : ''));
    this.refresh();
  }

  private wait(ms: number) { return this.skipRequested ? Promise.resolve() : this.tween.wait(ms); }

  /** 플랩 한 칸을 target까지 돌린다. 감속 + 마지막 니어미스. */
  private async spinFlap(f: Flap, values: FlapValue[], target: number, totalMs: number, nearMiss: 'none' | 'overshoot' | 'hesitate') {
    if (this.skipRequested) { f.show(target); f.resetSquash(); return; }
    const n = values.length;
    // 스텝 수: 빠르게 돌다가 느려짐. 마지막 스텝이 target에 닿도록 시작 위치를 역산.
    const steps = Math.max(7, Math.round(totalMs / 60));
    let seq: number[] = [];
    for (let k = steps; k >= 1; k--) seq.push(((target - k) % n + n) % n);
    seq.push(target);
    if (nearMiss === 'overshoot' && target + 1 < n) seq.push(target + 1, target);          // 금을 스쳤다가 노랑으로 (아깝다)
    if (nearMiss === 'hesitate' && target - 1 >= 0) { seq.pop(); seq.push(target - 1, target - 1, target); } // 노랑에서 멈칫 → 금
    let t = 0;
    for (let i = 0; i < seq.length; i++) {
      const remain = seq.length - i;
      const dur = remain > 6 ? 45 : remain > 3 ? 90 : remain > 1 ? 170 : 240;
      const isDwell = nearMiss === 'hesitate' && i === seq.length - 2;
      // 플립 스쿼시
      const t0 = performance.now();
      while (true) {
        const k = Math.min(1, (performance.now() - t0) / Math.min(dur, 160));
        f.setSquash(k);
        if (k >= 0.5 && f.valueIndex !== seq[i]) { f.show(seq[i]); this.synth.tick(0.15 + 0.6 * (i / seq.length)); }
        if (k >= 1) break;
        await this.tween.wait(16);
      }
      f.resetSquash();
      t += dur;
      await this.tween.wait(Math.max(0, dur - 160) + (isDwell ? 300 : 0));
      if (this.skipRequested) { f.show(target); break; }
    }
    f.show(target); f.resetSquash();
  }

  private async boardShow(list: PullRoll[]) {
    const pitcher = list[0].pitcher;
    const n = list.length;
    this.ritual.visible = true;
    this.ritualTitle.text = pitcher ? '스카우팅 보드  투수' : `스카우팅 보드  타자 ${n}명`;
    this.ritualSub.text = pitcher ? '역할 → 손 → 등급 순으로 멈춥니다' : '포지션 → 스타일 → 등급 순으로 멈춥니다' + (n > 1 ? '   ·   유격+2루 레어↑ = 키스톤 콤비 별+1, 같은 포지션 3명 = 경쟁 별+1' : '');
    this.ritualVerdict.text = '';
    this.ritualSkip.visible = true;
    const rowH = n === 1 ? 110 : n <= 3 ? 96 : 74;
    const B = this.BOARD;
    const boardH = 70 + n * rowH + 20;
    this.boardBg.clear().roundRect(B.x, B.y, B.w, boardH, 12).fill({ color: 0x0b1f17, alpha: 0.97 }).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 });
    // 전광판 테두리 전구
    for (let i = 0; i < 40; i++) { const x = B.x + 16 + i * ((B.w - 32) / 39); this.boardBg.circle(x, B.y + 8, 2.5).fill({ color: 0xf5c542, alpha: 0.6 }); this.boardBg.circle(x, B.y + boardH - 8, 2.5).fill({ color: 0xf5c542, alpha: 0.6 }); }
    const flapW = n === 1 ? 200 : n <= 3 ? 190 : 170, flapH = n === 1 ? 72 : n <= 3 ? 64 : 50, gap = 16;
    const v1 = pitcher ? GameUI.ROLE_VALUES : GameUI.POS_VALUES;
    const v2 = pitcher ? GameUI.HAND_VALUES : GameUI.STYLE_VALUES;
    const v3 = GameUI.GRADE_VALUES;
    this.rows.forEach((row, i) => {
      row.root.visible = i < n;
      if (i >= n) return;
      const y = B.y + 64 + i * rowH;
      row.root.position.set(0, 0);
      // 플랩 3개 재생성 (값 목록이 타자/투수로 다름)
      for (const f of row.flaps) f.destroy();
      row.flaps = [];
      const x0 = B.x + 40;
      [v1, v2, v3].forEach((vals, k) => { const f = new Flap(flapW, flapH, vals, n === 1 ? 26 : n <= 3 ? 22 : 18); f.position.set(x0 + k * (flapW + gap), y); f.blank(); row.root.addChild(f); row.flaps.push(f); });
      row.card.visible = false; row.pcard.visible = false; row.bonus.text = '';
      row.bonus.position.set(x0 + 3 * (flapW + gap) + 10, y + flapH / 2);
    });
    this.synth.flip();
    await this.wait(220);

    // 릴 1 → 2 → 3, 줄마다 100ms씩 어긋나게. 등급 플랩은 거의 동시에 마지막으로.
    const tasks: Promise<void>[] = [];
    list.forEach((roll, i) => {
      const c = roll.card;
      const t1 = pitcher ? ['SP', 'RP', 'CP'].indexOf((c as { role: string }).role) : POSITIONS.indexOf((c as { position: typeof POSITIONS[number] }).position);
      const t2 = pitcher ? (c.hand === 'L' ? 0 : 1) : STYLES.indexOf((c as { style: typeof STYLES[number] }).style);
      const t3 = c.grade;
      const nm: 'none' | 'overshoot' | 'hesitate' = c.grade === Grade.Unique ? 'hesitate' : c.grade === Grade.Rare && Math.random() < 0.35 ? 'overshoot' : 'none';
      tasks.push((async () => {
        await this.wait(i * 60);
        // 세 플랩이 동시에 돌기 시작, 왼쪽부터 차례로 멈춘다 (슬롯 릴처럼)
        const base = n > 1 ? 480 : 560;
        await Promise.all([
          this.spinFlap(this.rows[i].flaps[0], v1, t1, base, 'none').then(() => this.synth.thud()),
          this.spinFlap(this.rows[i].flaps[1], v2, t2, base + 300, 'none').then(() => this.synth.thud()),
          this.spinFlap(this.rows[i].flaps[2], v3, t3, base + 650, nm),
        ]);
        // 멈춤 효과
        const f = this.rows[i].flaps[2];
        const gx = f.x + f.w / 2, gy = f.y + f.h / 2;
        if (c.grade === Grade.Unique) { this.fx.burst(gx, gy, 0xd9a520, 36, 8); this.fx.flash(0.75, 0xfff1c2); this.fx.shake(14, 500); this.synth.fanfare(); }
        else if (c.grade === Grade.Rare) { this.fx.burst(gx, gy, 0xf2d44a, 18, 5); this.fx.shake(5, 220); this.synth.fence(); }
        else if (c.grade === Grade.Magic) { this.fx.burst(gx, gy, 0x4a7bff, 8, 4); this.synth.crack(); }
        else this.synth.dud();
      })());
    });
    await Promise.all(tasks);
    this.skipRequested = false;

    // 보너스 표기
    list.forEach((roll, i) => { const row = this.rows[i]; row.bonus.text = roll.bonus === 'keystone' ? '키스톤 콤비!  별 +1' : roll.bonus === 'competition' ? '포지션 경쟁 승자  별 +1' : roll.pity ? '천장' : ''; row.bonus.style.fill = roll.bonus ? COLORS.gold : COLORS.dim; });
    const top = Math.max(...list.map((t) => t.card.grade));
    this.ritualVerdict.text = n === 1 ? (list[0].card.grade === Grade.Unique ? '유니크!!' : RARITY_NAME[list[0].card.grade]) : list.map((t) => RARITY_NAME[t.card.grade]).join(' · ');
    this.ritualVerdict.style.fill = gradeColor(top as Grade);
    if (list.some((t) => t.bonus)) { this.synth.fence(); this.fx.flash(0.3, 0xfff1c2); }
    await this.tween.wait(top >= Grade.Rare ? 320 : 180);

    // 카드 공개 (줄 오른쪽)
    list.forEach((roll, i) => {
      const row = this.rows[i];
      const f = row.flaps[2];
      const x = f.x + f.w + 40 + (n === 1 ? 70 : 60), y = f.y + f.h / 2;
      if (roll.card.kind === 'batter') { row.card.visible = true; row.card.bind(roll.card); row.card.position.set(x, y); row.card.scale.set(0, n === 1 ? 1.0 : n <= 3 ? 0.78 : 0.6); }
      else { row.pcard.visible = true; row.pcard.bind(roll.card); row.pcard.position.set(x + 20, y); row.pcard.scale.set(0, 1); }
    });
    this.synth.flip();
    await Promise.all(list.map(async (roll, i) => {
      const row = this.rows[i];
      const c: Container = roll.card.kind === 'batter' ? row.card : row.pcard;
      const sy = c.scale.y;
      await this.tween.wait(i * 40);
      const t0 = performance.now();
      while (true) { const k = Math.min(1, (performance.now() - t0) / 170); c.scale.set(sy * (1 - Math.pow(1 - k, 2)), sy); if (k >= 1) break; await this.tween.wait(16); }
    }));
    await this.tween.wait(top >= Grade.Rare ? 600 : 350);
    this.ritualSkip.visible = false;
  }

  /** 공개된 카드가 자기 자리로 날아간다 */
  private async flyToSlots(list: PullRoll[]) {
    const moves: Promise<void>[] = [];
    list.forEach((t, i) => {
      const row = this.rows[i];
      const src: Container = t.card.kind === 'batter' ? row.card : row.pcard;
      let dstX: number, dstY: number, dstScale: number, dstCard: Container | null = null;
      if (t.card.kind === 'batter' && t.slot >= 0) { const c = this.cards[t.slot]; dstX = c.homeX; dstY = c.homeY; dstScale = c.baseScale; dstCard = c; }
      else if (t.card.kind === 'pitcher' && t.slot >= 100) { const c = this.pitcherCards[t.slot - 100]; dstX = c.x + PCARD_W / 2; dstY = c.y + PCARD_H / 2; dstScale = 1; dstCard = c; }
      else { dstX = src.x; dstY = -100; dstScale = 0.5; }
      if (dstCard) dstCard.visible = false;
      const sx = src.x, sy = src.y, ss = src.scale.x;
      moves.push((async () => {
        await this.tween.wait(i * 40);
        const t0 = performance.now(), dur = 280;
        while (true) {
          const k = Math.min(1, (performance.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3);
          src.position.set(sx + (dstX - sx) * e, sy + (dstY - sy) * e - Math.sin(Math.PI * e) * 60);
          src.scale.set(ss + (dstScale - ss) * e);
          if (k >= 1) break;
          await this.tween.wait(16);
        }
        src.visible = false;
        if (dstCard) { dstCard.visible = true; void this.tween.punch(dstCard, 0.25, 200, (dstCard as BatterCard).baseScale ?? 1); this.synth.thud(); }
      })());
    });
    await Promise.all(moves);
  }

  // ---------- 경기 ----------

  private onPitcherTap(c: PitcherCard) {
    const r = this.r, i = c.index;
    if (this.busy || !r.pitchers[i]) return;
    if (r.phase === 'prep') {
      if (r.starterId === r.pitchers[i].id) { r.setStarter(-1); this.log('선발 해제 (불펜 데이)'); }
      else { r.setStarter(i); this.log(`선발: ${describePitcher(r.pitchers[i])}`); }
      this.refresh(); return;
    }
    if (r.inShop) {
      const now = performance.now();
      if (this.sellArm && this.sellArm.idx === i && now < this.sellArm.until) { const v = r.sellPitcher(i); this.sellArm = null; this.shopLog.text = `투수 방출 +${v}`; }
      else { this.sellArm = { idx: i, until: now + 2500 }; this.shopLog.text = `${describePitcher(r.pitchers[i])}: 다시 누르면 방출 (+${r.pitcherValue(r.pitchers[i])})`; }
      this.refresh(); this.refreshShop();
    }
  }

  private async onPlaySeries() {
    const r = this.r;
    if (this.busy || !r.canPlaySeries) return;
    this.busy = true; this.refresh();
    const logs = r.playSeries();
    await this.showSeries(logs);
    this.busy = false;
    this.showResult();
    this.refresh();
  }

  /** 결과 오버레이 안에서 경기별 전광판을 이닝 하나씩 찍는다 */
  private async showSeries(logs: GameLog[]) {
    this.result.visible = true;
    this.resultTitle.text = `${this.r.seriesName}  vs ${this.r.opp.teamName}`;
    this.resultTitle.style.fill = COLORS.gold;
    this.resultBody.text = '';
    this.resultBtn.visible = false;
    this.seriesText2.text = '';
    let board = '';
    let wins = 0, losses = 0;
    for (const [gi, log] of logs.entries()) {
      board += `${gi + 1}차전   선발 ${log.starter}   vs   ${log.oppStarter}\n`;
      let us = '우리  ', them = '상대  ';
      for (const inn of log.game.innings) {
        us += String(inn.us).padStart(2) + ' ';
        them += String(inn.them).padStart(2) + ' ';
        this.seriesText2.text = board + us + '\n' + them + '\n';
        if (inn.us >= 3) this.synth.crack();
        await this.tween.wait(inn.inning > 9 ? 220 : 120);
      }
      const notes = log.game.innings.filter((i) => i.note).map((i) => `${i.inning}회 ${i.note}`).join(', ');
      board += `${us} | ${log.game.us}  ${log.won ? '승' : '패'}\n${them} | ${log.game.them}\n투수: ${log.pitchers.join(' → ')}${notes ? '   ' + notes : ''}\n\n`;
      this.seriesText2.text = board;
      if (log.won) { wins++; this.synth.fence(); } else { losses++; this.synth.dud(); }
      await this.tween.wait(450);
    }
    this.seriesText2.text = board + (wins >= 2 ? `시리즈 ${wins}승 ${losses}패  승리!` : `시리즈 ${wins}승 ${losses}패  패배`);
  }

  private renderScore() {
    const logs = this.r.lastSeries;
    if (!logs.length) { this.scoreText.text = '아직 경기 전.  뽑고, 합치고, 투수를 눌러 선발을 정한 뒤 시리즈를 시작하세요.'; return; }
    this.scoreText.text = logs.map((l, i) => `${i + 1}차전  ${l.won ? '승' : '패'}  ${l.game.us}:${l.game.them}   (${l.pitchers.join('→')})`).join('\n');
  }

  // ---------- 드래그 ----------

  private onDragStart(c: Container, e: FederatedPointerEvent) {
    const r = this.r;
    if (this.busy || this.drag || r.phase !== 'prep' || this.orderView.visible) return;
    const card = c as BatterCard;
    const l = this.root.toLocal(e.global);
    this.drag = { card, offX: l.x - card.x, offY: l.y - card.y, startX: l.x, startY: l.y, moved: false, targets: new Map() };
  }
  private onDragMove(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) {
      if (Math.hypot(l.x - d.startX, l.y - d.startY) < 6) return;
      d.moved = true;
      for (let t = 0; t < TOTAL_SLOTS; t++) {
        if (t === d.card.index) continue;
        let k = this.r.classify(t, d.card.index);
        if (k === 'swapOrder') k = 'invalid';   // 타순은 '타순 변경' 창에서
        if (k === 'swap' && !this.r.canSwap(t, d.card.index)) k = 'invalid';
        if (k !== 'invalid') d.targets.set(t, k);
      }
      for (const c of this.cards) { const k = d.targets.get(c.index); c.setRing(k === 'merge' ? COLORS.pink : k === 'swap' ? COLORS.gold : null); c.alpha = k || c === d.card ? 1 : 0.45; if (k === 'merge') c.setOrderLabel('합성'); else if (k === 'swap') c.setOrderLabel('교체'); }
      d.card.alpha = 1;
      this.root.addChild(d.card); this.root.addChild(this.releaseZone); this.root.addChild(this.ritual, this.result, this.shop, this.orderView, this.handsView);
      const b = this.r.slots[d.card.index]!;
      this.releaseZoneText.text = `여기에 놓으면 방출  (+${this.r.releaseValue(b)})`;
      this.releaseZone.visible = true;
    }
    d.card.position.set(l.x - d.offX, l.y - d.offY);
    const over = this.inZone(l.x, l.y);
    this.releaseZoneBg.clear().roundRect(0, 0, RELEASE_ZONE.w, RELEASE_ZONE.h, 8).fill({ color: COLORS.red, alpha: over ? 0.85 : 0.35 }).stroke({ width: 2, color: 0xffffff, alpha: over ? 0.9 : 0.4 });
  }
  private inZone(x: number, y: number) { return x >= RELEASE_ZONE.x && x <= RELEASE_ZONE.x + RELEASE_ZONE.w && y >= RELEASE_ZONE.y && y <= RELEASE_ZONE.y + RELEASE_ZONE.h; }
  private onDragEnd(e: FederatedPointerEvent) {
    const d = this.drag; if (!d) return;
    this.drag = null;
    if (!d.moved) return;
    const l = this.root.toLocal(e.global);
    d.card.goHome();
    for (const c of this.cards) { c.setRing(null); c.alpha = 1; }
    this.releaseZone.visible = false;
    if (this.inZone(l.x, l.y) && this.r.canRelease(d.card.index)) { const b = this.r.slots[d.card.index]!; const v = this.r.release(d.card.index); this.log(`${describeBatter(b)} 방출  +${v}`); this.refresh(); return; }
    let target: BatterCard | null = null;
    for (const c of this.cards) { if (!d.targets.has(c.index)) continue; const hw = (CARD_W * c.baseScale) / 2 + 4, hh = (CARD_H * c.baseScale) / 2 + 4; if (Math.abs(l.x - c.homeX) <= hw && Math.abs(l.y - c.homeY) <= hh) { target = c; break; } }
    if (target) {
      const kind = d.targets.get(target.index)!, src = d.card.index, dst = target.index;
      if (kind === 'merge') { const res = this.r.merge(dst, src); this.log(`합성!  ${describeBatter(res)}` + (res.stars === 3 && res.style2 ? `  (${STYLE_NAME[res.style2]} 개방)` : '') + (res.stars >= 5 && res.style3 ? `  풀스타! (${STYLE_NAME[res.style3]} 개방)` : '')); void this.tween.punch(target, 0.3, 220, target.baseScale); }
      else if (kind === 'swap') { this.r.swap(src, dst); this.log('자리를 바꿨습니다.'); }
      else if (kind === 'swapOrder') { this.r.swapOrder(src, dst); this.log('타순을 바꿨습니다.'); }
    }
    this.refresh();
  }

  // ---------- 결과 / 상점 ----------

  private showResult() {
    const r = this.r;
    this.result.visible = true; this.resultBtn.visible = true;
    if (r.phase === 'runOver') { this.resultTitle.text = '시리즈 패배 — 시즌 종료'; this.resultTitle.style.fill = COLORS.lightRed; this.resultBody.text = `${r.seriesName}에서 탈락.`; this.resultBtn.label = '다시 시작'; this.resultBtn.setHandler(() => this.newRun()); }
    else if (r.phase === 'storyCleared') { this.resultTitle.text = '한국시리즈 우승!'; this.resultBody.text = `8시리즈 전부 통과.  보상 +${r.lastReward}\n무한 모드: 상대가 시즌마다 1.35배.`; this.resultBtn.label = '무한 모드 계속'; this.resultBtn.setHandler(() => { r.continueEndless(); this.result.visible = false; this.showShop(); }); }
    else { this.resultTitle.text = '시리즈 승리'; this.resultTitle.style.fill = COLORS.lightGreen; this.resultBody.text = `보상 +${r.lastReward} (승리 ${r.lastReward - r.interest} + 이자 ${r.interest})   예산 ${r.money}`; this.resultBtn.label = 'FA 시장으로'; this.resultBtn.setHandler(() => { this.result.visible = false; this.showShop(); }); }
  }
  private showShop() { this.shop.visible = true; this.shopLog.text = ''; this.refreshShop(); this.refresh(); }
  private refreshShop() {
    const r = this.r, s = r.shop; if (!s) return;
    this.shopMoney.text = `예산 ${r.money}   투수진 ${r.pitchers.length}/${r.pitcherSlots}   코치 ${r.coaches.length}/${r.coachSlots}   이자 +${r.interest}/경기`;
    s.pitchers.forEach((p, i) => { const c = this.shopPitcherCards[i], b = this.shopPitcherBtns[i]; if (!p) { c.bindEmpty('판매 완료'); b.enabled = false; b.label = '-'; return; } c.bind(p); b.label = `영입 ${r.pitcherPrice(p)}`; b.enabled = r.canBuyPitcher(i); });
    if (s.coach) { this.shopCoachCard.bind(s.coach); this.shopCoachBtn.label = `영입 ${s.coach.cost}`; this.shopCoachBtn.enabled = r.canBuyCoach(); } else { this.shopCoachCard.bindEmpty('코치 매물 없음'); this.shopCoachBtn.enabled = false; this.shopCoachBtn.label = '-'; }
    this.shopVoucherBtn.label = s.voucher ? `${s.voucher.name}  ${s.voucher.cost}\n${s.voucher.desc}` : '명예의 전당 매물 없음'; this.shopVoucherBtn.enabled = r.canBuyVoucher();
    this.rerollBtn.label = `리롤  ${r.rerollPrice}`; this.rerollBtn.enabled = r.canReroll();
  }
  private onBuyPitcher(i: number) { const r = this.r; if (!r.canBuyPitcher(i)) { if (r.pitchers.length >= r.pitcherSlots) this.shopLog.text = '투수진이 꽉 찼습니다. 위쪽 투수 카드를 두 번 누르면 방출.'; return; } const p = r.buyPitcher(i); this.shopLog.text = `영입: ${describePitcher(p)} [${passiveName(p)}]`; this.refreshShop(); this.refresh(); }
  private onBuyCoach() { if (!this.r.canBuyCoach()) return; const c = this.r.buyCoach(); this.shopLog.text = `코치 영입: ${c.name}`; this.refreshShop(); this.refresh(); }
  private onBuyVoucher() { if (!this.r.canBuyVoucher()) return; const v = this.r.buyVoucher(); this.shopLog.text = `${v.name} 획득`; this.refreshShop(); this.refresh(); }
  private onReroll() { if (!this.r.canReroll()) return; this.r.reroll(); this.refreshShop(); }
  private onNextGame() { if (!this.r.shop) return; this.shop.visible = false; this.r.nextSeries(); this.log(`${this.r.seriesName}.  뽑고, 합치고, 선발을 정하세요.` + (this.r.isBoss ? `  보스: ${bossDef(this.r.opp.boss).name}` : '')); this.refresh(); }

  // ---------- 타순 변경 창 ----------

  private static readonly ORDER_X0 = 110;
  private static readonly ORDER_GAP = 14;
  private static readonly ORDER_Y = 330;
  private orderX(i: number) { return GameUI.ORDER_X0 + CARD_W / 2 + i * (CARD_W + GameUI.ORDER_GAP); }

  private openOrderView() {
    if (this.busy || this.r.phase !== 'prep' || !this.r.lineupFull) { if (!this.r.lineupFull) this.log('라인업 9자리를 먼저 채우세요.'); return; }
    this.orderView.visible = true;
    this.refreshOrderView();
  }
  private refreshOrderView() {
    const r = this.r;
    r.order.forEach((slot, i) => {
      const c = this.orderCards[i];
      const b = r.slots[slot];
      c.visible = !!b;
      if (!b) return;
      c.index = i;
      c.bind(b); c.setOrder(i + 1);
      c.setHome(this.orderX(i), GameUI.ORDER_Y);
      c.setRing(null);
    });
    const pv = r.preview(); const ev = pv.ev;
    const hands = ev.hands.map((h) => `${h.name}${h.level > 1 ? ` Lv${h.level}` : ''}${h.note ? ` (${h.note})` : ''}${h.attack ? ` +${h.attack.toFixed(0)}` : ''}${h.mult !== 1 ? ` ×${h.mult.toFixed(2)}` : ''}`);
    const sets = ev.sets.map((s) => `${STYLE_NAME[s.style]} ${s.count}${s.tier === 2 ? '(강화)' : ''}`);
    this.orderHands.text = `이닝 기대 득점 ${pv.runs.toFixed(2)}   족보 +${ev.attackBonus.toFixed(0)} ×${ev.mult.toFixed(2)}` + (ev.coverMissing ? `   수비 구멍 ${ev.coverMissing}` : '   수비 완성') + NL + (hands.length ? hands.join('  ·  ') : '발동 족보 없음') + NL + '세트: ' + (sets.length ? sets.join(', ') : '없음');
  }
  private onOrderDragStart(c: Container, e: FederatedPointerEvent) {
    if (!this.orderView.visible || this.orderDrag) return;
    const card = c as BatterCard;
    const l = this.root.toLocal(e.global);
    this.orderDrag = { card, from: card.index, offX: l.x - card.x, startX: l.x, moved: false };
  }
  private onOrderDragMove(e: FederatedPointerEvent) {
    const d = this.orderDrag; if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) { if (Math.abs(l.x - d.startX) < 4) return; d.moved = true; this.orderView.addChild(d.card); }
    d.card.x = l.x - d.offX;
    // 놓을 자리의 카드만 표시: 둘이 자리를 맞바꾼다
    const to = this.orderIndexAt(d.card.x);
    this.orderCards.forEach((c) => {
      if (c === d.card) return;
      c.x = this.orderX(c.index);
      c.setOrder(c.index + 1);
      c.setRing(c.index === to && to !== d.from ? COLORS.lightBlue : null);
      if (c.index === to && to !== d.from) c.setOrderLabel(`${c.index + 1}번 ↔ ${d.from + 1}번`);
    });
    d.card.setOrder(d.from + 1);
  }
  private orderIndexAt(x: number) { let best = 0, bd = 1e9; for (let i = 0; i < LINEUP_SIZE; i++) { const dx = Math.abs(x - this.orderX(i)); if (dx < bd) { bd = dx; best = i; } } return best; }
  private onOrderDragEnd(e: FederatedPointerEvent) {
    const d = this.orderDrag; if (!d) return;
    this.orderDrag = null;
    if (!d.moved) return;
    const l = this.root.toLocal(e.global);
    const to = this.orderIndexAt(l.x - d.offX);
    if (to !== d.from) { [this.r.order[d.from], this.r.order[to]] = [this.r.order[to], this.r.order[d.from]]; this.synth.flip(); }
    this.refreshOrderView();
    this.refresh();
  }

  private toggleHandsView() {
    const r = this.r;
    const lv = r.evalCtx.handLevels;
    const lines = (Object.keys(HAND_DEFS) as HandKind[]).map((k) => {
      const d = HAND_DEFS[k]; const level = lv[k] ?? 1;
      const atk = d.attack * Math.pow(1.5, level - 1), mult = d.mult === 1 ? 1 : d.mult + 0.1 * (level - 1);
      return `${d.name}${level > 1 ? ` Lv${level}` : ''}  ·  ${d.desc}  ·  ${atk ? `+${atk.toFixed(0)} ` : ''}${mult !== 1 ? `×${mult.toFixed(2)}` : ''}`;
    });
    const sets = ['거포 3명: 파워 +12% / 5명: +30%', '교타 3명: 컨택 +10% / 5명: +25%', '준족 3명: 주루 +, 득점 +8% / 5명: +20%', '선구안 3명: 상대 투수 체력 -1 / 5명: -2', '수비수 3명: 수비 구멍 1 무시 / 5명: 2 무시 + 실점 -10%'];
    this.handsViewText.text = '족보  (+공격은 합산, ×배율은 곱산.  코치가 레벨을 올립니다)' + NL + NL + lines.join(NL) + NL + NL + '스타일 세트  (타순에 같은 스타일 3명/5명)' + NL + sets.join(NL) + NL + NL + '수비 커버: 8개 수비 포지션 중 빠진 것 하나당 실점 +8%. 지명타자는 자유.';
    this.handsView.visible = !this.handsView.visible;
  }

  /** 검증용 */
  debugBotGame(): string { if (this.r.phase !== 'prep') return 'not prep: ' + this.r.phase; botPlayGame(this.r, true); this.refresh(); void this.showSeries(this.r.lastSeries).then(() => this.showResult()); return `${this.r.phase} won=${this.r.lastSeriesWon} money=${this.r.money}`; }
  debugBotShop(): string { if (!this.r.shop) return 'no shop'; botShop(this.r, true); this.refreshShop(); this.refresh(); return `money=${this.r.money}`; }

  // ---------- 갱신 ----------

  refresh() {
    const r = this.r, o = r.opp, g = r.gameState, boss = bossDef(o.boss);
    void g;
    const analyst = r.hasCoach('analyst');
    this.seriesText.text = (r.endless ? `시즌 ${r.seasonNo}  ` : '') + `${r.seriesName}` + (r.isBoss ? '  BOSS' : '') + `  (${r.series}/8)`;
    this.seriesText.style.fill = r.isBoss ? COLORS.lightRed : COLORS.gold;
    this.oppText.text = `${o.teamName}  공격 ${o.offense.toFixed(0)}   선발 ${o.pitcherName} ${o.pitcherHand === 'L' ? '좌' : '우'} 방어 ${o.pitcherDef.toFixed(0)} · ${o.pitcherStamina}이닝` + (o.boss !== 'none' ? `\n보스 ${boss.name}: ${analyst ? boss.desc : '(전력분석관 필요)'}` : '') + (r.gameState.disabledHand ? `\n포수 리드: 족보 하나 봉인` : '');
    const active = r.phase === 'prep';
    if (active && r.lineupFull) {
      const pv = r.preview(); const ev = pv.ev;
      this.expectText.text = `이닝 기대 득점 ${pv.runs.toFixed(2)}  /  실점 ${pv.allowed.toFixed(2)}`;
      this.expectText.style.fill = pv.runs > pv.allowed ? COLORS.lightGreen : COLORS.lightRed;
      const hands = ev.hands.map((h) => `${h.name}${h.level > 1 ? ` Lv${h.level}` : ''}${h.note ? ` (${h.note})` : ''}${h.attack ? ` +${h.attack.toFixed(0)}` : ''}${h.mult !== 1 ? ` ×${h.mult.toFixed(2)}` : ''}`);
      const sets = ev.sets.map((s) => `${STYLE_NAME[s.style]} ${s.count}${s.tier === 2 ? '(강화)' : ''}`);
      this.handsText.text = `족보  +${ev.attackBonus.toFixed(0)}  ×${ev.mult.toFixed(2)}` + (ev.coverMissing > 0 ? `   수비 구멍 ${ev.coverMissing} (실점 +${ev.coverMissing * 8}%)` : '   수비 완성') + `\n${hands.length ? hands.join(' · ') : '발동 족보 없음'}\n세트: ${sets.length ? sets.join(', ') : '없음'}`;
    } else { this.expectText.text = active ? '라인업 9자리를 채우세요' : ''; this.handsText.text = ''; }
    this.statusText.text = active ? `선발: ${r.starter ? describePitcher(r.starter) : '없음 (불펜 데이)'}   ·   벤치 ${r.slots.slice(BENCH_START).filter(Boolean).length}/${BENCH_SIZE}` : '';
    this.moneyText.text = `예산 ${r.money}  (이자 +${r.interest})`;
    this.pullInfo.text = `천장  타자 ${r.batterPityRemaining}회 · 투수 ${r.pitcherPityRemaining}회     콤보 ${r.combo} (유니크 +${r.uniqueBonus.toFixed(1)}%p)`;

    this.pitcherCards.forEach((c, i) => {
      const p = r.pitchers[i]; c.visible = i < r.pitcherSlots;
      if (!p) { c.bindEmpty('빈 자리'); c.setRing(null); return; }
      const isStarter = p.id === r.starterId;
      c.bind(p, { badge: isStarter ? '선발' : '', noFatigue: r.noFatigue, selected: isStarter && r.phase === 'prep' });
      c.setRing(null);
    });
    this.coachCards.forEach((c, i) => { const k = r.coaches[i]; c.visible = i < r.coachSlots; if (!k) c.bindEmpty('코치 없음'); else c.bind(k); });
    this.cards.forEach((c, i) => {
      const b = r.slots[i];
      const need = Run.slotPosition(i);
      if (!b) { c.bindEmpty(need === 'DH' ? '지명타자\n(아무 타자)' : need ? POSITION_NAME[need] : ''); c.setOrder(0); return; }
      c.bind(b); c.setOrder(r.battingOrderOf(i));
    });

    const prepOrBetween = active && !this.busy;
    this.pullBatterBtn.enabled = prepOrBetween && r.canPull(false, 1); this.pullBatterBtn.label = `타자 뽑기  ${r.pullCost(false, 1)}`;
    this.pullFiveBtn.enabled = prepOrBetween && r.canPull(false, 5); this.pullFiveBtn.label = `5연속  ${r.pullCost(false, 5)}`;
    this.mainBtn.enabled = prepOrBetween && r.canPlaySeries;
    this.mainBtn.label = r.lineupFull ? '시리즈 시작  (3전 2선승)' : '라인업 9자리를 채우세요';
    this.renderScore();
  }

  // ---------- 생성 ----------

  private build() {
    const r = this.root;
    r.addChild(new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill(COLORS.felt));
    const addPanel = (x: number, y: number, w: number, h: number, parent: Container = r) => { const p = panel(w, h); p.position.set(x, y); parent.addChild(p); return p; };
    const addText = (x: number, y: number, size: number, fill: number, opts = {}, parent: Container = r) => { const t = text('', size, fill, { lineHeight: size * 1.35, ...opts }); t.position.set(x, y); parent.addChild(t); return t; };

    // 왼쪽 패널
    addPanel(16, 16, 330, 200);
    this.seriesText = addText(26, 22, 15, COLORS.gold, { fontWeight: 'bold' });
    this.oppText = addText(26, 44, 11.5, COLORS.white, { wordWrap: true, wordWrapWidth: 310 });
    this.expectText = addText(26, 100, 14, COLORS.lightGreen, { fontWeight: 'bold' });
    this.statusText = addText(26, 124, 12, COLORS.dim);
    this.moneyText = addText(26, 146, 16, COLORS.lightBlue, { fontWeight: 'bold' });
    this.pullInfo = addText(26, 172, 11, COLORS.dim);

    // 투수진 / 코치
    const px = 356;
    const pl = addText(px, 2, 10, COLORS.dim); pl.text = '투수진 (조커)  ·  누르면 선발 지정  ·  FA 시장에서만 영입  ·  선발이 지치면 중계, 9회 마무리 자동';
    for (let i = 0; i < 6; i++) { const c = new PitcherCard((cc) => this.onPitcherTap(cc)); c.index = i; c.position.set(px + i * (PCARD_W + 4), 16); r.addChild(c); this.pitcherCards.push(c); }
    const cl = addText(px, 86, 10, COLORS.dim); cl.text = '코칭스태프  ·  패시브';
    for (let i = 0; i < 4; i++) { const c = new CoachCard(); c.position.set(px + i * (PCARD_W + 8), 98); r.addChild(c); this.coachCards.push(c); }
    // 전광판
    addPanel(px, 144, 908, 76);
    this.scoreText = addText(px + 10, 150, 12, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace', lineHeight: 16 });
    // 로그
    this.logText = addText(16, 224, 14, COLORS.gold, { fontWeight: 'bold', wordWrap: true, wordWrapWidth: 1248 });

    // 필드
    const field = new Graphics();
    const dia = (x: number, y: number): [number, number] => [FX + x, FY + y];
    const home = dia(360, 345), first = dia(505, 232), second = dia(360, 148), third = dia(215, 232);
    field.moveTo(...home).lineTo(...first).lineTo(...second).lineTo(...third).closePath().stroke({ width: 2, color: 0xffffff, alpha: 0.25 });
    field.circle(FX + 360, FY + 240, 14).fill({ color: 0xc9a46a, alpha: 0.5 });
    for (const [x, y] of [first, second, third]) field.rect(x - 5, y - 5, 10, 10).fill({ color: 0xffffff, alpha: 0.5 });
    field.moveTo(...home).lineTo(FX + 60, FY + 20).moveTo(...home).lineTo(FX + 660, FY + 20).stroke({ width: 1, color: 0xffffff, alpha: 0.12 });
    r.addChild(field);
    const events = { onDragStart: (c: Container, e: FederatedPointerEvent) => this.onDragStart(c, e) };
    for (let i = 0; i < LINEUP_SIZE; i++) {
      const key = i === DH_SLOT ? 'DH' : POSITIONS[i];
      const [cx, cy] = FIELD_POS[key];
      const c = new BatterCard(events); c.index = i; c.setHome(FX + cx, FY + cy); r.addChild(c); this.cards.push(c);
    }
    const dhl = addText(FX + 8, FY + 258, 10, COLORS.dim); dhl.text = '더그아웃';
    // 벤치 2x5
    const bl = addText(BENCH_X, BENCH_Y - 14, 10, COLORS.dim); bl.text = '벤치 15  ·  같은 포지션·같은 색 위에 놓으면 합성  ·  빨간 구역에 놓으면 방출  ·  타순은 오른쪽 위 [타순 변경]';
    for (let i = 0; i < BENCH_SIZE; i++) {
      const c = new BatterCard(events); c.index = BENCH_START + i; c.baseScale = BENCH_K; c.scale.set(BENCH_K);
      const col = i % 5, row = Math.floor(i / 5);
      c.setHome(BENCH_X + (CARD_W * BENCH_K) / 2 + col * (CARD_W * BENCH_K + 6), BENCH_Y + (CARD_H * BENCH_K) / 2 + row * (CARD_H * BENCH_K + 6));
      r.addChild(c); this.cards.push(c);
    }
    // 족보 패널 (오른쪽 아래)
    addPanel(BENCH_X, 566, 544, 88);
    this.handsText = addText(BENCH_X + 10, 570, 11, COLORS.white, { wordWrap: true, wordWrapWidth: 524, lineHeight: 15 });
    // 족보 전체 보기 버튼 (오른쪽 위)
    this.handsBtn = new Button(100, 26, '족보 보기', 0x3a4a56, 12, () => this.toggleHandsView()); this.handsBtn.position.set(DESIGN_W - 116, 94); r.addChild(this.handsBtn);
    this.orderBtn = new Button(100, 26, '타순 변경', COLORS.pink, 12, () => this.openOrderView()); this.orderBtn.position.set(DESIGN_W - 224, 94); r.addChild(this.orderBtn);

    // 하단 버튼
    const mk = (x: number, w: number, label: string, color: number, fn: () => void, size = 15) => { const b = new Button(w, 46, label, color, size, fn); b.position.set(x, 664); r.addChild(b); return b; };
    this.pullBatterBtn = mk(16, 170, '타자 뽑기', COLORS.blue, () => void this.onPull(false, 1), 16);
    this.pullFiveBtn = mk(196, 150, '5연속', 0x2456b8, () => void this.onPull(false, 5), 15);
    this.mainBtn = mk(1004, 260, '시리즈 시작', COLORS.red, () => void this.onPlaySeries(), 16);
    this.releaseZone = new Container(); this.releaseZone.position.set(RELEASE_ZONE.x, RELEASE_ZONE.y);
    this.releaseZoneBg = new Graphics(); this.releaseZoneText = text('여기에 놓으면 방출', 14, COLORS.white, { fontWeight: 'bold' }); this.releaseZoneText.anchor.set(0.5); this.releaseZoneText.position.set(RELEASE_ZONE.w / 2, RELEASE_ZONE.h / 2);
    this.releaseZone.addChild(this.releaseZoneBg, this.releaseZoneText); this.releaseZone.visible = false; r.addChild(this.releaseZone);

    // 뽑기 의식 오버레이: 스카우팅 보드 (플랩 전광판)
    this.ritual = new Container();
    const dimR = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.8 }); dimR.eventMode = 'static'; this.ritual.addChild(dimR);
    this.boardBg = new Graphics(); this.ritual.addChild(this.boardBg);
    this.ritualTitle = text('', 22, COLORS.gold, { fontWeight: 'bold' }); this.ritualTitle.position.set(this.BOARD.x + 24, this.BOARD.y + 16); this.ritual.addChild(this.ritualTitle);
    this.ritualSub = text('', 11, COLORS.dim); this.ritualSub.position.set(this.BOARD.x + 24, this.BOARD.y + 44); this.ritual.addChild(this.ritualSub);
    for (let i = 0; i < 5; i++) {
      const root = new Container(); this.ritual.addChild(root);
      const card = new BatterCard(); card.visible = false; root.addChild(card);
      const pcard = new PitcherCard(); pcard.pivot.set(PCARD_W / 2, PCARD_H / 2); pcard.visible = false; root.addChild(pcard);
      const bonus = text('', 13, COLORS.gold, { fontWeight: 'bold' }); bonus.anchor.set(0, 0.5); root.addChild(bonus);
      this.rows.push({ flaps: [], card, pcard, bonus, root });
    }
    this.ritualVerdict = text('', 32, COLORS.gold, { fontWeight: 'bold' }); this.ritualVerdict.anchor.set(0.5); this.ritualVerdict.position.set(DESIGN_W / 2, 640); this.ritual.addChild(this.ritualVerdict);
    this.ritualSkip = new Button(110, 32, '건너뛰기', 0x5a6a62, 12, () => { this.skipRequested = true; }); this.ritualSkip.position.set(this.BOARD.x + this.BOARD.w - 130, this.BOARD.y + 14); this.ritual.addChild(this.ritualSkip);
    this.ritual.visible = false; r.addChild(this.ritual);

    // 결과
    this.result = new Container();
    const dim2 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.75 }); dim2.eventMode = 'static'; this.result.addChild(dim2);
    this.result.addChild(new Graphics().roundRect(160, 60, 960, 600, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    this.resultTitle = addText(640, 78, 26, COLORS.gold, { fontWeight: 'bold' }, this.result); this.resultTitle.anchor.set(0.5, 0);
    const sbp = panel(900, 380, 0x000000, 0.4); sbp.position.set(190, 120); this.result.addChild(sbp);
    this.seriesText2 = addText(206, 130, 14, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace', lineHeight: 19 }, this.result);
    this.resultBody = addText(640, 512, 15, COLORS.white, { align: 'center', lineHeight: 22 }, this.result); this.resultBody.anchor.set(0.5, 0);
    this.resultBtn = new Button(240, 48, '', COLORS.green, 17); this.resultBtn.position.set(520, 590); this.result.addChild(this.resultBtn);
    this.result.visible = false; r.addChild(this.result);

    // FA 시장 (상점)
    this.shop = new Container();
    const dim3 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dim3.eventMode = 'static'; this.shop.addChild(dim3);
    const sw = 900, sh = 460, sx = (DESIGN_W - sw) / 2, sy = (DESIGN_H - sh) / 2;
    this.shop.addChild(new Graphics().roundRect(sx, sy, sw, sh, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }));
    const st = addText(sx + 24, sy + 14, 22, COLORS.gold, { fontWeight: 'bold' }, this.shop); st.text = 'FA 시장';
    this.shopMoney = addText(sx + 140, sy + 20, 13, COLORS.lightBlue, {}, this.shop);
    const pil = addText(sx + 24, sy + 56, 11, COLORS.dim, {}, this.shop); pil.text = '투수 (조커)  ·  투수진이 꽉 찼으면 뒤의 투수 카드를 두 번 눌러 방출';
    for (let i = 0; i < 2; i++) {
      const c = new PitcherCard(); c.position.set(sx + 24 + i * (PCARD_W + 130), sy + 74); this.shop.addChild(c); this.shopPitcherCards.push(c);
      const b = new Button(110, PCARD_H, '', COLORS.green, 13, () => this.onBuyPitcher(i)); b.position.set(sx + 24 + PCARD_W + 8 + i * (PCARD_W + 130), sy + 74); this.shop.addChild(b); this.shopPitcherBtns.push(b);
    }
    const col = addText(sx + 24, sy + 160, 11, COLORS.dim, {}, this.shop); col.text = '코치';
    this.shopCoachCard = new CoachCard(); this.shopCoachCard.position.set(sx + 24, sy + 178); this.shop.addChild(this.shopCoachCard);
    this.shopCoachBtn = new Button(110, 40, '', COLORS.green, 13, () => this.onBuyCoach()); this.shopCoachBtn.position.set(sx + 24 + PCARD_W + 8, sy + 178); this.shop.addChild(this.shopCoachBtn);
    this.shopVoucherBtn = new Button(380, 60, '', 0x8a4fc9, 12, () => this.onBuyVoucher()); this.shopVoucherBtn.position.set(sx + 24 + PCARD_W + 130, sy + 168); this.shop.addChild(this.shopVoucherBtn);
    this.rerollBtn = new Button(120, 44, '', COLORS.pink, 14, () => this.onReroll()); this.rerollBtn.position.set(sx + 24, sy + 250); this.shop.addChild(this.rerollBtn);
    this.shopLog = addText(sx + 24, sy + 310, 13, COLORS.lightGreen, {}, this.shop);
    const tip = addText(sx + 24, sy + 340, 11, COLORS.dim, { wordWrap: true, wordWrapWidth: sw - 48, lineHeight: 15 }, this.shop); tip.text = '타자는 상점에 없습니다. 뽑기로만 옵니다. 다음 경기 준비 화면에서 뽑고, 합치고, 타순을 짜세요.';
    this.nextBtn = new Button(240, 50, '다음 시리즈 준비', COLORS.red, 16, () => this.onNextGame()); this.nextBtn.position.set(sx + sw - 270, sy + sh - 70); this.shop.addChild(this.nextBtn);
    this.shop.visible = false; r.addChild(this.shop);

    // 타순 변경 창: 9명이 한 줄로
    this.orderView = new Container();
    const dimO = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dimO.eventMode = 'static'; this.orderView.addChild(dimO);
    const ot = addText(GameUI.ORDER_X0, 150, 22, COLORS.gold, { fontWeight: 'bold' }, this.orderView); ot.text = '타순 변경  ·  카드를 끌어 다른 카드 위에 놓으면 둘의 타순이 바뀝니다';
    const orderEvents = { onDragStart: (c: Container, e: FederatedPointerEvent) => this.onOrderDragStart(c, e) };
    for (let i = 0; i < LINEUP_SIZE; i++) {
      const lbl = addText(this.orderX(i), 250, 13, COLORS.dim, { fontWeight: 'bold' }, this.orderView); lbl.anchor.set(0.5, 0); lbl.text = `${i + 1}번`;
      const c = new BatterCard(orderEvents); c.index = i; c.setHome(this.orderX(i), GameUI.ORDER_Y); this.orderView.addChild(c); this.orderCards.push(c);
    }
    const op = panel(DESIGN_W - 2 * GameUI.ORDER_X0 + 20, 90, 0x000000, 0.45); op.position.set(GameUI.ORDER_X0 - 10, 430); this.orderView.addChild(op);
    this.orderHands = addText(GameUI.ORDER_X0, 438, 13, COLORS.white, { wordWrap: true, wordWrapWidth: DESIGN_W - 2 * GameUI.ORDER_X0, lineHeight: 19 }, this.orderView);
    const oc = new Button(160, 44, '완료', COLORS.green, 16, () => { this.orderView.visible = false; this.refresh(); }); oc.position.set(DESIGN_W / 2 - 80, 560); this.orderView.addChild(oc);
    this.orderView.visible = false; r.addChild(this.orderView);

    // 족보 전체 보기
    this.handsView = new Container();
    const dimH = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.85 }); dimH.eventMode = 'static'; dimH.on('pointertap', () => { this.handsView.visible = false; }); this.handsView.addChild(dimH);
    const hb = new Graphics().roundRect(140, 40, 1000, 640, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.5 }); hb.eventMode = 'static'; this.handsView.addChild(hb);
    this.handsViewText = addText(166, 60, 13, COLORS.white, { wordWrap: true, wordWrapWidth: 950, lineHeight: 20 }, this.handsView);
    const hc = new Button(120, 36, '닫기', 0x5a6a62, 14, () => { this.handsView.visible = false; }); hc.position.set(1000, 624); this.handsView.addChild(hc);
    this.handsView.visible = false; r.addChild(this.handsView);

    const fxLayer = new Container(); fxLayer.eventMode = 'none'; r.addChild(fxLayer);
    this.fx = new Fx(this.app, r, fxLayer, DESIGN_W, DESIGN_H);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointermove', (e) => { this.onDragMove(e); this.onOrderDragMove(e); });
    this.app.stage.on('pointerup', (e) => { this.onDragEnd(e); this.onOrderDragEnd(e); });
    this.app.stage.on('pointerupoutside', (e) => { this.onDragEnd(e); this.onOrderDragEnd(e); });
  }
}
