import { Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Grade, POSITION_NAME, STYLE_NAME, ROLE_NAME, MAX_STARS, stylesOf, type Batter, type Pitcher } from '../core/cards';
import { passiveName, passiveDesc, type CoachDef } from '../core/staff';
import { text, COLORS } from './widgets';

export const CARD_W = 104, CARD_H = 120;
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
  private posText: Text; private handText: Text; private rarityText: Text;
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
    for (let i = 0; i < 3; i++) { const t = text('', 11, 0xffffff, { fontWeight: 'bold' }); t.anchor.set(0.5); this.styleTexts.push(t); }
    this.orderText = text('', 12, COLORS.gold, { fontWeight: 'bold' }); this.orderText.anchor.set(0.5, 1); this.orderText.position.set(CARD_W / 2, -3);
    this.emptyText = text('', 12, 0xffffff, { align: 'center' }); this.emptyText.alpha = 0.4; this.emptyText.anchor.set(0.5); this.emptyText.position.set(CARD_W / 2, CARD_H / 2);
    this.addChild(this.posText, this.handText, this.rarityText, this.starsG, this.pills, ...this.styleTexts, this.orderText, this.emptyText);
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
    this.batter = null; this.band.clear(); this.pills.clear(); this.starsG.clear();
    this.posText.text = ''; this.handText.text = ''; this.rarityText.text = '';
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
      const y = rows === 2 ? CARD_H - 40 + row * 20 : CARD_H - 34;
      this.pills.roundRect(x, y, pw, 17, 8).fill(STYLE_COLOR[st]);
      this.styleTexts[i].text = STYLE_NAME[st]; this.styleTexts[i].position.set(x + pw / 2, y + 8.5);
    });
    for (let i = styles.length; i < 3; i++) this.styleTexts[i].text = '';
    this.alpha = opts.dim ? 0.45 : 1;
  }
}

export class PitcherCard extends Container {
  private bg = new Graphics(); private band = new Graphics(); private ring = new Graphics(); private starsG = new Graphics();
  private head: Text; private nameText: Text; private passiveText: Text; private statText: Text; private badge: Text; private emptyText: Text;
  pitcher: Pitcher | null = null; index = -1;

  constructor(onTap?: (c: PitcherCard) => void) {
    super();
    this.addChild(this.ring, this.bg, this.band);
    this.head = text('', 11, 0xffffff, { fontWeight: 'bold' }); this.head.anchor.set(0, 0.5); this.head.position.set(6, 10);
    this.badge = text('', 10, 0xffffff, { fontWeight: 'bold' }); this.badge.anchor.set(1, 0.5); this.badge.position.set(PCARD_W - 6, 10);
    this.nameText = text('', 13, 0x111111, { fontWeight: 'bold' }); this.nameText.anchor.set(0, 0.5); this.nameText.position.set(6, 29);
    this.passiveText = text('', 9.5, COLORS.pink, { fontWeight: 'bold' }); this.passiveText.anchor.set(0, 0.5); this.passiveText.position.set(6, 43);
    this.statText = text('', 9, 0x555555); this.statText.anchor.set(0, 0.5); this.statText.position.set(6, 56);
    this.emptyText = text('', 11, 0xffffff); this.emptyText.alpha = 0.4; this.emptyText.anchor.set(0.5); this.emptyText.position.set(PCARD_W / 2, PCARD_H / 2);
    this.addChild(this.head, this.badge, this.nameText, this.starsG, this.passiveText, this.statText, this.emptyText);
    if (onTap) { this.eventMode = 'static'; this.cursor = 'pointer'; this.on('pointertap', () => onTap(this)); }
  }
  setRing(color: number | null) { this.ring.clear(); if (color !== null) this.ring.roundRect(-4, -4, PCARD_W + 8, PCARD_H + 8, 8).stroke({ width: 3, color, alpha: 0.95 }); }
  bindEmpty(label: string) {
    this.pitcher = null; this.band.clear(); this.starsG.clear();
    this.head.text = ''; this.badge.text = ''; this.nameText.text = ''; this.passiveText.text = ''; this.statText.text = '';
    this.emptyText.visible = true; this.emptyText.text = label;
    this.bg.clear().roundRect(0, 0, PCARD_W, PCARD_H, 6).fill({ color: 0x000000, alpha: 0.3 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 });
  }
  bind(p: Pitcher, opts: { badge?: string; selected?: boolean; noFatigue?: boolean } = {}) {
    this.pitcher = p; this.emptyText.visible = false;
    const gc = gradeColor(p.grade);
    this.bg.clear().roundRect(0, 0, PCARD_W, PCARD_H, 6).fill(opts.selected ? 0xfff7cc : 0xffffff).stroke(opts.selected ? { width: 3, color: COLORS.gold } : p.grade === Grade.Normal ? { width: 1.5, color: 0x000000, alpha: 0.35 } : { width: 2.5, color: gc });
    this.band.clear().roundRect(0, 0, PCARD_W, 20, 6).fill(gc).rect(0, 12, PCARD_W, 8).fill(gc);
    this.head.text = `${ROLE_NAME[p.role]} · ${p.hand === 'L' ? '좌완' : '우완'}`; this.head.style.fill = gradeTextColor(p.grade);
    this.badge.text = opts.badge ?? ''; this.badge.style.fill = gradeTextColor(p.grade);
    this.nameText.text = passiveName(p);
    drawStars(this.starsG, PCARD_W - 56, 29, p.stars, 4, 10);
    this.passiveText.text = passiveDesc(p);
    const eff = p.stamina - (opts.noFatigue ? 0 : p.fatigue);
    this.statText.text = `체력 ${eff}이닝` + (p.fatigue > 0 && !opts.noFatigue ? ` (피로)` : '');
    this.statText.style.fill = p.fatigue > 0 && !opts.noFatigue ? 0xaa3333 : 0x555555;
  }
}

export class CoachCard extends Container {
  private bg = new Graphics(); private nameText: Text; private descText: Text; private emptyText: Text;
  coach: CoachDef | null = null;
  constructor(onTap?: (c: CoachCard) => void) {
    super();
    this.addChild(this.bg);
    this.nameText = text('', 11, 0xffffff, { fontWeight: 'bold' }); this.nameText.position.set(6, 3);
    this.descText = text('', 9, COLORS.dim, { wordWrap: true, wordWrapWidth: PCARD_W - 12, lineHeight: 10.5 }); this.descText.position.set(6, 17);
    this.emptyText = text('', 10, 0xffffff); this.emptyText.alpha = 0.4; this.emptyText.anchor.set(0.5); this.emptyText.position.set(PCARD_W / 2, 20);
    this.addChild(this.nameText, this.descText, this.emptyText);
    if (onTap) { this.eventMode = 'static'; this.cursor = 'pointer'; this.on('pointertap', () => onTap(this)); }
  }
  bindEmpty(label: string) { this.coach = null; this.nameText.text = ''; this.descText.text = ''; this.emptyText.visible = true; this.emptyText.text = label; this.bg.clear().roundRect(0, 0, PCARD_W, 40, 6).fill({ color: 0x000000, alpha: 0.3 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 }); }
  bind(c: CoachDef, extra = '') { this.coach = c; this.emptyText.visible = false; this.nameText.text = c.name + (extra ? `  ${extra}` : ''); this.descText.text = c.passive + (c.call ? ` · ${c.call.name}` : ''); this.bg.clear().roundRect(0, 0, PCARD_W, 40, 6).fill({ color: 0x24433a }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.3 }); }
}
