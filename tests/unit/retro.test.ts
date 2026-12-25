// ふりかえりと、1日の朝にできる操作の数（SPEC.md 4.6）

import { describe, expect, test } from 'vitest';
import { createFactory, createGame, playDay, startNextTerm } from '../../src/sim';
import { BALANCE, forEachMember, MEMBERS } from '../../src/sim/balance';
import type { Hour } from '../../src/sim/hour';
import { talkOver } from '../../src/sim/retro';
import { createRng } from '../../src/sim/rng';
import type {
  Block,
  ConcernId,
  GameState,
  MemberId,
  Moment,
  MorningAction,
  RetroNote,
  SimEvent,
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
  playActions,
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

describe('ふりかえりの1時間', () => {
  /** 場がそろっていて、金曜の夕方にも、知らせや助け合いが起きている工場 */
  const GAMES = SEEDS.slice(0, 150).map((seed) => {
    const plan: Record<number, MorningAction> = { 1: EVENING, 2: CHAT, 3: board('tea'), 5: RETRO, 10: RETRO };
    let state = createFactory(seed);
    while (state.day <= BALANCE.days)
      state = playDay(state, plan[state.day] && !(state.day === 3 && state.tools.kanban.length) ? plan[state.day]! : NONE);
    return state;
  });

  test('全員が会議だけをする。知らせも、助けに行くことも、仕事も止まる', () => {
    for (const { history } of GAMES)
      for (const { ticks } of history.filter((d) => d.day % FRIDAY === 0)) {
        const { events, workLeft } = ticks[BALANCE.retro.tick]!;
        expect(events.map((e) => e.type)).toEqual(['retro_held']);
        expect(workLeft).toBe(ticks[BALANCE.retro.tick - 1]!.workLeft);
      }
  });

  test('始まっていた助け合いは、その1時間だけ止まり、次の時間から続きをする', () => {
    let paused = 0;
    for (const state of GAMES) {
      const hours = state.history.flatMap(({ day, ticks }) => ticks.map((t, tick) => ({ day, tick, ...t })));
      hours.forEach(({ day, events }, start) => {
        for (const help of events) {
          if (help.type !== 'help_started') continue;
          const rest = hours.slice(start);
          const end = rest.findIndex((h) =>
            h.events.some((e) => (e.type === 'solved' || e.type === 'help_cut_off') && e.blockId === help.blockId),
          );
          // 10日目の終わりまでに解けなかったか、出張で途切れた
          if (end < 0 || rest[end]!.events.some((e) => e.type === 'help_cut_off' && e.blockId === help.blockId)) continue;
          const retros = rest.slice(0, end + 1).filter((h) => h.events.some((e) => e.type === 'retro_held')).length;
          expect(end + 1).toBe(BALANCE.helpHours + retros);
          if (!retros) continue;
          paused++;
          const script = writeScript(publicDay(state, day));
          const scene = script.helps.find((h) => h.helper === help.helper && h.owner === help.owner && h.from > 0)!;
          expect(scene.solvedAt).toBeGreaterThan(BALANCE.ticksPerDay);
        }
      });
    }
    expect(paused).toBeGreaterThan(3);
  });
});

describe('ふりかえりで考えること', () => {
  const PLANS: readonly Record<number, MorningAction>[] = [
    { 5: RETRO, 6: { type: 'place', tool: 'evening' }, 10: RETRO },
    { 1: { type: 'place', tool: 'progress' }, 2: CHAT, 5: RETRO, 10: RETRO },
    { 1: EVENING, 5: RETRO, 6: CHAT, 7: { type: 'place', tool: 'progress' }, 10: RETRO },
  ];
  const heldIn = (factory: GameState, plan: Record<number, MorningAction>) => {
    const list: { before: GameState; after: GameState; note: RetroNote }[] = [];
    let state = factory;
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
  };
  const ANDON_NEARBY: MorningAction = { type: 'place', tool: 'andon', spot: 'line' };
  /** いろいろな場のある工場で、金曜にふりかえりを開いたところ */
  const HELD = [
    ...SEEDS.slice(0, 120).flatMap((seed) => PLANS.flatMap((plan) => heldIn(createFactory(seed), plan))),
    ...SEEDS.slice(0, 60).flatMap((seed) =>
      heldIn(createGame(seed), { 1: ANDON_NEARBY, 5: RETRO, 10: RETRO }),
    ),
  ];
  /** people だけを集めて話し合う。信頼は十分にあり、気になることを隠さない */
  const talk = (
    before: GameState,
    people: readonly MemberId[],
    seen: Hour['seen'] = forEachMember(() => []),
  ): RetroNote => {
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
      seen,
    };
    return talkOver(hour as unknown as Hour, people);
  };
  const said = (concern: ConcernId) => {
    const list = HELD.filter((h) => h.note.concern === concern);
    expect(list.length, concern).toBeGreaterThan(0);
    return list;
  };

  test('課題には、ほとんどいつも場の名前が付く。何も出ないことは、めったにない', () => {
    for (const { note } of HELD)
      if (!note.concern) expect(note).toEqual({ concern: null, about: null, wish: null });
    expect(HELD.filter((h) => h.note.concern && !h.note.wish).length).toBeLessThan(HELD.length * 0.05);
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
            (e) => (e.type === 'andon_rung' || e.type === 'chat_posted') && e.interrupted.includes(m),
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

  test('ほかの人の記録を消しても、その人の意見が変わらない', () => {
    const said = new Set<ConcernId>();
    for (const { before } of HELD)
      for (const me of MEMBERS) {
        const opinion = talk(before, [me]);
        /** 自分のことか、自分が聞いたことだけを残す。相手がいつ気づいたかは、聞いた分しか知らない */
        const isMine = (e: SimEvent) => {
          if (e.type === 'retro_held') return true;
          if (e.type === 'help_started') return e.owner === me || e.helper === me;
          if (e.type === 'andon_rung' || e.type === 'chat_posted')
            return e.owner === me || e.interrupted.includes(me);
          return 'member' in e ? e.member === me : e.owner === me && e.type !== 'block_started';
        };
        const history = before.history.map((log) => ({
          ...log,
          ticks: log.ticks.map((t) => ({ ...t, events: t.events.filter(isMine) })),
        }));
        expect(talk({ ...before, history }, [me])).toEqual(opinion);
        /** 本人の困りごとにも、本人の知らない印がある。ほかの人が何を知っているかと、うまく伝わらなかったわけ */
        const blind = structuredClone({ ...before, history: [] });
        for (const m of MEMBERS) if (m !== me) blind.members[m].knows = [];
        for (const b of blind.blocks) Object.assign(b, { rung: !b.rung, overload: 'ignored', overlooked: true, notUpdated: true });
        expect(talk({ ...blind, history }, [me])).toEqual(opinion);
        if (opinion.concern) said.add(opinion.concern);
      }
    expect(said).toContain('late_news');
    expect(said).toContain('noisy');
    expect(said).toContain('andon_unheard');
  });

  /** 気になることが何もない金曜。足した記録だけが、意見に出る */
  const quietFriday = (morning: readonly MorningAction[]): GameState =>
    untilFriday(playDay(withLimit(calmGame(), morning.length), morning));

  test('相手がいつから困っていたかは、助けに行ったときに聞いた分だけで考える', () => {
    const heard = (troubledSince: Moment) => {
      const state = quietFriday([board('tea')]);
      state.history = structuredClone(state.history);
      state.history[3]!.ticks[6]!.events.push({
        type: 'help_started', blockId: 'sato-test', owner: 'sato', helper: 'tanaka', troubledSince,
      });
      return talk(state, ['tanaka']);
    };
    expect(heard({ day: 4, tick: 1 })).toEqual({
      concern: 'late_news',
      about: 'sato',
      wish: { tool: 'standup', how: 'start' },
    });
    expect(heard({ day: 4, tick: 5 }).concern).not.toBe('late_news');
  });

  test('あんどんが届かなかったと言うのは、鳴らした本人だけ。全員に聞こえるものがあれば、言わない', () => {
    const after = (me: MemberId, interrupted: MemberId[], ...more: SpotId[]) => {
      const state = quietFriday([ANDON_NEARBY]);
      state.tools.andon.push(...more.map((spot) => ({ spot })));
      addOpenBlock(state, 'sato', 'suzuki', { noticed: true, told: true });
      state.history = structuredClone(state.history);
      state.history[2]!.ticks[4]!.events.push({
        type: 'andon_rung', blockId: 'sato-test', owner: 'sato', spot: 'line', interrupted,
      });
      return talk(state, [me]);
    };
    expect(after('sato', ['takahashi'])).toEqual({
      concern: 'andon_unheard',
      about: null,
      wish: { tool: 'andon', how: 'move' },
    });
    expect(after('takahashi', ['takahashi']).concern).not.toBe('andon_unheard');
    expect(after('suzuki', ['takahashi']).concern).not.toBe('andon_unheard');
    expect(after('sato', ['suzuki']).concern).not.toBe('andon_unheard');
    expect(after('sato', ['takahashi'], 'tea').concern).not.toBe('andon_unheard');
    // 誰に届かなかったかも、どこに動かせばよいかも言わない
    const { issue, wish } = retroWords(after('sato', ['takahashi']));
    for (const name of [...Object.values(SPOT_NAME), 'さん']) expect(`${issue}${wish?.text}`).not.toContain(name);
  });

  test('あんどんの灯りを見て、すぐ助けが来たなら、届かなかったとは言わない。長く待ったなら言う', () => {
    /** 3日目の14時台に鳴らし、hours 時間あとに、鈴木さんが来た */
    const after = (hours: number | null) => {
      const state = quietFriday([ANDON_NEARBY]);
      addOpenBlock(state, 'sato', 'suzuki', { noticed: true, told: true });
      state.history = structuredClone(state.history);
      const at = (tick: number) => state.history[2 + Math.floor(tick / 8)]!.ticks[tick % 8]!.events;
      const block = { blockId: 'sato-test', owner: 'sato' } as const;
      at(4).push({ type: 'andon_rung', ...block, spot: 'line', interrupted: ['takahashi'] });
      if (hours !== null)
        at(4 + hours).push({ type: 'help_started', ...block, helper: 'suzuki', troubledSince: { day: 3, tick: 4 } });
      return talk(state, ['sato']).concern;
    };
    const { lateHours } = BALANCE.retro;
    expect([0, 1, lateHours - 1].map(after)).not.toContain('andon_unheard');
    expect([lateHours, lateHours + 1, null].map(after)).toEqual(Array(3).fill('andon_unheard'));
  });

  test('続けて遊んでいれば、前の期の最後の金曜に出た課題も、まだ出ていないものより後にする', () => {
    let hadOther = 0;
    for (const seed of SEEDS.slice(0, 60)) {
      const next = startNextTerm(playActions(seed, { 10: RETRO }, createFactory));
      const last = next.earlier.at(-1)!.ticks.flatMap((t) => t.events).find((e) => e.type === 'retro_held')!;
      const friday = untilFriday(next);
      const { concern } = talk(friday, MEMBERS);
      const forgot = talk({ ...friday, earlier: [] }, MEMBERS).concern;
      if (forgot !== last.note.concern || concern === forgot) continue;
      hadOther++;
    }
    expect(hadOther).toBeGreaterThan(5);
  });

  test('もう知っている困りごとの知らせでも、手を止めた回数に数える', () => {
    const after = (interrupted: MemberId[]) => {
      const state = quietFriday([CHAT, { type: 'place', tool: 'andon', spot: 'lab' }]);
      state.history = structuredClone(state.history);
      for (const day of [2, 3])
        state.history[day]!.ticks[4]!.events.push({
          type: 'chat_posted', blockId: 'sato-test', owner: 'sato', interrupted,
        });
      return talk(state, ['ito']).concern;
    };
    expect(after(['ito'])).toBe('noisy');
    expect(after(['tanaka'])).not.toBe('noisy');
  });

  test('札が古いかどうかは、最後に見たときの様子で考える', () => {
    // 自分の席の横にあれば、「前を通らない」とは言わない
    const state = quietFriday([board('itdesk')]);
    const look = (about: MemberId, day: number) => ({
      spot: 'itdesk' as const, about, blockId: null, updatedAt: { day, tick: 1 },
    });
    const after = (...looks: ReturnType<typeof look>[]) =>
      talk(state, ['ito'], { ...forEachMember(() => []), ito: looks }).concern;
    // このあとで本人たちが書き直していても、見たときに古ければ、古いと感じる
    for (const card of Object.values(state.tools.kanban[0]!.cards))
      if (card) card.updatedAt = { day: 5, tick: 6 };
    expect(after(look('sato', 2), look('suzuki', 3))).toBe('board_stale');
    expect(after(look('sato', 2), look('suzuki', 4))).not.toBe('board_stale');
    expect(after(look('sato', 2), look('suzuki', 3), look('suzuki', 5))).not.toBe('board_stale');
  });

  test('どこかの場で一度でも伝えた困りごとは、「言い出せなかった」に数えない', () => {
    const tells = (e: SimEvent) =>
      ['said_at_standup', 'said_at_evening', 'andon_rung', 'chat_posted'].includes(e.type) ||
      (e.type === 'card_updated' && e.status === 'stuck');
    let hidAfterwards = 0;
    for (const seed of SEEDS) {
      // チャットには書けても、夕会では「順調です」と言う人がいる
      const state = playDays(
        playDay(withLimit(createGame(seed), 2), [EVENING, CHAT]),
        FRIDAY - 1,
      );
      const told = new Set(
        eventsOf(state).flatMap((e) => (tells(e) && 'blockId' in e && e.blockId ? [e.blockId] : [])),
      );
      for (const { ticks } of state.history) {
        const events = ticks.flatMap((t) => t.events);
        const said = events.flatMap((e) => (e.type === 'said_at_evening' ? [e.owner] : []));
        for (const e of events) if (e.type === 'chat_posted' && !said.includes(e.owner)) hidAfterwards++;
      }
      for (const b of state.blocks) if (told.has(b.id)) expect(b.unsaid, b.id).toBe(false);
    }
    expect(hidAfterwards).toBeGreaterThan(50);
    for (const { after } of said('silent')) {
      const told = eventsOf(after).filter(tells).map((e) => ('blockId' in e ? e.blockId : null));
      expect(after.blocks.some((b) => b.noticed && !told.includes(b.id))).toBe(true);
    }
  });

  test('かんばんの前を通らないと言うのは、そこにあった日に歩いた分だけで考える。会で集まったことは数えない', () => {
    const after = (morning: MorningAction[], placedOn: number) => {
      const state = quietFriday([board('meeting'), ...morning]);
      state.tools.kanban[0]!.placedOn = placedOn;
      state.history = structuredClone(state.history);
      for (const t of state.history.at(-1)!.ticks) t.members.ito.passed = ['tea'];
      return talk(state, ['ito']).concern;
    };
    expect(after([], 1)).toBe('board_unseen');
    expect(after([], FRIDAY - 1)).toBe('board_unseen');
    expect(after([STANDUP], 1)).toBe('board_unseen');
    // 金曜の朝に置いたなら、木曜に通らなかったのは当たり前
    expect(after([], FRIDAY)).not.toBe('board_unseen');
  });

  test('かんばんを置いた日と動かした日を覚えている', () => {
    const placed = playDays(playDay(calmGame(), board('lab')), 2);
    expect(placed.tools.kanban[0]!.placedOn).toBe(1);
    const moved = playDay(placed, { type: 'move', tool: 'kanban', spot: 'tea' });
    expect(moved.tools.kanban[0]!.placedOn).toBe(4);
  });

  test('今ある場のほかに思いつかなくても、気になっていることは話す', () => {
    const state = quietFriday([board('line'), CHAT]);
    addOpenBlock(state, 'sato', 'tanaka', { noticed: true, unsaid: true });
    const note = talk(state, ['sato']);
    expect(note).toEqual({ concern: 'silent', about: null, wish: null });
    expect(retroWords(note)).toEqual({
      issue: '困っていても、なかなか言い出せませんでした',
      wish: { label: '導入したいツール', text: '今ある場のほかには、思いつきません' },
    });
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
