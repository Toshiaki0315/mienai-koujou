// 見えていない時間の理由。SPEC.md 5章

import type { Block, GameState, HiddenCause } from './types';

/** 場が1つもないか */
const hasNoPlace = ({ kanban, standup, andon }: GameState['tools']) =>
  !kanban && !standup && !andon;

/** 札に、この詰まりが「止まり」と書いてあるか */
export const isOnBoard = (tools: GameState['tools'], block: Block) =>
  tools.kanban?.cards[block.owner]?.blockId === block.id;

/** 上から順に、最初に当てはまったものを理由にする */
export function hiddenCause(tools: GameState['tools'], block: Block): HiddenCause {
  if (hasNoPlace(tools)) return 'no_place';
  if (!block.noticed) return 'unnoticed';
  if (isOnBoard(tools, block)) return block.overlooked ? 'stale' : 'no_chance';
  if (block.unsaid) return 'unsaid';
  if (block.notUpdated) return 'stale';
  return 'no_chance';
}
