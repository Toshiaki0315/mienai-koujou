// 答え合わせと結果の集計とことば（SPEC.md 5章、7.6、7.7）

import { describe, expect, test } from 'vitest';
import { createGame, getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { GameState, ToolId } from '../../src/sim/types';
import { HINTS, isInUse, situationsOf, TOOL_GUIDE } from '../../src/screen/hints';
import { publicDay } from '../../src/screen/public-day';
import {
  addHidden,
  CAUSES,
  DRAW_SECONDS,
  drawAt,
  longestCause,
  OVERHEADS,
  PAUSE_SECONDS,
  planAt,
  reviewWeek,
  totalOf,
  WEEK_HOURS,
  type Burndown,
  type Cause,
  type Week,
} from '../../src/screen/review';
import {
  CAUSE_LABEL,
  gapSentence,
  hoursLabel,
  lastTimeSentence,
  OVERHEAD_LABEL,
  paceSentence,
  QUESTION,
  RANK_SENTENCE,
  reasonSentence,
  sinceLabel,
  workLabel,
} from '../../src/screen/review-words';
import { PLAYERS, playThrough } from '../acceptance/players';
import { SPOT_NAME } from '../../src/screen/words';
import { addOpenBlock, calmGame, CROWDED, playActions, playDays, SEEDS, STANDUP } from './helpers';

const WEEKS: readonly Week[] = [1, 2];
const PLAYED = [
  PLAYERS.idle,
  PLAYERS.facilitator,
  PLAYERS.kanbanOnly,
  PLAYERS.everything,
  PLAYERS.watcher,
]
  .flatMap((player) => SEEDS.slice(0, 20).map((seed) => playThrough(player, seed)))
  .concat(Object.values(CROWDED).flatMap((a) => SEEDS.slice(0, 20).map((s) => playActions(s, a))));

const logsOf = (state: GameState, week: Week) =>
  state.history.filter((d) => (week === 1 ? d.day <= 5 : d.day > 5));

describe('1週間のまとめ', () => {
  test('帯を1時間ずつに戻すと、シミュレーションの記録と同じになる', () => {
    for (const state of PLAYED)
      for (const week of WEEKS) {
        const review = reviewWeek(state, week);
        const ticks = logsOf(state, week).flatMap((d) => d.ticks);
        for (const m of MEMBERS) {
          const { activity, sight } = review.people[m];
          ticks.forEach((tick, hour) => {
            const has = ({ from, to }: { from: number; to: number }) => from <= hour && hour < to;
            expect(activity.filter(has).map((s) => s.kind)).toEqual([tick.members[m].activity]);
            const isHidden = tick.hidden.some((h) => h.owner === m);
            const now = sight.filter(has);
            expect(now.some((s) => s.reason)).toBe(isHidden);
            // 止まっている時間には、見えていたかどうかが必ず描かれる
            if (tick.members[m].activity === 'stuck') expect(now).toHaveLength(1);
            else expect(now.length).toBeLessThanOrEqual(1);
          });
        }
      }
  });

  test('理由別の時間と、場に使った時間は、記録の合計と合う', () => {
    for (const state of PLAYED)
      for (const week of WEEKS) {
        const { hidden, overhead, troubles } = reviewWeek(state, week);
        const logs = logsOf(state, week);
        const all = logs.flatMap((d) => d.ticks.flatMap((t) => t.hidden));
        for (const c of CAUSES) expect(hidden[c]).toBe(all.filter((h) => (h.overload ?? h.cause) === c).length);
        for (const k of OVERHEADS)
          expect(overhead[k]).toBeCloseTo(logs.reduce((n, d) => n + d.overhead[k], 0));
        expect(troubles.reduce((n, t) => n + t.hiddenHours, 0)).toBe(totalOf(hidden));
      }
  });

  test('ことばを添えるのは、見えていない時間が3時間以上続いたところだけ', () => {
    for (const state of PLAYED)
      for (const week of WEEKS) {
        const { gaps, people } = reviewWeek(state, week);
        const long = MEMBERS.flatMap((m) =>
          people[m].sight.filter((s) => s.reason && s.to - s.from >= 3),
        );
        expect(gaps).toHaveLength(long.length);
        expect(gaps.map((g) => g.to)).toEqual(gaps.map((g) => g.to).sort((a, b) => a - b));
      }
  });

  test('2週目のあとに見直しても、1週目の答え合わせは変わらない', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      let state = playThrough(PLAYERS.facilitator, seed);
      const later = reviewWeek(state, 1);
      state = { ...state, history: state.history.slice(0, 5) };
      const { troubles, ...then } = reviewWeek(state, 1);
      expect(later).toMatchObject(then);
      expect(later.troubles.map((t) => t.issue)).toEqual(troubles.map((t) => t.issue));
    }
  });

  test('先週から続く困りごとは、2週目にも出て、始まりは先週のままになる', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka', { startedAt: { day: 5, tick: 5 } });
    state.day = 6;
    state.history = playDays(calmGame(), 5).history;
    const played = playDays(state, 5);
    const { gaps, troubles } = reviewWeek(played, 2);
    expect(troubles[0]).toMatchObject({ since: { day: 5, tick: 6 }, end: 'alone', hiddenHours: 28 });
    expect(gaps[0]).toMatchObject({ member: 'sato', from: 0, to: 28 });
    expect(gapSentence(gaps[0]!, 2)).toBe(
      '先週の金曜16時から佐藤さんは止まっていました。伝える場がありませんでした',
    );
  });

  test('いちばん長い理由。同じ長さなら5章の表で上にあるもの、なければ null', () => {
    const none: Record<Cause, number> = { no_place: 0, unnoticed: 0, unheard: 0, ignored: 0, confused: 0, elsewhere: 0, no_chance: 0, stale: 0, unsaid: 0 };
    expect(longestCause(none)).toBeNull();
    expect(longestCause({ ...none, unsaid: 3, stale: 5 })).toBe('stale');
    expect(longestCause({ ...none, unsaid: 5, stale: 5, unnoticed: 5 })).toBe('unnoticed');
    expect(addHidden({ ...none, stale: 2 }, { ...none, stale: 3, unsaid: 1 })).toEqual({ ...none, stale: 5, unsaid: 1 });
  });
});

test('段階4の終わりの条件：2日目にかんばんだけを置くと、ほとんどの工場で2週目は stale がいちばん長い', () => {
  const longest = SEEDS.map((seed) =>
    longestCause(reviewWeek(playThrough(PLAYERS.kanbanOnly, seed), 2).hidden),
  );
  expect(longest.filter((c) => c === 'stale').length / SEEDS.length).toBeGreaterThan(0.9);
});

describe('描く時計', () => {
  const { gaps } = PLAYED.map((s) => reviewWeek(s, 1)).sort((a, b) => b.gaps.length - a.gaps.length)[0]!;

  test('止まるところがなければ、10秒で描き終える', () => {
    expect(drawAt([], 0)).toEqual({ hour: 0, gap: null, paused: false, done: false });
    expect(drawAt([], DRAW_SECONDS / 2).hour).toBe(WEEK_HOURS / 2);
    expect(drawAt([], DRAW_SECONDS - 0.01).done).toBe(false);
    expect(drawAt([], DRAW_SECONDS)).toMatchObject({ hour: WEEK_HOURS, done: true });
  });

  test('長く見えていなかったところの終わりで、1つずつ止まる。戻ったり飛ばしたりしない', () => {
    expect(gaps.length).toBeGreaterThan(2);
    const stops: unknown[] = [];
    let before = 0;
    for (let s = 0; s <= DRAW_SECONDS + gaps.length * PAUSE_SECONDS; s += 1 / 60) {
      const { hour, gap, paused } = drawAt(gaps, s);
      expect(hour).toBeGreaterThanOrEqual(before);
      expect(hour - before).toBeLessThan(0.1);
      before = hour;
      if (paused) {
        expect(hour).toBe(gap!.to);
        if (stops.at(-1) !== gap) stops.push(gap);
      }
    }
    expect(stops).toEqual(gaps);
    expect(drawAt(gaps, DRAW_SECONDS + gaps.length * PAUSE_SECONDS + 0.01).done).toBe(true);
  });

  test('描き進めているあいだも、最後に添えたことばを残す', () => {
    const first = gaps[0]!;
    const start = (first.to / WEEK_HOURS) * DRAW_SECONDS;
    expect(drawAt(gaps, start - 0.01)).toMatchObject({ gap: null, paused: false });
    expect(drawAt([first], start + PAUSE_SECONDS + 0.01)).toMatchObject({ gap: first, paused: false });
  });
});

describe('ことば', () => {
  test('5章の表のとおりに、同じ理由でも札に書いてあったかで言い分ける', () => {
    const say = (cause: Cause, onBoard: boolean) => reasonSentence({ cause, onBoard });
    expect(say('no_place', false)).toBe('伝える場がありませんでした');
    expect(say('unnoticed', false)).toBe('本人も、まだ気づいていませんでした');
    expect(say('stale', true)).toBe('ボードを見る習慣が薄れていました');
    expect(say('stale', false)).toBe('ボードの更新が止まっていました');
    expect(say('no_chance', true)).toBe('書いてありましたが、解ける人が前を通っていません');
    expect(say('no_chance', false)).toBe('まだ伝える機会がありませんでした');
    expect(say('unsaid', false)).toBe('順調に見えていました。言い出しにくかったようです');
    expect(say('ignored', false)).toBe('知らせは出ていましたが、埋もれていました');
    expect(say('confused', true)).toBe(
      'ボードごとに書いてあることが違い、どちらが本当かわかりませんでした',
    );
    expect(say('elsewhere', true)).toBe('書いてありましたが、解ける人が見たのは別のボードでした');
  });

  test('仕様の例と同じ言い方になる', () => {
    const gap = { member: 'sato', since: { day: 3, tick: 2 }, reason: { cause: 'stale', onBoard: false } } as const;
    expect(gapSentence(gap, 1)).toBe('水曜11時から佐藤さんは止まっていました。ボードの更新が止まっていました');
    expect(sinceLabel({ day: 6, tick: 3 }, 2)).toBe('月曜13時');
  });

  test('0.25時間きざみの時間を、計算のずれを出さずに書く', () => {
    expect([0, 0.25, 1.5, 12, 0.1 + 0.2 + 0.45].map(hoursLabel)).toEqual([
      '0時間', '0.25時間', '1.5時間', '12時間', '0.75時間',
    ]);
  });

  test('責めることばと、最後まで見せない数値の名前を使わない', () => {
    const said = [
      ...CAUSES.flatMap((cause) => [true, false].map((onBoard) => reasonSentence({ cause, onBoard }))),
      ...Object.values(CAUSE_LABEL),
      ...Object.values(OVERHEAD_LABEL),
      ...Object.values(QUESTION),
      ...Object.values(RANK_SENTENCE).map((say) => say(1)),
    ];
    for (const text of said) expect(text).not.toMatch(/せい|怠|サボ|ミス|悪い人|べき|信頼|鮮度|確率/);
  });
});

describe('残りの仕事', () => {
  test('始まる前から1時間ずつ並べ、増えることはなく、間に合ったときだけ0になる', () => {
    for (const state of PLAYED) {
      const { total, left, hidden, cardsDone } = reviewWeek(state, 2).burndown;
      expect(left).toHaveLength(BALANCE.days * BALANCE.ticksPerDay + 1);
      expect(left[0]).toBe(total);
      left.slice(1).forEach((now, i) => expect(now).toBeLessThanOrEqual(left[i]! + 1e-9));
      const { onTime, cardsDone: done } = getResult(state);
      expect(left.at(-1)! < 1e-6).toBe(onTime);
      expect(cardsDone.at(-1)).toBe(done);
      const all = WEEKS.reduce((n, week) => n + totalOf(reviewWeek(state, week).hidden), 0);
      expect(hidden.reduce((a, b) => a + b, 0)).toBe(all);
    }
  });

  test('1週目には、2週目のことを出さない', () => {
    for (const state of PLAYED.slice(0, 20)) {
      const first = reviewWeek(state, 1).burndown;
      const both = reviewWeek(state, 2).burndown;
      expect(first.left).toEqual(both.left.slice(0, WEEK_HOURS + 1));
      expect(first.hidden).toHaveLength(WEEK_HOURS);
      expect(first.cardsDone).toHaveLength(BALANCE.daysPerWeek);
    }
  });

  test('予定は、毎日同じだけ減って、1日の余裕を残して0になる', () => {
    expect([0, 36, 72, 80].map((hour) => planAt(260, hour))).toEqual([260, 130, 0, 0]);
  });

  test('予定と比べたことばと、残りの数字が食い違わない', () => {
    const say = (left: number, days: number) =>
      paceSentence({ total: 260, left: [260, left], hidden: [], cardsDone: Array(days).fill(0) } satisfies Burndown);
    expect(say(136.4, 5)).toBe('金曜の夕方で、予定より20時間ぶん遅れていました');
    expect(say(96, 5)).toBe('金曜の夕方で、予定より20時間ぶん先に進んでいました');
    expect(say(120, 5)).toBe('金曜の夕方で、ほぼ予定どおりに進んでいました');
    expect(say(8.4, 10)).toBe('金曜の夕方に、8時間ぶんの仕事が残りました');
    expect(say(0.2, 10)).toBe('金曜の夕方に、1時間ぶんの仕事が残りました');
    expect(say(0, 10)).toBe('仕事は、すべて終わりました');
    expect([0, 0.2, 8.4].map(workLabel)).toEqual(['0時間ぶん', '1時間ぶん', '8時間ぶん']);
  });

  test('前回と比べたことばと、残りの数字が食い違わない', () => {
    const { days, daysPerWeek, ticksPerDay } = BALANCE;
    /** 第1週の金曜に friday、最後に end だけ残る進み方 */
    const run = (friday: number, end: number, played: number = days): Burndown => {
      const left = Array.from({ length: days * ticksPerDay + 1 }, (_, h) => (h < WEEK_HOURS ? 260 : h < 80 ? friday : end));
      return { total: 260, left: left.slice(0, played * ticksPerDay + 1), hidden: [], cardsDone: Array(played).fill(0) };
    };
    const inWeek1 = (now: number, then: number) => lastTimeSentence(run(now, 0, daysPerWeek), run(then, 0));
    expect(inWeek1(110, 122)).toBe('前回の同じころより、12時間ぶん先に進んでいました');
    expect(inWeek1(122, 119.6)).toBe('前回の同じころより、2時間ぶん遅れていました');
    expect(inWeek1(120, 121)).toBe('前回の同じころと、ほぼ同じ進み方でした');
    const atEnd = (now: number, then: number) => lastTimeSentence(run(100, now), run(100, then));
    expect(atEnd(0, 8.4)).toBe('前回は、8時間ぶんの仕事が残っていました');
    expect(atEnd(8.4, 0)).toBe('前回は、すべて終わっていました');
    expect(atEnd(4, 20)).toBe('前回より、16時間ぶん少なくなりました');
    expect(atEnd(20, 4)).toBe('前回より、16時間ぶん多くなりました');
    expect(atEnd(4, 4.4)).toBe('前回も、ほぼ同じだけ残っていました');
    expect(atEnd(0, 0)).toBe('前回と同じ、金曜17時台に終わりました');
    const early = { ...run(100, 0), left: run(100, 0).left.map((v, h) => (h >= 70 ? 0 : v)) };
    expect(lastTimeSentence(early, run(100, 0))).toBe('前回は金曜17時台に、今回は木曜15時台に終わりました');
  });

  test('同じ工場を同じように遊べば、前回とまったく同じ線になる', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const [last, now] = [0, 1].map(() => playThrough(PLAYERS.facilitator, seed));
      expect(reviewWeek(now!, 2).burndown).toEqual(reviewWeek(last!, 2).burndown);
      expect(lastTimeSentence(reviewWeek(now!, 1).burndown, reviewWeek(last!, 2).burndown)).toContain('同じ進み方');
    }
  });

  test('本当の残りは、昼と夕方の画面に渡さない', () => {
    expect(JSON.stringify(publicDay(PLAYED[0]!, 3))).not.toContain('workLeft');
  });
});

describe('こういうときには、この場', () => {
  const ALL_TOOLS: ToolId[] = ['kanban', 'andon', 'standup', 'evening', 'chat', 'progress', 'retro'];
  const words = [
    ...Object.values(HINTS).flatMap(({ when, hints }) => [when, ...hints.flatMap((h) => [h.title, h.text])]),
    ...TOOL_GUIDE.flatMap(({ good, careful }) => [good, careful]),
  ];
  const none = reviewWeek(playDays(calmGame(), 5), 1);

  test('どの理由にも手がかりがあり、使いどころには7つの場が1回ずつ出る', () => {
    for (const cause of CAUSES) expect(HINTS[cause].hints.length).toBeGreaterThan(0);
    expect(TOOL_GUIDE.map((t) => t.tool)).toEqual(ALL_TOOLS);
  });

  test('良い置き場所の名前、責めることば、最後まで見せない数値の名前を使わない', () => {
    for (const text of words) {
      for (const spot of Object.values(SPOT_NAME)) expect(text).not.toContain(spot);
      expect(text).not.toMatch(/せい|怠|サボ|ミス|悪い人|べき|信頼|鮮度|確率/);
    }
  });

  test('見えなかった時間が長かった順に2つまで。短い理由は取り上げない', () => {
    const hidden = { ...none.hidden, unnoticed: 5, stale: 9, unsaid: 7, no_chance: 2 };
    expect(situationsOf({ ...none, hidden })).toEqual(['stale', 'unsaid']);
    expect(situationsOf({ ...none, hidden: { ...none.hidden, no_chance: 2 } })).toEqual([]);
  });

  test('場が増えすぎた手間は、理由とは別に取り上げる。同じ場面を2回は出さない', () => {
    const overhead = { ...none.overhead, confusion: 0.25, duplicate: 3 };
    expect(situationsOf({ ...none, overhead })).toEqual(['confused', 'duplicate']);
    const hidden = { ...none.hidden, confused: 4 };
    expect(situationsOf({ hidden, overhead })).toEqual(['confused', 'duplicate']);
    // 抜け落ちの手がかりも「1枚にまとめる」なので、重ねて出さない
    const lost = { ...none.hidden, elsewhere: 4 };
    expect(situationsOf({ hidden: lost, overhead })).toEqual(['elsewhere', 'duplicate']);
  });

  test('その週の終わりに置いてあった場がわかる', () => {
    let state = playDay(createGame(1), STANDUP);
    state = playDay(state, { type: 'place', tool: 'kanban', spot: 'tea' });
    state = playDays(state, 3, { type: 'remove', tool: 'standup' });
    const { tools } = reviewWeek(playDays(state, 5, STANDUP), 1);
    expect(ALL_TOOLS.filter((tool) => isInUse(tools, tool))).toEqual(['kanban']);
  });
});

test('10日目まで進めた工場には、答え合わせも結果もそろう', () => {
  for (const state of PLAYED.slice(0, 40)) {
    expect(() => playDay(state, { type: 'none' })).toThrow('10日間は終わりました');
    expect(state.history).toHaveLength(BALANCE.days);
    const total = addHidden(reviewWeek(state, 1).hidden, reviewWeek(state, 2).hidden);
    expect(QUESTION[longestCause(total)!]).toBeTruthy();
    expect(RANK_SENTENCE[getResult(state).rank](state.term)).toBeTruthy();
  }
});
