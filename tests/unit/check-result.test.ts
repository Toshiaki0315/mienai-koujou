import { describe, expect, test } from 'vitest';
import { checkMember, getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { DayLog, GameState } from '../../src/sim/types';
import { addOpenBlock, calmGame, lastDay, NONE, playDays, STANDUP } from './helpers';

describe('近くで確かめる', () => {
  const checkSato = (state: GameState) => checkMember(state, 'sato', 3).state;

  test('相手は0.5時間を失い、記録に残る', () => {
    const day1 = playDay(calmGame(), NONE);
    const checked = checkSato(day1);
    expect(checked.members.sato.debt - day1.members.sato.debt).toBeCloseTo(0.5);
    expect(checked.members.sato.trust).toBe(55);
    expect(lastDay(checked)).toMatchObject({
      check: { member: 'sato', tick: 3 },
      overhead: { check: 0.5 },
    });
  });

  test.each([
    [1, 43],
    [2, 43],
    [3, 55],
  ])('前に確かめたのが %i 日前なら、信頼は %i になる', (daysAgo, trust) => {
    const first = checkSato(playDay(calmGame(), NONE));
    expect(checkSato(playDays(first, daysAgo)).members.sato.trust).toBe(trust);
  });

  test('10日目の昼にも確かめられる。その日も、手を加えた日に数える', () => {
    const end = playDays(calmGame(), BALANCE.days);
    expect(end.day).toBe(BALANCE.days + 1);
    const checked = checkSato(end);
    expect(getResult(end).operatedDays).toEqual([]);
    expect(getResult(checked).operatedDays).toEqual([BALANCE.days]);
    expect(() => checkSato(checked)).toThrow('1日に1人まで');
  });

  test('その時間に止まっていたか、いつから、誰に聞きたいかがわかる', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka', { status: 'future', startedAt: null, at: 2.5 });
    state.members.sato.progress = 0;
    const day1 = playDay(state, NONE);
    // 3時間目の途中で止まるので、その時間はまだ作業中に見える
    expect(checkMember(day1, 'sato', 2).report).toEqual({
      member: 'sato',
      activity: 'work',
      trustLevel: 'mid',
      block: null,
    });
    expect(checkMember(day1, 'sato', 3).report).toEqual({
      member: 'sato',
      activity: 'stuck',
      trustLevel: 'mid',
      block: { since: { day: 1, tick: 2 }, needs: 'tanaka' },
    });
  });
});

describe('評価', () => {
  /** cards 枚終わり、operated の日だけ操作した10日間。helpedOn の日に1件ずつ助け合いで解けた */
  function finished(cards: number, operated: number[], helpedOn: number[] = []): GameState {
    const state = calmGame();
    const each = BALANCE.cardsPerMember;
    MEMBERS.forEach((m, i) => {
      state.members[m].cardsDone = Math.min(each, Math.max(0, cards - i * each));
    });
    for (const day of helpedOn)
      addOpenBlock(state, 'sato', 'tanaka', {
        status: 'solved',
        solvedAt: { day, tick: 0 },
        solvedBy: 'help',
      });
    const template = lastDay(playDay(calmGame(), NONE));
    state.history = Array.from({ length: 10 }, (_, i): DayLog => {
      const day = i + 1;
      return { ...template, day, actions: operated.includes(day) ? [STANDUP] : [] };
    });
    state.day = 11;
    return state;
  }

  test.each<[string, GameState, string]>([
    ['間に合い、第2週に操作していない', finished(18, [1, 5]), 'S'],
    ['間に合い、自走度が0.5', finished(18, [6], [6, 7]), 'A'],
    ['間に合い、自走度が0.5未満', finished(18, [6], [6]), 'B'],
    ['間に合わず、15枚', finished(15, []), 'C'],
    ['間に合わず、14枚', finished(14, []), 'D'],
  ])('%s', (_, state, rank) => {
    expect(getResult(state).rank).toBe(rank);
  });

  test('近くで確かめた日も、操作した日に数える', () => {
    const state = finished(18, [1]);
    state.history[7]!.check = { member: 'sato', tick: 0 };
    expect(getResult(state)).toMatchObject({ operatedDays: [1, 8], selfRunRate: 0 });
  });
});
