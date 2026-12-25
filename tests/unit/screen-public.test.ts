// 昼の画面に実態が漏れないことの見張り（SPEC.md 7.1）

import { describe, expect, test } from 'vitest';
import { createFactory, startNextTerm } from '../../src/sim';
import { MEMBERS } from '../../src/sim/balance';
import type { Activity, GameState, HiddenCause, SpotId } from '../../src/sim/types';
import { DAY_END } from '../../src/screen/playback';
import { publicDay, publicMorning } from '../../src/screen/public-day';
import { lampsAt } from '../../src/screen/script';
import { writeScript } from '../../src/screen/write-script';
import { assignIssues } from '../../src/screen/words';
import { PLAYERS, playThrough } from '../acceptance/players';
import { CROWDED, playActions, REAL_FACTORIES, RETRO, SEEDS } from './helpers';
import { play, REPAIR_AND_ANSWER } from './plays';

const PLAYED = [PLAYERS.idle, PLAYERS.facilitator, PLAYERS.kanbanOnly, PLAYERS.everything].flatMap(
  (player) => [1, 2, 3, 4, 5].map((seed) => playThrough(player, seed)),
).concat(
  Object.values(CROWDED).flatMap((a) => [1, 2, 3, 4, 5].map((seed) => playActions(seed, a))),
  REAL_FACTORIES,
  // 同じ工場で続けた2期目
  REAL_FACTORIES.slice(0, 20).map((state) => play(startNextTerm(state), REPAIR_AND_ANSWER)),
);
/** 続けて遊ぶ、まだ1日も進めていない月曜の朝。先週の記録と、引き継いだ信頼や通り道を持っている */
const MONDAYS = SEEDS.slice(0, 40).map((seed) =>
  startNextTerm(playActions(seed, { 6: { type: 'place', tool: 'chat' }, 10: RETRO }, createFactory)),
);
const DAYS = Array.from({ length: 10 }, (_, i) => i + 1);

/** 見せてはいけないものだけを、でたらめに書き換える */
function scrambleReality(state: GameState): GameState {
  const fake = structuredClone(state);
  const flip: Record<Activity, Activity> = {
    work: 'stuck',
    stuck: 'done',
    done: 'work',
    help: 'stuck',
  };
  for (const log of [...fake.earlier, ...fake.history]) {
    log.overhead.kanban += 99;
    for (const tick of log.ticks) {
      for (const m of MEMBERS) {
        tick.members[m].activity = flip[tick.members[m].activity];
        tick.members[m].trustLevel = 'low';
      }
      tick.hidden = [
        { blockId: 'x', owner: 'sato', needs: 'tanaka', cause: 'unsaid' satisfies HiddenCause, overload: 'ignored', onBoard: true },
      ];
      const secret = ['block_started', 'card_done', 'noticed', 'learned'];
      tick.events = tick.events.filter((e) => !secret.includes(e.type));
      tick.events.unshift({ type: 'learned', blockId: 'sato-1', member: 'ito', by: 'chat' });
      tick.events.unshift({ type: 'noticed', blockId: 'sato-1', owner: 'sato' });
      tick.events.unshift({ type: 'block_started', blockId: 'sato-1', owner: 'sato' });
      tick.events.unshift({ type: 'card_done', member: 'suzuki', card: 3 });
      // 誰が手を止めたかと、助けに来た人が何を聞いたかも、昼には出さない
      for (const e of tick.events) {
        if (e.type === 'andon_rung' || e.type === 'chat_posted') e.interrupted = ['ito'];
        if (e.type === 'help_started') e.troubledSince = { day: 1, tick: 0 };
      }
    }
  }
  for (const m of MEMBERS) {
    fake.members[m].trust = 1;
    fake.members[m].cardsDone = 0;
    fake.members[m].habits = ['meeting' satisfies SpotId];
    fake.members[m].knows = ['x'];
    fake.members[m].cardHours = [1, 1, 1];
  }
  for (const b of fake.blocks) Object.assign(b, { status: 'open', stuckHours: 9, startedAt: null, noticedAt: null, rung: true, lamps: ['lab'], overload: 'unheard' });
  for (const board of fake.tools.kanban) board.freshness = 0.2;
  if (fake.tools.chat) fake.tools.chat.attention = 0;
  return fake;
}

/** 文字列で読み込んだ、画面のもとのファイル */
const SCREEN_FILES = import.meta.glob<string>('../../src/screen/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
});

describe('昼の画面に渡すもの', () => {
  test('実態だけを書き換えても、朝、昼、夕方の画面は何ひとつ変わらない', () => {
    for (const state of PLAYED)
      for (const day of DAYS)
        expect(publicDay(scrambleReality(state), day)).toEqual(publicDay(state, day));
    for (const state of [...PLAYED, ...MONDAYS])
      expect(publicMorning(scrambleReality(state))).toEqual(publicMorning(state));
    expect(MONDAYS.every((state) => publicMorning(state).lastRetro)).toBe(true);
  });

  test('あんどんの灯りは、鳴らした困りごとが片付くまで、毎日の朝と夕方でつながっている', () => {
    let overnight = 0;
    for (const state of PLAYED) {
      const lamps = state.blocks.flatMap((b) => b.lamps.map((spot) => ({ spot, member: b.owner })));
      const morning = publicMorning(state).lamps;
      expect(morning).toHaveLength(lamps.length);
      expect(morning).toEqual(expect.arrayContaining(lamps));
      for (const day of DAYS.slice(1)) {
        const view = publicDay(state, day);
        const before = publicDay(state, day - 1);
        const evening = lampsAt(before, writeScript(before), DAY_END);
        if (view.actions.some((a) => 'tool' in a && a.tool === 'andon')) continue;
        overnight += evening.length;
        expect(evening).toEqual(view.lampsAtStart);
      }
    }
    expect(overnight).toBeGreaterThan(20);
  });

  test('自力で解けたことは、解けたしるしとして出さない', () => {
    const idle = playThrough(PLAYERS.idle, 1);
    expect(idle.blocks.some((b) => b.solvedBy === 'alone')).toBe(true);
    for (const day of DAYS)
      expect(publicDay(idle, day).hours.flatMap((h) => h.events)).toEqual([]);
  });

  test('朝、昼、夕方の画面のうち、シミュレーションの記録を読むのは public-day.ts だけ', () => {
    const files = SCREEN_FILES;
    // Mood は、本人が貼った顔。実態ではないので、朝の画面に出してよい
    // ChallengeId は、遊ぶ前に知らせる課題の名前。2週目の出来事（Incident）は、起きるまで見せないので入れない
    // RetroNote と ConcernId は、ふりかえりで話に出たこと
    const harmless = ['ChallengeId', 'ConcernId', 'DeptId', 'HabitTool', 'MemberId', 'Moment', 'Mood', 'MorningAction', 'RetroNote', 'SpotId', 'SpotTool', 'ToolId'];
    // 確かめた相手についての報告は、確かめる画面でだけ扱う
    const checking = ['check-words.ts', 'check-dialog.ts', 'game-screen.ts'];
    // 答え合わせと結果は、実態を見せるための画面。ほかの画面からは使わせない
    const revealing = /\/(review|review-words|review-screen|result-screen|bars|burndown|hints|compare|trace|weekly)\.ts$/;
    expect(Object.keys(files).filter((path) => revealing.test(path))).toHaveLength(10);
    expect(Object.keys(files).length).toBeGreaterThan(10);
    for (const [path, source] of Object.entries(files)) {
      if (path.endsWith('/public-day.ts') || revealing.test(path)) continue;
      expect(source, path).not.toMatch(/from '\.\/(review|result|bars|burndown|hints|compare|trace|weekly)/);
      // 見張りをすり抜ける読み込み方（その場で読む、まとめて読む、読んだものをそのまま渡す）を使わない
      expect(source, path).not.toMatch(/\bimport\s*\(|import\s+\*|export\s[^;]*\sfrom\s+'|\brequire\s*\(/);
      for (const [, names, from] of source.matchAll(/import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g)) {
        if (!from!.includes('/sim')) continue;
        expect(['../sim/types', '../sim/balance'], path).toContain(from);
        if (from === '../sim/types')
          for (const name of names!.split(',').map((n) => n.trim()).filter(Boolean))
            if (name !== 'CheckReport' || !checking.some((c) => path.endsWith(`/${c}`)))
              expect(harmless, `${path} の ${name}`).toContain(name);
      }
    }
  });
});

test('main.ts が昼の画面に渡すのは、public-day.ts を通したものだけ', () => {
  const [main] = Object.values(
    import.meta.glob<string>('../../src/main.ts', { query: '?raw', import: 'default', eager: true }),
  );
  const calls = [...main!.matchAll(/\bscreen\.(\w+)(\([^()]*(?:\([^()]*\))?)?/g)].map(([, name, args]) => ({ name, args }));
  const given = calls.filter((c) => c.name !== 'root');
  expect(given.map((c) => c.name)).toEqual(['showMorning', 'playDay', 'showEvening']);
  for (const { name, args } of given) expect(args, name).toMatch(/^\((publicMorning\(state\)|publicDay\(state, day\))/);
  // 昼に確かめたときに返すのも、確かめた相手の報告と、昼の様子だけ
  expect(main).toContain('return { view: publicDay(state, day), report: checked.report };');
  expect(main).not.toMatch(/\bimport\s*\(|import\s+\*/);
});

test('詰まりの内容は、組ごとに上から順に使い、同じ工場で重ならない', () => {
  const pair = { owner: 'sato', needs: 'tanaka' } as const;
  const issues = assignIssues([
    { id: 'a', ...pair },
    { id: 'b', owner: 'suzuki', needs: 'tanaka' },
    { id: 'c', ...pair },
  ]);
  expect(issues.get('a')).toEqual({
    text: '検査結果を現場の端末に出す方法がわからない',
    askTo: 'tanaka',
  });
  expect(issues.get('b')!.text).toBe('画像の保存先に入れない');
  expect(issues.get('c')!.text).toBe('カメラ用のLANを引いてよい場所がわからない');
  for (const { blocks } of PLAYED) {
    const texts = [...assignIssues(blocks).values()].map((i) => i.text);
    expect(new Set(texts).size).toBe(texts.length);
  }
});
