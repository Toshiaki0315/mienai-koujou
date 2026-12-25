// 難しさを測るための遊び方（SPEC.md 6章）。
// どれも、画面で見える情報（前を通った回数、置いてある場、知らされた出来事）だけで判断する。

import { expect } from 'vitest';
import { getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import type { GameState, MemberId, MorningAction, SpotId } from '../../src/sim/types';
import { goalsOf, reviewWeek } from '../../src/screen/review';
import { NONE, STANDUP } from './helpers';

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

/** 人がよく通る場所の1枚だけを残す */
export const gatherBoards = (state: GameState): MorningAction => {
  const { kanban } = state.tools;
  const extra = kanban.findLast((b) => b.spot !== busiestOn(state, 1));
  return kanban.length > 1 && extra ? { type: 'remove', tool: 'kanban', from: extra.spot } : NONE;
};

export const dropAndon = (state: GameState): MorningAction => {
  const last = state.tools.andon.at(-1);
  return last ? { type: 'remove', tool: 'andon', from: last.spot } : NONE;
};

/** 2週目の出来事に応える */
export const respond = (state: GameState): MorningAction => {
  const type = state.factory.incident?.type;
  if (type === 'novelty' && state.day === 6) return { type: 'place', tool: 'progress' };
  if (type === 'trip' && state.day === 6) return { type: 'place', tool: 'chat' };
  if (type === 'trip' && state.day === 8) return { type: 'remove', tool: 'chat' };
  return type === 'detour' && state.day === 7 ? moveTo(6)(state) : NONE;
};

/** 続けて遊ぶときの1週目。足りない場を足し、増えすぎた場を減らし、人の通る所へかんばんを動かす */
const repair = (state: GameState): MorningAction => {
  const { day, tools } = state;
  if (!tools.standup) return STANDUP;
  if (tools.andon.length) return dropAndon(state);
  if (day === 1) return NONE;
  if (!tools.kanban.length) return board(state);
  return tools.kanban.length > 1 ? gatherBoards(state) : moveTo(1)(state);
};

/** 続けて遊ぶときの2週目。もうある場は、置き直さない */
const answer = (state: GameState): MorningAction => {
  const { chat, progress } = state.tools;
  const action = respond(state);
  const isThere = action.type === 'place' && (action.tool === 'chat' ? chat : progress);
  return isThere ? NONE : action;
};

const everyDay = (step: Step): Plan =>
  Object.fromEntries(Array.from({ length: BALANCE.days }, (_, i) => [i + 1, step]));
const isFirstWeek = ({ day }: GameState) => day <= BALANCE.daysPerWeek;
/** 1週目に場を直すだけ */
export const REPAIR = everyDay((s) => (isFirstWeek(s) ? repair(s) : NONE));
/** 1週目に場を直し、2週目の出来事にも応える */
export const REPAIR_AND_ANSWER = everyDay((s) => (isFirstWeek(s) ? repair(s) : answer(s)));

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
