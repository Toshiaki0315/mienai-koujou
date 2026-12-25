// ふりかえりと、1日の朝にできる操作の数（SPEC.md 4.6）

import { describe, expect, test } from 'vitest';
import { createFactory, createGame, playDay } from '../../src/sim';
import { BALANCE, forEachMember, MEMBERS } from '../../src/sim/balance';
import type { Hour } from '../../src/sim/hour';
import { createRng } from '../../src/sim/rng';
import type {
  Block,
  ConcernId,
  GameState,
  MemberId,
  MorningAction,
  SpotId,
  Voice,
} from '../../src/sim/types';
import { hearVoice } from '../../src/sim/voice';
import { CHAIRS, meetingPlace, standingPoint } from '../../src/screen/layout';
import { publicDay, publicMorning } from '../../src/screen/public-day';
import { poseAt } from '../../src/screen/script';
import { SPOT_NAME, voiceWords } from '../../src/screen/words';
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
  test('開くことも、その朝の1つに数える。次の朝から変えられる数は、増えない', () => {
    let state = createGame(1);
    expect(() => playDay(state, [RETRO, STANDUP])).toThrow('1つまで');
    for (let i = 0; i < 3; i++) {
      state = playDay(state, RETRO);
      expect(publicMorning(state)).toMatchObject({ limit: 1, tools: { retro: false } });
      expect(() => playDay(state, [STANDUP, board('tea')])).toThrow('1つまで');
    }
  });

  test('1日に2回は開けない', () => {
    expect(() => playDay(withLimit(createGame(1), 2), [RETRO, RETRO])).toThrow('1日に1回まで');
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

describe('ふりかえりで聞く話', () => {
  const PLANS: readonly Record<number, MorningAction>[] = [
    { 1: RETRO, 2: { type: 'place', tool: 'evening' }, 4: RETRO, 7: RETRO },
    { 1: { type: 'place', tool: 'progress' }, 3: RETRO, 5: CHAT, 6: RETRO, 8: RETRO },
  ];
  /** いろいろな場のある工場で、何日目かにふりかえりを開いたところ */
  const HELD = SEEDS.slice(0, 120).flatMap((seed) =>
    PLANS.flatMap((plan) => {
      const list: { before: GameState; after: GameState; voice: Voice }[] = [];
      let state = createFactory(seed);
      while (state.day <= BALANCE.days) {
        const before = state;
        state = playDay(state, plan[state.day] ?? NONE);
        const voices = lastDay(state).ticks.flatMap(({ events }) =>
          events.flatMap((e) => (e.type === 'retro_held' ? [e.voice] : [])),
        );
        expect(voices).toHaveLength(plan[before.day] === RETRO ? 1 : 0);
        if (voices[0]) list.push({ before, after: state, voice: voices[0] });
      }
      return list;
    }),
  );
  /** その日までに、本人に起きたこと */
  const pastOf = ({ after }: { after: GameState }) => eventsOf(after);
  const said = (concern: ConcernId) => {
    const list = HELD.filter((h) => h.voice.concern === concern);
    expect(list.length, concern).toBeGreaterThan(0);
    return list;
  };

  test('その日工場にいる1人が話す。気になることには、必ず場の名前が付く', () => {
    for (const { after, voice } of HELD) {
      const { incident } = after.factory;
      const isTrip = incident?.type === 'trip' && after.day - 1 >= BALANCE.incident.day;
      if (isTrip && after.day - 1 <= incident.until) expect(voice.member).not.toBe(incident.member);
      if (voice.concern) expect(voice.wish).toMatchObject({ tool: expect.any(String) });
      else expect(voice.wish).toBeNull();
    }
    const speakers = new Set(HELD.map((h) => h.voice.member));
    expect(speakers.size).toBe(MEMBERS.length);
    // せっかく開いた日に、何も聞けないことはめったにない
    expect(HELD.filter((h) => !h.voice.concern).length).toBeLessThan(HELD.length * 0.05);
  });

  test('導入したい場は、まだない場。見直したい場は、今ある場', () => {
    for (const { after, voice } of HELD) {
      if (!voice.wish) continue;
      const { tool, how } = voice.wish;
      const now = after.tools[tool];
      const isPlaced = Array.isArray(now) ? now.length > 0 : Boolean(now);
      expect(isPlaced, `${tool} ${how}`).toBe(how !== 'start');
    }
  });

  test('話すのは、本人が見たこと、聞いたこと、待ったことだけ', () => {
    for (const held of said('boards_differ'))
      expect(pastOf(held).some((e) => e.type === 'puzzled' && e.member === held.voice.member)).toBe(true);
    for (const held of said('noisy'))
      expect(
        pastOf(held).filter(
          (e) => e.type === 'learned' && e.member === held.voice.member && (e.by === 'andon' || e.by === 'chat'),
        ).length,
      ).toBeGreaterThanOrEqual(BALANCE.retro.noisyTimes);
    for (const held of said('late_news'))
      expect(
        pastOf(held).some(
          (e) => e.type === 'help_started' && e.helper === held.voice.member && e.owner === held.voice.about,
        ),
      ).toBe(true);
    for (const concern of ['no_place', 'silent', 'unnoticed', 'long_wait'] as const)
      for (const held of said(concern))
        expect(
          pastOf(held).some((e) => e.type === 'noticed' && e.owner === held.voice.member),
          concern,
        ).toBe(true);
    for (const { after, voice } of said('board_unseen')) {
      const spots = after.tools.kanban.map((b) => b.spot);
      expect(lastDay(after).ticks.some((t) => t.members[voice.member].passed.some((s) => spots.includes(s)))).toBe(false);
    }
    for (const { after, voice } of said('apart')) {
      const { incident } = after.factory;
      expect(incident?.type === 'trip' && incident.member).toBe(voice.about);
    }
  });

  /** me だけを集めて話を聞く。信頼は十分にあり、気になることを隠さない */
  const hearFrom = (state: GameState, me: MemberId) => {
    const hour = {
      state,
      rng: createRng(1),
      history: state.history,
      ticks: [],
      now: { day: state.day, tick: BALANCE.retro.tick },
      seen: forEachMember(() => []),
    };
    return hearVoice(hour as unknown as Hour, [me]);
  };

  test('本人が知らない困りごとは、消しても足しても、話が変わらない', () => {
    let changed = 0;
    for (const { before } of HELD)
      for (const me of MEMBERS) {
        const state = structuredClone(before);
        state.members[me].trust = 100;
        const voice = hearFrom(state, me);
        const isUnknown = (b: Block) =>
          b.status !== 'solved' &&
          (b.owner === me ? !b.noticed : !state.members[me].knows.includes(b.id));
        const less = { ...state, blocks: state.blocks.filter((b) => !isUnknown(b)) };
        if (less.blocks.length < state.blocks.length) changed++;
        expect(hearFrom(less, me)).toEqual(voice);
        const more = structuredClone(less);
        for (const owner of MEMBERS)
          addOpenBlock(more, owner, me === owner ? 'tanaka' : me, { noticed: owner !== me });
        expect(hearFrom(more, me)).toEqual(voice);
      }
    expect(changed).toBeGreaterThan(100);
  });

  test('前に出た話より、まだ出ていない話を先にする', () => {
    const state = calmGame();
    state.members.sato.trust = 100;
    // 気づいたのに、出す場がなく、助けも来なかった
    const block = addOpenBlock(state, 'sato', 'tanaka', { startedAt: { day: 0, tick: 0 } });
    const next = playDays(state, 2);
    expect(block.noticed).toBe(false);
    const first = hearFrom(next, 'sato');
    expect(first.concern).toBe('no_place');
    const log = next.history[0]!;
    const told = structuredClone(next);
    told.history = [
      {
        ...log,
        ticks: log.ticks.map((t, i) =>
          i === 7 ? { ...t, events: [...t.events, { type: 'retro_held', voice: first }] } : t,
        ),
      },
      ...next.history.slice(1),
    ];
    expect(hearFrom(told, 'sato').concern).not.toBe('no_place');
    expect(hearFrom(told, 'sato').concern).not.toBeNull();
  });

  test('昼は話す人の吹き出しと記録に、次からの朝は聞いた話として出す', () => {
    for (const { after, voice } of HELD.slice(0, 200)) {
      const day = after.day - 1;
      const script = writeScript(publicDay(after, day));
      const cues = script.cues.filter((c) => c.type === 'voice');
      expect(cues).toMatchObject([{ member: voice.member, voice }]);
      const { issue, wish } = voiceWords(voice);
      const [line] = script.records.filter((r) => r.text.startsWith('ふりかえりで、'));
      expect(line!.text).toContain(issue);
      if (wish) expect(line!.text).toContain(`${wish.label}は、${wish.text}`);
      if (after.day > BALANCE.days) continue;
      expect(publicMorning(after).heard).toEqual({ day, voice });
      const later = playDay(after, NONE);
      if (later.day <= BALANCE.days) expect(publicMorning(later).heard).toEqual({ day, voice });
    }
    expect(publicMorning(createGame(1)).heard).toBeNull();
  });

  test('話すことばに、良い置き場所の名前と、責めることばを使わない', () => {
    const spoken = new Set(
      HELD.map(({ voice }) => {
        const { issue, wish } = voiceWords(voice);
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
