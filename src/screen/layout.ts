// 工場の床の配置と、道順（SPEC.md 7.2）。単位はマス。列と行の番号が、そのマスの中心を指す。

import { DEPT, isHeardByAll, MEMBERS } from '../sim/balance';
import type { DeptId, MemberId, SpotId } from '../sim/types';

export const COLS = 16;
export const ROWS = 10;

export interface Point {
  x: number;
  y: number;
}

export const SEAT: Readonly<Record<MemberId, Point>> = {
  sato: { x: 0.6, y: 8 },
  takahashi: { x: 2.6, y: 8 },
  tanaka: { x: 9.6, y: 8 },
  ito: { x: 11.45, y: 8 },
  suzuki: { x: 9.6, y: 1.2 },
  watanabe: { x: 11.45, y: 1.2 },
};

/** 部署の名前を出す位置 */
export const DEPT_LABEL: Readonly<Record<DeptId, Point>> = {
  line: { x: 1.6, y: 6.75 },
  it: { x: 10.52, y: 6.75 },
  qa: { x: 10.52, y: -0.2 },
};

/** 場を置く場所 */
export const SPOT: Readonly<Record<SpotId, Point>> = {
  entrance: { x: 1, y: 3 },
  corridor: { x: 7, y: 3 },
  tea: { x: 14, y: 3 },
  line: { x: 5, y: 8 },
  itdesk: { x: 14, y: 8 },
  lab: { x: 14, y: 1 },
  meeting: { x: 2.4, y: 1 },
};

export interface Rect extends Point {
  w: number;
  h: number;
}

const FLOOR: Rect = { x: -0.5, y: -0.5, w: COLS, h: ROWS };

/** 部屋の広さ。置く場所で表す。共用の場所には、部屋がない */
export const ROOM = {
  meeting: { x: -0.5, y: -0.5, w: 4.7, h: 2.5 },
  lab: { x: 8.8, y: -0.5, w: 6.7, h: 2.5 },
  line: { x: -0.5, y: 6.35, w: 7.6, h: 3.15 },
  itdesk: { x: 8.8, y: 6.35, w: 6.7, h: 3.15 },
} as const satisfies Partial<Record<SpotId, Rect>>;

/** そこで鳴らしたあんどんが聞こえる広さ。工場じゅうか、その部屋の中 */
export const heardArea = (spot: SpotId): Rect =>
  !isHeardByAll(spot) && spot in ROOM ? ROOM[spot as keyof typeof ROOM] : FLOOR;

/** 場所のボタンと、足あとを読み上げる順。上の列から、左から順 */
export const ALL_SPOTS: readonly SpotId[] = [
  'meeting',
  'lab',
  'entrance',
  'corridor',
  'tea',
  'line',
  'itdesk',
];

/** 同じ場所に立っても重ならないように、部署ごとに列を、同じ部署の2人は前後を分ける */
const COLUMN: Readonly<Record<DeptId, -1 | 0 | 1>> = { line: -1, it: 0, qa: 1 };
const slotOf = (member: MemberId) => COLUMN[DEPT[member]];
const isBehind = (member: MemberId) =>
  MEMBERS.findIndex((m) => DEPT[m] === DEPT[member]) !== MEMBERS.indexOf(member);

/**
 * 共用の廊下。人ごとに少しずれた線の上を歩く。
 * 場所の前に立つ位置から1マス以上はなし、通らなかった人が素通りしたとわかるようにする
 */
const laneY = (member: MemberId) => 5.15 + MEMBERS.indexOf(member) * 0.1;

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

/** 出張中の人は、床の外にいる。入口の向こう側 */
export const outsidePlace = (member: MemberId): Place => [{ x: -3, y: laneY(member) }];

/** 助けに行った人が立つ、相手の席の横 */
export function besideSeatOf(owner: MemberId, helper: MemberId): Place {
  const x = SEAT[owner].x + 0.93;
  return [
    { x, y: laneY(helper) },
    { x, y: SEAT[owner].y },
  ];
}

/** 場所の前。廊下から近づくのは、そこを通る人だけにする */
export function frontOf(spot: SpotId, member: MemberId): Place {
  const slot = slotOf(member);
  const behind = isBehind(member);
  const lane = laneY(member);
  // 上の列の部屋は、手前の入口や給茶機に近づかない列から入る
  if (spot === 'meeting') {
    const y = 1.1 + slot * 0.5;
    return [
      { x: 3.6, y: lane },
      { x: 3.6, y },
      { x: 3.2 + (behind ? 0.45 : 0), y },
    ];
  }
  if (spot === 'lab') {
    const y = behind ? 1.88 : 1.66;
    return [
      { x: 12.35, y: lane },
      { x: 12.35, y },
      { x: 14 + slot * 0.48 + (behind ? 0.24 : 0), y },
    ];
  }
  const x = SPOT[spot].x + slot * 0.6 + (behind ? 0.3 : 0);
  // 上の列の場所には下から、下の列の場所には上から近づく。後ろの人は、廊下の側に立つ
  const y = SPOT[spot].y < 5 ? 3.78 + (behind ? 0.44 : 0) : 7.1 - (behind ? 0.42 : 0);
  return [
    { x, y: lane },
    { x, y },
  ];
}

/** 夕方に見せる足あとの位置。人ごとに列を分け、通った回数だけ縦に並べる */
export function footprintPoint(spot: SpotId, member: MemberId, nth: number): Point {
  const side = isBehind(member) ? 1 : -1;
  if (spot === 'meeting' || spot === 'lab') {
    const x = (spot === 'meeting' ? 3.45 : 13) + slotOf(member) * 0.44 + side * 0.11;
    return { x, y: 0.5 + nth * 0.36 };
  }
  const { x, y } = SPOT[spot];
  // 廊下から場所へ向かう側に並べる
  const column = slotOf(member) * 0.66 + side * 0.145;
  return { x: x + column, y: y < 5 ? y + 0.66 + nth * 0.36 : y - 0.66 - nth * 0.36 };
}

/** 会議室の机を囲むいす。奥と手前に3つずつ */
export const CHAIRS: readonly Point[] = [0.5, 1.62].flatMap((y) =>
  [0, 0.7, 1.4].map((x) => ({ x, y })),
);

/** 会議室の自分のいす。同じ部署の2人は、机をはさんで向かい合う */
function chairOf(member: MemberId): Place {
  const { x, y } = CHAIRS[slotOf(member) + 1 + (isBehind(member) ? 3 : 0)]!;
  const seat = { x, y: y + 0.12 };
  return [{ x: 3.6, y: laneY(member) }, { x: 3.6, y: seat.y }, seat];
}

/** 会で集まる場所。1枚目のボードの前か、会議室の机 */
export const meetingPlace = (spot: SpotId, member: MemberId): Place =>
  spot === 'meeting' ? chairOf(member) : frontOf(spot, member);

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
