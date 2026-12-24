// 場に使った時間。使った人は、そのぶん仕事が遅れる（SPEC.md 4.3）

import { MEMBERS } from './balance';
import type { DayLog, GameState, MemberId, OverheadKind } from './types';

/** 書き換えてよい state と、その日の場に使った時間 */
export interface Ledger {
  readonly state: GameState;
  readonly overhead: DayLog['overhead'];
}

export const noOverhead = (): DayLog['overhead'] => ({
  standup: 0,
  evening: 0,
  retro: 0,
  gather: 0,
  kanban: 0,
  duplicate: 0,
  confusion: 0,
  andon: 0,
  chat: 0,
  progress: 0,
  move: 0,
  check: 0,
});

/** その人の借りに積み、場に使った時間としても残す */
export function loseTime(
  { state, overhead }: Ledger,
  kind: OverheadKind,
  hours: number,
  members: readonly MemberId[] = MEMBERS,
): void {
  for (const m of members) state.members[m].debt += hours;
  overhead[kind] += hours * members.length;
}
