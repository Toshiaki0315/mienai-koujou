// ニコニコカレンダー。夕方に、各自がその日の調子を顔で貼る（SPEC.md 4.7）。
// 進行役が見るだけのもので、メンバーは見て動かない。ゲームの進み方は変えない

import { BALANCE, forEachMember, MEMBERS } from './balance';
import { isAway } from './factory';
import { chance, helpOf, noticedBlockOf, type Hour, type Today } from './hour';
import { createRng } from './rng';
import { honestyOf } from './trust';
import type { MemberId, Mood, SimEvent } from './types';

/** つらいほうから順に並べる */
const MOODS = ['bad', 'fair', 'good'] as const satisfies readonly Mood[];

/** 顔に使う乱数を、ゲームの乱数と分ける印。顔を足しても引いても、同じ番号の工場の結果は変わらない */
const MOOD_STREAM = 0x5bd1e995;

/** この1時間、自分で気づいている困りごとで止まっていた人を数える。助け合いの最中は数えない */
export function countTroubledHour({ state, troubledHours }: Hour): void {
  for (const m of MEMBERS)
    if (!helpOf(state, m) && noticedBlockOf(state, m)) troubledHours[m]++;
}

/** その日、助け合いで困りごとが解けた2人。助けた人も、ほっとしている */
const relievedBy = (events: readonly SimEvent[], needsOf: (blockId: string) => MemberId) =>
  new Set(
    events.flatMap((e) =>
      e.type === 'solved' && e.by === 'help' ? [e.owner, needsOf(e.blockId)] : [],
    ),
  );

/** 夕方に貼った顔。言い出しにくい人は、本当より1段よい顔を貼ることがある */
export function postMoods(
  { state, troubledHours }: Today,
  events: readonly SimEvent[],
): Record<MemberId, Mood | null> {
  const rng = createRng((state.seed * 1000 + (state.term - 1) * BALANCE.days + state.day) ^ MOOD_STREAM);
  const relieved = relievedBy(events, (id) => state.blocks.find((b) => b.id === id)!.needs);
  return forEachMember((m) => {
    const hours = troubledHours[m];
    const felt = hours >= BALANCE.mood.badHours ? 0 : hours > 0 ? 1 : 2;
    const hides = !chance(rng, honestyOf(state.members[m].trust));
    const steps = felt + Number(relieved.has(m)) + Number(hides);
    return isAway(state, m) ? null : MOODS[Math.min(steps, MOODS.length - 1)]!;
  });
}
