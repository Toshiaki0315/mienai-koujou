// 設計の意図を固定するテスト。段階1のゴールで、ここが全部通ればシミュレーションは完成。
// 基準は「同じ遊び方で違う工場を 400 回」遊んだときの割合。乱数の使い方が違っても通る幅にしてある。

import { describe, expect, test } from 'vitest';
import { checkMember, createGame, playDay } from '../../src/sim';
import { BALANCE } from '../../src/sim/balance';
import type { HiddenCause } from '../../src/sim/types';
import { PLAYERS, hiddenHours, play400, playThrough } from './players';

const largest = (hours: Record<HiddenCause, number>) =>
  (Object.entries(hours) as [HiddenCause, number][]).sort((a, b) => b[1] - a[1])[0]![0];

describe('関数の約束', () => {
  test('同じ seed と同じ操作なら、同じ結果になる', () => {
    expect(playThrough(PLAYERS.facilitator, 7)).toEqual(playThrough(PLAYERS.facilitator, 7));
  });

  test('渡した state を書き換えない', () => {
    const start = createGame(1);
    const before = structuredClone(start);
    const day1 = playDay(start, { type: 'place', tool: 'standup' });
    expect(start).toEqual(before);
    const afterDay1 = structuredClone(day1);
    checkMember(day1, 'sato', 3);
    expect(day1).toEqual(afterDay1);
  });

  test('10日で終わり、毎日8時間ぶんの記録が残る', () => {
    const end = playThrough(PLAYERS.facilitator, 3);
    expect(end.day).toBe(BALANCE.days + 1);
    expect(end.history.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(end.history.every((d) => d.ticks.length === BALANCE.ticksPerDay)).toBe(true);
    expect(() => playDay(end, { type: 'none' })).toThrow();
  });

  test('できない操作は例外になる', () => {
    const start = createGame(1);
    expect(() => playDay(start, { type: 'remove', tool: 'standup' })).toThrow();
    expect(() => playDay(start, { type: 'move', tool: 'kanban', spot: 'tea' })).toThrow();
    const placed = playDay(start, { type: 'place', tool: 'kanban', spot: 'tea' });
    expect(() => playDay(placed, { type: 'place', tool: 'kanban', spot: 'entrance' })).toThrow();
  });

  test('近くで確かめられるのは、進めた日ごとに1人まで', () => {
    const start = createGame(1);
    expect(() => checkMember(start, 'sato', 0)).toThrow();
    const checked = checkMember(playDay(start, { type: 'none' }), 'sato', 3).state;
    expect(() => checkMember(checked, 'tanaka', 5)).toThrow();
    expect(() => checkMember(playDay(checked, { type: 'none' }), 'tanaka', 5)).not.toThrow();
  });
});

describe('核のルール: メンバーは、目や耳に入った情報にしか反応しない', () => {
  test('伝える場がなければ、誰も助けに行かない', () => {
    const { games } = play400('idle');
    const events = games.flatMap((g) => g.state.history.flatMap((d) => d.ticks.flatMap((t) => t.events)));
    expect(events.some((e) => e.type === 'block_started')).toBe(true);
    expect(events.some((e) => e.type === 'help_started')).toBe(false);
  });

  test('助けに行くのは、朝会、ボード、あんどんのどれかで伝わったあとだけ', () => {
    let helps = 0;
    for (const { state } of play400('everything').games.slice(0, 100)) {
      const told = new Set<string>();
      for (const e of state.history.flatMap((d) => d.ticks.flatMap((t) => t.events))) {
        if (e.type === 'said_at_standup' || e.type === 'andon_rung') told.add(e.blockId);
        if (e.type === 'card_updated' && e.blockId) told.add(e.blockId);
        if (e.type === 'help_started') {
          helps++;
          expect(told.has(e.blockId)).toBe(true);
        }
      }
    }
    expect(helps).toBeGreaterThan(300);
  });
});

describe('遊び方で結果が分かれる', () => {
  test('何もしなければ間に合わない', () => {
    const s = play400('idle');
    expect(s.onTimeRate).toBe(0);
    expect(s.averageCards).toBeLessThan(10);
  });

  test('人の流れを見て場を2つ置き、見守れば、8割以上で最高評価になる', () => {
    expect(play400('facilitator').sRankRate).toBeGreaterThanOrEqual(0.8);
  });

  test('ボードを誰も通らない会議室に置くと、大きく悪くなる', () => {
    expect(play400('meetingRoom').onTimeRate).toBeLessThanOrEqual(0.6);
  });

  test('ボードだけでは足りない。2週目には更新が止まる', () => {
    const s = play400('kanbanOnly');
    expect(s.onTimeRate).toBeLessThanOrEqual(0.15);
    expect(largest(hiddenHours(s, { week: 2 }))).toBe('stale');
  });

  test('朝会だけでは足りない。言い出せない詰まりが残る', () => {
    const s = play400('standupOnly');
    expect(s.onTimeRate).toBeLessThanOrEqual(0.25);
    expect(largest(hiddenHours(s))).toBe('unsaid');
  });

  test('3つとも置くと、手間に負ける', () => {
    expect(play400('everything').onTimeRate).toBeLessThanOrEqual(0.6);
  });

  test('1週目に失敗しても、答え合わせから学べば半分以上は間に合う', () => {
    const rate = play400('learner').onTimeRate;
    expect(rate).toBeGreaterThanOrEqual(0.5);
    expect(rate).toBeLessThanOrEqual(0.8);
  });

  test('同じ人を毎日確かめに行くと、その人は「順調」と書くようになる', () => {
    const watched = play400('watcher');
    expect(watched.onTimeRate).toBeLessThanOrEqual(0.2);
    expect(hiddenHours(watched, { week: 2, owner: 'sato' }).unsaid).toBeGreaterThanOrEqual(10);
    expect(
      hiddenHours(play400('facilitator'), { week: 2, owner: 'sato' }).unsaid,
    ).toBeLessThanOrEqual(2);
  });

  test('ボードを毎日動かすと、うまくいかない', () => {
    expect(play400('mover').onTimeRate).toBeLessThanOrEqual(0.45);
  });
});
