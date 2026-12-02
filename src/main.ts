import { Application } from 'pixi.js';
import { GameUI, DESIGN_W, DESIGN_H } from './ui/game';

const app = new Application();
await app.init({ resizeTo: window, background: '#1b3a2a', antialias: true, resolution: window.devicePixelRatio || 1, autoDensity: true });
document.getElementById('app')!.appendChild(app.canvas);

const seed = Number(new URLSearchParams(location.search).get('seed') ?? 0);
const game = new GameUI(app, seed);
app.stage.addChild(game.root);

function layout() {
  const k = Math.min(app.screen.width / DESIGN_W, app.screen.height / DESIGN_H);
  game.root.scale.set(k);
  game.root.position.set((app.screen.width - DESIGN_W * k) / 2, (app.screen.height - DESIGN_H * k) / 2);
}
layout();
window.addEventListener('resize', layout);
app.renderer.on('resize', layout);

(window as unknown as { game: GameUI }).game = game;
