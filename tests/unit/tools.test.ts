import { describe, expect, test } from 'vitest';
import { playDay } from '../../src/sim';
import { BALANCE, MEMBERS, OWN_SPOT, SHARED_SPOTS } from '../../src/sim/balance';
import type { GameState, MemberId, MorningAction, SpotId, TickLog } from '../../src/sim/types';
import {
  addOpenBlock,
  blankBoard,
  calmGame,
  eventsOf,
  lastDay,
  NONE,
  playActions,
  playDays,
  SEEDS,
  STANDUP,
} from './helpers';

const everyoneAt = (state: GameState) =>
  SHARED_SPOTS.find((spot) => MEMBERS.every((m) => state.members[m].habits.includes(spot)))!;

function withKanban(state: GameState, spot: SpotId): GameState {
  state.tools.kanban = [blankBoard(spot)];
  return state;
}

describe('朝会の長さ', () => {
  const OWNERS: [MemberId, MemberId][] = [
    ['sato', 'tanaka'],
    ['tanaka', 'suzuki'],
    ['suzuki', 'sato'],
  ];

  test.each([
    [0, 0.25],
    [1, 0.5],
    [2, 0.75],
    [3, 0.75],
  ])('話に出た詰まりが %i 件なら、1人 %f 時間', (issues, hours) => {
    // 信頼が高くボードがあれば、詰まりは必ず話に出る
    const state = calmGame(1, 100);
    withKanban(state, everyoneAt(state));
    for (const [owner, needs] of OWNERS.slice(0, issues)) addOpenBlock(state, owner, needs);
    const day = lastDay(playDay(state, STANDUP));
    expect(day.ticks[0]!.events.filter((e) => e.type === 'said_at_standup')).toHaveLength(issues);
    expect(day.overhead.standup).toBeCloseTo(hours * 6);
    expect(day.overhead.gather).toBe(0);
  });

  test('ボードが遠い人は、集まるためにさらに0.25時間を失う', () => {
    const gather = (spot: SpotId) =>
      lastDay(playDay(withKanban(calmGame(), spot), STANDUP)).overhead.gather;
    expect(gather('meeting')).toBeCloseTo(0.25 * 6);
    expect(gather('line')).toBeCloseTo(0.25 * 4);
  });

  test('ボードがなければ、会議室に集まる。全員が遠くから来る', () => {
    const day = lastDay(playDay(calmGame(), STANDUP));
    expect(day.overhead.gather).toBeCloseTo(0.25 * 6);
  });

  test('朝会では、まだ気づいていない詰まりにも気づく', () => {
    const state = calmGame(1, 100);
    withKanban(state, everyoneAt(state));
    addOpenBlock(state, 'suzuki', 'sato');
    const { hidden, events } = lastDay(playDay(state, STANDUP)).ticks[0]!;
    expect(hidden).toEqual([]);
    expect(events).toContainEqual({
      type: 'help_started',
      blockId: 'suzuki-test',
      owner: 'suzuki',
      helper: 'sato',
      // 朝会で気づいたばかりなので、助けに行く人にも、今からと伝わる
      troubledSince: { day: 1, tick: 0 },
    });
  });
});

describe('会議室で開く会', () => {
  /** 佐藤さんが、朝会で困りごとを話した日の数 */
  const told = (spot: SpotId | null, trust: number, tool: 'standup' | 'evening' = 'standup') =>
    SEEDS.filter((seed) => {
      const state = calmGame(seed, trust);
      if (spot) withKanban(state, spot);
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      // 札に書かれる前に、会を開く
      if (tool === 'evening') for (const b of state.tools.kanban) b.freshness = 0;
      const type = tool === 'standup' ? 'said_at_standup' : 'said_at_evening';
      return eventsOf(playDay(state, { type: 'place', tool })).some((e) => e.type === type);
    }).length;

  test('かんばんが会議室にあると、言い出しにくい人も話しやすい。夕会でも同じ', () => {
    expect(told('meeting', 0)).toBeGreaterThan(told('corridor', 0) + 80);
    expect(told('meeting', 0, 'evening')).toBeGreaterThan(told('corridor', 0, 'evening') + 60);
    expect(told('meeting', 55)).toBeGreaterThan(told('corridor', 55));
  });

  test('かんばんがなければ、声に出すことになるので、口に出しやすさはそのまま効く', () => {
    expect(told(null, 100)).toBeGreaterThan(70);
    expect(told(null, 100)).toBeLessThan(130);
  });

  test('会議室のボードは、朝会のほかには見られない。昼に起きた困りごとは、翌朝まで伝わりにくい', () => {
    const helpedToday = (spot: SpotId) =>
      SEEDS.filter((seed) => {
        const state = withKanban(calmGame(seed, 100), spot);
        for (const m of MEMBERS) state.members[m].habits = ['corridor'];
        addOpenBlock(state, 'sato', 'tanaka', { status: 'future', startedAt: null, at: 1 });
        state.members.sato.progress = 0;
        return eventsOf(playDay(state, STANDUP)).some((e) => e.type === 'help_started');
      }).length;
    expect(helpedToday('corridor')).toBeGreaterThan(180);
    expect(helpedToday('meeting')).toBeLessThan(40);
  });
});

describe('「順調」とした日', () => {
  test('気づいている詰まりを伏せて「順調です」と言った人は、その日はボードにも書かない', () => {
    let quiet = 0;
    for (const seed of SEEDS) {
      const state = withKanban(calmGame(seed, 0), 'line');
      addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
      const events = eventsOf(playDay(state, STANDUP));
      if (events.some((e) => e.type === 'said_at_standup')) continue;
      quiet++;
      const written = events.filter((e) => e.type === 'card_updated' && e.member === 'sato');
      expect(written.length).toBeGreaterThan(0);
      expect(written.every((e) => e.type === 'card_updated' && e.status === 'ok')).toBe(true);
    }
    expect(quiet).toBeGreaterThan(100);
  });

  test('詰まりがなくて「順調です」と言った人は、あとから起きた詰まりを同じ日に書ける', () => {
    const wrote = SEEDS.filter((seed) => {
      const state = withKanban(calmGame(seed, 100), 'line');
      addOpenBlock(state, 'sato', 'tanaka', { status: 'future', startedAt: null, at: 1 });
      state.members.sato.progress = 0;
      return eventsOf(playDay(state, STANDUP)).some(
        (e) => e.type === 'card_updated' && e.blockId === 'sato-test',
      );
    });
    expect(wrote.length).toBeGreaterThan(150);
  });
});

describe('あんどん', () => {
  /** 通りがかりに、佐藤さんと田中さんが、給茶機のあんどんを鳴らせる工場 */
  function ringingDays() {
    return SEEDS.map((seed) => {
      const state = calmGame(seed, 60);
      state.members.sato.habits = [...SHARED_SPOTS];
      state.members.tanaka.habits = [...SHARED_SPOTS];
      addOpenBlock(state, 'sato', 'suzuki', { noticed: true });
      addOpenBlock(state, 'tanaka', 'suzuki', { noticed: true });
      state.tools.andon = [{ spot: 'tea' }];
      return lastDay(playDay(state, NONE));
    });
  }

  /** 佐藤さんが困っていて、spots にあんどんがある工場。解けるのは鈴木さん */
  function troubled(seed: number, ...spots: SpotId[]) {
    const state = calmGame(seed, 100);
    addOpenBlock(state, 'sato', 'suzuki', { noticed: true });
    state.tools.andon = spots.map((spot) => ({ spot }));
    return state;
  }
  const ringsIn = (state: GameState) =>
    eventsOf(state).flatMap((e) => (e.type === 'andon_rung' ? [e] : []));

  test('同じ日の2回目に鳴らした人だけ、気まずくなる', () => {
    let twice = 0;
    for (const day of ringingDays()) {
      const rings = day.ticks.flatMap(({ events, members }) =>
        events.flatMap((e) =>
          e.type === 'andon_rung' ? [members[e.owner].trustLevel] : [],
        ),
      );
      // 60 は「高い」の下限なので、4 下がった人だけ段が変わる
      if (rings[0]) expect(rings[0]).toBe('high');
      if (rings[1]) {
        twice++;
        expect(rings[1]).toBe('mid');
      }
    }
    expect(twice).toBeGreaterThan(5);
  });

  test('共用の場所で鳴るたびに、ほかの5人が0.25時間を失う。同じ詰まりでは1回しか鳴らない', () => {
    for (const day of ringingDays()) {
      const rung = day.ticks
        .flatMap((t) => t.events)
        .flatMap((e) => (e.type === 'andon_rung' ? [e.blockId] : []));
      expect(day.overhead.andon).toBeCloseTo(rung.length * 0.25 * 5);
      expect(new Set(rung).size).toBe(rung.length);
    }
  });

  test('部署の中や会議室で鳴らすと、その場にいる人にしか聞こえない', () => {
    let rang = 0;
    for (const spot of ['line', 'itdesk', 'lab', 'meeting'] as const)
      for (const seed of SEEDS) {
        const state = playActions(seed, { 1: { type: 'place', tool: 'andon', spot } });
        /** 相手の席で助け合いを手伝っている人と、その相手 */
        let visiting: { helper: MemberId; owner: MemberId; blockId: string }[] = [];
        for (const { ticks } of state.history)
          for (const { events, members } of ticks) {
            for (const e of events) {
              if (e.type !== 'andon_rung') continue;
              rang++;
              const near = MEMBERS.filter((m) => {
                const visit = visiting.find((v) => v.helper === m);
                return OWN_SPOT[visit?.owner ?? m] === spot || members[m].passed.includes(spot);
              });
              expect(e.interrupted).toEqual(near.filter((m) => m !== e.owner));
            }
            for (const e of events) {
              if (e.type === 'help_started') visiting.push(e);
              if (e.type === 'solved') visiting = visiting.filter((v) => v.blockId !== e.blockId);
            }
          }
      }
    expect(rang).toBeGreaterThan(500);
  });

  test('届かなかった知らせは、灯りとして残る。あとから通った人が気づいて、助けに行く', () => {
    let later = 0;
    for (const seed of SEEDS) {
      const state = playDays(troubled(seed, 'line'), 4);
      const { ticks } = state.history[0]!;
      const start = ticks.findIndex((t) => t.events.some((e) => e.type === 'andon_rung'));
      if (start < 0 || ringsIn(state)[0]!.interrupted.includes('suzuki')) continue;
      expect(ticks[start]!.hidden[0]).toMatchObject({ overload: 'unheard' });
      // 灯りがついたままなので、同じあんどんは鳴らし直さない
      expect(ringsIn(state)).toHaveLength(1);
      const all = state.history.flatMap((d) => d.ticks);
      const found = all.find((t) => t.events.some((e) => e.type === 'learned' && e.member === 'suzuki'));
      if (!found) continue;
      later++;
      expect(found.members.suzuki.passed).toContain('line');
      expect(found.events).toContainEqual({
        type: 'learned', blockId: 'sato-test', member: 'suzuki', by: 'andon', spot: 'line',
      });
      expect(found.events.some((e) => e.type === 'help_started')).toBe(true);
      // 通りがかりに見るだけなので、鳴ったときに聞こえた人の分しか、手は止まらない
      const stopped = state.history.reduce((sum, d) => sum + d.overhead.andon, 0);
      expect(stopped).toBeCloseTo(ringsIn(state)[0]!.interrupted.length * 0.25);
    }
    expect(later).toBeGreaterThan(20);
  });

  test('会で集まった人は、前を通らなくても、そこの灯りに気づく。ほかの場所で集まれば、気づかない', () => {
    /** 佐藤さんが前の日に会議室で鳴らし、灯りがついたままの朝。朝会で言い出せなければ、灯りだけが手がかりになる */
    const morning = (seed: number, ...boards: SpotId[]) => {
      const state = troubled(seed, 'meeting');
      state.members.sato.trust = 20;
      Object.assign(state.blocks[0]!, { lamps: ['meeting'], told: true, overload: 'unheard' });
      state.tools.standup = true;
      state.tools.kanban = boards.map((spot) => blankBoard(spot));
      return lastDay(playDay(state, NONE)).ticks[0]!;
    };
    const isSaid = ({ events }: TickLog) => events.some((e) => e.type === 'said_at_standup');
    const quiet = SEEDS.map((seed) => morning(seed)).filter((t) => !isSaid(t));
    expect(quiet.length).toBeGreaterThan(20);
    for (const { events, members } of quiet) {
      const seen = events.flatMap((e) => (e.type === 'learned' && e.by === 'andon' ? [e.member] : []));
      expect(seen).toEqual(MEMBERS.filter((m) => m !== 'sato'));
      expect(MEMBERS.flatMap((m) => members[m].passed)).toEqual([]);
      expect(events.some((e) => e.type === 'help_started' && e.helper === 'suzuki')).toBe(true);
    }
    for (const { events } of SEEDS.map((seed) => morning(seed, 'tea')).filter((t) => !isSaid(t)))
      expect(events.some((e) => e.type === 'learned')).toBe(false);
  });

  test('部署の中で会を開いた時間に鳴らすと、集まった全員に聞こえる', () => {
    let rang = 0;
    for (const seed of SEEDS) {
      const state = troubled(seed, 'line');
      state.tools.standup = true;
      state.tools.kanban = [blankBoard('line')];
      for (const e of lastDay(playDay(state, NONE)).ticks[0]!.events) {
        if (e.type !== 'andon_rung') continue;
        rang++;
        expect(e.interrupted).toEqual(MEMBERS.filter((m) => m !== 'sato'));
      }
    }
    expect(rang).toBeGreaterThan(20);
  });

  test('助けが来なければ、次の日に、全員に聞こえるあんどんを鳴らせる', () => {
    let again = 0;
    for (const seed of SEEDS) {
      const state = playDay(troubled(seed, 'line'), NONE);
      if (!ringsIn(state).length || state.blocks[0]!.rung) continue;
      state.members.sato.habits = [...SHARED_SPOTS];
      const next = playDay(state, { type: 'add', tool: 'andon', spot: 'tea' });
      const rung = ringsIn(next).filter((e) => e.spot === 'tea');
      expect(ringsIn(next)).toHaveLength(1 + rung.length);
      if (!rung.length) continue;
      again++;
    }
    expect(again).toBeGreaterThan(20);
  });

  test('両方のそばにいるなら、全員に聞こえるほうを鳴らす', () => {
    let both = 0;
    for (const seed of SEEDS) {
      const state = troubled(seed, 'lab', 'tea');
      state.members.sato.habits = [...SHARED_SPOTS];
      const played = playDay(state, NONE);
      for (const { members, events } of lastDay(played).ticks)
        for (const e of events) {
          if (e.type !== 'andon_rung' || !['lab', 'tea'].every((s) => members.sato.passed.includes(s as SpotId)))
            continue;
          both++;
          expect(e.spot).toBe('tea');
        }
    }
    expect(both).toBeGreaterThan(3);
  });

  test('灯りは、解けるか、あんどんを動かすか外すと消える', () => {
    const lit = SEEDS.map((seed) => playDay(troubled(seed, 'line'), NONE)).find(
      (s) => s.blocks[0]!.overload === 'unheard',
    )!;
    expect(lit.blocks[0]!.lamps).toEqual(['line']);
    const actions: MorningAction[] = [
      { type: 'move', tool: 'andon', spot: 'meeting' },
      { type: 'remove', tool: 'andon' },
    ];
    for (const action of actions) {
      const after = playDay(lit, action);
      expect(lastDay(after).ticks[0]!.hidden[0]).toMatchObject({ overload: null });
      expect(after.blocks[0]!.lamps).not.toContain('line');
    }
    const solved = playDays(lit, 6);
    expect(solved.blocks[0]).toMatchObject({ status: 'solved', lamps: [] });
    expect(eventsOf(solved).filter((e) => e.type === 'andon_off')).toHaveLength(1);
  });
});

describe('かんばんの鮮度', () => {
  const freshness = (state: GameState) => state.tools.kanban[0]!.freshness;
  const placed = () => playDay(calmGame(), { type: 'place', tool: 'kanban', spot: 'tea' });

  test('朝会がなければ毎日0.1下がり、0.2で止まる', () => {
    let state = placed();
    expect(freshness(state)).toBeCloseTo(0.8);
    state = playDay(state, NONE);
    expect(freshness(state)).toBeCloseTo(0.7);
    expect(freshness(playDays(state, 8))).toBeCloseTo(0.2);
  });

  test('朝会があれば毎日0.05上がり、0.95で止まる', () => {
    let state = playDay(placed(), STANDUP);
    expect(freshness(state)).toBeCloseTo(0.85);
    state = playDays(state, 5);
    expect(freshness(state)).toBeCloseTo(0.95);
  });

  test('動かすと0.6に戻り、全員が0.5時間を失う。札は残る', () => {
    const before = playDay(playDay(calmGame(), STANDUP), {
      type: 'place',
      tool: 'kanban',
      spot: 'line',
    });
    const withoutStandup = playDay(before, { type: 'remove', tool: 'standup' });
    const cards = structuredClone(withoutStandup.tools.kanban[0]!.cards);
    const moved = playDay(withoutStandup, { type: 'move', tool: 'kanban', spot: 'meeting' });
    expect(freshness(moved)).toBeCloseTo(0.5);
    expect(lastDay(moved).overhead.move).toBeCloseTo(0.5 * 6);
    expect(Object.values(cards).every(Boolean)).toBe(true);
    expect(Object.values(moved.tools.kanban[0]!.cards).every(Boolean)).toBe(true);
  });

  test('3つそろった日だけ、二重に書く手間がかかる', () => {
    const two = playDay(placed(), STANDUP);
    expect(lastDay(two).overhead).toMatchObject({ kanban: 1.5, duplicate: 0 });
    const three = playDay(two, { type: 'place', tool: 'andon', spot: 'tea' });
    expect(lastDay(three).overhead).toMatchObject({
      kanban: 1.5,
      duplicate: BALANCE.duplicate.hours * 6,
    });
  });
});
