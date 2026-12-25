// 工場の課題と、2週目の出来事（SPEC.md 4.8、4.9、6章）

import { describe, expect, test } from 'vitest';
import { checkMember, createFactory, createGame, getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import { noticeHoursOf, PLAIN } from '../../src/sim/factory';
import type { Factory, GameState, Incident, MorningAction } from '../../src/sim/types';
import { addOpenBlock, calmGame, lastDay, NONE, playActions, playDays, SEEDS } from './helpers';

const FACTORIES = SEEDS.map(createFactory);
const withIncident = (state: GameState, incident: Incident): GameState => ({
  ...state,
  factory: { ...state.factory, incident },
});
const TRIP: Incident = { type: 'trip', member: 'tanaka', until: 7 };
const CHAT = { type: 'place', tool: 'chat' } as const;

describe('工場の課題', () => {
  test('番号が同じなら、課題も出来事も同じ。どれも、まんべんなく出てくる', () => {
    const count = (names: string[]) => names.map((n) => names.filter((m) => m === n).length);
    expect(SEEDS.map((s) => createFactory(s).factory)).toEqual(FACTORIES.map((f) => f.factory));
    const challenges = FACTORIES.map((f) => f.factory.challenge);
    const incidents = FACTORIES.map((f) => f.factory.incident!.type);
    expect(new Set(challenges).size).toBe(5);
    expect(new Set(incidents).size).toBe(3);
    expect(Math.min(...count(challenges))).toBeGreaterThan(SEEDS.length / 10);
    expect(Math.min(...count(incidents))).toBeGreaterThan(SEEDS.length / 6);
  });

  test('はじめに置いてある場は、課題に合っている', () => {
    for (const { factory, tools, members } of FACTORIES) {
      const boards = tools.kanban.map((b) => b.spot);
      const andons = tools.andon.map((a) => a.spot);
      const trust = MEMBERS.map((m) => members[m].trust);
      const { quietTrust, unreadFreshness } = BALANCE.challenge;
      expect(boards.length).toBe({ empty: 0, unread: 1, scattered: 3, noisy: 0, quiet: 0 }[factory.challenge]);
      // 鳴りすぎている工場では、どれも工場じゅうに聞こえる
      expect(andons).toEqual(factory.challenge === 'noisy' ? SHARED_SPOTS : []);
      expect(tools.standup).toBe(factory.challenge === 'quiet');
      expect(new Set(trust)).toEqual(new Set([factory.challenge === 'quiet' ? quietTrust : 55]));
      if (factory.challenge === 'scattered') expect(new Set(boards)).toEqual(new Set(SHARED_SPOTS));
      if (factory.challenge !== 'unread') continue;
      expect(boards).toEqual(['meeting']);
      expect(tools.kanban[0]!.freshness).toBe(unreadFreshness);
    }
  });

  test('仕事は1枚につき1時間ずつ軽い。人の通り道と困りごとの相手は、事情のない工場と同じ', () => {
    for (const real of FACTORIES) {
      const plain = createGame(real.seed);
      expect(plain.factory).toEqual(PLAIN);
      for (const m of MEMBERS) {
        expect(real.members[m].cardHours).toEqual(
          plain.members[m].cardHours.map((h) => h - BALANCE.challenge.lighterHours),
        );
        expect(real.members[m].habits).toEqual(plain.members[m].habits);
      }
      expect(real.blocks.map((b) => [b.owner, b.needs])).toEqual(
        plain.blocks.map((b) => [b.owner, b.needs]),
      );
    }
  });
});

describe('2週目の出来事', () => {
  test('6日目になるまでは、出来事があってもなくても、同じ結果になる', () => {
    for (const real of FACTORIES.slice(0, 40)) {
      const calm: Factory = { ...real.factory, incident: null };
      const without = playDays(createGame(real.seed, calm), BALANCE.daysPerWeek);
      expect(playDays(real, BALANCE.daysPerWeek).history).toEqual(without.history);
    }
  });

  test('人の通り道が変わると、もとの場所をふだん通る人はいなくなり、全員が別の1か所を通る', () => {
    const changed = FACTORIES.filter((f) => f.factory.incident!.type === 'detour');
    for (const state of changed.slice(0, 20)) {
      const { from, to } = state.factory.incident as Extract<Incident, { type: 'detour' }>;
      for (const m of MEMBERS) expect(state.members[m].habits).toContain(from);
      const later = playDays(state, 6);
      for (const m of MEMBERS) {
        expect(later.members[m].habits).not.toContain(from);
        expect(later.members[m].habits.filter((s) => s === to)).toEqual([to]);
      }
    }
  });

  test('出張中の人は、どこも通らず、顔も貼らず、席も立たない。水曜には戻っている', () => {
    const { history } = playActions(3, { 1: { type: 'place', tool: 'standup' } }, (seed) =>
      withIncident(createGame(seed), TRIP),
    );
    for (const log of history) {
      const isAway = log.day === 6 || log.day === 7;
      expect(log.moods.tanaka === null).toBe(isAway);
      if (!isAway) continue;
      for (const { members } of log.ticks) {
        expect(members.tanaka.passed).toEqual([]);
        expect(members.tanaka.stoodUp).toBe(false);
      }
    }
    expect(history[7]!.ticks.some((t) => t.members.tanaka.passed.length > 0)).toBe(true);
  });

  test('出張中の人は、近くで確かめられない', () => {
    const state = playDays(withIncident(calmGame(), TRIP), 6);
    expect(() => checkMember(state, 'tanaka', 3)).toThrow('出張中');
    expect(checkMember(state, 'sato', 3).report.member).toBe('sato');
  });

  test('離れている人どうしは、チャットがあるときだけ助け合える', () => {
    /** 6日目の朝、佐藤さんが止まっていて、田中さんはもう知っている */
    const helped = (hasChat: boolean) => {
      const state = playDays(withIncident(calmGame(), TRIP), 5);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      state.members.tanaka.knows.push('sato-test');
      const { ticks } = lastDay(playDay(state, hasChat ? CHAT : NONE));
      return ticks.some((t) => t.events.some((e) => e.type === 'help_started'));
    };
    expect(helped(false)).toBe(false);
    expect(helped(true)).toBe(true);
  });

  test('前の日からの助け合いは、出張でいったん止まる。チャットか、戻った日に、始めから2時間かけて解く', () => {
    /** 5日目の17時台に始まった助け合いを抱えて、6日目を迎える */
    const carried = () => {
      const state = playDays(withIncident(calmGame(), TRIP), 5);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      state.members.tanaka.knows.push('sato-test');
      state.helps.push({ blockId: 'sato-test', owner: 'sato', helper: 'tanaka', hoursLeft: 1 });
      return state;
    };
    const told = (state: GameState) =>
      state.history.slice(5).flatMap(({ day, ticks }) =>
        ticks.flatMap(({ events }, tick) =>
          events.filter((e) => /^help_|^solved/.test(e.type)).map((e) => [e.type, day, tick]),
        ),
      );
    expect(told(playDays(carried(), 3))).toEqual([
      ['help_cut_off', 6, 0],
      ['help_started', 8, 0],
      ['solved', 8, 1],
    ]);
    expect(told(playDays(carried(), 3, CHAT))).toEqual([['solved', 6, 0]]);
    // 途切れたあとは、2人とも自分の仕事に戻る
    const { members } = lastDay(playDay(carried(), NONE)).ticks[0]!;
    expect(members.sato.activity).toBe('stuck');
    expect(members.tanaka.activity).not.toBe('help');
  });

  test('出張中にチャットをやめても、離れた助け合いは続かない', () => {
    const state = playDays(withIncident(calmGame(), TRIP), 6, CHAT);
    addOpenBlock(state, 'tanaka', 'sato', { noticed: true });
    state.helps.push({ blockId: 'tanaka-test', owner: 'tanaka', helper: 'sato', hoursLeft: 1 });
    const events = (action: MorningAction) =>
      lastDay(playDay(state, action)).ticks[0]!.events.map((e) => e.type);
    expect(events({ type: 'remove', tool: 'chat' })).toEqual(['help_cut_off']);
    expect(events(NONE)).toContain('solved');
  });

  test('新しい品種が加わると、自分の詰まりに気づくのが遅くなる', () => {
    const state = withIncident(calmGame(), { type: 'novelty' });
    for (const m of MEMBERS) {
      const before = noticeHoursOf({ ...state, day: 5 }, m);
      expect(before).toBe(BALANCE.noticeHours[m]);
      expect(noticeHoursOf({ ...state, day: 6 }, m)).toBe(before + BALANCE.incident.noveltyHours);
    }
  });

  test('出来事がある工場では、2週目に2日まで手を加えても S になる', () => {
    const rank = (operated: number[], incident: Incident | null) => {
      const state = playDays(calmGame(), BALANCE.days);
      for (const m of MEMBERS) state.members[m].cardsDone = BALANCE.cardsPerMember;
      for (const log of state.history)
        if (operated.includes(log.day)) log.actions = [CHAT];
      return getResult({ ...state, factory: { ...state.factory, incident } }).rank;
    };
    expect(rank([1, 2], null)).toBe('S');
    expect(rank([1, 6], null)).not.toBe('S');
    expect(rank([1, 6, 8], TRIP)).toBe('S');
    expect(rank([6, 7, 8], TRIP)).not.toBe('S');
  });
});
