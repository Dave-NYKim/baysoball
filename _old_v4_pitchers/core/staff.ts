import { Grade, effectiveGrade, type PassiveKind, type Pitcher } from './cards';
import type { HandKind } from './hands';

/** 패시브 강도: 등급별 0..3 → 값 */
const scale = (g: Grade, lo: number, hi: number) => lo + (hi - lo) * (g / 3);

export interface PassiveDef { kind: PassiveKind; name: string; desc: (g: Grade) => string; value: (g: Grade) => number }

const pct = (v: number) => `${Math.round(v * 100)}%`;

export const PASSIVE_DEFS: Record<PassiveKind, PassiveDef> = {
  inningEater: { kind: 'inningEater', name: '이닝이터', value: (g) => scale(g, 0.5, 1.0), desc: (g) => `체력 소진 뒤 방어 감소 ${pct(scale(g, 0.5, 1.0))} 완화` },
  leftyMonster: { kind: 'leftyMonster', name: '좌완 괴물', value: (g) => scale(g, 0.1, 0.3), desc: (g) => `상대 좌타 공격 −${pct(scale(g, 0.1, 0.3))}` },
  groundBall: { kind: 'groundBall', name: '땅볼 유도', value: (g) => scale(g, 0.1, 0.3), desc: (g) => `수비 완성 시 실점 −${pct(scale(g, 0.1, 0.3))}` },
  strikeout: { kind: 'strikeout', name: '탈삼진', value: (g) => scale(g, 0.25, 0.55), desc: (g) => `매 이닝 ${pct(scale(g, 0.25, 0.55))} 확률로 상대 득점 0` },
  acePresence: { kind: 'acePresence', name: '에이스의 품격', value: (g) => scale(g, 0.05, 0.15), desc: (g) => `선발일 때 타선 공격 +${pct(scale(g, 0.05, 0.15))}` },
  setupMan: { kind: 'setupMan', name: '셋업맨', value: (g) => scale(g, 0.2, 0.5), desc: (g) => `7·8회 실점 −${pct(scale(g, 0.2, 0.5))}` },
  longRelief: { kind: 'longRelief', name: '롱릴리프', value: (g) => Math.round(scale(g, 1, 3)), desc: (g) => `교체 투수 체력 +${Math.round(scale(g, 1, 3))}` + (g >= Grade.Rare ? ', 투수 교체 시 교체 횟수 미소모' : '') },
  onePoint: { kind: 'onePoint', name: '원포인트', value: (g) => scale(g, 0.05, 0.15), desc: (g) => `상대 공격 −${pct(scale(g, 0.05, 0.15))} (좌타 상대)` },
  bullpenDay: { kind: 'bullpenDay', name: '불펜 데이', value: (g) => Math.round(scale(g, 38, 55)), desc: (g) => `선발 없을 때 불펜 방어 ${Math.round(scale(g, 38, 55))}` },
  mopUp: { kind: 'mopUp', name: '패전조', value: (g) => scale(g, 0.15, 0.4), desc: (g) => `지고 있는 이닝 실점 −${pct(scale(g, 0.15, 0.4))}` },
  closer: { kind: 'closer', name: '끝판왕', value: (g) => scale(g, 0.3, 0.75), desc: (g) => `9회 실점 −${pct(scale(g, 0.3, 0.75))}` },
  ironHeart: { kind: 'ironHeart', name: '강심장', value: (g) => scale(g, 0.5, 1.0), desc: (g) => `연장 실점 −${pct(scale(g, 0.5, 1.0))}` },
  saveCollector: { kind: 'saveCollector', name: '세이브 수집가', value: (g) => Math.round(scale(g, 5, 20)), desc: (g) => `1·2점 차 승리 보상 +${Math.round(scale(g, 5, 20))}` },
  shutdown: { kind: 'shutdown', name: '셧다운', value: (g) => scale(g, 0.1, 0.3), desc: (g) => `상대가 득점한 다음 이닝 상대 공격 −${pct(scale(g, 0.1, 0.3))}` },
  noHitterDream: { kind: 'noHitterDream', name: '노히터의 꿈', value: () => 1, desc: () => '7회까지 무실점이면 남은 이닝 실점 0' },
};
export const passiveName = (p: Pitcher) => PASSIVE_DEFS[p.passive].name;
export const passiveDesc = (p: Pitcher) => PASSIVE_DEFS[p.passive].desc(effectiveGrade(p));
export const passiveValue = (p: Pitcher) => PASSIVE_DEFS[p.passive].value(effectiveGrade(p));

// ---------- 코치 ----------

export type CoachKind = 'hitting' | 'running' | 'fielding' | 'pitching' | 'bench' | 'analyst' | 'mental' | 'foreign' | 'scout' | 'gm';
export type CallKind = 'pinchHit' | 'stealSign' | 'shift' | 'moundVisit' | 'bunt' | 'analyze' | 'timeout' | 'hitAndRun';

export interface CoachDef {
  kind: CoachKind; name: string; passive: string; cost: number;
  handLevels?: Partial<Record<HandKind, number>>;
  call?: { kind: CallKind; name: string; desc: string; uses: number };
}

export const COACHES: readonly CoachDef[] = [
  { kind: 'hitting', name: '타격코치', passive: '클린업 트리오·올스타 Lv+1', cost: 35, handLevels: { cleanup: 1, allStar: 1 }, call: { kind: 'pinchHit', name: '대타 작전', desc: '교체 횟수를 쓰지 않고 대타 1장', uses: 1 } },
  { kind: 'running', name: '주루코치', passive: '테이블세터 Lv+1, 준족 세트 강화', cost: 35, handLevels: { tableSetter: 1 }, call: { kind: 'stealSign', name: '도루 사인', desc: '다음 3이닝 득점 +15%', uses: 2 } },
  { kind: 'fielding', name: '수비코치', passive: '수비 커버 빈칸 1개 무시', cost: 35, call: { kind: 'shift', name: '수비 시프트', desc: '다음 3이닝 실점 −15%', uses: 1 } },
  { kind: 'pitching', name: '투수코치', passive: '선발 체력 +1', cost: 35, call: { kind: 'moundVisit', name: '마운드 방문', desc: '선발 체력 +1', uses: 2 } },
  { kind: 'bench', name: '벤치코치', passive: '교체 횟수 +1', cost: 40, call: { kind: 'bunt', name: '번트 작전', desc: '다음 3이닝 무득점 이닝 40% 확률로 1점', uses: 1 } },
  { kind: 'analyst', name: '전력분석관', passive: '상대 선발·보스 기믹 경기 전 공개', cost: 30, call: { kind: 'analyze', name: '상대 분석', desc: '다음 3이닝 상대 투수 방어 −8', uses: 1 } },
  { kind: 'mental', name: '멘탈코치', passive: '지고 있을 때 타선 +8%', cost: 40, call: { kind: 'timeout', name: '타임', desc: '보스 기믹을 다음 3이닝 끈다', uses: 1 } },
  { kind: 'foreign', name: '외국인 코치', passive: '좌우 지그재그 Lv+1', cost: 35, handLevels: { zigzag: 1 }, call: { kind: 'hitAndRun', name: '히트앤런', desc: '다음 3이닝 교타·준족 공격 +20%', uses: 1 } },
  { kind: 'scout', name: '스카우트', passive: '스카우트 팩 1장 더 보여줌', cost: 30 },
  { kind: 'gm', name: '단장', passive: '이자 상한 +3, 리롤 비용 고정', cost: 45 },
];
export const coachDef = (k: CoachKind) => COACHES.find((c) => c.kind === k)!;

// ---------- 명예의 전당 (바우처) ----------

export type VoucherKind = 'extraSub' | 'tenFlip' | 'sixthPitcher' | 'fourthCoach' | 'noFatigue' | 'packDiscount';
export interface VoucherDef { kind: VoucherKind; name: string; desc: string; cost: number }
export const VOUCHERS: readonly VoucherDef[] = [
  { kind: 'extraSub', name: '명예의 전당: 벤치의 달인', desc: '교체 횟수 +1 (영구)', cost: 40 },
  { kind: 'tenFlip', name: '명예의 전당: 선구안의 전설', desc: '10장 뒤집고 1장 버림', cost: 50 },
  { kind: 'sixthPitcher', name: '명예의 전당: 투수 왕국', desc: '투수진 6칸', cost: 50 },
  { kind: 'fourthCoach', name: '명예의 전당: 명장', desc: '코치 4칸', cost: 45 },
  { kind: 'noFatigue', name: '명예의 전당: 철완', desc: '선발 피로 없음', cost: 60 },
  { kind: 'packDiscount', name: '명예의 전당: 스카우트 거장', desc: '팩 가격 −40%', cost: 35 },
];
export const voucherDef = (k: VoucherKind) => VOUCHERS.find((v) => v.kind === k)!;

// ---------- 보스 ----------

export type BossKind = 'none' | 'leftyBoss' | 'underhand' | 'fireballer' | 'replay' | 'rain' | 'shift' | 'catcherLead';
export interface BossDef { kind: BossKind; name: string; desc: string }
export const BOSSES: readonly BossDef[] = [
  { kind: 'leftyBoss', name: '좌완 괴물', desc: '좌타자 컨택 −30%' },
  { kind: 'underhand', name: '언더핸드', desc: '거포 세트 무효' },
  { kind: 'fireballer', name: '강속구 에이스', desc: '1~3회 우리 득점 절반' },
  { kind: 'replay', name: '비디오 판독', desc: '교체 불가' },
  { kind: 'rain', name: '폭우', desc: '4회부터 우리 투수 체력 −2' },
  { kind: 'shift', name: '수비 시프트', desc: '교타 세트 무효, 득점 −10%' },
  { kind: 'catcherLead', name: '포수 리드', desc: '경기 시작 때 족보 하나를 끈다' },
];
export const bossDef = (k: BossKind) => BOSSES.find((b) => b.kind === k) ?? { kind: 'none', name: '', desc: '' };
