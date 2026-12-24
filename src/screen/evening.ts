// 夕方の画面で見せるもの（SPEC.md 7.5）

import { BALANCE, MEMBERS } from '../sim/balance';
import type { MemberId, Moment, SpotId } from '../sim/types';
import { ALL_SPOTS } from './morning';
import type { PlacedBoard, PublicDay } from './public-day';

export type Footprints = Record<SpotId, Record<MemberId, number>>;

/** その日に、誰がどこの前を何回通ったか */
export function footprintsOf(view: PublicDay): Footprints {
  const count = (spot: SpotId, member: MemberId) =>
    view.hours.filter((h) => h.people[member].passed.includes(spot)).length;
  return Object.fromEntries(
    ALL_SPOTS.map((spot) => [
      spot,
      { sato: count(spot, 'sato'), tanaka: count(spot, 'tanaka'), suzuki: count(spot, 'suzuki') },
    ]),
  ) as Footprints;
}

/** 札がすっかり色あせるまでの時間。3日ぶん */
const FADED_HOURS = BALANCE.ticksPerDay * 3;

/** 札の色あせ。書いたばかりなら 0、3日以上たっていれば 1 */
export function fadeOf(updatedAt: Moment, now: Moment): number {
  const hours = (now.day - updatedAt.day) * BALANCE.ticksPerDay + (now.tick - updatedAt.tick);
  // 書いてから1時間は、書いたばかりとみなす
  return Math.min(1, Math.max(0, hours - 1) / FADED_HOURS);
}

/** ボード1枚と、札ごとの色あせ */
export interface BoardView extends PlacedBoard {
  fades: Record<MemberId, number>;
}

export const withFades = (boards: readonly PlacedBoard[], now: Moment): BoardView[] =>
  boards.map((board) => {
    const fades = { sato: 0, tanaka: 0, suzuki: 0 };
    for (const m of MEMBERS) {
      const card = board.cards[m];
      if (card) fades[m] = fadeOf(card.updatedAt, now);
    }
    return { ...board, fades };
  });
