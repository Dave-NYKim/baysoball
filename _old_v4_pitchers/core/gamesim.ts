import type { Rng } from './rng';
import { offenseOf, defenseOf, hasStyle, type Batter, type Pitcher } from './cards';
import { evaluateLineup, type LineupEval, type EvalContext, type HandKind } from './hands';
import { passiveValue } from './staff';
import type { Opponent } from './opponent';

export interface InningResult { inning: number; us: number; them: number; pitcher: string; note?: string }

export interface GameState {
  inning: number;             // 다음에 던질 이닝
  us: number;
  them: number;
  innings: InningResult[];
  currentPitcherId: number | null;
  pitchedInnings: number;     // 현재 투수가 던진 이닝
  staminaBonus: number;       // 롱릴리프·마운드 방문
  finished: boolean;
  won: boolean;
  disabledHand: HandKind | null;  // 포수 리드 보스
  lastThemScored: boolean;
}

/** 한 턴(3이닝) 동안 적용되는 작전 효과 */
export interface TurnMods {
  runMult: number;        // 도루 사인 등
  allowedMult: number;    // 수비 시프트
  oppDefDelta: number;    // 상대 분석
  bossOff: boolean;       // 타임
  bunt: boolean;
  hitAndRun: boolean;
}
export const emptyMods = (): TurnMods => ({ runMult: 1, allowedMult: 1, oppDefDelta: 0, bossOff: false, bunt: false, hitAndRun: false });

export const SIM = { runScale: 30, baseLambda: 0.5, bullpenBase: 38 };

const poisson = (rng: Rng, lambda: number) => {
  lambda = Math.max(0.02, Math.min(6, lambda));
  const l = Math.exp(-lambda);
  let p = 1, k = 0;
  do { k++; p *= rng.next(); } while (p > l);
  return k - 1;
};

export function newGame(): GameState {
  return { inning: 1, us: 0, them: 0, innings: [], currentPitcherId: null, pitchedInnings: 0, staminaBonus: 0, finished: false, won: false, disabledHand: null, lastThemScored: false };
}

export interface GameLog { game: GameState; starter: string; oppStarter: string; won: boolean; pitchers: string[] }

export interface SimInput {
  lineup: Batter[];
  pitchers: Pitcher[];          // 투수진 전체 (패시브용)
  current: Pitcher | null;      // 지금 던지는 투수
  starterId: number | null;     // 오늘 선발 (에이스의 품격)
  opp: Opponent;
  evalCtx: EvalContext;
  mods: TurnMods;
  losingBoost: number;          // 멘탈코치 0.08
  noFatigue: boolean;
}

/** 미리보기용: 이닝당 기대 득점/실점 */
export function expectation(inp: SimInput, game: GameState): { runs: number; allowed: number; ev: LineupEval } {
  const ev = evaluateLineup(inp.lineup, inp.evalCtx);
  const { lambdaUs, lambdaThem } = lambdas(inp, game, ev, 5, 0);
  return { runs: lambdaUs, allowed: lambdaThem, ev };
}

function has(inp: SimInput, kind: Pitcher['passive']): Pitcher | undefined { return inp.pitchers.find((p) => p.passive === kind); }

function lambdas(inp: SimInput, game: GameState, ev: LineupEval, inning: number, batterIdx: number) {
  const { opp, mods } = inp;
  const boss = mods.bossOff ? 'none' : opp.boss;
  // ---- 공격
  const offs = inp.lineup.map((b) => {
    let o = offenseOf(b);
    // 스타일 세트
    for (const s of ev.sets) {
      const strong = s.tier === 2;
      if (s.style === 'slugger' && hasStyle(b, 'slugger')) o += 0.45 * b.power * (strong ? 0.3 : 0.12);
      if (s.style === 'contact' && hasStyle(b, 'contact')) o += 0.55 * b.contact * (strong ? 0.25 : 0.1);
      if (s.style === 'speed' && hasStyle(b, 'speed')) o += strong ? 3 : 1.5;
    }
    if (boss === 'leftyBoss' && b.hand === 'L') o -= 0.55 * b.contact * 0.3;
    if (mods.hitAndRun && (hasStyle(b, 'contact') || hasStyle(b, 'speed'))) o *= 1.2;
    return o;
  });
  const n = offs.length;
  let windowOff = 10;
  if (n > 0) { let sum = 0; const w = Math.min(4, n); for (let k = 0; k < w; k++) sum += offs[(batterIdx + k) % n]; windowOff = sum / w; }
  let off = windowOff + ev.attackBonus;
  let mult = ev.mult * mods.runMult;
  if (inning <= 3) mult *= ev.earlyMult;
  mult *= 1 + (ev.rispMult - 1) * 0.5;
  const speedSet = ev.sets.find((s) => s.style === 'speed');
  if (speedSet) mult *= speedSet.tier === 2 ? 1.2 : 1.08;
  const ace = has(inp, 'acePresence');
  if (ace && inp.starterId === ace.id) mult *= 1 + passiveValue(ace);
  if (inp.losingBoost > 0 && game.them > game.us) mult *= 1 + inp.losingBoost;
  if (boss === 'fireballer' && inning <= 3) mult *= 0.5;
  if (boss === 'shift') mult *= 0.9;
  // 상대 투수 (체력, 선구안 세트)
  const eyeSet = ev.sets.find((s) => s.style === 'eye');
  const oppStamina = opp.pitcherStamina - (eyeSet ? (eyeSet.tier === 2 ? 2 : 1) : 0);
  let oppDef = inning > oppStamina ? Math.max(opp.bullpen, opp.pitcherDef * (1 - 0.12 * (inning - oppStamina))) : opp.pitcherDef;
  if (inning >= 9) oppDef = Math.max(oppDef, opp.bullpen * 1.05);
  oppDef -= mods.oppDefDelta;
  const lambdaUs = SIM.baseLambda * Math.exp((off - oppDef) / SIM.runScale) * mult;

  // ---- 수비
  let oppOff = opp.offense;
  const lm = has(inp, 'leftyMonster'); if (lm) oppOff -= opp.offense * passiveValue(lm) * opp.leftyRatio;
  const op = has(inp, 'onePoint'); if (op) oppOff -= opp.offense * passiveValue(op) * opp.leftyRatio;
  const sd = has(inp, 'shutdown'); if (sd && game.lastThemScored) oppOff *= 1 - passiveValue(sd);
  let ourDef: number;
  const cur = inp.current;
  if (!cur) { const bd = has(inp, 'bullpenDay'); ourDef = bd ? passiveValue(bd) : SIM.bullpenBase; }
  else {
    ourDef = defenseOf(cur) + ev.starterDefBonus;
    let stamina = cur.stamina + game.staminaBonus - (inp.noFatigue ? 0 : cur.fatigue);
    if (boss === 'rain' && inning >= 4) stamina -= 2;
    if (game.pitchedInnings >= stamina) {
      let decay = 0.12 * (game.pitchedInnings - stamina + 1);
      const ie = has(inp, 'inningEater'); if (ie && cur.id === ie.id) decay *= 1 - passiveValue(ie);
      ourDef *= Math.max(0.4, 1 - decay);
    }
  }
  let allowedMult = ev.runsAllowedMult * mods.allowedMult;
  const gb = has(inp, 'groundBall'); if (gb && ev.coverComplete) allowedMult *= 1 - passiveValue(gb);
  const su = has(inp, 'setupMan'); if (su && (inning === 7 || inning === 8)) allowedMult *= 1 - passiveValue(su);
  const cl = has(inp, 'closer'); if (cl && inning === 9) allowedMult *= 1 - passiveValue(cl);
  const ih = has(inp, 'ironHeart'); if (ih && inning > 9) allowedMult *= 1 - passiveValue(ih);
  const mu = has(inp, 'mopUp'); if (mu && game.them > game.us) allowedMult *= 1 - passiveValue(mu);
  const nh = has(inp, 'noHitterDream'); if (nh && inning >= 8 && game.them === 0) allowedMult = 0;
  const lambdaThem = SIM.baseLambda * Math.exp((oppOff - ourDef) / SIM.runScale) * allowedMult;
  return { lambdaUs, lambdaThem };
}

/** count 이닝 진행. 9회 뒤 승부가 났으면 끝. */
export function playInnings(rng: Rng, inp: SimInput, game: GameState, count: number): LineupEval {
  const ev = evaluateLineup(inp.lineup, { ...inp.evalCtx, disabledHands: new Set([...(inp.evalCtx.disabledHands ?? []), ...(game.disabledHand ? [game.disabledHand] : [])]) });
  let batterIdx = ((game.inning - 1) * 4) % Math.max(1, inp.lineup.length);
  for (let k = 0; k < count && !game.finished; k++) {
    const inning = game.inning;
    const { lambdaUs, lambdaThem } = lambdas(inp, game, ev, inning, batterIdx);
    batterIdx = (batterIdx + 4) % Math.max(1, inp.lineup.length);
    let us = poisson(rng, lambdaUs);
    if (inp.mods.bunt && us === 0 && rng.next() < 0.4) us = 1;
    let them = poisson(rng, lambdaThem);
    const so = inp.pitchers.find((p) => p.passive === 'strikeout');
    let note: string | undefined;
    if (so && inp.current?.id === so.id && them > 0 && rng.next() < passiveValue(so)) { them = 0; note = '탈삼진'; }
    game.us += us; game.them += them;
    game.lastThemScored = them > 0;
    game.innings.push({ inning, us, them, pitcher: inp.current?.name ?? '불펜', note });
    game.pitchedInnings++;
    game.inning++;
    if (inning >= 9 && game.us !== game.them) { game.finished = true; game.won = game.us > game.them; }
    if (inning >= 12 && !game.finished) { if (rng.next() < 0.5) game.us++; else game.them++; game.finished = true; game.won = game.us > game.them; }
    if (inning >= 9 && !game.finished && k === count - 1) count++; // 연장은 끝날 때까지
  }
  return ev;
}


/**
 * 한 경기를 끝까지 자동으로. 선발이 지치면 중계(RP), 9회부터 마무리(CP). 없으면 불펜 고정값.
 * seriesGame: 시리즈 안 경기 번호(0~2). 선발은 경기마다 체력 −2 (시리즈 내 피로).
 */
export function playFullGame(rng: Rng, base: Omit<SimInput, 'current'>, starter: Pitcher | null, seriesGame: number): GameLog {
  const game = newGame();
  const staff = base.pitchers;
  const rp = staff.filter((p) => p.role === 'RP' && p.id !== starter?.id).sort((a, b) => defenseOf(b) - defenseOf(a))[0] ?? null;
  const cp = staff.filter((p) => p.role === 'CP' && p.id !== starter?.id).sort((a, b) => defenseOf(b) - defenseOf(a))[0] ?? null;
  const spStamina = starter ? Math.max(1, starter.stamina - (base.noFatigue ? 0 : starter.fatigue) - 2 * seriesGame) : 0;
  let spInnings = 0, rpInnings = 0;
  const used: string[] = [];
  let current = null as Pitcher | null;
  game.currentPitcherId = starter?.id ?? null;
  for (let guard = 0; guard < 15 && !game.finished; guard++) {
    const inning = game.inning;
    let next: Pitcher | null;
    if (inning >= 9 && cp) next = cp;
    else if (starter && spInnings < spStamina + 1) next = starter;
    else if (rp && rpInnings < (rp.stamina - (base.noFatigue ? 0 : rp.fatigue)) + 1) next = rp;
    else next = cp ?? null;
    if (next?.id !== current?.id) { current = next; game.currentPitcherId = current?.id ?? null; game.pitchedInnings = 0; game.staminaBonus = 0; }
    if (current) { const n = current.name; if (!used.includes(n)) used.push(n); }
    const inp: SimInput = { ...base, current };
    playInnings(rng, inp, game, 1);
    if (current === starter) spInnings++; else if (current === rp) rpInnings++;
  }
  return {
    game,
    starter: starter ? `${starter.name} (${spStamina}이닝)` : '불펜 데이',
    oppStarter: `${base.opp.pitcherName} (${base.opp.pitcherHand === 'L' ? '좌' : '우'} ${base.opp.pitcherDef.toFixed(0)})`,
    won: game.won,
    pitchers: used.length ? used : ['불펜'],
  };
}
