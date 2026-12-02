import type { Rng } from './rng';
import { randomName, type Hand } from './cards';
import type { BossKind } from './staff';
import { BOSSES } from './staff';

export interface Opponent {
  teamName: string;
  offense: number;
  pitcherName: string;
  pitcherHand: Hand;
  pitcherDef: number;
  pitcherStamina: number;
  bullpen: number;
  boss: BossKind;
  leftyRatio: number;   // 상대 타선 좌타 비율 (원포인트·좌완 괴물 계산용)
}

const TEAMS = ['서울 타이탄즈', '부산 웨이브', '대구 라이온킹', '광주 썬더', '인천 시걸스', '대전 로켓츠', '수원 나이츠', '창원 돌핀스'];

/** 밸런스 노브. 시리즈 번호(1~8)로 지수 성장. */
export const OPP = { base: 48, growth: 1.12, bossMult: 1.05 };

export function generateOpponent(rng: Rng, series: number, seasonMult: number, isBoss: boolean, teamName: string): Opponent {
  const level = OPP.base * Math.pow(OPP.growth, series - 1) * seasonMult * (isBoss ? OPP.bossMult : 1);
  return {
    teamName,
    offense: level + rng.range(-3, 3),
    pitcherName: randomName(rng),
    pitcherHand: rng.next() < 0.35 ? 'L' : 'R',
    pitcherDef: level + rng.range(-4, 4),
    pitcherStamina: 5 + rng.int(3),
    bullpen: level * 0.85,
    boss: isBoss ? rng.pick(BOSSES).kind : 'none',
    leftyRatio: 0.3 + rng.next() * 0.3,
  };
}

export const pickTeamName = (rng: Rng, exclude: string[]) => rng.pick(TEAMS.filter((t) => !exclude.includes(t)));
