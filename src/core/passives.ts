import { Grade, type Position } from './cards';

/** 타자 패시브. 카드마다 하나, 포지션 풀에서 뽑힌다. 강도는 등급으로 보간. */
export type PassiveKind =
  // 포수
  | 'pitchCalling' | 'armBehind' | 'framing' | 'batteryCore'
  // 1루
  | 'powerInstinct' | 'softHands' | 'clutch'
  // 2루
  | 'dpMachine' | 'linker' | 'keystoneMate'
  // 3루
  | 'hotCorner' | 'buntKiller' | 'closerBat'
  // 유격
  | 'range' | 'fieldGeneral' | 'doublePlayDuo'
  // 좌익
  | 'strongArm' | 'wallGuard' | 'rally'
  // 중견
  | 'cfRange' | 'leadoff' | 'sprint'
  // 우익
  | 'laserArm' | 'lineDrive' | 'walkOff'
  // 공통
  | 'veteran' | 'prospect' | 'star' | 'cheerLeader' | 'ironMan';

export interface PassiveDef {
  kind: PassiveKind;
  name: string;
  /** 등급 0~3 → 설명 */
  desc: (g: Grade) => string;
  /** 등급 0~3 → 수치 */
  value: (g: Grade) => number;
}

const lerp = (g: Grade, lo: number, hi: number) => lo + (hi - lo) * (g / 3);
const pct = (v: number) => `${Math.round(v * 100)}%`;

export const PASSIVES: Record<PassiveKind, PassiveDef> = {
  pitchCalling: { kind: 'pitchCalling', name: '투수 리드', value: (g) => lerp(g, 0.04, 0.12), desc: (g) => `전 이닝 실점 −${pct(lerp(g, 0.04, 0.12))}` },
  armBehind: { kind: 'armBehind', name: '도루 저지', value: (g) => lerp(g, 0.10, 0.30), desc: (g) => `상대 득점권 득점 −${pct(lerp(g, 0.10, 0.30))}` },
  framing: { kind: 'framing', name: '프레이밍', value: (g) => lerp(g, 0.08, 0.25), desc: (g) => `7·8·9회 실점 −${pct(lerp(g, 0.08, 0.25))}` },
  batteryCore: { kind: 'batteryCore', name: '배터리 코어', value: (g) => (g >= Grade.Rare ? 1 : 0), desc: () => '배터리 족보 항상 발동 (레어↑ Lv+1)' },
  powerInstinct: { kind: 'powerInstinct', name: '장타 본능', value: () => 1, desc: () => '거포 세트에 1명 더 센 것으로 침' },
  softHands: { kind: 'softHands', name: '포구 안정', value: (g) => lerp(g, 0.5, 1.0), desc: (g) => `수비 구멍 페널티 ${pct(lerp(g, 0.5, 1.0))} 완화` },
  clutch: { kind: 'clutch', name: '클러치', value: (g) => lerp(g, 0.08, 0.25), desc: (g) => `득점권 득점 +${pct(lerp(g, 0.08, 0.25))}` },
  dpMachine: { kind: 'dpMachine', name: '병살 제조기', value: (g) => lerp(g, 0.06, 0.20), desc: (g) => `실점 −${pct(lerp(g, 0.06, 0.20))}` },
  linker: { kind: 'linker', name: '연결 고리', value: (g) => lerp(g, 0.06, 0.18), desc: (g) => `앞 타자가 교타·선구안이면 공격 +${pct(lerp(g, 0.06, 0.18))}` },
  keystoneMate: { kind: 'keystoneMate', name: '키스톤 메이트', value: (g) => 1 + Math.floor(g / 1.5), desc: (g) => `키스톤 콤비 족보 Lv+${1 + Math.floor(g / 1.5)}` },
  hotCorner: { kind: 'hotCorner', name: '핫코너', value: (g) => lerp(g, 0.08, 0.25), desc: (g) => `1~3회 실점 −${pct(lerp(g, 0.08, 0.25))}` },
  buntKiller: { kind: 'buntKiller', name: '번트 처리', value: () => 1, desc: () => '상대 준족 공격 무효' },
  closerBat: { kind: 'closerBat', name: '해결사', value: (g) => lerp(g, 0.05, 0.15), desc: (g) => `3·4·5번에 있으면 공격 +${pct(lerp(g, 0.05, 0.15))}` },
  range: { kind: 'range', name: '수비 범위', value: (g) => (g >= Grade.Unique ? 2 : 1), desc: (g) => `수비 구멍 ${g >= Grade.Unique ? 2 : 1}개 무시` },
  fieldGeneral: { kind: 'fieldGeneral', name: '사령탑', value: (g) => lerp(g, 0.01, 0.03), desc: (g) => `발동 족보 1개당 실점 −${pct(lerp(g, 0.01, 0.03))}` },
  doublePlayDuo: { kind: 'doublePlayDuo', name: '더블 플레이', value: (g) => lerp(g, 0.06, 0.12), desc: (g) => `2루수가 레어↑이면 실점 −${pct(lerp(g, 0.06, 0.12))}` },
  strongArm: { kind: 'strongArm', name: '강견', value: (g) => lerp(g, 0.05, 0.15), desc: (g) => `실점 −${pct(lerp(g, 0.05, 0.15))}` },
  wallGuard: { kind: 'wallGuard', name: '담장 지킴이', value: (g) => lerp(g, 0.25, 0.5), desc: (g) => `상대 장타 실점 −${pct(lerp(g, 0.25, 0.5))} (3점↑ 이닝)` },
  rally: { kind: 'rally', name: '몰아치기', value: (g) => lerp(g, 0.10, 0.30), desc: (g) => `3점↑ 낸 다음 이닝 공격 +${pct(lerp(g, 0.10, 0.30))}` },
  cfRange: { kind: 'cfRange', name: '중견 수비', value: () => 1, desc: () => '외야 수비 구멍 페널티 무효' },
  leadoff: { kind: 'leadoff', name: '리드오프', value: () => 1, desc: () => '1번에 있으면 테이블세터가 준족 1명으로 발동' },
  sprint: { kind: 'sprint', name: '질주', value: () => 1, desc: () => '준족 세트에 1명 더 센 것으로 침' },
  laserArm: { kind: 'laserArm', name: '레이저 송구', value: (g) => lerp(g, 0.08, 0.25), desc: (g) => `7·8·9회 실점 −${pct(lerp(g, 0.08, 0.25))}` },
  lineDrive: { kind: 'lineDrive', name: '라인드라이브', value: () => 1, desc: () => '교타 세트에 1명 더 센 것으로 침' },
  walkOff: { kind: 'walkOff', name: '끝내기', value: (g) => lerp(g, 0.15, 0.5), desc: (g) => `9회·연장 공격 +${pct(lerp(g, 0.15, 0.5))}` },
  veteran: { kind: 'veteran', name: '베테랑', value: () => 1, desc: () => '연봉 −1 (최소 1)' },
  prospect: { kind: 'prospect', name: '유망주', value: () => 0.5, desc: () => '먹이기 게이지 +50%' },
  star: { kind: 'star', name: '스타', value: () => 1, desc: () => '자기 스타일 세트 조건 −1명' },
  cheerLeader: { kind: 'cheerLeader', name: '응원 단장', value: (g) => Math.round(lerp(g, 5, 15)), desc: (g) => `시리즈 승리 보상 +${Math.round(lerp(g, 5, 15))}` },
  ironMan: { kind: 'ironMan', name: '철인', value: (g) => Math.round(lerp(g, 10, 30)), desc: (g) => `수비 +${Math.round(lerp(g, 10, 30))}` },
};

const COMMON: PassiveKind[] = ['veteran', 'prospect', 'star', 'cheerLeader', 'ironMan'];
export const PASSIVE_POOL: Record<Position, PassiveKind[]> = {
  C: ['pitchCalling', 'armBehind', 'framing', 'batteryCore'],
  '1B': ['powerInstinct', 'softHands', 'clutch'],
  '2B': ['dpMachine', 'linker', 'keystoneMate'],
  '3B': ['hotCorner', 'buntKiller', 'closerBat'],
  SS: ['range', 'fieldGeneral', 'doublePlayDuo'],
  LF: ['strongArm', 'wallGuard', 'rally'],
  CF: ['cfRange', 'leadoff', 'sprint'],
  RF: ['laserArm', 'lineDrive', 'walkOff'],
};
/** 포지션 풀 80% / 공통 20% */
export function rollPassive(rnd: () => number, pos: Position): PassiveKind {
  const pool = rnd() < 0.8 ? PASSIVE_POOL[pos] : COMMON;
  return pool[Math.floor(rnd() * pool.length)];
}
