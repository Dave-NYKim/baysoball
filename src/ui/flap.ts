import { Container, Graphics, Text } from 'pixi.js';
import { text } from './widgets';

export interface FlapValue { label: string; color: number; textColor?: number }

/**
 * 수동 전광판 플랩 한 칸. 값 목록을 촤르륵 넘기다가 목표에서 멈춘다.
 * 플립은 세로 스쿼시로 흉내 낸다 (위판이 접혔다 펴지는 느낌).
 */
export class Flap extends Container {
  private bg = new Graphics();
  private face = new Container();
  private faceBg = new Graphics();
  private labelText: Text;
  private hinge = new Graphics();
  private current = 0;
  constructor(public w: number, public h: number, private values: FlapValue[], fontSize = 20) {
    super();
    this.bg.roundRect(0, 0, w, h, 6).fill(0x111111).stroke({ width: 2, color: 0x000000, alpha: 0.6 });
    this.addChild(this.bg);
    this.face.position.set(0, h / 2);
    this.face.pivot.set(0, h / 2);
    this.labelText = text('', fontSize, 0xffffff, { fontWeight: 'bold' }); this.labelText.anchor.set(0.5); this.labelText.position.set(w / 2, h / 2);
    this.face.addChild(this.faceBg, this.labelText);
    this.addChild(this.face);
    this.hinge.rect(0, h / 2 - 1, w, 2).fill({ color: 0x000000, alpha: 0.6 });
    this.addChild(this.hinge);
    this.show(0);
  }
  get valueIndex() { return this.current; }
  show(i: number) {
    this.current = ((i % this.values.length) + this.values.length) % this.values.length;
    const v = this.values[this.current];
    this.faceBg.clear().roundRect(3, 3, this.w - 6, this.h - 6, 5).fill(v.color);
    this.labelText.text = v.label; this.labelText.style.fill = v.textColor ?? 0xffffff;
  }
  /** 한 번 넘기기 (스쿼시 애니메이션은 호출 쪽 틱으로 진행) */
  setSquash(k: number) { this.face.scale.y = Math.max(0.05, Math.abs(Math.cos(k * Math.PI))); }
  resetSquash() { this.face.scale.y = 1; }
  blank() { this.faceBg.clear().roundRect(3, 3, this.w - 6, this.h - 6, 5).fill(0x1b1b1b); this.labelText.text = ''; }
}
