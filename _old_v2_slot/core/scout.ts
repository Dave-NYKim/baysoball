import type { Rng } from './rng';
import { Grade, GRADE_WEIGHTS, FIELDERS, PITCHER_ROLES, makeBatter, makePitcher, promote, type Player, type Position } from './player';

export const PITY_THRESHOLD = 12;
export const BATTER_SPIN_COST = 15;
export const PITCHER_SPIN_COST = 18;

/** 3x3 슬롯의 줄. 인덱스는 0~8 (행 우선). */
export const LINES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8],   // 가로
  [0, 3, 6], [1, 4, 7], [2, 5, 8],   // 세로
  [0, 4, 8], [2, 4, 6],              // 대각선
];

export interface SpinLine { cells: readonly [number, number, number]; kind: 'grade' | 'position'; award: Player }

export interface SpinResult {
  cells: Player[];        // 9칸의 후보
  lines: SpinLine[];      // 완성된 줄과 그 줄이 주는 선수
  awarded: Player[];      // 실제 받는 선수 (lines의 award 모음, 최대 4)
  pityForced: boolean;    // 천장 발동
}

/**
 * 스카우트 슬롯. 3x3 칸에 선수 9명이 뜨고,
 * 같은 등급 3개가 모인 줄마다 그 줄에서 1명, 같은 포지션 3개가 모인 줄(잭팟)은 한 등급 올려서 받는다.
 */
export class Scout {
  batterPity = 0;
  pitcherPity = 0;
  /** 유니크 확률 보정(%p) */
  eliteBonus = 0;
  spins = 0;

  constructor(private rng: Rng) {}

  get batterPityRemaining() { return Math.max(0, PITY_THRESHOLD - this.batterPity); }
  get pitcherPityRemaining() { return Math.max(0, PITY_THRESHOLD - this.pitcherPity); }

  private rollGrade(): Grade {
    const [w0, w1, w2] = GRADE_WEIGHTS;
    const w3 = GRADE_WEIGHTS[3] + this.eliteBonus;
    const r = this.rng.next() * (w0 + w1 + w2 + w3);
    return r < w0 ? Grade.Normal : r < w0 + w1 ? Grade.Special : r < w0 + w1 + w2 ? Grade.Rare : Grade.Elite;
  }

  private rollRole(): Position {
    const x = this.rng.next() * 100;  // 선발 40 / 중계 35 / 마무리 25
    return x < 40 ? PITCHER_ROLES[0] : x < 75 ? PITCHER_ROLES[1] : PITCHER_ROLES[2];
  }

  spinBatter(): SpinResult { return this.spin(false); }
  spinPitcher(): SpinResult { return this.spin(true); }

  private spin(pitcher: boolean): SpinResult {
    this.spins++;
    const pity = pitcher ? this.pitcherPity : this.batterPity;
    const forced = pity >= PITY_THRESHOLD;
    const make = (g: Grade) => pitcher ? makePitcher(this.rng, g, this.rollRole()) : makeBatter(this.rng, g, this.rng.pick(FIELDERS));
    const cells: Player[] = [];
    for (let i = 0; i < 9; i++) cells.push(make(this.rollGrade()));
    if (forced) {
      // 천장: 가운데 가로줄을 레어 이상 같은 등급으로 보장
      const g = this.rng.next() < 0.8 ? Grade.Rare : Grade.Elite;
      for (const i of [3, 4, 5]) cells[i] = make(g);
    }

    const lines: SpinLine[] = [];
    for (const L of LINES) {
      const [a, b, c] = L.map((i) => cells[i]);
      if (a.position === b.position && b.position === c.position) {
        // 잭팟: 같은 포지션 3개 → 줄에서 가장 높은 등급을 한 단계 올려 받는다
        const best = [a, b, c].reduce((x, y) => (y.grade > x.grade ? y : x));
        const award = best.grade < Grade.Elite ? promote(this.rng, best, best.grade + 1, best.tag) : best;
        lines.push({ cells: L, kind: 'position', award });
      } else if (a.grade === b.grade && b.grade === c.grade) {
        lines.push({ cells: L, kind: 'grade', award: this.rng.pick([a, b, c]) });
      }
    }
    const awarded = lines.slice(0, 4).map((l) => l.award);
    const gotRare = awarded.some((p) => p.grade >= Grade.Rare);
    if (pitcher) this.pitcherPity = gotRare ? 0 : this.pitcherPity + 1;
    else this.batterPity = gotRare ? 0 : this.batterPity + 1;
    return { cells, lines, awarded, pityForced: forced };
  }
}
