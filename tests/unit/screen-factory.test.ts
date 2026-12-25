// 課題、2週目の出来事、見立て、夕方のひとことの見せ方（SPEC.md 7.1、7.3、7.5から7.7）

import { describe, expect, test } from 'vitest';
import { createFactory } from '../../src/sim';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { GameState, Incident, MemberId } from '../../src/sim/types';
import { CHALLENGE, goalSentence } from '../../src/screen/briefing';
import { eveningNote } from '../../src/screen/evening-note';
import { publicDay, publicMorning, type HelpPair, type PublicDay } from '../../src/screen/public-day';
import { goalsOf, longestHidden, reviewWeek, totalOf } from '../../src/screen/review';
import { challengeSentence, guessSentence, solvedChallenge } from '../../src/screen/review-words';
import { poseAt } from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import { SEAT } from '../../src/screen/layout';
import { playDays, REAL_FACTORIES, SEEDS } from './helpers';

const DAYS = Array.from({ length: BALANCE.days }, (_, i) => i + 1);
const incidentIn = (state: GameState) => state.factory.incident!;

describe('課題と出来事を、いつ見せるか', () => {
  test('出来事は、6日目の朝までどこにも出ない', () => {
    for (const state of REAL_FACTORIES) {
      const other: Incident =
        incidentIn(state).type === 'novelty'
          ? { type: 'trip', member: 'ito', until: 7 }
          : { type: 'novelty' };
      const changed = { ...state, factory: { ...state.factory, incident: other } };
      for (const day of DAYS.slice(0, 5)) {
        expect(publicDay(state, day)).toMatchObject({ incident: null, away: [] });
        expect(publicDay(changed, day)).toEqual(publicDay(state, day));
      }
      expect(publicDay(state, 6).incident?.type).toBe(incidentIn(state).type);
    }
    for (const seed of SEEDS.slice(0, 20)) {
      const start = createFactory(seed);
      expect(publicMorning(start).incident).toBeNull();
      expect(publicMorning(playDays(start, 4)).incident).toBeNull();
      expect(publicMorning(playDays(start, 5)).incident).not.toBeNull();
    }
  });

  test('人の通り道が変わっても、代わりにどこを通るかは渡さない', () => {
    const detours = REAL_FACTORIES.filter((s) => incidentIn(s).type === 'detour');
    expect(detours.length).toBeGreaterThan(3);
    for (const state of detours) {
      const { from } = incidentIn(state) as Extract<Incident, { type: 'detour' }>;
      expect(publicDay(state, 6).incident).toEqual({ type: 'detour', spot: from });
    }
  });

  test('はじめから置いてある場は、1日目の朝と昼に見えている', () => {
    for (const seed of SEEDS.slice(0, 40)) {
      const state = createFactory(seed);
      const spots = state.tools.kanban.map((b) => b.spot);
      const { tools, boards } = publicMorning(state);
      expect(tools.kanban).toEqual(spots);
      expect(tools.andon).toEqual(state.tools.andon.map((a) => a.spot));
      expect(tools.standup).toBe(state.tools.standup);
      expect(boards.map((b) => b.spot)).toEqual(spots);
      expect(publicDay(playDays(state, 1), 1).tools).toEqual(tools);
    }
  });

  test('課題のことばは、どれも違い、解決のめやすの数が入る', () => {
    expect(new Set(Object.values(CHALLENGE).map((c) => c.title)).size).toBe(5);
    expect(goalSentence('empty', 1)).toContain(`${BALANCE.challenge.hiddenLimit}時間以下`);
    expect(goalSentence('empty', 1)).not.toContain('あんどん');
    expect(goalSentence('noisy', 1)).toContain(`${BALANCE.challenge.andonLimit}時間以下`);
  });
});

describe('出張中の昼', () => {
  const trips = REAL_FACTORIES.filter((s) => incidentIn(s).type === 'trip');
  const awayDays = trips.flatMap((s) => [6, 7].map((day) => publicDay(s, day)));

  test('出張中の人は、床に出てこず、発言もしない', () => {
    expect(awayDays.length).toBeGreaterThan(6);
    for (const view of awayDays) {
      const [away] = view.away as [MemberId];
      const script = writeScript(view);
      for (let time = 0; time < BALANCE.ticksPerDay; time += 0.05)
        expect(poseAt(script, away, time).point.x).toBeLessThan(-1);
      const spoke = view.hours.flatMap((h) => h.events).filter((e) => e.type === 'spoke');
      expect(spoke.some((e) => e.member === away)).toBe(false);
    }
  });

  test('離れたままの助け合いは、記録に残り、工場にいる人は席を離れて会いに行かない', () => {
    let count = 0;
    for (const view of awayDays) {
      const script = writeScript(view);
      const isAway = (m: MemberId) => view.away.includes(m);
      const remote = script.helps.filter((h) => isAway(h.helper) || isAway(h.owner));
      const records = script.records.filter((r) => /出張(先から|中の).*相談に乗った$/.test(r.text));
      expect(records.length).toBeLessThanOrEqual(remote.length);
      count += records.length;
      for (const { helper, owner, arriveAt, solvedAt } of remote) {
        const here = isAway(helper) ? owner : helper;
        const middle = (arriveAt + Math.min(solvedAt, BALANCE.ticksPerDay)) / 2;
        const { meeting, retro } = view.hours[Math.floor(middle)]!;
        if (!meeting && !retro)
          expect(poseAt(script, here, middle).point).toEqual(SEAT[here]);
      }
    }
    expect(count).toBeGreaterThan(0);
  });
});

describe('夕方のひとこと', () => {
  const pair = (helper: MemberId, owner: MemberId): HelpPair => ({ helper, owner });
  const note = (
    today: HelpPair[],
    before: { pairs: HelpPair[]; operated: boolean }[] = [],
    operated = true,
    term = 1,
  ) => {
    const events = today.map((p) => ({ type: 'solved_together', ...p }) as const);
    const view = { term, hours: [{ events }], solvedBefore: before, operated } as unknown as PublicDay;
    return eveningNote(view);
  };
  const first = pair('tanaka', 'sato');
  const busyDay = { pairs: [first, first, first], operated: true };
  const quietDay = { pairs: [first], operated: false };

  test.each([
    ['初めての助け合い', note([first]), 1, /初めて、助け合いで/],
    ['手を加えなかった日の、初めての助け合い', note([first], [busyDay], false), 1, /何も変えなかった日/],
    ['初めての部署の組', note([pair('suzuki', 'sato')], [busyDay, quietDay]), 1, /品質保証と製造が、初めて/],
    ['いちばん多い日', note([first, first, first, first], [busyDay]), 4, /いちばん多く/],
    ['いつもの日', note([first], [busyDay]), 1, /合わせて4件/],
    ['助け合いのない日', note([], [busyDay]), 0, /合わせて3件/],
  ])('%s', (_, { count, text }, expected, words) => {
    expect(count).toBe(expected);
    expect(text).toMatch(words);
  });

  test('6人全員が誰かを助けた日を、1回だけ祝う', () => {
    const five = MEMBERS.slice(1).map((m) => pair(m, m === 'tanaka' ? 'sato' : 'tanaka'));
    const before = [{ pairs: five, operated: true }];
    expect(note([pair('sato', 'tanaka')], before).text).toMatch(/6人全員/);
    const all = [{ pairs: [...five, pair('sato', 'tanaka')], operated: true }];
    expect(note([pair('sato', 'tanaka')], all).text).not.toMatch(/6人全員/);
  });

  test('続けて遊んでいるときは、前の期にもあったことを、初めてとは言わない', () => {
    const all = [
      note([first], [], true, 2),
      note([first], [busyDay], false, 2),
      note([pair('suzuki', 'sato')], [busyDay, quietDay], true, 2),
      note([first, first, first, first], [busyDay], true, 2),
      note([first], [busyDay], true, 2),
      note([], [busyDay], true, 2),
    ].map((n) => n.text);
    expect(all[0]).toBe('この期で初めて、助け合いで困りごとが解けました');
    for (const text of all) {
      expect(text).toMatch(/この期[でに]/);
      expect(text).not.toMatch(/このチーム|これまで/);
    }
  });

  test('1件もなかった日も、責めることばを出さない', () => {
    expect(note([])).toEqual({ count: 0, text: '' });
  });

  test('数は、昼に見えた助け合いの数と合う', () => {
    for (const state of REAL_FACTORIES) {
      const counts = DAYS.map((day) => eveningNote(publicDay(state, day)).count);
      const solved = state.blocks.filter((b) => b.solvedBy === 'help').length;
      expect(counts.reduce((a, b) => a + b, 0)).toBe(solved);
    }
  });
});

describe('見立てと、課題の答え合わせ', () => {
  const review = reviewWeek(REAL_FACTORIES[0]!, 2);
  const hiddenOf = (hours: Partial<Record<MemberId, number>>) => ({
    ...review,
    hiddenOf: { ...Object.fromEntries(MEMBERS.map((m) => [m, 0])), ...hours } as typeof review.hiddenOf,
  });

  test('人ごとの見えなかった時間を足すと、その週の合計になる', () => {
    for (const state of REAL_FACTORIES)
      for (const week of [1, 2] as const) {
        const { hidden, hiddenOf: each } = reviewWeek(state, week);
        expect(MEMBERS.reduce((sum, m) => sum + each[m], 0)).toBe(totalOf(hidden));
      }
  });

  test('同じ長さの人が何人かいれば、誰を選んでも当たり', () => {
    const tied = hiddenOf({ sato: 5, ito: 5, suzuki: 2 });
    expect(longestHidden(tied)).toEqual(['sato', 'ito']);
    expect(guessSentence(tied, 'ito')).toMatch(/^当たりです。伊藤さん/);
    expect(guessSentence(tied, 'suzuki')).toBe(
      '鈴木さんの困りごとは、2時間見えていませんでした。いちばん長かったのは、佐藤さん、伊藤さんの5時間です',
    );
    expect(guessSentence(tied, null)).toMatch(/^いちばん長く見えていなかったのは、佐藤さん、伊藤さん/);
    const all = hiddenOf(Object.fromEntries(MEMBERS.map((m) => [m, 28])));
    expect(guessSentence(all, 'sato')).toMatch(/^誰を選んでも当たりです。6人の困りごとが、どれも28時間/);
    expect(guessSentence(all, null)).toMatch(/^6人の困りごとが/);
    expect(longestHidden(hiddenOf({}))).toEqual([]);
    expect(guessSentence(hiddenOf({}), 'sato')).toMatch(/すべて/);
  });

  test('課題は、めやすちょうどまでなら解決。鳴りすぎている工場では、あんどんの時間も見る', () => {
    const { hiddenLimit, andonLimit } = BALANCE.challenge;
    const week = (hidden: number, andon: number) => ({
      ...review,
      hidden: { ...Object.fromEntries(Object.keys(review.hidden).map((c) => [c, 0])), unsaid: hidden } as typeof review.hidden,
      overhead: { ...review.overhead, andon },
    });
    expect(solvedChallenge(week(hiddenLimit, 9), 'empty')).toBe(true);
    expect(solvedChallenge(week(hiddenLimit + 1, 0), 'empty')).toBe(false);
    expect(solvedChallenge(week(hiddenLimit, andonLimit), 'noisy')).toBe(true);
    expect(solvedChallenge(week(0, andonLimit + 0.25), 'noisy')).toBe(false);
    expect(goalsOf(week(0, 0), 'quiet')).toHaveLength(1);
    expect(challengeSentence(week(3, 0), 'empty')).toMatch(/解決しました$/);
    expect(challengeSentence(week(99, 0), 'empty')).toMatch(/まだ残っています$/);
  });
});
