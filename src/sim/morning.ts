// 朝の操作。SPEC.md 4.3

import { BALANCE, MEMBERS } from './balance';
import { forEachMember } from './create';
import type { DayLog, GameState, MorningAction, OverheadKind, MemberId } from './types';

/** その人の借りに積み、場に使った時間としても残す */
export function loseTime(
  state: GameState,
  overhead: DayLog['overhead'],
  kind: OverheadKind,
  hours: number,
  members: readonly MemberId[] = MEMBERS,
): void {
  for (const m of members) state.members[m].debt += hours;
  overhead[kind] += hours * members.length;
}

/** 今のボードの前で起きたことは、ボードの場所が変わったり、なくなったりしたら忘れる */
function forgetBoardVisits(state: GameState): void {
  for (const block of state.blocks) {
    block.overlooked = false;
    block.notUpdated = false;
  }
}

/** 朝の操作を state に反映する。できない操作なら例外 */
export function applyAction(
  state: GameState,
  overhead: DayLog['overhead'],
  action: MorningAction,
): void {
  if (action.type === 'none') return;
  const { tools } = state;
  const isPlaced = Boolean(tools[action.tool]);

  if (action.type === 'place') {
    if (isPlaced) throw new Error(`すでに置いてあります: ${action.tool}`);
    if (action.tool === 'standup') tools.standup = true;
    else if (action.tool === 'andon') tools.andon = { spot: action.spot };
    else
      tools.kanban = {
        spot: action.spot,
        freshness: BALANCE.kanban.freshStart,
        cards: forEachMember(() => null),
      };
    return;
  }

  if (!isPlaced) throw new Error(`まだ置いていません: ${action.tool}`);

  if (action.type === 'remove') {
    if (action.tool === 'standup') tools.standup = false;
    else tools[action.tool] = null;
  } else {
    tools[action.tool]!.spot = action.spot;
    if (action.tool === 'kanban') tools.kanban!.freshness = BALANCE.kanban.freshAfterMove;
    loseTime(state, overhead, 'move', BALANCE.moveHours);
  }
  if (action.tool === 'kanban') forgetBoardVisits(state);
}
