import { POSITIONS, hasStyle, type Batter, type Pitcher, type Style, type Position } from './cards';

export type HandKind =
  | 'coverComplete' | 'tableSetter' | 'battery' | 'keystone' | 'zigzag' | 'bottomLink' | 'cleanup'
  | 'twoPair' | 'triple' | 'straight' | 'fullHouse' | 'flush' | 'fourKind' | 'styleFlush' | 'allStar' | 'dynasty' | 'constellation';

export interface HandDef { kind: HandKind; name: string; attack: number; mult: number; desc: string }

export const HAND_DEFS: Record<HandKind, HandDef> = {
  coverComplete: { kind: 'coverComplete', name: '수비 완성', attack: 0, mult: 1, desc: '8개 수비 포지션 전부 커버 → 실점 ×0.9' },
  tableSetter: { kind: 'tableSetter', name: '테이블세터', attack: 4, mult: 1.1, desc: '1·2번 모두 준족' },
  battery: { kind: 'battery', name: '배터리', attack: 0, mult: 1, desc: '포수 + 제구 60↑ 선발 → 선발 방어 +8' },
  keystone: { kind: 'keystone', name: '키스톤 콤비', attack: 0, mult: 1, desc: '유격수·2루수 인접 → 수비 커버 +1' },
  zigzag: { kind: 'zigzag', name: '좌우 지그재그', attack: 3, mult: 1.1, desc: '좌우타 교대 5연속↑ (7연속 ×1.2, 9연속 ×1.3)' },
  bottomLink: { kind: 'bottomLink', name: '하위 타선 연결', attack: 3, mult: 1.1, desc: '7·8·9번 모두 교타 또는 선구안' },
  cleanup: { kind: 'cleanup', name: '클린업 트리오', attack: 6, mult: 1.2, desc: '3·4·5번 모두 거포' },
  twoPair: { kind: 'twoPair', name: '투페어', attack: 4, mult: 1.15, desc: '서로 다른 스타일 두 쌍이 각각 인접' },
  triple: { kind: 'triple', name: '트리플', attack: 5, mult: 1.2, desc: '같은 스타일 3명 연속' },
  straight: { kind: 'straight', name: '스트레이트', attack: 8, mult: 1.3, desc: '1~9번이 포·1·2·3·유·좌·중·우·지타 순' },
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
  attackBonus: number;      // Σ +공격
  mult: number;             // Π ×배율
  earlyMult: number;        // 1~3회 추가 배율 (테이블세터)
  rispMult: number;         // 득점권 배율 (클린업)
  runsAllowedMult: number;  // 실점 배율 (수비)
  starterDefBonus: number;  // 배터리
  coverMissing: number;     // 빠진 수비 포지션 수 (보정 후)
  coverComplete: boolean;
  sets: SetTier[];
  styleCounts: Record<Style, number>;
}

export interface EvalContext {
  starter: Pitcher | null;
  oppHand: 'L' | 'R';
  handLevels: Partial<Record<HandKind, number>>;  // 코치가 올린 레벨 (기본 1)
  extraCover: number;                            // 수비코치·수비수 세트 등 빈칸 무시 수
  disabledHands?: Set<HandKind>;                 // 보스가 끈 족보
  disabledStyleSets?: Set<Style>;                // 보스가 끈 세트
}

const levelOf = (ctx: EvalContext, k: HandKind) => ctx.handLevels[k] ?? 1;
const leveled = (def: HandDef, level: number): { attack: number; mult: number } => ({
  attack: def.attack * Math.pow(1.5, level - 1),
  mult: def.mult === 1 ? 1 : def.mult + 0.1 * (level - 1),
});

/** 연속 구간(run-length) 찾기: 같은 스타일이 연속으로 이어지는 길이. 스타일 둘 가진 카드는 둘 다 후보. */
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
  const hands: ActiveHand[] = [];
  const add = (k: HandKind, note?: string, overrideMult?: number) => {
    if (ctx.disabledHands?.has(k)) return;
    const def = HAND_DEFS[k];
    const level = levelOf(ctx, k);
    const { attack, mult } = leveled(def, level);
    hands.push({ kind: k, name: def.name, level, attack, mult: overrideMult ?? mult, note });
  };
  const n = lineup.length;

  // 스타일 세트
  const styleCounts: Record<Style, number> = { slugger: 0, contact: 0, speed: 0, eye: 0, glove: 0 };
  for (const b of lineup) { styleCounts[b.style]++; if (b.style2) styleCounts[b.style2]++; if (b.style3) styleCounts[b.style3]++; }
  const sets: SetTier[] = [];
  for (const s of Object.keys(styleCounts) as Style[]) {
    if (ctx.disabledStyleSets?.has(s)) continue;
    const c = styleCounts[s];
    if (c >= 3) sets.push({ style: s, count: c, tier: c >= 5 ? 2 : 1 });
  }
  const gloveTier = sets.find((t) => t.style === 'glove')?.tier ?? 0;

  // 수비 커버
  const covered = new Set<Position>();
  let dup = 0;
  for (const b of lineup) { if (covered.has(b.position)) dup++; else covered.add(b.position); }
  let missing = POSITIONS.filter((p) => !covered.has(p)).length;
  // 키스톤: 유격·2루 인접
  let keystone = false;
  for (let i = 0; i + 1 < n; i++) {
    const a = lineup[i].position, b = lineup[i + 1].position;
    if ((a === 'SS' && b === '2B') || (a === '2B' && b === 'SS')) keystone = true;
  }
  if (keystone) add('keystone');
  const forgiven = ctx.extraCover + (keystone && !ctx.disabledHands?.has('keystone') ? 1 : 0) + gloveTier;
  missing = Math.max(0, missing - forgiven);
  const coverComplete = missing === 0 && n >= 8;
  if (coverComplete) add('coverComplete');

  // 위치 족보
  if (n >= 2 && hasStyle(lineup[0], 'speed') && hasStyle(lineup[1], 'speed')) add('tableSetter');
  if (n >= 5 && [2, 3, 4].every((i) => hasStyle(lineup[i], 'slugger'))) add('cleanup');
  if (n >= 9 && [6, 7, 8].every((i) => hasStyle(lineup[i], 'contact') || hasStyle(lineup[i], 'eye'))) add('bottomLink');
  if (ctx.starter && lineup.some((b) => b.position === 'C') && ctx.starter.control >= 60) add('battery');
  const order: (Position | 'DH')[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'];
  if (n === 9 && order.slice(0, 8).every((p, i) => lineup[i].position === p)) add('straight');

  // 전체 족보
  let zig = 1, best = 1;
  for (let i = 1; i < n; i++) { zig = lineup[i].hand !== lineup[i - 1].hand ? zig + 1 : 1; best = Math.max(best, zig); }
  if (best >= 5) add('zigzag', `${best}연속`, best >= 9 ? 1.3 : best >= 7 ? 1.2 : undefined);
  if (n === 9 && lineup.every((b) => b.hand === lineup[0].hand)) {
    const opposite = lineup[0].hand !== ctx.oppHand;
    add('flush', opposite ? '상대 투수와 반대 손' : '상대 투수와 같은 손', opposite ? 1.5 : 1.1);
  }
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
      if (other) add('fullHouse');
      else if (!cleanupActive) add('triple');
    } else if (maxRun === 2) {
      const pairs = runs.filter((r) => r.len === 2);
      const distinct = new Set(pairs.map((r) => r.style));
      if (distinct.size >= 2) add('twoPair');
    }
  }

  let attackBonus = 0, mult = 1, earlyMult = 1, rispMult = 1, runsAllowedMult = 1, starterDefBonus = 0;
  for (const h of hands) {
    attackBonus += h.attack;
    mult *= h.mult;
    if (h.kind === 'tableSetter') earlyMult *= 1.1;
    if (h.kind === 'cleanup') rispMult *= 1.15;
    if (h.kind === 'coverComplete') runsAllowedMult *= 0.9;
    if (h.kind === 'battery') starterDefBonus += 8;
  }
  runsAllowedMult *= 1 + 0.08 * missing;
  if (gloveTier === 2) runsAllowedMult *= 0.9;
  return { hands, attackBonus, mult, earlyMult, rispMult, runsAllowedMult, starterDefBonus, coverMissing: missing, coverComplete, sets, styleCounts };
}
