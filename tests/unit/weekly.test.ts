// 続けて遊んだときの、前の週との見比べ（SPEC.md 7.6、7.7）

import { describe, expect, test } from 'vitest';
import { createFactory, startNextTerm } from '../../src/sim';
import { goalSentence } from '../../src/screen/briefing';
import { compare, playRecord } from '../../src/screen/compare';
import { reviewWeek, totalOf, type WeekReview } from '../../src/screen/review';
import { challengeSentence, RANK_SENTENCE } from '../../src/screen/review-words';
import { changeLabel, hiddenPerTrouble, improvementSentence, journeySentence, termRecord } from '../../src/screen/weekly';
import { weekName } from '../../src/screen/words';
import { playActions, SEEDS, STANDUP } from './helpers';
import { play, REPAIR_AND_ANSWER } from './plays';

const FIRST = playActions(1, { 1: STANDUP }, createFactory);
const SECOND = play(startNextTerm(FIRST), REPAIR_AND_ANSWER);
const some = reviewWeek(FIRST, 1);
/** hours 時間が見えないままだった困りごとが、count 件あった週 */
const weekOf = (count: number, hours: number, term = 2, week: 1 | 2 = 2): WeekReview => ({
  ...some,
  term,
  week,
  troubles: Array.from({ length: count }, () => some.troubles[0]!),
  hidden: { ...Object.fromEntries(Object.keys(some.hidden).map((k) => [k, 0])), stale: hours } as WeekReview['hidden'],
});

describe('どれだけ良くなったか', () => {
  test('困りごとの数が違う週どうしでも、1件あたりで比べる', () => {
    // 合計は増えても、1件あたりでは減っている
    const [before, now] = [weekOf(4, 12), weekOf(10, 15)];
    expect([hiddenPerTrouble(before), hiddenPerTrouble(now)]).toEqual([3, 1.5]);
    expect(improvementSentence(before, now)).toBe(
      '困りごと1件あたりの、見えなかった時間は、先週の3時間から1.5時間に減りました。50%の改善です',
    );
  });

  test('増えた週も、減った週と同じように率を言う。期の始まりなら、課題が起きた週だと添える', () => {
    const before = weekOf(10, 10);
    expect(improvementSentence(before, weekOf(10, 20))).toMatch(/先週の1時間から2時間に増えました。100%の増加です$/);
    expect(improvementSentence(before, weekOf(10, 20, 3, 1))).toMatch(/100%の増加です。新しい課題が起きた週です$/);
    expect(improvementSentence(before, weekOf(10, 5, 3, 1))).toMatch(/50%の改善です$/);
  });

  test('同じとき、困りごとが起きなかったとき、0時間だったときも、言えることだけを言う', () => {
    const [none, clear, two] = [weekOf(0, 0), weekOf(5, 0), weekOf(5, 10)];
    expect(improvementSentence(two, two)).toMatch(/先週と同じ2時間でした$/);
    expect(improvementSentence(two, none)).toBe('今週は、困りごとが起きませんでした');
    expect(improvementSentence(none, two)).toMatch(/2時間でした。先週は、困りごとが起きませんでした$/);
    expect(improvementSentence(clear, two)).toMatch(/先週の0時間から2時間に増えました$/);
    expect(improvementSentence(two, clear)).toMatch(/0時間に減りました。100%の改善です$/);
    expect(journeySentence([none, two])).toBe('');
  });

  test.each([
    [2, 1.6, '時間', '0.4時間減（20%）'],
    [1.6, 2, '時間', '0.4時間増（25%）'],
    [0, 3, '時間', '3時間増'],
    // 先週が1時間に届かないときは、わずかな差が大きな率になるので、率を言わない
    [0.3, 0.1, '時間', '0.2時間減'],
    [0.9, 1.8, '時間', '0.9時間増'],
    [1, 0.9, '時間', '0.1時間減（10%）'],
    // 3倍を超えて増えたときも、率を言わない
    [1.25, 32.5, '時間', '31.25時間増'],
    [2, 6, '時間', '4時間増（200%）'],
    [11, 8, '件', '3件減（27%）'],
    [5, 5, '件', '同じ'],
  ] as const)('%s から %s%s は「%s」', (before, now, unit, said) => {
    expect(changeLabel(before, now, unit)).toBe(said);
  });

  test('結果では、初めの週から今の週までを言う', () => {
    const weeks = [weekOf(5, 25, 1, 1), weekOf(5, 50, 1, 2), weekOf(5, 40, 2, 1), weekOf(5, 10, 2, 2)];
    expect(journeySentence(weeks)).toBe('第1週の5時間から、第4週は2時間に減りました。60%の改善です');
  });
});

test('1件あたりの時間は0.1時間に丸め、ことばの率は、丸めて見せた数どうしで出す', () => {
  const cases: [count: number, hours: number, shown: number][] = [
    [20, 1, 0.1], [21, 1, 0], [3, 10, 3.3], [3, 5, 1.7], [8, 18, 2.3], [4, 0, 0],
  ];
  for (const [count, hours, shown] of cases) expect(hiddenPerTrouble(weekOf(count, hours))).toBe(shown);
  // 見せているのは 1.7 と 1.3。もとの 1.667 と 1.333 なら 20% になり、読む人が確かめられない
  expect(improvementSentence(weekOf(3, 5), weekOf(3, 4))).toMatch(/1.7時間から1.3時間に減りました。24%の改善です$/);
  expect(improvementSentence(weekOf(10, 3), weekOf(10, 1))).toMatch(/0.3時間から0.1時間に減りました$/);
  expect(journeySentence([weekOf(10, 3), weekOf(10, 8)])).toMatch(/0.8時間に増えました$/);
});

test('遊んだ記録から数えた、困りごとの数と見えなかった時間は、1時間ごとの記録と合う', () => {
  let carried = 0;
  for (const state of [FIRST, SECOND, ...SEEDS.slice(0, 30).map((seed) => play(createFactory(seed), {}))])
    for (const week of [1, 2] as const) {
      const from = (week - 1) * 5;
      const ticks = state.history.slice(from, from + 5).flatMap((d) => d.ticks);
      const hours = ticks.reduce((sum, t) => sum + t.hidden.length, 0);
      // 始まった次の時間から、解けた時間までに、その週の1時間でもかかっているもの
      const at = (m: { day: number; tick: number }) => (m.day - 1) * 8 + m.tick;
      const open = state.blocks.filter(
        ({ startedAt, solvedAt }) =>
          startedAt && at(startedAt) + 1 < (from + 5) * 8 && (!solvedAt || at(solvedAt) >= from * 8),
      );
      if (week === 2) carried += open.filter((b) => b.startedAt!.day <= 5).length;
      const review = reviewWeek(state, week);
      expect([totalOf(review.hidden), review.troubles.length]).toEqual([hours, open.length]);
      expect(hiddenPerTrouble(review)).toBeCloseTo(hours / open.length, 0);
      expect(Math.abs(hiddenPerTrouble(review)! - hours / open.length)).toBeLessThanOrEqual(0.05 + 1e-9);
    }
  expect(carried).toBeGreaterThan(20);
});

describe('週の呼び方', () => {
  test('続けて遊ぶと、前の期から通しで数える。1期目は、これまでと同じ', () => {
    expect([weekName(1, 1), weekName(1, 2), weekName(2, 1), weekName(2, 2), weekName(5, 2)]).toEqual([
      '第1週', '第2週', '第3週', '第4週', '第10週',
    ]);
  });

  test('2期目のことばに、1期目の週の番号が残らない', () => {
    const { challenge } = SECOND.factory;
    const { days, results } = compare(playRecord(SECOND, 2), playRecord(SECOND, 2));
    const said = [
      goalSentence(challenge, 2),
      goalSentence('noisy', 2),
      RANK_SENTENCE.S(2),
      ...([1, 2] as const).map((w) => challengeSentence(reviewWeek(SECOND, w), challenge)),
      ...[...days, ...results].map((r) => r.label),
    ];
    for (const text of said) expect(text).not.toMatch(/第[12]週/);
    expect(said.join()).toMatch(/第3週.*第4週/);
  });
});

test('前の期の最後の週を、次の期の初めの週と比べられる形で残す', () => {
  const [last, now] = [termRecord(FIRST).weeks[1], termRecord(SECOND).weeks[0]];
  expect([last.term, last.week, now.term, now.week]).toEqual([1, 2, 2, 1]);
  expect(last).toEqual(reviewWeek(FIRST, 2));
  expect(improvementSentence(last, now)).toContain('先週');
});

test('困りごとの数は、期の前半の週のほうが多い。合計で比べると、良くなったと見誤る', () => {
  const played = SEEDS.slice(0, 60).map((seed) => termRecord(play(createFactory(seed), REPAIR_AND_ANSWER)).weeks);
  const mean = (of: (weeks: (typeof played)[number]) => number) =>
    played.reduce((sum, weeks) => sum + of(weeks), 0) / played.length;
  expect(mean(([a, b]) => a.troubles.length / b.troubles.length)).toBeGreaterThan(1.3);
  // 合計の減り方は、1件あたりの減り方より大きく出る
  const drop = (a: number, b: number) => (a - b) / a;
  const total = drop(mean(([a]) => totalOf(a.hidden)), mean(([, b]) => totalOf(b.hidden)));
  const each = drop(mean(([a]) => hiddenPerTrouble(a)!), mean(([, b]) => hiddenPerTrouble(b)!));
  expect(total).toBeGreaterThan(each + 0.1);
});
