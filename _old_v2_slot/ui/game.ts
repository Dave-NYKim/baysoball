import { Application, Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Season, seriesName, STAFF_START, BENCH_START, BENCH_SIZE, STAFF_SIZE, LINEUP_SIZE, TOTAL_SLOTS, type PairAction } from '../core/season';
import { Grade, GRADE_WEIGHTS, FIELDERS, PITCHER_ROLES, POSITION_NAME, describe, tagName, type Player, type Position } from '../core/player';
import { LEGEND_BASE_SLOTS, LEGEND_PULL_COST, PLAQUE_COST, PLAQUE_NAME, PLAQUE_SALARY, BOSS_NAME, BOSS_DESC, legendActive } from '../core/legend';
import { CHEMS, chemDef } from '../core/chemistry';
import { botPlaySeries } from '../core/botsim';
import type { GameLog } from '../core/gamesim';
import type { SpinResult } from '../core/scout';
import { PlayerCard, CARD_W, CARD_H, type CardEvents, type Highlight } from './playerCard';
import { SlotCell, CELL_W, CELL_H } from './slotCell';
import { Button, Tween, text, panel, COLORS } from './widgets';

export const DESIGN_W = 1280, DESIGN_H = 720;
const DISCOVERED_KEY = 'baysoball.chem';

/** 필드 영역(16,196 기준) 안의 포지션 카드 중심 좌표. */
const FIELD_POS: Record<string, [number, number]> = {
  CF: [360, 62], LF: [128, 100], RF: [592, 100], SS: [248, 190], '2B': [472, 190], '3B': [156, 318], '1B': [564, 318], C: [360, 380], DH: [52, 400],
};
/** 방출 구역 (하단 가운데) */
const RELEASE_ZONE = { x: 380, y: 662, w: 600, h: 46 };

type SpinOutcome = ReturnType<Season['pullBatter']>;

export class GameUI {
  readonly root = new Container();
  private tween: Tween;
  private s!: Season;
  private cards: PlayerCard[] = [];
  private legendTexts: Text[] = [];
  private legendPanels: Graphics[] = [];
  private legendArmed: { i: number; until: number } | null = null;
  private busy = false;
  private drag: { card: PlayerCard; offX: number; offY: number; startX: number; startY: number; moved: boolean; targets: Map<number, PairAction> } | null = null;
  private readonly cardEvents: CardEvents = {
    onTap: () => {},
    onDragStart: (c, e) => this.onDragStart(c, e),
  };

  private seriesText!: Text; private oppText!: Text; private ourText!: Text; private budgetText!: Text; private pityText!: Text; private codexText!: Text; private eventText!: Text; private logText!: Text; private salaryText!: Text;
  private pullBatterBtn!: Button; private pullPitcherBtn!: Button; private playBtn!: Button;
  private releaseZone!: Container; private releaseZoneBg!: Graphics; private releaseZoneText!: Text;
  private overlay!: Container; private overlayTitle!: Text; private overlayBody!: Text; private scoreText!: Text; private nextBtn!: Button; private legendPullBtn!: Button;
  private shopBtns: Button[] = [];
  private slotOverlay!: Container; private slotTitle!: Text; private slotResult!: Text; private slotCells: SlotCell[] = []; private slotLines!: Graphics; private slotOk!: Button;

  constructor(private app: Application, private seed = 0) {
    this.tween = new Tween(app);
    this.build();
    this.newRun();
  }

  get season() { return this.s; }

  // ---------- 런 ----------

  newRun() {
    const saved = localStorage.getItem(DISCOVERED_KEY) ?? '';
    this.s = new Season(this.seed || (Date.now() & 0x7fffffff), new Set(saved.split(',').filter(Boolean)));
    this.overlay.visible = false;
    this.slotOverlay.visible = false;
    this.log('슬롯을 돌려 선수를 뽑고 팀을 만드세요. 3연전에서 2승이 목표.');
    this.refresh();
  }
  private saveDiscovered() { localStorage.setItem(DISCOVERED_KEY, [...this.s.discovered].join(',')); }

  // ---------- 스카우트 슬롯 ----------

  private onPullBatter() { if (!this.busy && this.s.canPullBatter) void this.runSpin(this.s.pullBatter(), '타자', false); }
  private onPullPitcher() { if (!this.busy && this.s.canPullPitcher) void this.runSpin(this.s.pullPitcher(), '투수', true); }

  private async runSpin(o: SpinOutcome, label: string, pitcher: boolean) {
    this.busy = true;
    this.refresh();
    const r = o.result;
    this.slotOverlay.visible = true;
    this.slotTitle.text = `${label} 스카우트 슬롯` + (r.pityForced ? '   (천장 발동!)' : '');
    this.slotResult.text = '';
    this.slotOk.visible = false;
    this.slotLines.clear();
    for (const c of this.slotCells) c.setRing(null);

    // 릴이 돈다: 가짜 심볼을 빠르게 바꾸다가 열 단위로 멈춘다
    const fakePos = (): Position => pitcher ? PITCHER_ROLES[Math.floor(Math.random() * 3)] : FIELDERS[Math.floor(Math.random() * FIELDERS.length)];
    const fakeGrade = (): Grade => { const x = Math.random() * 100; return x < GRADE_WEIGHTS[0] ? 0 : x < 85 ? 1 : x < 97 ? 2 : 3; };
    const stopped = [false, false, false];
    const spinStart = performance.now();
    const colStopAt = [650, 1000, 1350];
    while (!stopped[2]) {
      const t = performance.now() - spinStart;
      for (let col = 0; col < 3; col++) {
        if (stopped[col]) continue;
        if (t >= colStopAt[col]) {
          stopped[col] = true;
          for (let row = 0; row < 3; row++) { const i = row * 3 + col; this.slotCells[i].show(r.cells[i]); void this.tween.punch(this.slotCells[i], 0.08, 160); }
        } else {
          for (let row = 0; row < 3; row++) this.slotCells[row * 3 + col].showFake(fakePos(), fakeGrade());
        }
      }
      await this.tween.wait(55);
    }
    await this.tween.wait(250);

    // 완성된 줄 강조
    if (r.lines.length === 0) {
      this.slotResult.text = '꽝…  줄이 하나도 없습니다.';
      this.slotResult.style.fill = COLORS.lightRed;
    } else {
      const names: string[] = [];
      for (const line of r.lines) {
        const color = line.kind === 'position' ? COLORS.pink : COLORS.gold;
        for (const i of line.cells) this.slotCells[i].setRing(color);
        const a = this.cellCenter(line.cells[0]), b = this.cellCenter(line.cells[2]);
        this.slotLines.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 6, color, alpha: 0.55 });
        names.push((line.kind === 'position' ? '잭팟! ' : '') + describe(line.award) + (line.award.tag !== 'none' ? ` [${tagName(line.award)}]` : ''));
        await this.tween.wait(220);
      }
      let msg = `영입 ${r.awarded.length}명:  ` + names.slice(0, 4).join('  ·  ');
      if (o.lost.length) msg += `\n벤치가 꽉 차서 ${o.lost.length}명을 놓쳤습니다`;
      this.slotResult.text = msg;
      this.slotResult.style.fill = COLORS.lightGreen;
    }
    this.slotOk.visible = true;
    await new Promise<void>((resolve) => this.slotOk.setHandler(resolve));
    this.slotOverlay.visible = false;

    // 받은 선수를 자리에서 띄운다
    for (const { slot } of o.placed) { const c = this.cards[slot]; c.scale.set(0); }
    this.busy = false;
    this.refresh();
    await Promise.all(o.placed.map(({ slot }) => this.tween.scale(this.cards[slot], 0, this.cards[slot].baseScale, 260, 0.6)));
    const best = o.placed.map((x) => x.player).sort((a, b) => b.grade - a.grade)[0];
    this.log(best ? (best.grade === Grade.Elite ? `유니크 등장!  ${describe(best)}` : `${describe(best)} 외 ${Math.max(0, o.placed.length - 1)}명 영입`) : '이번 스카우트는 꽝.');
    this.refresh();
  }

  private cellCenter(i: number) { const c = this.slotCells[i]; return { x: c.x + CELL_W / 2, y: c.y + CELL_H / 2 }; }

  // ---------- 드래그 앤 드롭 ----------

  private onDragStart(c: PlayerCard, e: FederatedPointerEvent) {
    if (this.busy || this.s.phase !== 'prep' || this.drag) return;
    const l = this.root.toLocal(e.global);
    this.drag = { card: c, offX: l.x - c.x, offY: l.y - c.y, startX: l.x, startY: l.y, moved: false, targets: new Map() };
  }

  private onDragMove(e: FederatedPointerEvent) {
    const d = this.drag;
    if (!d) return;
    const l = this.root.toLocal(e.global);
    if (!d.moved) {
      if (Math.hypot(l.x - d.startX, l.y - d.startY) < 6) return;
      d.moved = true;
      for (let t = 0; t < TOTAL_SLOTS; t++) {
        if (t === d.card.slot) continue;
        const k = this.s.classify(t, d.card.slot);
        if (k !== 'invalid') d.targets.set(t, k);
      }
      for (const card of this.cards) {
        const k = d.targets.get(card.slot);
        const h: Highlight = k === 'promote' ? 'promote' : k === 'swapOrder' ? 'order' : k === 'swap' ? 'swap' : 'none';
        card.setHighlight(h, true);
      }
      d.card.alpha = 1;
      d.card.cursor = 'grabbing';
      this.root.addChild(d.card);
      this.root.addChild(this.releaseZone);
      this.root.addChild(this.overlay);
      this.root.addChild(this.slotOverlay);
      const p = this.s.get(d.card.slot)!;
      this.releaseZoneText.text = `여기에 놓으면 방출  (+${3 + 4 * p.grade} 예산)`;
      this.releaseZone.visible = true;
    }
    d.card.position.set(l.x - d.offX, l.y - d.offY);
    const over = this.inReleaseZone(l.x, l.y);
    this.releaseZoneBg.clear().roundRect(0, 0, RELEASE_ZONE.w, RELEASE_ZONE.h, 8).fill({ color: COLORS.red, alpha: over ? 0.85 : 0.35 }).stroke({ width: 2, color: 0xffffff, alpha: over ? 0.9 : 0.4 });
  }

  private inReleaseZone(x: number, y: number) {
    return x >= RELEASE_ZONE.x && x <= RELEASE_ZONE.x + RELEASE_ZONE.w && y >= RELEASE_ZONE.y && y <= RELEASE_ZONE.y + RELEASE_ZONE.h;
  }

  private onDragEnd(e: FederatedPointerEvent) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.moved) return;
    const l = this.root.toLocal(e.global);
    d.card.goHome();
    d.card.cursor = 'grab';
    for (const card of this.cards) card.setHighlight('none', false);
    this.releaseZone.visible = false;

    if (this.inReleaseZone(l.x, l.y) && this.s.canRelease(d.card.slot)) {
      const p = this.s.get(d.card.slot)!;
      const v = this.s.release(d.card.slot);
      this.log(`${p.name} 방출  +${v} 예산`);
      this.refresh();
      return;
    }
    let target: PlayerCard | null = null;
    for (const card of this.cards) {
      if (!d.targets.has(card.slot)) continue;
      const hw = (CARD_W * card.baseScale) / 2 + 4, hh = (CARD_H * card.baseScale) / 2 + 4;
      if (Math.abs(l.x - card.homeX) <= hw && Math.abs(l.y - card.homeY) <= hh) { target = card; break; }
    }
    if (target) {
      const kind = d.targets.get(target.slot)!;
      const src = d.card.slot, dst = target.slot;
      if (kind === 'promote') {
        const r = this.s.promote(dst, src);
        this.log(`육성 성공!  ${describe(r)}` + (r.tag !== 'none' ? `  [${tagName(r)}]` : ''));
        void this.tween.punch(target, 0.25, 200, target.baseScale);
      } else if (kind === 'swap') { this.s.swap(src, dst); this.log('자리를 바꿨습니다.'); }
      else if (kind === 'swapOrder') { this.s.swapOrder(src, dst); this.log(`타순을 바꿨습니다.  ${this.s.battingOrderOf(src)}번 ↔ ${this.s.battingOrderOf(dst)}번`); }
    }
    this.refresh();
  }

  // ---------- 레전드 (두 번 클릭하면 방출) ----------

  private onLegendClick(i: number) {
    if (this.busy || !this.s.canReleaseLegend(i)) return;
    const now = performance.now();
    if (this.legendArmed && this.legendArmed.i === i && now < this.legendArmed.until) {
      const { def, refund } = this.s.releaseLegend(i);
      this.legendArmed = null;
      this.log(`${def.name} 방출  +${refund} 예산`);
      if (this.overlay.visible) this.refreshShop();
    } else {
      this.legendArmed = { i, until: now + 2500 };
      void this.tween.wait(2600).then(() => { if (this.legendArmed && performance.now() >= this.legendArmed.until) { this.legendArmed = null; this.refresh(); } });
    }
    this.refresh();
  }

  // ---------- 시리즈 ----------

  private onPlay() {
    if (this.busy || !this.s.canPlay) return;
    const logs = this.s.playSeries();
    this.saveDiscovered();
    void this.showSeries(logs);
  }

  private async showSeries(logs: GameLog[]) {
    this.busy = true;
    this.overlay.visible = true;
    this.overlayTitle.text = `${seriesName(this.s.series)}  vs ${this.s.opp.teamName}`;
    this.overlayBody.text = '';
    this.nextBtn.visible = false;
    this.legendPullBtn.visible = false;
    for (const b of this.shopBtns) b.visible = false;
    this.scoreText.text = '';
    const roleMark = (r: string) => (r === 'SP' ? '' : r === 'RP' ? '중' : r === 'CP' ? '마' : '불');
    let board = '';
    let wins = 0, losses = 0;
    for (const g of logs) {
      board += `${g.gameIndex + 1}차전   ${g.starter}   vs   ${g.oppStarter}\n`;
      let us = '우리  ', them = '상대  ', marks = '      ';
      for (const inn of g.innings) {
        us += String(inn.us).padStart(2) + ' ';
        them += String(inn.them).padStart(2) + ' ';
        marks += roleMark(inn.pitcherRole).padStart(2) + ' ';
        this.scoreText.text = board + us + '\n' + them + '\n' + marks + '\n';
        await this.tween.wait(inn.inning > 9 ? 250 : 130);
      }
      board += `${us}  | ${g.usTotal}  ${g.won ? '승' : '패'}\n${them}  | ${g.themTotal}\n${marks}\n\n`;
      this.scoreText.text = board;
      if (g.won) wins++; else losses++;
      await this.tween.wait(500);
    }
    this.busy = false;
    if (this.s.phase === 'gameOver') {
      this.overlayBody.text = `${wins}승 ${losses}패로 시리즈 패배.  시즌 종료.`;
      this.setNext('다시 시작', () => this.newRun());
    } else if (this.s.phase === 'storyCleared') {
      this.overlayBody.text = `${wins}승 ${losses}패.  한국시리즈 우승!  보상 +${this.s.lastReward}`;
      this.setNext('무한 모드 계속', () => { this.s.continueEndless(); this.onNext(); });
      this.showShop();
    } else {
      this.overlayBody.text = `${wins}승 ${losses}패로 시리즈 승리.  보상 +${this.s.lastReward}`;
      this.setNext('다음 시리즈', () => this.onNext());
      this.showShop();
    }
    this.refresh();
  }

  private setNext(label: string, fn: () => void) { this.nextBtn.visible = true; this.nextBtn.label = label; this.nextBtn.setHandler(fn); }
  private showShop() { for (const b of this.shopBtns) b.visible = true; this.legendPullBtn.visible = true; this.refreshShop(); }

  private refreshShop() {
    this.shopBtns.forEach((b, k) => {
      const d = this.s.shopOffer[k];
      b.visible = !!d;
      if (!d) return;
      const capBlocked = this.s.salaryUsed + PLAQUE_SALARY[d.plaque] > this.s.salaryCap;
      b.label = `${d.name}  [${PLAQUE_NAME[d.plaque]}] ${PLAQUE_COST[d.plaque]} · 연봉 ${PLAQUE_SALARY[d.plaque]}\n${d.desc}` + (capBlocked ? '\n(연봉 상한 초과)' : '');
      b.enabled = this.s.canBuy(k);
    });
    this.legendPullBtn.enabled = this.s.canPullLegend;
    this.legendPullBtn.label = `레전드 뽑기  ${LEGEND_PULL_COST}`;
    const first = this.overlayBody.text.split('\n')[0];
    this.overlayBody.text = `${first}\n예산 ${this.s.budget}   레전드 ${this.s.legendSlots.length}/${this.s.legendSlotMax}   연봉 ${this.s.salaryUsed}/${this.s.salaryCap}`;
  }

  private onBuy(k: number) {
    if (!this.s.canBuy(k)) return;
    const d = this.s.buy(k);
    this.log(`명예의 전당 영입: ${d.name}`);
    this.refreshShop(); this.refresh();
  }

  private async onPullLegend() {
    if (this.busy || !this.s.canPullLegend) return;
    this.busy = true;
    const d = this.s.pullLegend();
    this.legendPullBtn.enabled = false;
    this.overlayBody.text = '……';
    await this.tween.wait(d.plaque === 'gold' ? 1000 : d.plaque === 'silver' ? 500 : 200);
    this.overlayBody.text = `레전드 뽑기: ${d.name} [${PLAQUE_NAME[d.plaque]}]  ${d.desc}`;
    this.log(`명예의 전당 영입: ${d.name}`);
    this.busy = false;
    this.refreshShop(); this.refresh();
  }

  private onNext() {
    this.s.nextSeries();
    this.overlay.visible = false;
    this.log(this.s.isBoss ? `보스 시리즈!  ${BOSS_NAME[this.s.opp.boss]}: ${BOSS_DESC[this.s.opp.boss]}` : `${seriesName(this.s.series)}.  수입 +${this.s.incomeFor(this.s.series)}`);
    this.refresh();
  }

  /** 검증용 */
  debugBotSeries(): string {
    if (this.s.phase !== 'prep') return 'not prep: ' + this.s.phase;
    botPlaySeries(this.s, false);
    this.saveDiscovered();
    void this.showSeries(this.s.lastSeries);
    return `season${this.s.seasonNo} series${this.s.series} won=${this.s.lastSeriesWon} games=${this.s.lastSeries.length} phase=${this.s.phase} budget=${this.s.budget}`;
  }
  debugNext() { this.onNext(); }

  // ---------- 갱신 ----------

  private log(msg: string) { this.logText.text = msg; }

  refresh() {
    const s = this.s, o = s.opp;
    this.seriesText.text = (s.endless ? `시즌 ${s.seasonNo}  ` : '') + seriesName(s.series) + (s.isBoss ? '  BOSS' : '');
    this.seriesText.style.fill = s.isBoss ? COLORS.lightRed : COLORS.gold;
    const analyst = s.has('analyst');
    this.oppText.text = `${o.teamName}\n공격 ${o.offense.toFixed(0)}    선발 ${o.starterName} (${o.starterHand === 'L' ? '좌' : '우'}) 방어 ${o.starterDefense.toFixed(0)} · ${o.starterStamina}이닝\n` +
      (analyst ? `중계 방어 ${o.relief.toFixed(0)}   마무리 방어 ${o.closer.toFixed(0)}\n성향: ${o.style}` : o.boss !== 'none' ? `${BOSS_NAME[o.boss]}: ${BOSS_DESC[o.boss]}` : '중계 ???  마무리 ???\n성향: ??? (전력분석 필요)');
    const pv = s.preview();
    const chemText = pv.chems.length ? pv.chems.map((c) => '· ' + chemDef(c).name).join('\n') : '케미 없음';
    this.ourText.text = `우리 팀\n타선 공격 ${pv.offense.toFixed(0)}   선발 방어 ${pv.defense.toFixed(0)}   연승 ${s.streak}\n${chemText}`;
    this.budgetText.text = `예산  ${s.budget}`;
    this.pityText.text = `천장  타자 ${s.scout.batterPityRemaining}회 / 투수 ${s.scout.pitcherPityRemaining}회`;
    this.codexText.text = `케미 도감  ${s.discovered.size}/${CHEMS.length}`;
    this.eventText.text = s.lastEvent;
    this.salaryText.text = `연봉  ${s.salaryUsed} / 상한 ${s.salaryCap}` + (s.salaryOver > 0 ? `   초과 ${s.salaryOver}` : '') + `   (선수 ${s.playerSalary} + 레전드 ${s.legendSalary})`;
    this.salaryText.style.fill = s.salaryOver > 0 ? COLORS.lightRed : s.salaryCap - s.salaryUsed <= 3 ? COLORS.gold : COLORS.lightGreen;

    this.legendTexts.forEach((t, i) => {
      const l = s.legendSlots[i];
      const armed = this.legendArmed?.i === i && performance.now() < (this.legendArmed?.until ?? 0);
      if (l) {
        const extra = l.seriesLeft > 0 ? ` (${l.seriesLeft}시리즈 남음)` : '';
        t.text = armed ? `다시 누르면 방출  (+${Math.floor(PLAQUE_COST[l.def.plaque] / 2)} 예산)`
          : (legendActive(l) ? '' : '[비활성] ') + `${l.def.name}${extra} (연봉 ${PLAQUE_SALARY[l.def.plaque]})  ·  ${l.def.desc}`;
        t.style.fill = armed ? COLORS.lightRed : legendActive(l) ? COLORS.white : COLORS.lightRed;
      } else { t.text = i < s.legendSlotMax ? '빈 자리' : '잠김'; t.style.fill = COLORS.dim; }
      this.legendPanels[i].cursor = l ? 'pointer' : 'default';
    });

    this.cards.forEach((c, i) => {
      const p = s.get(i);
      const need = Season.slotPosition(i);
      if (!p) c.bindEmpty(need ? POSITION_NAME[need] : '');
      else c.bind(p, false, i === s.injuredLineupIndex, s.battingOrderOf(i));
    });

    const prep = s.phase === 'prep' && !this.busy;
    this.pullBatterBtn.enabled = prep && s.canPullBatter; this.pullBatterBtn.label = `타자 뽑기  -${s.batterCost}`;
    this.pullPitcherBtn.enabled = prep && s.canPullPitcher; this.pullPitcherBtn.label = `투수 뽑기  -${s.pitcherCost}`;
    this.playBtn.enabled = prep && s.canPlay;
    this.playBtn.label = s.salaryOver > 0 ? `연봉 초과 ${s.salaryOver}  (방출 필요)` : '경기 시작  (3전 2선승)';
  }

  // ---------- 생성 ----------

  private build() {
    const r = this.root;
    r.addChild(new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill(COLORS.felt));

    const addPanel = (x: number, y: number, w: number, h: number) => { const p = panel(w, h); p.position.set(x, y); r.addChild(p); return p; };
    const addText = (x: number, y: number, size: number, fill: number, opts = {}) => { const t = text('', size, fill, { lineHeight: size * 1.35, ...opts }); t.position.set(x, y); r.addChild(t); return t; };

    // 상단 패널
    addPanel(16, 16, 400, 112);
    this.seriesText = addText(26, 22, 17, COLORS.gold, { fontWeight: 'bold' });
    this.oppText = addText(26, 46, 12, COLORS.white, { wordWrap: true, wordWrapWidth: 380 });
    addPanel(426, 16, 330, 112);
    this.ourText = addText(436, 22, 12, COLORS.white, { wordWrap: true, wordWrapWidth: 310 });
    addPanel(766, 16, 240, 112);
    this.budgetText = addText(776, 22, 20, COLORS.lightBlue, { fontWeight: 'bold' });
    this.pityText = addText(776, 52, 11, COLORS.dim);
    this.codexText = addText(776, 70, 11, COLORS.dim);
    this.salaryText = addText(776, 88, 11, COLORS.lightGreen, { fontWeight: 'bold' });
    this.eventText = addText(776, 106, 11, COLORS.lightRed, { wordWrap: true, wordWrapWidth: 220 });

    // 명예의 전당
    const lx = 1016, lw = 248;
    const ll = text('명예의 전당  (두 번 누르면 방출)', 11, COLORS.dim); ll.position.set(lx, 14); r.addChild(ll);
    for (let i = 0; i < LEGEND_BASE_SLOTS + 1; i++) {
      const p = panel(lw, 30); p.position.set(lx, 28 + i * 33); r.addChild(p);
      p.eventMode = 'static';
      const idx = i;
      p.on('pointertap', () => this.onLegendClick(idx));
      this.legendPanels.push(p);
      const t = text('', 10, COLORS.white, { wordWrap: true, wordWrapWidth: lw - 12, lineHeight: 12 }); t.position.set(lx + 6, 31 + i * 33); r.addChild(t);
      this.legendTexts.push(t);
    }

    // 로그 + 힌트
    this.logText = addText(16, 142, 17, COLORS.gold, { fontWeight: 'bold' });
    const hint = text('드래그로 자리 이동 · 같은 포지션·등급 선수 위에 놓으면 육성 · 필드끼리는 타순 교환 · 아래 빨간 구역에 놓으면 방출', 11, COLORS.dim);
    hint.position.set(16, 168); r.addChild(hint);

    // 필드
    const fx = 16, fy = 196;
    const field = new Graphics();
    const dia = (x: number, y: number): [number, number] => [fx + x, fy + y];
    const home = dia(360, 395), first = dia(505, 282), second = dia(360, 198), third = dia(215, 282);
    field.moveTo(...home).lineTo(...first).lineTo(...second).lineTo(...third).closePath().stroke({ width: 2, color: 0xffffff, alpha: 0.25 });
    field.circle(fx + 360, fy + 290, 14).fill({ color: 0xc9a46a, alpha: 0.5 });
    for (const [x, y] of [first, second, third]) field.rect(x - 5, y - 5, 10, 10).fill({ color: 0xffffff, alpha: 0.5 });
    field.moveTo(...home).lineTo(fx + 40, fy + 40).moveTo(...home).lineTo(fx + 680, fy + 40).stroke({ width: 1, color: 0xffffff, alpha: 0.12 });
    r.addChild(field);
    for (let i = 0; i < LINEUP_SIZE; i++) {
      const pos = FIELDERS[i];
      const [cx, cy] = FIELD_POS[pos];
      const card = new PlayerCard(i, POSITION_NAME[pos], this.cardEvents);
      card.setHome(fx + cx, fy + cy);
      r.addChild(card); this.cards.push(card);
    }
    // 투수진 + 벤치
    const sl = text('투수진', 11, COLORS.dim); sl.position.set(740, 236); r.addChild(sl);
    for (let i = 0; i < STAFF_SIZE; i++) {
      const card = new PlayerCard(STAFF_START + i, POSITION_NAME[PITCHER_ROLES[i]], this.cardEvents);
      card.setHome(740 + CARD_W / 2 + i * (CARD_W + 10), 262 + CARD_H / 2);
      r.addChild(card); this.cards.push(card);
    }
    r.addChild(new Graphics().moveTo(740, 398).lineTo(1264, 398).stroke({ width: 1, color: 0xffffff, alpha: 0.15 }));
    const bl = text('벤치 (육성 재료 · 교체 요원)', 11, COLORS.dim); bl.position.set(740, 406); r.addChild(bl);
    for (let i = 0; i < BENCH_SIZE; i++) {
      const card = new PlayerCard(BENCH_START + i, '벤치', this.cardEvents);
      const col = i % 5, row = Math.floor(i / 5);
      const k = 0.86;
      card.baseScale = k;
      card.scale.set(k);
      card.setHome(740 + (CARD_W * k) / 2 + col * (CARD_W * k + 6), 432 + (CARD_H * k) / 2 + row * (CARD_H * k + 8));
      r.addChild(card); this.cards.push(card);
    }

    // 하단: 뽑기 2개 + 경기 시작, 가운데는 드래그 중에만 뜨는 방출 구역
    const addBtn = (x: number, w: number, label: string, color: number, fn: () => void, size = 16) => { const b = new Button(w, 46, label, color, size, fn); b.position.set(x, 662); r.addChild(b); return b; };
    this.pullBatterBtn = addBtn(16, 160, '타자 뽑기', COLORS.blue, () => this.onPullBatter());
    this.pullPitcherBtn = addBtn(186, 160, '투수 뽑기', COLORS.green, () => this.onPullPitcher());
    this.playBtn = addBtn(1004, 260, '경기 시작  (3전 2선승)', COLORS.red, () => this.onPlay());
    this.releaseZone = new Container();
    this.releaseZone.position.set(RELEASE_ZONE.x, RELEASE_ZONE.y);
    this.releaseZoneBg = new Graphics();
    this.releaseZoneText = text('여기에 놓으면 방출', 15, COLORS.white, { fontWeight: 'bold' });
    this.releaseZoneText.anchor.set(0.5); this.releaseZoneText.position.set(RELEASE_ZONE.w / 2, RELEASE_ZONE.h / 2);
    this.releaseZone.addChild(this.releaseZoneBg, this.releaseZoneText);
    this.releaseZone.visible = false;
    r.addChild(this.releaseZone);

    // 시리즈 오버레이
    this.overlay = new Container();
    const dim = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.82 });
    dim.eventMode = 'static';
    this.overlay.addChild(dim);
    const bw = 1000, bh = 600, bx = (DESIGN_W - bw) / 2, by = (DESIGN_H - bh) / 2;
    this.overlay.addChild(new Graphics().roundRect(bx, by, bw, bh, 10).fill(0x1e2a33));
    this.overlayTitle = text('', 24, COLORS.gold, { fontWeight: 'bold' }); this.overlayTitle.anchor.set(0.5, 0); this.overlayTitle.position.set(DESIGN_W / 2, by + 14); this.overlay.addChild(this.overlayTitle);
    const sb = panel(960, 270, 0x000000, 0.4); sb.position.set(bx + 20, by + 56); this.overlay.addChild(sb);
    this.scoreText = text('', 14, COLORS.white, { fontFamily: 'Menlo, "SF Mono", Consolas, monospace', lineHeight: 19 }); this.scoreText.position.set(bx + 32, by + 66); this.overlay.addChild(this.scoreText);
    this.overlayBody = text('', 17, COLORS.white, { align: 'center', lineHeight: 24 }); this.overlayBody.anchor.set(0.5, 0); this.overlayBody.position.set(DESIGN_W / 2, by + 336); this.overlay.addChild(this.overlayBody);
    for (let k = 0; k < 3; k++) {
      const b = new Button(220, 76, '', COLORS.blue, 12, () => this.onBuy(k));
      b.position.set(bx + 20 + k * 232, by + 396);
      this.overlay.addChild(b); this.shopBtns.push(b);
    }
    this.legendPullBtn = new Button(200, 76, '레전드 뽑기', COLORS.pink, 14, () => void this.onPullLegend());
    this.legendPullBtn.position.set(bx + 20 + 3 * 232, by + 396); this.overlay.addChild(this.legendPullBtn);
    this.nextBtn = new Button(260, 50, '다음', COLORS.green, 18);
    this.nextBtn.position.set(DESIGN_W / 2 - 130, by + bh - 70); this.overlay.addChild(this.nextBtn);
    this.overlay.visible = false;
    r.addChild(this.overlay);

    // 스카우트 슬롯 오버레이
    this.slotOverlay = new Container();
    const dim2 = new Graphics().rect(0, 0, DESIGN_W, DESIGN_H).fill({ color: 0x000000, alpha: 0.8 });
    dim2.eventMode = 'static';
    this.slotOverlay.addChild(dim2);
    const sw = 560, sh = 560, sx = (DESIGN_W - sw) / 2, sy = (DESIGN_H - sh) / 2;
    this.slotOverlay.addChild(new Graphics().roundRect(sx, sy, sw, sh, 12).fill(0x1e2a33).stroke({ width: 3, color: COLORS.gold, alpha: 0.6 }));
    this.slotTitle = text('', 22, COLORS.gold, { fontWeight: 'bold' }); this.slotTitle.anchor.set(0.5, 0); this.slotTitle.position.set(DESIGN_W / 2, sy + 14); this.slotOverlay.addChild(this.slotTitle);
    const gridW = 3 * CELL_W + 2 * 12, gx = (DESIGN_W - gridW) / 2, gy = sy + 56;
    this.slotLines = new Graphics();
    for (let i = 0; i < 9; i++) {
      const c = new SlotCell();
      c.position.set(gx + (i % 3) * (CELL_W + 12), gy + Math.floor(i / 3) * (CELL_H + 12));
      this.slotOverlay.addChild(c); this.slotCells.push(c);
    }
    this.slotOverlay.addChild(this.slotLines);
    const rule = text('같은 등급 3개가 모인 줄마다 1명 영입 · 같은 포지션 3개 줄은 잭팟 (한 등급 승급)', 11, COLORS.dim);
    rule.anchor.set(0.5, 0); rule.position.set(DESIGN_W / 2, gy + 3 * CELL_H + 2 * 12 + 8); this.slotOverlay.addChild(rule);
    this.slotResult = text('', 15, COLORS.white, { align: 'center', wordWrap: true, wordWrapWidth: sw - 40, lineHeight: 21, fontWeight: 'bold' });
    this.slotResult.anchor.set(0.5, 0); this.slotResult.position.set(DESIGN_W / 2, gy + 3 * CELL_H + 2 * 12 + 30); this.slotOverlay.addChild(this.slotResult);
    this.slotOk = new Button(200, 46, '확인', COLORS.green, 18);
    this.slotOk.position.set(DESIGN_W / 2 - 100, sy + sh - 62); this.slotOverlay.addChild(this.slotOk);
    this.slotOverlay.visible = false;
    r.addChild(this.slotOverlay);

    // 드래그 전역 이벤트
    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointermove', (e) => this.onDragMove(e));
    this.app.stage.on('pointerup', (e) => this.onDragEnd(e));
    this.app.stage.on('pointerupoutside', (e) => this.onDragEnd(e));
  }
}
