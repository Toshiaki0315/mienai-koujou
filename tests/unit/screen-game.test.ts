// 朝、夕方、近くで確かめる画面の中身（SPEC.md 7.3 から 7.5）

import { describe, expect, test } from 'vitest';
import { checkMember, createGame, playDay } from '../../src/sim';
import { BALANCE, isSpotTool, MEMBERS } from '../../src/sim/balance';
import type { GameState, MemberId, MorningAction, SpotId, SpotTool, ToolId } from '../../src/sim/types';
import { describeCheck } from '../../src/screen/check-words';
import { fadeOf, footprintsOf } from '../../src/screen/evening';
import { ALL_SPOTS } from '../../src/screen/layout';
import {
  actionAt,
  actionWithoutSpot,
  needsSpot,
  picksFor,
  spotsFor,
  withoutAction,
} from '../../src/screen/morning';
import { publicDay, publicMorning, toolsAfter } from '../../src/screen/public-day';
import { helpAround } from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import { momentLabel, san } from '../../src/screen/words';
import { PLAYERS, playThrough } from '../acceptance/players';
import { CROWDED, playActions, STANDUP, withLimit } from './helpers';

const NONE: MorningAction = { type: 'none' };
const TOOLS: ToolId[] = ['kanban', 'andon', 'standup', 'evening', 'chat', 'progress', 'retro'];
const PLAYED = [PLAYERS.idle, PLAYERS.facilitator, PLAYERS.everything, PLAYERS.mover].flatMap((p) =>
  [1, 2, 3, 4, 5].map((seed) => playThrough(p, seed)),
).concat(Object.values(CROWDED).flatMap((a) => [1, 2, 3, 4, 5].map((seed) => playActions(seed, a))));

/** 画面のボタンから作れる操作をすべて並べる。chosen は、同じ朝にもう選んだ操作 */
function offered(state: GameState, chosen: readonly MorningAction[] = []): MorningAction[] {
  const { day, tools: before } = publicMorning(state);
  const tools = chosen.reduce(toolsAfter, before);
  return TOOLS.flatMap((tool) =>
    picksFor({ day, tools, chosen }, tool).flatMap((pick): MorningAction[] => {
      const direct = actionWithoutSpot(pick);
      return direct ? [direct] : spotsFor(tools, needsSpot(pick)!).map((spot) => actionAt(pick, spot));
    }),
  );
}

describe('朝の操作', () => {
  /** 場が1つもない朝から、いくつも置いてある朝まで */
  const mornings = (() => {
    // 2つ続けて選ぶところも確かめるので、はじめから2つ変えられることにする
    let state = withLimit(createGame(1), 2);
    const list = [state];
    for (const action of [
      { type: 'place', tool: 'standup' },
      { type: 'place', tool: 'kanban', spot: 'tea' },
      { type: 'place', tool: 'andon', spot: 'line' },
      { type: 'remove', tool: 'standup' },
      { type: 'add', tool: 'kanban', spot: 'entrance' },
      { type: 'place', tool: 'evening' },
      { type: 'add', tool: 'andon', spot: 'tea' },
      { type: 'place', tool: 'chat' },
      { type: 'place', tool: 'progress' },
    ] satisfies MorningAction[]) {
      state = playDay(state, action);
      list.push(state);
    }
    return list;
  })();

  test('並べた操作は、どれもそのまま始められる', () => {
    for (const state of mornings)
      for (const action of offered(state)) expect(() => playDay(state, action)).not.toThrow();
  });

  /** 作れる操作を、できるかどうかに関係なくすべて並べる */
  const everyAction = (): MorningAction[] =>
    TOOLS.flatMap((tool): MorningAction[] => {
      if (tool === 'retro') return [{ type: 'hold', tool }];
      if (!isSpotTool(tool)) return [{ type: 'place', tool }, { type: 'remove', tool }];
      const froms = ALL_SPOTS.flatMap((from) => [
        { type: 'remove', tool, from } as const,
        ...ALL_SPOTS.map((spot) => ({ type: 'move', tool, from, spot }) as const),
      ]);
      const puts = ALL_SPOTS.flatMap((spot) =>
        (['place', 'add'] as const).map((type) => ({ type, tool, spot })),
      );
      return [...froms, ...puts];
    });

  test('並べなかった操作は、シミュレーションでもできない操作', () => {
    for (const state of mornings) {
      const shown = new Set(offered(state).map((a) => JSON.stringify(Object.entries(a).sort())));
      for (const action of everyAction()) {
        if (shown.has(JSON.stringify(Object.entries(action).sort()))) continue;
        // 今ある場所へ動かす操作は、手間がかかるだけなので並べない
        if (action.type === 'move' && action.from === action.spot) continue;
        expect(() => playDay(state, action), JSON.stringify(action)).toThrow();
      }
    }
  });

  test('場所は7か所。動かすときは、今ある場所を出さない', () => {
    const { tools } = publicMorning(mornings[3]!);
    expect(new Set(ALL_SPOTS).size).toBe(7);
    expect(spotsFor(publicMorning(mornings[0]!).tools, 'kanban')).toHaveLength(7);
    expect(spotsFor(tools, 'kanban')).not.toContain('tea');
    expect(spotsFor(tools, 'kanban')).toContain('line');
  });

  test('朝に見えている場とボードは、前の日の終わりのまま', () => {
    for (const state of PLAYED) {
      const { tools, boards, day } = publicMorning(state);
      const spotsOf = (tool: SpotTool) => state.tools[tool].map(({ spot }) => spot);
      expect(day).toBe(state.day);
      expect(tools).toEqual({
        kanban: spotsOf('kanban'),
        andon: spotsOf('andon'),
        standup: state.tools.standup,
        evening: state.tools.evening,
        chat: Boolean(state.tools.chat),
        progress: state.tools.progress,
        retro: false,
      });
      expect(boards.map((b) => b.spot)).toEqual(tools.kanban);
      for (const [i, { cards }] of boards.entries())
        for (const m of MEMBERS)
          expect(cards[m]?.updatedAt).toEqual(state.tools.kanban[i]!.cards[m]?.updatedAt);
    }
  });

  test('選んだ操作の見え方は、始めたあとの置き方と同じ', () => {
    for (const state of mornings)
      for (const action of offered(state))
        // ふりかえりは1日で終わるので、次の朝には残らない
        expect({ ...toolsAfter(publicMorning(state).tools, action), retro: false }).toEqual(
          publicMorning(playDay(state, action)).tools,
        );
  });

  test('1つめを選んだあとに並べる操作も、どれも続けて始められる', () => {
    let pairs = 0;
    for (const state of [mornings[0]!, mornings[2]!, mornings.at(-1)!])
      for (const first of offered(state))
        for (const second of offered(state, [first])) {
          pairs++;
          const next = playDay(state, [first, second]);
          const shown = [first, second].reduce(toolsAfter, publicMorning(state).tools);
          expect({ ...shown, retro: false }).toEqual(publicMorning(next).tools);
        }
    expect(pairs).toBeGreaterThan(500);
  });

  test('今朝変えた場は、取り消すほかに変えられない', () => {
    const { day, tools } = publicMorning(mornings[0]!);
    const chosen = [{ type: 'place', tool: 'kanban', spot: 'tea' }, STANDUP] satisfies MorningAction[];
    const after = { day, tools: chosen.reduce(toolsAfter, tools), chosen };
    expect(picksFor(after, 'standup')).toEqual([]);
    expect(picksFor(after, 'kanban')).toEqual([{ tool: 'kanban', verb: 'add' }]);
    expect(picksFor(after, 'chat')).toEqual([{ tool: 'chat', verb: 'place' }]);
  });

  test('ふりかえりを選べるのは、金曜の朝だけ', () => {
    const { tools } = publicMorning(mornings[0]!);
    const days = Array.from({ length: BALANCE.days }, (_, i) => i + 1);
    expect(days.filter((day) => picksFor({ day, tools, chosen: [] }, 'retro').length)).toEqual([5, 10]);
    const chosen = [{ type: 'hold', tool: 'retro' }] satisfies MorningAction[];
    expect(picksFor({ day: 5, tools: { ...tools, retro: true }, chosen }, 'retro')).toEqual([]);
  });

  test('どれを取り消しても、残りの操作で始められる', () => {
    for (const state of [mornings[0]!, mornings[2]!, mornings.at(-1)!]) {
      const { tools } = publicMorning(state);
      for (const first of offered(state))
        for (const second of offered(state, [first]))
          for (const index of [0, 1]) {
            const left = withoutAction(tools, [first, second], index);
            expect(left.length).toBeLessThanOrEqual(1);
            expect(() => playDay(state, left)).not.toThrow();
          }
    }
    // 1つめを取り消すと、2つめに置いた場が1つめになる
    const board = (type: 'place' | 'add', spot: SpotId): MorningAction => ({ type, tool: 'kanban', spot });
    expect(
      withoutAction(publicMorning(mornings[0]!).tools, [board('place', 'tea'), board('add', 'line')], 0),
    ).toEqual([board('place', 'line')]);
  });
});

describe('夕方', () => {
  test('足あとの数は、その日に前を通った回数と同じ', () => {
    for (const state of PLAYED)
      for (const log of state.history) {
        const footprints = footprintsOf(publicDay(state, log.day));
        for (const m of MEMBERS) {
          const passed = log.ticks.flatMap((t) => t.members[m].passed);
          for (const spot of ALL_SPOTS)
            expect(footprints[spot][m]).toBe(passed.filter((s) => s === spot).length);
          const total = ALL_SPOTS.reduce((sum, spot) => sum + footprints[spot][m], 0);
          expect(total).toBe(passed.length);
        }
      }
  });

  test('札は、更新から時間がたつほど色あせる', () => {
    const now = { day: 5, tick: 8 };
    const fades = [
      { day: 5, tick: 7 },
      { day: 5, tick: 1 },
      { day: 4, tick: 7 },
      { day: 3, tick: 1 },
      { day: 1, tick: 1 },
    ].map((at) => fadeOf(at, now));
    expect(fades[0]).toBe(0);
    expect(fades.at(-1)).toBe(1);
    expect(fades).toEqual([...fades].sort((a, b) => a - b));
    expect(new Set(fades).size).toBe(fades.length);
  });
});

describe('近くで確かめる', () => {
  /** 全員を、全部の時間に確かめた場合を並べる。push(何日目, 時刻, 相手, 報告のことば) */
  function eachCheck(
    visit: (c: {
      state: GameState;
      day: number;
      member: MemberId;
      tick: number;
      time: number;
      lines: string[];
      report: ReturnType<typeof checkMember>['report'];
      help: ReturnType<typeof helpAround>;
    }) => void,
  ): void {
    for (const player of [PLAYERS.idle, PLAYERS.facilitator, PLAYERS.everything])
      for (const seed of [1, 2, 3]) {
        let state = createGame(seed);
        while (state.day <= BALANCE.days) {
          const { day } = state;
          state = playDay(state, player.morning(state));
          const script = writeScript(publicDay(state, day));
          for (const member of MEMBERS)
            for (let tick = 0; tick < BALANCE.ticksPerDay; tick++)
              for (const time of [tick + 0.05, tick + 0.6, tick + 0.95]) {
                const { report } = checkMember(state, member, tick);
                const help = helpAround(script, member, time);
                const lines = describeCheck(report, help);
                visit({ state, day, member, tick, time, lines, report, help });
              }
        }
      }
  }

  test('止まっていれば、いつからと、誰に聞きたいかを伝える', () => {
    let stuck = 0;
    eachCheck(({ report, lines }) => {
      if (report.activity !== 'stuck') return;
      stuck++;
      expect(lines[0]).toBe('手が止まっています。');
      expect(lines).toContain(`${momentLabel(report.block!.since)}からです。`);
      expect(lines).toContain(`${san(report.block!.needs)}に聞きたいことがあるようです。`);
    });
    expect(stuck).toBeGreaterThan(500);
  });

  test('止まっていなければ、止まっているとは言わない', () => {
    eachCheck(({ report, lines }) => {
      if (report.activity !== 'work' && report.activity !== 'done') return;
      expect(lines).toHaveLength(2);
      expect(lines[0]).toBe(
        report.activity === 'work' ? '手は止まっていません。' : '自分の分は、もう全部終わっています。',
      );
    });
  });

  test('助け合いは、記録で助け合い中の時間とちょうど重なり、行く前にはそう言わない', () => {
    let before = 0;
    eachCheck(({ report, lines, help }) => {
      expect(help !== null).toBe(report.activity === 'help');
      const together = lines.some((l) => l.includes('一緒に'));
      expect(together).toBe(help?.phase === 'during');
      if (help?.phase === 'before') before++;
    });
    expect(before).toBeGreaterThan(20);
  });

  test('数値や「信頼」ということばは出さない', () => {
    eachCheck(({ lines }) => {
      expect(lines.join('')).not.toMatch(/信頼|%|0\.\d/);
    });
  });

  test('確かめても、その日の動きは変わらない。自走の印だけが消え、記録に1行残る', () => {
    let state = createGame(1);
    const actions: Record<number, MorningAction> = {
      1: { type: 'place', tool: 'standup' },
      2: { type: 'place', tool: 'kanban', spot: 'tea' as SpotId },
    };
    for (let day = 1; day <= 4; day++) state = playDay(state, actions[day] ?? NONE);
    const before = writeScript(publicDay(state, 4));
    const after = writeScript(publicDay(checkMember(state, 'sato', 3).state, 4));
    expect(after.legs).toEqual(before.legs);
    expect(after.cues).toEqual(before.cues);
    expect(after.cardChanges).toEqual(before.cardChanges);
    expect(before.records.some((r) => r.selfRun)).toBe(true);
    expect(after.records.some((r) => r.selfRun)).toBe(false);
    expect(after.records.filter((r) => r.text === '佐藤さんを、近くで確かめた')).toHaveLength(1);
    expect(after.records).toHaveLength(before.records.length + 1);

    // 同じ9時台でも、朝会のあとに確かめたなら、記録も朝会のあとに並ぶ
    const checked = publicDay(checkMember(state, 'sato', 0).state, 4);
    const texts = writeScript(checked, 0.7).records.map((r) => r.text);
    const nth = texts.indexOf('佐藤さんを、近くで確かめた');
    expect(texts[nth - 1]).toContain('朝会で');
    expect(texts[nth + 1]).toContain('ところへ行った');
  });
});
