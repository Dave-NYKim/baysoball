import { Container, Graphics, Text } from 'pixi.js';
import { Grade, POSITION_NAME, type Player, type Position } from '../core/player';
import { gradeColor, gradeTextColor } from './playerCard';
import { text } from './widgets';

export const CELL_W = 150, CELL_H = 104;

/** 스카우트 슬롯의 한 칸. 선수 미니 카드. */
export class SlotCell extends Container {
  private bg = new Graphics();
  private band = new Graphics();
  private ring = new Graphics();
  private pos: Text;
  private nameText: Text;
  private stars: Text;

  constructor() {
    super();
    this.addChild(this.ring, this.bg, this.band);
    this.pos = text('', 15, 0xffffff, { fontWeight: 'bold' }); this.pos.anchor.set(0, 0.5); this.pos.position.set(10, 14);
    this.nameText = text('', 16, 0x111111, { fontWeight: 'bold' }); this.nameText.anchor.set(0, 0.5); this.nameText.position.set(10, 48);
    this.stars = text('', 16, 0xffffff, { fontWeight: 'bold', letterSpacing: 2 }); this.stars.anchor.set(0, 0.5); this.stars.position.set(10, 78);
    this.addChild(this.pos, this.nameText, this.stars);
  }

  /** 돌아가는 중: 임의 심볼 */
  showFake(position: Position, grade: Grade) {
    this.draw(grade, POSITION_NAME[position], '', false);
    this.alpha = 0.7;
  }

  show(p: Player) {
    this.draw(p.grade, POSITION_NAME[p.position] + (p.position === 'SP' || p.position === 'RP' || p.position === 'CP' ? (p.hand === 'L' ? ' · 좌완' : ' · 우완') : ''), p.name, true);
    this.alpha = 1;
  }

  private draw(grade: Grade, posLabel: string, name: string, real: boolean) {
    const gc = gradeColor(grade);
    this.bg.clear().roundRect(0, 0, CELL_W, CELL_H, 8).fill(real ? 0xffffff : 0xdddddd).stroke(grade === Grade.Normal ? { width: 1.5, color: 0x000000, alpha: 0.3 } : { width: 2.5, color: gc });
    this.band.clear().roundRect(0, 0, CELL_W, 28, 8).fill(gc).rect(0, 16, CELL_W, 12).fill(gc);
    this.pos.text = posLabel; this.pos.style.fill = gradeTextColor(grade);
    this.nameText.text = name;
    this.stars.text = '★'.repeat(grade + 1) + '☆'.repeat(3 - grade);
    this.stars.style.fill = gc;
    this.stars.style.stroke = { color: grade === Grade.Normal ? 0x555555 : 0x3a2a00, width: grade === Grade.Normal ? 1.5 : 1 };
  }

  setRing(color: number | null) {
    this.ring.clear();
    if (color !== null) this.ring.roundRect(-5, -5, CELL_W + 10, CELL_H + 10, 11).stroke({ width: 5, color, alpha: 0.95 });
  }
}
