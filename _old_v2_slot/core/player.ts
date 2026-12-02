import type { Rng } from './rng';

export enum Grade { Normal = 0, Special = 1, Rare = 2, Elite = 3 }
export type Position = 'C' | '1B' | '2B' | '3B' | 'SS' | 'LF' | 'CF' | 'RF' | 'DH' | 'SP' | 'RP' | 'CP';
export type Hand = 'L' | 'R';
export type Tag = 'none' | 'slugger' | 'contact' | 'speedster' | 'eye' | 'flame' | 'control' | 'workhorse';

/** 디아블로2식 등급: 노멀(흰) / 매직(파랑) / 레어(노랑) / 유니크(황금) */
export const GRADE_NAMES = ['노멀', '매직', '레어', '유니크'] as const;
export const GRADE_MULT = [1.0, 1.3, 1.7, 2.2] as const;
/** 뽑기 확률(%) */
export const GRADE_WEIGHTS = [55, 30, 12, 3] as const;

/** 수비 포지션 9개. 라인업 슬롯 인덱스와 1:1. */
export const FIELDERS: readonly Position[] = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'];
/** 투수 역할 3개. 투수진 슬롯 인덱스와 1:1. */
export const PITCHER_ROLES: readonly Position[] = ['SP', 'RP', 'CP'];

export const POSITION_NAME: Record<Position, string> = {
  C: '포수', '1B': '1루', '2B': '2루', '3B': '3루', SS: '유격', LF: '좌익', CF: '중견', RF: '우익', DH: '지타',
  SP: '선발', RP: '중계', CP: '마무리',
};

export const TAG_NAME: Record<Tag, string> = {
  none: '', slugger: '거포', contact: '교타', speedster: '준족', eye: '선구안', flame: '강속구', control: '제구왕', workhorse: '이닝이터',
};
const BATTER_TAGS: readonly Tag[] = ['slugger', 'contact', 'speedster', 'eye'];
const PITCHER_TAGS: readonly Tag[] = ['flame', 'control', 'workhorse'];

export interface Player {
  id: number;
  name: string;
  grade: Grade;
  position: Position;
  hand: Hand;
  tag: Tag;
  // 타자
  contact: number; power: number; speed: number; defense: number;
  // 투수
  stuff: number; control: number; stamina: number;
}

let nextId = 1;
const clamp = (v: number) => Math.max(1, Math.min(99, Math.round(v)));
const stat = (rng: Rng, mult: number) => clamp((30 + rng.int(26)) * mult);

const FAMILY = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권', '황', '안', '송', '류', '홍'];
const GIVEN = ['민준', '서준', '도윤', '예준', '시우', '하준', '주원', '지호', '지후', '준서', '건우', '현우', '우진', '선우', '유찬', '정우', '승우', '민재', '재윤', '태양', '성민', '동현', '지훈', '영호', '광현', '대호', '병호', '용규', '현진', '찬호'];
export const randomName = (rng: Rng) => rng.pick(FAMILY) + rng.pick(GIVEN);

export const isPitcher = (p: Player) => p.position === 'SP' || p.position === 'RP' || p.position === 'CP';
export const gradeName = (p: Player) => GRADE_NAMES[p.grade];
export const tagName = (p: Player) => TAG_NAME[p.tag];
export const releaseValue = (p: Player) => 3 + 4 * p.grade;
/** 연봉 (샐러리캡 계산용). 등급별 1/2/4/7 */
export const SALARY_BY_GRADE = [1, 2, 4, 7] as const;
export const salaryOf = (p: Player) => SALARY_BY_GRADE[p.grade];
/** 타자 공격 기여도 */
export const offense = (p: Player) => 0.55 * p.contact + 0.45 * p.power + 0.1 * p.speed;
/** 투수 방어력 (체력 반영 전) */
export const defenseRating = (p: Player) => 0.6 * p.stuff + 0.4 * p.control;
export const describe = (p: Player) => `${gradeName(p)} ${POSITION_NAME[p.position]} ${p.name}`;

export function makeBatter(rng: Rng, grade: Grade, position: Position): Player {
  const tag: Tag = grade === Grade.Normal && rng.next() < 0.5 ? 'none' : rng.pick(BATTER_TAGS);
  const m = GRADE_MULT[grade];
  const p: Player = {
    id: nextId++, name: randomName(rng), grade, position, hand: rng.next() < 0.4 ? 'L' : 'R', tag,
    contact: stat(rng, m), power: stat(rng, m), speed: stat(rng, m), defense: stat(rng, m),
    stuff: 0, control: 0, stamina: 0,
  };
  applyTag(p);
  return p;
}

export function makePitcher(rng: Rng, grade: Grade, role: Position): Player {
  const tag: Tag = grade === Grade.Normal && rng.next() < 0.5 ? 'none' : rng.pick(PITCHER_TAGS);
  const m = GRADE_MULT[grade];
  const baseStamina = role === 'SP' ? 4 + grade + rng.int(2) : role === 'RP' ? 2 + Math.floor(grade / 2) : 1 + Math.floor(grade / 2);
  const p: Player = {
    id: nextId++, name: randomName(rng), grade, position: role, hand: rng.next() < 0.35 ? 'L' : 'R', tag,
    contact: 0, power: 0, speed: 0, defense: 0,
    stuff: stat(rng, m), control: stat(rng, m), stamina: Math.min(9, baseStamina),
  };
  applyTag(p);
  return p;
}

function applyTag(p: Player) {
  switch (p.tag) {
    case 'slugger': p.power = clamp(p.power + 12); p.contact = clamp(p.contact - 6); break;
    case 'contact': p.contact = clamp(p.contact + 10); break;
    case 'speedster': p.speed = clamp(p.speed + 14); break;
    case 'eye': p.contact = clamp(p.contact + 5); break;
    case 'flame': p.stuff = clamp(p.stuff + 12); p.stamina = Math.max(1, p.stamina - 1); break;
    case 'control': p.control = clamp(p.control + 12); break;
    case 'workhorse': p.stamina = Math.min(9, p.stamina + 2); break;
  }
}

/** 육성: 같은 포지션·등급 둘 → 한 등급 위. 능력치는 재굴림, 이름·손은 a 유지, 태그는 지정. */
export function promote(rng: Rng, a: Player, newGrade: Grade, keepTag: Tag): Player {
  const p = isPitcher(a) ? makePitcher(rng, newGrade, a.position) : makeBatter(rng, newGrade, a.position);
  p.name = a.name;
  p.hand = a.hand;
  p.tag = keepTag;
  return p;
}
