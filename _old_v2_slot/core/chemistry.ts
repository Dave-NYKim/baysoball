import type { Player } from './player';

export type ChemKind = 'keystone' | 'battery' | 'tableSetter' | 'cleanup';

export interface ChemDef { kind: ChemKind; name: string; desc: string }

export const CHEMS: readonly ChemDef[] = [
  { kind: 'keystone', name: '키스톤 콤비', desc: '유격수와 2루수 등급이 같으면 상대 득점 -10%' },
  { kind: 'battery', name: '배터리', desc: '포수가 있고 선발이 제구왕이면 선발 방어 +8' },
  { kind: 'tableSetter', name: '테이블세터', desc: '1·2번이 모두 준족이면 공격 +5' },
  { kind: 'cleanup', name: '클린업 트리오', desc: '3·4·5번이 모두 거포면 공격 +8' },
];
export const chemDef = (k: ChemKind) => CHEMS.find((c) => c.kind === k)!;

/**
 * 발동 중인 케미. lineup은 포지션 순(C,1B,2B,3B,SS,LF,CF,RF,DH), order는 타순 → 라인업 인덱스.
 */
export function activeChems(lineup: readonly (Player | null)[], order: readonly number[], starter: Player | null, catcherTrainer: boolean): ChemKind[] {
  const list: ChemKind[] = [];
  const ss = lineup[4], b2 = lineup[2], c = lineup[0];
  if (ss && b2 && ss.grade === b2.grade) list.push('keystone');
  if (c && starter && (catcherTrainer || starter.tag === 'control')) list.push('battery');
  const bat = (i: number) => lineup[order[i]];
  if (bat(0)?.tag === 'speedster' && bat(1)?.tag === 'speedster') list.push('tableSetter');
  if (bat(2)?.tag === 'slugger' && bat(3)?.tag === 'slugger' && bat(4)?.tag === 'slugger') list.push('cleanup');
  return list;
}
