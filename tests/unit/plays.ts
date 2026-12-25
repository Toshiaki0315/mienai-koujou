// 難しさを測るための遊び方（SPEC.md 6章）。
// どれも、画面で見える情報（前を通った回数、置いてある場、知らされた出来事）だけで判断する。

import { expect } from 'vitest';
import { getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import type { GameState, MemberId, MorningAction, SpotId } from '../../src/sim/types';
import { goalsOf, reviewWeek } from '../../src/screen/review';
import { NONE } from './helpers';

export type Step = MorningAction | ((state: GameState) => MorningAction);
export type Plan = Record<number, Step>;

/** 共用の場所を、day 日目に全員がよく前を通った順に並べたもの */
export function rankedOn(state: GameState, day: number): SpotId[] {
  const { ticks } = state.history[day - 1]!;
  const score = (spot: SpotId) => {
    const each = MEMBERS.map(
      (m: MemberId) => ticks.filter((t) => t.members[m].passed.includes(spot)).length,
    );
    const total = each.reduce((a, b) => a + b, 0);
    return Math.min(...each) * 100 + each.filter(Boolean).length * 10 + total;
  };
  return [...SHARED_SPOTS].sort((a, b) => score(b) - score(a));
}

/** day 日目に、全員がいちばんよく前を通った共用の場所 */
export const busiestOn = (state: GameState, day: number): SpotId => rankedOn(state, day)[0]!;

export const board = (state: GameState): MorningAction => ({
  type: 'place',
  tool: 'kanban',
  spot: busiestOn(state, 1),
});

/** day 日目に人がよく通った場所へ、かんばんを動かす。もうあれば、何もしない */
export const moveTo =
  (day: number) =>
  (state: GameState): MorningAction => {
    const spot = busiestOn(state, day);
    const { kanban } = state.tools;
    if (!kanban.length || kanban.some((b) => b.spot === spot)) return NONE;
    return { type: 'move', tool: 'kanban', from: kanban[0]!.spot, spot };
  };

export function play(start: GameState, plan: Plan): GameState {
  let state = start;
  while (state.day <= BALANCE.days) {
    const step = plan[state.day] ?? NONE;
    state = playDay(state, typeof step === 'function' ? step(state) : step);
  }
  return state;
}

export const rateOf = (games: readonly GameState[], isGood: (game: GameState) => boolean) =>
  games.filter(isGood).length / games.length;
export const isOnTime = (state: GameState) => getResult(state).onTime;
export const isSolved = (state: GameState) =>
  goalsOf(reviewWeek(state, 2), state.factory.challenge).every((goal) => goal.met);

export const cardsOf = (games: readonly GameState[]) =>
  games.reduce((sum, game) => sum + getResult(game).cardsDone, 0) / games.length;

/** 終わったカードの平均が、前に測ったものから0.3枚を超えてずれていないか */
export const expectCards = (mean: number, measured: number, what: string) =>
  expect(Math.abs(mean - measured), `${what}：${mean}枚（前は ${measured}枚）`).toBeLessThanOrEqual(0.3);

/** 前に測った割合から、7ポイントを超えてずれていないか。ずれたら、規則の読み違いを疑う（SPEC.md 6章） */
export const expectNear = (rate: number, measured: number, what: string) =>
  expect(Math.abs(rate - measured), `${what}：${rate}（前は ${measured}）`).toBeLessThanOrEqual(0.0701);
