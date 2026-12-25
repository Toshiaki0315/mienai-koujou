// 実際に遊ぶ工場（課題と2週目の出来事がある）と、あとから足した場で、遊び方ごとの差が残っているか（SPEC.md 6章）。
// 合格テストは、何の事情もない工場と、はじめの3つの場だけを見ている。
// どの遊び方も、画面で見える情報（前を通った回数、置いてある場、知らされた出来事）だけで判断する。

import { describe, expect, test } from 'vitest';
import { createFactory, createGame, getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import type {
  ChallengeId,
  GameState,
  MemberId,
  MorningAction,
  SpotId,
} from '../../src/sim/types';
import { goalsOf, reviewWeek } from '../../src/screen/review';
import { NONE, RETRO, SEEDS, STANDUP } from './helpers';

type Step = MorningAction | ((state: GameState) => MorningAction);
type Plan = Record<number, Step>;

/** day 日目に、全員がいちばんよく前を通った共用の場所 */
function busiestOn(state: GameState, day: number): SpotId {
  const { ticks } = state.history[day - 1]!;
  const score = (spot: SpotId) => {
    const each = MEMBERS.map(
      (m: MemberId) => ticks.filter((t) => t.members[m].passed.includes(spot)).length,
    );
    const total = each.reduce((a, b) => a + b, 0);
    return Math.min(...each) * 100 + each.filter(Boolean).length * 10 + total;
  };
  return [...SHARED_SPOTS].sort((a, b) => score(b) - score(a))[0]!;
}

const board = (state: GameState): MorningAction => ({
  type: 'place',
  tool: 'kanban',
  spot: busiestOn(state, 1),
});

/** day 日目に人がよく通った場所へ、かんばんを動かす。もうあれば、何もしない */
const moveTo =
  (day: number) =>
  (state: GameState): MorningAction => {
    const spot = busiestOn(state, day);
    const { kanban } = state.tools;
    if (!kanban.length || kanban.some((b) => b.spot === spot)) return NONE;
    return { type: 'move', tool: 'kanban', from: kanban[0]!.spot, spot };
  };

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
  quiet: { 1: RETRO, 2: board },
};

/** 2週目の出来事に応える */
const respond = (state: GameState): MorningAction => {
  const type = state.factory.incident?.type;
  if (type === 'novelty' && state.day === 6) return { type: 'place', tool: 'progress' };
  if (type === 'trip' && state.day === 6) return { type: 'place', tool: 'chat' };
  if (type === 'trip' && state.day === 8) return { type: 'remove', tool: 'chat' };
  return type === 'detour' && state.day === 7 ? moveTo(6)(state) : NONE;
};

function play(start: GameState, plan: Plan): GameState {
  let state = start;
  while (state.day <= BALANCE.days) {
    const step = plan[state.day] ?? NONE;
    state = playDay(state, typeof step === 'function' ? step(state) : step);
  }
  return state;
}

const rateOf = (games: readonly GameState[], isGood: (game: GameState) => boolean) =>
  games.filter(isGood).length / games.length;
const isOnTime = (state: GameState) => getResult(state).onTime;
const isSolved = (state: GameState) =>
  goalsOf(reviewWeek(state, 2), state.factory.challenge).every((goal) => goal.met);

describe('課題と2週目の出来事がある工場', () => {
  const FACTORIES = Array.from({ length: 700 }, (_, i) => createFactory(i + 1));

  test.each(Object.keys(FIXES) as ChallengeId[])('%s：手を打つほど、うまくいく', (challenge) => {
    const factories = FACTORIES.filter((f) => f.factory.challenge === challenge).slice(0, 100);
    expect(factories).toHaveLength(100);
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
    expect(idle.onTime).toBeLessThanOrEqual(0.1);
    expect(idle.solved).toBeLessThanOrEqual(0.1);
    // 課題に合わせて直せば、半分以上は間に合う。ただし、2週目の出来事の分だけ取りこぼす
    expect(fixed.onTime).toBeGreaterThanOrEqual(0.5);
    expect(fixed.onTime).toBeLessThanOrEqual(0.88);
    // 出来事にも応えれば、7割以上が間に合い、課題も解決する
    expect(answered.onTime).toBeGreaterThanOrEqual(0.7);
    expect(answered.solved).toBeGreaterThanOrEqual(0.7);
    expect(answered.onTime).toBeGreaterThan(fixed.onTime);
    expect(answered.solved).toBeGreaterThanOrEqual(fixed.solved + 0.1);
  });
});

describe('あとから足した場', () => {
  const start = (tool: 'evening' | 'chat' | 'progress'): MorningAction => ({ type: 'place', tool });
  const onTime = (plan: Plan) =>
    rateOf(SEEDS.map((seed) => play(createGame(seed), plan)), isOnTime);

  test('夕会は、朝会の代わりになる。両方開くと、手間に負ける', () => {
    const instead = onTime({ 1: start('evening'), 2: board });
    expect(instead).toBeGreaterThanOrEqual(0.62);
    expect(instead).toBeLessThanOrEqual(0.9);
    expect(onTime({ 1: STANDUP, 2: start('evening') })).toBeLessThanOrEqual(0.15);
  });

  test('良い手順にチャットを足すと、かえって悪くなる', () => {
    const good = onTime({ 1: STANDUP, 2: board });
    const more = onTime({ 1: STANDUP, 2: board, 3: start('chat') });
    expect(good).toBeGreaterThanOrEqual(0.78);
    expect(more).toBeLessThanOrEqual(good - 0.3);
    expect(more).toBeGreaterThanOrEqual(0.1);
  });

  test('ふりかえりは、1回なら大きくは遅れない。毎日開くと間に合わない', () => {
    expect(onTime({ 1: STANDUP, 2: board, 3: RETRO })).toBeGreaterThanOrEqual(0.68);
    const everyDay = Object.fromEntries([3, 4, 5, 6, 7, 8, 9, 10].map((day) => [day, RETRO]));
    expect(onTime({ 1: STANDUP, 2: board, ...everyDay })).toBeLessThanOrEqual(0.2);
  });

  test('朝会で言い出せなかった人も、同じ日にあんどんなら鳴らせる', () => {
    const plan = { 1: STANDUP, 2: { type: 'place', tool: 'andon', spot: 'line' } as const };
    let second = 0;
    for (const seed of SEEDS)
      for (const { ticks } of play(createGame(seed), plan).history.slice(1)) {
        const events = ticks.flatMap((t) => t.events);
        const said = events.flatMap((e) => (e.type === 'said_at_standup' ? [e.blockId] : []));
        // 9時台より前から止まっていたのに、朝会では「順調です」と言っていた
        const kept = ticks[0]!.hidden.filter((h) => h.cause === 'unsaid').map((h) => h.blockId);
        for (const e of events)
          if (e.type === 'andon_rung' && kept.includes(e.blockId) && !said.includes(e.blockId)) second++;
      }
    expect(second).toBeGreaterThan(SEEDS.length / 10);
  });

  test('チャットだけ、進み具合表だけ、全部置く、のどれでも間に合わない', () => {
    expect(onTime({ 1: start('chat') })).toBeLessThanOrEqual(0.2);
    expect(onTime({ 1: start('progress') })).toBeLessThanOrEqual(0.05);
    expect(
      onTime({
        1: STANDUP,
        2: board,
        3: start('evening'),
        4: start('chat'),
        5: start('progress'),
        6: (state) => ({ type: 'place', tool: 'andon', spot: busiestOn(state, 1) }),
      }),
    ).toBeLessThanOrEqual(0.2);
  });
});
