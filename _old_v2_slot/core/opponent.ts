import type { Rng } from './rng';
import { randomName, type Hand } from './player';
import { BOSS_DESC, type BossKind } from './legend';

export interface Opponent {
  teamName: string;
  offense: number;
  starterName: string;
  starterHand: Hand;
  starterDefense: number;
  starterStamina: number;
  relief: number;
  closer: number;
  style: string;
  boss: BossKind;
}

const TEAMS = ['서울 타이탄즈', '부산 웨이브', '대구 라이온킹', '광주 썬더', '인천 시걸스', '대전 로켓츠', '수원 나이츠', '창원 돌핀스', '고양 폭스', '제주 오름'];

/** 밸런스 노브 */
export const OPP = { base: 44, growth: 1.09 };

export function generateOpponent(rng: Rng, series: number, seasonMult: number, boss: BossKind): Opponent {
  const level = OPP.base * Math.pow(OPP.growth, series - 1) * seasonMult;
  const o: Opponent = {
    teamName: rng.pick(TEAMS),
    offense: level + rng.range(-4, 4),
    starterName: randomName(rng),
    starterHand: rng.next() < 0.35 ? 'L' : 'R',
    starterDefense: level + rng.range(-5, 5),
    starterStamina: 5 + rng.int(3),
    relief: level * 0.85 + rng.range(-3, 3),
    closer: level * 0.95 + rng.range(-3, 3),
    style: '',
    boss,
  };
  if (boss === 'aceTeam') o.starterDefense *= 1.4;
  if (boss === 'homerunArmy') o.offense *= 1.3;
  o.style = boss !== 'none' ? BOSS_DESC[boss]
    : o.offense > o.starterDefense + 3 ? '타격 팀: 투수전으로 끌고 가라'
    : o.starterDefense > o.offense + 3 ? '투수 팀: 선발이 지치는 후반을 노려라'
    : '밸런스 팀';
  return o;
}
