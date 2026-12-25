// 実際に遊ぶ工場（課題と2週目の出来事がある）で、遊び方ごとの差が残っているか（SPEC.md 6章）。
// 合格テストは、何の事情もない工場と、はじめの3つの場だけを見ている。

import { describe, expect, test } from 'vitest';
import { createFactory } from '../../src/sim';
import type { ChallengeId, GameState, MorningAction } from '../../src/sim/types';
import { NONE, STANDUP } from './helpers';
import { board, busiestOn, expectNear, isOnTime, isSolved, moveTo, play, rateOf, type Plan } from './plays';

/** 人がよく通る場所の1枚だけを残す */
const gatherBoards = (state: GameState): MorningAction => {
  const { kanban } = state.tools;
  const extra = kanban.findLast((b) => b.spot !== busiestOn(state, 1));
  return kanban.length > 1 && extra ? { type: 'remove', tool: 'kanban', from: extra.spot } : NONE;
};

const dropAndon = (state: GameState): MorningAction => {
  const last = state.tools.andon.at(-1);
  return last ? { type: 'remove', tool: 'andon', from: last.spot } : NONE;
};

/** 1週目に、課題に合わせて場を直す */
const FIXES: Record<ChallengeId, Plan> = {
  empty: { 1: STANDUP, 2: board },
  unread: { 1: STANDUP, 2: moveTo(1) },
  scattered: { 1: STANDUP, 2: gatherBoards, 3: gatherBoards },
  noisy: { 1: STANDUP, 2: board, 3: dropAndon, 4: dropAndon, 5: dropAndon },
  quiet: { 2: board },
};

/** 2週目の出来事に応える */
const respond = (state: GameState): MorningAction => {
  const type = state.factory.incident?.type;
  if (type === 'novelty' && state.day === 6) return { type: 'place', tool: 'progress' };
  if (type === 'trip' && state.day === 6) return { type: 'place', tool: 'chat' };
  if (type === 'trip' && state.day === 8) return { type: 'remove', tool: 'chat' };
  return type === 'detour' && state.day === 7 ? moveTo(6)(state) : NONE;
};

/** 間に合う割合と、課題を解決できる割合。SPEC.md 6章の表と同じ、課題ごとに200の工場で測った */
const MEASURED: Record<ChallengeId, Record<'fixed' | 'answered', [onTime: number, solved: number]>> = {
  empty: { fixed: [0.785, 0.655], answered: [0.895, 0.945] },
  unread: { fixed: [0.68, 0.585], answered: [0.865, 0.9] },
  scattered: { fixed: [0.695, 0.59], answered: [0.83, 0.87] },
  noisy: { fixed: [0.67, 0.605], answered: [0.825, 0.87] },
  quiet: { fixed: [0.645, 0.48], answered: [0.795, 0.82] },
};

describe('課題と2週目の出来事がある工場', () => {
  const FACTORIES = Array.from({ length: 1100 }, (_, i) => createFactory(i + 1));

  test.each(Object.keys(FIXES) as ChallengeId[])('%s：手を打つほど、うまくいく', (challenge) => {
    const factories = FACTORIES.filter((f) => f.factory.challenge === challenge).slice(0, 200);
    expect(factories).toHaveLength(200);
    const rates = (plan: Plan) => {
      const games = factories.map((f) => play(f, plan));
      return { onTime: rateOf(games, isOnTime), solved: rateOf(games, isSolved) };
    };
    const idle = rates({});
    const fixed = rates(FIXES[challenge]);
    const answered = rates({
      ...FIXES[challenge],
      ...Object.fromEntries([6, 7, 8].map((day) => [day, respond])),
    });

    // 何もしなければ、間に合わず、課題も残る
    expect(idle.onTime).toBeLessThanOrEqual(0.05);
    expect(idle.solved).toBeLessThanOrEqual(0.05);
    // 課題に合わせて直せば、半分以上は間に合う。出来事にも応えれば、もっとうまくいく
    for (const [name, now] of [['fixed', fixed], ['answered', answered]] as const) {
      const [onTime, solved] = MEASURED[challenge][name];
      expectNear(now.onTime, onTime, `${name} 間に合う`);
      expectNear(now.solved, solved, `${name} 解決`);
    }
    expect(answered.onTime).toBeGreaterThan(fixed.onTime);
    expect(answered.solved).toBeGreaterThanOrEqual(fixed.solved + 0.1);
  });

  test('noisy：あんどんを3つ残したままでは、朝会とかんばんを足しても、解決は半分に届かない', () => {
    const games = FACTORIES.filter((f) => f.factory.challenge === 'noisy')
      .slice(0, 200)
      .map((f) => play(f, { 1: STANDUP, 2: board }));
    expectNear(rateOf(games, isOnTime), 0.545, '間に合う');
    expectNear(rateOf(games, isSolved), 0.295, '解決');
  });
});
