// かんばんとあんどんを、どこに、いくつ置くかで、差が残っているか（SPEC.md 6章）。
// 割合とカードの平均は、事情のない工場200で測った。

import { describe, expect, test } from 'vitest';
import { createGame } from '../../src/sim';
import type { GameState, MorningAction, SpotId } from '../../src/sim/types';
import { SEEDS, STANDUP } from './helpers';
import {
  board,
  busiestOn,
  cardsOf,
  expectCards,
  expectNear,
  isOnTime,
  moveTo,
  play,
  rankedOn,
  rateOf,
  type Plan,
} from './plays';

const boardAt = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'kanban', spot });
/** 1日目に、人がよく通った順で i 番目の場所に、かんばんを足す */
const addBoard =
  (i: number) =>
  (state: GameState): MorningAction => ({ type: 'add', tool: 'kanban', spot: rankedOn(state, 1)[i]! });

describe('置き場所と数', () => {
  test.each<[string, number, number, Plan]>([
    ['良い手順に、かんばんを1枚足す', 0.39, 17.1, { 1: STANDUP, 2: board, 3: addBoard(1) }],
    ['良い手順に、かんばんを2枚足す', 0.15, 16.3, { 1: STANDUP, 2: board, 3: addBoard(1), 4: addBoard(2) }],
    ['会議室のかんばんを、3日目に良い場所へ動かす', 0.735, 17.7, { 1: STANDUP, 2: boardAt('meeting'), 3: moveTo(1) }],
    ['会議室のかんばんのほかに、良い場所にもう1枚足す', 0.175, 16.6, { 1: STANDUP, 2: boardAt('meeting'), 3: addBoard(0) }],
    ['人の流れを見ずに、入口に置く', 0.58, 17.4, { 1: STANDUP, 2: boardAt('entrance') }],
    [
      '良い手順に、あんどんを足す',
      0.415,
      17.15,
      { 1: STANDUP, 2: board, 3: (state) => ({ type: 'place', tool: 'andon', spot: busiestOn(state, 1) }) },
    ],
  ])('%s', (name, onTime, cards, plan) => {
    const games = SEEDS.map((seed) => play(createGame(seed), plan));
    expectNear(rateOf(games, isOnTime), onTime, name);
    expectCards(cardsOf(games), cards, name);
  });
});
