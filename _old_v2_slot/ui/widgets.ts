import { Container, Graphics, Text, type TextStyleOptions, type Application } from 'pixi.js';

export const FONT = '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "Pretendard", sans-serif';
export const COLORS = {
  felt: 0x1b3a2a, panel: 0x000000, gold: 0xf5c542, white: 0xffffff, dim: 0xb8c4bd,
  blue: 0x2f6fdb, green: 0x2e9e5b, red: 0xc9453b, pink: 0xb5407a, gray: 0x8a8f98, elite: 0xd4a017,
  lightBlue: 0x7bc8ff, lightRed: 0xff7b7b, lightGreen: 0x7be495,
};

export function text(str: string, size: number, fill: number, opts: Partial<TextStyleOptions> = {}): Text {
  return new Text({
    text: str,
    style: { fontFamily: FONT, fontSize: size, fill, ...opts },
  });
}

export function panel(w: number, h: number, color = COLORS.panel, alpha = 0.45, radius = 6): Graphics {
  return new Graphics().roundRect(0, 0, w, h, radius).fill({ color, alpha });
}

/** 단순 버튼. 배경 + 가운데 글자. */
export class Button extends Container {
  private bg: Graphics;
  private labelText: Text;
  private _enabled = true;
  constructor(public w: number, public h: number, label: string, private color: number, fontSize = 18, private onClick?: () => void) {
    super();
    this.bg = new Graphics();
    this.addChild(this.bg);
    this.labelText = text(label, fontSize, COLORS.white, { fontWeight: 'bold', align: 'center', wordWrap: true, wordWrapWidth: w - 12 });
    this.labelText.anchor.set(0.5);
    this.labelText.position.set(w / 2, h / 2);
    this.addChild(this.labelText);
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointertap', () => { if (this._enabled) this.onClick?.(); });
    this.on('pointerover', () => this.draw(true));
    this.on('pointerout', () => this.draw(false));
    this.draw(false);
  }
  set label(v: string) { this.labelText.text = v; }
  get label() { return this.labelText.text; }
  set enabled(v: boolean) { this._enabled = v; this.cursor = v ? 'pointer' : 'default'; this.draw(false); }
  get enabled() { return this._enabled; }
  setHandler(fn: () => void) { this.onClick = fn; }
  private draw(hover: boolean) {
    this.bg.clear().roundRect(0, 0, this.w, this.h, 8).fill({ color: this.color, alpha: this._enabled ? (hover ? 1 : 0.9) : 0.3 });
    this.labelText.alpha = this._enabled ? 1 : 0.5;
  }
}

/** 간단한 트윈/대기 유틸. app.ticker 기반. */
export class Tween {
  constructor(private app: Application) {}
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      let t = 0;
      const fn = () => { t += this.app.ticker.deltaMS; if (t >= ms) { this.app.ticker.remove(fn); resolve(); } };
      this.app.ticker.add(fn);
    });
  }
  scale(target: Container, from: number, to: number, ms: number, overshoot = 0): Promise<void> {
    return new Promise((resolve) => {
      let t = 0;
      target.scale.set(from);
      const fn = () => {
        t += this.app.ticker.deltaMS;
        const k = Math.min(1, t / ms);
        const e = overshoot > 0 ? 1 + (1 + overshoot) * Math.pow(k - 1, 3) + overshoot * Math.pow(k - 1, 2) : k * k * (3 - 2 * k);
        target.scale.set(from + (to - from) * e);
        if (k >= 1) { target.scale.set(to); this.app.ticker.remove(fn); resolve(); }
      };
      this.app.ticker.add(fn);
    });
  }
  async punch(target: Container, amount = 0.2, ms = 200, base = 1) {
    await this.scale(target, base, base * (1 + amount), ms / 2);
    await this.scale(target, base * (1 + amount), base, ms / 2);
  }
}
