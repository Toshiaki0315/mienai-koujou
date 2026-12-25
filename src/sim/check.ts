// 近くで確かめる。SPEC.md 4.4

import { BALANCE } from './balance';
import { isAway } from './factory';
import { addTrust } from './trust';
import type { Block, CheckReport, GameState, MemberId, Moment } from './types';

const isBefore = (a: Moment, b: Moment) => a.day < b.day || (a.day === b.day && a.tick < b.tick);

/** 詰まりは時間の終わりに起きて、時間の終わりに解ける。その時間のあいだ止まっていたか */
export const wasOpenAt = (block: Block, now: Moment) =>
  block.startedAt !== null &&
  isBefore(block.startedAt, now) &&
  !(block.solvedAt && isBefore(block.solvedAt, now));

/**
 * 直前に進めた日の、その時間の様子を近くで確かめる。1日1人まで。手間と信頼は翌朝から効く。
 * 10日目の昼にも確かめられるので、day が進み終えていても止めない。手を加えた日には数える（SPEC.md 4.4）
 */
export function checkMember(
  state: GameState,
  member: MemberId,
  tick: number,
): { state: GameState; report: CheckReport } {
  const today = state.history.at(-1);
  if (!today) throw new Error('まだ1日も進めていないので、確かめられません');
  if (today.check) throw new Error('近くで確かめられるのは、1日に1人までです');
  const then = today.ticks[tick]?.members[member];
  if (!then) throw new Error(`その時間はありません: ${tick}`);

  if (isAway({ ...state, day: today.day }, member))
    throw new Error('出張中の人は、近くで確かめられません');

  const { hours, watchedWithinDays, watchedTrust } = BALANCE.check;
  // 続けて遊んでいれば、前の期の終わりに確かめられたことも覚えている
  const past = [
    ...state.earlier.map(({ day, check }) => ({ day: day - BALANCE.days, check })),
    ...state.history,
  ];
  const feelsWatched = past.some(
    ({ day, check }) => check?.member === member && today.day - day <= watchedWithinDays,
  );
  const next = { ...state.members[member] };
  next.debt += hours;
  if (feelsWatched) addTrust(next, watchedTrust);

  const block = state.blocks.find(
    (b) => b.owner === member && wasOpenAt(b, { day: today.day, tick }),
  );
  return {
    state: {
      ...state,
      members: { ...state.members, [member]: next },
      history: [
        ...state.history.slice(0, -1),
        {
          ...today,
          check: { member, tick },
          overhead: { ...today.overhead, check: today.overhead.check + hours },
        },
      ],
    },
    report: {
      member,
      activity: then.activity,
      trustLevel: then.trustLevel,
      block: block ? { since: { ...block.startedAt! }, needs: block.needs } : null,
    },
  };
}
