import { Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Grade, POSITION_NAME, STYLE_NAME, MAX_STARS, stylesOf, salaryOf, type Batter } from '../core/cards';
import { PASSIVES } from '../core/passives';
import type { TacticDef } from '../core/tactics';
import { text, COLORS } from './widgets';

export const CARD_W = 104, CARD_H = 134;
export const PCARD_W = 148, PCARD_H = 66;

/** 희귀도 색: 노멀 흰 / 매직 파랑 / 레어 노랑 / 유니크 황금 */
export const gradeColor = (g: Grade) => g === Grade.Normal ? 0xf0f0f0 : g === Grade.Magic ? 0x4a7bff : g === Grade.Rare ? 0xf2d44a : 0xd9a520;
export const gradeTextColor = (g: Grade) => (g === Grade.Normal || g === Grade.Rare ? 0x222222 : 0xffffff);
export const STYLE_COLOR = { slugger: 0xc9453b, contact: 0x2e9e5b, speed: 0x2f6fdb, eye: 0x8a4fc9, glove: 0x6b7280 } as const;

export interface DragEvents { onDragStart: (c: Container, e: FederatedPointerEvent) => void; onTap?: (c: Container) => void }

/** 별 5칸 그리기 */
function drawStars(g: Graphics, x: number, y: number, n: number, size = 5, gap = 12, full = 0xf5c542) {
  g.clear();
  for (let i = 0; i < MAX_STARS; i++) {
    const cx = x + i * gap;
    const filled = i < n;
    g.star(cx, y, 5, size, size * 0.45).fill({ color: filled ? full : 0x000000, alpha: filled ? 1 : 0.15 }).stroke({ width: 1, color: filled ? 0x8a6a00 : 0x000000, alpha: filled ? 0.8 : 0.3 });
  }
}

export class BatterCard extends Container {
  private bg = new Graphics(); private band = new Graphics(); private ring = new Graphics(); private pills = new Graphics(); private starsG = new Graphics();
  private posText: Text; private handText: Text; private rarityText: Text; private passiveText: Text; private salaryText: Text; private gaugeG = new Graphics();
  private styleTexts: Text[] = []; private orderText: Text; private emptyText: Text;
  batter: Batter | null = null;
  baseScale = 1; homeX = 0; homeY = 0; index = -1;

  constructor(events?: DragEvents) {
    super();
    this.pivot.set(CARD_W / 2, CARD_H / 2);
    this.addChild(this.ring, this.bg, this.band);
    this.posText = text('', 18, 0xffffff, { fontWeight: 'bold' }); this.posText.anchor.set(0, 0.5); this.posText.position.set(8, 15);
    this.handText = text('', 11, 0xffffff, { fontWeight: 'bold' }); this.handText.anchor.set(1, 0.5); this.handText.position.set(CARD_W - 8, 15);
    this.rarityText = text('', 11, 0x777777, { fontWeight: 'bold' }); this.rarityText.anchor.set(0.5, 0.5); this.rarityText.position.set(CARD_W / 2, 44);
    this.passiveText = text('', 9.5, 0x333333, { fontWeight: 'bold', wordWrap: true, wordWrapWidth: CARD_W - 10, lineHeight: 11, align: 'center' }); this.passiveText.anchor.set(0.5, 0); this.passiveText.position.set(CARD_W / 2, 64);
    this.salaryText = text('', 10, 0xffffff, { fontWeight: 'bold' }); this.salaryText.anchor.set(1, 0); this.salaryText.position.set(CARD_W - 3, -14);
    for (let i = 0; i < 3; i++) { const t = text('', 11, 0xffffff, { fontWeight: 'bold' }); t.anchor.set(0.5); this.styleTexts.push(t); }
    this.orderText = text('', 12, COLORS.gold, { fontWeight: 'bold' }); this.orderText.anchor.set(0.5, 1); this.orderText.position.set(CARD_W / 2, -3);
    this.emptyText = text('', 12, 0xffffff, { align: 'center' }); this.emptyText.alpha = 0.4; this.emptyText.anchor.set(0.5); this.emptyText.position.set(CARD_W / 2, CARD_H / 2);
    this.addChild(this.posText, this.handText, this.rarityText, this.starsG, this.gaugeG, this.passiveText, this.salaryText, this.pills, ...this.styleTexts, this.orderText, this.emptyText);
    if (events) {
      this.eventMode = 'static'; this.cursor = 'grab';
      this.on('pointerdown', (e) => { if (this.batter) events.onDragStart(this, e); });
      this.on('pointertap', () => events.onTap?.(this));
    }
  }
  setHome(x: number, y: number) { this.homeX = x; this.homeY = y; this.position.set(x, y); }
  goHome() { this.position.set(this.homeX, this.homeY); this.scale.set(this.baseScale); }
  setRing(color: number | null) { this.ring.clear(); if (color !== null) this.ring.roundRect(-5, -5, CARD_W + 10, CARD_H + 10, 9).stroke({ width: 4, color, alpha: 0.95 }); }
  setOrder(n: number) { this.orderText.text = n > 0 ? `${n}번` : ''; }
  setOrderLabel(t: string) { this.orderText.text = t; }

  bindEmpty(label = '') {
    this.batter = null; this.band.clear(); this.pills.clear(); this.starsG.clear(); this.gaugeG.clear();
    this.posText.text = ''; this.handText.text = ''; this.rarityText.text = ''; this.passiveText.text = ''; this.salaryText.text = '';
    for (const t of this.styleTexts) t.text = '';
    this.emptyText.visible = true; this.emptyText.text = label;
    this.bg.clear().roundRect(0, 0, CARD_W, CARD_H, 6).fill({ color: 0x000000, alpha: 0.3 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 });
    this.alpha = 1;
  }

  bind(b: Batter, opts: { selected?: boolean; dim?: boolean } = {}) {
    this.batter = b; this.emptyText.visible = false;
    const gc = gradeColor(b.grade);
    const full = b.stars >= MAX_STARS;
    const bgColor = opts.selected ? 0xfff7cc : full ? 0xfff1c2 : b.grade === Grade.Unique ? 0xfff6dd : 0xffffff;
    const stroke = opts.selected ? { width: 3, color: COLORS.gold } : full ? { width: 3, color: 0xf5c542 } : b.grade === Grade.Normal ? { width: 1.5, color: 0x000000, alpha: 0.35 } : { width: 2.5, color: gc };
    this.bg.clear().roundRect(0, 0, CARD_W, CARD_H, 6).fill(bgColor).stroke(stroke);
    this.band.clear().roundRect(0, 0, CARD_W, 30, 6).fill(gc).rect(0, 18, CARD_W, 12).fill(gc);
    this.posText.text = POSITION_NAME[b.position]; this.posText.style.fill = gradeTextColor(b.grade);
    this.handText.text = b.hand === 'L' ? '좌타' : '우타'; this.handText.style.fill = gradeTextColor(b.grade);
    this.rarityText.text = '';
    drawStars(this.starsG, 17, 50, b.stars, 7, 17);
    // 별 게이지 (별 줄 아래 가는 바)
    this.gaugeG.clear().roundRect(8, 58, CARD_W - 16, 3, 1.5).fill({ color: 0x000000, alpha: 0.15 });
    if (b.gauge > 0 && b.stars < MAX_STARS) this.gaugeG.roundRect(8, 58, (CARD_W - 16) * Math.min(1, b.gauge), 3, 1.5).fill(0xf5c542);
    const pd = PASSIVES[b.passive];
    this.passiveText.text = `${pd.name}: ${pd.desc(b.grade)}`;
    this.salaryText.text = `연봉 ${salaryOf(b)}`;
    // 스타일 알약 1~3개
    this.pills.clear();
    const styles = stylesOf(b);
    const rows = styles.length === 3 ? 2 : 1;
    const pw = styles.length === 1 ? 70 : 44, gap = 4;
    styles.forEach((st, i) => {
      const inRow = styles.length === 3 ? (i < 2 ? 2 : 1) : styles.length;
      const row = styles.length === 3 && i === 2 ? 1 : 0;
      const idx = styles.length === 3 && i === 2 ? 0 : i;
      const total = inRow * pw + (inRow - 1) * gap;
      const x = CARD_W / 2 - total / 2 + idx * (pw + gap);
      const y = rows === 2 ? CARD_H - 40 + row * 20 : CARD_H - 22;
      this.pills.roundRect(x, y, pw, 17, 8).fill(STYLE_COLOR[st]);
      this.styleTexts[i].text = STYLE_NAME[st]; this.styleTexts[i].position.set(x + pw / 2, y + 8.5);
    });
    for (let i = styles.length; i < 3; i++) this.styleTexts[i].text = '';
    this.alpha = opts.dim ? 0.45 : 1;
  }
}

/** 작전카드 (조커). 이름 + 설명 + 가격 */
export class TacticCard extends Container {
  private bg = new Graphics(); private nameText: Text; private descText: Text; private tagText: Text; private emptyText: Text;
  tactic: TacticDef | null = null; index = -1;
  constructor(onTap?: (c: TacticCard) => void) {
    super();
    this.addChild(this.bg);
    this.nameText = text('', 13, 0xffffff, { fontWeight: 'bold' }); this.nameText.position.set(8, 6);
    this.tagText = text('', 9, COLORS.dim); this.tagText.anchor.set(1, 0); this.tagText.position.set(PCARD_W - 6, 8);
    this.descText = text('', 10, 0xdddddd, { wordWrap: true, wordWrapWidth: PCARD_W - 14, lineHeight: 12.5 }); this.descText.position.set(8, 26);
    this.emptyText = text('', 11, 0xffffff); this.emptyText.alpha = 0.4; this.emptyText.anchor.set(0.5); this.emptyText.position.set(PCARD_W / 2, PCARD_H / 2);
    this.addChild(this.nameText, this.tagText, this.descText, this.emptyText);
    if (onTap) { this.eventMode = 'static'; this.cursor = 'pointer'; this.on('pointertap', () => onTap(this)); }
  }
  bindEmpty(label: string) { this.tactic = null; this.nameText.text = ''; this.descText.text = ''; this.tagText.text = ''; this.emptyText.visible = true; this.emptyText.text = label; this.bg.clear().roundRect(0, 0, PCARD_W, PCARD_H, 6).fill({ color: 0x000000, alpha: 0.3 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 }); }
  bind(t: TacticDef, opts: { selected?: boolean } = {}) {
    this.tactic = t; this.emptyText.visible = false;
    const col = t.tier === 'rare' ? 0x8a4fc9 : t.tier === 'uncommon' ? 0x2f6fdb : 0x3a5a4a;
    this.bg.clear().roundRect(0, 0, PCARD_W, PCARD_H, 6).fill(col).stroke(opts.selected ? { width: 3, color: COLORS.gold } : { width: 1.5, color: 0xffffff, alpha: 0.35 });
    this.nameText.text = t.name; this.tagText.text = `${t.group} · ${t.tier === 'rare' ? '희귀' : t.tier === 'uncommon' ? '고급' : '일반'}`; this.descText.text = t.desc;
  }
}

