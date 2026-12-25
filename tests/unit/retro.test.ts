// ふりかえりと、1日の朝にできる操作の数（SPEC.md 4.6）

import { describe, expect, test } from 'vitest';
import { createFactory, createGame, playDay } from '../../src/sim';
import { BALANCE, forEachMember, MEMBERS } from '../../src/sim/balance';
import type { Hour } from '../../src/sim/hour';
import { talkOver } from '../../src/sim/retro';
import { createRng } from '../../src/sim/rng';
import type {
  Block,
  ConcernId,
  GameState,
  MemberId,
  MorningAction,
  RetroNote,
  SpotId,
} from '../../src/sim/types';
import { CHAIRS, meetingPlace, standingPoint } from '../../src/screen/layout';
import { publicDay, publicMorning } from '../../src/screen/public-day';
import { poseAt } from '../../src/screen/script';
import { retroWords, SPOT_NAME } from '../../src/screen/words';
import { writeScript } from '../../src/screen/write-script';
import {
  addOpenBlock,
  calmGame,
  eventsOf,
  lastDay,
  NONE,
  playDays,
  RETRO,
  SEEDS,
  STANDUP,
  withLimit,
} from './helpers';

const board = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'kanban', spot });
const EVENING: MorningAction = { type: 'place', tool: 'evening' };
const CHAT: MorningAction = { type: 'place', tool: 'chat' };
const FRIDAY = BALANCE.daysPerWeek;
/** 何もしないまま、金曜の朝まで進める */
const untilFriday = (state: GameState) => playDays(state, FRIDAY - state.day);

describe('1日の朝にできる操作の数', () => {
  test('はじめは1つまで。2つめは受け付けない', () => {
    const state = createGame(1);
    expect(state.morningLimit).toBe(1);
    expect(playDay(state, [STANDUP]).tools.standup).toBe(true);
    expect(() => playDay(state, [STANDUP, board('tea')])).toThrow('1つまで');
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

describe('ふりかえりを開く', () => {
  test('開けるのは、金曜だけ', () => {
    let state = createGame(1);
    while (state.day <= BALANCE.days) {
      const now = state;
      if (now.day % FRIDAY) expect(() => playDay(now, RETRO)).toThrow('金曜だけ');
      else expect(playDay(now, RETRO).day).toBe(now.day + 1);
      state = playDay(now, NONE);
    }
  });

  test('開くことも、その朝の1つに数える。次の朝から変えられる数は、増えない', () => {
    const friday = untilFriday(createGame(1));
    expect(() => playDay(friday, [RETRO, STANDUP])).toThrow('1つまで');
    const monday = playDay(friday, RETRO);
    expect(publicMorning(monday)).toMatchObject({ limit: 1, tools: { retro: false } });
    expect(() => playDay(monday, [STANDUP, board('tea')])).toThrow('1つまで');
  });

  test('1日に2回は開けない', () => {
    expect(() => playDay(withLimit(untilFriday(createGame(1)), 2), [RETRO, RETRO])).toThrow('1日に1回まで');
  });

  test('17時台に全員が1時間を使い、信頼が上がる。その時間は、ほかの場所を通らない', () => {
    for (const seed of SEEDS.slice(0, 30)) {
      const before = untilFriday(calmGame(seed));
      const state = playDay(before, RETRO);
      const day = lastDay(state);
      expect(day.overhead.retro).toBe(6);
      const heldAt = day.ticks.flatMap(({ events }, tick) =>
        events.some((e) => e.type === 'retro_held') ? [tick] : [],
      );
      expect(heldAt).toEqual([BALANCE.retro.tick]);
      for (const m of MEMBERS) {
        expect(state.members[m].trust - before.members[m].trust).toBe(BALANCE.retro.trust);
        expect(day.ticks[BALANCE.retro.tick]!.members[m].passed).toEqual([]);
        expect(day.ticks[BALANCE.retro.tick]!.members[m].stoodUp).toBe(false);
      }
    }
  });

  test('困りごとを伝える場ではないので、これだけでは誰も助けに行かない', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const state = untilFriday(calmGame(seed));
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true, startedAt: { day: FRIDAY - 1, tick: 7 } });
      const next = playDay(state, RETRO);
      expect(eventsOf(next).some((e) => e.type === 'help_started')).toBe(false);
      expect(lastDay(next).ticks.at(-1)!.hidden[0]!.cause).toBe('no_place');
    }
  });
});

describe('ふりかえりで考えること', () => {
  const PLANS: readonly Record<number, MorningAction>[] = [
    { 5: RETRO, 6: { type: 'place', tool: 'evening' }, 10: RETRO },
    { 1: { type: 'place', tool: 'progress' }, 2: CHAT, 5: RETRO, 10: RETRO },
    { 1: EVENING, 5: RETRO, 6: CHAT, 7: { type: 'place', tool: 'progress' }, 10: RETRO },
  ];
  /** いろいろな場のある工場で、金曜にふりかえりを開いたところ */
  const HELD = SEEDS.slice(0, 120).flatMap((seed) =>
    PLANS.flatMap((plan) => {
      const list: { before: GameState; after: GameState; note: RetroNote }[] = [];
      let state = createFactory(seed);
      while (state.day <= BALANCE.days) {
        const before = state;
        state = playDay(state, plan[state.day] ?? NONE);
        const notes = lastDay(state).ticks.flatMap(({ events }) =>
          events.flatMap((e) => (e.type === 'retro_held' ? [e.note] : [])),
        );
        expect(notes).toHaveLength(plan[before.day] === RETRO ? 1 : 0);
        if (notes[0]) list.push({ before, after: state, note: notes[0] });
      }
      return list;
    }),
  );
  /** people だけを集めて話し合う。信頼は十分にあり、気になることを隠さない */
  const talk = (before: GameState, people: readonly MemberId[]): RetroNote => {
    const state = {
      ...before,
      members: forEachMember((m) => ({ ...before.members[m], trust: 100 })),
    };
    const hour = {
      state,
      rng: createRng(1),
      history: state.history,
      ticks: [],
      now: { day: state.day, tick: BALANCE.retro.tick },
      seen: forEachMember(() => []),
    };
    return talkOver(hour as unknown as Hour, people);
  };
  const said = (concern: ConcernId) => {
    const list = HELD.filter((h) => h.note.concern === concern);
    expect(list.length, concern).toBeGreaterThan(0);
    return list;
  };

  test('課題には、必ず場の名前が付く。何も出ないことは、めったにない', () => {
    for (const { note } of HELD) {
      if (note.concern) expect(note.wish).toMatchObject({ tool: expect.any(String) });
      else expect(note).toEqual({ concern: null, about: null, wish: null });
    }
    expect(HELD.filter((h) => !h.note.concern).length).toBeLessThan(HELD.length * 0.05);
    // いつも同じ課題にはならない
    expect(new Set(HELD.map((h) => h.note.concern)).size).toBeGreaterThan(6);
  });

  test('導入したい場は、まだない場。見直したい場は、今ある場', () => {
    for (const { after, note } of HELD) {
      if (!note.wish) continue;
      const { tool, how } = note.wish;
      const now = after.tools[tool];
      const isPlaced = Array.isArray(now) ? now.length > 0 : Boolean(now);
      expect(isPlaced, `${tool} ${how}`).toBe(how !== 'start');
    }
  });

  test('全員が1つずつ出し合い、いちばん多くの人が挙げた課題と場にまとめる', () => {
    let split = 0;
    for (const { before } of HELD) {
      const each = MEMBERS.map((m) => talk(before, [m]));
      const team = talk(before, MEMBERS);
      const known = eventsOf(before).flatMap((e) => (e.type === 'retro_held' ? [e.note.concern] : []));
      const raised = each.filter((o) => o.concern);
      const fresh = raised.filter((o) => !known.includes(o.concern));
      const options = fresh.length ? fresh : raised;
      const votes = (key: (o: RetroNote) => unknown, list: readonly RetroNote[], value: unknown) =>
        list.filter((o) => key(o) === value).length;
      const concernOf = (o: RetroNote) => o.concern;
      const wishOf = (o: RetroNote) => JSON.stringify(o.wish);
      const most = Math.max(...options.map((o) => votes(concernOf, options, o.concern)));
      expect(votes(concernOf, options, team.concern)).toBe(most);
      const agreed = options.filter((o) => o.concern === team.concern);
      expect(votes(wishOf, agreed, wishOf(team))).toBe(
        Math.max(...agreed.map((o) => votes(wishOf, agreed, wishOf(o)))),
      );
      expect(agreed.some((o) => o.about === team.about)).toBe(true);
      if (new Set(options.map((o) => o.concern)).size > 1) split++;
    }
    // 意見が分かれる日もある
    expect(split).toBeGreaterThan(HELD.length / 4);
  });

  test('話に出るのは、誰かが見たこと、聞いたこと、待ったことだけ', () => {
    for (const { after } of said('boards_differ'))
      expect(eventsOf(after).some((e) => e.type === 'puzzled')).toBe(true);
    for (const { after } of said('noisy')) {
      const heard = MEMBERS.map(
        (m) =>
          eventsOf(after).filter(
            (e) => e.type === 'learned' && e.member === m && (e.by === 'andon' || e.by === 'chat'),
          ).length,
      );
      expect(Math.max(...heard)).toBeGreaterThanOrEqual(BALANCE.retro.noisyTimes);
    }
    for (const { after, note } of said('late_news'))
      expect(eventsOf(after).some((e) => e.type === 'help_started' && e.owner === note.about)).toBe(true);
    for (const concern of ['no_place', 'silent', 'unnoticed', 'long_wait'] as const)
      for (const { after } of said(concern))
        expect(eventsOf(after).some((e) => e.type === 'noticed'), concern).toBe(true);
    for (const { after } of said('board_unseen')) {
      const spots = after.tools.kanban.map((b) => b.spot);
      const isUnseenBy = (m: MemberId) =>
        !lastDay(after).ticks.some((t) => t.members[m].passed.some((s) => spots.includes(s)));
      expect(MEMBERS.some(isUnseenBy)).toBe(true);
    }
  });

  test('本人が知らない困りごとは、消しても足しても、その人の意見が変わらない', () => {
    let changed = 0;
    for (const { before } of HELD)
      for (const me of MEMBERS) {
        const opinion = talk(before, [me]);
        const isUnknown = (b: Block) =>
          b.status !== 'solved' &&
          (b.owner === me ? !b.noticed : !before.members[me].knows.includes(b.id));
        const less = { ...before, blocks: before.blocks.filter((b) => !isUnknown(b)) };
        if (less.blocks.length < before.blocks.length) changed++;
        expect(talk(less, [me])).toEqual(opinion);
        // 過去の記録は書き換えないので、写さずに使う
        const more = { ...structuredClone({ ...less, history: [] }), history: less.history };
        for (const owner of MEMBERS)
          addOpenBlock(more, owner, me === owner ? 'tanaka' : me, { noticed: owner !== me });
        expect(talk(more, [me])).toEqual(opinion);
      }
    expect(changed).toBeGreaterThan(100);
  });

  test('前の金曜に出た課題より、まだ出ていない課題を先にする', () => {
    const seconds = HELD.filter(({ before }) => before.day === BALANCE.days);
    const firstOf = (state: GameState) =>
      eventsOf(state).find((e) => e.type === 'retro_held')!.note.concern;
    let hadOther = 0;
    for (const { before } of seconds) {
      const first = firstOf(before);
      const team = talk(before, MEMBERS);
      const isOther = ({ concern }: RetroNote) => concern !== null && concern !== first;
      if (!MEMBERS.some((m) => isOther(talk(before, [m])))) continue;
      hadOther++;
      expect(team.concern).not.toBe(first);
    }
    expect(hadOther).toBeGreaterThan(seconds.length / 4);
  });

  test('昼は全員の吹き出しと記録に、次の週の朝は考えたこととして出す', () => {
    for (const { after, note } of HELD.slice(0, 200)) {
      const day = after.day - 1;
      const script = writeScript(publicDay(after, day));
      expect(script.cues.filter((c) => c.type === 'retro')).toMatchObject([{ note }]);
      const { issue, wish } = retroWords(note);
      const [line] = script.records.filter((r) => r.text.startsWith('ふりかえりで、'));
      expect(line!.text).toContain(issue);
      if (wish) expect(line!.text).toContain(`${wish.label}は、${wish.text}`);
      if (after.day > BALANCE.days) continue;
      expect(publicMorning(after).lastRetro).toEqual({ day, note });
      expect(publicMorning(playDay(after, NONE)).lastRetro).toEqual({ day, note });
    }
    expect(publicMorning(createGame(1)).lastRetro).toBeNull();
  });

  test('ことばに、良い置き場所の名前と、責めることばを使わない', () => {
    const spoken = new Set(
      HELD.map(({ note }) => {
        const { issue, wish } = retroWords(note);
        return `${issue} ${wish?.label ?? ''} ${wish?.text ?? ''}`;
      }),
    );
    expect(spoken.size).toBeGreaterThan(12);
    for (const words of spoken) {
      expect(words).not.toMatch(/undefined|null/);
      for (const spot of Object.values(SPOT_NAME)) expect(words).not.toContain(spot);
      expect(words).not.toMatch(/のせい|悪い|さぼ|怠|ミス|遅い|信頼|実態/);
    }
  });
});

describe('会議室', () => {
  /** いちばん新しい日の、time に全員がいる所 */
  const at = (state: GameState, time: number) => {
    const script = writeScript(publicDay(state, state.day - 1));
    return MEMBERS.map((m) => poseAt(script, m, time).point);
  };
  const chairs = MEMBERS.map((m) => standingPoint(meetingPlace('meeting', m)));

  test('いすは人数ぶんあり、全員が別の席に着く', () => {
    expect(CHAIRS).toHaveLength(MEMBERS.length);
    expect(new Set(chairs.map(({ x, y }) => `${x},${y}`)).size).toBe(MEMBERS.length);
  });

  test('ふりかえりと、ボードのない朝会と夕会では、全員が会議室に集まる', () => {
    const state = playDay(withLimit(untilFriday(calmGame()), 2), [STANDUP, RETRO]);
    expect(at(state, 0.4)).toEqual(chairs);
    expect(at(state, BALANCE.retro.tick + 0.4)).toEqual(chairs);
    expect(at(playDay(calmGame(), EVENING), BALANCE.evening.tick + 0.4)).toEqual(chairs);
  });

  test('ボードがあれば、会はその前で開く', () => {
    const state = playDay(withLimit(calmGame(), 2), [STANDUP, board('tea')]);
    expect(at(state, 0.4)).toEqual(MEMBERS.map((m) => standingPoint(meetingPlace('tea', m))));
  });
});
