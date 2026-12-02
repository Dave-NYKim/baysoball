import { Container, Graphics, type Application } from 'pixi.js';

/** 외부 에셋 없는 효과음 (WebAudio 신스). 첫 사용자 입력 뒤에만 소리가 난다. */
export class Synth {
  private ctx: AudioContext | null = null;
  private get ac() { if (!this.ctx) { try { this.ctx = new AudioContext(); } catch { return null; } } if (this.ctx.state === 'suspended') void this.ctx.resume(); return this.ctx; }
  private beep(freq: number, dur: number, type: OscillatorType = 'square', gain = 0.05, slide = 0) {
    const ac = this.ac; if (!ac) return;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, ac.currentTime);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), ac.currentTime + dur);
    g.gain.setValueAtTime(gain, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + dur);
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + dur);
  }
  tick(k: number) { this.beep(300 + 500 * k, 0.04, 'square', 0.03); }
  crack() { this.beep(900, 0.08, 'triangle', 0.08, -600); this.beep(180, 0.12, 'sawtooth', 0.05, -100); }
  thud() { this.beep(120, 0.12, 'sine', 0.12, -60); }
  fence() { this.beep(660, 0.25, 'triangle', 0.08); setTimeout(() => this.beep(880, 0.3, 'triangle', 0.08), 90); }
  cheer() { for (let i = 0; i < 6; i++) setTimeout(() => this.beep(200 + Math.random() * 400, 0.25, 'sawtooth', 0.02), i * 40); }
  fanfare() { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.beep(f, 0.35, 'triangle', 0.09), i * 110)); setTimeout(() => this.cheer(), 300); }
  flip() { this.beep(1200, 0.05, 'square', 0.03, 400); }
  dud() { this.beep(200, 0.2, 'sawtooth', 0.04, -80); }
}

/** 화면 흔들림·플래시·파티클. layer는 루트 위에 얹는 Container. */
export class Fx {
  private particles: { g: Graphics; vx: number; vy: number; life: number; max: number }[] = [];
  private shakeT = 0; private shakeMax = 0; private shakeAmp = 0;
  private flashG: Graphics;
  constructor(private app: Application, private target: Container, private layer: Container, w: number, h: number) {
    this.flashG = new Graphics().rect(0, 0, w, h).fill(0xffffff); this.flashG.alpha = 0; this.flashG.eventMode = 'none'; layer.addChild(this.flashG);
    app.ticker.add(() => this.update(app.ticker.deltaMS));
  }
  shake(amp: number, ms: number) { this.shakeAmp = Math.max(this.shakeAmp, amp); this.shakeMax = Math.max(this.shakeMax, ms); this.shakeT = this.shakeMax; }
  flash(alpha = 0.6, color = 0xffffff) { this.flashG.tint = color; this.flashG.alpha = alpha; }
  burst(x: number, y: number, color: number, count = 24, power = 6) {
    for (let i = 0; i < count; i++) {
      const g = new Graphics().circle(0, 0, 2 + Math.random() * 3).fill(color);
      g.position.set(x, y); this.layer.addChild(g);
      const a = Math.random() * Math.PI * 2, v = power * (0.4 + Math.random());
      this.particles.push({ g, vx: Math.cos(a) * v, vy: Math.sin(a) * v - power * 0.6, life: 0, max: 600 + Math.random() * 500 });
    }
  }
  private update(dt: number) {
    if (this.shakeT > 0) {
      this.shakeT -= dt;
      const k = Math.max(0, this.shakeT / this.shakeMax) * this.shakeAmp;
      this.target.position.set((Math.random() - 0.5) * 2 * k, (Math.random() - 0.5) * 2 * k);
      if (this.shakeT <= 0) { this.target.position.set(0, 0); this.shakeAmp = 0; }
    }
    if (this.flashG.alpha > 0) this.flashG.alpha = Math.max(0, this.flashG.alpha - dt / 350);
    const s = dt / 16.7;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]; p.life += dt;
      p.g.x += p.vx * s; p.g.y += p.vy * s; p.vy += 0.25 * s; p.g.alpha = 1 - p.life / p.max;
      if (p.life >= p.max) { p.g.destroy(); this.particles.splice(i, 1); }
    }
  }
}
