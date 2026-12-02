import { Grade, POSITIONS, OUTFIELD, hasStyle, type Batter, type Style, type Position } from './cards';
import type { TacticKind } from './tactics';

export type HandKind =
  | 'coverComplete' | 'tableSetter' | 'battery' | 'keystone' | 'zigzag' | 'bottomLink' | 'cleanup'
  | 'twoPair' | 'triple' | 'straight' | 'fullHouse' | 'flush' | 'fourKind' | 'styleFlush' | 'allStar' | 'dynasty' | 'constellation';

export interface HandDef { kind: HandKind; name: string; attack: number; mult: number; desc: string }

export const HAND_DEFS: Record<HandKind, HandDef> = {
  coverComplete: { kind: 'coverComplete', name: '수비 완성', attack: 0, mult: 1, desc: '8개 수비 포지션 전부 커버 → 실점 ×0.9' },
  tableSetter: { kind: 'tableSetter', name: '테이블세터', attack: 4, mult: 1.1, desc: '1·2번 모두 준족' },
  battery: { kind: 'battery', name: '안방마님', attack: 0, mult: 1, desc: '레어 이상 포수 → 실점 −5%' },
  keystone: { kind: 'keystone', name: '키스톤 콤비', attack: 0, mult: 1, desc: '유격수·2루수 타순 인접 → 수비 커버 +1' },
  zigzag: { kind: 'zigzag', name: '좌우 지그재그', attack: 3, mult: 1.1, desc: '좌우타 교대 5연속↑ (7연속 ×1.2, 9연속 ×1.3)' },
  bottomLink: { kind: 'bottomLink', name: '하위 타선 연결', attack: 3, mult: 1.1, desc: '7·8·9번 모두 교타 또는 선구안' },
  cleanup: { kind: 'cleanup', name: '클린업 트리오', attack: 6, mult: 1.2, desc: '3·4·5번 모두 거포' },
  twoPair: { kind: 'twoPair', name: '투페어', attack: 4, mult: 1.15, desc: '서로 다른 스타일 두 쌍이 각각 인접' },
  triple: { kind: 'triple', name: '트리플', attack: 5, mult: 1.2, desc: '같은 스타일 3명 연속' },
  straight: { kind: 'straight', name: '스트레이트', attack: 8, mult: 1.3, desc: '1~8번이 포·1·2·3·유·좌·중·우 순' },
  fullHouse: { kind: 'fullHouse', name: '풀하우스', attack: 7, mult: 1.3, desc: '한 스타일 3연속 + 다른 스타일 2연속' },
  flush: { kind: 'flush', name: '플러시', attack: 6, mult: 1.3, desc: '전원 같은 손 (상대 투수 손 반대면 ×1.5)' },
  fourKind: { kind: 'fourKind', name: '포카드', attack: 8, mult: 1.4, desc: '같은 스타일 4명 연속' },
  styleFlush: { kind: 'styleFlush', name: '스타일 플러시', attack: 12, mult: 1.6, desc: '전원 같은 스타일' },
  allStar: { kind: 'allStar', name: '올스타', attack: 10, mult: 1.5, desc: '전원 레어 이상' },
  dynasty: { kind: 'dynasty', name: '왕조', attack: 20, mult: 2.0, desc: '전원 유니크' },
  constellation: { kind: 'constellation', name: '별자리', attack: 5, mult: 1.2, desc: '타순 별 합계 15↑ (25↑이면 ×1.4)' },
};

export interface ActiveHand { kind: HandKind; name: string; level: number; attack: number; mult: number; note?: string }
export interface SetTier { style: Style; count: number; tier: 0 | 1 | 2 }

export interface LineupEval {
  hands: ActiveHand[];
  attackBonus: number; mult: number; earlyMult: number; rispMult: number;
  runsAllowedMult: number;
  coverMissing: number; coverComplete: boolean;
  holePenalty: number;      // 구멍 1개당 실점 배율 (기본 0.08)
  sets: SetTier[];
  styleCounts: Record<Style, number>;
  sluggerBoost: number;     // 빅볼: 거포 세트 효과 배수
}

export interface EvalContext {
  oppHand: 'L' | 'R';
  tactics: TacticKind[];
  disabledHands?: Set<HandKind>;
  disabledStyleSets?: Set<Style>;
}

const leveled = (def: HandDef, level: number) => ({ attack: def.attack * Math.pow(1.5, level - 1), mult: def.mult === 1 ? 1 : def.mult + 0.1 * (level - 1) });

function longestRuns(lineup: Batter[]): { style: Style; start: number; len: number }[] {
  const runs: { style: Style; start: number; len: number }[] = [];
  for (const s of ['slugger', 'contact', 'speed', 'eye', 'glove'] as Style[]) {
    let start = -1;
    for (let i = 0; i <= lineup.length; i++) {
      const has = i < lineup.length && hasStyle(lineup[i], s);
      if (has && start < 0) start = i;
      if (!has && start >= 0) { runs.push({ style: s, start, len: i - start }); start = -1; }
    }
  }
  return runs;
}

export function evaluateLineup(lineup: Batter[], ctx: EvalContext): LineupEval {
  const T = (k: TacticKind) => ctx.tactics.includes(k);
  const P = (k: Batter['passive']) => lineup.some((b) => b.passive === k);
  const handLevels: Partial<Record<HandKind, number>> = {};
  const lv = (k: HandKind, n: number) => { handLevels[k] = (handLevels[k] ?? 1) + n; };
  if (T('zigzagLineup')) lv('zigzag', 2);
  if (T('cleanupBeliever')) lv('cleanup', 2);
  if (T('leadoffTheory')) lv('tableSetter', 2);
  if (T('ironInfield')) lv('keystone', 2);
  for (const b of lineup) if (b.passive === 'keystoneMate') lv('keystone', 1 + Math.floor(b.grade / 1.5));
  for (const b of lineup) if (b.passive === 'batteryCore' && b.grade >= Grade.Rare) lv('battery', 1);

  const hands: ActiveHand[] = [];
  const add = (k: HandKind, note?: string, overrideMult?: number) => {
    if (ctx.disabledHands?.has(k)) return;
    const def = HAND_DEFS[k]; const level = handLevels[k] ?? 1;
    const { attack, mult } = leveled(def, level);
    hands.push({ kind: k, name: def.name, level, attack, mult: overrideMult ?? mult, note });
  };
  const n = lineup.length;

  // 스타일 세트 (패시브 "1명 더 센 것", 스타 "조건 −1", 작전 빅볼/스몰볼)
  const styleCounts: Record<Style, number> = { slugger: 0, contact: 0, speed: 0, eye: 0, glove: 0 };
  for (const b of lineup) { styleCounts[b.style]++; if (b.style2) styleCounts[b.style2]++; if (b.style3) styleCounts[b.style3]++; }
  if (P('powerInstinct')) styleCounts.slugger++;
  if (P('sprint')) styleCounts.speed++;
  if (P('lineDrive')) styleCounts.contact++;
  const need = (s: Style) => {
    let t3 = 3, t5 = 5;
    if (T('bigBall') && s === 'slugger') { t3--; t5--; }
    if (T('smallBall') && (s === 'speed' || s === 'contact')) { t3--; t5--; }
    if (lineup.some((b) => b.passive === 'star' && hasStyle(b, s))) { t3--; t5--; }
    return [t3, t5] as const;
  };
  const sets: SetTier[] = [];
  for (const s of Object.keys(styleCounts) as Style[]) {
    if (ctx.disabledStyleSets?.has(s)) continue;
    const c = styleCounts[s]; const [t3, t5] = need(s);
    if (c >= t3) sets.push({ style: s, count: c, tier: c >= t5 ? 2 : 1 });
  }
  const gloveTier = sets.find((t) => t.style === 'glove')?.tier ?? 0;

  // 수비 커버
  const covered = new Set<Position>();
  for (const b of lineup) covered.add(b.position);
  let missingList = POSITIONS.filter((p) => !covered.has(p));
  if (P('cfRange')) missingList = missingList.filter((p) => !OUTFIELD.includes(p));
  let missing = missingList.length;
  let keystone = false;
  for (let i = 0; i + 1 < n; i++) { const a = lineup[i].position, b = lineup[i + 1].position; if ((a === 'SS' && b === '2B') || (a === '2B' && b === 'SS')) keystone = true; }
  if (keystone) add('keystone');
  let forgiven = (keystone && !ctx.disabledHands?.has('keystone') ? 1 : 0) + gloveTier + (T('shift') ? 1 : 0);
  for (const b of lineup) if (b.passive === 'range') forgiven += b.grade >= Grade.Unique ? 2 : 1;
  missing = Math.max(0, missing - forgiven);
  const coverComplete = missing === 0;
  if (coverComplete) add('coverComplete');
  let holePenalty = 0.08;
  const soft = lineup.find((b) => b.passive === 'softHands'); if (soft) holePenalty *= 1 - (0.5 + 0.5 * (soft.grade / 3));

  // 위치 족보
  const lead = n >= 2 && lineup[0].passive === 'leadoff';
  if (n >= 2 && ((hasStyle(lineup[0], 'speed') && hasStyle(lineup[1], 'speed')) || (lead && (hasStyle(lineup[0], 'speed') || hasStyle(lineup[1], 'speed'))))) add('tableSetter');
  if (n >= 5 && [2, 3, 4].every((i) => hasStyle(lineup[i], 'slugger'))) add('cleanup');
  if (n >= 9 && [6, 7, 8].every((i) => hasStyle(lineup[i], 'contact') || hasStyle(lineup[i], 'eye'))) add('bottomLink');
  const catcher = lineup.find((b) => b.position === 'C');
  if (catcher && (catcher.grade >= Grade.Rare || catcher.passive === 'batteryCore')) add('battery');
  const order: Position[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
  if (n === 9 && order.every((p, i) => lineup[i].position === p)) add('straight');

  // 전체 족보
  let zig = 1, best = 1;
  for (let i = 1; i < n; i++) { zig = lineup[i].hand !== lineup[i - 1].hand ? zig + 1 : 1; best = Math.max(best, zig); }
  if (best >= 5) add('zigzag', `${best}연속`, best >= 9 ? 1.3 : best >= 7 ? 1.2 : undefined);
  if (n === 9 && lineup.every((b) => b.hand === lineup[0].hand)) { const opp = lineup[0].hand !== ctx.oppHand; add('flush', opp ? '상대 투수와 반대 손' : '상대 투수와 같은 손', opp ? 1.5 : 1.1); }
  if (n === 9 && lineup.every((b) => b.grade >= 3)) add('dynasty');
  else if (n === 9 && lineup.every((b) => b.grade >= 2)) add('allStar');
  const starSum = lineup.reduce((a, b) => a + b.stars, 0);
  if (starSum >= 15) add('constellation', `별 ${starSum}`, starSum >= 25 ? 1.4 : undefined);
  const flushStyle = (['slugger', 'contact', 'speed', 'eye', 'glove'] as Style[]).find((s) => n === 9 && lineup.every((b) => hasStyle(b, s)));
  if (flushStyle) add('styleFlush');

  // 인접 족보: 가장 높은 하나
  const runs = longestRuns(lineup).sort((a, b) => b.len - a.len);
  const maxRun = runs[0]?.len ?? 0;
  const cleanupActive = hands.some((h) => h.kind === 'cleanup');
  if (!flushStyle) {
    if (maxRun >= 4) add('fourKind', `${runs[0].style}`);
    else if (maxRun === 3) {
      const other = runs.find((r) => r.len >= 2 && r.style !== runs[0].style && (r.start >= runs[0].start + 3 || r.start + r.len <= runs[0].start));
      if (other) add('fullHouse'); else if (!cleanupActive) add('triple');
    } else if (maxRun === 2) {
      const pairs = runs.filter((r) => r.len === 2); if (new Set(pairs.map((r) => r.style)).size >= 2) add('twoPair');
    }
  }

  let attackBonus = 0, mult = 1, earlyMult = 1, rispMult = 1, runsAllowedMult = 1;
  for (const h of hands) {
    attackBonus += h.attack; mult *= h.mult;
    if (h.kind === 'tableSetter') earlyMult *= 1.1;
    if (h.kind === 'cleanup') rispMult *= 1.15;
    if (h.kind === 'coverComplete') runsAllowedMult *= 0.9;
    if (h.kind === 'battery') runsAllowedMult *= 1 - 0.05 * h.level;
  }
  runsAllowedMult *= 1 + holePenalty * missing;
  if (gloveTier === 2) runsAllowedMult *= 0.9;
  return { hands, attackBonus, mult, earlyMult, rispMult, runsAllowedMult, coverMissing: missing, coverComplete, holePenalty, sets, styleCounts, sluggerBoost: T('bigBall') ? 1.5 : 1 };
}
