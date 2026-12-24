// ニコニコカレンダー（SPEC.md 4.7、7.3）

import { describe, expect, test } from 'vitest';
import { playDay } from '../../src/sim';
import { MEMBERS } from '../../src/sim/balance';
import type { GameState, Mood } from '../../src/sim/types';
import { publicMorning } from '../../src/screen/public-day';
import { PLAYERS, playThrough } from '../acceptance/players';
import { addOpenBlock, calmGame, eventsOf, lastDay, NONE, playDays, SEEDS } from './helpers';

const HONEST = 100;
const GUARDED = 10;

/** 佐藤さんが、田中さんにしか解けないことで、朝から止まっている1日 */
function stuckDay(seed: number, trust: number): GameState {
  const state = calmGame(seed, trust);
  addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
  return playDay(state, NONE);
}

describe('夕方に貼る顔', () => {
  test('困りごとのない日は、全員がいい調子', () => {
    for (const mood of Object.values(lastDay(playDay(calmGame(), NONE)).moods))
      expect(mood).toBe('good');
  });

  test('気づいている困りごとで1日じゅう止まっていれば、しんどい。ほかの人には影響しない', () => {
    const days = SEEDS.map((seed) => stuckDay(seed, HONEST)).filter(
      (s) => !eventsOf(s).some((e) => e.type === 'solved' || e.type === 'help_started'),
    );
    expect(days.length).toBeGreaterThan(20);
    for (const state of days) {
      const { sato, ...others } = lastDay(state).moods;
      expect(sato).toBe('bad');
      expect(new Set(Object.values(others))).toEqual(new Set<Mood>(['good']));
    }
  });

  test('まだ気づいていない困りごとは、顔に出ない', () => {
    let found = 0;
    for (const seed of SEEDS.slice(0, 40))
      for (const { ticks, moods } of playThrough(PLAYERS.kanbanOnly, seed).history)
        for (const m of MEMBERS) {
          const stuck = ticks.filter((t) => t.members[m].activity === 'stuck').length;
          const unnoticed = ticks.filter((t) =>
            t.hidden.some((h) => h.owner === m && h.cause === 'unnoticed'),
          ).length;
          // その日止まっていたのが、本人が気づく前だけだった人
          if (stuck === 0 || stuck !== unnoticed) continue;
          found++;
          expect(moods[m]).toBe('good');
        }
    expect(found).toBeGreaterThan(20);
  });

  test('言い出しにくい人は、本当よりよい顔を貼ることがある。しんどいを、いい調子とまでは言わない', () => {
    const moods = SEEDS.map((seed) => stuckDay(seed, GUARDED))
      .filter((s) => !eventsOf(s).some((e) => e.type === 'solved' || e.type === 'help_started'))
      .map((s) => lastDay(s).moods.sato);
    const share = (mood: Mood) => moods.filter((m) => m === mood).length / moods.length;
    expect(share('fair')).toBeGreaterThan(0.7);
    expect(share('bad')).toBeGreaterThan(0);
    expect(share('good')).toBe(0);
  });

  test('助け合いで解けた日は、助けた人も止まっていた人も、しんどいままでは終わらない', () => {
    let relieved = 0;
    for (const seed of SEEDS.slice(0, 40))
      for (const day of playThrough(PLAYERS.facilitator, seed).history)
        for (const e of day.ticks.flatMap((t) => t.events))
          if (e.type === 'solved' && e.by === 'help') {
            relieved++;
            expect(day.moods[e.owner]).not.toBe('bad');
          }
    expect(relieved).toBeGreaterThan(100);
  });

  test('同じ番号の工場で同じことをすれば、同じ顔が並ぶ', () => {
    const faces = () => playThrough(PLAYERS.kanbanOnly, 7).history.map((d) => d.moods);
    expect(faces()).toEqual(faces());
  });
});

describe('朝に見せるカレンダー', () => {
  test('その週の月曜から、前の日までの顔だけを渡す。2週目の月曜の朝は、先週の5日分', () => {
    let state = calmGame();
    const shown: number[][] = [];
    const weeks: number[] = [];
    for (let day = 1; day <= 10; day++) {
      const { moods } = publicMorning(state);
      weeks.push(moods.week);
      shown.push(moods.days.map((m) => m.day));
      state = playDays(state, 1);
    }
    expect(shown).toEqual([
      [], [1], [1, 2], [1, 2, 3], [1, 2, 3, 4],
      [1, 2, 3, 4, 5], [6], [6, 7], [6, 7, 8], [6, 7, 8, 9],
    ]);
    expect(weeks).toEqual([1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
  });

  test('渡すのは、本人が貼ったままの顔。止まっていた日でも、そのことは添えない', () => {
    const state = stuckDay(1, GUARDED);
    expect(publicMorning(state).moods).toEqual({
      week: 1,
      days: [{ day: 1, faces: lastDay(state).moods }],
    });
    expect(Object.keys(lastDay(state).moods)).toEqual([...MEMBERS]);
  });
});
