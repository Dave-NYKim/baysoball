import type { Rng } from './rng';
import { rollPassive, type PassiveKind } from './passives';

export enum Grade { Normal = 0, Magic = 1, Rare = 2, Unique = 3 }
export const GRADE_MULT = [1.0, 1.3, 1.7, 2.2] as const;
export const GRADE_WEIGHTS = [55, 30, 12, 3] as const;
export const RARITY_NAME = ['노멀', '매직', '레어', '유니크'] as const;
/** 연봉: 등급으로만 */
export const SALARY = [1, 2, 4, 7] as const;
export const MAX_STARS = 5;
export const STAR_BONUS = 0.08;
export const starMult = (stars: number) => 1 + STAR_BONUS * stars;

export type Position = 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF';
export const POSITIONS: readonly Position[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
export const INFIELD: readonly Position[] = ['1B', '2B', '3B', 'SS'];
export const OUTFIELD: readonly Position[] = ['LF', 'CF', 'RF'];
export const POSITION_NAME: Record<Position, string> = { C: '포수', '1B': '1루', '2B': '2루', '3B': '3루', SS: '유격', LF: '좌익', CF: '중견', RF: '우익' };

export type Style = 'slugger' | 'contact' | 'speed' | 'eye' | 'glove';
export const STYLES: readonly Style[] = ['slugger', 'contact', 'speed', 'eye', 'glove'];
export const STYLE_NAME: Record<Style, string> = { slugger: '거포', contact: '교타', speed: '준족', eye: '선구안', glove: '수비수' };
export type Hand = 'L' | 'R';

export interface Batter {
  kind: 'batter';
  id: number;
  grade: Grade;
  position: Position;
  style: Style;
  style2: Style | null;
  style3: Style | null;
  hand: Hand;
  stars: number;
  /** 별 게이지 0~1. 먹이기로 차고 1이 되면 별 +1 */
  gauge: number;
  /** 먹인 스타일 누적 (전수용) */
  imprint: Partial<Record<Style, number>>;
  passive: PassiveKind;
  contact: number; power: number; speed: number; defense: number;
  /** 연출용 서명 숫자(비거리) */
  distance: number;
}
export type Card = Batter;

let nextId = 1;
const clamp = (v: number) => Math.max(1, Math.min(99, Math.round(v)));
const stat = (rng: Rng, mult: number) => clamp((30 + rng.int(26)) * mult);

export function rollGrade(rng: Rng, uniqueBonus = 0, minGrade: Grade = Grade.Normal): Grade {
  const [w0, w1, w2] = GRADE_WEIGHTS;
  const w3 = GRADE_WEIGHTS[3] + uniqueBonus;
  for (let tries = 0; tries < 20; tries++) {
    const r = rng.next() * (w0 + w1 + w2 + w3);
    const g = r < w0 ? Grade.Normal : r < w0 + w1 ? Grade.Magic : r < w0 + w1 + w2 ? Grade.Rare : Grade.Unique;
    if (g >= minGrade) return g;
  }
  return minGrade;
}

export function makeBatter(rng: Rng, grade: Grade, opts: { position?: Position; style?: Style } = {}): Batter {
  const m = GRADE_MULT[grade];
  const position = opts.position ?? rng.pick(POSITIONS);
  const style = opts.style ?? rng.pick(STYLES);
  const b: Batter = {
    kind: 'batter', id: nextId++, grade, position, style, style2: null, style3: null,
    hand: rng.next() < 0.4 ? 'L' : 'R', stars: 0, gauge: 0, imprint: {},
    passive: rollPassive(() => rng.next(), position),
    contact: stat(rng, m), power: stat(rng, m), speed: stat(rng, m), defense: stat(rng, m),
    distance: [70, 90, 110, 125][grade] + rng.int([20, 20, 15, 15][grade]),
  };
  applyStyle(b, style);
  return b;
}

function applyStyle(b: Batter, s: Style) {
  switch (s) {
    case 'slugger': b.power = clamp(b.power + 12); b.contact = clamp(b.contact - 5); break;
    case 'contact': b.contact = clamp(b.contact + 10); break;
    case 'speed': b.speed = clamp(b.speed + 14); break;
    case 'eye': b.contact = clamp(b.contact + 5); break;
    case 'glove': b.defense = clamp(b.defense + 14); break;
  }
}

/** 먹이기 게이지 비율: 같은 등급 1.0, 1단계 아래 0.35, 2단계 0.15, 3단계 0.08 + 재료 별당 0.5 */
export function feedRate(target: Batter, material: Batter): number {
  const diff = target.grade - material.grade;
  const base = diff <= 0 ? 1.0 : diff === 1 ? 0.35 : diff === 2 ? 0.15 : 0.08;
  return base + 0.5 * material.stars;
}

/** 전수: 먹인 스타일 중 가장 많은 것, 없으면 랜덤 */
function pickUnlockStyle(rng: Rng, b: Batter): Style {
  const owned = new Set<Style>([b.style, ...(b.style2 ? [b.style2] : [])]);
  const cands = (Object.entries(b.imprint) as [Style, number][]).filter(([s]) => !owned.has(s)).sort((a, c) => c[1] - a[1]);
  if (cands.length && cands[0][1] > 0) return cands[0][0];
  return rng.pick(STYLES.filter((s) => !owned.has(s)));
}

function addStars(rng: Rng, b: Batter, n: number) {
  for (let k = 0; k < n && b.stars < MAX_STARS; k++) {
    b.stars++;
    if (b.stars === 3 && !b.style2) { b.style2 = pickUnlockStyle(rng, b); applyStyle(b, b.style2); }
    if (b.stars === 5 && !b.style3) { b.style3 = pickUnlockStyle(rng, b); applyStyle(b, b.style3); b.distance += 5; }
  }
  if (b.stars >= MAX_STARS) b.gauge = 0;
}

/** 게이지만 더한다 (왕조의 감독 등). 오른 별 수를 돌려준다. */
export function addGauge(rng: Rng, b: Batter, amount: number): number {
  if (b.stars >= MAX_STARS) return 0;
  const before = b.stars;
  b.gauge += amount;
  const gained = Math.floor(b.gauge + 1e-9);
  if (gained > 0) { b.gauge -= gained; addStars(rng, b, gained); }
  return b.stars - before;
}

/** 먹이기: 같은 포지션이면 등급 무관. 받는 카드를 돌려준다 (같은 객체 수정). */
export function feedBatter(rng: Rng, target: Batter, material: Batter, bonusMult = 1): { stars: number; gaugeBefore: number } {
  const before = target.gauge;
  const starsBefore = target.stars;
  target.imprint[material.style] = (target.imprint[material.style] ?? 0) + 1;
  if (material.style2) target.imprint[material.style2] = (target.imprint[material.style2] ?? 0) + 1;
  let add = feedRate(target, material) * bonusMult;
  // 같은 등급은 지금의 합성 규칙: 별 = a + b + 1
  if (material.grade === target.grade) add = 1 + material.stars;
  target.gauge += add;
  const gained = Math.floor(target.gauge + 1e-9);
  if (gained > 0) { target.gauge -= gained; addStars(rng, target, gained); }
  return { stars: target.stars - starsBefore, gaugeBefore: before };
}

export const stylesOf = (b: Batter): Style[] => [b.style, ...(b.style2 ? [b.style2] : []), ...(b.style3 ? [b.style3] : [])];
export const hasStyle = (b: Batter, s: Style) => b.style === s || b.style2 === s || b.style3 === s;
export const offenseOf = (b: Batter) => (0.55 * b.contact + 0.45 * b.power + 0.1 * b.speed) * starMult(b.stars);
export const defenseOf = (b: Batter) => b.defense * starMult(b.stars);
export const salaryOf = (b: Batter) => Math.max(1, SALARY[b.grade] - (b.passive === 'veteran' ? 1 : 0));
export const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(MAX_STARS - n);
export const describeBatter = (b: Batter) => `${RARITY_NAME[b.grade]} ${POSITION_NAME[b.position]} ${STYLE_NAME[b.style]}` + (b.stars ? ` ${'★'.repeat(b.stars)}` : '');
