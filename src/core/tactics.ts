/** 작전카드 = 조커 5칸. 포지션·등급·별·연봉 없음. 가격과 슬롯이 제약. */
export type TacticKind =
  // 투수 운용
  | 'aceRotation' | 'leftySpecialist' | 'groundBall' | 'strikeoutShow' | 'setupCrew' | 'closer' | 'ironHeart' | 'bullpenDay' | 'noHitter' | 'mopUp'
  // 타선 작전
  | 'bigBall' | 'smallBall' | 'zigzagLineup' | 'cleanupBeliever' | 'leadoffTheory' | 'ninthMan' | 'rallyCap' | 'chasers' | 'allStarManager' | 'rifleCorps'
  // 수비·운영
  | 'shift' | 'ironInfield' | 'analyst' | 'scoutMaster' | 'farmCoach' | 'veteranDiscount' | 'owner' | 'compound' | 'tradeMaster' | 'dynasty';

export type TacticTier = 'common' | 'uncommon' | 'rare';
export interface TacticDef { kind: TacticKind; name: string; desc: string; price: number; tier: TacticTier; group: '투수' | '타선' | '운영' }

export const TACTIC_SLOTS = 5;

export const TACTICS: readonly TacticDef[] = [
  { kind: 'aceRotation', name: '에이스 로테이션', desc: '1~6회 실점 −20%', price: 30, tier: 'common', group: '투수' },
  { kind: 'leftySpecialist', name: '좌완 스페셜리스트', desc: '상대 좌타 비율만큼 실점 − (최대 −35%)', price: 35, tier: 'uncommon', group: '투수' },
  { kind: 'groundBall', name: '땅볼 유도', desc: '수비 완성이면 실점 −30%', price: 35, tier: 'uncommon', group: '투수' },
  { kind: 'strikeoutShow', name: '탈삼진 쇼', desc: '매 이닝 30% 확률로 상대 득점 0', price: 45, tier: 'rare', group: '투수' },
  { kind: 'setupCrew', name: '필승조', desc: '7·8회 실점 −45%', price: 35, tier: 'uncommon', group: '투수' },
  { kind: 'closer', name: '끝판왕', desc: '9회 실점 −70%', price: 50, tier: 'rare', group: '투수' },
  { kind: 'ironHeart', name: '강심장', desc: '연장 실점 0', price: 25, tier: 'common', group: '투수' },
  { kind: 'bullpenDay', name: '불펜 데이', desc: '작전카드 2장 이하일 때 실점 −15%', price: 15, tier: 'common', group: '투수' },
  { kind: 'noHitter', name: '노히터의 꿈', desc: '7회까지 무실점이면 남은 이닝 실점 0', price: 70, tier: 'rare', group: '투수' },
  { kind: 'mopUp', name: '패전조', desc: '지고 있는 이닝 실점 −30%', price: 25, tier: 'common', group: '투수' },
  { kind: 'bigBall', name: '빅볼', desc: '거포 세트 조건 −1명, 거포 세트 효과 +50%', price: 45, tier: 'rare', group: '타선' },
  { kind: 'smallBall', name: '스몰볼', desc: '준족·교타 세트 조건 −1명', price: 45, tier: 'rare', group: '타선' },
  { kind: 'zigzagLineup', name: '지그재그 타선', desc: '좌우 지그재그 족보 Lv+2', price: 35, tier: 'uncommon', group: '타선' },
  { kind: 'cleanupBeliever', name: '클린업 신봉자', desc: '클린업 트리오 Lv+2, 3·4·5번 공격 +10%', price: 35, tier: 'uncommon', group: '타선' },
  { kind: 'leadoffTheory', name: '리드오프 이론', desc: '테이블세터 Lv+2, 1~3회 득점 +15%', price: 35, tier: 'uncommon', group: '타선' },
  { kind: 'ninthMan', name: '9회의 사나이', desc: '9회·연장 공격 ×2', price: 50, tier: 'rare', group: '타선' },
  { kind: 'rallyCap', name: '몰아치기', desc: '3점↑ 낸 다음 이닝 공격 +40%', price: 35, tier: 'uncommon', group: '타선' },
  { kind: 'chasers', name: '추격조', desc: '지고 있는 이닝 공격 +20%', price: 25, tier: 'common', group: '타선' },
  { kind: 'allStarManager', name: '올스타 감독', desc: '레어↑ 타자 1명당 공격 +2%', price: 40, tier: 'uncommon', group: '타선' },
  { kind: 'rifleCorps', name: '소총부대', desc: '노멀 타자 1명당 공격 +4%', price: 25, tier: 'common', group: '타선' },
  { kind: 'shift', name: '수비 시프트', desc: '수비 구멍 1개 무시', price: 25, tier: 'common', group: '운영' },
  { kind: 'ironInfield', name: '철벽 내야', desc: '키스톤 콤비 Lv+2, 내야 수비 +15', price: 35, tier: 'uncommon', group: '운영' },
  { kind: 'analyst', name: '전력분석관', desc: '보스 기믹 공개 + 보스 효과 절반', price: 40, tier: 'uncommon', group: '운영' },
  { kind: 'scoutMaster', name: '스카우트 거장', desc: '뽑기 −2, 5연속 −10', price: 30, tier: 'common', group: '운영' },
  { kind: 'farmCoach', name: '2군 코치', desc: '먹이기 게이지 +50%', price: 30, tier: 'common', group: '운영' },
  { kind: 'veteranDiscount', name: '베테랑 우대', desc: '라인업 연봉 총액 −3', price: 40, tier: 'uncommon', group: '운영' },
  { kind: 'owner', name: '구단주', desc: '시리즈 승리 보상 +15', price: 30, tier: 'common', group: '운영' },
  { kind: 'compound', name: '복리', desc: '이자 상한 +3', price: 25, tier: 'common', group: '운영' },
  { kind: 'tradeMaster', name: '트레이드 마스터', desc: '방출 환급 ×3', price: 20, tier: 'common', group: '운영' },
  { kind: 'dynasty', name: '왕조의 감독', desc: '시리즈 승리마다 라인업 전원 게이지 +25%', price: 60, tier: 'rare', group: '운영' },
];
export const tacticDef = (k: TacticKind) => TACTICS.find((t) => t.kind === k)!;
export const TIER_WEIGHT: Record<TacticTier, number> = { common: 60, uncommon: 30, rare: 10 };
