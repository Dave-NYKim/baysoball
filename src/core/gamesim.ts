import type { Rng } from './rng';
import { Grade, INFIELD, offenseOf, defenseOf, hasStyle, type Batter } from './cards';
import { evaluateLineup, type LineupEval, type EvalContext } from './hands';
import { PASSIVES } from './passives';
import type { TacticKind } from './tactics';
import type { Opponent } from './opponent';

export interface InningResult { inning: number; us: number; them: number; note?: string }
export interface GameState { inning: number; us: number; them: number; innings: InningResult[]; finished: boolean; won: boolean; lastUsBig: boolean; lastThemScored: boolean }
export interface GameLog { game: GameState; won: boolean }

export const SIM = { runScale: 30, baseLambda: 0.5 };

const poisson = (rng: Rng, lambda: number) => { lambda = Math.max(0.02, Math.min(6, lambda)); const l = Math.exp(-lambda); let p = 1, k = 0; do { k++; p *= rng.next(); } while (p > l); return k - 1; };
export const newGame = (): GameState => ({ inning: 1, us: 0, them: 0, innings: [], finished: false, won: false, lastUsBig: false, lastThemScored: false });

export interface SimInput {
  lineup: Batter[];             // 타순대로, 결장자는 제외
  tactics: TacticKind[];
  opp: Opponent;
  leagueDefense: number;        // 리그 평균 투수 방어력
  evalCtx: EvalContext;
  bossHalf: boolean;            // 전력분석관: 보스 효과 절반
}

const pv = (b: Batter) => PASSIVES[b.passive].value(b.grade);

export function expectation(inp: SimInput): { runs: number; allowed: number; ev: LineupEval } {
  const ev = evaluateLineup(inp.lineup, inp.evalCtx);
  const g = newGame();
  const { lambdaUs, lambdaThem } = lambdas(inp, g, ev, 5, 0);
  return { runs: lambdaUs, allowed: lambdaThem, ev };
}

export function lambdas(inp: SimInput, game: GameState, ev: LineupEval, inning: number, batterIdx: number) {
  const { opp, tactics, lineup } = inp;
  const T = (k: TacticKind) => tactics.includes(k);
  const has = (k: Batter['passive']) => lineup.find((b) => b.passive === k);
  const bossK = inp.bossHalf ? 0.5 : 1;
  const boss = opp.boss;
  const losing = game.them > game.us;

  // ---- 공격
  const offs = lineup.map((b, i) => {
    let o = offenseOf(b);
    for (const s of ev.sets) {
      const strong = s.tier === 2;
      if (s.style === 'slugger' && hasStyle(b, 'slugger')) o += 0.45 * b.power * (strong ? 0.3 : 0.12) * ev.sluggerBoost;
      if (s.style === 'contact' && hasStyle(b, 'contact')) o += 0.55 * b.contact * (strong ? 0.25 : 0.1);
      if (s.style === 'speed' && hasStyle(b, 'speed')) o += strong ? 3 : 1.5;
    }
    if (boss === 'leftyBoss' && b.hand === 'L') o -= 0.55 * b.contact * 0.3 * bossK;
    if (b.passive === 'linker' && i > 0 && (hasStyle(lineup[i - 1], 'contact') || hasStyle(lineup[i - 1], 'eye'))) o *= 1 + pv(b);
    if (b.passive === 'closerBat' && i >= 2 && i <= 4) o *= 1 + pv(b);
    if (T('cleanupBeliever') && i >= 2 && i <= 4) o *= 1.1;
    return o;
  });
  const n = offs.length;
  let windowOff = 10;
  if (n > 0) { let sum = 0; const w = Math.min(4, n); for (let k = 0; k < w; k++) sum += offs[(batterIdx + k) % n]; windowOff = sum / w; }
  const off = windowOff + ev.attackBonus;
  let mult = ev.mult;
  if (inning <= 3) { mult *= ev.earlyMult; if (T('leadoffTheory')) mult *= 1.15; }
  mult *= 1 + (ev.rispMult - 1) * 0.5;
  const speedSet = ev.sets.find((s) => s.style === 'speed'); if (speedSet) mult *= speedSet.tier === 2 ? 1.2 : 1.08;
  const clutch = has('clutch'); if (clutch) mult *= 1 + pv(clutch) * 0.5;
  const rally = has('rally'); if (rally && game.lastUsBig) mult *= 1 + pv(rally);
  if (T('rallyCap') && game.lastUsBig) mult *= 1.4;
  const walk = has('walkOff'); if (walk && inning >= 9) mult *= 1 + pv(walk);
  if (T('ninthMan') && inning >= 9) mult *= 2;
  if (T('chasers') && losing) mult *= 1.2;
  if (T('allStarManager')) mult *= 1 + 0.02 * lineup.filter((b) => b.grade >= Grade.Rare).length;
  if (T('rifleCorps')) mult *= 1 + 0.04 * lineup.filter((b) => b.grade === Grade.Normal).length;
  if (boss === 'fireballer' && inning <= 3) mult *= 1 - 0.5 * bossK;
  if (boss === 'shift') mult *= 1 - 0.1 * bossK;
  const lambdaUs = SIM.baseLambda * Math.exp((off - opp.defense) / SIM.runScale) * mult;

  // ---- 수비: 리그 평균 투수 + 야수 수비 + 커버 + 패시브 + 작전
  let fieldAvg = lineup.length ? lineup.reduce((a, b) => a + defenseOf(b) + (T('ironInfield') && INFIELD.includes(b.position) ? 15 : 0) + (b.passive === 'ironMan' ? pv(b) : 0), 0) / lineup.length : 40;
  let ourDef = inp.leagueDefense + (fieldAvg - 45) * 0.4;
  if (boss === 'rain') ourDef *= 1 - 0.1 * bossK;
  let oppOff = opp.offense;
  if (T('leftySpecialist')) oppOff *= 1 - 0.35 * opp.leftyRatio;
  if (has('buntKiller')) oppOff *= 0.95;
  let allowed = ev.runsAllowedMult;
  const pc = has('pitchCalling'); if (pc) allowed *= 1 - pv(pc);
  const ab = has('armBehind'); if (ab) allowed *= 1 - pv(ab) * 0.5;
  const fr = has('framing'); if (fr && inning >= 7) allowed *= 1 - pv(fr);
  const la = has('laserArm'); if (la && inning >= 7) allowed *= 1 - pv(la);
  const dp = has('dpMachine'); if (dp) allowed *= 1 - pv(dp);
  const hc = has('hotCorner'); if (hc && inning <= 3) allowed *= 1 - pv(hc);
  const fg = has('fieldGeneral'); if (fg) allowed *= 1 - pv(fg) * ev.hands.length;
  const dd = has('doublePlayDuo'); if (dd && lineup.some((b) => b.position === '2B' && b.grade >= Grade.Rare)) allowed *= 1 - pv(dd);
  const sa = has('strongArm'); if (sa) allowed *= 1 - pv(sa);
  if (T('aceRotation') && inning <= 6) allowed *= 0.8;
  if (T('groundBall') && ev.coverComplete) allowed *= 0.7;
  if (T('setupCrew') && (inning === 7 || inning === 8)) allowed *= 0.55;
  if (T('closer') && inning === 9) allowed *= 0.3;
  if (T('ironHeart') && inning > 9) allowed = 0;
  if (T('bullpenDay') && tactics.length <= 2) allowed *= 0.85;
  if (T('mopUp') && losing) allowed *= 0.7;
  if (T('noHitter') && inning >= 8 && game.them === 0) allowed = 0;
  const lambdaThem = SIM.baseLambda * Math.exp((oppOff - ourDef) / SIM.runScale) * allowed;
  return { lambdaUs, lambdaThem };
}

export function playFullGame(rng: Rng, inp: SimInput): GameLog {
  const game = newGame();
  const ev = evaluateLineup(inp.lineup, inp.evalCtx);
  const T = (k: TacticKind) => inp.tactics.includes(k);
  let batterIdx = 0;
  for (let guard = 0; guard < 15 && !game.finished; guard++) {
    const inning = game.inning;
    const { lambdaUs, lambdaThem } = lambdas(inp, game, ev, inning, batterIdx);
    batterIdx = (batterIdx + 4) % Math.max(1, inp.lineup.length);
    const us = poisson(rng, lambdaUs);
    let them = poisson(rng, lambdaThem);
    let note: string | undefined;
    if (T('strikeoutShow') && them > 0 && rng.next() < 0.3) { them = 0; note = '탈삼진 쇼'; }
    const wg = inp.lineup.find((b) => b.passive === 'wallGuard'); if (wg && them >= 3) { them = Math.max(1, Math.round(them * (1 - pv(wg)))); note = '담장 지킴이'; }
    game.us += us; game.them += them;
    game.lastUsBig = us >= 3; game.lastThemScored = them > 0;
    game.innings.push({ inning, us, them, note });
    game.inning++;
    if (inning >= 9 && game.us !== game.them) { game.finished = true; game.won = game.us > game.them; }
    if (inning >= 12 && !game.finished) { if (rng.next() < 0.5) game.us++; else game.them++; game.finished = true; game.won = game.us > game.them; }
  }
  return { game, won: game.won };
}
