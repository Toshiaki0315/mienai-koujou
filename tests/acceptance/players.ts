// 合格テストで使う「遊び方」。人間が画面で見られる情報（前を通った回数）だけで判断する。

import { checkMember, createGame, getResult, playDay } from '../../src/sim';
import { BALANCE, MEMBERS, SHARED_SPOTS } from '../../src/sim/balance';
import type {
  DayLog,
  GameResult,
  GameState,
  HiddenCause,
  MemberId,
  MorningAction,
  SpotId,
} from '../../src/sim/types';

const NONE: MorningAction = { type: 'none' };
const STANDUP: MorningAction = { type: 'place', tool: 'standup' };

export interface Player {
  morning(state: GameState): MorningAction;
  /** その日に近くで確かめる相手 */
  check?(state: GameState): MemberId;
}

/** その日に3人とも前を通った場所。昼を見ていれば人間にもわかる */
function busiestSpot(log: DayLog): SpotId {
  const count = (m: MemberId, spot: SpotId) =>
    log.ticks.filter((t) => t.members[m].passed.includes(spot)).length;
  const score = (spot: SpotId) => {
    const each = MEMBERS.map((m) => count(m, spot));
    return Math.min(...each) * 100 + each.reduce((a, b) => a + b, 0);
  };
  return [...SHARED_SPOTS].sort((a, b) => score(b) - score(a))[0]!;
}

const busiest = (s: GameState) => busiestSpot(s.history[0]!);

/** 何日目に何をするかを並べた遊び方 */
function plan(
  days: Record<number, MorningAction | ((s: GameState) => MorningAction)>,
  check?: Player['check'],
): Player {
  return {
    morning(state) {
      const a = days[state.day];
      return typeof a === 'function' ? a(state) : (a ?? NONE);
    },
    ...(check ? { check } : {}),
  };
}

const kanbanAt = (spot: (s: GameState) => SpotId) => (s: GameState): MorningAction => ({
  type: 'place',
  tool: 'kanban',
  spot: spot(s),
});

export const PLAYERS = {
  /** 何もしない */
  idle: plan({}),
  /** 1日目に朝会、昼に人の流れを見て、2日目にボード。あとは見守る */
  facilitator: plan({ 1: STANDUP, 2: kanbanAt(busiest) }),
  /** 同じ手順だが、ボードを会議室に置く */
  meetingRoom: plan({ 1: STANDUP, 2: kanbanAt(() => 'meeting') }),
  /** ボードだけ置く */
  kanbanOnly: plan({ 2: kanbanAt(busiest) }),
  /** 朝会だけ開く */
  standupOnly: plan({ 1: STANDUP }),
  /** 3つとも置く */
  everything: plan({
    1: STANDUP,
    2: kanbanAt(busiest),
    3: (s) => ({ type: 'place', tool: 'andon', spot: busiest(s) }),
  }),
  /** 1週目はボードだけ。答え合わせを見て、2週目から朝会を足す */
  learner: plan({ 2: kanbanAt(busiest), 6: STANDUP }),
  /** 良い進行だが、佐藤さんを毎日確かめに行く */
  watcher: plan({ 1: STANDUP, 2: kanbanAt(busiest) }, () => 'sato'),
  /** 良い進行だが、ボードを毎日動かす */
  mover: {
    morning(s) {
      if (s.day === 1) return STANDUP;
      if (s.day === 2) return kanbanAt(busiest)(s);
      return { type: 'move', tool: 'kanban', spot: SHARED_SPOTS[s.day % SHARED_SPOTS.length]! };
    },
  },
} satisfies Record<string, Player>;

export type PlayerName = keyof typeof PLAYERS;

export function playThrough(player: Player, seed: number): GameState {
  let state = createGame(seed);
  while (state.day <= BALANCE.days) {
    state = playDay(state, player.morning(state));
    const target = player.check?.(state);
    if (target) state = checkMember(state, target, 4).state;
  }
  return state;
}

export interface Summary {
  games: { state: GameState; result: GameResult }[];
  onTimeRate: number;
  sRankRate: number;
  averageCards: number;
}

const cache = new Map<PlayerName, Summary>();

/** 同じ遊び方で、違う工場（seed 1 から 400）を遊ぶ */
export function play400(name: PlayerName): Summary {
  const hit = cache.get(name);
  if (hit) return hit;
  const games = Array.from({ length: 400 }, (_, i) => {
    const state = playThrough(PLAYERS[name], i + 1);
    return { state, result: getResult(state) };
  });
  const rate = (f: (r: GameResult) => boolean) =>
    games.filter((g) => f(g.result)).length / games.length;
  const summary: Summary = {
    games,
    onTimeRate: rate((r) => r.onTime),
    sRankRate: rate((r) => r.rank === 'S'),
    averageCards: games.reduce((n, g) => n + g.result.cardsDone, 0) / games.length,
  };
  cache.set(name, summary);
  return summary;
}

/** 解ける人が知らなかった時間を、理由ごとに合計する（1ゲームあたりの平均） */
export function hiddenHours(
  summary: Summary,
  where: { week?: 1 | 2; owner?: MemberId } = {},
): Record<HiddenCause, number> {
  const total: Record<HiddenCause, number> = {
    no_place: 0,
    unnoticed: 0,
    no_chance: 0,
    stale: 0,
    unsaid: 0,
  };
  for (const { state } of summary.games)
    for (const log of state.history) {
      if (where.week && Math.ceil(log.day / BALANCE.daysPerWeek) !== where.week) continue;
      for (const tick of log.ticks)
        for (const h of tick.hidden)
          if (!where.owner || h.owner === where.owner) total[h.cause] += 1 / summary.games.length;
    }
  return total;
}
