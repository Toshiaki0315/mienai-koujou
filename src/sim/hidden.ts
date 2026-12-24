// 見えていない時間の理由。SPEC.md 5章

import type { Block, Board, GameState, HiddenCause, Overload } from './types';

/** 人に伝える場が1つもないか。進み具合表は、自分で気づくためのものなので数えない */
const hasNoPlace = ({ kanban, andon, standup, evening, chat }: GameState['tools']) =>
  !kanban.length && !andon.length && !standup && !evening && !chat;

/** そのボードの札に、この詰まりが「止まり」と書いてあるか */
export const isWrittenOn = (board: Board, block: Block) =>
  board.cards[block.owner]?.blockId === block.id;

/** どれか1枚のボードに、この詰まりが「止まり」と書いてあるか */
export const isOnBoard = (tools: GameState['tools'], block: Block) =>
  tools.kanban.some((board) => isWrittenOn(board, block));

/** 上から順に、最初に当てはまったものを理由にする */
export function hiddenCause(tools: GameState['tools'], block: Block): HiddenCause {
  if (hasNoPlace(tools)) return 'no_place';
  if (!block.noticed) return 'unnoticed';
  if (isOnBoard(tools, block)) return block.overlooked ? 'stale' : 'no_chance';
  if (block.unsaid) return 'unsaid';
  if (block.notUpdated) return 'stale';
  return 'no_chance';
}

/** 場が多すぎて伝わらなかったのか。本人が気づいて、何かの場で出したあとにだけ起きる */
export function overloadOf(tools: GameState['tools'], block: Block): Overload | null {
  return hasNoPlace(tools) || !block.noticed ? null : block.overload;
}
