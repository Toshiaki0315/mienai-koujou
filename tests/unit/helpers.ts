// 単体テスト用に、決まった状況の工場を作る。

import { createFactory, createGame, playDay } from '../../src/sim';
import { BALANCE, forEachMember, MEMBERS } from '../../src/sim/balance';
import type {
  Block,
  Board,
  GameState,
  MemberId,
  MorningAction,
  SimEvent,
  SpotId,
} from '../../src/sim/types';

export const NONE: MorningAction = { type: 'none' };
export const STANDUP: MorningAction = { type: 'place', tool: 'standup' };
export const RETRO: MorningAction = { type: 'hold', tool: 'retro' };

/** 朝の操作。いくつかあれば、した順に並べる */
export type Morning = MorningAction | readonly MorningAction[];

export const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);

/** 詰まりが1件も起きない工場。trust は全員の信頼 */
export function calmGame(seed = 1, trust = 55): GameState {
  const state = createGame(seed);
  state.blocks = [];
  for (const m of MEMBERS) state.members[m].trust = trust;
  return state;
}

/** 今朝できる操作の数を増やす。いくつかの場を、同じ朝に置いて確かめるため */
export const withLimit = (state: GameState, morningLimit: number): GameState => ({
  ...state,
  morningLimit,
});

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
    overload: null,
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

/** まだ何も書いていないボード */
export const blankBoard = (spot: SpotId, freshness = 0.9): Board => ({
  spot,
  freshness,
  cards: forEachMember(() => null),
});

/** 何日目の朝に何をするかを並べて、10日間を遊ぶ */
export function playActions(
  seed: number,
  actions: Record<number, Morning>,
  create = createGame,
): GameState {
  let state = create(seed);
  while (state.day <= BALANCE.days) state = playDay(state, actions[state.day] ?? NONE);
  return state;
}

/** 課題と2週目の出来事がある工場で、途中からチャットを始める。5つの課題と3つの出来事が、どれも出てくる */
export const REAL_FACTORIES: readonly GameState[] = SEEDS.slice(0, 40).map((seed) =>
  playActions(seed, { 6: { type: 'place', tool: 'chat' } }, createFactory),
);

/** 新しい場を入れた遊び方。どの場も、どれかには出てくる */
export const CROWDED: Record<string, Record<number, Morning>> = {
  夕会とチャット: { 1: { type: 'place', tool: 'evening' }, 2: { type: 'place', tool: 'chat' } },
  'ボード3枚と、朝会と夕会': {
    1: STANDUP,
    2: { type: 'place', tool: 'kanban', spot: 'entrance' },
    3: { type: 'add', tool: 'kanban', spot: 'tea' },
    4: { type: 'add', tool: 'kanban', spot: 'corridor' },
    5: { type: 'place', tool: 'evening' },
    7: { type: 'move', tool: 'kanban', from: 'tea', spot: 'line' },
    9: { type: 'remove', tool: 'kanban', from: 'entrance' },
  },
  'あんどん3つと、進み具合表': {
    1: { type: 'place', tool: 'andon', spot: 'line' },
    2: { type: 'add', tool: 'andon', spot: 'itdesk' },
    3: { type: 'add', tool: 'andon', spot: 'corridor' },
    4: { type: 'place', tool: 'progress' },
    6: { type: 'place', tool: 'chat' },
    8: { type: 'remove', tool: 'andon', from: 'itdesk' },
  },
  'ふりかえりで、変えられる数を増やす': {
    1: RETRO,
    2: [STANDUP, { type: 'place', tool: 'kanban', spot: 'tea' }],
    3: [RETRO, { type: 'place', tool: 'evening' }],
    4: [{ type: 'place', tool: 'chat' }, RETRO],
    5: [
      { type: 'remove', tool: 'chat' },
      { type: 'remove', tool: 'evening' },
      { type: 'move', tool: 'kanban', spot: 'meeting' },
      RETRO,
    ],
  },
};

export const eventsOf = (state: GameState): SimEvent[] =>
  state.history.flatMap((d) => d.ticks.flatMap((t) => t.events));

export const lastDay = (state: GameState) => state.history.at(-1)!;
