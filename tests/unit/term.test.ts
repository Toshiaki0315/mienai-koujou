// 同じ工場で続ける、次の2週間（SPEC.md 4.10、7.3、7.7、7.8）

import { describe, expect, test } from 'vitest';
import { checkMember, createFactory, createGame, playDay, startNextTerm } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import { everyoneSpot } from '../../src/sim/factory';
import { createRng } from '../../src/sim/rng';
import type { GameState, MorningAction, SpotId } from '../../src/sim/types';
import { NEXT_CHALLENGE } from '../../src/screen/briefing';
import { publicDay, publicMorning } from '../../src/screen/public-day';
import { termRecord } from '../../src/screen/weekly';
import { assignIssues } from '../../src/screen/words';
import { blankBoard, eventsOf, NONE, playActions, playDays, RETRO, SEEDS, STANDUP } from './helpers';
import { play, REPAIR_AND_ANSWER } from './plays';

const { quietTrust, unreadFreshness } = BALANCE.challenge;
const { trustAtLeast } = BALANCE.nextTerm;

/** 場を整えて、1期目を終えた工場 */
const TIDY = SEEDS.map((seed) => play(createFactory(seed), REPAIR_AND_ANSWER));
const NEXT = TIDY.map(startNextTerm);
/** どの場も使って、1期目を終えた工場 */
const FULL = playActions(3, {
  1: STANDUP,
  2: { type: 'place', tool: 'kanban', spot: 'tea' },
  3: { type: 'place', tool: 'andon', spot: 'line' },
  4: { type: 'place', tool: 'evening' },
  5: RETRO,
  6: { type: 'place', tool: 'chat' },
  7: { type: 'place', tool: 'progress' },
  10: RETRO,
});

const boardsIn = ({ tools }: GameState): SpotId[] => tools.kanban.map((b) => b.spot);
const andonsIn = ({ tools }: GameState): SpotId[] => tools.andon.map((a) => a.spot);

describe('次の期に引き継ぐもの', () => {
  test('10日間が終わるまでは、次の期に進めない', () => {
    expect(() => startNextTerm(createFactory(1))).toThrow('まだ終わっていません');
    expect(() => startNextTerm(playDays(createFactory(1), 9))).toThrow('まだ終わっていません');
    expect(startNextTerm(playDays(createFactory(1), 10))).toMatchObject({ term: 2, day: 1, seed: 1 });
  });

  test('場は、そのまま残る。課題のほかには、増えも減りもしない', () => {
    const next = startNextTerm(FULL);
    const { challenge } = next.factory;
    const added = (spots: SpotId[], isAdded: boolean) =>
      isAdded ? [...spots, ...SHARED_SPOTS.filter((s) => !spots.includes(s))] : spots;
    expect(boardsIn(next)).toEqual(added(['tea'], challenge === 'scattered'));
    expect(andonsIn(next)).toEqual(added(['line'], challenge === 'noisy'));
    expect(next.tools).toMatchObject({ standup: true, evening: true, progress: true, retro: false });
    // チャットに気づきにくくなっていれば、そのまま
    expect(next.tools.chat).toEqual(FULL.tools.chat);
    expect(next.tools.chat!.attention).toBeLessThan(BALANCE.chat.attentionStart);
  });

  test('仕事は新しくなる。札は貼り直し、前の期の困りごとは残らない', () => {
    NEXT.forEach((next, i) => {
      const done = TIDY[i]!;
      expect(next).toMatchObject({ history: [], helps: [], earlier: done.history.slice(5) });
      expect(next.blocks.every((b) => b.status === 'future' && !b.lamps.length)).toBe(true);
      for (const { cards, placedOn } of next.tools.kanban)
        expect([placedOn, ...Object.values(cards)]).toEqual([1, ...MEMBERS.map(() => null)]);
      // ボードを見る習慣は、札を貼り直しても続く
      const fresh = (s: GameState) => s.tools.kanban.map((b) => b.freshness);
      if (next.factory.challenge !== 'unread')
        expect(fresh(next).slice(0, done.tools.kanban.length)).toEqual(fresh(done));
      for (const m of MEMBERS)
        expect(next.members[m]).toMatchObject({ cardsDone: 0, progress: 0, debt: 0, knows: [] });
    });
    const work = (s: GameState) => JSON.stringify(MEMBERS.map((m) => s.members[m].cardHours));
    expect(NEXT.filter((next, i) => work(next) === work(TIDY[i]!))).toEqual([]);
    // カードの重さは、課題のある1期目と同じ
    const hours = NEXT.flatMap((s) => MEMBERS.flatMap((m) => s.members[m].cardHours));
    const first = TIDY.flatMap((s) => MEMBERS.flatMap((m) => s.members[m].cardHours));
    expect(new Set(hours)).toEqual(new Set(first));
  });

  test('信頼と人の通り道も引き継ぐ。下がりきった信頼だけ、少し戻る', () => {
    NEXT.forEach((next, i) => {
      const { challenge } = next.factory;
      for (const m of MEMBERS) {
        const before = TIDY[i]!.members[m];
        const kept = Math.max(before.trust, trustAtLeast);
        expect(next.members[m].trust).toBe(challenge === 'quiet' ? Math.min(kept, quietTrust) : kept);
        if (challenge !== 'unread') expect(next.members[m].habits).toEqual(before.habits);
      }
    });
    const tired = playDays(createGame(1), 10);
    expect(Math.max(...MEMBERS.map((m) => tired.members[m].trust))).toBeLessThan(trustAtLeast);
    const rested = startNextTerm(tired);
    expect(MEMBERS.map((m) => rested.members[m].trust)).toEqual(MEMBERS.map(() => trustAtLeast));
  });

  test('同じ終わり方なら、次の期も同じ。渡した状態は書き換えない', () => {
    const before = structuredClone(FULL);
    expect(startNextTerm(FULL)).toEqual(startNextTerm(FULL));
    expect(FULL).toEqual(before);
    const frozen = structuredClone(NEXT[0]!);
    playDay(NEXT[0]!, NONE);
    expect(NEXT[0]).toEqual(frozen);
  });
});

test('前の期の終わりに確かめられたことを、覚えている。2日のうちにまた確かめると、監視と受け取られる', () => {
  const { watchedTrust } = BALANCE.check;
  /** 前の期の day 日目に鈴木さんを確かめ、次の期の1日目に member を確かめたときの、信頼の変わり方 */
  const changeOf = (day: number, member: 'suzuki' | 'ito') => {
    let state = createGame(1);
    while (state.day <= BALANCE.days) {
      state = playDay(state, NONE);
      if (state.day === day + 1) state = checkMember(state, 'suzuki', 3).state;
    }
    const monday = playDay(startNextTerm(state), NONE);
    return checkMember(monday, member, 3).state.members[member].trust - monday.members[member].trust;
  };
  expect(changeOf(10, 'suzuki')).toBe(watchedTrust);
  expect(changeOf(9, 'suzuki')).toBe(watchedTrust);
  expect(changeOf(8, 'suzuki')).toBe(0);
  expect(changeOf(10, 'ito')).toBe(0);
});

describe('次の期の課題', () => {
  test('どの課題と出来事も、同じくらい起きる。1つに偏らない', () => {
    const third = NEXT.slice(0, 100).map((s) => startNextTerm(play(s, REPAIR_AND_ANSWER)));
    for (const starts of [NEXT, third]) {
      const { term } = starts[0]!;
      const shareOf = (name: string, of: (s: GameState) => string | undefined) =>
        expect(starts.filter((s) => of(s) === name).length / starts.length, `第${term}期の ${name}`);
      for (const name of ['unread', 'scattered', 'noisy', 'quiet']) {
        shareOf(name, (s) => s.factory.challenge).toBeGreaterThan(0.12);
        shareOf(name, (s) => s.factory.challenge).toBeLessThan(0.38);
      }
      for (const name of ['detour', 'trip', 'novelty']) {
        shareOf(name, (s) => s.factory.incident?.type).toBeGreaterThan(0.22);
        shareOf(name, (s) => s.factory.incident?.type).toBeLessThan(0.45);
      }
    }
  });

  test('どの課題も、そのとおりの様子で始まる。前の期と同じ課題は続かない', () => {
    const seen = new Set<string>();
    NEXT.forEach((next, i) => {
      const { factory, tools, members } = next;
      seen.add(factory.challenge);
      expect(factory.challenge).not.toBe(TIDY[i]!.factory.challenge);
      expect(factory).toMatchObject({ kanban: boardsIn(next), andon: andonsIn(next), standup: tools.standup });
      expect(factory.incident).not.toBeNull();
      const crowd = everyoneSpot(next);
      expect(MEMBERS.every((m) => members[m].habits.includes(crowd))).toBe(true);
      if (factory.challenge === 'scattered') expect(boardsIn(next)).toEqual(expect.arrayContaining([...SHARED_SPOTS]));
      if (factory.challenge === 'noisy') expect(andonsIn(next)).toEqual(expect.arrayContaining([...SHARED_SPOTS]));
      if (factory.challenge !== 'unread') return;
      expect(crowd).not.toBe(everyoneSpot(TIDY[i]!));
      expect(boardsIn(next)).not.toContain(crowd);
      expect(tools.kanban.every((b) => b.freshness === unreadFreshness)).toBe(true);
    });
    expect(seen).toEqual(new Set(['unread', 'scattered', 'noisy', 'quiet']));
  });

  test('場を1つも置かずに終えたら、出す場がないという課題が残る', () => {
    const bare = playDays(createGame(1), 10);
    expect(startNextTerm(bare).factory).toMatchObject({ challenge: 'empty', kanban: [], standup: false });
    // 進み具合表は、困りごとを伝える場ではない
    const onlyProgress = playActions(1, { 1: { type: 'place', tool: 'progress' } });
    expect(startNextTerm(onlyProgress).factory).toMatchObject({ challenge: 'empty', progress: true });
  });

  test('ほかに起こせる課題がなければ、同じ課題が続いても進める', () => {
    const state = structuredClone(FULL);
    state.factory.challenge = 'quiet';
    state.tools.kanban = SHARED_SPOTS.map((spot) => blankBoard(spot));
    state.tools.andon = SHARED_SPOTS.map((spot) => ({ spot }));
    expect(startNextTerm(state).factory.challenge).toBe('quiet');
  });
});

test('どんな終わり方をしても、何期でも続けられる', () => {
  const tools: MorningAction[] = [
    STANDUP,
    { type: 'remove', tool: 'standup' },
    { type: 'place', tool: 'evening' },
    { type: 'place', tool: 'chat' },
    { type: 'remove', tool: 'chat' },
    { type: 'place', tool: 'progress' },
    ...(['tea', 'meeting', 'line'] as const).flatMap((spot): MorningAction[] => [
      { type: 'place', tool: 'kanban', spot },
      { type: 'add', tool: 'kanban', spot },
      { type: 'add', tool: 'andon', spot },
      { type: 'remove', tool: 'kanban', from: spot },
      { type: 'remove', tool: 'andon', from: spot },
    ]),
  ];
  const rng = createRng(7);
  /** できない操作なら、見守る */
  const tryDay = (state: GameState) => {
    try {
      return playDay(state, tools[Math.floor(rng.next() * tools.length)]!);
    } catch {
      return playDay(state, NONE);
    }
  };
  for (const seed of SEEDS.slice(0, 8)) {
    let state = createFactory(seed);
    for (let term = 1; term <= 25; term++) {
      expect(state.term).toBe(term);
      while (state.day <= BALANCE.days) state = tryDay(state);
      // 期を重ねても、覚えておく記録は増えない
      expect([state.history.length, state.blocks.length]).toEqual([10, 18]);
      expect(termRecord(state)).toMatchObject({ term, challenge: state.factory.challenge });
      state = startNextTerm(state);
      expect(state.earlier.length).toBe(BALANCE.daysPerWeek);
    }
  }
});

describe('次の期の見せ方', () => {
  test('月曜の朝には、先週のニコニコカレンダーと、金曜のふりかえりが出ている', () => {
    const next = startNextTerm(FULL);
    const { moods, lastRetro, day, term } = publicMorning(next);
    expect([term, day, moods.week]).toEqual([2, 1, 2]);
    expect(moods.days).toEqual(FULL.history.slice(5).map((d) => ({ day: d.day, faces: d.moods })));
    const held = eventsOf(FULL).filter((e) => e.type === 'retro_held').at(-1)!;
    expect(lastRetro).toEqual({ day: 10, note: held.note });
    const tuesday = publicMorning(playDay(next, NONE));
    expect(tuesday.moods).toMatchObject({ week: 1, days: [{ day: 1 }] });
  });

  test('残っている場は、1日目の朝と昼に見えている。通り道がどこへ変わったかは、渡さない', () => {
    for (const next of [startNextTerm(FULL), ...NEXT.slice(0, 60)]) {
      const morning = publicMorning(next);
      const { evening, chat, progress } = next.tools;
      expect(morning.tools).toMatchObject({ kanban: boardsIn(next), andon: andonsIn(next), evening, progress });
      expect(morning.tools.chat).toBe(chat !== null);
      expect(morning.lamps).toEqual([]);
      expect(morning).toMatchObject({ incident: null, away: [] });
      expect(publicDay(playDay(next, NONE), 1).tools).toEqual(morning.tools);
    }
    const names = /入口|通路|給茶機/;
    expect(NEXT_CHALLENGE.unread.title + NEXT_CHALLENGE.unread.story).not.toMatch(names);
  });

  test('困りごとの内容は、前の期の続きから使い、同じ期の中では重ならない', () => {
    const textsIn = ({ blocks, term }: GameState) =>
      [...assignIssues(blocks, term).values()].map((x) => x.text);
    const repeats = NEXT.map((next, i) => {
      const texts = textsIn(next);
      expect(new Set(texts).size).toBe(texts.length);
      const before = textsIn(TIDY[i]!);
      return texts.filter((t) => before.includes(t)).length;
    });
    // 18件のうち、前の期と同じ内容になるのは、平均で3分の1より少ない
    expect(repeats.reduce((a, b) => a + b, 0) / repeats.length).toBeLessThan(6);
  });
});
