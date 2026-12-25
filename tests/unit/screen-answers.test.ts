// 答え合わせの、見立ての手がかり、前回との比較、困りごとの経緯（SPEC.md 7.5、7.6）

import { describe, expect, test } from 'vitest';
import { createFactory } from '../../src/sim';
import { BALANCE, MEMBERS } from '../../src/sim/balance';
import type { GameState, MemberId, Moment } from '../../src/sim/types';
import {
  CLUES,
  clueText,
  pointedBy,
  weekClues,
  type Clue,
  type WeekClues,
} from '../../src/screen/clues';
import { changeSentence, compare, playRecord } from '../../src/screen/compare';
import { boardsAtEvening, publicDay } from '../../src/screen/public-day';
import { reviewWeek, type Trouble, type Week } from '../../src/screen/review';
import { clueSentence } from '../../src/screen/review-words';
import { hasReached, stepText, type Step } from '../../src/screen/trace';
import { PLAYERS, playThrough } from '../acceptance/players';
import {
  addOpenBlock,
  calmGame,
  CROWDED,
  playActions,
  playDays,
  REAL_FACTORIES,
  SEEDS,
  STANDUP,
} from './helpers';

const WEEKS: readonly Week[] = [1, 2];
const PLAYED = [PLAYERS.idle, PLAYERS.facilitator, PLAYERS.everything]
  .flatMap((player) => SEEDS.slice(0, 10).map((seed) => playThrough(player, seed)))
  .concat(
    Object.values(CROWDED).flatMap((a) => SEEDS.slice(0, 10).map((s) => playActions(s, a))),
    REAL_FACTORIES,
    // 助け合いの途中で、どちらかが出張に出る工場
    [152, 173, 265, 267, 305].map((seed) => playActions(seed, {}, createFactory)),
  );
const daysOf = (week: Week) => [1, 2, 3, 4, 5].map((d) => d + (week - 1) * BALANCE.daysPerWeek);
const cluesOf = (state: GameState, week: Week) =>
  weekClues(daysOf(week).map((day) => publicDay(state, day)));

/** 6人とも同じ手がかりから、一部だけを変える */
function cluesWith(
  over: Partial<Record<MemberId, Partial<WeekClues['members'][MemberId]>>>,
  hasBoard = true,
): WeekClues {
  const same = { passes: 20, updatedAt: { day: 5, tick: 3 }, faces: [], helps: 2 };
  return {
    hasBoard,
    members: Object.fromEntries(
      MEMBERS.map((m) => [m, { ...same, ...over[m] }]),
    ) as WeekClues['members'],
  };
}

describe('見立ての手がかり', () => {
  test('数えたものは、昼と夕方に見せた足あと、札、顔、助け合いと同じ', () => {
    for (const state of PLAYED)
      for (const week of WEEKS) {
        const { members, hasBoard } = cluesOf(state, week);
        const days = daysOf(week).map((day) => publicDay(state, day));
        const hours = days.flatMap((d) => d.hours);
        expect(MEMBERS.reduce((sum, m) => sum + members[m].passes, 0)).toBe(
          hours.flatMap((h) => MEMBERS.flatMap((m) => h.people[m].passed)).length,
        );
        // 助け合いには、助けた人と助けられた人の2人が入る
        expect(MEMBERS.reduce((sum, m) => sum + members[m].helps, 0)).toBe(
          2 * hours.flatMap((h) => h.events).filter((e) => e.type === 'went_to_help').length,
        );
        for (const m of MEMBERS) {
          // 出張の日は、顔を貼らない
          const posted = days.filter((d) => d.moods.days.find((f) => f.day === d.day)?.faces[m]);
          expect(members[m].faces.map((f) => f.day)).toEqual(posted.map((d) => d.day));
          // 札は、週の終わりの夕方に見えていたもののうち、いちばん新しい時刻
          const written = boardsAtEvening(days.at(-1)!).flatMap((b) => b.cards[m]?.updatedAt ?? []);
          const newest = written.sort((a, b) => a.day - b.day || a.tick - b.tick).at(-1) ?? null;
          expect(members[m].updatedAt).toEqual(newest);
          if (!hasBoard) expect(newest).toBeNull();
        }
      }
  });

  test('手がかりごとに、いちばん当てはまる人を選ぶ。並べば何人でも', () => {
    const clues = cluesWith({
      sato: { passes: 5 },
      ito: { updatedAt: { day: 4, tick: 7 }, helps: 0 },
      tanaka: { faces: [{ day: 2, mood: 'bad', saysOk: true }] },
      suzuki: {
        faces: [
          { day: 1, mood: 'fair', saysOk: false },
          { day: 2, mood: 'fair', saysOk: true },
          { day: 3, mood: 'good', saysOk: true },
        ],
      },
      watanabe: { helps: 0 },
    });
    expect(pointedBy(clues, 'footprints')).toEqual(['sato']);
    expect(pointedBy(clues, 'card')).toEqual(['ito']);
    expect(pointedBy(clues, 'face').sort()).toEqual(['suzuki', 'tanaka']);
    expect(pointedBy(clues, 'helps').sort()).toEqual(['ito', 'watanabe']);
    expect(clueText(clues, 'face', 'tanaka')).toBe('火「しんどい」（札は「順調」）');
    expect(clueText(clues, 'face', 'suzuki')).toBe('月「ふつう」 火「ふつう」（うち1日は、札が「順調」）');
    expect(clueText(clues, 'face', 'sato')).toBe('貼った日は「いい調子」');
    const faces = [1, 2, 3, 4, 5].map((day) => ({ day, mood: 'good' as const, saysOk: true }));
    expect(clueText(cluesWith({ sato: { faces } }), 'face', 'sato')).toBe('毎日「いい調子」');
  });

  test('一度も書いていない札は、いちばん古いものとして数える', () => {
    expect(pointedBy(cluesWith({ takahashi: { updatedAt: null } }), 'card')).toEqual(['takahashi']);
    expect(pointedBy(cluesWith({}, false), 'card')).toEqual([]);
    expect(pointedBy(cluesWith({}), 'face')).toEqual([]);
  });

  test('当たり外れとは別に、手がかりが誰を指していたかを言う', () => {
    const say = (clue: Clue | 'unsure' | null, longest: MemberId[], clues = cluesWith({ sato: { passes: 5 } })) =>
      clueSentence(clues, { member: 'ito', clue }, longest);
    expect(say(null, ['sato'])).toBe('');
    expect(say('unsure', ['sato'])).toContain('まだ判断できない');
    expect(say('footprints', ['sato'])).toMatch(/佐藤さんで、実際に長かった人を指していました$/);
    expect(say('footprints', ['ito'])).toMatch(/佐藤さんで、実際に長かった人とは違いました/);
    expect(say('footprints', [])).toMatch(/佐藤さんでした$/);
    expect(say('helps', ['sato'])).toMatch(/6人とも同じ/);
    expect(say('face', ['sato'])).toMatch(/当てはまる人がいませんでした/);
    expect(say('card', ['sato'], cluesWith({}, false))).toMatch(/かんばんはありませんでした/);
  });

  test('どの遊び方でも、表に出すことばが空にならない', () => {
    for (const state of PLAYED)
      for (const week of WEEKS) {
        const clues = cluesOf(state, week);
        for (const clue of CLUES)
          for (const m of MEMBERS) {
            const text = clueText(clues, clue, m);
            expect(text).not.toBe('');
            expect(text).not.toMatch(/undefined|NaN|null/);
          }
      }
  });
});

describe('前回との比較', () => {
  const quiet = playActions(5, {}, createFactory);
  const busy = playActions(
    5,
    { 2: STANDUP, 7: { type: 'place', tool: 'chat' } },
    createFactory,
  );

  test('手を加えた日だけを並べ、前回と違うところに印を付ける', () => {
    const { days, results } = compare(playRecord(busy, 2), playRecord(quiet, 2));
    expect(days).toEqual([
      { label: '第1週 火曜', before: '見守った', now: '朝会を始めた', differs: true },
      { label: '第2週 火曜', before: '見守った', now: 'チャットを始めた', differs: true },
    ]);
    expect(results.map((r) => r.label)).toEqual([
      '第1週の見えなかった時間',
      '第2週の見えなかった時間',
      '終わったカード',
    ]);
    for (const { before, now, differs } of results) expect(differs).toBe(before !== now);
  });

  test('第1週の答え合わせでは、第2週に何をしたかも、どうなったかも出さない', () => {
    const before = playDays(createFactory(5), 5);
    const { days, results } = compare(playRecord(before, 1), playRecord(busy, 2));
    expect(days.map((d) => d.label)).toEqual(['第1週 火曜']);
    expect(results.map((r) => r.label)).toEqual(['第1週の見えなかった時間', '終わったカード']);
    // 終わったカードも、前回の金曜の夕方の数と比べる
    const [done] = results.slice(-1);
    expect(done!.before).toBe(`${playRecord(busy, 2).burndown.cardsDone[4]}/18枚`);
  });

  test('同じことをすれば、どこも変わらない', () => {
    for (const state of [quiet, busy]) {
      const same = compare(playRecord(state, 2), playRecord(state, 2));
      expect([...same.days, ...same.results].some((r) => r.differs)).toBe(false);
    }
    const say = (now: GameState, last: GameState) =>
      changeSentence(compare(playRecord(now, 2), playRecord(last, 2)));
    expect(say(busy, quiet)).toBe('手の加え方が違ったのは、2日です');
    expect(say(busy, busy)).toBe('手の加え方は、前回と同じでした');
    expect(say(quiet, quiet)).toBe('前回も今回も、手を加えずに見守りました');
  });

  test('近くで確かめた日も、手を加えた日に数える', () => {
    const fake = structuredClone(quiet);
    fake.history[3]!.check = { ...fake.history[3]!.check!, member: 'sato' };
    expect(playRecord(fake, 2).days[3]).toEqual(['佐藤さんを近くで確かめた']);
    // 第1週の記録は、10日目まで遊んだあとに作っても、第1週の分だけ
    expect(playRecord(fake, 1).days).toHaveLength(BALANCE.daysPerWeek);
  });
});

describe('困りごとの経緯', () => {
  const hourOf = ({ day, tick }: Moment) => (day - 1) * BALANCE.ticksPerDay + tick;
  const troubles = PLAYED.flatMap((state) =>
    WEEKS.flatMap((week) => reviewWeek(state, week).troubles.map((t) => ({ state, week, t }))),
  );
  const at = (steps: Step[], type: Step['type']) => steps.find((s) => s.type === type);

  test('止まったところから始まり、起きた順に並び、週の終わりより先は出さない', () => {
    expect(troubles.length).toBeGreaterThan(1000);
    for (const { week, t } of troubles) {
      expect(t.steps[0]).toMatchObject({ type: 'stopped', hours: 0 });
      for (const [i, step] of t.steps.entries()) {
        expect(step.at.day).toBeLessThanOrEqual(week * BALANCE.daysPerWeek);
        if (i) expect(step.hours).toBe(hourOf(step.at) - hourOf(t.steps[i - 1]!.at));
        expect(step.hours).toBeGreaterThanOrEqual(0);
      }
      expect(t.steps.filter((s) => s.type === 'solved').map((s) => s.by)).toEqual(
        t.end === 'open' ? [] : [t.end],
      );
      if (t.end !== 'open') expect(t.steps.at(-1)!.type).toBe('solved');
    }
  });

  test('助けに行くのは、解ける人が知ってから。知るのは、本人が気づいてから', () => {
    for (const { t } of troubles) {
      const [noticed, heard, went] = [at(t.steps, 'noticed'), at(t.steps, 'heard'), at(t.steps, 'went')];
      if (went) expect(t.steps.indexOf(heard!)).toBeLessThan(t.steps.indexOf(went));
      if (heard) expect(t.steps.indexOf(noticed!)).toBeLessThan(t.steps.indexOf(heard));
      if (t.end === 'help') expect(went).toBeDefined();
      // 同じ場で伝えたことは1回だけ。解ける人が知ったあとの分は並べない
      const told = t.steps.filter((s) => ['wrote', 'told', 'rang', 'elsewhere'].includes(s.type));
      const ways = told.map((s) =>
        s.type === 'told' ? s.by : s.type === 'wrote' || s.type === 'rang' ? `${s.type}-${s.spot}` : s.type,
      );
      expect(new Set(ways).size).toBe(ways.length);
      if (heard) for (const s of told) expect(t.steps.indexOf(s)).toBeLessThan(t.steps.indexOf(heard));
      expect(t.steps.filter((s) => s.type === 'heard').length).toBeLessThanOrEqual(1);
    }
  });

  test('解ける人が知るまでの時間は、見えなかった時間と同じ', () => {
    for (const { state, t } of troubles) {
      const id = state.blocks.find(
        (b) => b.owner === t.owner && b.startedAt && hourOf(t.steps[0]!.at) === hourOf(b.startedAt) + 1,
      )!.id;
      const heard = at(t.steps, 'heard');
      if (!heard) continue;
      const hidden = state.history.flatMap((d) =>
        d.ticks.filter((tick) => tick.hidden.some((h) => h.blockId === id)),
      ).length;
      expect(hourOf(heard.at) - hourOf(t.steps[0]!.at)).toBe(hidden);
    }
  });

  test('ことばは、どの段も読める', () => {
    const said = new Set<string>();
    for (const { t } of troubles)
      for (const step of t.steps) {
        const text = stepText(step, { owner: t.owner, needs: t.issue.askTo });
        expect(text).not.toMatch(/undefined|null/);
        said.add(step.type === 'told' ? step.by : step.type);
      }
    expect([...said].sort()).toEqual(
      [
        'chat', 'cut_off', 'elsewhere', 'evening', 'heard', 'noticed', 'rang',
        'solved', 'standup', 'stopped', 'went', 'wrote',
      ].sort(),
    );
  });

  test('朝会で話せば、気づく、話に出る、解ける人が聞く、助けに行くが、同じ朝に並ぶ', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka', { startedAt: { day: 1, tick: 2 } });
    state.blocks[0]!.startedAt = { day: 0, tick: 7 };
    const [trouble] = reviewWeek(playDays(state, 5, STANDUP), 1).troubles as [Trouble];
    expect(trouble.steps.map((s) => s.type)).toEqual([
      'stopped', 'noticed', 'told', 'heard', 'went', 'solved',
    ]);
    expect(hasReached(trouble.steps)).toBe(true);
  });
});
