// あとから足した場と、ふりかえりで、遊び方ごとの差が残っているか（SPEC.md 6章）。

import { describe, expect, test } from 'vitest';
import { createFactory, createGame } from '../../src/sim';
import { isSpotTool } from '../../src/sim/balance';
import type { GameState, MorningAction, SpotId } from '../../src/sim/types';
import { NONE, RETRO, SEEDS, STANDUP } from './helpers';
import {
  board,
  busiestOn,
  cardsOf,
  expectCards,
  expectNear,
  isOnTime,
  isSolved,
  moveTo,
  play,
  rateOf,
  type Plan,
} from './plays';

describe('あとから足した場', () => {
  const start = (tool: 'evening' | 'chat' | 'progress'): MorningAction => ({ type: 'place', tool });
  const playAll = (plan: Plan) => SEEDS.map((seed) => play(createGame(seed), plan));
  const onTime = (plan: Plan) => rateOf(playAll(plan), isOnTime);
  /** 間に合う割合と、終わったカードの平均を、前に測ったものと比べる。割合を返す */
  const expectRow = (name: string, plan: Plan, measured: number, cards: number) => {
    const games = playAll(plan);
    expectNear(rateOf(games, isOnTime), measured, name);
    expectCards(cardsOf(games), cards, name);
    return rateOf(games, isOnTime);
  };

  test('夕会は、朝会の代わりになる。両方開くと、手間に負ける', () => {
    expectRow('夕会とかんばん', { 1: start('evening'), 2: board }, 0.75, 17.7);
    expectRow('良い手順に夕会', { 1: STANDUP, 2: board, 3: start('evening') }, 0.685, 17.6);
    expect(onTime({ 1: STANDUP, 2: start('evening') })).toBeLessThanOrEqual(0.07);
  });

  test('良い手順に足すと、チャットではかえって悪くなり、進み具合表では悪くならない', () => {
    const good = expectRow('良い手順', { 1: STANDUP, 2: board }, 0.865, 17.85);
    const written = expectRow(
      '良い手順に進み具合表', { 1: STANDUP, 2: board, 3: start('progress') }, 0.905, 17.9,
    );
    expect(written).toBeGreaterThanOrEqual(good);
    expectRow('良い手順にチャット', { 1: STANDUP, 2: board, 3: start('chat') }, 0.26, 16.8);
  });

  test('金曜のふりかえりは、開いても大きくは遅れない。それだけでは間に合わない', () => {
    expectRow('5日目', { 1: STANDUP, 2: board, 5: RETRO }, 0.8, 17.75);
    expectRow('10日目', { 1: STANDUP, 2: board, 10: RETRO }, 0.76, 17.75);
    expectRow('5日目と10日目', { 1: STANDUP, 2: board, 5: RETRO, 10: RETRO }, 0.675, 17.6);
    expect(onTime({ 5: RETRO, 10: RETRO })).toBeLessThanOrEqual(0.05);
  });

  test('ふりかえりで考えたとおりに月曜に変えると、何も変えないより、うまくいく', () => {
    const factories = SEEDS.slice(0, 150).map((seed) => createFactory(seed));
    /** 金曜に考えたことを、月曜にする。場所が要るなら、金曜にいちばん人が通った所にする */
    const follow = (state: GameState): MorningAction => {
      const events = state.history.flatMap((d) => d.ticks.flatMap((t) => t.events));
      const wish = events.findLast((e) => e.type === 'retro_held')?.note.wish;
      if (!wish) return NONE;
      const { tool, how } = wish;
      const spot = busiestOn(state, 5);
      if (how === 'move') return moveTo(5)(state);
      if (!isSpotTool(tool)) return { type: how === 'reduce' ? 'remove' : 'place', tool };
      if (how === 'start') return { type: 'place', tool, spot };
      const extra = state.tools[tool].findLast((t) => t.spot !== spot);
      return extra ? { type: 'remove', tool, from: extra.spot } : NONE;
    };
    const onlyBoard: Plan = { 2: (state) => (state.tools.kanban.length ? NONE : board(state)) };
    const kept = factories.map((f) => play(f, onlyBoard));
    const changed = factories.map((f) => play(f, { ...onlyBoard, 5: RETRO, 6: follow }));
    expect(rateOf(changed, isOnTime)).toBeGreaterThanOrEqual(rateOf(kept, isOnTime) + 0.05);
    expect(rateOf(changed, isSolved)).toBeGreaterThanOrEqual(rateOf(kept, isSolved) + 0.08);
  });

  test('朝会に足すあんどんは、部署の中より、みんなが通る場所のほうがずっと効く', () => {
    const rate = (name: string, spot: (state: GameState) => SpotId, measured: number, cards: number) =>
      expectRow(
        `朝会とあんどん、${name}`,
        { 1: STANDUP, 2: (state) => ({ type: 'place', tool: 'andon', spot: spot(state) }) },
        measured,
        cards,
      );
    const loud = rate('人がよく通る場所', (state) => busiestOn(state, 1), 0.36, 17.15);
    expect(rate('製造ライン脇', () => 'line', 0.04, 15.3)).toBeLessThanOrEqual(loud - 0.25);
    // 会議室では、朝会で集まった全員が灯りを見る。それでも、鳴らしに行ける人がめったにいない
    expect(rate('会議室', () => 'meeting', 0.025, 15.05)).toBeLessThanOrEqual(loud - 0.25);
  });

  test('朝会で言い出せなかった人も、同じ日にあんどんなら鳴らせる', () => {
    const plan = { 1: STANDUP, 2: { type: 'place', tool: 'andon', spot: 'line' } as const };
    let second = 0;
    for (const seed of SEEDS)
      for (const { ticks } of play(createGame(seed), plan).history.slice(1)) {
        const events = ticks.flatMap((t) => t.events);
        const said = events.flatMap((e) => (e.type === 'said_at_standup' ? [e.blockId] : []));
        // 9時台より前から止まっていたのに、朝会では「順調です」と言っていた
        const kept = ticks[0]!.hidden.filter((h) => h.cause === 'unsaid').map((h) => h.blockId);
        for (const e of events)
          if (e.type === 'andon_rung' && kept.includes(e.blockId) && !said.includes(e.blockId)) second++;
      }
    expect(second).toBeGreaterThan(SEEDS.length / 10);
  });

  test('チャットだけ、進み具合表だけ、全部置く、のどれでも間に合わない', () => {
    expect(onTime({ 1: start('chat') })).toBeLessThanOrEqual(0.2);
    expect(onTime({ 1: start('progress') })).toBeLessThanOrEqual(0.05);
    expect(
      onTime({
        1: STANDUP,
        2: board,
        3: start('evening'),
        4: start('chat'),
        5: start('progress'),
        6: (state) => ({ type: 'place', tool: 'andon', spot: busiestOn(state, 1) }),
      }),
    ).toBeLessThanOrEqual(0.2);
  });
});
