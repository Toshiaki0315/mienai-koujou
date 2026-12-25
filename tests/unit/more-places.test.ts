// 場を増やしたときの規則（SPEC.md 4.5）。複数のボードとあんどん、夕会、チャット、進み具合表

import { describe, expect, test } from 'vitest';
import { createGame, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import { overloadOf } from '../../src/sim/hidden';
import type { GameState, MorningAction, SpotId } from '../../src/sim/types';
import {
  addOpenBlock,
  blankBoard,
  calmGame,
  CROWDED,
  eventsOf,
  lastDay,
  NONE,
  playActions,
  playDays,
  SEEDS,
  STANDUP,
} from './helpers';

const board = (spot: SpotId): MorningAction => ({ type: 'place', tool: 'kanban', spot });
const EVENING: MorningAction = { type: 'place', tool: 'evening' };
const CHAT: MorningAction = { type: 'place', tool: 'chat' };
const PROGRESS: MorningAction = { type: 'place', tool: 'progress' };

const countOf = (state: GameState, type: string) =>
  eventsOf(state).filter((e) => e.type === type).length;

describe('2つめからの場', () => {
  const two = () =>
    playDay(playDay(calmGame(), board('tea')), { type: 'add', tool: 'kanban', spot: 'entrance' });

  test('もう1つ置くのは、同じ種類の場があるときだけ。同じ場所には置けない', () => {
    expect(() => playDay(calmGame(), { type: 'add', tool: 'kanban', spot: 'tea' })).toThrow('まだ置いていません');
    expect(() => playDay(two(), { type: 'add', tool: 'kanban', spot: 'tea' })).toThrow('同じ場所には置けません');
    expect(() => playDay(two(), { type: 'move', tool: 'kanban', from: 'tea', spot: 'entrance' })).toThrow(
      '同じ場所には置けません',
    );
    // かんばんとあんどんは、同じ場所に置ける
    expect(() => playDay(two(), { type: 'place', tool: 'andon', spot: 'tea' })).not.toThrow();
  });

  test('2つ以上あるときは、どれを動かすか外すかを示さなければならない', () => {
    expect(() => playDay(two(), { type: 'remove', tool: 'kanban' })).toThrow('2つ以上ある');
    expect(() => playDay(two(), { type: 'move', tool: 'kanban', spot: 'line' })).toThrow('2つ以上ある');
    expect(() => playDay(two(), { type: 'remove', tool: 'kanban', from: 'line' })).toThrow('そこにはありません');
    const left = playDay(two(), { type: 'remove', tool: 'kanban', from: 'tea' });
    expect(left.tools.kanban.map((b) => b.spot)).toEqual(['entrance']);
  });

  test('会を開くのは1枚目の前だけ。2枚目は、朝会があっても見る習慣が薄れていく', () => {
    let state = playDay(two(), STANDUP);
    const [first, second] = state.tools.kanban.map((b) => b.freshness);
    state = playDay(state, NONE);
    expect(state.tools.kanban[0]!.freshness).toBeGreaterThan(first!);
    expect(state.tools.kanban[1]!.freshness).toBeCloseTo(second! - 0.1);
    // 1枚目を外すと、残ったボードの前で開くようになる
    state = playDay(state, { type: 'remove', tool: 'kanban', from: 'tea' });
    const before = state.tools.kanban[0]!.freshness;
    expect(playDay(state, NONE).tools.kanban[0]!.freshness).toBeGreaterThan(before);
  });

  test('更新の手間は、枚数ぶんかかる', () => {
    expect(lastDay(two()).overhead.kanban).toBeCloseTo(0.25 * 6 * 2);
  });
});

describe('ボードの食い違い（混乱）', () => {
  /** 田中さんが毎回2枚とも前を通り、佐藤さんの札は1枚目が「順調」、2枚目だけ「止まり」 */
  function mismatch(seed: number): GameState {
    const state = calmGame(seed, 100);
    for (const m of MEMBERS) state.members[m].habits = [];
    state.members.tanaka.habits = ['entrance', 'tea'];
    const block = addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
    state.tools.kanban = [blankBoard('entrance', 0.95), blankBoard('tea', 0.95)];
    const card = { cardsDone: 0, updatedAt: { day: 0, tick: 7 } };
    state.tools.kanban[0]!.cards.sato = { ...card, status: 'ok', blockId: null };
    state.tools.kanban[1]!.cards.sato = { ...card, status: 'stuck', blockId: block.id };
    return state;
  }

  test('同じ日に違う札を見た人は迷い、確かめる手間がかかる。1日に1組1回まで', () => {
    let puzzled = 0;
    for (const seed of SEEDS) {
      const day = playDay(mismatch(seed), NONE);
      const pairs = eventsOf(day).flatMap((e) =>
        e.type === 'puzzled' ? [`${e.member}-${e.about}`] : [],
      );
      expect(new Set(pairs).size).toBe(pairs.length);
      expect(lastDay(day).overhead.confusion).toBeCloseTo(pairs.length * BALANCE.confusion.hours);
      if (pairs.includes('tanaka-sato')) puzzled++;
    }
    expect(puzzled).toBeGreaterThan(120);
  });

  test('迷った人は、赤い札を信じきれないことがある。そのあいだは、食い違いが理由になる', () => {
    const results = SEEDS.map((seed) => playDay(mismatch(seed), NONE));
    const hours = results.flatMap((s) => lastDay(s).ticks.flatMap((t) => t.hidden));
    expect(hours.filter((h) => h.overload === 'confused').length).toBeGreaterThan(50);
    expect(results.filter((s) => countOf(s, 'help_started')).length).toBeGreaterThan(50);
  });

  test('札が1枚だけなら、迷うことはない', () => {
    for (const seed of SEEDS)
      expect(countOf(playActions(seed, { 1: STANDUP, 2: board('tea') }), 'puzzled')).toBe(0);
  });

  test('解けたあとに直す札は1枚だけ。ほかのボードには古い札が残る', () => {
    const state = calmGame(1, 100);
    for (const m of MEMBERS) state.members[m].habits = [];
    const block = addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
    state.members.tanaka.knows.push(block.id);
    // 誰も前に来ない場所に置き、書き換えが起きないようにする
    state.tools.kanban = [blankBoard('meeting', 0), blankBoard('corridor', 0)];
    for (const b of state.tools.kanban)
      b.cards.sato = { status: 'stuck', cardsDone: 0, blockId: block.id, updatedAt: { day: 0, tick: 1 } };
    const after = playDay(state, NONE);
    expect(after.blocks[0]!.solvedBy).toBe('help');
    expect(after.tools.kanban.map((b) => b.cards.sato!.status)).toEqual(['ok', 'stuck']);
  });
});

describe('片方のボードにだけ書いてあるとき（抜け）', () => {
  /** 佐藤さんの困りごとは、2枚目の給茶機のボードにだけ書いてある。habits は、佐藤さんと田中さんが通る場所 */
  function onlySecond(seed: number, habits: Record<'sato' | 'tanaka', SpotId[]>): GameState {
    const state = calmGame(seed, 100);
    for (const m of MEMBERS) state.members[m].habits = [];
    Object.assign(state.members.sato, { habits: habits.sato });
    Object.assign(state.members.tanaka, { habits: habits.tanaka });
    const block = addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
    state.tools.kanban = [blankBoard('entrance', 0.95), blankBoard('tea', 0.95)];
    const card = { cardsDone: 0, updatedAt: { day: 0, tick: 7 } };
    state.tools.kanban[0]!.cards.sato = { ...card, status: 'ok', blockId: null };
    state.tools.kanban[1]!.cards.sato = { ...card, status: 'stuck', blockId: block.id };
    return state;
  }
  const isRed = (state: GameState, index: number) =>
    state.tools.kanban[index]!.cards.sato!.blockId === 'sato-test';

  test('別のボードに書いた人は、前を通っても、ここには書かずに済ませることが多い', () => {
    const passed = SEEDS.map((seed) => playDay(onlySecond(seed, { sato: ['entrance'], tanaka: [] }), NONE));
    const copied = passed.filter((s) => isRed(s, 0)).length;
    expect(copied).toBeGreaterThan(20);
    expect(copied).toBeLessThan(100);
  });

  test('朝会は1枚目の前で開くので、別のボードにだけ書いた困りごとは話に出にくい。札も古いまま残る', () => {
    let left = 0;
    for (const seed of SEEDS) {
      const state = playDay(onlySecond(seed, { sato: [], tanaka: [] }), STANDUP);
      const { events } = lastDay(state).ticks[0]!;
      const isLeft = events.some((e) => e.type === 'said_elsewhere' && e.owner === 'sato');
      expect(events.some((e) => e.type === 'said_at_standup')).toBe(!isLeft);
      if (!isLeft) continue;
      left++;
      expect(events.some((e) => e.type === 'card_updated' && e.member === 'sato')).toBe(false);
      expect(lastDay(state).ticks[0]!.hidden[0]).toMatchObject({ overload: 'elsewhere', onBoard: true });
      // 言い出せなかったのではないので、伏せたことにはしない
      expect(state.blocks[0]!.unsaid).toBe(false);
    }
    expect(left).toBeGreaterThan(150);
    expect(left).toBeLessThan(200);
  });

  test('解ける人が見たのが別のボードなら、それが理由になる', () => {
    const hours = SEEDS.flatMap((seed) =>
      lastDay(playDay(onlySecond(seed, { sato: [], tanaka: ['entrance'] }), NONE)).ticks.flatMap((t) => t.hidden),
    );
    expect(hours.filter((h) => h.overload === 'elsewhere').length).toBeGreaterThan(hours.length / 2);
  });

  test('ボードが1枚だけなら、抜け落ちない', () => {
    for (const seed of SEEDS) {
      const state = playActions(seed, { 1: STANDUP, 2: board('tea') });
      expect(countOf(state, 'said_elsewhere')).toBe(0);
      const hidden = state.history.flatMap((d) => d.ticks.flatMap((t) => t.hidden));
      expect(hidden.some((h) => h.overload)).toBe(false);
    }
  });

  test('1枚にまとめると、別のボードにだけ書いてあったことは忘れる', () => {
    const state = onlySecond(1, { sato: [], tanaka: [] });
    state.blocks[0]!.overload = 'elsewhere';
    const one = playDay(state, { type: 'remove', tool: 'kanban', from: 'entrance' });
    expect(lastDay(one).ticks[0]!.hidden[0]).toMatchObject({ overload: null, onBoard: true });
  });
});

describe('知らせが多すぎるとき（無視）', () => {
  /** 佐藤さんが、通りがかりに、全員に聞こえるあんどんを鳴らせる工場 */
  const ring = (seed: number, more: SpotId[], chat = false) => {
    const state = calmGame(seed, 100);
    addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
    state.members.sato.habits = [...SHARED_SPOTS];
    state.tools.andon = ['tea' as const, ...more].map((spot) => ({ spot }));
    if (chat) state.tools.chat = { attention: BALANCE.chat.attentionStart };
    return state;
  };
  const rungDays = (more: SpotId[], chat = false) =>
    SEEDS.map((seed) => playDay(ring(seed, more, chat), NONE)).filter((s) => countOf(s, 'andon_rung'));
  const helpedRate = (states: GameState[]) =>
    states.filter((s) => countOf(s, 'help_started')).length / states.length;

  test('あんどんが1つだけなら、鳴れば必ず気づく。増えるほど気づかれない', () => {
    const rates = [rungDays([]), rungDays(['corridor']), rungDays(['corridor', 'entrance'])].map(helpedRate);
    expect(rates[0]).toBe(1);
    expect(rates[1]).toBeLessThan(0.85);
    expect(rates[2]).toBeLessThan(rates[1]!);
  });

  test('気に留めなかった人は手を止めない。その詰まりは、埋もれたことが理由になる', () => {
    let ignored = 0;
    for (const state of rungDays(['corridor', 'entrance'])) {
      if (countOf(state, 'help_started')) continue;
      ignored++;
      // 鳴らした人のほかの5人のうち、少なくとも1人は気に留めていない
      expect(lastDay(state).overhead.andon).toBeLessThanOrEqual(0.25 * 4);
      expect(lastDay(state).ticks.at(-1)!.hidden[0]).toMatchObject({ overload: 'ignored' });
    }
    expect(ignored).toBeGreaterThan(20);
  });

  test('誰かが気に留めなかったときだけ、次の日にもう一度鳴らせる', () => {
    let again = 0;
    for (const state of rungDays(['corridor', 'entrance'])) {
      if (countOf(state, 'help_started')) continue;
      if (countOf(playDay(state, NONE), 'andon_rung') > 1) again++;
    }
    expect(again).toBeGreaterThan(5);
  });

  test('解ける人がもう知っていれば、顔を上げなくても、埋もれたことにはならない', () => {
    let missed = 0;
    for (const seed of SEEDS) {
      const state = ring(seed, ['corridor', 'entrance'], true);
      // 田中さんは、知ってはいるが、別の人を助けている最中で動けない
      state.members.tanaka.knows.push('sato-test');
      addOpenBlock(state, 'watanabe', 'tanaka', { noticed: true });
      state.helps.push({ blockId: 'watanabe-test', owner: 'watanabe', helper: 'tanaka', hoursLeft: 4 });
      const events = eventsOf(playDay(state, NONE));
      const after = playDay(state, NONE).blocks.find((b) => b.id === 'sato-test')!;
      for (const e of events)
        if (e.type === 'andon_rung' && !e.interrupted.includes('tanaka')) missed++;
      expect(after.overload).toBeNull();
    }
    expect(missed).toBeGreaterThan(20);
  });

  test('知らせの場をなくすと、埋もれたことは忘れる', () => {
    const state = calmGame();
    const block = addOpenBlock(state, 'sato', 'tanaka', { noticed: true, overload: 'ignored' });
    state.tools.chat = { attention: 0.5 };
    expect(overloadOf(state.tools, block)).toBe('ignored');
    expect(playDay(state, { type: 'remove', tool: 'chat' }).blocks[0]!.overload).toBeNull();
  });
});

describe('夕会', () => {
  test('16時台に開き、長さの決まり方は朝会と同じ', () => {
    const day = lastDay(playDay(calmGame(), EVENING));
    expect(day.overhead).toMatchObject({ evening: 0.25 * 6, standup: 0 });
    const saidAt = SEEDS.flatMap((seed) => {
      const state = calmGame(seed, 100);
      addOpenBlock(state, 'suzuki', 'sato');
      return lastDay(playDay(state, EVENING)).ticks.flatMap((t, tick) =>
        t.events.some((e) => e.type === 'said_at_evening') ? [tick] : [],
      );
    });
    expect(saidAt.length).toBeGreaterThan(80);
    expect(new Set(saidAt)).toEqual(new Set([BALANCE.evening.tick]));
  });

  test('朝会で「順調です」と言った人は、その日の夕会でも言い出せない', () => {
    let quiet = 0;
    for (const seed of SEEDS) {
      const state = calmGame(seed, 0);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      state.tools.standup = true;
      const events = eventsOf(playDay(state, EVENING));
      if (events.some((e) => e.type === 'said_at_standup')) continue;
      quiet++;
      expect(events.some((e) => e.type === 'said_at_evening')).toBe(false);
    }
    expect(quiet).toBeGreaterThan(100);
  });
});

describe('チャット', () => {
  test('どこにいても書けるが、日がたつほど読まれなくなり、下限で止まる', () => {
    let state = playDay(calmGame(), CHAT);
    expect(state.tools.chat!.attention).toBeCloseTo(0.8);
    state = playDays(state, 8);
    expect(state.tools.chat!.attention).toBeCloseTo(BALANCE.chat.attentionMin);
    expect(lastDay(state).overhead.chat).toBeCloseTo(0.25 * 6);
  });

  test('あんどんを鳴らせなかった人も、同じ日にチャットなら書ける', () => {
    let instead = 0;
    for (const seed of SEEDS) {
      const state = calmGame(seed);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      // 自分の席の横にあるので、9時台に必ず、鳴らすかどうかを迷う
      state.tools.andon = [{ spot: 'line' }];
      state.tools.chat = { attention: BALANCE.chat.attentionStart };
      const day = playDay(state, NONE);
      if (!countOf(day, 'andon_rung') && countOf(day, 'chat_posted')) instead++;
    }
    expect(instead).toBeGreaterThan(20);
  });

  test('1件につき1日1回まで。その日に会で話したことは書かない', () => {
    for (const seed of SEEDS) {
      const state = playActions(seed, { 1: CHAT, 2: STANDUP });
      for (const { ticks } of state.history) {
        const events = ticks.flatMap((t) => t.events);
        const ids = events.flatMap((e) =>
          e.type === 'chat_posted' || e.type === 'said_at_standup' ? [e.blockId] : [],
        );
        expect(new Set(ids).size).toBe(ids.length);
      }
    }
  });
});

describe('進み具合表', () => {
  test('止まったことに、その場で気づく', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const state = playActions(seed, { 1: PROGRESS, 2: STANDUP });
      const causes = state.history.flatMap((d) => d.ticks.flatMap((t) => t.hidden));
      expect(causes.some((h) => h.cause === 'unnoticed')).toBe(false);
    }
  });

  test('人に伝える場ではないので、これだけでは誰も助けに行かない', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const state = playActions(seed, { 1: PROGRESS });
      expect(countOf(state, 'help_started')).toBe(0);
      const hidden = state.history.flatMap((d) => d.ticks.flatMap((t) => t.hidden));
      expect(hidden.every((h) => h.cause === 'no_place' && h.overload === null)).toBe(true);
    }
  });

  test('夕方に止まったままの人は、信頼が下がる', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka');
    const { members } = playDay(state, PROGRESS);
    // 8時間止まっていた分の3に、遅れが残った分が重なる
    expect(members.sato.trust).toBe(55 - 3 + BALANCE.progress.behindTrust);
    expect(members.tanaka.trust).toBe(55);
  });
});

describe('二重に書く手間', () => {
  const duplicate = (...actions: MorningAction[]) =>
    lastDay(actions.reduce(playDay, calmGame())).overhead.duplicate;
  const andon: MorningAction = { type: 'place', tool: 'andon', spot: 'tea' };

  test('伝える場の種類が3つになった日からかかり、4つでさらに増える', () => {
    expect(duplicate(STANDUP, board('tea'))).toBe(0);
    expect(duplicate(STANDUP, board('tea'), andon)).toBeCloseTo(0.5 * 6);
    expect(duplicate(STANDUP, board('tea'), andon, CHAT)).toBeCloseTo(0.75 * 6);
  });

  test('朝会と夕会は合わせて1種類。同じ種類を増やしても、進み具合表を足しても数えない', () => {
    const more: MorningAction = { type: 'add', tool: 'kanban', spot: 'line' };
    expect(duplicate(STANDUP, board('tea'), EVENING, more, PROGRESS)).toBe(0);
  });
});

describe('核のルールは、場を増やしても変わらない', () => {
  const GAMES = Object.values(CROWDED).flatMap((actions) =>
    SEEDS.slice(0, 60).map((seed) => playActions(seed, actions)),
  );

  test('助けに行くのは、どれかの場で伝わったあとだけ。解ける人が知っている詰まりに限る', () => {
    let helps = 0;
    for (const state of GAMES) {
      const told = new Set<string>();
      for (const e of eventsOf(state)) {
        const isTold = ['said_at_standup', 'said_at_evening', 'andon_rung', 'chat_posted'].includes(e.type);
        if ((isTold || e.type === 'card_updated') && 'blockId' in e && e.blockId) told.add(e.blockId);
        if (e.type !== 'help_started') continue;
        helps++;
        expect(told.has(e.blockId)).toBe(true);
        expect(state.members[e.helper].knows).toContain(e.blockId);
      }
    }
    expect(helps).toBeGreaterThan(400);
  });

  test('同じ番号と同じ操作なら同じ結果になり、渡した state は書き換えない', () => {
    for (const actions of Object.values(CROWDED)) {
      expect(playActions(7, actions)).toEqual(playActions(7, actions));
      let state = createGame(7);
      while (state.day <= BALANCE.days) {
        const before = structuredClone(state);
        const next = playDay(state, actions[state.day] ?? NONE);
        expect(state).toEqual(before);
        state = next;
      }
    }
  });
});
