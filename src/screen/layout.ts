// 工場の床の配置と、道順（SPEC.md 7.2）。単位はマス。列と行の番号が、そのマスの中心を指す。

import type { MemberId, SpotId } from '../sim/types';

export const COLS = 16;
export const ROWS = 10;

export interface Point {
  x: number;
  y: number;
}

export const SEAT: Readonly<Record<MemberId, Point>> = {
  sato: { x: 2, y: 8 },
  tanaka: { x: 11, y: 8 },
  suzuki: { x: 11, y: 1 },
};

/** 場を置く場所 */
export const SPOT: Readonly<Record<SpotId, Point>> = {
  entrance: { x: 1, y: 3 },
  corridor: { x: 7, y: 3 },
  tea: { x: 14, y: 3 },
  line: { x: 5, y: 8 },
  itdesk: { x: 14, y: 8 },
  lab: { x: 14, y: 1 },
  meeting: { x: 2, y: 1 },
};

/** 同じ場所に立っても重ならないように、人ごとに少しずらす */
const SLOT: Readonly<Record<MemberId, -1 | 0 | 1>> = { sato: -1, tanaka: 0, suzuki: 1 };

/** 共用の廊下。人ごとに少しずれた線の上を歩く */
const laneY = (member: MemberId) => 5 + (SLOT[member] + 1) * 0.2;

/** 立つ場所。廊下から入る道順で表し、最後の点が立つ位置になる */
export type Place = readonly Point[];

export const standingPoint = (place: Place): Point => place.at(-1)!;
export const isSamePlace = (a: Place, b: Place) => {
  const [p, q] = [standingPoint(a), standingPoint(b)];
  return p.x === q.x && p.y === q.y;
};

export const seatOf = (member: MemberId): Place => [
  { x: SEAT[member].x, y: laneY(member) },
  SEAT[member],
];

/** 助けに行った人が立つ、相手の席の横 */
export function besideSeatOf(owner: MemberId, helper: MemberId): Place {
  const x = SEAT[owner].x + (owner === 'suzuki' ? -1 : 1);
  return [
    { x, y: laneY(helper) },
    { x, y: SEAT[owner].y },
  ];
}

/** 場所の前。廊下から近づくのは、そこを通る人だけにする */
export function frontOf(spot: SpotId, member: MemberId): Place {
  const slot = SLOT[member];
  const lane = laneY(member);
  if (spot === 'meeting' || spot === 'lab') {
    // 上の列の部屋は、手前の入口や給茶機に近づかない列から入る
    const [doorX, x] = spot === 'meeting' ? [3.6, 3.1] : [12.2, 13];
    const y = 1.1 + slot * 0.5;
    return [
      { x: doorX, y: lane },
      { x: doorX, y },
      { x, y },
    ];
  }
  const x = SPOT[spot].x + slot * 0.6;
  return [
    { x, y: lane },
    { x, y: SPOT[spot].y < 5 ? 3.9 : 7 },
  ];
}

/** 夕方に見せる足あとの位置。人ごとに列を分け、通った回数だけ縦に並べる */
export function footprintPoint(spot: SpotId, member: MemberId, nth: number): Point {
  const slot = SLOT[member];
  if (spot === 'meeting' || spot === 'lab')
    return { x: (spot === 'meeting' ? 3.2 : 12.8) + slot * 0.42, y: 0.5 + nth * 0.36 };
  const { x, y } = SPOT[spot];
  // 廊下から場所へ向かう側に並べる
  return { x: x + slot * 0.42, y: y < 5 ? y + 0.66 + nth * 0.36 : y - 0.66 - nth * 0.36 };
}

/** 朝会や夕会で集まる場所。ボードがあれば1枚目の前、なければ床のまんなか */
export function meetingPlace(boardSpot: SpotId | null, member: MemberId): Place {
  if (boardSpot) return frontOf(boardSpot, member);
  const x = 7.5 + SLOT[member] * 1.1;
  return [
    { x, y: laneY(member) },
    { x, y: 6 },
  ];
}

/** どこにも寄らない人が、廊下を少し歩いて戻るときの折り返し */
export const strollPlace = (member: MemberId): Place => [
  { x: SEAT[member].x + (SEAT[member].x < 8 ? 3.5 : -3.5), y: laneY(member) },
];

/** 立っている場所から、廊下を通って次の場所へ行く道順 */
export function route(from: Place, to: Place): Point[] {
  if (isSamePlace(from, to)) return [standingPoint(to)];
  return [...from].reverse().concat(to);
}

export const lengthOf = (points: readonly Point[]) =>
  points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y), 0);

/** 道順を、始まりから distance だけ進んだ位置 */
export function pointAlong(points: readonly Point[], distance: number): Point {
  let left = distance;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    const step = Math.hypot(b.x - a.x, b.y - a.y);
    if (left < step) {
      return { x: a.x + ((b.x - a.x) * left) / step, y: a.y + ((b.y - a.y) * left) / step };
    }
    left -= step;
  }
  return points.at(-1)!;
}
