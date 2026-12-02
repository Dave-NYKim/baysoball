import type { Rng } from './rng';
import type { Hand } from './cards';

export type BossKind = 'none' | 'leftyBoss' | 'underhand' | 'fireballer' | 'rain' | 'shift' | 'catcherLead' | 'injury';
export const BOSS_KINDS: readonly BossKind[] = ['leftyBoss', 'underhand', 'fireballer', 'rain', 'shift', 'catcherLead', 'injury'];
export const BOSS_NAME: Record<BossKind, string> = { none: '', leftyBoss: '좌완 괴물', underhand: '언더핸드', fireballer: '강속구 에이스', rain: '폭우', shift: '수비 시프트', catcherLead: '포수 리드', injury: '주전 부상' };
export const BOSS_DESC: Record<BossKind, string> = {
  none: '', leftyBoss: '우리 좌타자 컨택 −30%', underhand: '거포 세트 무효', fireballer: '1~3회 우리 득점 절반', rain: '우리 수비 −10%',
  shift: '교타 세트 무효, 득점 −10%', catcherLead: '족보 하나 봉인', injury: '라인업 최고 등급 타자 1명 결장',
};

export interface Opponent { teamName: string; offense: number; defense: number; pitcherHand: Hand; leftyRatio: number; boss: BossKind }

const TEAMS = ['서울 타이탄즈', '부산 웨이브', '대구 라이온킹', '광주 썬더', '인천 시걸스', '대전 로켓츠', '수원 나이츠', '창원 돌핀스'];
/** 밸런스 노브. 시리즈 번호(1~8)로 지수 성장. */
export const OPP = { base: 50, growth: 1.24, bossMult: 1.05 };

export function generateOpponent(rng: Rng, series: number, seasonMult: number, isBoss: boolean, teamName: string): Opponent {
  const level = OPP.base * Math.pow(OPP.growth, series - 1) * seasonMult * (isBoss ? OPP.bossMult : 1);
  return { teamName, offense: level + rng.range(-3, 3), defense: level + rng.range(-3, 3), pitcherHand: rng.next() < 0.35 ? 'L' : 'R', leftyRatio: 0.3 + rng.next() * 0.3, boss: isBoss ? rng.pick(BOSS_KINDS) : 'none' };
}
/** 우리 쪽 "리그 평균 투수" 방어력: 상대 방어와 같은 수준 */
export const leagueDefense = (series: number, seasonMult: number) => OPP.base * Math.pow(OPP.growth, series - 1) * seasonMult;
export const pickTeamName = (rng: Rng, exclude: string[]) => rng.pick(TEAMS.filter((t) => !exclude.includes(t)));
