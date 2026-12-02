import type { Rng } from './rng';
import { Grade, offense, defenseRating, type Player } from './player';
import { activeChems, type ChemKind } from './chemistry';
import type { Season } from './season';

export interface InningResult { inning: number; us: number; them: number; pitcherRole: 'SP' | 'RP' | 'CP' | 'BP'; gambled: boolean }

export interface GameLog {
  gameIndex: number;
  innings: InningResult[];
  usTotal: number;
  themTotal: number;
  won: boolean;
  starter: string;
  oppStarter: string;
  ourOffense: number;
  ourDefense: number;
  chems: ChemKind[];
}

/** 밸런스 노브 */
export const SIM = { runScale: 30, baseLambda: 0.5, bullpenBase: 38, fatiguePerGame: 2 };

const poisson = (rng: Rng, lambda: number) => {
  lambda = Math.max(0.02, Math.min(6, lambda));
  const l = Math.exp(-lambda);
  let p = 1, k = 0;
  do { k++; p *= rng.next(); } while (p > l);
  return k - 1;
};

/** 체력 넘긴 이닝부터 방어가 깎인다. 0.65 밑이면 교체 신호. */
function staminaFactor(pitchedInnings: number, stamina: number): number {
  if (pitchedInnings < stamina) return 1;
  return 1 - 0.12 * (pitchedInnings - stamina + 1);
}

/** 이닝 단위 경기 시뮬. 공격력 vs 방어력 차이로 기대 득점을 뽑아 포아송으로 굴린다. */
export function playGame(rng: Rng, s: Season, gameIndex: number): GameLog {
  const opp = s.opp;
  const has = (k: Parameters<Season['has']>[0]) => s.has(k);
  const fatigue = has('trainer') ? 0 : SIM.fatiguePerGame * gameIndex;

  // 타선 (타순대로, 부상 제외)
  const batters: Player[] = [];
  for (const idx of s.order) {
    const p = s.lineup[idx];
    if (p && idx !== s.injuredLineupIndex) batters.push(p);
  }

  let sp: Player | null = s.staff[0];
  const rainout = opp.boss === 'rainout' && gameIndex === 1;
  if (rainout) sp = null;
  const rp = s.staff[1], cp = s.staff[2];
  const chems = activeChems(s.lineup, s.order, sp, has('catcherTrainer'));

  // 팀 공격 보정
  // 보너스 %는 전부 더한 뒤 한 번만 곱한다 (곱 누적 방지)
  let offAdd = 0, offBonus = 0;
  if (chems.includes('tableSetter')) offAdd += 5;
  if (chems.includes('cleanup')) offAdd += 8;
  if (has('rifleCorps')) offAdd += 2 * batters.filter((b) => b.grade === Grade.Normal).length;
  if (has('chemPreacher')) offBonus += 0.03 * chems.length;
  if (has('hallCurator')) offBonus += 0.02 * s.legendSlots.length;
  if (has('streakMaker')) offBonus += 0.05 * Math.min(5, s.streak);
  if (has('leftyKiller') && opp.starterHand === 'L') offBonus += 0.15;
  if (has('mercenary')) offBonus += 0.3;
  const offMult = 1 + offBonus;

  const batterOff = (p: Player) => {
    let off = offense(p);
    if (has('cleanup4') && p.tag === 'slugger') off += 0.45 * p.power * 0.2;
    if (has('baseCoach') && p.tag === 'speedster') off += 3;
    return off;
  };
  const offs = batters.map(batterOff);
  const avgOff = offs.length === 0 ? 10 : offs.reduce((a, b) => a + b, 0) / offs.length;

  // 투수진 방어
  const defMult = has('mercenary') ? 1.3 : 1;
  const penMult = has('bullpenWizard') ? 1.2 : 1;
  let spDef = sp ? defenseRating(sp) * defMult : 0;
  if (sp && chems.includes('battery')) spDef += 8;
  if (sp && gameIndex === 0 && has('ironArm')) spDef *= 1.25;
  const rpDef = rp ? defenseRating(rp) * defMult * penMult : 0;
  const cpDef = cp ? defenseRating(cp) * defMult * penMult : 0;
  const bullpen = SIM.bullpenBase * (has('bullpenWizard') ? 1.5 : 1) * defMult;
  const spStamina = sp ? Math.max(1, sp.stamina - fatigue) : 0;
  const rpStamina = rp ? Math.max(1, rp.stamina - Math.floor(fatigue / 2)) : 0;
  const cpStamina = cp ? Math.max(1, cp.stamina - Math.floor(fatigue / 2)) : 0;

  const log: GameLog = {
    gameIndex, innings: [], usTotal: 0, themTotal: 0, won: false,
    starter: sp ? `선발 ${sp.name} (방어 ${spDef.toFixed(0)}, ${spStamina}이닝)` : rainout ? '우천: 불펜 데이' : '선발 없음 (불펜)',
    oppStarter: `${opp.starterName} (${opp.starterHand === 'L' ? '좌' : '우'}완 방어 ${opp.starterDefense.toFixed(0)})`,
    ourOffense: (avgOff + offAdd) * offMult,
    ourDefense: sp ? spDef : bullpen,
    chems,
  };

  const themMult = chems.includes('keystone') ? 0.9 : 1;
  const oppStarterStamina = Math.max(1, opp.starterStamina - fatigue);

  let batterIdx = 0, spInnings = 0, rpInnings = 0, cpInnings = 0;
  let us = 0, them = 0;
  for (let inning = 1; ; inning++) {
    // 공격: 타순 4명 창
    let windowOff = avgOff;
    if (offs.length > 0) {
      const n = Math.min(4, offs.length);
      let sum = 0;
      for (let k = 0; k < n; k++) sum += offs[(batterIdx + k) % offs.length];
      batterIdx = (batterIdx + n) % offs.length;
      windowOff = sum / n;
    }
    const off = (windowOff + offAdd) * offMult;
    // 상대 투수: 선발 → 중계 → 마무리(9회)
    let oppDef: number;
    if (inning >= 9) oppDef = opp.closer;
    else {
      const f = staminaFactor(inning - 1, oppStarterStamina);
      oppDef = f < 0.65 ? opp.relief : opp.starterDefense * f;
    }
    let lambdaUs = SIM.baseLambda * Math.exp((off - oppDef) / SIM.runScale);
    if (inning === 9 && has('ninthMan')) lambdaUs *= 2;
    let runsUs = poisson(rng, lambdaUs);
    let gambled = false;
    if (has('gambler') && runsUs > 0) { gambled = true; runsUs = rng.next() < 0.5 ? runsUs * 2 : 0; }

    // 수비: 선발이 버티는 동안 선발, 지치면 중계, 9회부터 마무리
    let ourDef: number;
    let role: InningResult['pitcherRole'];
    if (inning >= 9 && cp && cpInnings < cpStamina + 1) { ourDef = cpDef; role = 'CP'; cpInnings++; }
    else if (sp && staminaFactor(spInnings, spStamina) >= 0.65 && inning < 9) { ourDef = spDef * staminaFactor(spInnings, spStamina); role = 'SP'; spInnings++; }
    else if (rp && rpInnings < rpStamina + 1) { ourDef = rpDef * staminaFactor(rpInnings, rpStamina); role = 'RP'; rpInnings++; }
    else if (inning >= 9 && cp) { ourDef = cpDef * 0.7; role = 'CP'; }
    else { ourDef = bullpen; role = 'BP'; }
    const lambdaThem = SIM.baseLambda * Math.exp((opp.offense - ourDef) / SIM.runScale) * themMult;
    const runsThem = poisson(rng, lambdaThem);

    us += runsUs; them += runsThem;
    log.innings.push({ inning, us: runsUs, them: runsThem, pitcherRole: role, gambled });
    if (inning >= 9 && us !== them) break;
    if (inning >= 12) { if (us === them) { if (rng.next() < 0.5) us++; else them++; } break; }
  }
  log.usTotal = us; log.themTotal = them; log.won = us > them;
  return log;
}
