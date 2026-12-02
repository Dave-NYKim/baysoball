import { Container, Graphics, Text, type FederatedPointerEvent } from 'pixi.js';
import { Grade, POSITION_NAME, tagName, isPitcher, type Player } from '../core/player';
import { text, COLORS } from './widgets';

export const CARD_W = 104, CARD_H = 120;
export type Highlight = 'none' | 'swap' | 'order' | 'promote';

/** 디아2 색: 노멀 흰색, 매직 파랑, 레어 노랑, 유니크 황금 */
export const gradeColor = (g: Grade) =>
  g === Grade.Normal ? 0xf0f0f0 : g === Grade.Special ? 0x4a7bff : g === Grade.Rare ? 0xf2d44a : 0xd9a520;

/** 등급 띠 위 글자색: 밝은 띠(노멀·레어)는 어두운 글자 */
export const gradeTextColor = (g: Grade) => (g === Grade.Normal || g === Grade.Rare ? 0x222222 : 0xffffff);

export interface CardEvents {
  onTap: (c: PlayerCard) => void;
  onDragStart: (c: PlayerCard, e: FederatedPointerEvent) => void;
}

/** 로스터 슬롯 카드. pivot이 가운데라 scale 연출이 중심에서 퍼진다. */
export class PlayerCard extends Container {
  private bg = new Graphics();
  private band = new Graphics();
  private ring = new Graphics();
  private tagPill = new Graphics();
  private posText: Text;
  private nameText: Text;
  private stars: Text;
  private statLabels: Text[] = [];
  private statValues: Text[] = [];
  private tag: Text;
  private order: Text;
  private emptyLabel: Text;
  private slotLabel: Text;
  homeX = 0; homeY = 0;
  /** 벤치처럼 작게 그리는 카드의 기준 스케일 */
  baseScale = 1;
  hasPlayer = false;

  constructor(public readonly slot: number, slotLabel: string, private events: CardEvents) {
    super();
    this.pivot.set(CARD_W / 2, CARD_H / 2);
    this.addChild(this.ring, this.bg, this.band);

    // 포지션: 맨 위 색 띠에 크게
    this.posText = text('', 14, COLORS.white, { fontWeight: 'bold' });
    this.posText.anchor.set(0, 0.5); this.posText.position.set(8, 12);
    // 이름
    this.nameText = text('', 14, 0x111111, { fontWeight: 'bold' });
    this.nameText.anchor.set(0, 0.5); this.nameText.position.set(8, 36);
    // 등급 = 별 개수
    this.stars = text('', 12, 0xffffff, { fontWeight: 'bold', letterSpacing: 1 });
    this.stars.anchor.set(0, 0.5); this.stars.position.set(8, 53);
    // 능력치 2x2: 라벨 작게, 숫자 크게
    const cols = [8, 56], rows = [70, 90];
    for (let i = 0; i < 4; i++) {
      const l = text('', 9, 0x7a7a7a); l.anchor.set(0, 0.5); l.position.set(cols[i % 2], rows[Math.floor(i / 2)] + 1);
      const v = text('', 14, 0x111111, { fontWeight: 'bold' }); v.anchor.set(0, 0.5); v.position.set(cols[i % 2] + 22, rows[Math.floor(i / 2)]);
      this.statLabels.push(l); this.statValues.push(v);
    }
    // 특성 알약
    this.tag = text('', 10, COLORS.white, { fontWeight: 'bold' });
    this.tag.anchor.set(0.5); this.tag.position.set(CARD_W / 2, CARD_H - 10);

    this.order = text('', 11, COLORS.white, { fontWeight: 'bold' }); this.order.anchor.set(0, 1); this.order.position.set(2, -2);
    this.slotLabel = text(slotLabel, 10, COLORS.dim); this.slotLabel.anchor.set(1, 1); this.slotLabel.position.set(CARD_W - 2, -2);
    this.emptyLabel = text('빈 자리', 12, 0xffffff, { align: 'center' }); this.emptyLabel.alpha = 0.4; this.emptyLabel.anchor.set(0.5); this.emptyLabel.position.set(CARD_W / 2, CARD_H / 2);
    this.addChild(this.posText, this.nameText, this.stars, ...this.statLabels, ...this.statValues, this.tagPill, this.tag, this.order, this.slotLabel, this.emptyLabel);

    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointerdown', (e) => { if (this.hasPlayer) this.events.onDragStart(this, e); });
    this.on('pointertap', () => this.events.onTap(this));
  }

  setHome(x: number, y: number) { this.homeX = x; this.homeY = y; this.position.set(x, y); }
  goHome() { this.position.set(this.homeX, this.homeY); this.scale.set(this.baseScale); }

  setHighlight(h: Highlight, dimOthers: boolean) {
    this.ring.clear();
    if (h !== 'none') {
      const color = h === 'promote' ? COLORS.pink : h === 'order' ? COLORS.lightBlue : COLORS.gold;
      this.ring.roundRect(-5, -5, CARD_W + 10, CARD_H + 10, 9).stroke({ width: 4, color, alpha: 0.95 });
    }
    this.alpha = dimOthers && h === 'none' ? 0.45 : 1;
  }

  bindEmpty(positionLabel: string) {
    this.hasPlayer = false;
    this.band.clear();
    this.tagPill.clear();
    this.posText.text = ''; this.nameText.text = ''; this.stars.text = ''; this.tag.text = ''; this.order.text = '';
    for (const t of this.statLabels) t.text = '';
    for (const t of this.statValues) t.text = '';
    this.emptyLabel.visible = true;
    this.emptyLabel.text = positionLabel ? `${positionLabel}\n빈 자리` : '빈 자리';
    this.bg.clear().roundRect(0, 0, CARD_W, CARD_H, 6).fill({ color: 0x000000, alpha: 0.3 }).stroke({ width: 1.5, color: 0xffffff, alpha: 0.25 });
    this.cursor = 'default';
  }

  bind(p: Player, selected: boolean, injured: boolean, orderNo: number) {
    this.hasPlayer = true;
    this.cursor = 'grab';
    this.emptyLabel.visible = false;
    const gc = gradeColor(p.grade);
    const bgColor = selected ? 0xfff7cc : injured ? 0xd9cccc : p.grade === Grade.Elite ? 0xfff3d1 : p.grade === Grade.Rare ? 0xfffbe6 : 0xffffff;
    // 테두리는 등급색. 노멀은 옅은 회색
    const stroke = selected ? { width: 3, color: COLORS.gold } : p.grade === Grade.Normal ? { width: 1.5, color: 0x000000, alpha: 0.35 } : { width: 2.5, color: gc };
    this.bg.clear().roundRect(0, 0, CARD_W, CARD_H, 6).fill(bgColor).stroke(stroke);
    this.band.clear().roundRect(0, 0, CARD_W, 24, 6).fill(gc).rect(0, 14, CARD_W, 10).fill(gc);
    this.posText.text = POSITION_NAME[p.position] + (isPitcher(p) ? (p.hand === 'L' ? ' · 좌완' : ' · 우완') : '');
    this.posText.style.fill = gradeTextColor(p.grade);
    this.nameText.text = p.name;
    this.nameText.style.fill = injured ? 0x991111 : 0x111111;
    this.stars.text = '★'.repeat(p.grade + 1) + '☆'.repeat(3 - p.grade);
    this.stars.style.fill = gc;
    this.stars.style.stroke = { color: p.grade === Grade.Normal ? 0x555555 : 0x3a2a00, width: p.grade === Grade.Normal ? 1.5 : 1 };

    const labels = isPitcher(p) ? ['구위', '제구', '체력', '손'] : ['컨택', '파워', '주루', '수비'];
    const values = isPitcher(p)
      ? [String(p.stuff), String(p.control), `${p.stamina}이닝`, p.hand === 'L' ? '좌' : '우']
      : [String(p.contact), String(p.power), String(p.speed), String(p.defense)];
    for (let i = 0; i < 4; i++) { this.statLabels[i].text = labels[i]; this.statValues[i].text = values[i]; }

    const tagStr = injured ? '부상 결장' : tagName(p);
    this.tag.text = tagStr;
    this.tagPill.clear();
    if (tagStr) {
      const w = Math.max(40, this.tag.width + 14);
      this.tagPill.roundRect(CARD_W / 2 - w / 2, CARD_H - 18, w, 16, 8).fill(injured ? 0xcc3333 : COLORS.pink);
    }
    this.order.text = orderNo > 0 ? `${orderNo}번` : '';
  }
}
