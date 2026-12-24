// ふりかえりと、1日の朝にできる操作の数（SPEC.md 4.6）

import { describe, expect, test } from 'vitest';
import { createGame, playDay } from '../../src/sim';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { MorningAction, SpotId } from '../../src/sim/types';
import { CHAIRS, meetingPlace, standingPoint } from '../../src/screen/layout';
import { publicDay, publicMorning } from '../../src/screen/public-day';
import { poseAt } from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import {
  addOpenBlock,
  calmGame,
  eventsOf,
  lastDay,
  NONE,
  RETRO,
  SEEDS,
  STANDUP,
  withLimit,
} from './helpers';

const board = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'kanban', spot });
const EVENING: MorningAction = { type: 'place', tool: 'evening' };

describe('1日の朝にできる操作の数', () => {
  test('はじめは1つまで。2つめは受け付けない', () => {
    const state = createGame(1);
    expect(state.morningLimit).toBe(1);
    expect(playDay(state, [STANDUP]).tools.standup).toBe(true);
    expect(() => playDay(state, [STANDUP, board('tea')])).toThrow();
  });

  test('いくつか選べるときは、選んだ順にすべて効く', () => {
    expect(playDay(withLimit(createGame(1), 2), [STANDUP, board('tea')]).tools).toMatchObject({
      standup: true,
      kanban: [{ spot: 'tea' }],
    });
  });

  test('何もしない操作は、数に入れず、記録にも残さない', () => {
    const next = playDay(withLimit(createGame(1), 2), [NONE, STANDUP, NONE, board('tea')]);
    expect(lastDay(next).actions).toEqual([STANDUP, board('tea')]);
    expect(lastDay(playDay(createGame(1), NONE)).actions).toEqual([]);
  });

  test('1つだけなら、並びで渡しても同じ結果になる', () => {
    expect(playDay(createGame(3), [STANDUP])).toEqual(playDay(createGame(3), STANDUP));
  });
});

describe('ふりかえり', () => {
  test('開いた次の朝から、変えられる数が1つ増える。開くたびに増える', () => {
    let state = createGame(1);
    // 開くこと自体も、その朝の1つに数える
    expect(() => playDay(state, [RETRO, STANDUP])).toThrow();
    state = playDay(state, RETRO);
    expect(publicMorning(state)).toMatchObject({ limit: 2, tools: { retro: false } });
    expect(() => playDay(state, [STANDUP, board('tea')])).not.toThrow();
    expect(() => playDay(state, [STANDUP, board('tea'), EVENING])).toThrow();
    expect(playDay(state, [STANDUP, RETRO]).morningLimit).toBe(3);
    expect(playDay(state, NONE).morningLimit).toBe(2);
  });

  test('1日に2回は開けない', () => {
    expect(() => playDay(withLimit(createGame(1), 2), [RETRO, RETRO])).toThrow();
  });

  test('17時台に全員が1時間を使い、信頼が上がる。その時間は、ほかの場所を通らない', () => {
    for (const seed of SEEDS.slice(0, 30)) {
      const state = playDay(calmGame(seed), RETRO);
      const day = lastDay(state);
      expect(day.overhead.retro).toBe(6);
      const heldAt = day.ticks.flatMap(({ events }, tick) =>
        events.some((e) => e.type === 'retro_held') ? [tick] : [],
      );
      expect(heldAt).toEqual([BALANCE.retro.tick]);
      for (const m of MEMBERS) {
        expect(state.members[m].trust).toBe(60);
        expect(day.ticks[BALANCE.retro.tick]!.members[m].passed).toEqual([]);
        expect(day.ticks[BALANCE.retro.tick]!.members[m].stoodUp).toBe(false);
      }
    }
  });

  test('困りごとを伝える場ではないので、これだけでは誰も助けに行かない', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const state = calmGame(seed);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      const next = playDay(state, RETRO);
      expect(eventsOf(next).some((e) => e.type === 'help_started')).toBe(false);
      expect(lastDay(next).ticks.at(-1)!.hidden[0]!.cause).toBe('no_place');
    }
  });
});

describe('会議室', () => {
  const at = (state: ReturnType<typeof playDay>, time: number) => {
    const script = writeScript(publicDay(state, 1));
    return MEMBERS.map((m) => poseAt(script, m, time).point);
  };
  const chairs = MEMBERS.map((m) => standingPoint(meetingPlace('meeting', m)));

  test('いすは人数ぶんあり、全員が別の席に着く', () => {
    expect(CHAIRS).toHaveLength(MEMBERS.length);
    expect(new Set(chairs.map(({ x, y }) => `${x},${y}`)).size).toBe(MEMBERS.length);
  });

  test('ふりかえりと、ボードのない朝会と夕会では、全員が会議室に集まる', () => {
    const state = playDay(withLimit(calmGame(), 2), [STANDUP, RETRO]);
    expect(at(state, 0.4)).toEqual(chairs);
    expect(at(state, BALANCE.retro.tick + 0.4)).toEqual(chairs);
    expect(at(playDay(calmGame(), EVENING), BALANCE.evening.tick + 0.4)).toEqual(chairs);
  });

  test('ボードがあれば、会はその前で開く', () => {
    const state = playDay(withLimit(calmGame(), 2), [STANDUP, board('tea')]);
    expect(at(state, 0.4)).toEqual(MEMBERS.map((m) => standingPoint(meetingPlace('tea', m))));
  });
});
