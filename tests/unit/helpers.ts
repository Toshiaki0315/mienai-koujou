// 単体テスト用に、決まった状況の工場を作る。

import { createGame, playDay } from '../../src/sim';
import { MEMBERS } from '../../src/sim/balance';
import type { Block, GameState, MemberId, MorningAction, SimEvent } from '../../src/sim/types';

export const NONE: MorningAction = { type: 'none' };
export const STANDUP: MorningAction = { type: 'place', tool: 'standup' };

export const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

/** 詰まりが1件も起きない工場。trust は全員の信頼 */
export function calmGame(seed = 1, trust = 55): GameState {
  const state = createGame(seed);
  state.blocks = [];
  for (const m of MEMBERS) state.members[m].trust = trust;
  return state;
}

/** owner が、1枚目のカードで止まったところから始める */
export function addOpenBlock(
  state: GameState,
  owner: MemberId,
  needs: MemberId,
  over: Partial<Block> = {},
): Block {
  const block: Block = {
    id: `${owner}-test`,
    owner,
    needs,
    status: 'open',
    startedAt: { day: 0, tick: 7 },
    solvedAt: null,
    solvedBy: null,
    card: 0,
    at: 1,
    stuckHours: 0,
    noticed: false,
    rung: false,
    unsaid: false,
    overlooked: false,
    notUpdated: false,
    ...over,
  };
  state.blocks.push(block);
  state.members[owner].progress = block.at;
  return block;
}

export function playDays(state: GameState, count: number, action = NONE): GameState {
  let next = state;
  for (let i = 0; i < count; i++) next = playDay(next, i === 0 ? action : NONE);
  return next;
}

export const eventsOf = (state: GameState): SimEvent[] =>
  state.history.flatMap((d) => d.ticks.flatMap((t) => t.events));

export const lastDay = (state: GameState) => state.history.at(-1)!;
