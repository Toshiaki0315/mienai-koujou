import { describe, expect, test } from 'vitest';
import { createGame, playDay } from '../../src/sim';
import { BALANCE } from '../../src/sim/balance';
import { hiddenCause } from '../../src/sim/hidden';
import type { Block, GameState, Moment } from '../../src/sim/types';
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
  REAL_FACTORIES,
  SEEDS,
} from './helpers';

const hoursBetween = (from: Moment, to: Moment) => (to.day - from.day) * 8 + (to.tick - from.tick);

describe('自力での解決', () => {
  test('誰も来なければ、止まってから28時間で解ける', () => {
    const solved = SEEDS.flatMap((s) => playDays(createGame(s), 10).blocks).filter(
      (b) => b.status === 'solved',
    );
    expect(solved.length).toBeGreaterThan(100);
    for (const b of solved) {
      expect(b.solvedBy).toBe('alone');
      expect(hoursBetween(b.startedAt!, b.solvedAt!)).toBe(BALANCE.selfSolveHours);
    }
  });

  test('借りを消化しているあいだは、止まった時間が増えない', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka');
    state.members.sato.debt = 2;
    const [block] = playDays(state, 4).blocks;
    expect(hoursBetween(block!.startedAt!, block!.solvedAt!)).toBe(BALANCE.selfSolveHours + 2);
  });

  test('8時間以上止まっている人は、夕方に信頼が3下がる', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka');
    const { members } = playDay(state, NONE);
    expect(members.sato.trust).toBe(52);
    expect(members.tanaka.trust).toBe(55);
  });
});

describe('助け合い', () => {
  test('解ける人が知らなければ行かない。知っていれば2時間で解け、信頼が上がる', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka', { noticed: true });
    expect(eventsOf(playDay(state, NONE)).some((e) => e.type === 'help_started')).toBe(false);

    // 解けない人が知っていても、助けは起きない
    state.members.suzuki.knows.push('sato-test');
    expect(eventsOf(playDay(state, NONE)).some((e) => e.type === 'help_started')).toBe(false);

    state.members.tanaka.knows.push('sato-test');
    const after = playDay(state, NONE);
    const { ticks } = lastDay(after);
    expect(ticks.map((t) => t.members.sato.activity).slice(0, 3)).toEqual(['help', 'help', 'work']);
    expect(ticks.map((t) => t.members.tanaka.activity).slice(0, 3)).toEqual([
      'help',
      'help',
      'work',
    ]);
    expect(after.blocks[0]).toMatchObject({ solvedBy: 'help', solvedAt: { day: 1, tick: 1 } });
    expect(after.members.sato.trust).toBe(61);
    expect(after.members.tanaka.trust).toBe(58);
  });

  test('候補がいくつかあれば、いちばん長く止まっている人のところへ行く', () => {
    const state = calmGame();
    addOpenBlock(state, 'sato', 'tanaka', { stuckHours: 2, noticed: true });
    addOpenBlock(state, 'suzuki', 'tanaka', { stuckHours: 5, noticed: true });
    state.members.tanaka.knows.push('sato-test', 'suzuki-test');
    const helped = eventsOf(playDay(state, NONE)).flatMap((e) =>
      e.type === 'help_started' ? [e.owner] : [],
    );
    expect(helped).toEqual(['suzuki', 'sato']);
  });
});

describe('見えていない理由の判定順', () => {
  type Tools = GameState['tools'];
  const allTrue = { noticed: true, overlooked: true, unsaid: true, notUpdated: true };
  const make = (over: Partial<Block>) => addOpenBlock(calmGame(), 'sato', 'tanaka', over);
  const nothing: Tools = {
    kanban: [],
    andon: [],
    standup: false,
    evening: false,
    chat: null,
    progress: false,
    retro: false,
  };
  const board = (blockId: string | null): Tools => ({
    ...nothing,
    kanban: [
      {
        ...blankBoard('tea'),
        cards: {
          ...blankBoard('tea').cards,
          sato: {
            status: blockId ? 'stuck' : 'ok',
            cardsDone: 0,
            blockId,
            updatedAt: { day: 1, tick: 1 },
          },
        },
      },
    ],
  });
  const red = board('sato-test');
  const ok = board(null);

  // 上の行ほど優先する。どの行も、それより下の条件をすべて満たしたまま判定する
  test.each<[string, Tools, Partial<Block>, string]>([
    ['1 場が1つもない', nothing, { ...allTrue, noticed: false }, 'no_place'],
    ['2 本人が気づいていない', red, { ...allTrue, noticed: false }, 'unnoticed'],
    ['3 札は赤いが、前にいながら見なかった', red, allTrue, 'stale'],
    ['4 札は赤いが、まだ前に来ていない', red, { ...allTrue, overlooked: false }, 'no_chance'],
    ['5 本人が「順調」とした', ok, allTrue, 'unsaid'],
    ['6 本人が前にいながら更新しなかった', ok, { ...allTrue, unsaid: false }, 'stale'],
    ['7 それ以外', ok, { noticed: true }, 'no_chance'],
  ])('%s', (_, tools, over, cause) => {
    expect(hiddenCause(tools, make(over))).toBe(cause);
  });

  test('朝会かあんどんだけでも、場はある', () => {
    const block = make({ noticed: true });
    expect(hiddenCause({ ...nothing, standup: true }, block)).toBe('no_chance');
    expect(hiddenCause({ ...nothing, andon: [{ spot: 'tea' }] }, block)).toBe('no_chance');
  });

  test('かんばんを動かすか外すと、前にいながら見なかった記録は消える', () => {
    const state = calmGame();
    state.tools = { ...structuredClone(red), andon: [{ spot: 'meeting' }] };
    state.members.tanaka.habits = [];
    addOpenBlock(state, 'sato', 'tanaka', { noticed: true, overlooked: true, notUpdated: true });
    const first = (s: GameState) => lastDay(s).ticks[0]!.hidden[0]!.cause;
    expect(first(playDay(state, NONE))).toBe('stale');
    expect(first(playDay(state, { type: 'move', tool: 'kanban', spot: 'meeting' }))).toBe(
      'no_chance',
    );
    expect(first(playDay(state, { type: 'remove', tool: 'kanban' }))).toBe('no_chance');
  });
});

describe('経緯の記録', () => {
  const games = [
    ...Object.values(CROWDED).flatMap((a) => [1, 2, 3, 4].map((seed) => playActions(seed, a))),
    ...REAL_FACTORIES.slice(0, 20),
  ];

  test('解ける人が知った記録と、見えていない時間の終わりが、いつも合う', () => {
    const ways = new Set<string>();
    for (const { history, blocks } of games)
      for (const { id, needs } of blocks) {
        let knows = false;
        for (const { events, hidden } of history.flatMap((d) => d.ticks)) {
          const learned = events.filter(
            (e) => e.type === 'learned' && e.blockId === id && e.member === needs,
          );
          expect(learned.length).toBeLessThanOrEqual(knows ? 0 : 1);
          for (const e of learned) if (e.type === 'learned') ways.add(e.by);
          knows ||= learned.length > 0;
          if (knows) expect(hidden.some((h) => h.blockId === id)).toBe(false);
        }
      }
    expect([...ways].sort()).toEqual(['andon', 'chat', 'evening', 'kanban', 'standup']);
  });

  test('本人が気づいた記録は、1件につき1回だけ。助け合いは、解ける人が知ったあとに始まる', () => {
    for (const { history, blocks } of games) {
      const events = history.flatMap((d) => d.ticks.flatMap((t) => t.events));
      for (const { id, needs, noticed } of blocks) {
        const at = (type: string) => events.findIndex((e) => e.type === type && 'blockId' in e && e.blockId === id);
        const count = events.filter((e) => e.type === 'noticed' && e.blockId === id).length;
        expect(count).toBe(noticed ? 1 : 0);
        if (noticed) expect(at('noticed')).toBeGreaterThan(at('block_started'));
        if (at('help_started') < 0) continue;
        const heard = events.findIndex(
          (e) => e.type === 'learned' && e.blockId === id && e.member === needs,
        );
        expect(heard).toBeGreaterThan(-1);
        expect(heard).toBeLessThan(at('help_started'));
      }
    }
  });
});
