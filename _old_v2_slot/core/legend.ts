export type Plaque = 'bronze' | 'silver' | 'gold';

export type LegendKind =
  | 'cleanup4' | 'ironArm' | 'rifleCorps' | 'owner' | 'scoutMaster' | 'catcherTrainer' | 'baseCoach'
  | 'rookieMaker' | 'streakMaker' | 'analyst' | 'leftyKiller' | 'bullpenWizard' | 'luckyCharm' | 'trainer' | 'chemPreacher'
  | 'gambler' | 'mercenary' | 'ninthMan' | 'rebuilder' | 'hallCurator' | 'dynasty';

export interface LegendDef { kind: LegendKind; plaque: Plaque; name: string; desc: string }

export const PLAQUE_NAME: Record<Plaque, string> = { bronze: '동판', silver: '은판', gold: '금판' };
export const PLAQUE_COST: Record<Plaque, number> = { bronze: 40, silver: 60, gold: 90 };
/** 레전드 연봉 (샐러리캡) */
export const PLAQUE_SALARY: Record<Plaque, number> = { bronze: 2, silver: 3, gold: 5 };
export const LEGEND_BASE_SLOTS = 5;
export const LEGEND_PULL_COST = 70;

export const LEGENDS: readonly LegendDef[] = [
  { kind: 'cleanup4', plaque: 'bronze', name: '전설의 4번', desc: '거포 타자 파워 +20%' },
  { kind: 'ironArm', plaque: 'bronze', name: '철완', desc: '1차전 선발 방어 +25%' },
  { kind: 'rifleCorps', plaque: 'bronze', name: '소총부대 대장', desc: '노멀 타자 1명당 공격 +2' },
  { kind: 'owner', plaque: 'bronze', name: '구단주', desc: '시리즈 수입 +30' },
  { kind: 'scoutMaster', plaque: 'bronze', name: '스카우트 거장', desc: '뽑기 비용 -3' },
  { kind: 'catcherTrainer', plaque: 'bronze', name: '포수 조련사', desc: '배터리 케미: 선발 태그 무관' },
  { kind: 'baseCoach', plaque: 'bronze', name: '주루코치', desc: '준족 타자 공격 +3' },
  { kind: 'rookieMaker', plaque: 'silver', name: '신인왕 제조기', desc: '노멀끼리 육성하면 레어' },
  { kind: 'streakMaker', plaque: 'silver', name: '연승 메이커', desc: '연승 1경기당 공격 +5%, 패배 시 리셋' },
  { kind: 'analyst', plaque: 'silver', name: '전력분석의 신', desc: '상대 불펜·성향 전부 공개' },
  { kind: 'leftyKiller', plaque: 'silver', name: '좌완 킬러', desc: '상대 선발이 좌완이면 공격 +15%' },
  { kind: 'bullpenWizard', plaque: 'silver', name: '불펜 마술사', desc: '중계·마무리 방어 +20%, 빈 불펜 x1.5' },
  { kind: 'luckyCharm', plaque: 'silver', name: '행운의 부적', desc: '유니크 확률 +2%p' },
  { kind: 'trainer', plaque: 'silver', name: '트레이너', desc: '부상 보스 무효, 투수 피로 없음' },
  { kind: 'chemPreacher', plaque: 'silver', name: '케미 전도사', desc: '발동 케미 1개당 공격 +3%' },
  { kind: 'gambler', plaque: 'gold', name: '도박사', desc: '매 이닝 득점 x2 또는 0' },
  { kind: 'mercenary', plaque: 'gold', name: '먹튀', desc: '공격·방어 +30%. 3시리즈 뒤 떠남' },
  { kind: 'ninthMan', plaque: 'gold', name: '9회의 사나이', desc: '9회 공격 x2' },
  { kind: 'rebuilder', plaque: 'gold', name: '리빌딩 장인', desc: '육성 재료를 노멀로 돌려받음' },
  { kind: 'hallCurator', plaque: 'gold', name: '명예의 전당 관장', desc: '보유 레전드 1명당 공격 +2%' },
  { kind: 'dynasty', plaque: 'gold', name: '왕조의 감독', desc: '레전드 슬롯 +1' },
];

export interface LegendSlot {
  def: LegendDef;
  /** 먹튀 전용. -1이면 영구 */
  seriesLeft: number;
  disabledThisSeries: boolean;
}
export const legendActive = (l: LegendSlot) => !l.disabledThisSeries;

export type BossKind = 'none' | 'aceTeam' | 'homerunArmy' | 'rainout' | 'injury' | 'hallClosed';
export const BOSS_KINDS: readonly BossKind[] = ['aceTeam', 'homerunArmy', 'rainout', 'injury', 'hallClosed'];
export const BOSS_NAME: Record<BossKind, string> = {
  none: '', aceTeam: '에이스 원맨팀', homerunArmy: '홈런 군단', rainout: '우천 취소', injury: '주전 부상', hallClosed: '명예의 전당 폐쇄',
};
export const BOSS_DESC: Record<BossKind, string> = {
  none: '', aceTeam: '상대 선발 방어 x1.4', homerunArmy: '상대 공격 x1.3', rainout: '우리 2차전 선발 등판 불가',
  injury: '라인업 타자 1명 결장 (트레이너로 무효)', hallClosed: '레전드 1명 이번 시리즈 비활성',
};
