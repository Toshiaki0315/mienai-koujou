// 続けて遊ぶときの、次の2週間（SPEC.md 4.10）。
// 場、人の通り道、信頼は引き継ぐ。仕事は新しくなり、整えた場のままでは進まない課題が、また1つ起きる

import { BALANCE, forEachMember, MEMBERS, SHARED_SPOTS } from './balance';
import { createGame } from './create';
import { changePath, chooseIncident, everyoneSpot, oneOf, PLAIN } from './factory';
import { createRng } from './rng';
import type { ChallengeId, GameState, SpotId } from './types';

/** 期ごとの仕事を決める乱数を、番号そのものの乱数と分ける印 */
const TERM_STREAM = 0x5bd1e995;
/** 期ごとの課題を決める乱数の印 */
const CHANGE_STREAM = 0x1b873593;

const mix = ({ seed, term }: GameState, stream: number) =>
  (Math.imul(seed, 0x9e3779b1) + Math.imul(term, stream)) >>> 0;

/** かんばんのない、共用の場所。人の通り道がそこへ移ると、かんばんが読まれなくなる */
const spotsWithoutBoard = (state: GameState): SpotId[] =>
  SHARED_SPOTS.filter(
    (s) => s !== everyoneSpot(state) && !state.tools.kanban.some((b) => b.spot === s),
  );

/** 次の期に起こせる課題。場が1つもないまま終えたなら、その課題がそのまま残る */
function possibleChallenges(state: GameState): ChallengeId[] {
  const { kanban, andon, standup, evening, chat } = state.tools;
  if (!kanban.length && !andon.length && !standup && !evening && !chat) return ['empty'];
  const hasAll = (places: readonly { spot: SpotId }[]) =>
    SHARED_SPOTS.every((s) => places.some((p) => p.spot === s));
  const all: ChallengeId[] = [
    ...(kanban.length && spotsWithoutBoard(state).length ? (['unread'] as const) : []),
    ...(hasAll(kanban) ? [] : (['scattered'] as const)),
    ...(hasAll(andon) ? [] : (['noisy'] as const)),
    'quiet',
  ];
  // 同じ課題が続かないようにする。ほかに起こせるものがなければ、続いてもよい
  const others = all.filter((c) => c !== state.factory.challenge);
  return others.length ? others : all;
}

/** 課題のとおりに、工場の様子を変える */
function applyChallenge(state: GameState, challenge: ChallengeId, moveTo: SpotId | undefined): void {
  const { tools, members } = state;
  if (challenge === 'unread' && moveTo) {
    changePath(state, everyoneSpot(state), moveTo);
    for (const board of tools.kanban) board.freshness = BALANCE.challenge.unreadFreshness;
  }
  if (challenge === 'scattered')
    for (const spot of SHARED_SPOTS)
      if (!tools.kanban.some((b) => b.spot === spot))
        tools.kanban.push({
          spot,
          placedOn: 1,
          freshness: BALANCE.kanban.freshStart,
          cards: forEachMember(() => null),
        });
  if (challenge === 'noisy')
    for (const spot of SHARED_SPOTS)
      if (!tools.andon.some((a) => a.spot === spot)) tools.andon.push({ spot });
  if (challenge === 'quiet')
    for (const m of MEMBERS)
      members[m].trust = Math.min(members[m].trust, BALANCE.challenge.quietTrust);
}

/** 10日間を終えた工場で、次の2週間を始める。仕事と課題は、番号と期と、残っている場から決まる */
export function startNextTerm(done: GameState): GameState {
  if (done.day <= BALANCE.days) throw new Error('10日間が、まだ終わっていません');
  const { seed, tools, members } = done;
  const term = done.term + 1;
  const key = { ...done, term };
  // PLAIN そのものを渡さなければ、1期目の課題のある工場と同じように、カードが少し軽くなる
  const work = createGame(mix(key, TERM_STREAM), { ...PLAIN });

  const state: GameState = {
    ...work,
    seed,
    term,
    earlier: done.history.slice(-BALANCE.daysPerWeek),
    morningLimit: done.morningLimit,
    tools: {
      ...structuredClone(tools),
      // 仕事が新しくなるので、札は貼り直す。ボードと、見る習慣は残る
      kanban: tools.kanban.map(({ spot, freshness }) => ({
        spot,
        freshness,
        placedOn: 1,
        cards: forEachMember(() => null),
      })),
    },
    members: forEachMember((m) => ({
      ...work.members[m],
      habits: [...members[m].habits],
      trust: Math.max(members[m].trust, BALANCE.nextTerm.trustAtLeast),
    })),
  };

  const rng = createRng(mix(key, CHANGE_STREAM));
  const challenge = oneOf(rng, possibleChallenges(done));
  const free = spotsWithoutBoard(done);
  applyChallenge(state, challenge, free.length ? oneOf(rng, free) : undefined);
  const { kanban, andon, standup, evening, chat, progress } = state.tools;
  state.factory = {
    challenge,
    kanban: kanban.map((b) => b.spot),
    andon: andon.map((a) => a.spot),
    standup,
    evening,
    chat: chat !== null,
    progress,
    incident: chooseIncident(rng, state),
  };
  return state;
}
