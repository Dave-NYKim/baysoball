import type { Rng } from './rng';

export enum Grade { Normal = 0, Magic = 1, Rare = 2, Unique = 3 }
export const GRADE_MULT = [1.0, 1.3, 1.7, 2.2] as const;
/** 강화 별: 0~5. 별 하나당 +8% (곱). 3★에서 두 번째 스타일, 5★ 풀스타. */
export const MAX_STARS = 5;
export const STAR_BONUS = 0.08;
export const starMult = (stars: number) => 1 + STAR_BONUS * stars;
/** 팩에서 나오는 확률(%) */
export const GRADE_WEIGHTS = [55, 30, 12, 3] as const;

export type Position = 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF';
export const POSITIONS: readonly Position[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF'];
export const POSITION_NAME: Record<Position, string> = { C: '포수', '1B': '1루', '2B': '2루', '3B': '3루', SS: '유격', LF: '좌익', CF: '중견', RF: '우익' };

export type Style = 'slugger' | 'contact' | 'speed' | 'eye' | 'glove';
export const STYLES: readonly Style[] = ['slugger', 'contact', 'speed', 'eye', 'glove'];
export const STYLE_NAME: Record<Style, string> = { slugger: '거포', contact: '교타', speed: '준족', eye: '선구안', glove: '수비수' };

export type Hand = 'L' | 'R';
export type Role = 'SP' | 'RP' | 'CP';
export const ROLE_NAME: Record<Role, string> = { SP: '선발', RP: '중계', CP: '마무리' };

export interface Batter {
  kind: 'batter';
  id: number;
  name: string;
  grade: Grade;
  position: Position;
  style: Style;
  style2: Style | null;   // 3★에서 열림
  style3: Style | null;   // 5★에서 열림
  hand: Hand;
  /** 강화 별 0~5 (합성으로 오름) */
  stars: number;
  /** 별 0 기준 능력치. 표시·계산은 starMult를 곱한다 */
  contact: number; power: number; speed: number; defense: number;
  /** 서명 숫자: 비거리(m). 등급 공개 연출용 */
  distance: number;
}

export type PassiveKind =
  | 'inningEater' | 'leftyMonster' | 'groundBall' | 'strikeout' | 'acePresence'
  | 'setupMan' | 'longRelief' | 'onePoint' | 'bullpenDay' | 'mopUp'
  | 'closer' | 'ironHeart' | 'saveCollector' | 'shutdown' | 'noHitterDream';

export interface Pitcher {
  kind: 'pitcher';
  id: number;
  name: string;
  grade: Grade;
  role: Role;
  hand: Hand;
  stars: number;
  stuff: number; control: number; stamina: number;
  passive: PassiveKind;
  /** 서명 숫자: 최고 구속(km/h) */
  velocity: number;
  /** 피로: 선발 등판 뒤 2 → 1 → 0 */
  fatigue: number;
}

export type Card = Batter | Pitcher;

let nextId = 1;
const clamp = (v: number) => Math.max(1, Math.min(99, Math.round(v)));
const stat = (rng: Rng, mult: number) => clamp((30 + rng.int(26)) * mult);

const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍', '전', '고', '문', '양', '손', '배', '백', '허', '유', '남'];
const GIVEN_A = ['민', '서', '도', '예', '시', '하', '주', '지', '준', '건', '현', '우', '선', '유', '정', '승', '재', '태', '성', '동', '영', '광', '대', '병', '용', '찬', '진', '원', '규', '상'];
const GIVEN_B = ['준', '우', '윤', '호', '후', '서', '원', '찬', '민', '재', '혁', '훈', '현', '수', '석', '기', '열', '빈', '환', '률'];
export function randomName(rng: Rng, used?: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const n = rng.pick(FAMILY) + rng.pick(GIVEN_A) + rng.pick(GIVEN_B);
    if (!used || !used.has(n)) { used?.add(n); return n; }
  }
  return rng.pick(FAMILY) + rng.pick(GIVEN_A) + rng.pick(GIVEN_B);
}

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

export function makeBatter(rng: Rng, grade: Grade, opts: { position?: Position; style?: Style; used?: Set<string> } = {}): Batter {
  const m = GRADE_MULT[grade];
  const style = opts.style ?? rng.pick(STYLES);
  const b: Batter = {
    kind: 'batter', id: nextId++, name: randomName(rng, opts.used), grade,
    position: opts.position ?? rng.pick(POSITIONS), style,
    style2: null, style3: null,
    hand: rng.next() < 0.4 ? 'L' : 'R',
    stars: 0,
    contact: stat(rng, m), power: stat(rng, m), speed: stat(rng, m), defense: stat(rng, m),
    distance: 0,
  };
  applyStyle(b, style);
  const base = [70, 90, 110, 125][grade], span = [20, 20, 15, 15][grade];
  b.distance = base + rng.int(span);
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

export const PASSIVES_BY_ROLE: Record<Role, PassiveKind[]> = {
  SP: ['inningEater', 'leftyMonster', 'groundBall', 'strikeout', 'acePresence'],
  RP: ['setupMan', 'longRelief', 'onePoint', 'bullpenDay', 'mopUp'],
  CP: ['closer', 'ironHeart', 'saveCollector', 'shutdown', 'noHitterDream'],
};

export function makePitcher(rng: Rng, grade: Grade, opts: { role?: Role; used?: Set<string> } = {}): Pitcher {
  const m = GRADE_MULT[grade];
  const x = rng.next() * 100;
  const role = opts.role ?? (x < 40 ? 'SP' : x < 75 ? 'RP' : 'CP');
  let passives = PASSIVES_BY_ROLE[role];
  if (grade < Grade.Unique) passives = passives.filter((p) => p !== 'noHitterDream');
  const baseStamina = role === 'SP' ? 5 + grade : role === 'RP' ? 2 + Math.floor(grade / 2) : 1 + Math.floor(grade / 2);
  const p: Pitcher = {
    kind: 'pitcher', id: nextId++, name: randomName(rng, opts.used), grade, role,
    hand: rng.next() < 0.35 ? 'L' : 'R',
    stars: 0,
    stuff: stat(rng, m), control: stat(rng, m), stamina: Math.min(9, baseStamina),
    passive: rng.pick(passives),
    velocity: [128, 140, 148, 154][grade] + rng.int([12, 8, 6, 8][grade]),
    fatigue: 0,
  };
  return p;
}

/** 합성: 같은 포지션·같은 희귀도. 별 = a + b + 1 (최대 5). 3★에서 두 번째 스타일이 열린다. */
export function mergeBatters(rng: Rng, a: Batter, b: Batter): Batter {
  const stars = Math.min(MAX_STARS, a.stars + b.stars + 1);
  const r: Batter = { ...a, stars };
  if (stars >= 3 && !r.style2) { r.style2 = rng.pick(STYLES.filter((s) => s !== r.style)); applyStyle(r, r.style2); }
  if (stars >= MAX_STARS && !r.style3) { r.style3 = rng.pick(STYLES.filter((s) => s !== r.style && s !== r.style2)); applyStyle(r, r.style3); r.distance = Math.max(a.distance, b.distance) + 5; }
  return r;
}
export const stylesOf = (b: Batter): Style[] => [b.style, ...(b.style2 ? [b.style2] : []), ...(b.style3 ? [b.style3] : [])];
export function mergePitchers(a: Pitcher, b: Pitcher): Pitcher {
  const stars = Math.min(MAX_STARS, a.stars + b.stars + 1);
  const r: Pitcher = { ...a, stars };
  if (stars >= MAX_STARS) r.stamina = Math.min(9, r.stamina + 1);
  return r;
}
/** 패시브 강도용 유효 등급: 3★ 이상이면 한 단계 위로 (유니크는 그대로) */
export const effectiveGrade = (p: Pitcher): Grade => (p.stars >= 3 && p.grade < Grade.Unique ? p.grade + 1 : p.grade);

export const offenseOf = (b: Batter) => (0.55 * b.contact + 0.45 * b.power + 0.1 * b.speed) * starMult(b.stars);
export const defenseOf = (p: Pitcher) => (0.6 * p.stuff + 0.4 * p.control) * starMult(p.stars);
/** 표시용 능력치 (별 반영) */
export const shown = (v: number, s: number) => Math.min(99, Math.round(v * starMult(s)));
export const hasStyle = (b: Batter, s: Style) => b.style === s || b.style2 === s || b.style3 === s;
export const starText = (n: number) => '★'.repeat(n) + '☆'.repeat(MAX_STARS - n);
export const RARITY_NAME = ['노멀', '매직', '레어', '유니크'] as const;
export const describeBatter = (b: Batter) => `${RARITY_NAME[b.grade]} ${POSITION_NAME[b.position]} ${STYLE_NAME[b.style]}` + (b.stars ? ` ${'★'.repeat(b.stars)}` : '');
export const describePitcher = (p: Pitcher) => `${RARITY_NAME[p.grade]} ${ROLE_NAME[p.role]}` + (p.stars ? ` ${'★'.repeat(p.stars)}` : '');
